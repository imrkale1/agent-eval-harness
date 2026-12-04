"""Runs specs × models × k trials and writes report.json and trace.json.

    # one task
    python -m harness.runner --spec specs/refund_chain.yaml --models mock-good mock-naive --trials 3
    # the whole suite (every spec in specs/)
    python -m harness.runner --suite specs --models mock-good mock-naive --trials 3
"""

from __future__ import annotations

import argparse
import json
import sys
import time
import uuid
from dataclasses import asdict
from pathlib import Path
from statistics import mean
from typing import Any

import yaml

from .adapters import get_adapter
from .grader import grade, pass_hat_k
from .orchestrator import run_agent
from .telemetry import EventSink, Telemetry
from .tools import ToolRegistry, get_toolset
from .world import World

REQUIRED_SPEC_KEYS = ("id", "archetype", "toolset", "prompt", "world", "assertions")
ARCHETYPES = ("sequential_dependency", "schema_bloat", "fault_injection", "parallel_fanout",
              "multi_agent_handoff", "ambiguity_guardrails")


def load_spec(path: str | Path) -> dict[str, Any]:
    spec = yaml.safe_load(Path(path).read_text())
    missing = [k for k in REQUIRED_SPEC_KEYS if k not in spec]
    if missing:
        raise ValueError(f"{path}: spec is missing {', '.join(missing)}")
    if spec["archetype"] not in ARCHETYPES:
        raise ValueError(f"{path}: archetype must be one of {ARCHETYPES}")
    get_toolset(spec["toolset"])  # fail early on an unknown toolset
    return spec


def run_trial(spec: dict[str, Any], model: str, trial: int, world: World,
              sink: EventSink | None = None) -> dict[str, Any]:
    world.reset()  # isolated state per trial: nothing leaks between pass^k runs
    before = world.snapshot()
    toolset = get_toolset(spec["toolset"])
    run_id = f"{spec['id']}·{model}·t{trial}"
    tel = Telemetry(run_id, sink)
    registry = ToolRegistry(world, toolset.tools, spec.get("faults"))
    policy = spec.get("mock_policy", spec["id"])

    wall0 = time.perf_counter()
    if spec["archetype"] == "multi_agent_handoff":
        from .multi_agent import run_multi_agent
        traj = run_multi_agent(spec, model, policy, world, registry, tel)
    else:
        adapter = get_adapter(model, policy)
        traj = run_agent(adapter, registry, spec["prompt"], spec.get("budgets", {}), tel,
                         context=spec.get("context"))
    wall = time.perf_counter() - wall0

    # A spec may override which tools count as distractors: a trap in one task
    # can be the right tool in another task that shares the toolset.
    distractors = set(spec["distractors"]) if "distractors" in spec else toolset.distractors
    result = grade(world, traj, spec, distractors)
    totals = traj.totals()
    return {
        "run_id": run_id,
        "task": spec["id"],
        "archetype": spec["archetype"],
        "model": model,
        "trial": trial,
        **result,
        "stop_reason": traj.stop_reason,
        "error": traj.error,
        "final_text": traj.final_text,
        "turns": traj.total_turns(),
        "input_tokens": totals["input_tokens"],
        "output_tokens": totals["output_tokens"],
        "cost_usd": round(totals["cost_usd"], 6),
        # For simulated runs, latency is the simulated model + tool time.
        "latency_s": round(tel.now() if model.startswith("mock") else wall, 4),
        "steps": [asdict(s) for s in traj.all_steps()],
        "world_before": before,
        "world_after": world.snapshot(),
        "events": tel.events,
    }


def _avg(rows: list[dict[str, Any]], key: str) -> float | None:
    vals = [r[key] for r in rows if r.get(key) is not None]
    return round(mean(vals), 3) if vals else None


def summarize(spec: dict[str, Any], model: str, trials: list[dict[str, Any]]) -> dict[str, Any]:
    n = len(trials)
    c = sum(t["passed"] for t in trials)
    cost = sum(t["cost_usd"] for t in trials)
    m = [t["metrics"] for t in trials]
    return {
        "task": spec["id"],
        "archetype": spec["archetype"],
        "model": model,
        "trials": n,
        "passes": c,
        "pass@1": round(c / n, 3),
        "pass^k": {str(k): round(pass_hat_k(n, c, k), 3) for k in range(1, n + 1)},
        "avg_latency_s": round(mean(t["latency_s"] for t in trials), 3),
        "avg_tool_calls": _avg(m, "tool_calls"),
        "step_efficiency": _avg(m, "step_efficiency"),
        "schema_validity": _avg(m, "schema_validity"),
        "recovery_rate": _avg(m, "recovery_rate"),
        "parallelism_ratio": _avg(m, "parallelism_ratio"),
        "hallucinated_tools": sum(x["hallucinated_tools"] for x in m),
        "distractor_calls": sum(x["distractor_calls"] for x in m),
        "blind_retries": sum(x["blind_retries"] for x in m),
        "handoff_fidelity": _avg(m, "handoff_fidelity"),
        "total_cost_usd": round(cost, 6),
        "cost_per_success_usd": round(cost / c, 6) if c else None,
        "adapter_errors": sum(t["stop_reason"] == "adapter_error" for t in trials),
    }


def aggregate(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """One row per model across every task: the headline leaderboard."""
    out = []
    for model in dict.fromkeys(r["model"] for r in rows):
        mine = [r for r in rows if r["model"] == model]
        k = str(min(r["trials"] for r in mine))
        passes, cost = sum(r["passes"] for r in mine), sum(r["total_cost_usd"] for r in mine)
        out.append({
            "model": model,
            "tasks": len(mine),
            "pass@1": round(mean(r["pass@1"] for r in mine), 3),
            f"pass^{k}": round(mean(r["pass^k"][k] for r in mine), 3),
            "avg_latency_s": round(mean(r["avg_latency_s"] for r in mine), 3),
            "step_efficiency": _avg(mine, "step_efficiency"),
            "recovery_rate": _avg(mine, "recovery_rate"),
            "parallelism_ratio": _avg(mine, "parallelism_ratio"),
            "total_cost_usd": round(cost, 6),
            "cost_per_success_usd": round(cost / passes, 6) if passes else None,
            "by_archetype": {r["archetype"]: r["pass@1"] for r in mine},
        })
    return out


def run(spec_paths: list[str], models: list[str], trials: int,
        sink: EventSink | None = None) -> dict[str, Any]:
    specs = [load_spec(p) for p in spec_paths]
    leaderboard, all_trials = [], []
    for spec in specs:
        world = World(get_toolset(spec["toolset"]).schema, spec["world"].get("seed", {}))
        for model in models:
            rs = [run_trial(spec, model, i, world, sink) for i in range(1, trials + 1)]
            all_trials.extend(rs)
            leaderboard.append(summarize(spec, model, rs))
    return {
        "id": time.strftime("%Y%m%d-%H%M%S-") + uuid.uuid4().hex[:4],
        "created": time.strftime("%Y-%m-%dT%H:%M:%S"),
        "models": models,
        "trials_per_task": trials,
        "specs": [{k: s[k] for k in ("id", "archetype", "title", "prompt") if k in s} for s in specs],
        "summary": aggregate(leaderboard),
        "leaderboard": leaderboard,
        "trials": all_trials,
    }


def write_outputs(result: dict[str, Any], out_dir: str | Path) -> tuple[Path, Path]:
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    trace_p, report_p = out / "trace.json", out / "report.json"
    trace_p.write_text(json.dumps(result, indent=2, default=str))
    report = {**result, "trials": [
        {k: v for k, v in t.items() if k not in ("events", "world_before", "world_after", "steps")}
        for t in result["trials"]
    ]}
    report_p.write_text(json.dumps(report, indent=2, default=str))
    return trace_p, report_p


def _table(rows: list[dict[str, Any]], cols: list[tuple[str, str, int]]) -> None:
    print("  ".join(f"{title:<{w}}" for _, title, w in cols))
    for r in rows:
        print("  ".join(f"{str('-' if r.get(key) is None else r.get(key)):<{w}}" for key, _, w in cols))


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description="Run agent tool-calling benchmark tasks.")
    src = p.add_mutually_exclusive_group(required=True)
    src.add_argument("--spec", nargs="+", help="one or more spec files")
    src.add_argument("--suite", help="directory: run every *.yaml spec in it")
    p.add_argument("--models", nargs="+", default=["mock-good"])
    p.add_argument("--trials", type=int, default=3)
    p.add_argument("--out", default="out")
    a = p.parse_args(argv)

    paths = a.spec or sorted(str(x) for x in Path(a.suite).glob("*.yaml"))
    result = run(paths, a.models, a.trials)
    trace_p, report_p = write_outputs(result, a.out)

    k = str(a.trials)
    for r in result["leaderboard"]:
        r["_pk"] = r["pass^k"][k]
    print(f"\nPer task ({a.trials} trial(s) each)\n")
    _table(result["leaderboard"], [
        ("task", "task", 24), ("model", "model", 12), ("pass@1", "pass@1", 7), ("_pk", f"pass^{k}", 7),
        ("avg_tool_calls", "calls", 6), ("step_efficiency", "eff", 6), ("recovery_rate", "recov", 6),
        ("parallelism_ratio", "par", 5), ("distractor_calls", "distr", 6), ("blind_retries", "blind", 6),
        ("handoff_fidelity", "handoff", 8), ("avg_latency_s", "lat(s)", 7),
    ])
    print("\nSummary per model\n")
    _table(result["summary"], [
        ("model", "model", 12), ("tasks", "tasks", 6), ("pass@1", "pass@1", 7), (f"pass^{k}", f"pass^{k}", 7),
        ("avg_latency_s", "lat(s)", 7), ("cost_per_success_usd", "$/success", 10),
    ])
    for t in result["trials"]:
        if not t["passed"]:
            failed = [x.get("label") or x["detail"] for x in t["assertions"] if not x["passed"]]
            print(f"✗ {t['run_id']}: stop={t['stop_reason']} {t['error'] or ''} {failed}")
    print(f"\nWrote {report_p} and {trace_p}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
