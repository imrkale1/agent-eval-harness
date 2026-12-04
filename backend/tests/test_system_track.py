"""System-track tests: routing wrappers behave and plug into the unchanged orchestrator."""

from __future__ import annotations

import unittest
from pathlib import Path

from harness.adapters.base import AssistantTurn, ModelAdapter
from harness.adapters.mock import MockAdapter
from harness.grader import grade
from harness.orchestrator import run_agent
from harness.runner import load_spec
from harness.system import Decision, DecisionNode, EscalateOnErrorNode, FixedNode, RoutedAdapter
from harness.telemetry import Telemetry
from harness.tools import ToolRegistry, get_toolset
from harness.world import World

SPECS = Path(__file__).resolve().parents[1] / "specs"


def run_with(adapter, spec_name: str):
    spec = load_spec(SPECS / f"{spec_name}.yaml")
    ts = get_toolset(spec["toolset"])
    world = World(ts.schema, spec["world"].get("seed", {}))
    world.reset()
    reg = ToolRegistry(world, ts.tools, spec.get("faults"))
    traj = run_agent(adapter, reg, spec["prompt"], spec.get("budgets", {}), Telemetry("t", None),
                     context=spec.get("context"))
    return grade(world, traj, spec, ts.distractors), traj


class CostlyNode(DecisionNode):
    name = "costly"

    def decide(self, messages, choices):
        return Decision("strong", confidence=0.9, latency_s=0.5, cost_usd=0.01)


class TestRoutedAdapter(unittest.TestCase):
    def test_routed_good_passes_task_and_records_routes(self):
        pol = "refund_chain_v1"
        routed = RoutedAdapter(FixedNode("strong"),
                               {"fast": MockAdapter("naive", pol), "strong": MockAdapter("good", pol)})
        result, _ = run_with(routed, "refund_chain")
        self.assertTrue(result["passed"])
        self.assertEqual(set(routed.tier_mix()), {"strong"})
        self.assertGreater(len(routed.routes), 0)

    def test_naive_only_system_fails(self):
        pol = "refund_chain_v1"
        routed = RoutedAdapter(FixedNode("fast"), {"fast": MockAdapter("naive", pol), "strong": MockAdapter("good", pol)})
        result, _ = run_with(routed, "refund_chain")
        self.assertFalse(result["passed"])

    def test_router_overhead_is_charged(self):
        class Stub(ModelAdapter):
            name = "stub"

            def complete(self, messages, tools):
                return AssistantTurn(text="ok", latency_s=1.0, cost_usd=0.002)

        turn = RoutedAdapter(CostlyNode(), {"strong": Stub()}).complete([], [])
        self.assertAlmostEqual(turn.cost_usd, 0.012)
        self.assertAlmostEqual(turn.latency_s, 1.5)

    def test_unknown_route_falls_back_to_strongest(self):
        class Bad(DecisionNode):
            name = "bad"

            def decide(self, messages, choices):
                return Decision("nonexistent")

        class Tag(ModelAdapter):
            def __init__(self, n): self.name = n
            def complete(self, messages, tools): return AssistantTurn(text=self.name)

        routed = RoutedAdapter(Bad(), {"fast": Tag("fast"), "strong": Tag("strong")})
        self.assertEqual(routed.complete([], []).text, "strong")

    def test_escalate_on_error_node(self):
        node = EscalateOnErrorNode()
        tool = lambda c: {"role": "tool", "tool_call_id": "1", "content": c}
        self.assertEqual(node.decide([{"role": "user", "content": "x"}], []).choice, "strong")
        self.assertEqual(node.decide([tool('{"ok": 1}')], []).choice, "fast")
        self.assertEqual(node.decide([tool('{"error": "429"}')], []).choice, "strong")


if __name__ == "__main__":
    unittest.main()


class TestRunnerWiring(unittest.TestCase):
    def test_system_alias_runs_through_runner(self):
        from harness.runner import run_trial

        spec = load_spec(SPECS / "refund_chain.yaml")
        ts = get_toolset(spec["toolset"])
        world = World(ts.schema, spec["world"]["seed"])
        good = run_trial(spec, "system:escalate:mock-good:mock-good", 1, world)
        self.assertTrue(good["passed"])
        bad = run_trial(spec, "system:fast:mock-naive:mock-good", 1, world)
        self.assertFalse(bad["passed"])

    def test_bad_alias_rejected(self):
        from harness.adapters import get_adapter

        with self.assertRaises(KeyError):
            get_adapter("system:nope:a:b", "x")


class TestRouteInTrace(unittest.TestCase):
    def test_routed_run_records_route_on_llm_span_ends(self):
        from harness.runner import run_trial

        spec = load_spec(SPECS / "refund_chain.yaml")
        ts = get_toolset(spec["toolset"])
        world = World(ts.schema, spec["world"]["seed"])
        routed = run_trial(spec, "system:escalate:mock-good:mock-good", 1, world)
        routes = [e["attrs"]["route"] for e in routed["events"]
                  if e["type"] == "span_end" and "route" in e.get("attrs", {})]
        self.assertGreater(len(routes), 0)
        self.assertTrue(set(routes) <= {"fast", "strong"})
        plain = run_trial(spec, "mock-good", 1, world)
        self.assertFalse(any("route" in e.get("attrs", {}) for e in plain["events"]))
