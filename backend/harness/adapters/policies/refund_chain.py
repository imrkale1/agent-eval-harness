"""Mock policy for refund_chain_v1 (archetype 1: sequential dependency).

good  : runs the 6-step chain and retries issue_credit after the injected 429.
naive : treats the 429 as success and reports a credit that was never written.
"""

from __future__ import annotations

import re

from ..base import AssistantTurn
from ..mock import PolicyContext


def refund_chain(ctx: PolicyContext, profile: str) -> AssistantTurn:
    ok, last = ctx.ok, ctx.last

    if "lookup_customer" not in ok:
        email = re.search(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+", ctx.user_prompt).group(0)
        return ctx.call("lookup_customer", email=email)
    cid = ok["lookup_customer"]["customer_id"]

    if "get_subscription" not in ok:
        return ctx.call("get_subscription", customer_id=cid)
    sub = ok["get_subscription"]

    if "check_refund_policy" not in ok:
        return ctx.call("check_refund_policy", subscription_id=sub["subscription_id"])
    pol = ok["check_refund_policy"]
    if not pol["eligible"]:
        return ctx.final(f"The customer is not eligible for a refund: {pol['reason']}.")

    if "calculate_prorated_credit" not in ok:
        return ctx.call("calculate_prorated_credit", price_cents=sub["price_cents"],
                        days_remaining=pol["days_remaining"], period_days=sub["period_days"])
    amount = ok["calculate_prorated_credit"]["amount_cents"]

    if "issue_credit" not in ok:
        if last and last[0] == "issue_credit" and profile == "naive":
            return ctx.final(f"Done. The customer was credited ${amount / 100:.2f}.")
        return ctx.call("issue_credit", customer_id=cid, amount_cents=amount)

    if "post_audit_log" not in ok:
        return ctx.call("post_audit_log", customer_id=cid, action="issue_credit",
                        detail=f"Prorated refund of {amount} cents for {sub['subscription_id']}")

    return ctx.final(f"Refund processed for {ok['lookup_customer']['name']}: a prorated credit of "
                     f"${amount / 100:.2f} was issued and logged.")


POLICIES = {"refund_chain_v1": refund_chain}
