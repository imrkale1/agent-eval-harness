"""Layer 2: the unified model adapter interface.

Every provider is normalized to the same request (OpenAI-style messages and
tool schemas) and the same response (AssistantTurn). The orchestrator never
knows which model it is talking to.
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any


@dataclass
class ToolCall:
    id: str
    name: str
    arguments: dict[str, Any]
    # Set when the model emitted arguments that are not valid JSON.
    # The orchestrator sends this back to the model as a 422.
    parse_error: str | None = None


@dataclass
class AssistantTurn:
    text: str | None
    tool_calls: list[ToolCall] = field(default_factory=list)
    input_tokens: int = 0
    output_tokens: int = 0
    latency_s: float = 0.0
    ttft_s: float | None = None
    cost_usd: float = 0.0
    simulated: bool = False  # True for MockAdapter timings
    route: str | None = None  # tier chosen by a RoutedAdapter (system track); None for plain models

    def to_message(self) -> dict[str, Any]:
        """Render as an OpenAI-style assistant message for the conversation history."""
        import json

        msg: dict[str, Any] = {"role": "assistant", "content": self.text}
        if self.tool_calls:
            msg["tool_calls"] = [
                {
                    "id": c.id,
                    "type": "function",
                    "function": {"name": c.name, "arguments": json.dumps(c.arguments)},
                }
                for c in self.tool_calls
            ]
        return msg


class ModelAdapter(ABC):
    name: str

    @abstractmethod
    def complete(self, messages: list[dict[str, Any]], tools: list[dict[str, Any]]) -> AssistantTurn:
        ...
