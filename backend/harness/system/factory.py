"""Build a RoutedAdapter from a model alias so the runner can select a system by name.

    system:<router>:<fast>:<strong>

  router  one of: escalate (strong to plan and after errors, fast otherwise),
          fast (always fast), strong (always strong)
  fast / strong  any model alias get_adapter understands (mock-good, claude-haiku-5-5, ...)

Example: --models system:escalate:claude-haiku-5-5:claude-sonnet-5-5
"""

from __future__ import annotations

from typing import Callable

from ..adapters.base import ModelAdapter
from .decision import EscalateOnErrorNode, FixedNode
from .routed import RoutedAdapter

PREFIX = "system:"
ROUTERS = ("escalate", "fast", "strong")


def build_system(alias: str, policy: str | None, get_adapter: Callable[..., ModelAdapter]) -> RoutedAdapter:
    parts = alias[len(PREFIX):].split(":")
    if len(parts) != 3 or parts[0] not in ROUTERS:
        raise KeyError(f"Bad system alias {alias!r}. Expected system:<{'|'.join(ROUTERS)}>:<fast>:<strong>")
    router, fast, strong = parts
    node = EscalateOnErrorNode() if router == "escalate" else FixedNode(router)
    tiers = {"fast": get_adapter(fast, policy), "strong": get_adapter(strong, policy)}
    return RoutedAdapter(node, tiers, name=alias)
