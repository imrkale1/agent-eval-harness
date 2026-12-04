"use client";

import { useMemo } from "react";
import { modelColor } from "@/lib/colors";
import { archetypeLabel } from "@/lib/format";
import { type TrialView, useDashboard } from "@/lib/store";
import { EmptyState, cx } from "@/components/ui/primitives";

interface TaskGroup {
  task: string;
  title?: string;
  archetype?: string;
  models: { model: string; trials: TrialView[] }[];
}

function trialState(t: TrialView): "pass" | "fail" | "running" | "streamed" {
  if (t.record) return t.record.passed ? "pass" : "fail";
  const last = t.events[t.events.length - 1];
  // A trial is finished when its root agent span has ended.
  const rootId = t.events.find((e) => e.type === "span_start" && e.parent_id === null)?.span_id;
  if (last && last.type === "span_end" && last.span_id === rootId) return "streamed";
  return "running";
}

export function TrialPicker() {
  const trials = useDashboard((s) => s.trials);
  const order = useDashboard((s) => s.trialOrder);
  const selected = useDashboard((s) => s.selectedRunId);
  const selectTrial = useDashboard((s) => s.selectTrial);
  const trace = useDashboard((s) => s.trace);

  const allModels = useMemo(() => {
    const ms = trace?.models ? [...trace.models] : [];
    for (const id of order) if (!ms.includes(trials[id].model)) ms.push(trials[id].model);
    return ms;
  }, [trace, order, trials]);

  const groups: TaskGroup[] = useMemo(() => {
    const byTask = new Map<string, TaskGroup>();
    for (const id of order) {
      const t = trials[id];
      let g = byTask.get(t.task);
      if (!g) {
        const spec = trace?.specs?.find((s) => s.id === t.task);
        g = { task: t.task, title: spec?.title, archetype: spec?.archetype ?? t.record?.archetype, models: [] };
        byTask.set(t.task, g);
      }
      let m = g.models.find((x) => x.model === t.model);
      if (!m) {
        m = { model: t.model, trials: [] };
        g.models.push(m);
      }
      m.trials.push(t);
    }
    for (const g of byTask.values()) for (const m of g.models) m.trials.sort((a, b) => a.trial - b.trial);
    return [...byTask.values()];
  }, [order, trials, trace]);

  if (groups.length === 0) return <EmptyState>No trials loaded.</EmptyState>;

  return (
    <div className="space-y-3">
      {groups.map((g) => (
        <div key={g.task} className="rounded-xl border border-white/[0.06] bg-zinc-900/40 p-2.5">
          <div className="mb-2 px-0.5">
            <div className="truncate text-[12px] font-semibold text-zinc-100" title={g.task}>
              {g.title ?? g.task}
            </div>
            <div className="flex items-center gap-1.5 text-[10px] text-zinc-500">
              <span className="truncate font-mono">{g.task}</span>
              {g.archetype && <span className="shrink-0 rounded bg-white/5 px-1 text-zinc-400">{archetypeLabel(g.archetype)}</span>}
            </div>
          </div>
          <div className="space-y-1">
            {g.models.map((m) => {
              const graded = m.trials.filter((t) => t.record);
              const passes = graded.filter((t) => t.record?.passed).length;
              return (
                <div key={m.model} className="flex items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-white/[0.02]">
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: modelColor(m.model, allModels) }} />
                  <span className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-zinc-300" title={m.model}>
                    {m.model}
                  </span>
                  {graded.length > 0 && (
                    <span className={cx("font-mono text-[10px]", passes === graded.length ? "text-emerald-400" : passes === 0 ? "text-rose-400" : "text-amber-300")}>
                      {passes}/{graded.length}
                    </span>
                  )}
                  <div className="flex gap-1">
                    {m.trials.map((t) => {
                      const st = trialState(t);
                      const isSel = t.runId === selected;
                      return (
                        <button
                          key={t.runId}
                          type="button"
                          onClick={() => selectTrial(t.runId)}
                          title={`${t.runId} · ${st}`}
                          aria-pressed={isSel}
                          className={cx(
                            "flex h-6 min-w-7 items-center justify-center gap-0.5 rounded-md px-1 font-mono text-[10px] font-semibold ring-1 transition",
                            st === "pass" && "bg-emerald-500/10 text-emerald-300 ring-emerald-400/30 hover:bg-emerald-500/20",
                            st === "fail" && "bg-rose-500/10 text-rose-300 ring-rose-400/30 hover:bg-rose-500/20",
                            st === "running" && "animate-pulse bg-sky-500/10 text-sky-300 ring-sky-400/30",
                            st === "streamed" && "bg-zinc-500/10 text-zinc-300 ring-zinc-400/30",
                            isSel && "!ring-2 !ring-indigo-400 shadow-[0_0_12px_rgb(129_140_248/0.5)]",
                          )}
                        >
                          {st === "pass" ? "✓" : st === "fail" ? "✕" : st === "running" ? "•" : "○"}
                          {t.trial}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
