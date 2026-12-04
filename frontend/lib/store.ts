"use client";

import { useMemo } from "react";
import { create } from "zustand";
import {
  type ReportPayload,
  type Trace,
  type TraceEvent,
  type TrialRecord,
  parseRunId,
} from "./trace";

/** One (task, model, trial). Live trials have events but no graded record yet. */
export interface TrialView {
  runId: string;
  task: string;
  model: string;
  trial: number;
  events: TraceEvent[];
  record: TrialRecord | null;
}

export type SourceMode = "static" | "live";
export type LiveStatus = "idle" | "connecting" | "streaming" | "loading-trace" | "done" | "error";

export interface LiveState {
  status: LiveStatus;
  message: string | null;
  /** Server run id from the `report` event. */
  reportId: string | null;
  eventCount: number;
}

interface DashboardState {
  mode: SourceMode;
  /** The full trace currently loaded (static file, uploaded file, or fetched after a live run). */
  trace: Trace | null;
  traceLabel: string | null;
  loading: boolean;
  loadError: string | null;

  trials: Record<string, TrialView>;
  trialOrder: string[];
  selectedRunId: string | null;

  /** Time-travel cursor: views render events.slice(0, cursor). */
  cursor: number;
  playing: boolean;
  speed: number;
  /** Live mode: auto-select the newest trial and pin the cursor to the end. */
  follow: boolean;
  selectedSpanId: string | null;
  /** Graph: draw not-yet-started nodes as faint ghosts (vs hiding them). */
  showUpcoming: boolean;

  live: LiveState;
  report: ReportPayload | null;

  setMode: (mode: SourceMode) => void;
  setLoading: (loading: boolean) => void;
  setLoadError: (err: string | null) => void;
  loadTrace: (trace: Trace, label: string, opts?: { keepSelection?: boolean }) => void;
  selectTrial: (runId: string) => void;
  setCursor: (cursor: number) => void;
  step: (delta: number) => void;
  setPlaying: (playing: boolean) => void;
  setSpeed: (speed: number) => void;
  setFollow: (follow: boolean) => void;
  selectSpan: (spanId: string | null) => void;
  setShowUpcoming: (show: boolean) => void;

  beginLive: () => void;
  appendEvents: (events: TraceEvent[]) => void;
  setLive: (patch: Partial<LiveState>) => void;
  setReport: (report: ReportPayload) => void;
}

const IDLE_LIVE: LiveState = { status: "idle", message: null, reportId: null, eventCount: 0 };

function trialsFromTrace(trace: Trace): { trials: Record<string, TrialView>; order: string[] } {
  const trials: Record<string, TrialView> = {};
  const order: string[] = [];
  for (const rec of trace.trials) {
    trials[rec.run_id] = {
      runId: rec.run_id,
      task: rec.task,
      model: rec.model,
      trial: rec.trial,
      events: rec.events ?? [],
      record: rec,
    };
    order.push(rec.run_id);
  }
  return { trials, order };
}

export const useDashboard = create<DashboardState>()((set, get) => ({
  mode: "static",
  trace: null,
  traceLabel: null,
  // true until the first trace load settles, so the first paint shows "Loading…"
  loading: true,
  loadError: null,
  trials: {},
  trialOrder: [],
  selectedRunId: null,
  cursor: 0,
  playing: false,
  speed: 1,
  follow: true,
  selectedSpanId: null,
  showUpcoming: true,
  live: IDLE_LIVE,
  report: null,

  setMode: (mode) => set({ mode, playing: false }),
  setLoading: (loading) => set({ loading }),
  setLoadError: (loadError) => set({ loadError }),

  loadTrace: (trace, label, opts) => {
    const { trials, order } = trialsFromTrace(trace);
    const prev = get().selectedRunId;
    const selectedRunId = opts?.keepSelection && prev && trials[prev] ? prev : (order[0] ?? null);
    set({
      trace,
      traceLabel: label,
      loadError: null,
      trials,
      trialOrder: order,
      selectedRunId,
      cursor: selectedRunId ? trials[selectedRunId].events.length : 0,
      playing: false,
      selectedSpanId: null,
      report: { id: trace.id, summary: trace.summary, leaderboard: trace.leaderboard },
    });
  },

  selectTrial: (runId) => {
    const t = get().trials[runId];
    if (!t) return;
    set({ selectedRunId: runId, cursor: t.events.length, playing: false, selectedSpanId: null });
  },

  setCursor: (cursor) => {
    const { selectedRunId, trials } = get();
    const max = selectedRunId ? (trials[selectedRunId]?.events.length ?? 0) : 0;
    const next = Math.max(0, Math.min(max, Math.round(cursor)));
    // Manually scrubbing a live trial stops "follow" so the cursor stays put.
    set((s) => ({ cursor: next, follow: s.mode === "live" && next < max ? false : s.follow }));
  },

  step: (delta) => {
    get().setCursor(get().cursor + delta);
  },

  setPlaying: (playing) => {
    const { selectedRunId, trials, cursor } = get();
    const max = selectedRunId ? (trials[selectedRunId]?.events.length ?? 0) : 0;
    // Pressing play at the end restarts from the beginning.
    if (playing && cursor >= max) set({ cursor: 0 });
    set({ playing, follow: playing ? false : get().follow });
  },

  setSpeed: (speed) => set({ speed }),
  setFollow: (follow) => {
    const { selectedRunId, trials } = get();
    const max = selectedRunId ? (trials[selectedRunId]?.events.length ?? 0) : 0;
    set(follow ? { follow, cursor: max, playing: false } : { follow });
  },
  selectSpan: (selectedSpanId) => set({ selectedSpanId }),
  setShowUpcoming: (showUpcoming) => set({ showUpcoming }),

  beginLive: () =>
    set({
      mode: "live",
      trials: {},
      trialOrder: [],
      selectedRunId: null,
      cursor: 0,
      playing: false,
      follow: true,
      selectedSpanId: null,
      report: null,
      live: { status: "connecting", message: null, reportId: null, eventCount: 0 },
    }),

  appendEvents: (events) => {
    if (events.length === 0) return;
    const s = get();
    const trials = { ...s.trials };
    const order = [...s.trialOrder];
    const touched = new Set<string>();
    let newest: string | null = null;
    for (const ev of events) {
      let tv = trials[ev.run_id];
      if (!tv) {
        const meta = parseRunId(ev.run_id);
        tv = { runId: ev.run_id, ...meta, events: [], record: null };
        order.push(ev.run_id);
      }
      if (!touched.has(ev.run_id)) {
        // copy once per batch, then push in place
        tv = { ...tv, events: [...tv.events] };
        touched.add(ev.run_id);
      }
      tv.events.push(ev);
      trials[ev.run_id] = tv;
      newest = ev.run_id;
    }
    const patch: Partial<DashboardState> = {
      trials,
      trialOrder: order,
      live: { ...s.live, eventCount: s.live.eventCount + events.length, status: "streaming" },
    };
    if (s.follow && newest) {
      patch.selectedRunId = newest;
      patch.cursor = trials[newest].events.length;
      if (newest !== s.selectedRunId) patch.selectedSpanId = null;
    } else if (!s.selectedRunId && newest) {
      patch.selectedRunId = newest;
      patch.cursor = trials[newest].events.length;
    }
    set(patch);
  },

  setLive: (patch) => set((s) => ({ live: { ...s.live, ...patch } })),
  setReport: (report) => set({ report }),
}));

/* ---------------------------------------------------------------- selectors */

export function useSelectedTrial(): TrialView | null {
  return useDashboard((s) => (s.selectedRunId ? (s.trials[s.selectedRunId] ?? null) : null));
}

/** The trial's events up to the time-travel cursor. */
export function useVisibleEvents(): { all: TraceEvent[]; visible: TraceEvent[]; cursor: number } {
  const trial = useSelectedTrial();
  const cursor = useDashboard((s) => s.cursor);
  const all = trial?.events ?? EMPTY;
  const visible = useMemo(() => all.slice(0, cursor), [all, cursor]);
  return { all, visible, cursor };
}

const EMPTY: TraceEvent[] = [];
