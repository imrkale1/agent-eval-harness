"""Offline, deterministic stand-in for a model.

The mock follows a scripted policy for each task, so the whole harness runs
end-to-end with no API keys. Policies live in adapters/policies/ (one module
per task, discovered automatically). Every policy implements two profiles:

  good  : solves the task the way a strong model should.
  naive : makes the characteristic mistake the task is designed to catch.
          The end-state grader must fail it.

Timings and token counts are simulated and flagged as such.
"""

from __future__ import annotations

import itertools
import json
from typing import Any, Callable

from .base import AssistantTurn, ModelAdapter, ToolCall

PROFILES = ("good", "naive")


class PolicyContext:
    """What a scripted policy sees, plus helpers for building its reply."""

    def __init__(self, messages: list[dict[str, Any]], tools: list[dict[str, Any]],
                 ids: itertools.count, tokens_per_s: float):
        self.messages = messages
        self.tool_names = [t["function"]["name"] for t in tools]
        self._ids = ids
        self._tps = tokens_per_s
        self.history = self._build_history(messages)

    @staticmethod
    def _build_history(messages: list[dict[str, Any]]) -> list[tuple[str, dict, dict]]:
        calls: dict[str, tuple[str, dict]] = {}
        out = []
        for m in messages:
            for tc in m.get("tool_calls") or []:
                calls[tc["id"]] = (tc["function"]["name"], json.loads(tc["function"]["arguments"]))
            if m.get("role") == "tool" and m.get("tool_call_id") in calls:
                name, args = calls[m["tool_call_id"]]
                out.append((name, args, json.loads(m["content"])))
        return out

    # -- reading the conversation ------------------------------------------------

    @property
    def system(self) -> str:
        return next((m["content"] for m in self.messages if m["role"] == "system"), "")

    @property
    def user_prompt(self) -> str:
        return next(m["content"] for m in self.messages if m["role"] == "user")

    @property
    def ok(self) -> dict[str, dict]:
        """Latest successful result for each tool name."""
        return {n: r for n, _, r in self.history if "error" not in r}

    def ok_all(self, name: str) -> list[tuple[dict, dict]]:
        """(args, result) for every successful call to `name`, in order."""
        return [(a, r) for n, a, r in self.history if n == name and "error" not in r]

    def errors(self, name: str | None = None) -> list[tuple[str, dict, dict]]:
        return [h for h in self.history if "error" in h[2] and (name is None or h[0] == name)]

    @property
    def last(self) -> tuple[str, dict, dict] | None:
        return self.history[-1] if self.history else None

    # -- building the reply ---------------------------------------------------------

    def _turn(self, text: str | None, calls: list[ToolCall]) -> AssistantTurn:
        out_tokens = 25 + (len(text) // 4 if text else 0) + 20 * len(calls)
        return AssistantTurn(
            text=text, tool_calls=calls, output_tokens=out_tokens,
            latency_s=round(0.15 + out_tokens / self._tps, 4), ttft_s=0.15, simulated=True,
        )

    def call(self, tool: str, /, **args: Any) -> AssistantTurn:
        """One tool call this turn. (`tool` is positional-only, so tools may take a `name` argument.)"""
        return self.parallel([(tool, args)])

    def parallel(self, calls: list[tuple[str, dict[str, Any]]]) -> AssistantTurn:
        """Several tool calls issued in the same turn."""
        return self._turn(None, [ToolCall(id=f"call_{next(self._ids)}", name=n, arguments=a) for n, a in calls])

    def final(self, text: str) -> AssistantTurn:
        return self._turn(text, [])


Policy = Callable[[PolicyContext, str], AssistantTurn]


class MockAdapter(ModelAdapter):
    def __init__(self, profile: str = "good", policy: str | None = None, tokens_per_s: float = 400.0):
        if profile not in PROFILES:
            raise ValueError(f"unknown mock profile {profile!r}")
        self.profile = profile
        self.policy_key = policy
        self.name = f"mock-{profile}"
        self.tokens_per_s = tokens_per_s
        self._ids = itertools.count(1)

    def complete(self, messages: list[dict[str, Any]], tools: list[dict[str, Any]]) -> AssistantTurn:
        from .policies import get_policy

        if not self.policy_key:
            raise RuntimeError("MockAdapter needs a policy key (the spec id or `mock_policy`)")
        ctx = PolicyContext(messages, tools, self._ids, self.tokens_per_s)
        turn = get_policy(self.policy_key)(ctx, self.profile)
        turn.input_tokens = (sum(len(json.dumps(m)) for m in messages) + len(json.dumps(tools))) // 4
        return turn
