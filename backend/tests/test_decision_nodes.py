"""Decision-node tests: fully offline (fake adapters / fake transports)."""

from __future__ import annotations

import os
import unittest
from unittest import mock

from harness.adapters.base import AssistantTurn, ModelAdapter, ToolCall
from harness.system.jev_node import JevDecisionNode
from harness.system.llm_node import TOOL_NAME, LLMDecisionNode

CHOICES = ["fast", "strong"]
MSGS = [{"role": "user", "content": "refund order 7"}]


class FakeAdapter(ModelAdapter):
    name = "fake"

    def __init__(self, turn=None, exc=None):
        self.turn, self.exc, self.calls = turn, exc, []

    def complete(self, messages, tools):
        self.calls.append((messages, tools))
        if self.exc:
            raise self.exc
        return self.turn


def tool_turn(args, **kw):
    return AssistantTurn(text=None, tool_calls=[ToolCall("1", TOOL_NAME, args)], **kw)


class LLMNodeTests(unittest.TestCase):
    def decide(self, turn):
        return LLMDecisionNode(FakeAdapter(turn)).decide(MSGS, CHOICES)

    def test_tool_call_choice_and_reporting(self):
        a = FakeAdapter(tool_turn({"choice": "fast", "confidence": 0.8}, latency_s=0.25, cost_usd=0.0003))
        d = LLMDecisionNode(a).decide(MSGS, CHOICES)
        self.assertEqual((d.choice, d.confidence, d.latency_s, d.cost_usd), ("fast", 0.8, 0.25, 0.0003))
        enum = a.calls[0][1][0]["function"]["parameters"]["properties"]["choice"]["enum"]
        self.assertEqual(enum, CHOICES)

    def test_json_text_in_fence_and_prose(self):
        d = self.decide(AssistantTurn(text='Sure:\n```json\n{"choice": "fast", "confidence": 0.6}\n```'))
        self.assertEqual((d.choice, d.confidence), ("fast", 0.6))
        d = self.decide(AssistantTurn(text='I pick {"choice": "fast"} here'))
        self.assertEqual((d.choice, d.confidence), ("fast", 1.0))

    def test_invalid_json_falls_back(self):
        d = self.decide(AssistantTurn(text="no idea", latency_s=0.1, cost_usd=0.01))
        self.assertEqual((d.choice, d.confidence), ("strong", 0.0))
        self.assertEqual((d.latency_s, d.cost_usd), (0.1, 0.01))  # the router call still costs

    def test_bad_tool_arguments_fall_back(self):
        t = AssistantTurn(text=None, tool_calls=[ToolCall("1", TOOL_NAME, {}, parse_error="bad")])
        self.assertEqual(self.decide(t).choice, "strong")

    def test_unknown_choice_falls_back(self):
        d = self.decide(tool_turn({"choice": "medium", "confidence": 0.9}))
        self.assertEqual((d.choice, d.confidence), ("strong", 0.0))

    def test_confidence_clamped_and_garbage(self):
        self.assertEqual(self.decide(tool_turn({"choice": "fast", "confidence": 7})).confidence, 1.0)
        self.assertEqual(self.decide(tool_turn({"choice": "fast", "confidence": "high"})).confidence, 0.0)

    def test_adapter_exception_falls_back(self):
        d = LLMDecisionNode(FakeAdapter(exc=RuntimeError("down"))).decide(MSGS, CHOICES)
        self.assertEqual((d.choice, d.confidence), ("strong", 0.0))


class FakeTransport:
    def __init__(self, resp=None, exc=None):
        self.resp, self.exc, self.calls = resp, exc, []

    def __call__(self, url, headers, payload):
        self.calls.append((url, headers, payload))
        if self.exc:
            raise self.exc
        return self.resp


def jev_resp(probs, usage=None):
    r = {"answers": {"route": {"type": "choice", "choice": "x", "confidence": 0.1, "probabilities": probs}}}
    if usage:
        r["usage"] = usage
    return r


class JevNodeTests(unittest.TestCase):
    def test_argmax_confidence_cost_and_request_shape(self):
        t = FakeTransport(jev_resp({"fast": 0.7, "strong": 0.3}, {"input_tokens": 1000, "output_tokens": 10}))
        node = JevDecisionNode(transport=t, descriptions={"fast": "simple step"}, input_usd_per_m=2.0)
        with mock.patch.dict(os.environ, {"TYPESAFE_API_KEY": "k"}):
            d = node.decide(MSGS, CHOICES)
        self.assertEqual((d.choice, d.confidence), ("fast", 0.7))
        self.assertAlmostEqual(d.cost_usd, 0.002)
        self.assertGreaterEqual(d.latency_s, 0.0)
        url, headers, payload = t.calls[0]
        self.assertTrue(url.endswith("/v1/systemone"))
        self.assertEqual(headers["Authorization"], "Bearer k")
        q = payload["questions"]["route"]
        self.assertEqual(q["criteria"], {"fast": "simple step", "strong": "strong"})
        self.assertIn("refund order 7", payload["state"])

    def test_restricted_to_allowed_choices(self):
        t = FakeTransport(jev_resp({"fast": 0.1, "other": 0.8, "strong": 0.1}))
        d = JevDecisionNode(transport=t).decide(MSGS, CHOICES)
        self.assertEqual(d.choice, "strong")

    def test_transport_error_falls_back(self):
        d = JevDecisionNode(transport=FakeTransport(exc=OSError("net"))).decide(MSGS, CHOICES)
        self.assertEqual((d.choice, d.confidence, d.cost_usd), ("strong", 0.0, 0.0))

    def test_malformed_response_falls_back(self):
        for bad in ({}, {"answers": {}}, jev_resp({}), jev_resp({"fast": "nan?"}), jev_resp({"zzz": 1.0})):
            d = JevDecisionNode(transport=FakeTransport(bad)).decide(MSGS, CHOICES)
            self.assertEqual((d.choice, d.confidence), ("strong", 0.0), bad)

    def test_real_transport_requires_key(self):
        with mock.patch.dict(os.environ, {}, clear=True):
            with self.assertRaises(RuntimeError):
                JevDecisionNode().decide(MSGS, CHOICES)

    def test_too_many_choices(self):
        with self.assertRaises(ValueError):
            JevDecisionNode(transport=FakeTransport({})).decide(MSGS, [str(i) for i in range(256)])


if __name__ == "__main__":
    unittest.main()
