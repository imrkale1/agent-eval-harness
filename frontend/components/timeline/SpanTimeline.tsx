"use client";

import { useEffect, useMemo, useRef } from "react";
import { KIND_COLOR, STATUS, faultColor } from "@/lib/colors";
import { fmtSec, fmtTokens } from "@/lib/format";
import { useDashboard, useVisibleEvents } from "@/lib/store";
import { type SpanKind, type SpanNode, buildSpanTree } from "@/lib/trace";
import { EmptyState, Panel, cx } from "@/components/ui/primitives";

const LABEL_W = 230;

function niceStep(total: number): number {
  const raw = total / 6;
  const pow = 10 ** Math.floor(Math.log10(raw || 1));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * pow >= raw) return m * pow;
  return 10 * pow;
}

function barColor(n: SpanNode): string {
  if (n.state === "error") return faultColor(n.fault ?? "model");
  return KIND_COLOR[n.kind];
}

function llmLabel(n: SpanNode): string | null {
  if (n.kind !== "llm" || !n.endAttrs) return null;
  const { input_tokens, output_tokens, tok_s } = n.endAttrs;
  const parts: string[] = [];
  if (input_tokens !== undefined || output_tokens !== undefined) parts.push(`${fmtTokens(input_tokens ?? 0)}→${fmtTokens(output_tokens ?? 0)} tok`);
  if (typeof tok_s === "number") parts.push(`${Math.round(tok_s)} tok/s`);
  return parts.join(" · ") || null;
}

function kindIcon(k: SpanKind): string {
  return k === "agent" ? "◆" : k === "llm" ? "✦" : "ƒ";
}

export function SpanTimeline() {
  const { all, visible } = useVisibleEvents();
  const selectedSpanId = useDashboard((s) => s.selectedSpanId);
  const selectSpan = useDashboard((s) => s.selectSpan);
  const fullTree = useMemo(() => buildSpanTree(all), [all]);
  const tree = useMemo(() => buildSpanTree(visible), [visible]);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Floor the axis so a just-started live trial doesn't render a 0s-wide scale.
  const total = Math.max(fullTree.now, 0.5);
  const step = niceStep(total);
  const ticks: number[] = [];
  for (let t = 0; t <= total + 1e-9; t += step) ticks.push(t);
  const pct = (t: number) => `${(t / total) * 100}%`;
  const now = tree.now;

  // Keep the most recently started span in view while playing.
  const latest = tree.latestSpanId;
  useEffect(() => {
    const box = scrollRef.current;
    if (!latest || !box) return;
    const row = box.querySelector<HTMLElement>(`[data-span="${CSS.escape(latest)}"]`);
    if (!row) return;
    // Scroll only this container (scrollIntoView would also scroll the page).
    const top = row.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
    const header = 26;
    if (top < box.scrollTop + header) box.scrollTop = top - header;
    else if (top + row.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = top + row.offsetHeight - box.clientHeight;
  }, [latest]);

  return (
    <Panel
      title="Span timeline"
      subtitle={`${fullTree.ordered.length} spans · ${fmtSec(total)} trial clock`}
      actions={
        <div className="flex items-center gap-3 text-[10px] text-zinc-400">
          {(["agent", "llm", "tool"] as const).map((k) => (
            <span key={k} className="inline-flex items-center gap-1.5">
              <span className="h-2 w-3 rounded-sm" style={{ backgroundColor: KIND_COLOR[k] }} />
              {k}
            </span>
          ))}
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-3 rounded-sm" style={{ backgroundColor: STATUS.injected }} />
            ⚡ injected
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-3 rounded-sm" style={{ backgroundColor: STATUS.model }} />
            ▲ error
          </span>
        </div>
      }
    >
      {fullTree.ordered.length === 0 ? (
        <EmptyState>No spans yet.</EmptyState>
      ) : (
        <div ref={scrollRef} className="relative max-h-[340px] overflow-auto">
          {/* axis */}
          <div className="sticky top-0 z-10 flex border-b border-white/5 bg-zinc-950/90 backdrop-blur">
            <div style={{ width: LABEL_W }} className="shrink-0 px-3 py-1 text-[10px] uppercase tracking-wider text-zinc-500">
              span
            </div>
            <div className="relative mr-4 h-6 flex-1">
              {ticks.map((t) => (
                <span key={t} className="absolute top-1 -translate-x-1/2 font-mono text-[9.5px] text-zinc-500" style={{ left: pct(t) }}>
                  {t === 0 ? "0" : `${+t.toFixed(2)}s`}
                </span>
              ))}
            </div>
          </div>
          <div className="relative">
            {fullTree.ordered.map((full) => {
              const n = tree.byId.get(full.id);
              const started = !!n;
              const end = n ? (n.end ?? now) : 0;
              const color = n ? barColor(n) : "#3f3f46";
              const label = n ? llmLabel(n) : null;
              const startPct = (full.start / total) * 100;
              const endPct = n ? (end / total) * 100 : startPct;
              const labelRight = endPct > 72;
              return (
                <div
                  key={full.id}
                  data-span={full.id}
                  onClick={() => selectSpan(selectedSpanId === full.id ? null : full.id)}
                  className={cx(
                    "group flex h-[22px] cursor-pointer items-center border-b border-white/[0.025] hover:bg-white/[0.03]",
                    selectedSpanId === full.id && "bg-indigo-500/10",
                  )}
                >
                  <div
                    style={{ width: LABEL_W, paddingLeft: 10 + full.depth * 12 }}
                    className={cx("flex shrink-0 items-center gap-1.5 truncate pr-2 text-[11px]", started ? "text-zinc-300" : "text-zinc-600")}
                  >
                    <span style={{ color: started ? KIND_COLOR[full.kind] : undefined }} className="text-[10px]">
                      {kindIcon(full.kind)}
                    </span>
                    <span className={cx("truncate", full.kind === "tool" && "font-mono")}>{full.name}</span>
                    {n?.fault && (
                      <span className="shrink-0 text-[9px]" style={{ color: faultColor(n.fault) }}>
                        {n.fault === "injected" ? "⚡" : "▲"}
                        {n.httpStatus ?? ""}
                      </span>
                    )}
                  </div>
                  <div className="relative mr-4 h-full flex-1">
                    {ticks.map((t) => (
                      <span key={t} className="absolute inset-y-0 w-px bg-white/[0.03]" style={{ left: pct(t) }} />
                    ))}
                    {started && (
                      <div
                        className={cx(
                          "absolute top-1/2 h-[12px] -translate-y-1/2 rounded-[4px] transition-[width] duration-150",
                          n.state === "running" && "animate-pulse",
                        )}
                        style={{
                          left: `${startPct}%`,
                          width: `max(3px, ${endPct - startPct}%)`,
                          backgroundColor: full.kind === "agent" ? `${color}55` : color,
                          boxShadow: full.kind === "agent" ? `inset 0 0 0 1px ${color}` : undefined,
                        }}
                        title={`${full.name} · ${fmtSec(end - full.start)}${n.httpStatus ? ` · HTTP ${n.httpStatus}` : ""}`}
                      />
                    )}
                    {started && (label || full.kind === "tool") && (
                      <span
                        className="pointer-events-none absolute top-1/2 -translate-y-1/2 whitespace-nowrap font-mono text-[9.5px] text-zinc-400"
                        style={labelRight ? { right: `calc(${100 - startPct}% + 6px)` } : { left: `calc(${endPct}% + 6px)` }}
                      >
                        {label ?? fmtSec(end - full.start)}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
            {/* time cursor */}
            <div className="pointer-events-none absolute inset-y-0 flex" style={{ left: LABEL_W, right: 16 }}>
              <div className="absolute inset-y-0 w-px bg-indigo-400/80 shadow-[0_0_8px_rgb(129_140_248)]" style={{ left: pct(now) }} />
            </div>
          </div>
        </div>
      )}
    </Panel>
  );
}
