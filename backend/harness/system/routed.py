"""RoutedAdapter: several models behind one ModelAdapter, chosen per turn by a decision node.

The orchestrator sees a single model. Router latency and cost are added to each
turn so the comparison with single models is honest, and every route taken is
recorded in `routes` for analysis (regret vs oracle, tier mix).
"""

from __future__ import annotations

from collections import Counter
from typing import Any

from ..adapters.base import AssistantTurn, ModelAdapter
from .decision import DecisionNode


class RoutedAdapter(ModelAdapter):
    def __init__(self, router: DecisionNode, tiers: dict[str, ModelAdapter], name: str | None = None):
        if not tiers:
            raise ValueError("RoutedAdapter needs at least one tier")
        self.router = router
        self.tiers = tiers
        self.name = name or f"system:{router.name}:" + "+".join(tiers)
        self.routes: list[dict[str, Any]] = []

    def complete(self, messages: list[dict[str, Any]], tools: list[dict[str, Any]]) -> AssistantTurn:
        choices = list(self.tiers)
        decision = self.router.decide(messages, choices)
        choice = decision.choice if decision.choice in self.tiers else choices[-1]  # unknown route -> strongest
        turn = self.tiers[choice].complete(messages, tools)
        turn.latency_s += decision.latency_s
        turn.cost_usd += decision.cost_usd
        turn.route = choice
        self.routes.append({"choice": choice, "confidence": decision.confidence})
        return turn

    def tier_mix(self) -> dict[str, int]:
        return dict(Counter(r["choice"] for r in self.routes))
