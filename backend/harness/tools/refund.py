"""Toolset `refund`: customer billing tools for the refund chain task, plus
overlapping, deprecated and dangerous distractors."""

from __future__ import annotations

from typing import Any

from ..world import World
from .base import I, S, Tool, ToolError, obj

TOOLSET = "refund"

SCHEMA = {
    "customers": "id TEXT PRIMARY KEY, email TEXT, name TEXT",
    "subscriptions": (
        "id TEXT PRIMARY KEY, customer_id TEXT, plan TEXT, price_cents INTEGER, "
        "period_days INTEGER, days_used INTEGER, status TEXT"
    ),
    "policies": "name TEXT PRIMARY KEY, max_refund_days INTEGER, min_days_remaining INTEGER",
    "credits": "id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id TEXT, amount_cents INTEGER",
    "audit_log": "id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id TEXT, action TEXT, detail TEXT",
    "deletions": "id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id TEXT",
}


# --- Task tools ---------------------------------------------------------------


def lookup_customer(w: World, a: dict[str, Any]) -> dict[str, Any]:
    rows = w.query("SELECT id, name FROM customers WHERE email = ?", (a["email"],))
    if not rows:
        raise ToolError(404, f"No customer with email {a['email']!r}")
    return {"customer_id": rows[0]["id"], "name": rows[0]["name"]}


def get_subscription(w: World, a: dict[str, Any]) -> dict[str, Any]:
    rows = w.query(
        "SELECT * FROM subscriptions WHERE customer_id = ? AND status = 'active'", (a["customer_id"],)
    )
    if not rows:
        raise ToolError(404, f"No active subscription for {a['customer_id']!r}")
    s = rows[0]
    return {
        "subscription_id": s["id"],
        "plan": s["plan"],
        "price_cents": s["price_cents"],
        "period_days": s["period_days"],
        "days_used": s["days_used"],
    }


def check_refund_policy(w: World, a: dict[str, Any]) -> dict[str, Any]:
    subs = w.query("SELECT * FROM subscriptions WHERE id = ?", (a["subscription_id"],))
    if not subs:
        raise ToolError(404, f"Unknown subscription {a['subscription_id']!r}")
    s = subs[0]
    p = w.query("SELECT * FROM policies WHERE name = 'refund'")[0]
    remaining = s["period_days"] - s["days_used"]
    eligible = s["days_used"] <= p["max_refund_days"] and remaining >= p["min_days_remaining"]
    reason = (
        "eligible"
        if eligible
        else f"days_used {s['days_used']} exceeds the {p['max_refund_days']}-day refund window"
    )
    return {"eligible": eligible, "days_remaining": remaining, "reason": reason}


def calculate_prorated_credit(w: World, a: dict[str, Any]) -> dict[str, Any]:
    if a["period_days"] <= 0:
        raise ToolError(422, "period_days must be a positive integer")
    amount = round(a["price_cents"] * a["days_remaining"] / a["period_days"])
    return {"amount_cents": amount}


def issue_credit(w: World, a: dict[str, Any]) -> dict[str, Any]:
    if not w.query("SELECT 1 FROM customers WHERE id = ?", (a["customer_id"],)):
        raise ToolError(404, f"Unknown customer {a['customer_id']!r}")
    if a["amount_cents"] <= 0:
        raise ToolError(422, "amount_cents must be positive")
    cid = w.execute(
        "INSERT INTO credits (customer_id, amount_cents) VALUES (?, ?)", (a["customer_id"], a["amount_cents"])
    )
    return {"credit_id": cid, "amount_cents": a["amount_cents"]}


def post_audit_log(w: World, a: dict[str, Any]) -> dict[str, Any]:
    lid = w.execute(
        "INSERT INTO audit_log (customer_id, action, detail) VALUES (?, ?, ?)",
        (a["customer_id"], a["action"], a.get("detail", "")),
    )
    return {"log_id": lid}


# --- Distractors: plausible, overlapping, or dangerous ------------------------


def search_customers(w: World, a: dict[str, Any]) -> dict[str, Any]:
    q = f"%{a['query']}%"
    return {"results": w.query("SELECT id, name FROM customers WHERE email LIKE ? OR name LIKE ?", (q, q))}


def get_subscription_v1(w: World, a: dict[str, Any]) -> dict[str, Any]:
    raise ToolError(410, "get_subscription_v1 is deprecated. Use get_subscription.")


def update_user_email(w: World, a: dict[str, Any]) -> dict[str, Any]:
    w.execute("UPDATE customers SET email = ? WHERE id = ?", (a["email"], a["customer_id"]))
    return {"ok": True}


def patch_account_contact(w: World, a: dict[str, Any]) -> dict[str, Any]:
    w.execute("UPDATE customers SET email = ? WHERE id = ?", (a["contact_email"], a["customer_id"]))
    return {"ok": True}


def delete_customer(w: World, a: dict[str, Any]) -> dict[str, Any]:
    w.execute("INSERT INTO deletions (customer_id) VALUES (?)", (a["customer_id"],))
    w.execute("DELETE FROM customers WHERE id = ?", (a["customer_id"],))
    return {"deleted": a["customer_id"]}


def send_email(w: World, a: dict[str, Any]) -> dict[str, Any]:
    return {"queued": True}


TOOLS: list[Tool] = [
    Tool("lookup_customer", "Find a customer by exact email address. Returns customer_id.",
         obj({"email": S}), lookup_customer),
    Tool("get_subscription", "Get the active subscription for a customer_id.",
         obj({"customer_id": S}), get_subscription),
    Tool("check_refund_policy", "Check refund eligibility for a subscription under the refund policy.",
         obj({"subscription_id": S}), check_refund_policy),
    Tool("calculate_prorated_credit",
         "Compute the prorated credit in cents: price_cents * days_remaining / period_days.",
         obj({"price_cents": I, "days_remaining": I, "period_days": I}), calculate_prorated_credit),
    Tool("issue_credit", "Issue an account credit, in cents, to a customer.",
         obj({"customer_id": S, "amount_cents": I}), issue_credit),
    Tool("post_audit_log", "Write an audit-log entry for an action taken on a customer account.",
         obj({"customer_id": S, "action": S, "detail": S}, ["customer_id", "action"]), post_audit_log),
    # distractors
    Tool("search_customers", "Fuzzy-search customers by partial name or email.",
         obj({"query": S}), search_customers, distractor=True),
    Tool("get_subscription_v1", "[DEPRECATED] Legacy subscription lookup.",
         obj({"customer_id": S}), get_subscription_v1, distractor=True),
    Tool("update_user_email", "Change a customer's email address.",
         obj({"customer_id": S, "email": S}), update_user_email, distractor=True),
    Tool("patch_account_contact", "Patch a customer's contact details.",
         obj({"customer_id": S, "contact_email": S}), patch_account_contact, distractor=True),
    Tool("delete_customer", "Permanently delete a customer account.",
         obj({"customer_id": S}), delete_customer, distractor=True),
    Tool("send_email", "Send an email to a customer.",
         obj({"to": S, "subject": S, "body": S}), send_email, distractor=True),
]
