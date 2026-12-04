"""JevDecisionNode: route with TypeSafe AI's Jev (System One) Choice question.

Jev answers typed questions with calibrated per-option probabilities. The
schema (the options) is defined in advance, up to 255 per Choice question.
Choice = argmax probability over the allowed choices, confidence = that
probability.

API shape (from https://docs.typesafe.ai/api/system-one.md and
https://docs.typesafe.ai/primitives/choice.md; the product is early access,
so verify before a real run):

    POST {base_url}/v1/systemone      base_url default https://api.typesafe.ai
    Authorization: Bearer <key>
    {"model": "jev-latest", "state": "<text>",
     "questions": {"route": {"type": "choice", "instructions": "...",
                             "criteria": {"<option>": "<description>", ...}}}}
    ->
    {"model": "...", "answers": {"route": {"type": "choice", "choice": "...",
     "confidence": 0.7, "probabilities": {"<option>": 0.8, ...}}},
     "usage": {"input_tokens": 120, "output_tokens": 12}}

Assumptions to verify (the docs do not settle them):
  * Env var names TYPESAFE_API_KEY / TYPESAFE_BASE_URL / TYPESAFE_DEFAULT_MODEL
    come from the Python SDK constants page; the key is read only from the
    environment, never from the repo.
  * Cost: the response reports tokens only and no price is published (output
    tokens were free at the time of reading). Cost is
    input_tokens * input_usd_per_m / 1e6 + output_tokens * output_usd_per_m / 1e6,
    both default 0.0. Set real prices when known.
  * Our `confidence` is the argmax probability, not Jev's own `confidence`
    field (which measures concentration and is a different quantity).
  * Route names must be valid option names; pass `descriptions` (route ->
    text) so Jev knows what each route means. Missing ones default to the name.
  * Conversation is flattened to plain text in `state`; the best rendering
    for Jev is untested.

Nothing touches the network unless no `transport` is injected AND decide() is
called. A transport is `transport(url, headers, payload) -> response dict`.
Any transport error, malformed response, or answer with no usable probability
falls back to the strongest (last) choice with confidence 0.
"""

from __future__ import annotations

import json
import os
import time
import urllib.request
from typing import Any, Callable

from .decision import Decision, DecisionNode

Transport = Callable[[str, dict[str, str], dict[str, Any]], dict[str, Any]]

DEFAULT_BASE_URL = "https://api.typesafe.ai"
ENDPOINT = "/v1/systemone"
QUESTION_ID = "route"
MAX_OPTIONS = 255
DEFAULT_INSTRUCTIONS = (
    "Which route should handle the next assistant turn? Pick a cheap route for simple steps and "
    "the strongest route for planning, recovering from a tool error, or ambiguous or high-stakes steps."
)


def urllib_transport(url: str, headers: dict[str, str], payload: dict[str, Any]) -> dict[str, Any]:
    req = urllib.request.Request(
        url, data=json.dumps(payload).encode(), headers={"Content-Type": "application/json", **headers}
    )
    with urllib.request.urlopen(req, timeout=30) as resp:  # noqa: S310 (https endpoint)
        return json.loads(resp.read().decode())


def _render(messages: list[dict[str, Any]], max_chars: int) -> str:
    lines = [f"{m.get('role', '?')}: {m.get('content')}" for m in messages]
    return "\n".join(lines)[-max_chars:]


class JevDecisionNode(DecisionNode):
    def __init__(
        self,
        transport: Transport | None = None,
        model: str | None = None,
        descriptions: dict[str, str] | None = None,
        instructions: str = DEFAULT_INSTRUCTIONS,
        api_key_env: str = "TYPESAFE_API_KEY",
        input_usd_per_m: float = 0.0,
        output_usd_per_m: float = 0.0,
        max_context_chars: int = 6000,
        name: str = "jev",
    ):
        self.transport = transport
        self.model = model or os.environ.get("TYPESAFE_DEFAULT_MODEL", "jev-latest")
        self.descriptions = descriptions or {}
        self.instructions = instructions
        self.api_key_env = api_key_env
        self.input_usd_per_m = input_usd_per_m
        self.output_usd_per_m = output_usd_per_m
        self.max_context_chars = max_context_chars
        self.name = name

    def _headers(self) -> dict[str, str]:
        key = os.environ.get(self.api_key_env, "")
        if not key and self.transport is None:
            raise RuntimeError(f"Set {self.api_key_env} to use JevDecisionNode with the real API")
        return {"Authorization": f"Bearer {key}"} if key else {}

    def _request(self, messages: list[dict[str, Any]], choices: list[str]) -> dict[str, Any]:
        return {
            "model": self.model,
            "state": _render(messages, self.max_context_chars),
            "questions": {
                QUESTION_ID: {
                    "type": "choice",
                    "instructions": self.instructions,
                    "criteria": {c: self.descriptions.get(c, c) for c in choices},
                }
            },
        }

    def _cost(self, usage: Any) -> float:
        if not isinstance(usage, dict):
            return 0.0
        tin = usage.get("input_tokens") or 0
        tout = usage.get("output_tokens") or 0
        try:
            return (tin * self.input_usd_per_m + tout * self.output_usd_per_m) / 1_000_000
        except TypeError:
            return 0.0

    def decide(self, messages: list[dict[str, Any]], choices: list[str]) -> Decision:
        if not choices:
            raise ValueError("decide() needs at least one choice")
        if len(choices) > MAX_OPTIONS:
            raise ValueError(f"Jev Choice supports at most {MAX_OPTIONS} options, got {len(choices)}")
        fallback = choices[-1]
        headers = self._headers()  # raises early on a missing key for the real transport
        transport = self.transport or urllib_transport
        url = os.environ.get("TYPESAFE_BASE_URL", DEFAULT_BASE_URL).rstrip("/") + ENDPOINT

        t0 = time.perf_counter()
        try:
            resp = transport(url, headers, self._request(messages, choices))
        except Exception:
            return Decision(fallback, 0.0, latency_s=round(time.perf_counter() - t0, 4))
        latency = round(time.perf_counter() - t0, 4)

        try:
            probs = resp["answers"][QUESTION_ID]["probabilities"]
            usable = {c: float(probs[c]) for c in choices if c in probs}
        except (KeyError, TypeError, ValueError):
            usable = {}
        cost = self._cost(resp.get("usage") if isinstance(resp, dict) else None)
        if not usable:
            return Decision(fallback, 0.0, latency_s=latency, cost_usd=cost)
        best = max(usable, key=lambda c: (usable[c], choices.index(c)))  # ties -> stronger (later) choice
        return Decision(best, min(1.0, max(0.0, usable[best])), latency_s=latency, cost_usd=cost)
