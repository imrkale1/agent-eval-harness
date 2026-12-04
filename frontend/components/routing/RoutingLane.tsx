"use client";

import { useEffect, useMemo, useState } from "react";
import { useVisibleEvents } from "@/lib/store";
import { CARD, cx } from "@/components/ui/primitives";

/** Tier colors: fast = teal, strong = violet. Any other tier name falls back to blue. */
const TIER_COLOR: Record<string, string> = { fast: "#00a888", strong: "#9887ef" };
const tierColor = (t: string) => TIER_COLOR[t] ?? "#338ced";

interface Turn {
  index: number;
  route: string;
  /** cursor value at which this turn's span has ended (turn is done when cursor >= this). */
  endAt: number;
  latency: number | null;
}

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const q = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(q.matches);
    const on = () => setReduced(q.matches);
    q.addEventListener("change", on);
    return () => q.removeEventListener("change", on);
  }, []);
  return reduced;
}

/** Layout of the animated diagram (viewBox units). */
const ROUTER = { x: 78, y: 80 };
const TIER_X = 540;
const TIER_Y = { top: 38, bottom: 122 };

/**
 * Shows which model tier a routed system picked for each turn, and animates the
 * decision as the replay plays. Renders nothing for plain (non-routed) models.
 */
export function RoutingLane() {
  const { all, cursor } = useVisibleEvents();
  const reduced = useReducedMotion();

  const turns = useMemo<Turn[]>(() => {
    const llm = new Set<string>();
    const out: Turn[] = [];
    all.forEach((e, i) => {
      if (e.type === "span_start" && e.kind === "llm") llm.add(e.span_id);
      if (e.type === "span_end" && llm.has(e.span_id) && typeof e.attrs.route === "string") {
        out.push({
          index: out.length + 1,
          route: e.attrs.route,
          endAt: i + 1,
          latency: typeof e.attrs.latency_s === "number" ? e.attrs.latency_s : null,
        });
      }
    });
    return out;
  }, [all]);

  const tiers = useMemo(() => {
    const names = [...new Set(turns.map((t) => t.route))];
    // keep "fast" on top and "strong" below, any other tiers after
    return names.sort((a, b) => (a === "fast" ? -1 : b === "fast" ? 1 : a === "strong" ? 1 : b === "strong" ? -1 : 0)).slice(0, 2);
  }, [turns]);

  if (turns.length === 0) return null;

  const done = turns.filter((t) => cursor >= t.endAt);
  const latest = done[done.length - 1] ?? null;
  const counts = Object.fromEntries(tiers.map((t) => [t, done.filter((d) => d.route === t).length]));
  const total = done.length;
  const tierY = (t: string) => (tiers.indexOf(t) === 0 ? TIER_Y.top : TIER_Y.bottom);
  const path = (t: string) => `M${ROUTER.x + 32} ${ROUTER.y} C 250 ${ROUTER.y}, 380 ${tierY(t)}, ${TIER_X - 36} ${tierY(t)}`;

  return (
    <div className={cx(CARD, "p-5")}>
      <div className="mb-1 flex items-baseline justify-between gap-3">
        <h3 className="text-[15px] font-semibold text-white">Routing</h3>
        <span className="font-mono text-[11px] text-zinc-500">
          {total} / {turns.length} turns routed
        </span>
      </div>
      <p className="mb-3 text-[12px] text-zinc-500">The router picks a model tier for every turn. Play the replay to watch each decision.</p>

      <svg viewBox="0 0 640 160" className="h-auto w-full" role="img" aria-label="Router sending turns to model tiers">
        {tiers.map((t) => (
          <g key={t}>
            <path d={path(t)} fill="none" stroke={tierColor(t)} strokeOpacity={latest?.route === t ? 0.9 : 0.25} strokeWidth={latest?.route === t ? 2.5 : 1.5} strokeDasharray="5 6" />
            <circle cx={TIER_X} cy={tierY(t)} r={30} fill="#151518" stroke={tierColor(t)} strokeOpacity={0.8} strokeWidth={2} />
            <text x={TIER_X} y={tierY(t) - 2} textAnchor="middle" className="fill-white" fontSize="13" fontWeight="600">
              {t}
            </text>
            <text x={TIER_X} y={tierY(t) + 14} textAnchor="middle" className="fill-zinc-400" fontSize="11" fontFamily="monospace">
              {counts[t] ?? 0} turns
            </text>
          </g>
        ))}

        <circle cx={ROUTER.x} cy={ROUTER.y} r={32} fill="#1b1b24" stroke="#38bdf8" strokeWidth={2} />
        <text x={ROUTER.x} y={ROUTER.y + 4} textAnchor="middle" className="fill-white" fontSize="13" fontWeight="600">
          router
        </text>

        {/* The latest decision: a packet travels router -> tier, then the tier pulses. Remounts per turn. */}
        {latest && !reduced && (
          <g key={`${latest.index}-${latest.route}`}>
            <circle r={6} fill={tierColor(latest.route)}>
              <animateMotion dur="0.7s" fill="freeze" path={path(latest.route)} />
            </circle>
            <circle cx={TIER_X} cy={tierY(latest.route)} r={30} fill="none" stroke={tierColor(latest.route)} strokeWidth={3} opacity={0}>
              <animate attributeName="r" from="30" to="46" begin="0.65s" dur="0.6s" fill="freeze" />
              <animate attributeName="opacity" from="0.9" to="0" begin="0.65s" dur="0.6s" fill="freeze" />
            </circle>
          </g>
        )}
      </svg>

      <div className="mt-2 flex flex-wrap items-center gap-1.5" aria-label="Route chosen per turn">
        {turns.map((t) => {
          const reached = cursor >= t.endAt;
          return (
            <span
              key={t.index}
              title={`turn ${t.index}: ${t.route}${t.latency != null ? ` · ${t.latency.toFixed(2)}s` : ""}`}
              className="flex h-6 min-w-6 items-center justify-center rounded px-1.5 font-mono text-[10px] font-semibold transition-all duration-300"
              style={{
                background: reached ? tierColor(t.route) : "transparent",
                color: reached ? "#0b0b0e" : "#71717a",
                border: `1px solid ${reached ? tierColor(t.route) : "rgba(255,255,255,0.12)"}`,
                transform: latest?.index === t.index ? "translateY(-2px) scale(1.12)" : undefined,
              }}
            >
              {t.index}
            </span>
          );
        })}
      </div>

      {total > 0 && (
        <div className="mt-3">
          <div className="flex h-2 overflow-hidden rounded-full bg-white/[0.06]" aria-hidden>
            {tiers.map((t) => (
              <div key={t} style={{ width: `${((counts[t] ?? 0) / total) * 100}%`, background: tierColor(t) }} className="transition-all duration-500" />
            ))}
          </div>
          <div className="mt-1.5 flex gap-4 font-mono text-[11px] text-zinc-500">
            {tiers.map((t) => (
              <span key={t} className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full" style={{ background: tierColor(t) }} />
                {t} {Math.round(((counts[t] ?? 0) / total) * 100)}%
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
