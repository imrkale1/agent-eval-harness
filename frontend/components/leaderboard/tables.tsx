"use client";

import type { ReactNode } from "react";
import { modelColor } from "@/lib/colors";
import { archetypeLabel, fmtNum, fmtPct, fmtSec, fmtUsd } from "@/lib/format";
import { type LeaderboardRow, type Metric, type SummaryRow, passKKey, passKValue } from "@/lib/trace";
import { cx } from "@/components/ui/primitives";

/** Pass-rate cell: value plus a thin bar so the column scans at a glance. */
function RateCell({ v, best }: { v: Metric; best?: boolean }) {
  if (v === null || v === undefined) return <span className="text-zinc-600">—</span>;
  const tone = v >= 0.999 ? "#0aac23" : v >= 0.5 ? "#fbb315" : "#dc3c3d";
  return (
    <div className="flex items-center gap-2">
      <span className={cx("w-10 text-right font-mono", best ? "font-semibold text-white" : "text-zinc-200")}>{fmtPct(v)}</span>
      <span className="h-1.5 w-16 overflow-hidden rounded-full bg-white/5">
        <span className="block h-full rounded-full" style={{ width: `${v * 100}%`, backgroundColor: tone }} />
      </span>
    </div>
  );
}

function Th({ children, right, title }: { children: ReactNode; right?: boolean; title?: string }) {
  return (
    <th title={title} className={cx("whitespace-nowrap px-3 py-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-500", right && "text-right")}>
      {children}
    </th>
  );
}

function Td({ children, right, mono = true, className }: { children: ReactNode; right?: boolean; mono?: boolean; className?: string }) {
  return <td className={cx("whitespace-nowrap px-3 py-2 text-[12px] text-zinc-300", right && "text-right", mono && "font-mono", className)}>{children}</td>;
}

function ModelCell({ model, models }: { model: string; models: readonly string[] }) {
  return (
    <span className="inline-flex items-center gap-2 font-mono text-[12px] text-zinc-100">
      <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: modelColor(model, models) }} />
      {model}
    </span>
  );
}

function maxOf(rows: SummaryRow[], f: (r: SummaryRow) => Metric): number | null {
  const vs = rows.map(f).filter((v): v is number => typeof v === "number");
  return vs.length ? Math.max(...vs) : null;
}
function minOf(rows: SummaryRow[], f: (r: SummaryRow) => Metric): number | null {
  const vs = rows.map(f).filter((v): v is number => typeof v === "number");
  return vs.length ? Math.min(...vs) : null;
}

export function SummaryTable({ rows, models }: { rows: SummaryRow[]; models: readonly string[] }) {
  const kKey = passKKey(rows[0]) ?? "pass^k";
  const sorted = [...rows].sort((a, b) => (passKValue(b) ?? -1) - (passKValue(a) ?? -1) || (b["pass@1"] ?? -1) - (a["pass@1"] ?? -1));
  const bestP1 = maxOf(rows, (r) => r["pass@1"]);
  const bestPk = maxOf(rows, passKValue);
  const bestLat = minOf(rows, (r) => r.avg_latency_s);
  const bestCost = minOf(rows, (r) => r.cost_per_success_usd);
  return (
    <div className="overflow-x-auto">
      <table className="w-full">
        <thead className="border-b border-white/5 text-left">
          <tr>
            <Th>#</Th>
            <Th>model</Th>
            <Th right>tasks</Th>
            <Th>pass@1</Th>
            <Th title="succeeds on all k trials">{kKey}</Th>
            <Th right>avg latency</Th>
            <Th right title="optimal / actual tool calls">step eff.</Th>
            <Th right>recovery</Th>
            <Th right>parallelism</Th>
            <Th right>total cost</Th>
            <Th right>$/success</Th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((r, i) => (
            <tr key={r.model} className="border-b border-white/[0.03] hover:bg-white/[0.02]">
              <Td className="text-zinc-500">{i + 1}</Td>
              <Td mono={false}>
                <ModelCell model={r.model} models={models} />
              </Td>
              <Td right>{r.tasks}</Td>
              <Td>
                <RateCell v={r["pass@1"]} best={r["pass@1"] === bestP1} />
              </Td>
              <Td>
                <RateCell v={passKValue(r)} best={passKValue(r) === bestPk} />
              </Td>
              <Td right className={cx(r.avg_latency_s === bestLat && "text-emerald-300")}>{fmtSec(r.avg_latency_s)}</Td>
              <Td right>{fmtPct(r.step_efficiency)}</Td>
              <Td right>{fmtPct(r.recovery_rate)}</Td>
              <Td right>{fmtPct(r.parallelism_ratio)}</Td>
              <Td right>{fmtUsd(r.total_cost_usd)}</Td>
              <Td right className={cx(r.cost_per_success_usd !== null && r.cost_per_success_usd === bestCost && "text-emerald-300")}>
                {fmtUsd(r.cost_per_success_usd)}
              </Td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PassKStrip({ pk }: { pk: Record<string, Metric> }) {
  const ks = Object.keys(pk).sort((a, b) => Number(a) - Number(b));
  return (
    <div className="flex items-end gap-0.5" title={ks.map((k) => `pass^${k}: ${fmtPct(pk[k])}`).join("\n")}>
      {ks.map((k) => {
        const v = pk[k] ?? 0;
        return (
          <span key={k} className="flex h-5 w-2.5 items-end rounded-sm bg-white/5">
            <span className="block w-full rounded-sm bg-indigo-400" style={{ height: `${Math.max(v * 100, v > 0 ? 8 : 0)}%` }} />
          </span>
        );
      })}
    </div>
  );
}

function CountCell({ v }: { v: Metric }) {
  if (v === null || v === undefined) return <span className="text-zinc-600">—</span>;
  return <span className={v > 0 ? "text-rose-300" : "text-zinc-500"}>{fmtNum(v)}</span>;
}

export function TaskTable({ rows, models }: { rows: LeaderboardRow[]; models: readonly string[] }) {
  const sorted = [...rows].sort((a, b) => a.task.localeCompare(b.task) || models.indexOf(a.model) - models.indexOf(b.model));
  return (
    <div className="overflow-x-auto">
      <table className="w-full">
        <thead className="border-b border-white/5 text-left">
          <tr>
            <Th>task</Th>
            <Th>model</Th>
            <Th right>passes</Th>
            <Th>pass@1</Th>
            <Th title="pass^1 … pass^k">pass^k</Th>
            <Th right>latency</Th>
            <Th right>calls</Th>
            <Th right>step eff.</Th>
            <Th right>schema</Th>
            <Th right>recovery</Th>
            <Th right>parallel</Th>
            <Th right title="hallucinated tools">halluc.</Th>
            <Th right title="distractor tool calls">distr.</Th>
            <Th right title="blind retries">blind</Th>
            <Th right title="handoff fidelity">handoff</Th>
            <Th right>$/success</Th>
            <Th right title="adapter errors">adapter err</Th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((r, i) => {
            const firstOfTask = i === 0 || sorted[i - 1].task !== r.task;
            return (
              <tr key={`${r.task}-${r.model}`} className={cx("hover:bg-white/[0.02]", firstOfTask ? "border-t border-white/[0.06]" : "border-t border-white/[0.02]")}>
                <Td mono={false}>
                  {firstOfTask && (
                    <div>
                      <div className="font-mono text-[12px] text-zinc-100">{r.task}</div>
                      <div className="text-[10px] text-zinc-500">{archetypeLabel(r.archetype)}</div>
                    </div>
                  )}
                </Td>
                <Td mono={false}>
                  <ModelCell model={r.model} models={models} />
                </Td>
                <Td right>
                  {r.passes}/{r.trials}
                </Td>
                <Td>
                  <RateCell v={r["pass@1"]} />
                </Td>
                <Td>
                  <PassKStrip pk={r["pass^k"] ?? {}} />
                </Td>
                <Td right>{fmtSec(r.avg_latency_s)}</Td>
                <Td right>{fmtNum(r.avg_tool_calls, 1)}</Td>
                <Td right>{fmtPct(r.step_efficiency)}</Td>
                <Td right>{fmtPct(r.schema_validity)}</Td>
                <Td right>{fmtPct(r.recovery_rate)}</Td>
                <Td right>{fmtPct(r.parallelism_ratio)}</Td>
                <Td right>
                  <CountCell v={r.hallucinated_tools} />
                </Td>
                <Td right>
                  <CountCell v={r.distractor_calls} />
                </Td>
                <Td right>
                  <CountCell v={r.blind_retries} />
                </Td>
                <Td right>{fmtPct(r.handoff_fidelity)}</Td>
                <Td right>{fmtUsd(r.cost_per_success_usd)}</Td>
                <Td right>
                  <CountCell v={r.adapter_errors} />
                </Td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
