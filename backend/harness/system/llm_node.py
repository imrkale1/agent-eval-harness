"""LLMDecisionNode: a small LLM picks the route via structured output.

Works with any ModelAdapter (so the existing LiteLLM adapter and models.yaml
aliases are reused, no new dependency). The model is given a single tool,
`select_route`, whose `choice` argument is an enum of the allowed routes; that
is the structured output. If the model answers in plain text instead, a JSON
object (optionally fenced or surrounded by prose) is parsed from the text.

Failure policy: unparseable output, a missing field, or a choice not in
`choices` all fall back to the strongest route (the last choice, matching
RoutedAdapter) with confidence 0. Latency and cost are those the adapter
measured for the router call, so the router is never free.
"""

from __future__ import annotations

import json
import re
from typing import Any

from ..adapters.base import AssistantTurn, ModelAdapter
from .decision import Decision, DecisionNode

TOOL_NAME = "select_route"

SYSTEM_PROMPT = (
    "You are a router. Read the conversation and pick exactly one route for the next assistant turn. "
    "Choose a cheaper route when the next step is simple; choose a stronger route when planning, "
    "recovering from a tool error, or when the step is ambiguous or high-stakes. "
    f"Answer by calling the {TOOL_NAME} tool, or reply with only a JSON object "
    '{"choice": "<route>", "confidence": <0..1>}.'
)


def _render(messages: list[dict[str, Any]], max_chars: int) -> str:
    lines = []
    for m in messages:
        content = m.get("content")
        if m.get("tool_calls"):
            calls = ", ".join(c.get("function", {}).get("name", "?") for c in m["tool_calls"])
            content = f"{content or ''} [tool calls: {calls}]".strip()
        lines.append(f"{m.get('role', '?')}: {content}")
    text = "\n".join(lines)
    return text[-max_chars:]  # keep the most recent context


def _extract_json(text: str) -> dict[str, Any] | None:
    """Parse a JSON object from text, tolerating code fences and surrounding prose."""
    if not text:
        return None
    candidates = [text.strip()]
    fenced = re.search(r"```(?:json)?\s*(.*?)```", text, re.DOTALL)
    if fenced:
        candidates.append(fenced.group(1).strip())
    start, end = text.find("{"), text.rfind("}")
    if 0 <= start < end:
        candidates.append(text[start : end + 1])
    for c in candidates:
        try:
            obj = json.loads(c)
        except (ValueError, TypeError):
            continue
        if isinstance(obj, dict):
            return obj
    return None


def _confidence(value: Any) -> float:
    if value is None:
        return 1.0  # model chose but gave no confidence
    try:
        f = float(value)
    except (TypeError, ValueError):
        return 0.0
    return min(1.0, max(0.0, f))


class LLMDecisionNode(DecisionNode):
    def __init__(self, adapter: ModelAdapter, name: str | None = None, max_context_chars: int = 6000):
        self.adapter = adapter
        self.name = name or f"llm:{adapter.name}"
        self.max_context_chars = max_context_chars

    @classmethod
    def from_alias(cls, alias: str, **kwargs: Any) -> "LLMDecisionNode":
        """Build from a models.yaml alias (e.g. 'claude-haiku-5-5')."""
        from ..adapters import get_adapter

        return cls(get_adapter(alias), **kwargs)

    def _tool(self, choices: list[str]) -> dict[str, Any]:
        return {
            "type": "function",
            "function": {
                "name": TOOL_NAME,
                "description": "Select the route for the next assistant turn.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "choice": {"type": "string", "enum": list(choices)},
                        "confidence": {"type": "number", "minimum": 0, "maximum": 1},
                    },
                    "required": ["choice"],
                },
            },
        }

    def _parse(self, turn: AssistantTurn, choices: list[str]) -> tuple[str, float]:
        fallback = (choices[-1], 0.0)
        payload: dict[str, Any] | None = None
        for call in turn.tool_calls:
            if call.name == TOOL_NAME and not call.parse_error and isinstance(call.arguments, dict):
                payload = call.arguments
                break
        if payload is None:
            payload = _extract_json(turn.text or "")
        if payload is None:
            return fallback
        choice = payload.get("choice")
        if not isinstance(choice, str) or choice not in choices:
            return fallback
        return choice, _confidence(payload.get("confidence"))

    def decide(self, messages: list[dict[str, Any]], choices: list[str]) -> Decision:
        if not choices:
            raise ValueError("decide() needs at least one choice")
        prompt = [
            {"role": "system", "content": SYSTEM_PROMPT},
            {
                "role": "user",
                "content": f"Routes (weakest to strongest): {', '.join(choices)}\n\n"
                f"Conversation:\n{_render(messages, self.max_context_chars)}",
            },
        ]
        try:
            turn = self.adapter.complete(prompt, [self._tool(choices)])
        except Exception:
            return Decision(choices[-1], 0.0)  # router outage must not break the run
        choice, confidence = self._parse(turn, choices)
        return Decision(choice, confidence, latency_s=turn.latency_s, cost_usd=turn.cost_usd)
