"use client";

import { useEffect, useMemo, useState } from "react";
import { modelColor } from "@/lib/colors";
import { fmtPct } from "@/lib/format";
import type { Trace } from "@/lib/trace";
import { Panel, Segmented, cx } from "@/components/ui/primitives";

const ROW_H = 40;
const SPEEDS = ["1x", "2x", "4x"] as const;
const BASE_STEP_MS = 1400;

interface RoundScore {
  passes: number;
  trials: number;
}

/** Per task (a "round"), per model: how many trials passed. Rounds follow the order of trace.specs. */
function useRounds(trace: Trace) {
  return useMemo(() => {
    const tasks = trace.specs.length ? trace.specs : [...new Set(trace.trials.map((t) => t.task))].map((id) => ({ id, archetype: "", title: id }));
    const rounds = tasks.map((spec) => {
      const scores: Record<string, RoundScore> = {};
      for (const m of trace.models) scores[m] = { passes: 0, trials: 0 };
      for (const t of trace.trials) {
        if (t.task !== spec.id) continue;
        const s = (scores[t.model] ??= { passes: 0, trials: 0 });
        s.trials += 1;
        if (t.passed) s.passes += 1;
      }
      return { id: spec.id, title: spec.title ?? spec.id, scores };
    });
    return { rounds };
  }, [trace]);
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

/**
 * A bar race: cumulative pass@1 as each task is graded, one task per round.
 * Bars slide to their new rank when the order changes.
 */
export function LeaderboardRace({ trace, models }: { trace: Trace; models: readonly string[] }) {
  const { rounds } = useRounds(trace);
  const reduced = useReducedMotion();
  const n = rounds.length;
  const [round, setRound] = useState(0); // number of tasks graded so far
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>("1x");

  // Start paused for users who prefer reduced motion.
  useEffect(() => {
    if (reduced) setPlaying(false);
  }, [reduced]);

  useEffect(() => {
    if (!playing || n === 0) return;
    if (round >= n) {
      setPlaying(false);
      return;
    }
    const id = window.setTimeout(() => setRound((r) => r + 1), BASE_STEP_MS / parseInt(speed));
    return () => window.clearTimeout(id);
  }, [playing, round, n, speed]);

  const rows = useMemo(() => {
    const totals = models.map((m) => {
      let passes = 0;
      let trials = 0;
      for (let i = 0; i < round; i++) {
        passes += rounds[i].scores[m]?.passes ?? 0;
        trials += rounds[i].scores[m]?.trials ?? 0;
      }
      const last = round > 0 ? rounds[round - 1].scores[m] : undefined;
      return { model: m, pct: trials ? passes / trials : 0, passes, trials, last };
    });
    const ranked = [...totals].sort((a, b) => b.pct - a.pct || models.indexOf(a.model) - models.indexOf(b.model));
    return ranked.map((r, rank) => ({ ...r, rank }));
  }, [models, rounds, round]);

  if (n === 0) return null;
  const current = round > 0 ? rounds[round - 1] : null;
  const dur = reduced ? "0ms" : "700ms";

  return (
    <Panel
      title="Race"
      subtitle="Cumulative pass@1 as each task is graded"
      actions={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (round >= n) setRound(0);
              setPlaying((p) => !p);
            }}
            className="rounded-md border border-white/10 px-2.5 py-1 text-[12px] text-zinc-200 hover:bg-white/5"
            aria-label={playing ? "Pause race" : round >= n ? "Replay race" : "Play race"}
          >
            {playing ? "Pause" : round >= n ? "Replay" : "Play"}
          </button>
          <Segmented label="Race speed" value={speed} onChange={setSpeed} options={SPEEDS.map((s) => ({ value: s, label: s }))} />
        </div>
      }
      bodyClassName="px-5 pb-4"
    >
      <div className="mb-3 flex items-baseline justify-between gap-3 text-[12px]">
        <span className="min-w-0 truncate text-zinc-400">
          {current ? (
            <>
              <span className="text-zinc-500">Task {round}/{n} · </span>
              {current.title}
            </>
          ) : (
            <span className="text-zinc-500">Ready · {n} tasks to grade</span>
          )}
        </span>
        <input
          type="range"
          min={0}
          max={n}
          value={round}
          onChange={(e) => {
            setPlaying(false);
            setRound(Number(e.target.value));
          }}
          aria-label="Race progress"
          className="w-40 shrink-0 accent-sky-400"
        />
      </div>

      <div className="relative" style={{ height: rows.length * ROW_H }}>
        {rows.map((r) => {
          const color = modelColor(r.model, models);
          const solved = r.last && r.last.trials > 0 ? r.last.passes === r.last.trials : null;
          return (
            <div
              key={r.model}
              className="absolute left-0 right-0 flex items-center gap-3"
              style={{ height: ROW_H, transform: `translateY(${r.rank * ROW_H}px)`, transition: `transform ${dur} cubic-bezier(.2,.8,.2,1)` }}
            >
              <span className="w-[230px] shrink-0 truncate font-mono text-[12px] text-zinc-300" title={r.model}>
                {r.model}
              </span>
              <div className="relative h-6 min-w-0 flex-1 overflow-hidden rounded bg-white/[0.05]">
                <div
                  className="h-full rounded"
                  style={{ width: `${Math.max(r.pct * 100, r.trials ? 0.8 : 0)}%`, background: color, transition: `width ${dur} cubic-bezier(.2,.8,.2,1)` }}
                />
              </div>
              <span className="w-12 shrink-0 text-right font-mono text-[13px] font-semibold text-white">{r.trials ? fmtPct(r.pct) : "–"}</span>
              <span
                className={cx("w-5 shrink-0 text-center text-[13px]", solved === null ? "text-zinc-700" : solved ? "text-emerald-400" : "text-red-400")}
                title={solved === null ? "" : solved ? "passed this task" : "missed this task"}
                aria-hidden
              >
                {solved === null ? "·" : solved ? "✓" : "✗"}
              </span>
            </div>
          );
        })}
      </div>
    </Panel>
  );
}
