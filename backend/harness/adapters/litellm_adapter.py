"""Real providers through LiteLLM: Bedrock (Ergo), Anthropic, OpenAI,
OpenRouter, and local vLLM, all through one OpenAI-style interface.

Credentials come from the usual environment variables LiteLLM reads
(ANTHROPIC_API_KEY, OPENAI_API_KEY, OPENROUTER_API_KEY, AWS_* for Bedrock).
"""

from __future__ import annotations

import json
import time
from typing import Any

from .base import AssistantTurn, ModelAdapter, ToolCall


class LiteLLMAdapter(ModelAdapter):
    def __init__(self, alias: str, model: str, pricing: dict[str, float] | None = None, **kwargs: Any):
        try:
            import litellm  # noqa: F401
        except ImportError as e:  # pragma: no cover
            raise RuntimeError("Real models need LiteLLM. Run: pip install litellm") from e
        self.name = alias
        self.model = model
        # Fallback USD per 1M tokens {"input": x, "output": y}, used when LiteLLM
        # does not know the model's price yet.
        self.pricing = pricing
        self.kwargs = kwargs  # e.g. temperature, reasoning_effort, api_base

    def complete(self, messages: list[dict[str, Any]], tools: list[dict[str, Any]]) -> AssistantTurn:
        import litellm

        t0 = time.perf_counter()
        resp = litellm.completion(
            model=self.model, messages=messages, tools=tools, tool_choice="auto", **self.kwargs
        )
        latency = time.perf_counter() - t0

        msg = resp.choices[0].message
        calls = []
        for tc in getattr(msg, "tool_calls", None) or []:
            raw = tc.function.arguments or "{}"
            try:
                args, err = json.loads(raw), None
                if not isinstance(args, dict):
                    args, err = {}, "arguments are not a JSON object"
            except json.JSONDecodeError as e:
                args, err = {}, f"invalid JSON arguments: {e.msg}"
            calls.append(ToolCall(id=tc.id, name=tc.function.name, arguments=args, parse_error=err))

        usage = getattr(resp, "usage", None)
        tin = getattr(usage, "prompt_tokens", 0) or 0
        tout = getattr(usage, "completion_tokens", 0) or 0
        if self.pricing:
            cost = (tin * self.pricing["input"] + tout * self.pricing["output"]) / 1_000_000
        else:
            try:
                cost = float(litellm.completion_cost(completion_response=resp) or 0.0)
            except Exception:
                cost = 0.0  # LiteLLM doesn't know this model's price: add `pricing` in models.yaml

        return AssistantTurn(
            text=msg.content,
            tool_calls=calls,
            input_tokens=tin,
            output_tokens=tout,
            latency_s=round(latency, 4),
            cost_usd=cost,
        )
