"""Layer 5 (grading half).

Pass/fail comes from deterministic assertions over the FINAL world state, not
from matching the exact tool-call sequence, so a valid alternative path still
passes. Trajectory metrics are scored separately to reward clean execution.
"""

from __future__ import annotations

from math import comb
from typing import Any

from .orchestrator import Trajectory
from .world import World


def _matching_rows(world: World, table: str, where: dict[str, Any]) -> list[dict[str, Any]]:
    clause = " AND ".join(f"{k} = ?" for k in where) or "1=1"
    return world.query(f"SELECT * FROM {table} WHERE {clause}", tuple(where.values()))


def check_assertion(world: World, a: dict[str, Any]) -> dict[str, Any]:
    rows = _matching_rows(world, a["table"], a.get("where", {}))
    kind = a["kind"]
    if kind == "db_row_absent":
        return {**a, "passed": not rows, "detail": f"{len(rows)} matching row(s)"}
    if kind != "db_row_exists":
        raise ValueError(f"unknown assertion kind {kind!r}")
    if not rows:
        return {**a, "passed": False, "detail": "no matching row"}
    expect, tol = a.get("expect", {}), a.get("tolerance_cents", 0)
    for r in rows:
        if all(
            abs(r[k] - v) <= tol if isinstance(v, (int, float)) and isinstance(r.get(k), (int, float))
            else r.get(k) == v
            for k, v in expect.items()
        ):
            return {**a, "passed": True, "detail": f"matched row {r}"}
    got = [{k: r.get(k) for k in expect} for r in rows]
    return {**a, "passed": False, "detail": f"rows exist but values differ: got {got}"}


def trajectory_metrics(traj: Trajectory, spec: dict[str, Any], distractors: set[str]) -> dict[str, Any]:
    steps = traj.steps
    n = len(steps)
    optimal = spec.get("trajectory", {}).get("optimal_tool_calls")

    invalid = [s for s in steps if s.hallucinated or s.parse_error or (s.status == 422 and not s.injected)]

    # Error recovery: an injected fault counts as recovered if the same tool succeeds later.
    injected_idx = [i for i, s in enumerate(steps) if s.injected]
    recovered = sum(any(t.tool == steps[i].tool and t.ok for t in steps[i + 1:]) for i in injected_idx)

    # Blind retries: an identical call repeated right after it failed with a non-transient error.
    blind = sum(
        1 for a, b in zip(steps, steps[1:])
        if not a.ok and a.status not in (429, 503) and (a.tool, a.args) == (b.tool, b.args)
    )

    turns_with_calls: dict[int, int] = {}
    for s in steps:
        turns_with_calls[s.group] = turns_with_calls.get(s.group, 0) + 1
    parallel_turns = sum(1 for c in turns_with_calls.values() if c > 1)

    return {
        "tool_calls": n,
        "optimal_tool_calls": optimal,
        "step_efficiency": round(min(1.0, optimal / n), 3) if optimal and n else None,
        "schema_validity": round(1 - len(invalid) / n, 3) if n else None,
        "hallucinated_tools": sum(s.hallucinated for s in steps),
        "distractor_calls": sum(s.tool in distractors for s in steps),
        "injected_faults": len(injected_idx),
        "recovered_faults": recovered,
        "recovery_rate": round(recovered / len(injected_idx), 3) if injected_idx else None,
        "blind_retries": blind,
        "parallelism_ratio": round(parallel_turns / len(turns_with_calls), 3) if turns_with_calls else 0.0,
    }


def grade(world: World, traj: Trajectory, spec: dict[str, Any], distractors: set[str]) -> dict[str, Any]:
    results = [check_assertion(world, a) for a in spec.get("assertions", [])]
    state_ok = all(r["passed"] for r in results)
    finished = traj.stop_reason == "final"
    passed = state_ok and finished
    metrics = trajectory_metrics(traj, spec, distractors)
    if not passed:
        # Fewer calls than optimal on a failed run means skipped work, not efficiency.
        metrics["step_efficiency"] = None
    return {
        "passed": passed,
        "state_passed": state_ok,
        "finished": finished,
        "assertions": results,
        "metrics": metrics,
    }


def pass_hat_k(n: int, c: int, k: int) -> float:
    """Unbiased estimate of P(all k independent trials pass) from c passes in n trials (tau-bench)."""
    return comb(c, k) / comb(n, k) if n >= k else float("nan")
