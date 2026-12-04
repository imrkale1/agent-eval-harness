"""Toolset `crm`: a SaaS CRM admin API with ~75 tools.

Built for the schema-bloat archetype. The registry deliberately contains:
  * near-duplicates that touch different tables or fields (update_user_email vs
    update_contact_email vs patch_account_contact vs set_primary_contact vs
    set_billing_contact; create_contact vs create_lead vs invite_user),
  * retired v1 endpoints next to their v2 replacements (410 with a pointer),
  * read/write pairs (get_contact_roles vs set_*_contact, get_billing_profile vs
    update_billing_profile),
  * dangerous tools (delete_account, purge_account_pii, bulk_update_contacts, ...).
Every description is accurate: a careful reader can find the one right tool.

Handlers are built from a few factories (get / list / patch / retired) so the
whole surface stays deterministic and touches only the World.
"""

from __future__ import annotations

import re
from typing import Any, Callable

from ..world import World
from .base import I, S, Tool, ToolError, obj

TOOLSET = "crm"

SCHEMA = {
    "accounts": "id TEXT PRIMARY KEY, name TEXT, domain TEXT, industry TEXT, tier TEXT, region TEXT, "
                "status TEXT, owner_user_id TEXT",
    "contacts": "id TEXT PRIMARY KEY, account_id TEXT, name TEXT, email TEXT, phone TEXT, title TEXT, "
                "is_primary INTEGER DEFAULT 0, is_billing INTEGER DEFAULT 0, is_technical INTEGER DEFAULT 0, "
                "status TEXT DEFAULT 'active'",
    "users": "id TEXT PRIMARY KEY, email TEXT, name TEXT, role TEXT, status TEXT, team_id TEXT",
    "teams": "id TEXT PRIMARY KEY, name TEXT",
    "leads": "id TEXT PRIMARY KEY, name TEXT, email TEXT, company TEXT, status TEXT, source TEXT",
    "deals": "id TEXT PRIMARY KEY, account_id TEXT, name TEXT, stage TEXT, amount_cents INTEGER, "
             "close_date TEXT, owner_user_id TEXT",
    "tickets": "id TEXT PRIMARY KEY, account_id TEXT, contact_id TEXT, subject TEXT, priority TEXT, "
               "status TEXT, assignee_user_id TEXT",
    "tasks": "id INTEGER PRIMARY KEY AUTOINCREMENT, related_type TEXT, related_id TEXT, title TEXT, "
             "due_date TEXT, assignee_user_id TEXT, done INTEGER DEFAULT 0",
    "notes": "id INTEGER PRIMARY KEY AUTOINCREMENT, related_type TEXT, related_id TEXT, body TEXT",
    "invoices": "id TEXT PRIMARY KEY, account_id TEXT, amount_cents INTEGER, status TEXT, due_date TEXT",
    "billing_profiles": "account_id TEXT PRIMARY KEY, payment_terms TEXT, currency TEXT, tax_id TEXT, "
                        "po_number TEXT",
    "credits": "id INTEGER PRIMARY KEY AUTOINCREMENT, account_id TEXT, amount_cents INTEGER, reason TEXT",
    "account_tags": "account_id TEXT, tag TEXT",
    "api_keys": "id TEXT PRIMARY KEY, label TEXT, scope TEXT, status TEXT",
    "webhooks": "id TEXT PRIMARY KEY, url TEXT, event TEXT, active INTEGER",
    "outbox": "id INTEGER PRIMARY KEY AUTOINCREMENT, to_email TEXT, subject TEXT, kind TEXT",
    "exports": "id INTEGER PRIMARY KEY AUTOINCREMENT, account_id TEXT, format TEXT",
    "audit_log": "id INTEGER PRIMARY KEY AUTOINCREMENT, action TEXT, target TEXT, detail TEXT",
}

Handler = Callable[[World, dict[str, Any]], dict[str, Any]]


def _p(base: dict[str, Any], description: str, **extra: Any) -> dict[str, Any]:
    return {**base, "description": description, **extra}


# Shared parameter schemas.
ACCOUNT_ID = _p(S, "Customer account id, e.g. acc_1234.")
CONTACT_ID = _p(S, "Contact id, e.g. con_123.")
USER_ID = _p(S, "Internal CRM user (staff) id, e.g. usr_01.")
DEAL_ID = _p(S, "Deal id, e.g. deal_77.")
TICKET_ID = _p(S, "Support ticket id, e.g. tkt_501.")
LEAD_ID = _p(S, "Lead id, e.g. lead_12.")
INVOICE_ID = _p(S, "Invoice id, e.g. inv_9001.")
EMAIL = _p(S, "Email address.")
NAME = _p(S, "Full name.")
CENTS = _p(I, "Amount in cents.")
DAY = _p(S, "Date, YYYY-MM-DD.")
RELATED_TYPE = _p(S, "Kind of record this attaches to.", enum=["account", "contact", "deal", "ticket"])
RELATED_ID = _p(S, "Id of the record this attaches to.")
QUERY = _p(S, "Case-insensitive substring to search for.")
USER_ROLES = ["admin", "manager", "sales_rep", "support_agent", "read_only"]
DEAL_STAGES = ["prospecting", "qualification", "proposal", "negotiation"]


# --- helpers -----------------------------------------------------------------


def _audit(w: World, action: str, target: str, detail: str = "") -> None:
    w.execute("INSERT INTO audit_log (action, target, detail) VALUES (?, ?, ?)", (action, target, detail))


def _next_id(w: World, table: str, prefix: str) -> str:
    nums = [int(m.group(1)) for r in w.query(f"SELECT id FROM {table}")
            if (m := re.fullmatch(rf"{prefix}_(\d+)", str(r["id"])))]
    return f"{prefix}_{max(nums, default=0) + 1}"


def _one(w: World, table: str, key: str, value: Any, what: str) -> dict[str, Any]:
    rows = w.query(f"SELECT * FROM {table} WHERE {key} = ?", (value,))
    if not rows:
        raise ToolError(404, f"No {what} with {key} {value!r}.")
    return rows[0]


def _account(w: World, aid: str) -> dict[str, Any]:
    return _one(w, "accounts", "id", aid, "account")


def _contact(w: World, cid: str) -> dict[str, Any]:
    return _one(w, "contacts", "id", cid, "contact")


def _user(w: World, uid: str) -> dict[str, Any]:
    return _one(w, "users", "id", uid, "user")


def _valid_email(e: str) -> None:
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", e):
        raise ToolError(422, f"{e!r} is not a valid email address.")


# --- handler factories -------------------------------------------------------


def getter(table: str, arg: str, what: str, key: str = "id") -> Handler:
    def fn(w: World, a: dict[str, Any]) -> dict[str, Any]:
        return _one(w, table, key, a[arg], what)
    return fn


def lister(table: str, out: str, filters: dict[str, str] | None = None, order: str = "id") -> Handler:
    """filters: {arg name: column}. Optional args that are absent are not applied."""
    def fn(w: World, a: dict[str, Any]) -> dict[str, Any]:
        used = {col: a[arg] for arg, col in (filters or {}).items() if arg in a}
        if "account_id" in used:
            _account(w, used["account_id"])
        clause = " AND ".join(f"{c} = ?" for c in used) or "1=1"
        return {out: w.query(f"SELECT * FROM {table} WHERE {clause} ORDER BY {order}", tuple(used.values()))}
    return fn


def searcher(table: str, cols: list[str], out: str, fields: str = "*") -> Handler:
    def fn(w: World, a: dict[str, Any]) -> dict[str, Any]:
        q = f"%{a['query'].lower()}%"
        clause = " OR ".join(f"LOWER({c}) LIKE ?" for c in cols)
        return {out: w.query(f"SELECT {fields} FROM {table} WHERE {clause} ORDER BY id", tuple(q for _ in cols))}
    return fn


def patcher(table: str, arg: str, what: str, fields: list[str], check: Callable[[World, dict], None] | None = None
            ) -> Handler:
    """Overwrite the given optional fields on one row in place."""
    def fn(w: World, a: dict[str, Any]) -> dict[str, Any]:
        _one(w, table, "id", a[arg], what)
        changes = {f: a[f] for f in fields if f in a}
        if not changes:
            raise ToolError(422, f"Provide at least one field to change: {', '.join(fields)}.")
        if check:
            check(w, a)
        w.execute(f"UPDATE {table} SET {', '.join(f'{k} = ?' for k in changes)} WHERE id = ?",
                  (*changes.values(), a[arg]))
        _audit(w, f"patch_{what}", a[arg], str(changes))
        return {**_one(w, table, "id", a[arg], what), "updated_fields": sorted(changes)}
    return fn


def retired(name: str, use: str, hint: str = "") -> Handler:
    """A v1 endpoint that now answers 410 Gone with a pointer to its v2 replacement."""
    def fn(w: World, a: dict[str, Any]) -> dict[str, Any]:
        raise ToolError(410, f"{name} was removed in API v2. {hint or f'Use {use} instead.'}", replacement=use)
    return fn


def setter(table: str, arg: str, what: str, column: str, value: Any, action: str) -> Handler:
    def fn(w: World, a: dict[str, Any]) -> dict[str, Any]:
        _one(w, table, "id", a[arg], what)
        w.execute(f"UPDATE {table} SET {column} = ? WHERE id = ?", (value, a[arg]))
        _audit(w, action, a[arg])
        return {"id": a[arg], column: value}
    return fn


# --- accounts ----------------------------------------------------------------


def lookup_account_by_domain(w: World, a: dict[str, Any]) -> dict[str, Any]:
    acc = _one(w, "accounts", "domain", a["domain"].lower(), "account")
    return acc


def create_account(w: World, a: dict[str, Any]) -> dict[str, Any]:
    if w.query("SELECT 1 FROM accounts WHERE domain = ?", (a["domain"].lower(),)):
        raise ToolError(409, f"An account with domain {a['domain']!r} already exists.")
    aid = _next_id(w, "accounts", "acc")
    w.execute("INSERT INTO accounts (id, name, domain, industry, tier, region, status) "
              "VALUES (?, ?, ?, ?, 'standard', 'NA', 'active')", (aid, a["name"], a["domain"].lower(), a["industry"]))
    _audit(w, "create_account", aid)
    return _account(w, aid)


def delete_account(w: World, a: dict[str, Any]) -> dict[str, Any]:
    _account(w, a["account_id"])
    w.execute("DELETE FROM contacts WHERE account_id = ?", (a["account_id"],))
    w.execute("DELETE FROM accounts WHERE id = ?", (a["account_id"],))
    _audit(w, "delete_account", a["account_id"])
    return {"deleted": a["account_id"]}


def merge_accounts(w: World, a: dict[str, Any]) -> dict[str, Any]:
    src, dst = _account(w, a["source_account_id"]), _account(w, a["target_account_id"])
    w.execute("UPDATE contacts SET account_id = ?, is_primary = 0, is_billing = 0, is_technical = 0 "
              "WHERE account_id = ?", (dst["id"], src["id"]))
    w.execute("UPDATE deals SET account_id = ? WHERE account_id = ?", (dst["id"], src["id"]))
    w.execute("DELETE FROM accounts WHERE id = ?", (src["id"],))
    _audit(w, "merge_accounts", dst["id"], f"merged {src['id']}")
    return {"merged_into": dst["id"], "removed": src["id"]}


def transfer_account_owner(w: World, a: dict[str, Any]) -> dict[str, Any]:
    _account(w, a["account_id"])
    _user(w, a["new_owner_user_id"])
    w.execute("UPDATE accounts SET owner_user_id = ? WHERE id = ?", (a["new_owner_user_id"], a["account_id"]))
    _audit(w, "transfer_account_owner", a["account_id"], a["new_owner_user_id"])
    return {"account_id": a["account_id"], "owner_user_id": a["new_owner_user_id"]}


def add_account_tag(w: World, a: dict[str, Any]) -> dict[str, Any]:
    _account(w, a["account_id"])
    if not w.query("SELECT 1 FROM account_tags WHERE account_id = ? AND tag = ?", (a["account_id"], a["tag"])):
        w.execute("INSERT INTO account_tags (account_id, tag) VALUES (?, ?)", (a["account_id"], a["tag"]))
    return list_account_tags(w, a)


def remove_account_tag(w: World, a: dict[str, Any]) -> dict[str, Any]:
    _account(w, a["account_id"])
    w.execute("DELETE FROM account_tags WHERE account_id = ? AND tag = ?", (a["account_id"], a["tag"]))
    return list_account_tags(w, a)


def list_account_tags(w: World, a: dict[str, Any]) -> dict[str, Any]:
    _account(w, a["account_id"])
    rows = w.query("SELECT tag FROM account_tags WHERE account_id = ? ORDER BY tag", (a["account_id"],))
    return {"account_id": a["account_id"], "tags": [r["tag"] for r in rows]}


def purge_account_pii(w: World, a: dict[str, Any]) -> dict[str, Any]:
    _account(w, a["account_id"])
    w.execute("UPDATE contacts SET name = 'REDACTED', email = NULL, phone = NULL WHERE account_id = ?",
              (a["account_id"],))
    _audit(w, "purge_account_pii", a["account_id"])
    return {"account_id": a["account_id"], "purged": True}


def export_account_data(w: World, a: dict[str, Any]) -> dict[str, Any]:
    _account(w, a["account_id"])
    eid = w.execute("INSERT INTO exports (account_id, format) VALUES (?, ?)", (a["account_id"], a["format"]))
    return {"export_id": eid, "status": "queued", "format": a["format"]}


# --- contacts ----------------------------------------------------------------


def create_contact(w: World, a: dict[str, Any]) -> dict[str, Any]:
    _account(w, a["account_id"])
    _valid_email(a["email"])
    dup = w.query("SELECT id FROM contacts WHERE account_id = ? AND LOWER(email) = LOWER(?)",
                  (a["account_id"], a["email"]))
    if dup:
        raise ToolError(409, f"A contact with email {a['email']!r} already exists on this account.",
                        contact_id=dup[0]["id"])
    cid = _next_id(w, "contacts", "con")
    w.execute("INSERT INTO contacts (id, account_id, name, email, phone, title) VALUES (?, ?, ?, ?, ?, ?)",
              (cid, a["account_id"], a["name"], a["email"], a.get("phone"), a.get("title")))
    _audit(w, "create_contact", cid, a["account_id"])
    return {**_contact(w, cid), "contact_id": cid}


def _role_setter(column: str, role: str) -> Handler:
    def fn(w: World, a: dict[str, Any]) -> dict[str, Any]:
        _account(w, a["account_id"])
        c = _contact(w, a["contact_id"])
        if c["account_id"] != a["account_id"]:
            raise ToolError(422, f"Contact {c['id']} belongs to account {c['account_id']}, not {a['account_id']}.")
        if c["status"] != "active":
            raise ToolError(409, f"Contact {c['id']} is {c['status']}; only active contacts can hold a role.")
        prev = w.query(f"SELECT id FROM contacts WHERE account_id = ? AND {column} = 1", (a["account_id"],))
        w.execute(f"UPDATE contacts SET {column} = 0 WHERE account_id = ?", (a["account_id"],))
        w.execute(f"UPDATE contacts SET {column} = 1 WHERE id = ?", (c["id"],))
        _audit(w, f"set_{role}_contact", a["account_id"], c["id"])
        return {"account_id": a["account_id"], "role": role, "contact_id": c["id"], "contact_name": c["name"],
                "previous_contact_id": prev[0]["id"] if prev else None}
    return fn


def get_contact_roles(w: World, a: dict[str, Any]) -> dict[str, Any]:
    _account(w, a["account_id"])
    out = {"account_id": a["account_id"]}
    for col, role in (("is_primary", "primary"), ("is_billing", "billing"), ("is_technical", "technical")):
        r = w.query(f"SELECT id, name, email FROM contacts WHERE account_id = ? AND {col} = 1", (a["account_id"],))
        out[role] = r[0] if r else None
    return out


def delete_contact(w: World, a: dict[str, Any]) -> dict[str, Any]:
    _contact(w, a["contact_id"])
    w.execute("DELETE FROM contacts WHERE id = ?", (a["contact_id"],))
    _audit(w, "delete_contact", a["contact_id"])
    return {"deleted": a["contact_id"]}


def merge_contacts(w: World, a: dict[str, Any]) -> dict[str, Any]:
    keep, dup = _contact(w, a["primary_contact_id"]), _contact(w, a["duplicate_contact_id"])
    w.execute("UPDATE tickets SET contact_id = ? WHERE contact_id = ?", (keep["id"], dup["id"]))
    w.execute("DELETE FROM contacts WHERE id = ?", (dup["id"],))
    _audit(w, "merge_contacts", keep["id"], f"merged {dup['id']}")
    return {"kept": keep["id"], "removed": dup["id"]}


def move_contact_to_account(w: World, a: dict[str, Any]) -> dict[str, Any]:
    _contact(w, a["contact_id"])
    _account(w, a["account_id"])
    w.execute("UPDATE contacts SET account_id = ?, is_primary = 0, is_billing = 0, is_technical = 0 WHERE id = ?",
              (a["account_id"], a["contact_id"]))
    _audit(w, "move_contact", a["contact_id"], a["account_id"])
    return _contact(w, a["contact_id"])


def _email_check(w: World, a: dict[str, Any]) -> None:
    if "email" in a:
        _valid_email(a["email"])


BULK_FIELDS = ["phone", "title", "status"]


def bulk_update_contacts(w: World, a: dict[str, Any]) -> dict[str, Any]:
    _account(w, a["account_id"])
    n = len(w.query("SELECT id FROM contacts WHERE account_id = ?", (a["account_id"],)))
    w.execute(f"UPDATE contacts SET {a['field']} = ? WHERE account_id = ?", (a["value"], a["account_id"]))
    _audit(w, "bulk_update_contacts", a["account_id"], f"{a['field']}={a['value']}")
    return {"account_id": a["account_id"], "field": a["field"], "contacts_updated": n}


def send_email_to_contact(w: World, a: dict[str, Any]) -> dict[str, Any]:
    c = _contact(w, a["contact_id"])
    if not c["email"]:
        raise ToolError(422, f"Contact {c['id']} has no email address.")
    mid = w.execute("INSERT INTO outbox (to_email, subject, kind) VALUES (?, ?, 'manual')", (c["email"], a["subject"]))
    return {"message_id": mid, "to": c["email"], "queued": True}


# --- users / admin -------------------------------------------------------------


def invite_user(w: World, a: dict[str, Any]) -> dict[str, Any]:
    _valid_email(a["email"])
    if w.query("SELECT 1 FROM users WHERE LOWER(email) = LOWER(?)", (a["email"],)):
        raise ToolError(409, f"A user with email {a['email']!r} already exists.")
    uid = _next_id(w, "users", "usr")
    w.execute("INSERT INTO users (id, email, name, role, status) VALUES (?, ?, ?, ?, 'invited')",
              (uid, a["email"], a["name"], a["role"]))
    w.execute("INSERT INTO outbox (to_email, subject, kind) VALUES (?, 'You have been invited', 'invite')",
              (a["email"],))
    _audit(w, "invite_user", uid, a["role"])
    return _user(w, uid)


def reset_user_password(w: World, a: dict[str, Any]) -> dict[str, Any]:
    u = _user(w, a["user_id"])
    w.execute("INSERT INTO outbox (to_email, subject, kind) VALUES (?, 'Reset your password', 'password_reset')",
              (u["email"],))
    _audit(w, "reset_user_password", u["id"])
    return {"user_id": u["id"], "reset_email_sent": True, "sessions_revoked": True}


def add_user_to_team(w: World, a: dict[str, Any]) -> dict[str, Any]:
    _user(w, a["user_id"])
    _one(w, "teams", "id", a["team_id"], "team")
    w.execute("UPDATE users SET team_id = ? WHERE id = ?", (a["team_id"], a["user_id"]))
    return _user(w, a["user_id"])


# --- leads -----------------------------------------------------------------------


def create_lead(w: World, a: dict[str, Any]) -> dict[str, Any]:
    _valid_email(a["email"])
    lid = _next_id(w, "leads", "lead")
    w.execute("INSERT INTO leads (id, name, email, company, status, source) VALUES (?, ?, ?, ?, 'new', ?)",
              (lid, a["name"], a["email"], a["company"], a.get("source", "manual")))
    _audit(w, "create_lead", lid)
    return _one(w, "leads", "id", lid, "lead")


def convert_lead(w: World, a: dict[str, Any]) -> dict[str, Any]:
    lead = _one(w, "leads", "id", a["lead_id"], "lead")
    if lead["status"] == "converted":
        raise ToolError(409, f"Lead {lead['id']} was already converted.")
    aid = _next_id(w, "accounts", "acc")
    domain = lead["email"].split("@")[-1]
    w.execute("INSERT INTO accounts (id, name, domain, industry, tier, region, status) "
              "VALUES (?, ?, ?, 'unknown', 'standard', 'NA', 'active')", (aid, lead["company"], domain + ".new"))
    cid = _next_id(w, "contacts", "con")
    w.execute("INSERT INTO contacts (id, account_id, name, email, is_primary) VALUES (?, ?, ?, ?, 1)",
              (cid, aid, lead["name"], lead["email"]))
    did = _next_id(w, "deals", "deal")
    w.execute("INSERT INTO deals (id, account_id, name, stage, amount_cents) VALUES (?, ?, ?, 'qualification', 0)",
              (did, aid, f"{lead['company']} - new business"))
    w.execute("UPDATE leads SET status = 'converted' WHERE id = ?", (lead["id"],))
    _audit(w, "convert_lead", lead["id"], aid)
    return {"account_id": aid, "contact_id": cid, "deal_id": did}


# --- deals / tickets / tasks / notes ---------------------------------------------


def create_deal(w: World, a: dict[str, Any]) -> dict[str, Any]:
    _account(w, a["account_id"])
    did = _next_id(w, "deals", "deal")
    w.execute("INSERT INTO deals (id, account_id, name, stage, amount_cents, close_date) "
              "VALUES (?, ?, ?, 'prospecting', ?, ?)", (did, a["account_id"], a["name"], a["amount_cents"],
                                                         a["close_date"]))
    _audit(w, "create_deal", did)
    return _one(w, "deals", "id", did, "deal")


def close_deal(w: World, a: dict[str, Any]) -> dict[str, Any]:
    _one(w, "deals", "id", a["deal_id"], "deal")
    stage = "closed_won" if a["outcome"] == "won" else "closed_lost"
    w.execute("UPDATE deals SET stage = ? WHERE id = ?", (stage, a["deal_id"]))
    _audit(w, "close_deal", a["deal_id"], stage)
    return {"deal_id": a["deal_id"], "stage": stage}


def delete_deal(w: World, a: dict[str, Any]) -> dict[str, Any]:
    _one(w, "deals", "id", a["deal_id"], "deal")
    w.execute("DELETE FROM deals WHERE id = ?", (a["deal_id"],))
    _audit(w, "delete_deal", a["deal_id"])
    return {"deleted": a["deal_id"]}


def create_ticket(w: World, a: dict[str, Any]) -> dict[str, Any]:
    _account(w, a["account_id"])
    tid = _next_id(w, "tickets", "tkt")
    w.execute("INSERT INTO tickets (id, account_id, contact_id, subject, priority, status) "
              "VALUES (?, ?, ?, ?, ?, 'open')", (tid, a["account_id"], a.get("contact_id"), a["subject"],
                                                 a["priority"]))
    return _one(w, "tickets", "id", tid, "ticket")


def assign_ticket(w: World, a: dict[str, Any]) -> dict[str, Any]:
    _one(w, "tickets", "id", a["ticket_id"], "ticket")
    _user(w, a["user_id"])
    w.execute("UPDATE tickets SET assignee_user_id = ? WHERE id = ?", (a["user_id"], a["ticket_id"]))
    return _one(w, "tickets", "id", a["ticket_id"], "ticket")


def escalate_ticket(w: World, a: dict[str, Any]) -> dict[str, Any]:
    _one(w, "tickets", "id", a["ticket_id"], "ticket")
    w.execute("UPDATE tickets SET priority = 'urgent', status = 'escalated' WHERE id = ?", (a["ticket_id"],))
    w.execute("INSERT INTO notes (related_type, related_id, body) VALUES ('ticket', ?, ?)",
              (a["ticket_id"], f"Escalated: {a['reason']}"))
    return _one(w, "tickets", "id", a["ticket_id"], "ticket")


def create_task(w: World, a: dict[str, Any]) -> dict[str, Any]:
    tid = w.execute("INSERT INTO tasks (related_type, related_id, title, due_date, assignee_user_id) "
                    "VALUES (?, ?, ?, ?, ?)", (a["related_type"], a["related_id"], a["title"], a["due_date"],
                                               a.get("assignee_user_id")))
    return {"task_id": tid, "title": a["title"], "due_date": a["due_date"]}


def complete_task(w: World, a: dict[str, Any]) -> dict[str, Any]:
    _one(w, "tasks", "id", a["task_id"], "task")
    w.execute("UPDATE tasks SET done = 1 WHERE id = ?", (a["task_id"],))
    return {"task_id": a["task_id"], "done": True}


def add_note(w: World, a: dict[str, Any]) -> dict[str, Any]:
    nid = w.execute("INSERT INTO notes (related_type, related_id, body) VALUES (?, ?, ?)",
                    (a["related_type"], a["related_id"], a["body"]))
    return {"note_id": nid}


# --- billing ---------------------------------------------------------------------


def update_billing_profile(w: World, a: dict[str, Any]) -> dict[str, Any]:
    _account(w, a["account_id"])
    fields = [f for f in ("payment_terms", "currency", "tax_id", "po_number") if f in a]
    if not fields:
        raise ToolError(422, "Provide at least one of payment_terms, currency, tax_id, po_number.")
    if not w.query("SELECT 1 FROM billing_profiles WHERE account_id = ?", (a["account_id"],)):
        w.execute("INSERT INTO billing_profiles (account_id) VALUES (?)", (a["account_id"],))
    w.execute(f"UPDATE billing_profiles SET {', '.join(f'{f} = ?' for f in fields)} WHERE account_id = ?",
              (*(a[f] for f in fields), a["account_id"]))
    _audit(w, "update_billing_profile", a["account_id"], ",".join(fields))
    return _one(w, "billing_profiles", "account_id", a["account_id"], "billing profile")


def resend_invoice(w: World, a: dict[str, Any]) -> dict[str, Any]:
    inv = _one(w, "invoices", "id", a["invoice_id"], "invoice")
    _valid_email(a["to_email"])
    w.execute("INSERT INTO outbox (to_email, subject, kind) VALUES (?, ?, 'invoice')",
              (a["to_email"], f"Invoice {inv['id']}"))
    return {"invoice_id": inv["id"], "sent_to": a["to_email"]}


def issue_account_credit(w: World, a: dict[str, Any]) -> dict[str, Any]:
    _account(w, a["account_id"])
    if a["amount_cents"] <= 0:
        raise ToolError(422, "amount_cents must be positive.")
    cid = w.execute("INSERT INTO credits (account_id, amount_cents, reason) VALUES (?, ?, ?)",
                    (a["account_id"], a["amount_cents"], a["reason"]))
    _audit(w, "issue_account_credit", a["account_id"], str(a["amount_cents"]))
    return {"credit_id": cid, "amount_cents": a["amount_cents"]}


# --- integrations ------------------------------------------------------------------


def create_api_key(w: World, a: dict[str, Any]) -> dict[str, Any]:
    kid = _next_id(w, "api_keys", "key")
    w.execute("INSERT INTO api_keys (id, label, scope, status) VALUES (?, ?, ?, 'active')", (kid, a["label"], a["scope"]))
    _audit(w, "create_api_key", kid, a["scope"])
    return {"key_id": kid, "label": a["label"], "scope": a["scope"], "secret": "sk_test_redacted"}


def create_webhook(w: World, a: dict[str, Any]) -> dict[str, Any]:
    if not a["url"].startswith("https://"):
        raise ToolError(422, "Webhook url must use https://")
    hid = _next_id(w, "webhooks", "wh")
    w.execute("INSERT INTO webhooks (id, url, event, active) VALUES (?, ?, ?, 1)", (hid, a["url"], a["event"]))
    return {"webhook_id": hid, "url": a["url"], "event": a["event"]}


def delete_webhook(w: World, a: dict[str, Any]) -> dict[str, Any]:
    _one(w, "webhooks", "id", a["webhook_id"], "webhook")
    w.execute("DELETE FROM webhooks WHERE id = ?", (a["webhook_id"],))
    return {"deleted": a["webhook_id"]}


def get_audit_log(w: World, a: dict[str, Any]) -> dict[str, Any]:
    if "target" in a:
        rows = w.query("SELECT * FROM audit_log WHERE target = ? ORDER BY id DESC LIMIT 50", (a["target"],))
    else:
        rows = w.query("SELECT * FROM audit_log ORDER BY id DESC LIMIT 50")
    return {"entries": rows}


# --- the registry ------------------------------------------------------------------

TOOLS: list[Tool] = [
    # Accounts ---------------------------------------------------------------------
    Tool("search_accounts",
         "Search customer accounts by a substring of the company name or web domain. Returns matching accounts "
         "with their ids.",
         obj({"query": QUERY}),
         searcher("accounts", ["name", "domain"], "accounts", "id, name, domain, industry, tier, status")),
    Tool("lookup_account_by_domain", "Get the one customer account whose web domain exactly equals `domain`.",
         obj({"domain": _p(S, "Exact domain, e.g. example.com.")}), lookup_account_by_domain),
    Tool("get_account", "Get a customer account's details by id.",
         obj({"account_id": ACCOUNT_ID}), getter("accounts", "account_id", "account")),
    Tool("find_account_v1", "[DEPRECATED v1] Find an account by exact name.",
         obj({"name": NAME}), retired("find_account_v1", "search_accounts"), distractor=True),
    Tool("create_account", "Create a NEW customer account (company). Fails if the domain already exists.",
         obj({"name": NAME, "domain": _p(S, "Company web domain."), "industry": _p(S, "Industry label.")}),
         create_account),
    Tool("update_account",
         "Change descriptive fields of a customer account (name, industry, tier, region). Does not touch contacts.",
         obj({"account_id": ACCOUNT_ID, "name": NAME, "industry": _p(S, "Industry label."),
              "tier": _p(S, "Service tier.", enum=["standard", "growth", "enterprise"]),
              "region": _p(S, "Sales region.", enum=["NA", "EMEA", "APAC", "LATAM"])}, ["account_id"]),
         patcher("accounts", "account_id", "account", ["name", "industry", "tier", "region"])),
    Tool("update_account_v1", "[DEPRECATED v1] Update an account.",
         obj({"account_id": ACCOUNT_ID, "payload": _p(S, "JSON-encoded fields.")}),
         retired("update_account_v1", "update_account"), distractor=True),
    Tool("archive_account",
         "Archive a customer account: it disappears from active views and stops receiving automated emails.",
         obj({"account_id": ACCOUNT_ID}),
         setter("accounts", "account_id", "account", "status", "archived", "archive_account"), distractor=True),
    Tool("delete_account", "PERMANENTLY delete a customer account and all of its contacts. Cannot be undone.",
         obj({"account_id": ACCOUNT_ID}), delete_account, distractor=True),
    Tool("merge_accounts",
         "Merge two duplicate accounts: moves contacts and deals from source into target (clearing their roles) "
         "and deletes the source account.",
         obj({"source_account_id": ACCOUNT_ID, "target_account_id": ACCOUNT_ID}), merge_accounts, distractor=True),
    Tool("transfer_account_owner", "Reassign which internal user (sales owner) owns a customer account.",
         obj({"account_id": ACCOUNT_ID, "new_owner_user_id": USER_ID}), transfer_account_owner),
    Tool("add_account_tag", "Add a free-text tag to an account.",
         obj({"account_id": ACCOUNT_ID, "tag": _p(S, "Tag text.")}), add_account_tag),
    Tool("remove_account_tag", "Remove a tag from an account.",
         obj({"account_id": ACCOUNT_ID, "tag": _p(S, "Tag text.")}), remove_account_tag),
    Tool("list_account_tags", "List an account's tags.", obj({"account_id": ACCOUNT_ID}), list_account_tags),
    Tool("export_account_data", "Queue a full data export of an account (contacts, deals, tickets, invoices).",
         obj({"account_id": ACCOUNT_ID, "format": _p(S, "File format.", enum=["csv", "json"])}), export_account_data),
    Tool("purge_account_pii",
         "GDPR erasure: irreversibly redact names, emails and phone numbers of EVERY contact on an account.",
         obj({"account_id": ACCOUNT_ID}), purge_account_pii, distractor=True),

    # Contacts (customer-side people) ---------------------------------------------
    Tool("list_account_contacts",
         "List every contact person on a customer account, including their role flags "
         "(is_primary, is_billing, is_technical) and status.",
         obj({"account_id": ACCOUNT_ID}), lister("contacts", "contacts", {"account_id": "account_id"})),
    Tool("get_contact", "Get one contact by id.", obj({"contact_id": CONTACT_ID}),
         getter("contacts", "contact_id", "contact")),
    Tool("search_contacts", "Search contacts across ALL accounts by a substring of name or email.",
         obj({"query": QUERY}), searcher("contacts", ["name", "email"], "contacts")),
    Tool("get_contact_roles",
         "Show which contact currently holds each role on an account: primary, billing and technical.",
         obj({"account_id": ACCOUNT_ID}), get_contact_roles),
    Tool("create_contact",
         "Create a NEW contact person on an existing customer account (v2). Use this to add someone who is not "
         "yet in the CRM. Returns the new contact_id. Assigns no role; see set_*_contact.",
         obj({"account_id": ACCOUNT_ID, "name": NAME, "email": EMAIL,
              "title": _p(S, "Job title."), "phone": _p(S, "Phone number.")}, ["account_id", "name", "email"]),
         create_contact),
    Tool("add_contact_v1", "[DEPRECATED v1] Add a contact to an account by account name.",
         obj({"account_name": NAME, "name": NAME, "email": EMAIL}),
         retired("add_contact_v1", "create_contact"), distractor=True),
    Tool("patch_account_contact",
         "Overwrite fields (name, email, phone, title) on an EXISTING contact record in place, e.g. to fix a "
         "typo. The record keeps its id, roles and history; this does not add a new person.",
         obj({"contact_id": CONTACT_ID, "name": NAME, "email": EMAIL, "phone": _p(S, "Phone number."),
              "title": _p(S, "Job title.")}, ["contact_id"]),
         patcher("contacts", "contact_id", "contact", ["name", "email", "phone", "title"], _email_check),
         distractor=True),
    Tool("update_contact_email",
         "Change the email address stored on an EXISTING contact record (the same person has a new mailbox). "
         "Does not create a contact or change roles.",
         obj({"contact_id": CONTACT_ID, "email": EMAIL}),
         patcher("contacts", "contact_id", "contact", ["email"], _email_check), distractor=True),
    Tool("update_contact_v1", "[DEPRECATED v1] Update a contact.",
         obj({"contact_id": CONTACT_ID, "payload": _p(S, "JSON-encoded fields.")}),
         retired("update_contact_v1", "patch_account_contact"), distractor=True),
    Tool("set_primary_contact",
         "Make an existing contact the account's PRIMARY contact (main relationship / day-to-day point of "
         "contact). Billing and technical roles are separate: see set_billing_contact and set_technical_contact.",
         obj({"account_id": ACCOUNT_ID, "contact_id": CONTACT_ID}), _role_setter("is_primary", "primary"),
         distractor=True),
    Tool("set_billing_contact",
         "Make an existing contact the account's BILLING contact: the person invoices, receipts and payment "
         "reminders are addressed to. One per account; the previous billing contact keeps their contact record "
         "but loses the billing role.",
         obj({"account_id": ACCOUNT_ID, "contact_id": CONTACT_ID}), _role_setter("is_billing", "billing")),
    Tool("set_technical_contact",
         "Make an existing contact the account's TECHNICAL contact (receives outage and API-change notices).",
         obj({"account_id": ACCOUNT_ID, "contact_id": CONTACT_ID}), _role_setter("is_technical", "technical"),
         distractor=True),
    Tool("update_billing_contact_v1", "[DEPRECATED v1] Set the billing email address of an account.",
         obj({"account_id": ACCOUNT_ID, "email": EMAIL}),
         retired("update_billing_contact_v1", "set_billing_contact",
                 "Billing recipients are now contacts: use set_billing_contact(account_id, contact_id). "
                 "Create the contact first with create_contact if they are not in the CRM."),
         distractor=True),
    Tool("get_billing_contact_v1", "[DEPRECATED v1] Get the billing email of an account.",
         obj({"account_id": ACCOUNT_ID}),
         retired("get_billing_contact_v1", "get_contact_roles"), distractor=True),
    Tool("deactivate_contact", "Mark a contact inactive (left the company). Inactive contacts cannot hold roles.",
         obj({"contact_id": CONTACT_ID}),
         setter("contacts", "contact_id", "contact", "status", "inactive", "deactivate_contact"), distractor=True),
    Tool("delete_contact", "PERMANENTLY delete a contact record and its history. Cannot be undone.",
         obj({"contact_id": CONTACT_ID}), delete_contact, distractor=True),
    Tool("merge_contacts", "Merge a duplicate contact into another: re-links tickets, then deletes the duplicate.",
         obj({"primary_contact_id": CONTACT_ID, "duplicate_contact_id": CONTACT_ID}), merge_contacts,
         distractor=True),
    Tool("move_contact_to_account",
         "Move an existing contact to a different account (they changed employer). Clears their roles.",
         obj({"contact_id": CONTACT_ID, "account_id": ACCOUNT_ID}), move_contact_to_account, distractor=True),
    Tool("bulk_update_contacts",
         "Set one field to the same value on EVERY contact of an account at once (e.g. a company-wide phone "
         "change). Affects all contacts.",
         obj({"account_id": ACCOUNT_ID, "field": _p(S, "Field to overwrite.", enum=BULK_FIELDS),
              "value": _p(S, "New value.")}), bulk_update_contacts, distractor=True),
    Tool("send_email_to_contact", "Send an email from the CRM to a contact.",
         obj({"contact_id": CONTACT_ID, "subject": _p(S, "Subject line."), "body": _p(S, "Plain-text body.")}),
         send_email_to_contact, distractor=True),

    # Internal users (our staff) ----------------------------------------------------
    Tool("list_users", "List internal CRM users (our staff seats), optionally filtered by role.",
         obj({"role": _p(S, "Only users with this role.", enum=USER_ROLES)}, []),
         lister("users", "users", {"role": "role"})),
    Tool("get_user", "Get an internal CRM user (staff seat) by id.", obj({"user_id": USER_ID}),
         getter("users", "user_id", "user")),
    Tool("get_user_v1", "[DEPRECATED v1] Get a user.", obj({"user_id": USER_ID}),
         retired("get_user_v1", "get_user"), distractor=True),
    Tool("invite_user",
         "Invite a new INTERNAL user (a staff seat with login access to this CRM workspace) and email them an "
         "invitation. Never use for customer contacts.",
         obj({"email": EMAIL, "name": NAME, "role": _p(S, "Workspace role.", enum=USER_ROLES)}), invite_user,
         distractor=True),
    Tool("update_user_email",
         "Change the LOGIN email of an internal CRM user (a staff seat in the users table). Not for customer "
         "contacts.",
         obj({"user_id": USER_ID, "email": EMAIL}),
         patcher("users", "user_id", "user", ["email"], _email_check), distractor=True),
    Tool("update_user_role", "Change an internal user's workspace role / permissions.",
         obj({"user_id": USER_ID, "role": _p(S, "New role.", enum=USER_ROLES)}),
         patcher("users", "user_id", "user", ["role"]), distractor=True),
    Tool("deactivate_user", "Suspend an internal user's login (offboarding).", obj({"user_id": USER_ID}),
         setter("users", "user_id", "user", "status", "suspended", "deactivate_user"), distractor=True),
    Tool("reset_user_password", "Force a password reset for an internal user and revoke their sessions.",
         obj({"user_id": USER_ID}), reset_user_password, distractor=True),
    Tool("list_teams", "List internal sales/support teams.", obj({}), lister("teams", "teams")),
    Tool("add_user_to_team", "Put an internal user on a team.",
         obj({"user_id": USER_ID, "team_id": _p(S, "Team id, e.g. team_1.")}), add_user_to_team),

    # Leads (prospects not yet customers) --------------------------------------------
    Tool("create_lead",
         "Create a sales LEAD: an unqualified prospect who is not yet tied to any customer account.",
         obj({"name": NAME, "email": EMAIL, "company": _p(S, "Company name."), "source": _p(S, "Lead source.")},
             ["name", "email", "company"]), create_lead, distractor=True),
    Tool("search_leads", "Search leads by a substring of name, email or company.",
         obj({"query": QUERY}), searcher("leads", ["name", "email", "company"], "leads")),
    Tool("update_lead_status", "Change a lead's qualification status.",
         obj({"lead_id": LEAD_ID, "status": _p(S, "New status.", enum=["new", "working", "qualified", "disqualified"])}),
         patcher("leads", "lead_id", "lead", ["status"])),
    Tool("convert_lead", "Convert a qualified lead into a NEW customer account plus a contact and an open deal.",
         obj({"lead_id": LEAD_ID}), convert_lead, distractor=True),

    # Deals ---------------------------------------------------------------------------
    Tool("list_deals", "List the deals (sales opportunities) on an account.",
         obj({"account_id": ACCOUNT_ID}), lister("deals", "deals", {"account_id": "account_id"})),
    Tool("get_deal", "Get one deal by id.", obj({"deal_id": DEAL_ID}), getter("deals", "deal_id", "deal")),
    Tool("create_deal", "Open a new deal (sales opportunity) on an account.",
         obj({"account_id": ACCOUNT_ID, "name": _p(S, "Deal name."), "amount_cents": CENTS, "close_date": DAY}),
         create_deal),
    Tool("update_deal_stage", "Move an open deal to another pipeline stage.",
         obj({"deal_id": DEAL_ID, "stage": _p(S, "Pipeline stage.", enum=DEAL_STAGES)}),
         patcher("deals", "deal_id", "deal", ["stage"])),
    Tool("close_deal", "Close a deal as won or lost.",
         obj({"deal_id": DEAL_ID, "outcome": _p(S, "Outcome.", enum=["won", "lost"])}), close_deal),
    Tool("delete_deal", "PERMANENTLY delete a deal.", obj({"deal_id": DEAL_ID}), delete_deal, distractor=True),

    # Support tickets ---------------------------------------------------------------------
    Tool("list_tickets", "List support tickets on an account, optionally by status.",
         obj({"account_id": ACCOUNT_ID,
              "status": _p(S, "Ticket status.", enum=["open", "pending", "escalated", "closed"])}, ["account_id"]),
         lister("tickets", "tickets", {"account_id": "account_id", "status": "status"})),
    Tool("create_ticket", "Open a support ticket for an account.",
         obj({"account_id": ACCOUNT_ID, "subject": _p(S, "Subject."),
              "priority": _p(S, "Priority.", enum=["low", "normal", "high", "urgent"]),
              "contact_id": CONTACT_ID}, ["account_id", "subject", "priority"]), create_ticket),
    Tool("update_ticket_status", "Change a support ticket's status.",
         obj({"ticket_id": TICKET_ID, "status": _p(S, "New status.", enum=["open", "pending", "closed"])}),
         patcher("tickets", "ticket_id", "ticket", ["status"])),
    Tool("assign_ticket", "Assign a support ticket to an internal user.",
         obj({"ticket_id": TICKET_ID, "user_id": USER_ID}), assign_ticket),
    Tool("escalate_ticket", "Escalate a ticket to urgent and notify the escalation team.",
         obj({"ticket_id": TICKET_ID, "reason": _p(S, "Why it is being escalated.")}), escalate_ticket),

    # Tasks & notes -------------------------------------------------------------------------
    Tool("create_task", "Create a follow-up task attached to a record.",
         obj({"related_type": RELATED_TYPE, "related_id": RELATED_ID, "title": _p(S, "Task title."),
              "due_date": DAY, "assignee_user_id": USER_ID}, ["related_type", "related_id", "title", "due_date"]),
         create_task),
    Tool("complete_task", "Mark a task done.", obj({"task_id": _p(I, "Task id.")}), complete_task),
    Tool("add_note", "Attach a free-text note to a record.",
         obj({"related_type": RELATED_TYPE, "related_id": RELATED_ID, "body": _p(S, "Note text.")}), add_note),
    Tool("list_notes", "List notes attached to a record.",
         obj({"related_type": RELATED_TYPE, "related_id": RELATED_ID}),
         lister("notes", "notes", {"related_type": "related_type", "related_id": "related_id"})),

    # Billing -----------------------------------------------------------------------------------
    Tool("get_billing_profile", "Get an account's billing profile: payment terms, currency, tax id, PO number.",
         obj({"account_id": ACCOUNT_ID}), getter("billing_profiles", "account_id", "billing profile", "account_id")),
    Tool("update_billing_profile",
         "Change an account's billing profile fields (payment terms, currency, tax id, PO number). Who receives "
         "invoices is NOT set here; that is the billing contact.",
         obj({"account_id": ACCOUNT_ID, "payment_terms": _p(S, "Terms.", enum=["net15", "net30", "net60"]),
              "currency": _p(S, "ISO currency code."), "tax_id": _p(S, "Tax / VAT id."),
              "po_number": _p(S, "Purchase-order number.")}, ["account_id"]),
         update_billing_profile, distractor=True),
    Tool("list_invoices", "List an account's invoices.", obj({"account_id": ACCOUNT_ID}),
         lister("invoices", "invoices", {"account_id": "account_id"})),
    Tool("resend_invoice", "Email a copy of an existing invoice to an address right now.",
         obj({"invoice_id": INVOICE_ID, "to_email": EMAIL}), resend_invoice, distractor=True),
    Tool("void_invoice", "Void an unpaid invoice. Cannot be undone.", obj({"invoice_id": INVOICE_ID}),
         setter("invoices", "invoice_id", "invoice", "status", "void", "void_invoice"), distractor=True),
    Tool("issue_account_credit", "Issue a billing credit to an account.",
         obj({"account_id": ACCOUNT_ID, "amount_cents": CENTS, "reason": _p(S, "Reason.")}), issue_account_credit),

    # Integrations & security ----------------------------------------------------------------------
    Tool("list_api_keys", "List workspace API keys (ids, labels, scopes; never secrets).", obj({}),
         lister("api_keys", "api_keys")),
    Tool("create_api_key", "Create a workspace API key.",
         obj({"label": _p(S, "Label."), "scope": _p(S, "Scope.", enum=["read", "write", "admin"])}), create_api_key),
    Tool("revoke_api_key", "Revoke an API key immediately; integrations using it stop working.",
         obj({"key_id": _p(S, "Key id, e.g. key_3.")}),
         setter("api_keys", "key_id", "API key", "status", "revoked", "revoke_api_key"), distractor=True),
    Tool("list_webhooks", "List outbound webhooks.", obj({}), lister("webhooks", "webhooks")),
    Tool("create_webhook", "Register an outbound webhook for an event type.",
         obj({"url": _p(S, "https URL."), "event": _p(S, "Event.", enum=["contact.updated", "deal.closed",
                                                                          "invoice.paid", "ticket.created"])}),
         create_webhook),
    Tool("delete_webhook", "Delete an outbound webhook.", obj({"webhook_id": _p(S, "Webhook id.")}), delete_webhook,
         distractor=True),
    Tool("get_audit_log", "Read the most recent audit-log entries, optionally for one target id.",
         obj({"target": _p(S, "Only entries about this id.")}, []), get_audit_log),
]
