"use client";

import { CartesianGrid, LabelList, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from "recharts";
import { modelColor } from "@/lib/colors";
import { fmtPct, fmtSec, fmtUsd } from "@/lib/format";
import { type SummaryRow, passKKey, passKValue } from "@/lib/trace";

interface Point {
  model: string;
  x: number;
  y: number;
  p1: number | null;
}

const AXIS = { stroke: "#3f3f46", tick: { fill: "#71717a", fontSize: 10.5 }, tickLine: false } as const;

/** Reliability (pass^k) against one cost dimension; one point per model. */
export function ReliabilityScatter({
  rows,
  models,
  metric,
}: {
  rows: SummaryRow[];
  models: readonly string[];
  metric: "latency" | "cost";
}) {
  const kKey = passKKey(rows[0]) ?? "pass^k";
  const xOf = (r: SummaryRow) => (metric === "latency" ? r.avg_latency_s : r.cost_per_success_usd);
  const points: Point[] = [];
  const excluded: string[] = [];
  for (const r of rows) {
    const x = xOf(r);
    const y = passKValue(r);
    if (x === null || x === undefined || y === null || y === undefined) excluded.push(r.model);
    else points.push({ model: r.model, x, y, p1: r["pass@1"] });
  }
  const fmtX = metric === "latency" ? fmtSec : fmtUsd;
  const xLabel = metric === "latency" ? "avg latency per trial" : "cost per successful task";

  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1">
        <ResponsiveContainer width="100%" height="100%">
          <ScatterChart margin={{ top: 20, right: 28, bottom: 28, left: 4 }}>
            <CartesianGrid stroke="#27272a" strokeDasharray="2 4" />
            <XAxis
              type="number"
              dataKey="x"
              padding={{ left: 18, right: 18 }}
              name={xLabel}
              domain={[0, (max: number) => (max > 0 ? max * 1.25 : 1)]}
              tickFormatter={(v: number) => fmtX(v)}
              label={{ value: xLabel, position: "insideBottom", offset: -16, fill: "#71717a", fontSize: 10.5 }}
              {...AXIS}
            />
            <YAxis
              type="number"
              dataKey="y"
              name={kKey}
              domain={[0, 1.05]}
              ticks={[0, 0.25, 0.5, 0.75, 1]}
              tickFormatter={(v: number) => fmtPct(v)}
              width={44}
              label={{ value: kKey, angle: -90, position: "insideLeft", offset: 12, fill: "#71717a", fontSize: 10.5 }}
              {...AXIS}
            />
            <ZAxis range={[220, 220]} />
            <Tooltip
              cursor={{ stroke: "#52525b", strokeDasharray: "3 3" }}
              content={({ active, payload }) => {
                const p = active && payload?.[0] ? (payload[0].payload as Point) : null;
                if (!p) return null;
                return (
                  <div className="rounded-lg bg-zinc-950/95 px-3 py-2 text-[11px] shadow-xl ring-1 ring-white/10">
                    <div className="mb-1 flex items-center gap-1.5 font-mono font-semibold text-zinc-100">
                      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: modelColor(p.model, models) }} />
                      {p.model}
                    </div>
                    <div className="text-zinc-400">
                      {kKey}: <span className="font-mono text-zinc-100">{fmtPct(p.y)}</span>
                    </div>
                    <div className="text-zinc-400">
                      pass@1: <span className="font-mono text-zinc-100">{fmtPct(p.p1)}</span>
                    </div>
                    <div className="text-zinc-400">
                      {xLabel}: <span className="font-mono text-zinc-100">{fmtX(p.x)}</span>
                    </div>
                  </div>
                );
              }}
            />
            {points.map((p) => (
              <Scatter key={p.model} name={p.model} data={[p]} fill={modelColor(p.model, models)} stroke="#151518" strokeWidth={2}>
                <LabelList dataKey="model" position="top" offset={10} fill="#d4d4d8" fontSize={10.5} fontFamily="var(--font-mono)" />
              </Scatter>
            ))}
          </ScatterChart>
        </ResponsiveContainer>
      </div>
      <div className="flex items-center justify-between px-2 pb-1 text-[10px] text-zinc-500">
        <span>↖ better: more reliable, {metric === "latency" ? "faster" : "cheaper"}</span>
        {excluded.length > 0 && <span>n/a: {excluded.join(", ")}</span>}
      </div>
    </div>
  );
}
