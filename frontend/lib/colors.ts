import type { FaultKind, SpanKind, SpanNode } from "./trace";

/** Categorical slots (validated dark-surface steps), assigned in fixed order. */
export const SERIES = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"] as const;

/** Status colors are reserved and always paired with an icon/label. */
export const STATUS = {
  ok: "#0aac23",
  running: "#38bdf8",
  injected: "#fbb315",
  model: "#dc3c3d",
  muted: "#52525b",
} as const;

export const KIND_COLOR: Record<SpanKind, string> = {
  agent: "#9887ef",
  llm: "#338ced",
  tool: "#00a888",
};

/** Color follows the entity: a model keeps its slot regardless of filtering. */
export function modelColor(model: string, allModels: readonly string[]): string {
  const i = allModels.indexOf(model);
  return SERIES[(i >= 0 ? i : hash(model)) % SERIES.length];
}

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

export function faultColor(f: FaultKind): string {
  return f === "injected" ? STATUS.injected : STATUS.model;
}

/** Status color for a span: running / ok / injected fault / model error. */
export function spanStatusColor(n: Pick<SpanNode, "state" | "fault">): string {
  if (n.state === "running") return STATUS.running;
  if (n.state === "error") return faultColor(n.fault ?? "model");
  return STATUS.ok;
}

/** Sequential blue ramp for magnitudes in [0, 1] on a dark surface: low recedes, high glows. */
const SEQ = ["#0e3d7e", "#0f4a96", "#1757ac", "#1b64be", "#2370cd", "#257de0", "#338ced", "#519ced", "#6aabf1", "#84b9f3", "#9dc8f7"];
export function sequential(v: number): string {
  const i = Math.round(Math.max(0, Math.min(1, v)) * (SEQ.length - 1));
  return SEQ[i];
}
