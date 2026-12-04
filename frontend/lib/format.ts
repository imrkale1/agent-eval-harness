import type { JsonValue, Metric } from "./trace";

// Formatters are defensive: trace fields may be null, missing, or (from a newer
// backend) a different type, and a bad cell must never crash the dashboard.
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export function fmtPct(v: Metric | undefined): string {
  return isNum(v) ? `${Math.round(v * 100)}%` : "—";
}

export function fmtNum(v: Metric | undefined, digits = 2): string {
  if (!isNum(v)) return "—";
  return Number.isInteger(v) ? String(v) : v.toFixed(digits);
}

export function fmtSec(v: Metric | undefined): string {
  if (!isNum(v)) return "—";
  if (v < 1) return `${Math.round(v * 1000)}ms`;
  return `${v.toFixed(2)}s`;
}

export function fmtUsd(v: Metric | undefined): string {
  if (!isNum(v)) return "—";
  if (v === 0) return "$0";
  if (v < 0.01) return `$${v.toFixed(4)}`;
  return `$${v.toFixed(2)}`;
}

export function fmtTokens(v: number | null | undefined): string {
  if (!isNum(v)) return "—";
  if (v >= 10_000) return `${(v / 1000).toFixed(1)}k`;
  return v.toLocaleString("en-US");
}

export function archetypeLabel(a: string): string {
  return a.replace(/_/g, " ");
}

/** One-line preview of a JSON value for compact displays. */
export function jsonPreview(v: JsonValue | undefined, max = 60): string {
  if (v === undefined) return "";
  let s: string;
  if (v !== null && typeof v === "object" && !Array.isArray(v)) {
    s = Object.entries(v)
      .map(([k, val]) => `${k}=${typeof val === "string" ? val : JSON.stringify(val)}`)
      .join(", ");
  } else {
    s = typeof v === "string" ? v : JSON.stringify(v);
  }
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** Short reason phrase for an HTTP-like status. */
export function statusText(code: number): string {
  const map: Record<number, string> = {
    200: "OK",
    201: "Created",
    204: "No Content",
    400: "Bad Request",
    401: "Unauthorized",
    403: "Forbidden",
    404: "Not Found",
    409: "Conflict",
    422: "Unprocessable",
    429: "Rate Limited",
    500: "Server Error",
    503: "Unavailable",
  };
  return map[code] ?? "";
}
