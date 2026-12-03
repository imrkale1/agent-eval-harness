"""Scripted mock policies. Every module here that defines

    POLICIES = {"<policy key>": fn(ctx: PolicyContext, profile: str) -> AssistantTurn}

is discovered automatically. A policy key is a spec's `mock_policy` (default: the
spec id). Multi-agent workers use "<key>:<role>"."""

from __future__ import annotations

import importlib
import pkgutil
from functools import cache

from ..mock import Policy


@cache
def policies() -> dict[str, Policy]:
    found: dict[str, Policy] = {}
    for info in pkgutil.iter_modules(__path__):
        if info.name.startswith("_"):
            continue
        mod = importlib.import_module(f"{__name__}.{info.name}")
        for key, fn in getattr(mod, "POLICIES", {}).items():
            if key in found:
                raise RuntimeError(f"duplicate mock policy {key!r} in {info.name}.py")
            found[key] = fn
    return found


def get_policy(key: str) -> Policy:
    p = policies()
    if key not in p:
        raise KeyError(f"No mock policy {key!r}. Known: {sorted(p)}")
    return p[key]
