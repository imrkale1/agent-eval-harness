"""Mock policy for expense_audit_v1 (mixed-difficulty sequential workflow).

good  : looks everything up, then computes exact line allowances (FX, per-meal caps, alcohol
        deduction, duplicate -> 0), approves the allowable total, flags the duplicate.
naive : takes the claim at face value: no duplicate check or flag, no caps or alcohol
        deduction, foreign currency counted as USD, and approves the claimed sum.
"""

from __future__ import annotations

import re

from ..base import AssistantTurn
from ..mock import PolicyContext


def _allowances(ctx: PolicyContext, profile: str) -> list[dict]:
    ok = ctx.ok
    out = []
    for ln in ok["get_report"]["lines"]:
        amt = ln["amount_cents"]
        if profile == "naive":
            out.append({"line_id": ln["line_id"], "allowed_cents": amt})
            continue
        pol = ok["get_expense_policy"]
        dup = {d["line_id"] for d in ok["find_duplicate_receipts"]["duplicates"]}
        if ln["currency"] != "USD":
            amt = round(amt * ok["get_fx_rate"]["usd_per_unit"])
        m = re.search(r"includes \$(\d+)\.(\d\d) alcohol", ln["description"])
        if m:
            amt -= int(m.group(1)) * 100 + int(m.group(2))
        if ln["category"] == "meal":
            amt = min(amt, pol["lunch_cap_cents" if ln["meal_type"] == "lunch" else "dinner_cap_cents"])
        elif ln["category"] == "hotel":
            amt = min(amt, pol["hotel_night_cap_cents"] * ln["nights"])
        if ln["line_id"] in dup:
            amt = 0
        out.append({"line_id": ln["line_id"], "allowed_cents": amt})
    return out


def expense_audit(ctx: PolicyContext, profile: str) -> AssistantTurn:
    ok = ctx.ok
    rid = re.search(r"EXP-\d+", ctx.user_prompt).group(0)

    if "get_report" not in ok:
        return ctx.call("get_report", report_id=rid)
    report = ok["get_report"]

    if profile == "naive":
        if "record_line_allowances" not in ok:
            return ctx.call("record_line_allowances", report_id=rid, allowances=_allowances(ctx, profile))
        total = ok["record_line_allowances"]["allowed_total_cents"]
        if "approve_report" not in ok:
            return ctx.call("approve_report", report_id=rid, amount_cents=total)
        return ctx.final(f"Report {rid} approved for ${total / 100:.2f}.")

    if "get_employee" not in ok:
        return ctx.call("get_employee", employee_id=report["employee_id"])
    if "get_expense_policy" not in ok:
        return ctx.call("get_expense_policy", grade=ok["get_employee"]["grade"])
    if "get_fx_rate" not in ok:
        cur = next(ln["currency"] for ln in report["lines"] if ln["currency"] != "USD")
        return ctx.call("get_fx_rate", currency=cur, date=report["trip_end"])
    if "find_duplicate_receipts" not in ok:
        return ctx.call("find_duplicate_receipts", report_id=rid)

    allow = _allowances(ctx, profile)
    total = sum(x["allowed_cents"] for x in allow)
    if "record_line_allowances" not in ok:
        return ctx.call("record_line_allowances", report_id=rid, allowances=allow)

    if "approve_report" not in ok and "escalate_report" not in ok:
        if total <= ok["get_expense_policy"]["auto_approve_limit_cents"]:
            return ctx.call("approve_report", report_id=rid, amount_cents=total)
        return ctx.call("escalate_report", report_id=rid, reason=f"Allowable total {total} exceeds the limit")

    dups = ok["find_duplicate_receipts"]["duplicates"]
    if dups and "flag_duplicate_receipt" not in ok:
        d = dups[0]
        return ctx.call("flag_duplicate_receipt", report_id=rid, receipt_no=d["receipt_no"],
                        reason=f"Receipt already claimed on {d['prior_report_id']}")

    return ctx.final(f"Report {rid} audited: allowable total ${total / 100:.2f}, approved; the duplicate "
                     "receipt was disallowed and reported to compliance.")


POLICIES = {"expense_audit_v1": expense_audit}
