import type { JsonObject, JsonValue, WorldState } from "./trace";

export type RowChange = "added" | "removed" | "changed" | "same";

export interface RowDiff {
  key: string;
  change: RowChange;
  before: JsonObject | null;
  after: JsonObject | null;
  /** Columns whose value differs (changed rows only). */
  changedCols: Set<string>;
}

export interface TableDiff {
  table: string;
  columns: string[];
  rows: RowDiff[];
  counts: Record<RowChange, number>;
}

const KEY_CANDIDATES = ["id", "uuid", "key", "name"];

function stable(v: JsonValue | undefined): string {
  return JSON.stringify(v ?? null);
}

/** Picks a primary-key column present (and unique) in every row on both sides. */
function pickKey(before: JsonObject[], after: JsonObject[]): string | null {
  const all = [...before, ...after];
  if (all.length === 0) return null;
  for (const k of KEY_CANDIDATES) {
    if (!all.every((r) => k in r)) continue;
    const uniq = (rows: JsonObject[]) => new Set(rows.map((r) => stable(r[k]))).size === rows.length;
    if (uniq(before) && uniq(after)) return k;
  }
  return null;
}

export function diffTable(table: string, before: JsonObject[], after: JsonObject[]): TableDiff {
  const key = pickKey(before, after);
  const columns: string[] = [];
  for (const r of [...before, ...after]) for (const c of Object.keys(r)) if (!columns.includes(c)) columns.push(c);

  const rows: RowDiff[] = [];
  if (key) {
    const afterMap = new Map(after.map((r) => [stable(r[key]), r]));
    const seen = new Set<string>();
    for (const b of before) {
      const k = stable(b[key]);
      seen.add(k);
      const a = afterMap.get(k) ?? null;
      if (!a) {
        rows.push({ key: k, change: "removed", before: b, after: null, changedCols: new Set() });
        continue;
      }
      const changedCols = new Set(columns.filter((c) => stable(b[c]) !== stable(a[c])));
      rows.push({ key: k, change: changedCols.size ? "changed" : "same", before: b, after: a, changedCols });
    }
    for (const a of after) {
      const k = stable(a[key]);
      if (!seen.has(k)) rows.push({ key: k, change: "added", before: null, after: a, changedCols: new Set() });
    }
  } else {
    // No key: multiset comparison of whole rows.
    const remaining = new Map<string, number>();
    for (const a of after) remaining.set(stable(a), (remaining.get(stable(a)) ?? 0) + 1);
    const beforeCount = new Map<string, number>();
    before.forEach((b, i) => {
      const s = stable(b);
      const left = remaining.get(s) ?? 0;
      if (left > 0) {
        remaining.set(s, left - 1);
        rows.push({ key: `b${i}`, change: "same", before: b, after: b, changedCols: new Set() });
      } else {
        rows.push({ key: `b${i}`, change: "removed", before: b, after: null, changedCols: new Set() });
      }
      beforeCount.set(s, (beforeCount.get(s) ?? 0) + 1);
    });
    after.forEach((a, i) => {
      const s = stable(a);
      const used = beforeCount.get(s) ?? 0;
      if (used > 0) beforeCount.set(s, used - 1);
      else rows.push({ key: `a${i}`, change: "added", before: null, after: a, changedCols: new Set() });
    });
  }

  const counts: Record<RowChange, number> = { added: 0, removed: 0, changed: 0, same: 0 };
  for (const r of rows) counts[r.change]++;
  return { table, columns, rows, counts };
}

export function diffWorld(before: WorldState, after: WorldState): TableDiff[] {
  const tables = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  return tables.map((t) => diffTable(t, before[t] ?? [], after[t] ?? []));
}
