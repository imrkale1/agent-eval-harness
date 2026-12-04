"use client";

import { useMemo } from "react";
import { ArchetypeHeatmap } from "@/components/leaderboard/ArchetypeHeatmap";
import { ReliabilityScatter } from "@/components/leaderboard/ReliabilityScatter";
import { SummaryTable, TaskTable } from "@/components/leaderboard/tables";
import { Panel } from "@/components/ui/primitives";
import { modelColor } from "@/lib/colors";
import { fmtPct, fmtSec, fmtUsd } from "@/lib/format";
import { useDashboard } from "@/lib/store";
import { type SummaryRow, passKKey, passKValue } from "@/lib/trace";

function best(rows: SummaryRow[], f: (r: SummaryRow) => number | null, dir: "max" | "min"): SummaryRow | null {
  let out: SummaryRow | null = null;
  for (const r of rows) {
    const v = f(r);
    if (v === null || v === undefined) continue;
    const cur = out ? f(out) : null;
    if (cur === null || (dir === "max" ? v > cur : v < cur)) out = r;
  }
  return out;
}

function Kpi({ label, row, value, models }: { label: string; row: SummaryRow | null; value: string; models: readonly string[] }) {
  return (
    <div className="rounded-2xl border border-white/[0.06] bg-zinc-900/50 px-4 py-3 backdrop-blur">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">{label}</div>
      {row ? (
        <>
          <div className="mt-1 flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: modelColor(row.model, models) }} />
            <span className="truncate font-mono text-[15px] font-semibold text-white">{row.model}</span>
          </div>
          <div className="font-mono text-[12px] text-zinc-400">{value}</div>
        </>
      ) : (
        <div className="mt-1 text-sm text-zinc-600">—</div>
      )}
    </div>
  );
}

export default function LeaderboardPage() {
  const report = useDashboard((s) => s.report);
  const trace = useDashboard((s) => s.trace);
  const summary = useMemo(() => report?.summary ?? [], [report]);
  const leaderboard = report?.leaderboard ?? [];
  const models = useMemo(() => {
    const ms = trace?.models ? [...trace.models] : [];
    for (const r of summary) if (!ms.includes(r.model)) ms.push(r.model);
    return ms;
  }, [trace, summary]);

  if (!report) {
    return (
      <div className="flex h-[50vh] items-center justify-center rounded-2xl border border-dashed border-white/10 text-sm text-zinc-500">
        No report loaded yet. Load a trace or finish a live run.
      </div>
    );
  }

  const kKey = passKKey(summary[0]) ?? "pass^k";
  const mostReliable = best(summary, passKValue, "max");
  const fastest = best(summary, (r) => r.avg_latency_s, "min");
  const cheapest = best(summary, (r) => r.cost_per_success_usd, "min");
  const recovery = best(summary, (r) => r.recovery_rate, "max");
  const tasks = new Set(leaderboard.map((r) => r.task)).size;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-white">Leaderboard</h1>
          <p className="text-[12px] text-zinc-500">
            {summary.length} models · {tasks} tasks · {trace?.trials_per_task ?? "k"} trials each · graded on final world state · run {report.id}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label={`most reliable (${kKey})`} row={mostReliable} value={mostReliable ? fmtPct(passKValue(mostReliable)) : ""} models={models} />
        <Kpi label="fastest (avg latency)" row={fastest} value={fastest ? fmtSec(fastest.avg_latency_s) : ""} models={models} />
        <Kpi label="cheapest per success" row={cheapest} value={cheapest ? fmtUsd(cheapest.cost_per_success_usd) : ""} models={models} />
        <Kpi label="best fault recovery" row={recovery} value={recovery ? fmtPct(recovery.recovery_rate) : ""} models={models} />
      </div>

      <Panel title="Summary" subtitle="One row per model across all tasks · sorted by pass^k">
        <SummaryTable rows={summary} models={models} />
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title={`Reliability vs latency`} subtitle={`${kKey} against average trial latency`} className="h-[340px]">
          <ReliabilityScatter rows={summary} models={models} metric="latency" />
        </Panel>
        <Panel title={`Reliability vs cost`} subtitle={`${kKey} against cost per successful task`} className="h-[340px]">
          <ReliabilityScatter rows={summary} models={models} metric="cost" />
        </Panel>
      </div>

      <Panel title="Archetype × model" subtitle="pass@1 per stress archetype">
        <ArchetypeHeatmap rows={summary} models={models} />
      </Panel>

      <Panel title="Per task" subtitle="One row per (task, model)">
        <TaskTable rows={leaderboard} models={models} />
      </Panel>
    </div>
  );
}
