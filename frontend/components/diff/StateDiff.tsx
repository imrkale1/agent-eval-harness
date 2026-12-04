"use client";

import dynamic from "next/dynamic";
import { useMemo, useState } from "react";
import { type RowDiff, type TableDiff, diffWorld } from "@/lib/diff";
import { useSelectedTrial } from "@/lib/store";
import type { JsonValue } from "@/lib/trace";
import { EmptyState, Panel, cx } from "@/components/ui/primitives";

// Text diff of the full JSON (client-only: the library uses emotion + window).
const JsonDiff = dynamic(() => import("./JsonDiff"), {
  ssr: false,
  loading: () => <EmptyState>Loading diff viewer…</EmptyState>,
});

function cell(v: JsonValue | undefined): string {
  if (v === undefined) return "";
  if (v === null) return "null";
  return typeof v === "string" ? v : JSON.stringify(v);
}

const ROW_STYLE: Record<RowDiff["change"], string> = {
  added: "bg-emerald-500/[0.07]",
  removed: "bg-rose-500/[0.07]",
  changed: "bg-amber-500/[0.05]",
  same: "",
};
const ROW_MARK: Record<RowDiff["change"], { sym: string; cls: string }> = {
  added: { sym: "+", cls: "text-emerald-400" },
  removed: { sym: "−", cls: "text-rose-400" },
  changed: { sym: "~", cls: "text-amber-300" },
  same: { sym: "", cls: "text-zinc-600" },
};

function TableBlock({ diff, onlyChanges }: { diff: TableDiff; onlyChanges: boolean }) {
  const rows = onlyChanges ? diff.rows.filter((r) => r.change !== "same") : diff.rows;
  const { added, removed, changed, same } = diff.counts;
  const touched = added + removed + changed > 0;
  return (
    <div className={cx("overflow-hidden rounded-lg border", touched ? "border-white/10" : "border-white/[0.04]")}>
      <div className="flex items-center gap-2 bg-white/[0.02] px-3 py-1.5">
        <span className="font-mono text-[12px] font-semibold text-zinc-200">{diff.table}</span>
        <span className="ml-auto flex gap-2 font-mono text-[10.5px]">
          {added > 0 && <span className="text-emerald-400">+{added}</span>}
          {removed > 0 && <span className="text-rose-400">−{removed}</span>}
          {changed > 0 && <span className="text-amber-300">~{changed}</span>}
          <span className="text-zinc-600">{same} unchanged</span>
        </span>
      </div>
      {rows.length > 0 && diff.columns.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse font-mono text-[11px]">
            <thead>
              <tr className="text-left text-[10px] text-zinc-500">
                <th className="w-5 px-2 py-1" />
                {diff.columns.map((c) => (
                  <th key={c} className="whitespace-nowrap px-2 py-1 font-medium">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const row = r.after ?? r.before ?? {};
                return (
                  <tr key={r.key} className={cx("border-t border-white/[0.04]", ROW_STYLE[r.change])}>
                    <td className={cx("px-2 py-1 text-center font-bold", ROW_MARK[r.change].cls)}>{ROW_MARK[r.change].sym}</td>
                    {diff.columns.map((c) => {
                      const changedCell = r.changedCols.has(c);
                      return (
                        <td
                          key={c}
                          className={cx(
                            "max-w-[260px] truncate px-2 py-1",
                            r.change === "removed" ? "text-rose-200/80 line-through decoration-rose-400/40" : r.change === "added" ? "text-emerald-100" : "text-zinc-300",
                          )}
                          title={cell(row[c])}
                        >
                          {changedCell ? (
                            <span>
                              <span className="text-rose-300/80 line-through">{cell(r.before?.[c])}</span>
                              <span className="mx-1 text-zinc-500">→</span>
                              <span className="rounded bg-emerald-500/15 px-1 text-emerald-200">{cell(r.after?.[c])}</span>
                            </span>
                          ) : (
                            cell(row[c])
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function StateDiff() {
  const trial = useSelectedTrial();
  const rec = trial?.record ?? null;
  const [view, setView] = useState<"rows" | "json">("rows");
  const [onlyChanges, setOnlyChanges] = useState(true);
  const diffs = useMemo(() => (rec ? diffWorld(rec.world_before ?? {}, rec.world_after ?? {}) : []), [rec]);
  const totals = diffs.reduce(
    (acc, d) => ({ added: acc.added + d.counts.added, removed: acc.removed + d.counts.removed, changed: acc.changed + d.counts.changed }),
    { added: 0, removed: 0, changed: 0 },
  );
  const shown = onlyChanges ? diffs.filter((d) => d.counts.added + d.counts.removed + d.counts.changed > 0) : diffs;

  return (
    <Panel
      title="World state diff"
      subtitle={rec ? `world_before → world_after · +${totals.added} −${totals.removed} ~${totals.changed} rows` : "world_before → world_after"}
      actions={
        rec ? (
          <div className="flex items-center gap-2">
            {view === "rows" && (
              <label className="flex cursor-pointer items-center gap-1 text-[10.5px] text-zinc-400">
                <input type="checkbox" className="accent-indigo-500" checked={onlyChanges} onChange={(e) => setOnlyChanges(e.target.checked)} />
                only changes
              </label>
            )}
            <div className="flex rounded-md bg-black/30 p-0.5 ring-1 ring-white/5">
              {(["rows", "json"] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setView(v)}
                  className={cx("rounded px-2 py-0.5 text-[10.5px] font-medium", view === v ? "bg-zinc-700 text-white" : "text-zinc-400 hover:text-zinc-200")}
                >
                  {v === "rows" ? "Rows" : "JSON"}
                </button>
              ))}
            </div>
          </div>
        ) : null
      }
      className="h-full"
      bodyClassName="overflow-y-auto"
    >
      {!trial ? (
        <EmptyState>Pick a trial.</EmptyState>
      ) : !rec ? (
        <EmptyState>The world snapshot arrives with the final report.</EmptyState>
      ) : view === "json" ? (
        <div className="p-3">
          <JsonDiff before={rec.world_before} after={rec.world_after} />
        </div>
      ) : (
        <div className="space-y-2 p-3">
          {shown.length === 0 ? (
            <div className="rounded-lg border border-dashed border-white/10 p-6 text-center text-xs text-zinc-500">
              No rows changed. The agent left the world exactly as it found it.
            </div>
          ) : (
            shown.map((d) => <TableBlock key={d.table} diff={d} onlyChanges={onlyChanges} />)
          )}
        </div>
      )}
    </Panel>
  );
}
