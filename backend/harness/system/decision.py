"""Decision nodes: the cheap "System 1" step that picks a route.

A node reads the conversation and returns one of a fixed set of choices plus a
confidence. Any implementation fits: rules, a small LLM with structured output,
or a dedicated decision model (e.g. JEV). Its own latency and cost are reported
so the router is never free in the comparison.
"""

from __future__ import annotations

import json
from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Any, Callable


@dataclass
class Decision:
    choice: str
    confidence: float = 1.0
    latency_s: float = 0.0
    cost_usd: float = 0.0


class DecisionNode(ABC):
    name: str

    @abstractmethod
    def decide(self, messages: list[dict[str, Any]], choices: list[str]) -> Decision:
        ...


def _tool_results(messages: list[dict[str, Any]]) -> list[dict[str, Any]]:
    out = []
    for m in messages:
        if m.get("role") == "tool":
            try:
                out.append(json.loads(m["content"]))
            except (ValueError, TypeError):
                out.append({"error": "unparseable tool result"})
    return out


class FixedNode(DecisionNode):
    """Always the same route. With one choice this is a plain single-model baseline."""

    def __init__(self, choice: str):
        self.choice = choice
        self.name = f"fixed:{choice}"

    def decide(self, messages, choices):
        return Decision(self.choice)


class EscalateOnErrorNode(DecisionNode):
    """Cheap rule baseline: strong model to plan (first turn) and after any tool error, fast model otherwise."""

    name = "escalate-on-error"

    def __init__(self, fast: str = "fast", strong: str = "strong"):
        self.fast, self.strong = fast, strong

    def decide(self, messages, choices):
        results = _tool_results(messages)
        if not results or "error" in results[-1]:
            return Decision(self.strong)
        return Decision(self.fast)


class OracleNode(DecisionNode):
    """Upper bound: perfect routing from a caller-supplied labeller (turn index, messages) -> choice.

    Used to report a real router's regret against ideal routing."""

    name = "oracle"

    def __init__(self, label: Callable[[int, list[dict[str, Any]]], str]):
        self.label = label
        self._turn = 0

    def decide(self, messages, choices):
        choice = self.label(self._turn, messages)
        self._turn += 1
        return Decision(choice)
