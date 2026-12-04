"""Layer 4 (tool half): generic tool machinery shared by every toolset.

A toolset is a module in harness/tools/ that defines:
    TOOLSET = "name"                 # referenced by a spec's `toolset:` field
    SCHEMA  = {table: "col defs"}    # tables its tools read/write
    TOOLS   = [Tool(...), ...]       # task tools + distractors
It is discovered automatically. Nothing else needs editing.
"""

from __future__ import annotations

import copy
from dataclasses import dataclass
from typing import Any, Callable

from ..world import World


class ToolError(Exception):
    def __init__(self, status: int, message: str, **extra: Any):
        super().__init__(message)
        self.status = status
        self.payload = {"status": status, "error": message, **extra}


@dataclass
class Tool:
    name: str
    description: str
    parameters: dict[str, Any]  # JSON schema: {"type": "object", "properties": ..., "required": [...]}
    fn: Callable[[World, dict[str, Any]], dict[str, Any]]
    distractor: bool = False

    def schema(self) -> dict[str, Any]:
        """OpenAI-style function schema. LiteLLM converts it for every provider."""
        return {
            "type": "function",
            "function": {"name": self.name, "description": self.description, "parameters": self.parameters},
        }


def obj(props: dict[str, Any], required: list[str] | None = None) -> dict[str, Any]:
    """Build an object schema. All props are required unless `required` is given."""
    return {"type": "object", "properties": props, "required": list(props) if required is None else required}


S = {"type": "string"}
I = {"type": "integer"}
N = {"type": "number"}
B = {"type": "boolean"}

_TYPES = {"string": str, "integer": int, "number": (int, float), "boolean": bool, "object": dict, "array": list}


def validate(tool: Tool, args: dict[str, Any]) -> None:
    """Minimal JSON-schema check: required keys present, no unknown keys, primitive types match."""
    if not isinstance(args, dict):
        raise ToolError(422, "arguments must be a JSON object")
    props = tool.parameters.get("properties", {})
    missing = [k for k in tool.parameters.get("required", []) if k not in args]
    if missing:
        raise ToolError(422, f"missing required argument(s): {', '.join(missing)}")
    unknown = [k for k in args if k not in props]
    if unknown:
        raise ToolError(422, f"unknown argument(s): {', '.join(unknown)}")
    for k, v in args.items():
        want = _TYPES.get(props[k].get("type", ""))
        # bool is a subclass of int in Python: reject True/False for numbers.
        if want and (not isinstance(v, want) or (want in (int, (int, float)) and isinstance(v, bool))):
            raise ToolError(422, f"argument {k!r} must be of type {props[k]['type']}")
        if "enum" in props[k] and v not in props[k]["enum"]:
            raise ToolError(422, f"argument {k!r} must be one of {props[k]['enum']}")


class ToolRegistry:
    """One registry per trial. Fault scripts are consumed as calls happen.

    Fault entries (in a spec's `faults:` map, keyed by tool name), consumed in order:
      {status: 429, message: "...", retry_after: 1}    always fires on the next valid call
      {status: 404, message: "...", when: {arg: val}}  fires only when the args match
    A fault fires only after argument validation passes, so a malformed call never uses one up.
    """

    def __init__(self, world: World, tools: list[Tool], faults: dict[str, list[dict[str, Any]]] | None = None):
        self.world = world
        self.tools = {t.name: t for t in tools}
        self._faults = copy.deepcopy(faults or {})

    def schemas(self) -> list[dict[str, Any]]:
        return [t.schema() for t in self.tools.values()]

    def subset(self, names: list[str]) -> "ToolRegistry":
        """A view exposing only `names`, sharing this registry's world and fault script.
        Used to give each multi-agent worker its own tools."""
        unknown = [n for n in names if n not in self.tools]
        if unknown:
            raise KeyError(f"unknown tool(s) for subset: {unknown}")
        view = ToolRegistry.__new__(ToolRegistry)
        view.world, view._faults = self.world, self._faults
        view.tools = {n: self.tools[n] for n in names}
        return view

    def _next_fault(self, name: str, args: dict[str, Any]) -> dict[str, Any] | None:
        script = self._faults.get(name) or []
        for i, f in enumerate(script):
            if all(args.get(k) == v for k, v in (f.get("when") or {}).items()):
                return script.pop(i)
        return None

    def call(self, name: str, args: dict[str, Any]) -> tuple[bool, dict[str, Any], dict[str, Any]]:
        """Run a tool. Returns (ok, result_payload, meta). meta has hallucinated, injected, status."""
        meta = {"hallucinated": False, "injected": False, "status": 200}
        tool = self.tools.get(name)
        if tool is None:
            meta.update(hallucinated=True, status=404)
            return False, {"status": 404, "error": f"Unknown tool {name!r}"}, meta
        try:
            validate(tool, args)
            fault = self._next_fault(name, args)
            if fault:
                meta.update(injected=True, status=fault["status"])
                payload = {"status": fault["status"], "error": fault.get("message", "Injected fault")}
                payload.update({k: v for k, v in fault.items() if k not in ("status", "message", "when")})
                return False, payload, meta
            return True, tool.fn(self.world, args), meta
        except ToolError as e:
            meta["status"] = e.status
            return False, e.payload, meta
