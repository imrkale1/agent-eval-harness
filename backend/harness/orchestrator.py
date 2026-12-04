"""Layer 3: the agent runtime.

Runs the model <-> tools loop under turn and tool-call budgets, executes
every tool call the model issues in one turn (recording them as a parallel
group), feeds results and errors back, and records a trajectory for the
grader. Every model gets exactly the same loop.

Multi-agent handoffs (orchestrator -> worker) are added in Phase 4. Each
worker is another run_agent call with its own role and parent span.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from typing import Any

from .adapters import ModelAdapter
from .telemetry import Telemetry
from .tools import ToolRegistry

SYSTEM_PROMPT = (
    "You are an operations agent with access to tools. Complete the user's request by calling "
    "tools. Read every tool result and error carefully and adapt: errors explain what to fix. "
    "Never invent identifiers or values; get them from tool results. If the request is ambiguous "
    "or breaks policy, say so instead of acting. When finished, reply with a short final answer "
    "and no tool calls."
)

SIMULATED_TOOL_LATENCY_S = 0.04


class Handler:
    """A runtime tool handled by the orchestrator itself (e.g. `delegate`)."""

    schema: dict[str, Any]

    def __call__(self, args: dict[str, Any], tool_span: str) -> tuple[bool, dict, dict, "Trajectory | None"]:
        raise NotImplementedError


@dataclass
class Step:
    agent: str            # role of the agent that made the call
    turn: int
    group: int            # calls with the same (agent, group) were issued in one model turn
    tool: str
    args: dict[str, Any]
    ok: bool
    status: int
    injected: bool
    hallucinated: bool
    parse_error: bool
    result: dict[str, Any]


@dataclass
class Trajectory:
    agent_role: str
    model: str
    steps: list[Step] = field(default_factory=list)
    final_text: str | None = None
    turns: int = 0
    stop_reason: str = "unknown"   # final | max_turns | max_tool_calls | adapter_error
    input_tokens: int = 0
    output_tokens: int = 0
    cost_usd: float = 0.0
    model_latency_s: float = 0.0
    error: str | None = None
    children: list["Trajectory"] = field(default_factory=list)  # worker agents (handoffs)

    def all_steps(self) -> list[Step]:
        """This agent's steps plus every worker's steps, in execution order."""
        out = []
        for s in self.steps:
            out.append(s)
            for child in self.children:
                if child.parent_step is s:
                    out.extend(child.all_steps())
        return out

    def total_turns(self) -> int:
        return self.turns + sum(c.total_turns() for c in self.children)

    def totals(self) -> dict[str, float]:
        t = {"input_tokens": self.input_tokens, "output_tokens": self.output_tokens,
             "cost_usd": self.cost_usd, "model_latency_s": self.model_latency_s}
        for c in self.children:
            for k, v in c.totals().items():
                t[k] += v
        return t

    parent_step: Step | None = None  # the delegate call that spawned this worker


def run_agent(
    adapter: ModelAdapter,
    registry: ToolRegistry,
    prompt: str,
    budgets: dict[str, int],
    tel: Telemetry,
    agent_role: str = "orchestrator",
    parent_span: str | None = None,
    context: str | None = None,
    handlers: dict[str, "Handler"] | None = None,
    span_attrs: dict[str, Any] | None = None,
) -> Trajectory:
    """Run one agent to completion.

    `context` (e.g. a policy document) is appended to the system prompt, identically for
    every model. `handlers` adds runtime tools that are not part of the toolset, such as
    `delegate` for multi-agent handoffs. A handler gets (args, tool_span_id) and returns
    (ok, result, meta, child_trajectory | None).
    """
    max_turns = budgets.get("max_turns", 12)
    max_calls = budgets.get("max_tool_calls", 20)
    handlers = handlers or {}
    traj = Trajectory(agent_role=agent_role, model=adapter.name)
    tools = registry.schemas() + [h.schema for h in handlers.values()]
    system = SYSTEM_PROMPT + (f"\n\n{context.strip()}" if context else "")
    messages: list[dict[str, Any]] = [
        {"role": "system", "content": system},
        {"role": "user", "content": prompt},
    ]

    agent_span = tel.start("agent", agent_role, parent=parent_span, model=adapter.name, **(span_attrs or {}))
    tel.message(agent_span, "user", prompt)

    for turn in range(1, max_turns + 1):
        traj.turns = turn
        llm_span = tel.start("llm", f"{adapter.name} · turn {turn}", parent=agent_span, turn=turn)
        try:
            out = adapter.complete(messages, tools)
        except Exception as e:  # provider/network errors end the run. They are not model failures.
            tel.end(llm_span, status="error", error=str(e))
            traj.stop_reason, traj.error = "adapter_error", f"{type(e).__name__}: {e}"
            break
        if out.simulated:
            tel.advance(out.latency_s)
        traj.input_tokens += out.input_tokens
        traj.output_tokens += out.output_tokens
        traj.cost_usd += out.cost_usd
        traj.model_latency_s += out.latency_s
        tok_s = round(out.output_tokens / out.latency_s, 1) if out.latency_s else None
        extra = {"route": out.route} if out.route else {}  # only routed systems record a route
        tel.end(llm_span, input_tokens=out.input_tokens, output_tokens=out.output_tokens,
                latency_s=out.latency_s, tok_s=tok_s, n_tool_calls=len(out.tool_calls),
                simulated=out.simulated, **extra)
        if out.text:
            tel.message(llm_span, "assistant", out.text)
        messages.append(out.to_message())

        if not out.tool_calls:
            traj.final_text = out.text
            traj.stop_reason = "final"
            break

        for call in out.tool_calls:
            if len(traj.steps) >= max_calls:
                traj.stop_reason = "max_tool_calls"
                break
            tspan = tel.start("tool", call.name, parent=llm_span, args=call.arguments,
                              parallel=len(out.tool_calls) > 1)
            child = None
            if call.parse_error:
                ok, result = False, {"status": 422, "error": call.parse_error}
                meta = {"status": 422, "injected": False, "hallucinated": False}
            elif call.name in handlers:
                ok, result, meta, child = handlers[call.name](call.arguments, tspan)
            else:
                ok, result, meta = registry.call(call.name, call.arguments)
            if out.simulated:
                tel.advance(SIMULATED_TOOL_LATENCY_S)
            if not ok:
                tel.tool_error(tspan, meta["status"], result, meta["injected"])
            tel.end(tspan, status="ok" if ok else "error", http_status=meta["status"], result=result)

            step = Step(
                agent=agent_role, turn=turn, group=turn, tool=call.name, args=call.arguments, ok=ok,
                status=meta["status"], injected=meta["injected"], hallucinated=meta["hallucinated"],
                parse_error=bool(call.parse_error), result=result,
            )
            traj.steps.append(step)
            if child is not None:
                child.parent_step = step
                traj.children.append(child)
            messages.append({"role": "tool", "tool_call_id": call.id, "content": json.dumps(result)})

        if traj.stop_reason == "max_tool_calls":
            break
    else:
        traj.stop_reason = "max_turns"

    tel.end(agent_span, status="ok" if traj.stop_reason == "final" else "error",
            stop_reason=traj.stop_reason, turns=traj.turns, tool_calls=len(traj.steps))
    return traj
