"""Runs spec × models × k trials and writes report.json and trace.json.

    python -m harness.runner --spec specs/refund_chain.yaml \
        --models mock-good mock-naive --trials 3 --out out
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
from .tools import TOOLS, ToolRegistry
from .world import World

REQUIRED_SPEC_KEYS = ("id", "archetype", "prompt", "world", "assertions")


def load_spec(path: str | Path) -> dict[str, Any]:
    spec = yaml.safe_load(Path(path).read_text())
    missing = [k for k in REQUIRED_SPEC_KEYS if k not in spec]
    if missing:
        raise ValueError(f"{path}: spec is missing {', '.join(missing)}")
    return spec


def run_trial(spec: dict[str, Any], model: str, trial: int, world: World,
              sink: EventSink | None = None) -> dict[str, Any]:
    world.reset()  # isolated state per trial: nothing leaks between pass^k runs
    before = world.snapshot()
    run_id = f"{spec['id']}·{model}·t{trial}"
    tel = Telemetry(run_id, sink)
    registry = ToolRegistry(world, spec.get("faults"))
    adapter = get_adapter(model)

    wall0 = time.perf_counter()
    traj = run_agent(adapter, registry, spec["prompt"], spec.get("budgets", {}), tel)
    wall = time.perf_counter() - wall0

    result = grade(world, traj, spec, {t.name for t in TOOLS if t.distractor})
    return {
        "run_id": run_id,
        "model": model,
        "trial": trial,
        **result,
        "stop_reason": traj.stop_reason,
        "error": traj.error,
        "final_text": traj.final_text,
        "turns": traj.turns,
        "input_tokens": traj.input_tokens,
        "output_tokens": traj.output_tokens,
        "cost_usd": round(traj.cost_usd, 6),
        # For simulated runs, wall-clock time is the simulated model + tool time.
        "latency_s": round(tel.now() if adapter.name.startswith("mock") else wall, 4),
        "steps": [asdict(s) for s in traj.steps],
        "world_before": before,
        "world_after": world.snapshot(),
        "events": tel.events,
    }


def summarize(spec: dict[str, Any], model: str, trials: list[dict[str, Any]]) -> dict[str, Any]:
    n = len(trials)
    c = sum(t["passed"] for t in trials)
    cost = sum(t["cost_usd"] for t in trials)
    m = [t["metrics"] for t in trials]

    def avg(key: str) -> float | None:
        vals = [x[key] for x in m if x.get(key) is not None]
        return round(mean(vals), 3) if vals else None

    return {
        "task": spec["id"],
        "archetype": spec["archetype"],
        "model": model,
        "trials": n,
        "passes": c,
        "pass@1": round(c / n, 3),
        "pass^k": {str(k): round(pass_hat_k(n, c, k), 3) for k in range(1, n + 1)},
        "avg_latency_s": round(mean(t["latency_s"] for t in trials), 3),
        "avg_tool_calls": avg("tool_calls"),
        "step_efficiency": avg("step_efficiency"),
        "schema_validity": avg("schema_validity"),
        "recovery_rate": avg("recovery_rate"),
        "parallelism_ratio": avg("parallelism_ratio"),
        "hallucinated_tools": sum(x["hallucinated_tools"] for x in m),
        "blind_retries": sum(x["blind_retries"] for x in m),
        "total_cost_usd": round(cost, 6),
        "cost_per_success_usd": round(cost / c, 6) if c else None,
        "adapter_errors": sum(t["stop_reason"] == "adapter_error" for t in trials),
    }


def run(spec_path: str, models: list[str], trials: int, sink: EventSink | None = None) -> dict[str, Any]:
    spec = load_spec(spec_path)
    world = World(spec["world"].get("seed", {}))
    leaderboard, all_trials = [], []
    for model in models:
        rs = [run_trial(spec, model, i, world, sink) for i in range(1, trials + 1)]
        all_trials.extend(rs)
        leaderboard.append(summarize(spec, model, rs))
    return {
        "id": uuid.uuid4().hex[:8],
        "created": time.strftime("%Y-%m-%dT%H:%M:%S"),
        "spec": {k: spec[k] for k in ("id", "archetype", "title", "prompt") if k in spec},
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


def _print_table(rows: list[dict[str, Any]]) -> None:
    cols = [("model", 18), ("pass@1", 7), ("pass^k", 7), ("calls", 6), ("eff", 6),
            ("recov", 6), ("halluc", 7), ("latency", 8), ("$/success", 10)]
    print("  ".join(f"{c:<{w}}" for c, w in cols))
    for r in rows:
        k = str(r["trials"])
        vals = [r["model"], r["pass@1"], r["pass^k"][k], r["avg_tool_calls"], r["step_efficiency"],
                r["recovery_rate"], r["hallucinated_tools"], f"{r['avg_latency_s']}s",
                r["cost_per_success_usd"]]
        print("  ".join(f"{str('-' if v is None else v):<{w}}" for v, (_, w) in zip(vals, cols)))


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description="Run an agent tool-calling benchmark task.")
    p.add_argument("--spec", required=True)
    p.add_argument("--models", nargs="+", default=["mock-good"])
    p.add_argument("--trials", type=int, default=3)
    p.add_argument("--out", default="out")
    a = p.parse_args(argv)

    result = run(a.spec, a.models, a.trials)
    trace_p, report_p = write_outputs(result, a.out)
    print(f"\nTask: {result['spec']['id']} ({result['spec']['archetype']}), {a.trials} trial(s) per model\n")
    _print_table(result["leaderboard"])
    for t in result["trials"]:
        if not t["passed"]:
            failed = [x["detail"] for x in t["assertions"] if not x["passed"]]
            print(f"\n✗ {t['run_id']}: stop={t['stop_reason']} {t['error'] or ''} {failed}")
    print(f"\nWrote {report_p} and {trace_p}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
