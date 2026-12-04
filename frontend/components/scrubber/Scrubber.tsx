"use client";

import { type ReactNode, useEffect } from "react";
import { STATUS } from "@/lib/colors";
import { useDashboard, useVisibleEvents } from "@/lib/store";
import type { TraceEvent } from "@/lib/trace";
import { cx } from "@/components/ui/primitives";

const SPEEDS = [0.5, 1, 2, 4, 8];

/** Delay before showing event i, derived from the trial clock (clamped so playback stays watchable). */
function delayFor(events: TraceEvent[], i: number, speed: number): number {
  const prev = i > 0 ? events[i - 1].t : 0;
  const next = events[i]?.t ?? prev;
  return Math.max(120, Math.min(900, ((next - prev) * 1000) / speed + 90 / speed));
}

function usePlayback() {
  const playing = useDashboard((s) => s.playing);
  const speed = useDashboard((s) => s.speed);
  const cursor = useDashboard((s) => s.cursor);
  const setPlaying = useDashboard((s) => s.setPlaying);
  const step = useDashboard((s) => s.step);
  const { all } = useVisibleEvents();

  useEffect(() => {
    if (!playing) return;
    if (cursor >= all.length) {
      setPlaying(false);
      return;
    }
    const id = window.setTimeout(() => step(1), delayFor(all, cursor, speed));
    return () => window.clearTimeout(id);
  }, [playing, cursor, all, speed, step, setPlaying]);
}

function useKeyboardShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "SELECT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      const s = useDashboard.getState();
      if (e.key === " ") {
        e.preventDefault();
        s.setPlaying(!s.playing);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        s.setPlaying(false);
        s.step(e.shiftKey ? 10 : 1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        s.setPlaying(false);
        s.step(e.shiftKey ? -10 : -1);
      } else if (e.key === "Home") {
        s.setCursor(0);
      } else if (e.key === "End") {
        s.setCursor(Number.MAX_SAFE_INTEGER);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

function IconBtn({ onClick, label, children, primary, disabled }: { onClick: () => void; label: string; children: ReactNode; primary?: boolean; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      disabled={disabled}
      className={cx(
        "flex items-center justify-center rounded-lg transition disabled:opacity-30",
        primary
          ? "h-9 w-9 bg-indigo-500 text-white shadow-[0_0_20px_rgb(99_102_241/0.45)] hover:bg-indigo-400"
          : "h-8 w-8 bg-white/[0.04] text-zinc-300 ring-1 ring-white/[0.06] hover:bg-white/[0.08] hover:text-white",
      )}
    >
      {children}
    </button>
  );
}

export function Scrubber() {
  usePlayback();
  useKeyboardShortcuts();
  const { all, visible, cursor } = useVisibleEvents();
  const playing = useDashboard((s) => s.playing);
  const speed = useDashboard((s) => s.speed);
  const mode = useDashboard((s) => s.mode);
  const follow = useDashboard((s) => s.follow);
  const liveStatus = useDashboard((s) => s.live.status);
  const { setPlaying, setCursor, step, setSpeed, setFollow } = useDashboard.getState();

  const total = all.length;
  const tNow = visible.length ? visible[visible.length - 1].t : 0;
  const tEnd = total ? all[total - 1].t : 0;
  const progress = total ? (cursor / total) * 100 : 0;
  const current = cursor > 0 ? all[cursor - 1] : undefined;
  const streaming = mode === "live" && (liveStatus === "streaming" || liveStatus === "connecting");

  return (
    <div className="flex items-center gap-3 rounded-2xl border border-white/[0.06] bg-zinc-900/60 px-3 py-2.5 backdrop-blur">
      <div className="flex items-center gap-1.5">
        <IconBtn label="Jump to start (Home)" onClick={() => setCursor(0)} disabled={!total}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M3 3h2v10H3zM13 3v10L6 8z" /></svg>
        </IconBtn>
        <IconBtn label="Step back (←)" onClick={() => { setPlaying(false); step(-1); }} disabled={!total}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M11 3v10L4 8z" /></svg>
        </IconBtn>
        <IconBtn label={playing ? "Pause (space)" : "Play (space)"} onClick={() => setPlaying(!playing)} primary disabled={!total}>
          {playing ? (
            <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M4 3h3v10H4zM9 3h3v10H9z" /></svg>
          ) : (
            <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M4 2.5v11L13 8z" /></svg>
          )}
        </IconBtn>
        <IconBtn label="Step forward (→)" onClick={() => { setPlaying(false); step(1); }} disabled={!total}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M5 3v10l7-5z" /></svg>
        </IconBtn>
        <IconBtn label="Jump to end (End)" onClick={() => setCursor(total)} disabled={!total}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M11 3h2v10h-2zM3 3v10l7-5z" /></svg>
        </IconBtn>
      </div>

      <div className="relative min-w-0 flex-1">
        {/* fault markers */}
        <div className="pointer-events-none absolute inset-x-[8px] -top-1.5 h-1.5">
          {all.map((e, i) =>
            e.type === "tool_error" ? (
              <span
                key={e.seq}
                className="absolute h-1.5 w-[3px] -translate-x-1/2 rounded-full"
                style={{ left: `${((i + 1) / Math.max(total, 1)) * 100}%`, backgroundColor: e.injected ? STATUS.injected : STATUS.model }}
                title={`${e.status}${e.injected ? " injected" : ""}`}
              />
            ) : null,
          )}
        </div>
        <input
          type="range"
          className="scrubber w-full cursor-pointer"
          min={0}
          max={total}
          value={cursor}
          onChange={(e) => {
            setPlaying(false);
            setCursor(Number(e.target.value));
          }}
          style={{ ["--progress" as string]: `${progress}%` }}
          aria-label="Event cursor"
        />
        <div className="mt-0.5 flex justify-between font-mono text-[10px] text-zinc-500">
          <span>
            event <span className="text-zinc-200">{cursor}</span>/{total}
            {current && (
              <span className="ml-2 text-zinc-500">
                {current.type}
                {current.type === "span_start" ? ` · ${current.name}` : ""}
                {current.type === "tool_error" ? ` · ${current.status}${current.injected ? " injected" : ""}` : ""}
              </span>
            )}
          </span>
          <span>
            t = <span className="text-zinc-200">{tNow.toFixed(2)}s</span> / {tEnd.toFixed(2)}s
          </span>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <select
          value={speed}
          onChange={(e) => setSpeed(Number(e.target.value))}
          className="rounded-md bg-white/[0.04] px-1.5 py-1 font-mono text-[11px] text-zinc-300 ring-1 ring-white/[0.06] focus:outline-none"
          aria-label="Playback speed"
        >
          {SPEEDS.map((s) => (
            <option key={s} value={s} className="bg-zinc-900">
              {s}×
            </option>
          ))}
        </select>
        {mode === "live" && (
          <button
            type="button"
            onClick={() => setFollow(!follow)}
            className={cx(
              "flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-semibold ring-1",
              follow ? "bg-rose-500/15 text-rose-200 ring-rose-400/40" : "bg-white/[0.04] text-zinc-400 ring-white/[0.06] hover:text-zinc-200",
            )}
            title="Follow the newest events of the newest trial"
          >
            <span className={cx("h-1.5 w-1.5 rounded-full", follow && streaming ? "animate-pulse bg-rose-400" : "bg-zinc-500")} />
            LIVE
          </button>
        )}
      </div>
    </div>
  );
}
