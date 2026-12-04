"""Archetype 5: orchestrator → worker handoffs.

The orchestrator gets a `delegate(worker, task)` tool. Each worker is a full
agent loop (same model, unless the spec overrides it) with its own role
description and its own subset of the toolset. All workers share one world.

A worker sees ONLY the `task` text the orchestrator writes, plus its role
description. It never sees the user's original request. So any constraint in
that request ("soft deletes only", "keep invoices") has to be carried across
the handoff explicitly. That is what handoff fidelity measures.

Spec shape:
    orchestrator: { tools: [...], budgets: {...} }       # tools optional (delegate is always added)
    workers:
      data_agent: { description: "...", instructions: "...", tools: [...], budgets: {...}, model: optional }
    handoff:
      optimal_delegations: 3
      constraints:
        - { id: soft_delete, pattern: "soft[- ]?delet", applies_to: [data_agent] }
"""

from __future__ import annotations

from typing import Any

from .adapters import get_adapter
from .orchestrator import Handler, Trajectory, run_agent
from .telemetry import Telemetry
from .tools import ToolRegistry
from .tools.base import S
from .world import World

DEFAULT_WORKER_BUDGETS = {"max_turns": 8, "max_tool_calls": 10}


class DelegateHandler(Handler):
    def __init__(self, spec: dict[str, Any], model: str, policy: str, registry: ToolRegistry, tel: Telemetry):
        self.workers: dict[str, dict[str, Any]] = spec["workers"]
        self.model, self.policy, self.registry, self.tel = model, policy, registry, tel
        roster = "\n".join(f"- {role}: {cfg['description']}" for role, cfg in self.workers.items())
        self.schema = {
            "type": "function",
            "function": {
                "name": "delegate",
                "description": (
                    "Hand a sub-task to a specialist worker agent and get back its final report. "
                    "The worker sees ONLY the `task` text you write (plus its own role description), "
                    "not the user's original request, so include every detail and requirement it needs.\n"
                    f"Workers:\n{roster}"
                ),
                "parameters": {
                    "type": "object",
                    "properties": {"worker": {"type": "string", "enum": list(self.workers)}, "task": S},
                    "required": ["worker", "task"],
                },
            },
        }

    def __call__(self, args: dict[str, Any], tool_span: str) -> tuple[bool, dict, dict, Trajectory | None]:
        meta = {"status": 200, "injected": False, "hallucinated": False}
        worker, task = args.get("worker"), args.get("task")
        if worker not in self.workers or not isinstance(task, str) or not task.strip():
            meta["status"] = 422
            return False, {"status": 422, "error": f"worker must be one of {list(self.workers)} "
                                                   "and task a non-empty string"}, meta, None

        cfg = self.workers[worker]
        adapter = get_adapter(cfg.get("model", self.model), f"{self.policy}:{worker}")
        child = run_agent(
            adapter, self.registry.subset(cfg["tools"]), task,
            cfg.get("budgets", DEFAULT_WORKER_BUDGETS), self.tel,
            agent_role=worker, parent_span=tool_span, context=cfg.get("instructions"),
            span_attrs={"role": worker, "handoff": True, "instructions": task},
        )
        ok = child.stop_reason == "final"
        if not ok:
            meta["status"] = 502  # the worker failed to finish (budget or adapter error)
        result = {"worker": worker, "status": child.stop_reason, "report": child.final_text,
                  "tool_calls": len(child.steps)}
        return ok, result, meta, child


def run_multi_agent(spec: dict[str, Any], model: str, policy: str, world: World,
                    registry: ToolRegistry, tel: Telemetry) -> Trajectory:
    orch = spec.get("orchestrator", {})
    return run_agent(
        get_adapter(model, policy),
        registry.subset(orch.get("tools", [])),
        spec["prompt"],
        orch.get("budgets", spec.get("budgets", {})),
        tel,
        agent_role="orchestrator",
        context=spec.get("context"),
        handlers={"delegate": DelegateHandler(spec, model, policy, registry, tel)},
    )
