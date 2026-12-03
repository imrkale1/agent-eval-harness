"""Toolset registry. Every module in this package that defines TOOLSET, SCHEMA and
TOOLS is discovered automatically. See base.py for the contract."""

from __future__ import annotations

import importlib
import pkgutil
from dataclasses import dataclass
from functools import cache

from .base import Tool, ToolError, ToolRegistry

__all__ = ["Tool", "ToolError", "ToolRegistry", "Toolset", "get_toolset", "toolsets"]


@dataclass(frozen=True)
class Toolset:
    name: str
    schema: dict[str, str]
    tools: list[Tool]

    @property
    def distractors(self) -> set[str]:
        return {t.name for t in self.tools if t.distractor}


@cache
def toolsets() -> dict[str, Toolset]:
    found: dict[str, Toolset] = {}
    for info in pkgutil.iter_modules(__path__):
        if info.name.startswith("_") or info.name == "base":
            continue
        mod = importlib.import_module(f"{__name__}.{info.name}")
        if hasattr(mod, "TOOLSET"):
            if mod.TOOLSET in found:
                raise RuntimeError(f"duplicate toolset name {mod.TOOLSET!r} in {info.name}.py")
            found[mod.TOOLSET] = Toolset(mod.TOOLSET, mod.SCHEMA, list(mod.TOOLS))
    return found


def get_toolset(name: str) -> Toolset:
    ts = toolsets()
    if name not in ts:
        raise KeyError(f"Unknown toolset {name!r}. Known: {sorted(ts)}")
    return ts[name]
