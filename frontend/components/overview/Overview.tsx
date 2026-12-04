"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { modelColor } from "@/lib/colors";
import { archetypeLabel, fmtPct, fmtSec, fmtUsd } from "@/lib/format";
import { useDashboard } from "@/lib/store";
import { type LeaderboardRow, type Metric, type SummaryRow, passKKey, passKValue } from "@/lib/trace";
import { AlertIcon, CheckCircleIcon, ModelIcon } from "@/components/ui/icons";
import { ArrowLink, CARD, Panel, Segmented, cx } from "@/components/ui/primitives";

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Headline card: who leads, and how big the run was. */
export function StatusBanner({ summary, tasks, trials, k }: { summary: SummaryRow[]; tasks: number; trials: number; k: number | string }) {
  const kKey = passKKey(summary[0]) ?? "pass^k";
  let leader: SummaryRow | null = null;
  for (const r of summary) {
    const v = passKValue(r);
    if (isNum(v) && (!leader || v > (passKValue(leader) ?? -1))) leader = r;
  }
  const leaderScore = leader ? passKValue(leader) : null;
  const good = isNum(leaderScore) && leaderScore > 0;

  return (
    <div className={cx(CARD, "flex flex-wrap items-center gap-x-5 gap-y-2 px-6 py-5")}>
      <span
        className={cx(
          "flex h-11 w-11 shrink-0 items-center justify-center rounded-full ring-[1.5px]",
          good ? "text-emerald-400 ring-emerald-400/70" : "text-amber-300 ring-amber-300/70",
        )}
      >
        {good ? <CheckCircleIcon /> : <AlertIcon />}
      </span>
      <h2 className="text-[20px] font-semibold text-white">
        {leader && good ? (
          <>
            {leader.model} leads with {kKey} {fmtPct(leaderScore)}
          </>
        ) : (
          "No model passed every trial of a task"
        )}
      </h2>
      <p className="text-[13px] text-zinc-500">
        {summary.length} models · {tasks} tasks · {k} trials each · {trials} trials graded on final world state
      </p>
      <div className="ml-auto">
        <ArrowLink href="/leaderboard">View leaderboard</ArrowLink>
      </div>
    </div>
  );
}

/** One card per model: reliability first, then a per-task strip and cost/speed. */
export function ModelCard({ row, tasks, models }: { row: SummaryRow; tasks: LeaderboardRow[]; models: readonly string[] }) {
  const kKey = passKKey(row) ?? "pass^k";
  const color = modelColor(row.model, models);
  const passes = tasks.reduce((n, t) => n + t.passes, 0);
  const trials = tasks.reduce((n, t) => n + t.trials, 0);

  return (
    <div className={cx(CARD, "flex flex-col gap-5 px-6 py-5")}>
      <div className="flex items-start gap-3">
        <span style={{ color }}>
          <ModelIcon />
        </span>
        <div className="min-w-0">
          <div className="truncate text-[16px] font-semibold text-white">{row.model}</div>
          <div className="text-[13px] text-zinc-500">
            {passes}/{trials} trials passed
          </div>
        </div>
      </div>

      <div className="flex items-stretch gap-6">
        <div>
          <div className="text-[34px] font-semibold leading-none text-white">{fmtPct(passKValue(row))}</div>
          <div className="mt-1.5 text-[13px] text-zinc-500">{kKey}</div>
        </div>
        <div className="w-px bg-white/[0.08]" />
        <div className="pt-1">
          <div className="text-[20px] font-semibold leading-none text-white">{fmtPct(row["pass@1"])}</div>
          <div className="mt-1.5 text-[13px] text-zinc-500">pass@1</div>
        </div>
      </div>

      <div>
        <div className="flex gap-1" aria-label="Pass rate per task">
          {tasks.map((t) => {
            const p = isNum(t["pass@1"]) ? t["pass@1"] : 0;
            return (
              <span
                key={t.task}
                title={`${t.task}: ${t.passes}/${t.trials}`}
                className="h-2 flex-1 rounded-full"
                style={{ backgroundColor: p === 1 ? "#22c55e" : p === 0 ? "#ef4444" : "#f59e0b", opacity: 0.85 }}
              />
            );
          })}
        </div>
        <div className="mt-1.5 text-[11.5px] text-zinc-600">one bar per task</div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div>
          <div className="text-[15px] font-semibold text-zinc-100">{fmtSec(row.avg_latency_s)}</div>
          <div className="text-[12.5px] text-zinc-500">Avg latency</div>
        </div>
        <div>
          <div className="text-[15px] font-semibold text-zinc-100">{fmtUsd(row.cost_per_success_usd)}</div>
          <div className="text-[12.5px] text-zinc-500">Cost per success</div>
        </div>
      </div>
    </div>
  );
}

const SHORT_ARCHETYPE: Record<string, string> = {
  sequential_dependency: "Sequential",
  schema_bloat: "Schema bloat",
  fault_injection: "Faults",
  parallel_fanout: "Fan-out",
  multi_agent_handoff: "Handoff",
  ambiguity_guardrails: "Guardrails",
};

type ChartMetric = "pass" | "latency" | "cost";
const METRICS: { value: ChartMetric; label: string }[] = [
  { value: "pass", label: "Pass rate" },
  { value: "latency", label: "Latency" },
  { value: "cost", label: "Cost" },
];

/** Grouped bars: archetype × model for the chosen metric. */
export function ArchetypeChart({ rows, models }: { rows: LeaderboardRow[]; models: readonly string[] }) {
  const [metric, setMetric] = useState<ChartMetric>("pass");
  const fmt = metric === "pass" ? fmtPct : metric === "latency" ? fmtSec : fmtUsd;

  const data = useMemo(() => {
    const byArch = new Map<string, Record<string, number[]>>();
    const pick = (r: LeaderboardRow): Metric => (metric === "pass" ? r["pass@1"] : metric === "latency" ? r.avg_latency_s : r.total_cost_usd);
    for (const r of rows) {
      const v = pick(r);
      if (!isNum(v)) continue;
      const a = String(r.archetype);
      const m = byArch.get(a) ?? {};
      (m[r.model] ??= []).push(v);
      byArch.set(a, m);
    }
    return [...byArch.entries()].map(([a, m]) => {
      const out: Record<string, string | number> = { archetype: SHORT_ARCHETYPE[a] ?? archetypeLabel(a), full: archetypeLabel(a) };
      for (const [model, vs] of Object.entries(m)) out[model] = vs.reduce((x, y) => x + y, 0) / vs.length;
      return out;
    });
  }, [rows, metric]);

  return (
    <Panel
      title="By archetype"
      subtitle="Average per stress archetype"
      actions={<Segmented label="Chart metric" value={metric} options={METRICS} onChange={setMetric} />}
      className="h-[420px]"
      bodyClassName="flex flex-col px-3 pb-4"
    >
      <div className="flex gap-4 px-2 pb-2 text-[12.5px] text-zinc-400">
        {models.map((m) => (
          <span key={m} className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: modelColor(m, models) }} />
            {m}
          </span>
        ))}
      </div>
      <div className="min-h-0 flex-1">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 12, bottom: 4, left: 0 }} barGap={3} barCategoryGap="28%">
            <CartesianGrid stroke="#26262b" vertical={false} />
            <XAxis dataKey="archetype" stroke="#3f3f46" tick={{ fill: "#71717a", fontSize: 11.5 }} tickLine={false} interval={0} />
            <YAxis
              stroke="#3f3f46"
              tick={{ fill: "#71717a", fontSize: 11.5 }}
              tickLine={false}
              axisLine={false}
              width={52}
              domain={metric === "pass" ? [0, 1] : [0, "auto"]}
              tickFormatter={(v: number) => fmt(v)}
            />
            <Tooltip
              cursor={{ fill: "rgb(255 255 255 / 0.03)" }}
              content={({ active, payload }) =>
                active && payload?.length ? (
                  <div className="rounded-lg bg-zinc-950/95 px-3 py-2 text-[12px] shadow-xl ring-1 ring-white/10">
                    <div className="mb-1 font-semibold capitalize text-zinc-100">{String(payload[0].payload.full)}</div>
                    {payload.map((p) => (
                      <div key={String(p.dataKey)} className="flex items-center gap-2 text-zinc-400">
                        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: String(p.color) }} />
                        {String(p.dataKey)}: <span className="text-zinc-100">{fmt(p.value as number)}</span>
                      </div>
                    ))}
                  </div>
                ) : null
              }
            />
            {models.map((m) => (
              <Bar key={m} dataKey={m} fill={modelColor(m, models)} radius={[3, 3, 0, 0]} maxBarSize={28} />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Panel>
  );
}

/** Checklist of tasks with each model's result; a click opens that trial in Replay. */
export function TaskChecks({ rows, models }: { rows: LeaderboardRow[]; models: readonly string[] }) {
  const trace = useDashboard((s) => s.trace);
  const trialOrder = useDashboard((s) => s.trialOrder);
  const trials = useDashboard((s) => s.trials);
  const selectTrial = useDashboard((s) => s.selectTrial);
  const router = useRouter();

  const tasks = useMemo(() => [...new Set(rows.map((r) => r.task))], [rows]);
  const open = (task: string, model: string) => {
    const id = trialOrder.find((x) => trials[x].task === task && trials[x].model === model);
    if (id) selectTrial(id);
    router.push("/replay");
  };

  return (
    <Panel
      title="Task results"
      subtitle="Trials passed per model · click to replay"
      className="h-[420px]"
      bodyClassName="flex flex-col"
    >
      <div className="min-h-0 flex-1 overflow-y-auto px-5">
        <table className="w-full table-fixed text-[13.5px]">
          <thead>
            <tr className="text-left text-[12px] text-zinc-500">
              <th className="py-2 font-normal">Task</th>
              {models.map((m) => (
                <th key={m} className="w-[112px] truncate py-2 pl-3 text-right font-normal">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: modelColor(m, models) }} />
                    {m}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {tasks.map((task) => {
              const spec = trace?.specs?.find((s) => s.id === task);
              return (
                <tr key={task} className="border-t border-white/[0.04]">
                  <td className="max-w-0 py-2">
                    <div className="truncate text-zinc-200" title={spec?.title ?? task}>
                      {spec?.title ?? task}
                    </div>
                  </td>
                  {models.map((m) => {
                    const r = rows.find((x) => x.task === task && x.model === m);
                    if (!r) return <td key={m} className="py-2 pl-3 text-right text-zinc-600">—</td>;
                    const all = r.passes === r.trials;
                    const none = r.passes === 0;
                    return (
                      <td key={m} className="py-2 pl-3 text-right">
                        <button
                          type="button"
                          onClick={() => open(task, m)}
                          title={`${r.passes} of ${r.trials} trials passed`}
                          className={cx("whitespace-nowrap hover:underline", all ? "text-emerald-400" : none ? "text-rose-400" : "text-amber-300")}
                        >
                          <span aria-hidden>{all ? "✓" : none ? "✕" : "!"}</span> {r.passes}/{r.trials}
                          <span className="sr-only">{all ? " passed" : none ? " failed" : " flaky"}</span>
                        </button>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="px-5 pb-4 pt-3">
        <ArrowLink href="/replay">View all trials</ArrowLink>
      </div>
    </Panel>
  );
}
