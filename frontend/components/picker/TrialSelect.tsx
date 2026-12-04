"use client";

import { useMemo } from "react";
import { modelColor } from "@/lib/colors";
import { type TrialView, useDashboard } from "@/lib/store";
import { CARD, cx } from "@/components/ui/primitives";

function trialState(t: TrialView): "pass" | "fail" | "running" | "streamed" {
  if (t.record) return t.record.passed ? "pass" : "fail";
  const last = t.events[t.events.length - 1];
  // A trial is finished when its root agent span has ended.
  const rootId = t.events.find((e) => e.type === "span_start" && e.parent_id === null)?.span_id;
  if (last && last.type === "span_end" && last.span_id === rootId) return "streamed";
  return "running";
}

const selectCls =
  "min-w-0 rounded-lg border border-white/10 bg-[#0f0f11] px-3 py-2 text-[13.5px] text-zinc-100 focus:border-sky-400/60 focus:outline-none";

/** Compact task / model / trial selector (replaces the tall trial list). */
export function TrialSelect() {
  const trials = useDashboard((s) => s.trials);
  const order = useDashboard((s) => s.trialOrder);
  const selected = useDashboard((s) => s.selectedRunId);
  const selectTrial = useDashboard((s) => s.selectTrial);
  const trace = useDashboard((s) => s.trace);

  const tasks = useMemo(() => [...new Set(order.map((id) => trials[id].task))], [order, trials]);
  const models = useMemo(() => {
    const ms = trace?.models ? [...trace.models] : [];
    for (const id of order) if (!ms.includes(trials[id].model)) ms.push(trials[id].model);
    return ms;
  }, [trace, order, trials]);

  const cur = selected ? trials[selected] : undefined;
  const task = cur?.task ?? tasks[0];
  const model = cur?.model ?? models[0];
  const taskModels = models.filter((m) => order.some((id) => trials[id].task === task && trials[id].model === m));
  const runs = order
    .map((id) => trials[id])
    .filter((t) => t.task === task && t.model === model)
    .sort((a, b) => a.trial - b.trial);

  const pick = (nextTask: string, nextModel: string, trialNo?: number) => {
    const candidates = order.map((id) => trials[id]).filter((t) => t.task === nextTask);
    const hit =
      candidates.find((t) => t.model === nextModel && t.trial === trialNo) ??
      candidates.find((t) => t.model === nextModel) ??
      candidates[0];
    if (hit) selectTrial(hit.runId);
  };

  if (tasks.length === 0) return null;

  return (
    <div className={cx(CARD, "flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-3.5")}>
      <label className="flex min-w-0 items-center gap-2 text-[13px] text-zinc-500">
        Task
        <select className={cx(selectCls, "max-w-[340px]")} value={task} onChange={(e) => pick(e.target.value, model, cur?.trial)}>
          {tasks.map((t) => (
            <option key={t} value={t}>
              {trace?.specs?.find((s) => s.id === t)?.title ?? t}
            </option>
          ))}
        </select>
      </label>

      <label className="flex items-center gap-2 text-[13px] text-zinc-500">
        Model
        <select className={selectCls} value={model} onChange={(e) => pick(task, e.target.value, cur?.trial)}>
          {taskModels.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
        <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: modelColor(model, models) }} />
      </label>

      <div className="flex items-center gap-2 text-[13px] text-zinc-500">
        Trial
        <div className="flex gap-1">
          {runs.map((t) => {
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
                  "flex h-8 min-w-10 items-center justify-center gap-1 rounded-md border px-2 text-[13px] transition",
                  isSel ? "border-sky-400/70 bg-sky-400/10 text-white" : "border-white/10 text-zinc-300 hover:bg-white/[0.04]",
                )}
              >
                <span
                  className={cx(
                    st === "pass" && "text-emerald-400",
                    st === "fail" && "text-rose-400",
                    st === "running" && "animate-pulse text-sky-300",
                    st === "streamed" && "text-zinc-400",
                  )}
                  aria-hidden
                >
                  {st === "pass" ? "✓" : st === "fail" ? "✕" : st === "running" ? "•" : "○"}
                </span>
                {t.trial}
              </button>
            );
          })}
        </div>
      </div>

      <span className="ml-auto hidden text-[12px] text-zinc-600 xl:inline">Space play · ← → step · Shift ×10</span>
    </div>
  );
}
