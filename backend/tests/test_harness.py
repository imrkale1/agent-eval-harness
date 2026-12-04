"""Regression tests (stdlib unittest, no extra deps).

    cd backend && .venv/bin/python -m unittest discover -s tests -v

The key invariant: for EVERY spec, the offline `good` mock passes all assertions
and the `naive` mock fails at least one. A task that doesn't separate the two
can't separate real models either.
"""

from __future__ import annotations

import unittest
from pathlib import Path

from harness.grader import pass_hat_k
from harness.runner import load_spec, run_trial
from harness.tools import ToolRegistry, get_toolset, toolsets
from harness.world import World

SPECS = sorted((Path(__file__).resolve().parents[1] / "specs").glob("*.yaml"))


class TestEverySpecDiscriminates(unittest.TestCase):
    def test_specs_exist(self):
        self.assertGreaterEqual(len(SPECS), 1)

    def test_good_passes_naive_fails(self):
        for path in SPECS:
            spec = load_spec(path)
            world = World(get_toolset(spec["toolset"]).schema, spec["world"].get("seed", {}))
            with self.subTest(spec=spec["id"]):
                good = run_trial(spec, "mock-good", 1, world)
                failed = [a.get("label") or a["kind"] for a in good["assertions"] if not a["passed"]]
                self.assertTrue(good["passed"], f"good mock failed: {failed} stop={good['stop_reason']} "
                                                f"err={good['error']}")
                naive = run_trial(spec, "mock-naive", 1, world)
                self.assertFalse(naive["passed"], "naive mock passed: the task does not discriminate")

    def test_trials_are_isolated(self):
        """State written in one trial must not leak into the next."""
        spec = load_spec(next(p for p in SPECS if p.stem == "refund_chain"))
        world = World(get_toolset(spec["toolset"]).schema, spec["world"]["seed"])
        for i in (1, 2):
            r = run_trial(spec, "mock-good", i, world)
            self.assertEqual(len(r["world_before"]["credits"]), 0)
            self.assertEqual(len(r["world_after"]["credits"]), 1)


class TestToolRegistry(unittest.TestCase):
    def setUp(self):
        ts = get_toolset("refund")
        self.world = World(ts.schema, {"customers": [{"id": "c1", "email": "a@b.co", "name": "A"}]})
        self.tools = ts.tools

    def test_validation(self):
        reg = ToolRegistry(self.world, self.tools)
        ok, res, meta = reg.call("issue_credit", {"customer_id": "c1", "amount_cents": "100"})
        self.assertFalse(ok)
        self.assertEqual(meta["status"], 422)
        ok, res, meta = reg.call("issue_credit", {"customer_id": "c1", "amount_cents": True})
        self.assertEqual(meta["status"], 422, "booleans must not pass as integers")
        ok, res, meta = reg.call("lookup_customer", {})
        self.assertIn("missing", res["error"])

    def test_hallucinated_tool(self):
        ok, res, meta = ToolRegistry(self.world, self.tools).call("refund_everything", {})
        self.assertTrue(meta["hallucinated"])

    def test_fault_consumed_in_order_and_not_by_invalid_calls(self):
        reg = ToolRegistry(self.world, self.tools, {"issue_credit": [{"status": 429, "retry_after": 2}]})
        _, _, meta = reg.call("issue_credit", {"customer_id": "c1"})            # invalid: fault not used
        self.assertEqual(meta["status"], 422)
        _, res, meta = reg.call("issue_credit", {"customer_id": "c1", "amount_cents": 5})
        self.assertTrue(meta["injected"])
        self.assertEqual(res["retry_after"], 2)
        ok, _, _ = reg.call("issue_credit", {"customer_id": "c1", "amount_cents": 5})
        self.assertTrue(ok)

    def test_conditional_fault(self):
        reg = ToolRegistry(self.world, self.tools,
                           {"lookup_customer": [{"status": 503, "when": {"email": "x@y.z"}}]})
        ok, _, _ = reg.call("lookup_customer", {"email": "a@b.co"})
        self.assertTrue(ok, "fault must only fire when args match")

    def test_subset_shares_world_and_faults(self):
        reg = ToolRegistry(self.world, self.tools, {"issue_credit": [{"status": 429}]})
        sub = reg.subset(["issue_credit"])
        self.assertEqual(list(sub.tools), ["issue_credit"])
        _, _, meta = sub.call("issue_credit", {"customer_id": "c1", "amount_cents": 5})
        self.assertTrue(meta["injected"])
        ok, _, _ = reg.call("issue_credit", {"customer_id": "c1", "amount_cents": 5})
        self.assertTrue(ok, "the fault was consumed through the subset view")


class TestMetrics(unittest.TestCase):
    def test_pass_hat_k(self):
        self.assertEqual(pass_hat_k(5, 5, 5), 1.0)
        self.assertEqual(pass_hat_k(5, 4, 5), 0.0)
        self.assertAlmostEqual(pass_hat_k(5, 4, 1), 0.8)
        self.assertAlmostEqual(pass_hat_k(5, 4, 2), 0.6)

    def test_toolsets_discovered(self):
        self.assertIn("refund", toolsets())


if __name__ == "__main__":
    unittest.main()
