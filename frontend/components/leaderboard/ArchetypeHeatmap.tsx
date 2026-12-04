"use client";

import { useState } from "react";
import { modelColor, sequential } from "@/lib/colors";
import { archetypeLabel, fmtPct } from "@/lib/format";
import { ARCHETYPES, type SummaryRow } from "@/lib/trace";
import { cx } from "@/components/ui/primitives";

/** Archetype × model grid of pass@1 (sequential blue ramp; empty = not run). */
export function ArchetypeHeatmap({ rows, models }: { rows: SummaryRow[]; models: readonly string[] }) {
  const [hover, setHover] = useState<{ a: string; m: string } | null>(null);
  const extra = rows.flatMap((r) => Object.keys(r.by_archetype ?? {})).filter((a) => !(ARCHETYPES as readonly string[]).includes(a));
  const archetypes = [...ARCHETYPES, ...new Set(extra)];
  const cols = rows.map((r) => r.model);

  return (
    <div className="overflow-x-auto p-4">
      <table className="w-full max-w-5xl border-separate" style={{ borderSpacing: 3 }}>
        <thead>
          <tr>
            <th className="w-44" />
            {cols.map((m) => (
              <th key={m} className="px-1 pb-1 text-center font-mono text-[10.5px] font-medium text-zinc-300">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: modelColor(m, models) }} />
                  {m}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {archetypes.map((a) => (
            <tr key={a}>
              <td className={cx("whitespace-nowrap pr-3 text-right text-[11px] capitalize", hover?.a === a ? "text-white" : "text-zinc-400")}>
                {archetypeLabel(a)}
              </td>
              {rows.map((r) => {
                const v = r.by_archetype?.[a];
                const has = typeof v === "number";
                const isHover = hover?.a === a && hover?.m === r.model;
                return (
                  <td
                    key={r.model}
                    onMouseEnter={() => setHover({ a, m: r.model })}
                    onMouseLeave={() => setHover(null)}
                    className={cx(
                      "h-10 min-w-20 rounded-md text-center font-mono text-[11.5px] transition",
                      has ? "font-semibold" : "text-zinc-600",
                      isHover && "ring-2 ring-white/70",
                    )}
                    style={
                      has
                        ? { backgroundColor: sequential(v), color: v > 0.55 ? "#0b1220" : "#e4e4e7" }
                        : { backgroundImage: "repeating-linear-gradient(45deg, #18181b 0 6px, #111114 6px 12px)" }
                    }
                    title={`${archetypeLabel(a)} · ${r.model}: ${has ? `pass@1 ${fmtPct(v)}` : "not run"}`}
                  >
                    {has ? fmtPct(v) : "—"}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-3 flex items-center gap-2 text-[10px] text-zinc-500">
        <span>0%</span>
        <span className="h-2 w-40 rounded-full" style={{ background: `linear-gradient(to right, ${sequential(0)}, ${sequential(0.5)}, ${sequential(1)})` }} />
        <span>100% pass@1</span>
        <span className="ml-4 inline-flex items-center gap-1">
          <span className="h-2.5 w-4 rounded-sm" style={{ backgroundImage: "repeating-linear-gradient(45deg, #27272a 0 3px, #111114 3px 6px)" }} />
          not run yet
        </span>
      </div>
    </div>
  );
}
