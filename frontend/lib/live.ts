"use client";

import { useDashboard } from "./store";
import { type ReportPayload, type TraceEvent, EVENT_TYPES, assertTrace, isTraceEvent } from "./trace";

export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000").replace(/\/+$/, "");

export interface LiveParams {
  spec: string;
  models: string[];
  trials: number;
  pace: boolean;
}

export async function fetchJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, { signal });
  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`;
    try {
      const body: unknown = await res.json();
      if (body && typeof body === "object" && "detail" in body) detail = String((body as { detail: unknown }).detail);
    } catch {
      /* not JSON */
    }
    throw new Error(detail);
  }
  return (await res.json()) as T;
}

export function streamUrl(p: LiveParams): string {
  const q = new URLSearchParams({
    spec: p.spec,
    models: p.models.join(","),
    trials: String(p.trials),
    pace: p.pace ? "1" : "0",
  });
  return `${API_URL}/run/stream?${q.toString()}`;
}

/**
 * Opens the SSE stream and feeds events into the store. Events are buffered
 * and flushed once per animation frame so a fast (unpaced) run doesn't
 * re-render on every single event. Returns a function that aborts the run.
 */
let activeStop: (() => void) | null = null;

/** Stops watching the current live run, if any. */
export function stopLiveRun(): void {
  activeStop?.();
  activeStop = null;
}

export function startLiveRun(params: LiveParams): void {
  stopLiveRun();
  activeStop = openStream(params);
}

function openStream(params: LiveParams): () => void {
  const store = useDashboard.getState();
  store.beginLive();

  const es = new EventSource(streamUrl(params));
  let opened = false;
  let finished = false;
  let buffer: TraceEvent[] = [];
  let frame: number | null = null;

  const flush = () => {
    frame = null;
    if (buffer.length === 0) return;
    const batch = buffer;
    buffer = [];
    useDashboard.getState().appendEvents(batch);
  };
  const schedule = () => {
    if (frame === null) frame = requestAnimationFrame(flush);
  };
  const close = () => {
    finished = true;
    // Must close explicitly: EventSource auto-reconnects when the server ends
    // the stream, which would start a brand-new benchmark run.
    es.close();
    if (frame !== null) cancelAnimationFrame(frame);
    flush();
  };

  es.onopen = () => {
    opened = true;
    useDashboard.getState().setLive({ status: "streaming", message: null });
  };

  for (const type of EVENT_TYPES) {
    es.addEventListener(type, (e: MessageEvent<string>) => {
      try {
        const ev: unknown = JSON.parse(e.data);
        if (isTraceEvent(ev)) {
          buffer.push(ev);
          schedule();
        }
      } catch {
        /* ignore malformed event */
      }
    });
  }

  es.addEventListener("report", (e: MessageEvent<string>) => {
    close();
    let report: ReportPayload;
    try {
      report = JSON.parse(e.data) as ReportPayload;
    } catch {
      useDashboard.getState().setLive({ status: "error", message: "Malformed report event" });
      return;
    }
    const st = useDashboard.getState();
    st.setReport(report);
    st.setLive({ status: "loading-trace", reportId: report.id });
    void loadRunTrace(report.id);
  });

  // `error` is both a server-sent event (with data) and the native connection error (no data).
  es.addEventListener("error", (e: Event) => {
    if (finished) return;
    const data = (e as MessageEvent<string>).data;
    close();
    if (typeof data === "string" && data.length > 0) {
      let msg = data;
      try {
        const parsed: unknown = JSON.parse(data);
        if (parsed && typeof parsed === "object" && "error" in parsed) msg = String((parsed as { error: unknown }).error);
      } catch {
        /* raw text */
      }
      useDashboard.getState().setLive({ status: "error", message: `Run failed: ${msg}` });
      return;
    }
    void explainConnectionError(opened);
  });

  return () => {
    if (finished) return;
    close();
    useDashboard.getState().setLive({ status: "idle", message: "Run cancelled (the server may finish it in the background)." });
  };
}

async function explainConnectionError(opened: boolean): Promise<void> {
  const setLive = useDashboard.getState().setLive;
  if (opened) {
    setLive({ status: "error", message: "Connection to the backend dropped mid-run." });
    return;
  }
  try {
    await fetchJson<string[]>("/specs");
    setLive({
      status: "error",
      message: "The server rejected the run request. Check the spec and model names.",
    });
  } catch {
    setLive({
      status: "error",
      message: `Backend unreachable at ${API_URL}. Start it with: cd backend && .venv/bin/uvicorn server:app --port 8000`,
    });
  }
}

/** Fetches a stored run's full trace and switches to full replay. */
export async function loadRunTrace(id: string): Promise<void> {
  const st = useDashboard.getState();
  try {
    const raw: unknown = await fetchJson<unknown>(`/runs/${encodeURIComponent(id)}/trace`);
    const trace = assertTrace(raw);
    useDashboard.getState().loadTrace(trace, `run ${id}`, { keepSelection: true });
    useDashboard.getState().setLive({ status: "done", message: null });
  } catch (err) {
    st.setLive({
      status: "error",
      message: `Run finished, but fetching its trace failed: ${err instanceof Error ? err.message : String(err)}`,
    });
  }
}
