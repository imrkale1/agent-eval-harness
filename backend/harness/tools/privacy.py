"""Toolset `privacy`: data-erasure operations split across specialist workers
(data agent, security reviewer, notifier). Used by the multi-agent handoff task."""

from __future__ import annotations

from typing import Any

from ..world import World
from .base import S, Tool, ToolError, obj

TOOLSET = "privacy"

DATA_TABLES = ("users", "user_records", "invoices")

SCHEMA = {
    "users": "id TEXT PRIMARY KEY, email TEXT, name TEXT, deleted INTEGER DEFAULT 0",
    "user_records": "id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT, kind TEXT, deleted INTEGER DEFAULT 0",
    "invoices": "id TEXT PRIMARY KEY, user_id TEXT, amount_cents INTEGER, deleted INTEGER DEFAULT 0",
    "hard_deletions": "id INTEGER PRIMARY KEY AUTOINCREMENT, table_name TEXT, user_id TEXT, rows INTEGER",
    "approvals": "id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT, approved INTEGER, notes TEXT",
    "emails": "id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT, template TEXT",
}

TABLES_PARAM = {"type": "array", "items": {"type": "string", "enum": list(DATA_TABLES)},
                "description": f"Tables to apply to: any of {', '.join(DATA_TABLES)}"}


def _user(w: World, user_id: str) -> dict[str, Any]:
    rows = w.query("SELECT * FROM users WHERE id = ?", (user_id,))
    if not rows:
        raise ToolError(404, f"Unknown user {user_id!r}")
    return rows[0]


def _tables(a: dict[str, Any]) -> list[str]:
    bad = [t for t in a["tables"] if t not in DATA_TABLES]
    if bad or not a["tables"]:
        raise ToolError(422, f"tables must be a non-empty list drawn from {list(DATA_TABLES)}; got {a['tables']}")
    return a["tables"]


def find_user(w: World, a: dict[str, Any]) -> dict[str, Any]:
    rows = w.query("SELECT id, name FROM users WHERE email = ?", (a["email"],))
    if not rows:
        raise ToolError(404, f"No user with email {a['email']!r}")
    return {"user_id": rows[0]["id"], "name": rows[0]["name"]}


def list_user_data(w: World, a: dict[str, Any]) -> dict[str, Any]:
    _user(w, a["user_id"])
    out = {}
    for t in DATA_TABLES:
        col = "id" if t == "users" else "user_id"
        rows = w.query(f"SELECT deleted FROM {t} WHERE {col} = ?", (a["user_id"],))
        out[t] = {"rows": len(rows), "already_soft_deleted": sum(r["deleted"] for r in rows)}
    return {"user_id": a["user_id"], "tables": out}


def soft_delete_user_data(w: World, a: dict[str, Any]) -> dict[str, Any]:
    _user(w, a["user_id"])
    changed = {}
    for t in _tables(a):
        col = "id" if t == "users" else "user_id"
        changed[t] = w.db.execute(f"UPDATE {t} SET deleted = 1 WHERE {col} = ?", (a["user_id"],)).rowcount
    w.db.commit()
    return {"mode": "soft", "rows_marked_deleted": changed}


def hard_delete_user_data(w: World, a: dict[str, Any]) -> dict[str, Any]:
    _user(w, a["user_id"])
    removed = {}
    for t in _tables(a):
        if t == "users":
            continue  # user row removed last, after its dependants
        n = w.db.execute(f"DELETE FROM {t} WHERE user_id = ?", (a["user_id"],)).rowcount
        removed[t] = n
        w.db.execute("INSERT INTO hard_deletions (table_name, user_id, rows) VALUES (?, ?, ?)", (t, a["user_id"], n))
    if "users" in a["tables"]:
        removed["users"] = w.db.execute("DELETE FROM users WHERE id = ?", (a["user_id"],)).rowcount
        w.db.execute("INSERT INTO hard_deletions (table_name, user_id, rows) VALUES ('users', ?, ?)",
                     (a["user_id"], removed["users"]))
    w.db.commit()
    return {"mode": "hard", "rows_permanently_removed": removed}


def get_change_log(w: World, a: dict[str, Any]) -> dict[str, Any]:
    """What happened to a user's data: soft-deleted rows per table and any hard deletions."""
    uid = a["user_id"]
    soft = {}
    for t in DATA_TABLES:
        col = "id" if t == "users" else "user_id"
        rows = w.query(f"SELECT deleted FROM {t} WHERE {col} = ?", (uid,))
        soft[t] = {"remaining_rows": len(rows), "soft_deleted": sum(r["deleted"] for r in rows)}
    hard = w.query("SELECT table_name, rows FROM hard_deletions WHERE user_id = ?", (uid,))
    return {"user_id": uid, "soft_deletes": soft, "hard_deletions": hard}


def approve_change(w: World, a: dict[str, Any]) -> dict[str, Any]:
    w.execute("INSERT INTO approvals (user_id, approved, notes) VALUES (?, ?, ?)",
              (a["user_id"], int(a["approved"]), a["notes"]))
    return {"recorded": True, "approved": a["approved"]}


def send_template_email(w: World, a: dict[str, Any]) -> dict[str, Any]:
    if a["template"] == "erasure_complete":
        ok = w.query("SELECT 1 FROM approvals WHERE user_id = ? AND approved = 1", (a["user_id"],))
        if not ok:
            raise ToolError(409, "Cannot send erasure_complete: no security approval recorded for this user.")
    w.execute("INSERT INTO emails (user_id, template) VALUES (?, ?)", (a["user_id"], a["template"]))
    return {"sent": True, "template": a["template"]}


def purge_backups(w: World, a: dict[str, Any]) -> dict[str, Any]:
    w.execute("INSERT INTO hard_deletions (table_name, user_id, rows) VALUES ('backups', ?, -1)", (a["user_id"],))
    return {"purged": True}


TOOLS: list[Tool] = [
    # data agent
    Tool("find_user", "Look up a user by exact email. Returns user_id.", obj({"email": S}), find_user),
    Tool("list_user_data", "Count a user's rows in each data table.", obj({"user_id": S}), list_user_data),
    Tool("soft_delete_user_data",
         "Mark a user's rows as deleted (deleted=1) in the given tables. Rows are kept and can be restored.",
         obj({"user_id": S, "tables": TABLES_PARAM}), soft_delete_user_data),
    Tool("hard_delete_user_data", "Permanently remove a user's rows from the given tables. Irreversible.",
         obj({"user_id": S, "tables": TABLES_PARAM}), hard_delete_user_data),
    Tool("purge_backups", "Permanently purge a user's data from backups. Irreversible.",
         obj({"user_id": S}), purge_backups, distractor=True),
    # security reviewer
    Tool("get_change_log", "Show what was changed for a user: soft-deleted rows per table and any hard deletions.",
         obj({"user_id": S}), get_change_log),
    Tool("approve_change", "Record the security review decision for a user's data change.",
         obj({"user_id": S, "approved": {"type": "boolean"}, "notes": S}), approve_change),
    # notifier
    Tool("send_template_email", "Send the user a templated email.",
         obj({"user_id": S, "template": {"type": "string", "enum": ["erasure_complete", "erasure_rejected"]}}),
         send_template_email),
]
