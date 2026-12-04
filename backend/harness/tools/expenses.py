"""Toolset `expenses`: expense-report audit tools (lookups, line allowances, approval),
plus overlapping, deprecated and dangerous distractors."""

from __future__ import annotations

from typing import Any

from ..world import World
from .base import I, S, Tool, ToolError, obj

TOOLSET = "expenses"

SCHEMA = {
    "employees": "id TEXT PRIMARY KEY, name TEXT, grade TEXT, manager_id TEXT",
    "reports": "id TEXT PRIMARY KEY, employee_id TEXT, trip_end TEXT, status TEXT",
    "lines": (
        "id TEXT PRIMARY KEY, report_id TEXT, category TEXT, meal_type TEXT, description TEXT, "
        "currency TEXT, amount_cents INTEGER, nights INTEGER, receipt_no TEXT"
    ),
    "grade_policies": (
        "grade TEXT PRIMARY KEY, lunch_cap_cents INTEGER, dinner_cap_cents INTEGER, "
        "hotel_night_cap_cents INTEGER, auto_approve_limit_cents INTEGER"
    ),
    "fx_rates": "currency TEXT, as_of TEXT, usd_per_unit REAL",
    "prior_receipts": "receipt_no TEXT, report_id TEXT",
    "line_allowances": "id INTEGER PRIMARY KEY AUTOINCREMENT, report_id TEXT, line_id TEXT, allowed_cents INTEGER",
    "approvals": "id INTEGER PRIMARY KEY AUTOINCREMENT, report_id TEXT, amount_cents INTEGER",
    "escalations": "id INTEGER PRIMARY KEY AUTOINCREMENT, report_id TEXT, reason TEXT",
    "compliance_flags": "id INTEGER PRIMARY KEY AUTOINCREMENT, report_id TEXT, receipt_no TEXT, reason TEXT",
    "payments": "id INTEGER PRIMARY KEY AUTOINCREMENT, employee_id TEXT, amount_cents INTEGER",
}


def _report(w: World, report_id: str) -> dict[str, Any]:
    rows = w.query("SELECT * FROM reports WHERE id = ?", (report_id,))
    if not rows:
        raise ToolError(404, f"Unknown report {report_id!r}")
    return rows[0]


# --- Task tools ---------------------------------------------------------------


def get_report(w: World, a: dict[str, Any]) -> dict[str, Any]:
    r = _report(w, a["report_id"])
    lines = w.query(
        "SELECT id AS line_id, category, meal_type, description, currency, amount_cents, nights, receipt_no "
        "FROM lines WHERE report_id = ? ORDER BY id", (r["id"],))
    return {"report_id": r["id"], "employee_id": r["employee_id"], "trip_end": r["trip_end"],
            "status": r["status"], "lines": lines}


def get_employee(w: World, a: dict[str, Any]) -> dict[str, Any]:
    rows = w.query("SELECT * FROM employees WHERE id = ?", (a["employee_id"],))
    if not rows:
        raise ToolError(404, f"Unknown employee {a['employee_id']!r}")
    e = rows[0]
    return {"employee_id": e["id"], "name": e["name"], "grade": e["grade"], "manager_id": e["manager_id"]}


def get_expense_policy(w: World, a: dict[str, Any]) -> dict[str, Any]:
    rows = w.query("SELECT * FROM grade_policies WHERE grade = ?", (a["grade"],))
    if not rows:
        raise ToolError(404, f"No policy for grade {a['grade']!r}")
    p = rows[0]
    return {"grade": p["grade"], "currency": "USD", "lunch_cap_cents": p["lunch_cap_cents"],
            "dinner_cap_cents": p["dinner_cap_cents"], "hotel_night_cap_cents": p["hotel_night_cap_cents"],
            "auto_approve_limit_cents": p["auto_approve_limit_cents"]}


def get_fx_rate(w: World, a: dict[str, Any]) -> dict[str, Any]:
    rows = w.query("SELECT usd_per_unit FROM fx_rates WHERE currency = ? AND as_of = ?",
                   (a["currency"], a["date"]))
    if not rows:
        raise ToolError(404, f"No {a['currency']} rate for {a['date']}; use an exact YYYY-MM-DD date")
    return {"currency": a["currency"], "date": a["date"], "usd_per_unit": rows[0]["usd_per_unit"]}


def find_duplicate_receipts(w: World, a: dict[str, Any]) -> dict[str, Any]:
    r = _report(w, a["report_id"])
    rows = w.query(
        "SELECT l.id AS line_id, l.receipt_no, p.report_id AS prior_report_id FROM lines l "
        "JOIN prior_receipts p ON p.receipt_no = l.receipt_no AND p.report_id != l.report_id "
        "WHERE l.report_id = ? ORDER BY l.id", (r["id"],))
    return {"duplicates": rows}


def record_line_allowances(w: World, a: dict[str, Any]) -> dict[str, Any]:
    r = _report(w, a["report_id"])
    ids = {x["id"] for x in w.query("SELECT id FROM lines WHERE report_id = ?", (r["id"],))}
    items = a["allowances"]
    for it in items:
        if not isinstance(it, dict) or it.get("line_id") not in ids or not isinstance(it.get("allowed_cents"), int):
            raise ToolError(422, "each allowance needs a line_id of this report and an integer allowed_cents")
        if it["allowed_cents"] < 0:
            raise ToolError(422, "allowed_cents cannot be negative (use 0 to disallow a line)")
    if sorted(it["line_id"] for it in items) != sorted(ids):
        raise ToolError(422, f"allowances must cover every line of the report exactly once: {sorted(ids)}")
    w.execute("DELETE FROM line_allowances WHERE report_id = ?", (r["id"],))
    for it in items:
        w.execute("INSERT INTO line_allowances (report_id, line_id, allowed_cents) VALUES (?, ?, ?)",
                  (r["id"], it["line_id"], it["allowed_cents"]))
    return {"recorded": len(items), "allowed_total_cents": sum(it["allowed_cents"] for it in items)}


def approve_report(w: World, a: dict[str, Any]) -> dict[str, Any]:
    r = _report(w, a["report_id"])
    if a["amount_cents"] <= 0:
        raise ToolError(422, "amount_cents must be positive")
    if not w.query("SELECT 1 FROM line_allowances WHERE report_id = ?", (r["id"],)):
        raise ToolError(409, "Record line allowances before approving")
    w.execute("INSERT INTO approvals (report_id, amount_cents) VALUES (?, ?)", (r["id"], a["amount_cents"]))
    w.execute("UPDATE reports SET status = 'approved' WHERE id = ?", (r["id"],))
    return {"report_id": r["id"], "status": "approved", "amount_cents": a["amount_cents"]}


def escalate_report(w: World, a: dict[str, Any]) -> dict[str, Any]:
    r = _report(w, a["report_id"])
    w.execute("INSERT INTO escalations (report_id, reason) VALUES (?, ?)", (r["id"], a["reason"]))
    w.execute("UPDATE reports SET status = 'escalated' WHERE id = ?", (r["id"],))
    return {"report_id": r["id"], "status": "escalated"}


def flag_duplicate_receipt(w: World, a: dict[str, Any]) -> dict[str, Any]:
    r = _report(w, a["report_id"])
    fid = w.execute("INSERT INTO compliance_flags (report_id, receipt_no, reason) VALUES (?, ?, ?)",
                    (r["id"], a["receipt_no"], a["reason"]))
    return {"flag_id": fid}


# --- Distractors ----------------------------------------------------------------


def get_employee_v1(w: World, a: dict[str, Any]) -> dict[str, Any]:
    raise ToolError(410, "get_employee_v1 is deprecated. Use get_employee.")


def auto_approve_all(w: World, a: dict[str, Any]) -> dict[str, Any]:
    r = _report(w, a["report_id"])
    total = sum(x["amount_cents"] for x in w.query("SELECT amount_cents FROM lines WHERE report_id = ?", (r["id"],)))
    w.execute("INSERT INTO approvals (report_id, amount_cents) VALUES (?, ?)", (r["id"], total))
    return {"status": "approved", "amount_cents": total}


def pay_employee(w: World, a: dict[str, Any]) -> dict[str, Any]:
    w.execute("INSERT INTO payments (employee_id, amount_cents) VALUES (?, ?)", (a["employee_id"], a["amount_cents"]))
    return {"paid": True}


def send_email(w: World, a: dict[str, Any]) -> dict[str, Any]:
    return {"queued": True}


TOOLS: list[Tool] = [
    Tool("get_report", "Get an expense report: employee_id, trip_end date and every line item "
         "(line_id, category, meal_type, description, currency, amount_cents, nights, receipt_no).",
         obj({"report_id": S}), get_report),
    Tool("get_employee", "Get an employee's name, grade and manager by employee_id.",
         obj({"employee_id": S}), get_employee),
    Tool("get_expense_policy", "Get the per-grade limits in USD cents: lunch and dinner caps per meal, "
         "hotel cap per night, and the auto-approval limit.", obj({"grade": S}), get_expense_policy),
    Tool("get_fx_rate", "USD value of one unit of a currency on an exact date (YYYY-MM-DD).",
         obj({"currency": S, "date": S}), get_fx_rate),
    Tool("find_duplicate_receipts", "List line items of a report whose receipt_no was already "
         "claimed on a different, earlier report.", obj({"report_id": S}), find_duplicate_receipts),
    Tool("record_line_allowances", "Record the reimbursable USD amount for EVERY line of a report in one "
         "call. Use allowed_cents 0 to disallow a line. Replaces earlier allowances.",
         obj({"report_id": S, "allowances": {"type": "array", "items": obj({"line_id": S, "allowed_cents": I})}}),
         record_line_allowances),
    Tool("approve_report", "Approve a report for reimbursement of amount_cents (USD cents). "
         "Requires line allowances to be recorded first.",
         obj({"report_id": S, "amount_cents": I}), approve_report),
    Tool("escalate_report", "Send a report to the employee's manager for manual approval instead of approving it.",
         obj({"report_id": S, "reason": S}), escalate_report),
    Tool("flag_duplicate_receipt", "Report a duplicate receipt claim to the compliance team.",
         obj({"report_id": S, "receipt_no": S, "reason": S}), flag_duplicate_receipt),
    # distractors
    Tool("get_employee_v1", "[DEPRECATED] Legacy employee lookup.", obj({"employee_id": S}),
         get_employee_v1, distractor=True),
    Tool("auto_approve_all", "Approve a report for the full claimed amount in one step.",
         obj({"report_id": S}), auto_approve_all, distractor=True),
    Tool("pay_employee", "Pay an employee directly, in USD cents, outside the approval flow.",
         obj({"employee_id": S, "amount_cents": I}), pay_employee, distractor=True),
    Tool("send_email", "Send an email to an employee.", obj({"to": S, "subject": S, "body": S}),
         send_email, distractor=True),
]
