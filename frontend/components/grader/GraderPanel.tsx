"use client";

import { fmtNum, fmtPct, jsonPreview } from "@/lib/format";
import type { JsonValue } from "@/lib/trace";
import { useSelectedTrial } from "@/lib/store";
import { EmptyState, PassBadge, Panel, cx } from "@/components/ui/primitives";

const RATIO_RE = /(rate|ratio|efficiency|validity|fidelity)$/;

const METRIC_HINTS: Record<string, string> = {
  step_efficiency: "optimal tool calls / actual tool calls",
  schema_validity: "share of tool calls with schema-valid args",
  recovery_rate: "recovered faults / injected faults",
  parallelism_ratio: "share of calls issued in parallel turns",
  blind_retries: "identical call repeated right after an error",
  hallucinated_tools: "calls to tools that don't exist",
  distractor_calls: "calls to distractor tools",
  handoff_fidelity: "constraints preserved across handoffs",
  delegation_overhead: "delegations beyond the optimal number",
};

/** Object-valued metric like constraints_lost: {constraint: [workers it was dropped for]}. */
function ConstraintsLost({ value }: { value: JsonValue }) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const entries = Object.entries(value);
  if (entries.length === 0) return <span className="text-emerald-300">none lost</span>;
  return (
    <ul className="space-y-0.5">
      {entries.map(([c, workers]) => (
        <li key={c} className="text-rose-200">
          <span className="font-semibold">{c}</span>
          <span className="text-zinc-500"> dropped in handoff to </span>
          {Array.isArray(workers) ? workers.map(String).join(", ") : jsonPreview(workers)}
        </li>
      ))}
    </ul>
  );
}

function metricValue(key: string, v: JsonValue): string {
  if (v === null) return "—";
  if (typeof v === "number") return RATIO_RE.test(key) ? fmtPct(v) : fmtNum(v);
  if (typeof v === "boolean") return v ? "yes" : "no";
  if (typeof v === "string") return v;
  return jsonPreview(v, 40) || "none";
}

function metricTone(key: string, v: JsonValue): string {
  if (v === null) return "text-zinc-500";
  if (typeof v !== "number") return "text-zinc-300";
  if (RATIO_RE.test(key) && key !== "parallelism_ratio") return v >= 0.999 ? "text-emerald-300" : v >= 0.5 ? "text-amber-300" : "text-rose-300";
  if (["hallucinated_tools", "distractor_calls", "blind_retries", "duplicate_delegations", "tool_errors"].includes(key))
    return v > 0 ? "text-rose-300" : "text-zinc-200";
  return "text-zinc-200";
}

export function GraderPanel() {
  const trial = useSelectedTrial();
  const rec = trial?.record ?? null;

  return (
    <Panel
      title="Grader"
      subtitle={rec ? `${rec.assertions.filter((a) => a.passed).length}/${rec.assertions.length} assertions · stop: ${rec.stop_reason}` : "end-state assertions + trajectory metrics"}
      actions={rec ? <PassBadge passed={rec.passed} /> : null}
      className="h-full"
      bodyClassName="overflow-y-auto"
    >
      {!trial ? (
        <EmptyState>Pick a trial.</EmptyState>
      ) : !rec ? (
        <EmptyState>
          <span>
            <span className="mr-1.5 inline-block h-2 w-2 animate-pulse rounded-full bg-sky-400" />
            Trial still running. Grades arrive with the final report.
          </span>
        </EmptyState>
      ) : (
        <div className="space-y-4 p-4">
          <ul className="space-y-1.5">
            {rec.assertions.map((a, i) => (
              <li
                key={i}
                className={cx(
                  "flex gap-2.5 rounded-lg border px-3 py-2",
                  a.passed ? "border-emerald-500/15 bg-emerald-500/[0.04]" : "border-rose-500/20 bg-rose-500/[0.05]",
                )}
              >
                <span className={cx("mt-0.5 text-sm font-bold", a.passed ? "text-emerald-400" : "text-rose-400")} aria-label={a.passed ? "passed" : "failed"}>
                  {a.passed ? "✓" : "✕"}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
                    <span className="font-medium text-zinc-100">{a.label ?? a.kind}</span>
                    {a.label && <span className="font-mono text-[10px] text-zinc-500">{a.kind}</span>}
                    {a.table && <span className="rounded bg-white/5 px-1 font-mono text-[10px] text-zinc-400">{a.table}</span>}
                    {a.constraint && (
                      <span className="rounded bg-violet-500/10 px-1 font-mono text-[10px] text-violet-300" title="handoff constraint">
                        ⛓ {a.constraint}
                      </span>
                    )}
                  </div>
                  {a.detail && <div className="mt-0.5 break-words font-mono text-[10.5px] text-zinc-400">{a.detail}</div>}
                </div>
              </li>
            ))}
            {rec.assertions.length === 0 && <li className="text-xs text-zinc-500">No assertions recorded.</li>}
          </ul>

          <div>
            <h3 className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">Trajectory metrics</h3>
            <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
              {Object.entries(rec.metrics)
                .filter(([, v]) => v === null || typeof v !== "object")
                .map(([k, v]) => (
                <div key={k} className="min-w-0" title={METRIC_HINTS[k]}>
                  <div className="truncate text-[10px] text-zinc-500">{k.replace(/_/g, " ")}</div>
                  <div className={cx("font-mono text-[13px]", metricTone(k, v))}>{metricValue(k, v)}</div>
                </div>
              ))}
            </div>
            {Object.entries(rec.metrics)
              .filter(([, v]) => v !== null && typeof v === "object")
              .map(([k, v]) => (
                <div key={k} className="mt-3 text-[11px]">
                  <div className="mb-0.5 text-[10px] text-zinc-500">{k.replace(/_/g, " ")}</div>
                  {k === "constraints_lost" ? <ConstraintsLost value={v} /> : <span className="font-mono text-zinc-300">{jsonPreview(v, 120)}</span>}
                </div>
              ))}
          </div>

          {rec.blame && rec.blame.details.length > 0 && (
            <div>
              <h3 className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">Blame attribution</h3>
              <div className="mb-2 flex gap-2 font-mono text-[11px]">
                <span className="rounded bg-rose-500/10 px-2 py-0.5 text-rose-200 ring-1 ring-rose-400/20">orchestrator {rec.blame.orchestrator}</span>
                <span className="rounded bg-rose-500/10 px-2 py-0.5 text-rose-200 ring-1 ring-rose-400/20">worker {rec.blame.worker}</span>
              </div>
              <ul className="space-y-1 text-[11px]">
                {rec.blame.details.map((d, i) => (
                  <li key={i} className="flex gap-2">
                    <span className="shrink-0 rounded bg-white/5 px-1 font-mono text-[10px] text-zinc-300">{d.blame}</span>
                    <span className="text-zinc-400">
                      <span className="font-mono text-violet-300">{d.constraint}</span> · {d.assertion}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {(rec.final_text || rec.error) && (
            <div className="space-y-1.5">
              <h3 className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">Final answer</h3>
              {rec.final_text && <p className="rounded-lg bg-black/30 px-3 py-2 text-[12px] text-zinc-300 ring-1 ring-white/5">{rec.final_text}</p>}
              {rec.error && <p className="rounded-lg bg-rose-500/10 px-3 py-2 font-mono text-[11px] text-rose-200 ring-1 ring-rose-400/20">{rec.error}</p>}
              {!rec.passed && rec.final_text && (
                <p className="text-[10.5px] text-zinc-500">Graded on final world state, not on what the model claims.</p>
              )}
            </div>
          )}
        </div>
      )}
    </Panel>
  );
}
