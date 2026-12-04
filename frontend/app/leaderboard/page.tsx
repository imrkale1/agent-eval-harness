"use client";

import { useMemo, useState } from "react";
import { OpenTraceButton } from "@/components/AppShell";
import { ArchetypeHeatmap } from "@/components/leaderboard/ArchetypeHeatmap";
import { LeaderboardRace } from "@/components/race/LeaderboardRace";
import { ReliabilityScatter } from "@/components/leaderboard/ReliabilityScatter";
import { SummaryTable, TaskTable } from "@/components/leaderboard/tables";
import { CARD, PageHeader, Panel, Segmented, cx } from "@/components/ui/primitives";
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
    <div className={cx(CARD, "px-6 py-5")}>
      <div className="text-[13px] text-zinc-500">{label}</div>
      {row ? (
        <>
          <div className="mt-2 text-[26px] font-semibold leading-none text-white">{value}</div>
          <div className="mt-2 flex items-center gap-2 text-[13.5px] text-zinc-300">
            <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: modelColor(row.model, models) }} />
            <span className="truncate">{row.model}</span>
          </div>
        </>
      ) : (
        <div className="mt-2 text-[26px] text-zinc-600">—</div>
      )}
    </div>
  );
}

export default function LeaderboardPage() {
  const report = useDashboard((s) => s.report);
  const trace = useDashboard((s) => s.trace);
  const [costAxis, setCostAxis] = useState<"latency" | "cost">("latency");
  const summary = useMemo(() => report?.summary ?? [], [report]);
  const leaderboard = report?.leaderboard ?? [];
  const models = useMemo(() => {
    const ms = trace?.models ? [...trace.models] : [];
    for (const r of summary) if (!ms.includes(r.model)) ms.push(r.model);
    return ms;
  }, [trace, summary]);

  if (!report) {
    return (
      <div className="space-y-6">
        <PageHeader title="Leaderboard" subtitle="How the models compare across every task." action={<OpenTraceButton />} />
        <div className={cx(CARD, "flex h-[40vh] items-center justify-center text-sm text-zinc-500")}>
          No report loaded yet. Open a trace or finish a live run.
        </div>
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
    <div className="space-y-6">
      <PageHeader
        title="Leaderboard"
        subtitle={`${summary.length} models · ${tasks} tasks · ${trace?.trials_per_task ?? "k"} trials each · graded on final world state`}
        action={<OpenTraceButton />}
      />

      <div className="grid grid-cols-2 gap-5 lg:grid-cols-4">
        <Kpi label={`Most reliable (${kKey})`} row={mostReliable} value={mostReliable ? fmtPct(passKValue(mostReliable)) : ""} models={models} />
        <Kpi label="Fastest (avg latency)" row={fastest} value={fastest ? fmtSec(fastest.avg_latency_s) : ""} models={models} />
        <Kpi label="Cheapest per success" row={cheapest} value={cheapest ? fmtUsd(cheapest.cost_per_success_usd) : ""} models={models} />
        <Kpi label="Best fault recovery" row={recovery} value={recovery ? fmtPct(recovery.recovery_rate) : ""} models={models} />
      </div>

      {trace && <LeaderboardRace trace={trace} models={models} />}

      <Panel title="Summary" subtitle={`One row per model, sorted by ${kKey}`} bodyClassName="pb-2">
        <SummaryTable rows={summary} models={models} />
      </Panel>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <Panel
          title="Reliability trade-off"
          subtitle={`${kKey} against ${costAxis === "latency" ? "average latency" : "cost per success"}`}
          actions={
            <Segmented
              label="Trade-off axis"
              value={costAxis}
              onChange={setCostAxis}
              options={[
                { value: "latency", label: "Latency" },
                { value: "cost", label: "Cost" },
              ]}
            />
          }
          className="h-[380px]"
          bodyClassName="px-2 pb-2"
        >
          <ReliabilityScatter rows={summary} models={models} metric={costAxis} />
        </Panel>
        <Panel title="By archetype" subtitle="pass@1 per stress archetype" bodyClassName="pb-2">
          <ArchetypeHeatmap rows={summary} models={models} />
        </Panel>
      </div>

      <Panel title="Per task" subtitle="One row per task and model" bodyClassName="pb-2">
        <TaskTable rows={leaderboard} models={models} />
      </Panel>
    </div>
  );
}
