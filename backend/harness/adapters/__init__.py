"""Adapter factory: resolve a model alias to an adapter."""

from __future__ import annotations

from pathlib import Path

import yaml

from .base import AssistantTurn, ModelAdapter, ToolCall
from .mock import MockAdapter

MODELS_FILE = Path(__file__).resolve().parents[2] / "models.yaml"

__all__ = ["AssistantTurn", "ModelAdapter", "ToolCall", "get_adapter", "list_models"]


def list_models() -> list[str]:
    real = list(yaml.safe_load(MODELS_FILE.read_text()) or {}) if MODELS_FILE.exists() else []
    return ["mock-good", "mock-naive", *real]


def get_adapter(alias: str, policy: str | None = None) -> ModelAdapter:
    """`policy` selects the scripted behaviour for mock models. Real models ignore it."""
    if alias.startswith("system:"):
        from ..system.factory import build_system

        return build_system(alias, policy, get_adapter)
    if alias in ("mock", "mock-good"):
        return MockAdapter("good", policy)
    if alias == "mock-naive":
        return MockAdapter("naive", policy)

    registry = yaml.safe_load(MODELS_FILE.read_text()) or {}
    if alias not in registry:
        raise KeyError(f"Unknown model {alias!r}. Known: {', '.join(list_models())}")
    cfg = dict(registry[alias])
    from .litellm_adapter import LiteLLMAdapter

    return LiteLLMAdapter(alias, cfg.pop("model"), **cfg)
