"use client";

import { useDashboard } from "./store";
import { assertTrace } from "./trace";

const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

/** Default static trace URL; `?trace=<path>` overrides it (same-origin paths only). */
export function staticTraceUrl(): string {
  if (typeof window !== "undefined") {
    const p = new URLSearchParams(window.location.search).get("trace");
    if (p && p.startsWith("/") && !p.startsWith("//")) return `${BASE_PATH}${p}`;
  }
  return `${BASE_PATH}/trace.json`;
}

let inflight: Promise<void> | null = null;

/** Loads the static trace (deduplicated: concurrent calls share one fetch). */
export function loadStaticTrace(): Promise<void> {
  inflight ??= doLoad().finally(() => {
    inflight = null;
  });
  return inflight;
}

async function doLoad(): Promise<void> {
  const st = useDashboard.getState();
  const url = staticTraceUrl();
  st.setLoading(true);
  try {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) throw new Error(`${res.status} ${res.statusText} fetching ${url}`);
    const trace = assertTrace(await res.json());
    useDashboard.getState().loadTrace(trace, url.split("/").pop() ?? url);
  } catch (err) {
    useDashboard.getState().setLoadError(err instanceof Error ? err.message : String(err));
  } finally {
    useDashboard.getState().setLoading(false);
  }
}

export async function loadTraceFile(file: File): Promise<void> {
  const st = useDashboard.getState();
  try {
    const trace = assertTrace(JSON.parse(await file.text()));
    st.setMode("static");
    useDashboard.getState().loadTrace(trace, file.name);
  } catch (err) {
    st.setLoadError(`${file.name}: ${err instanceof Error ? err.message : String(err)}`);
  }
}
