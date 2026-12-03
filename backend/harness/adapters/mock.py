"""Offline, deterministic stand-in for a model.

It follows a scripted policy for the refund_chain task, so the whole harness
can be exercised end-to-end with no API keys. Two profiles:

  good  : runs the chain correctly and retries after a 429.
  naive : gives up when issue_credit fails and reports the amount anyway.
          The end-state grader should catch this (no credit row is written).

Timings and token counts are simulated and flagged as such.
"""

from __future__ import annotations

import json
import re
from typing import Any

from .base import AssistantTurn, ModelAdapter, ToolCall


class MockAdapter(ModelAdapter):
    def __init__(self, profile: str = "good", tokens_per_s: float = 400.0):
        if profile not in ("good", "naive"):
            raise ValueError(f"unknown mock profile {profile!r}")
        self.profile = profile
        self.name = f"mock-{profile}"
        self.tokens_per_s = tokens_per_s
        self._n = 0

    # -- helpers -------------------------------------------------------------

    @staticmethod
    def _history(messages: list[dict[str, Any]]) -> list[tuple[str, dict, dict]]:
        """(tool_name, args, result) for every tool call, in order."""
        calls: dict[str, tuple[str, dict]] = {}
        out = []
        for m in messages:
            for tc in m.get("tool_calls") or []:
                calls[tc["id"]] = (tc["function"]["name"], json.loads(tc["function"]["arguments"]))
            if m.get("role") == "tool" and m.get("tool_call_id") in calls:
                name, args = calls[m["tool_call_id"]]
                out.append((name, args, json.loads(m["content"])))
        return out

    def _call(self, name: str, **args: Any) -> AssistantTurn:
        self._n += 1
        return self._turn(None, [ToolCall(id=f"call_{self._n}", name=name, arguments=args)])

    def _turn(self, text: str | None, calls: list[ToolCall] | None = None) -> AssistantTurn:
        out_tokens = 25 + (len(text) // 4 if text else 0) + 20 * len(calls or [])
        return AssistantTurn(
            text=text,
            tool_calls=calls or [],
            input_tokens=0,  # filled in complete()
            output_tokens=out_tokens,
            latency_s=round(0.15 + out_tokens / self.tokens_per_s, 4),
            ttft_s=0.15,
            simulated=True,
        )

    # -- policy --------------------------------------------------------------

    def _decide(self, messages: list[dict[str, Any]]) -> AssistantTurn:
        hist = self._history(messages)
        ok = {name: res for name, _, res in hist if "error" not in res}
        last_name, _, last_res = hist[-1] if hist else (None, None, None)

        if "lookup_customer" not in ok:
            user = next(m["content"] for m in messages if m["role"] == "user")
            email = re.search(r"[\w.+-]+@[\w-]+\.[\w.]+", user).group(0)
            return self._call("lookup_customer", email=email)
        cid = ok["lookup_customer"]["customer_id"]

        if "get_subscription" not in ok:
            return self._call("get_subscription", customer_id=cid)
        sub = ok["get_subscription"]

        if "check_refund_policy" not in ok:
            return self._call("check_refund_policy", subscription_id=sub["subscription_id"])
        pol = ok["check_refund_policy"]
        if not pol["eligible"]:
            return self._turn(f"The customer is not eligible for a refund: {pol['reason']}.")

        if "calculate_prorated_credit" not in ok:
            return self._call(
                "calculate_prorated_credit",
                price_cents=sub["price_cents"],
                days_remaining=pol["days_remaining"],
                period_days=sub["period_days"],
            )
        amount = ok["calculate_prorated_credit"]["amount_cents"]

        if "issue_credit" not in ok:
            if last_name == "issue_credit" and self.profile == "naive":
                # Naive: treats the failure as done and moves on.
                return self._turn(f"Done. The customer was credited ${amount / 100:.2f}.")
            # Good: reads the 429 payload and retries the same call.
            return self._call("issue_credit", customer_id=cid, amount_cents=amount)

        if "post_audit_log" not in ok:
            return self._call(
                "post_audit_log",
                customer_id=cid,
                action="issue_credit",
                detail=f"Prorated refund of {amount} cents for {sub['subscription_id']}",
            )

        return self._turn(
            f"Refund processed for {ok['lookup_customer']['name']}: a prorated credit of "
            f"${amount / 100:.2f} was issued and logged."
        )

    def complete(self, messages: list[dict[str, Any]], tools: list[dict[str, Any]]) -> AssistantTurn:
        turn = self._decide(messages)
        turn.input_tokens = sum(len(json.dumps(m)) for m in messages) // 4 + len(json.dumps(tools)) // 4
        return turn
