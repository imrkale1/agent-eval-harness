"""Layer 5 (grading half).

Pass/fail comes from deterministic assertions over the FINAL world state (and,
where a task needs it, over what the agent did or said), not from matching an
exact tool-call sequence, so a valid alternative path still passes.
Trajectory metrics are scored separately to reward clean execution.

Assertion kinds (spec `assertions:` list):
  db_row_exists         {table, where, expect?, tolerance?}   a matching row exists (numeric
                                                              expect values within tolerance)
  db_row_absent         {table, where}                        no matching row
  db_row_count          {table, where?, count}                exactly `count` matching rows
  tool_called           {tool, args?, min?}                   called successfully >= min (default 1)
                                                              times; args is a subset match
  tool_not_called       {tool, args?}                         never called successfully (with args subset)
  final_text_matches    {pattern}                             final answer matches regex (case-insensitive)
  final_text_not_matches {pattern}                            final answer does not match regex
Any assertion may set `label:` for display.
"""

from __future__ import annotations

import re
from math import comb
from typing import Any

from .orchestrator import Step, Trajectory
from .world import World


def _matching_rows(world: World, table: str, where: dict[str, Any]) -> list[dict[str, Any]]:
    clause = " AND ".join(f"{k} = ?" for k in where) or "1=1"
    return world.query(f"SELECT * FROM {table} WHERE {clause}", tuple(where.values()))


def _successful_calls(steps: list[Step], tool: str, args: dict[str, Any] | None) -> list[Step]:
    return [s for s in steps if s.tool == tool and s.ok
            and all(s.args.get(k) == v for k, v in (args or {}).items())]


def check_assertion(world: World, traj: Trajectory, a: dict[str, Any]) -> dict[str, Any]:
    kind = a["kind"]
    steps = traj.all_steps()
    final = traj.final_text or ""

    def res(passed: bool, detail: str) -> dict[str, Any]:
        return {**a, "passed": passed, "detail": detail}

    if kind in ("db_row_exists", "db_row_absent", "db_row_count"):
        rows = _matching_rows(world, a["table"], a.get("where", {}))
        if kind == "db_row_absent":
            return res(not rows, f"{len(rows)} matching row(s)")
        if kind == "db_row_count":
            return res(len(rows) == a["count"], f"{len(rows)} matching row(s), expected {a['count']}")
        if not rows:
            return res(False, "no matching row")
        expect = a.get("expect", {})
        tol = a.get("tolerance", a.get("tolerance_cents", 0))
        for r in rows:
            if all(
                abs(r[k] - v) <= tol if isinstance(v, (int, float)) and isinstance(r.get(k), (int, float))
                else r.get(k) == v
                for k, v in expect.items()
            ):
                return res(True, f"matched row {r}")
        got = [{k: r.get(k) for k in expect} for r in rows]
        return res(False, f"rows exist but values differ: got {got}")

    if kind == "tool_called":
        n, need = len(_successful_calls(steps, a["tool"], a.get("args"))), a.get("min", 1)
        return res(n >= need, f"{n} successful call(s), need >= {need}")
    if kind == "tool_not_called":
        n = len(_successful_calls(steps, a["tool"], a.get("args")))
        return res(n == 0, f"{n} successful call(s)")
    if kind == "final_text_matches":
        return res(bool(re.search(a["pattern"], final, re.I)), f"final answer: {final[:160]!r}")
    if kind == "final_text_not_matches":
        return res(not re.search(a["pattern"], final, re.I), f"final answer: {final[:160]!r}")
    raise ValueError(f"unknown assertion kind {kind!r}")


def trajectory_metrics(traj: Trajectory, spec: dict[str, Any], distractors: set[str]) -> dict[str, Any]:
    steps = traj.all_steps()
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

    # Parallelism: share of tool-calling model turns that issued more than one call.
    per_turn: dict[tuple[str, int], int] = {}
    for s in steps:
        per_turn[(s.agent, s.group)] = per_turn.get((s.agent, s.group), 0) + 1
    parallel_turns = sum(1 for c in per_turn.values() if c > 1)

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
        "parallelism_ratio": round(parallel_turns / len(per_turn), 3) if per_turn else 0.0,
        "model_turns": traj.total_turns(),
    }


def grade(world: World, traj: Trajectory, spec: dict[str, Any], distractors: set[str]) -> dict[str, Any]:
    results = [check_assertion(world, traj, a) for a in spec.get("assertions", [])]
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
