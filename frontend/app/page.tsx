"use client";

import { useMemo } from "react";
import { OpenTraceButton } from "@/components/AppShell";
import { ArchetypeChart, ModelCard, StatusBanner, TaskChecks } from "@/components/overview/Overview";
import { CARD, PageHeader, cx } from "@/components/ui/primitives";
import { useDashboard } from "@/lib/store";

export default function OverviewPage() {
  const report = useDashboard((s) => s.report);
  const trace = useDashboard((s) => s.trace);
  const trialCount = useDashboard((s) => s.trialOrder.length);
  const summary = useMemo(() => report?.summary ?? [], [report]);
  const leaderboard = useMemo(() => report?.leaderboard ?? [], [report]);
  const models = useMemo(() => {
    const ms = trace?.models ? [...trace.models] : [];
    for (const r of summary) if (!ms.includes(r.model)) ms.push(r.model);
    return ms;
  }, [trace, summary]);
  const tasks = new Set(leaderboard.map((r) => r.task)).size;

  return (
    <div className="space-y-6">
      <PageHeader title="Overview" subtitle="Your benchmark run, at a glance." action={<OpenTraceButton />} />

      {!report ? (
        <div className={cx(CARD, "flex h-[40vh] items-center justify-center text-sm text-zinc-500")}>
          No report loaded yet. Open a trace or finish a live run.
        </div>
      ) : (
        <>
          <StatusBanner summary={summary} tasks={tasks} trials={trialCount} k={trace?.trials_per_task ?? "k"} />

          <div className="grid gap-5 [grid-template-columns:repeat(auto-fit,minmax(280px,1fr))]">
            {summary.map((row) => (
              <ModelCard key={row.model} row={row} tasks={leaderboard.filter((r) => r.model === row.model)} models={models} />
            ))}
          </div>

          <div className="grid gap-5 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
            <ArchetypeChart rows={leaderboard} models={models} />
            <TaskChecks rows={leaderboard} models={models} />
          </div>
        </>
      )}
    </div>
  );
}
