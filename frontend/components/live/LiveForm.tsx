"use client";

import { useCallback, useEffect, useState } from "react";
import { API_URL, fetchJson, startLiveRun, stopLiveRun } from "@/lib/live";
import { useDashboard } from "@/lib/store";
import { cx } from "@/components/ui/primitives";

const FALLBACK_MODELS = ["mock-good", "mock-naive"];

export function LiveForm() {
  const live = useDashboard((s) => s.live);
  const [specs, setSpecs] = useState<string[]>([]);
  const [models, setModels] = useState<string[]>([]);
  const [backend, setBackend] = useState<"checking" | "up" | "down">("checking");
  const [spec, setSpec] = useState("refund_chain");
  const [picked, setPicked] = useState<string[]>(FALLBACK_MODELS);
  const [modelText, setModelText] = useState(FALLBACK_MODELS.join(","));
  const [trials, setTrials] = useState(3);
  const [pace, setPace] = useState(true);

  const probe = useCallback(async () => {
    setBackend("checking");
    try {
      const [s, m] = await Promise.all([fetchJson<string[]>("/specs"), fetchJson<string[]>("/models")]);
      setSpecs(s);
      setModels(m);
      setBackend("up");
      setSpec((cur) => (s.includes(cur) || cur === "all" ? cur : (s[0] ?? cur)));
      setPicked((cur) => {
        const keep = cur.filter((x) => m.includes(x));
        return keep.length ? keep : m.slice(0, 2);
      });
    } catch {
      setBackend("down");
    }
  }, []);

  useEffect(() => {
    void probe();
  }, [probe]);

  const running = live.status === "connecting" || live.status === "streaming" || live.status === "loading-trace";
  const chosenModels = backend === "up" ? picked : modelText.split(",").map((x) => x.trim()).filter(Boolean);

  const start = () => {
    if (!spec || chosenModels.length === 0) return;
    startLiveRun({ spec, models: chosenModels, trials, pace });
  };
  const stop = () => stopLiveRun();

  const inputCls = "w-full rounded-md bg-black/40 px-2 py-1.5 font-mono text-[11.5px] text-zinc-200 ring-1 ring-white/10 focus:outline-none focus:ring-indigo-400/60";

  return (
    <div className="space-y-3 rounded-xl border border-rose-400/15 bg-gradient-to-b from-rose-500/[0.06] to-transparent p-3">
      <div className="flex items-center gap-2">
        <span className={cx("h-2 w-2 rounded-full", running ? "animate-pulse bg-rose-400" : "bg-zinc-600")} />
        <span className="text-[12px] font-semibold text-zinc-100">Live run</span>
        <span
          className={cx(
            "ml-auto rounded px-1.5 py-0.5 font-mono text-[9.5px]",
            backend === "up" ? "bg-emerald-500/10 text-emerald-300" : backend === "down" ? "bg-rose-500/10 text-rose-300" : "bg-white/5 text-zinc-400",
          )}
          title={API_URL}
        >
          {backend === "up" ? "backend up" : backend === "down" ? "backend down" : "checking…"}
        </span>
      </div>

      {backend === "down" && (
        <div className="rounded-md bg-rose-500/[0.07] p-2 text-[10.5px] leading-relaxed text-rose-200/90 ring-1 ring-rose-400/20">
          Can&apos;t reach <span className="font-mono">{API_URL}</span>. Start it with
          <code className="mt-1 block rounded bg-black/40 px-1.5 py-1 font-mono text-[10px] text-zinc-300">cd backend && .venv/bin/uvicorn server:app --port 8000</code>
          <button type="button" onClick={() => void probe()} className="mt-1.5 text-rose-200 underline-offset-2 hover:underline">
            Retry
          </button>
        </div>
      )}

      <label className="block space-y-1">
        <span className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">Spec</span>
        {backend === "up" ? (
          <select value={spec} onChange={(e) => setSpec(e.target.value)} className={inputCls} disabled={running}>
            {specs.map((s) => (
              <option key={s} value={s} className="bg-zinc-900">
                {s}
              </option>
            ))}
            <option value="all" className="bg-zinc-900">
              all (every spec)
            </option>
          </select>
        ) : (
          <input value={spec} onChange={(e) => setSpec(e.target.value)} className={inputCls} disabled={running} />
        )}
      </label>

      <div className="space-y-1">
        <span className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">Models</span>
        {backend === "up" ? (
          <div className="flex flex-wrap gap-1">
            {models.map((m) => {
              const on = picked.includes(m);
              return (
                <button
                  key={m}
                  type="button"
                  disabled={running}
                  onClick={() => setPicked((cur) => (on ? cur.filter((x) => x !== m) : [...cur, m]))}
                  className={cx(
                    "rounded-md px-1.5 py-0.5 font-mono text-[10.5px] ring-1 transition",
                    on ? "bg-indigo-500/20 text-indigo-100 ring-indigo-400/50" : "bg-black/30 text-zinc-500 ring-white/10 hover:text-zinc-300",
                  )}
                >
                  {m}
                </button>
              );
            })}
          </div>
        ) : (
          <input value={modelText} onChange={(e) => setModelText(e.target.value)} className={inputCls} placeholder="mock-good,mock-naive" disabled={running} />
        )}
      </div>

      <div className="flex items-end gap-3">
        <label className="block w-20 space-y-1">
          <span className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">Trials</span>
          <input
            type="number"
            min={1}
            max={20}
            value={trials}
            onChange={(e) => setTrials(Math.max(1, Math.min(20, Number(e.target.value) || 1)))}
            className={inputCls}
            disabled={running}
          />
        </label>
        <label className="flex cursor-pointer items-center gap-1.5 pb-1.5 text-[11px] text-zinc-300" title="Replay simulated timings in real time">
          <input type="checkbox" className="accent-indigo-500" checked={pace} onChange={(e) => setPace(e.target.checked)} disabled={running} />
          pace (real-time)
        </label>
      </div>

      {running ? (
        <button type="button" onClick={stop} className="w-full rounded-lg bg-zinc-800 py-2 text-[12px] font-semibold text-zinc-200 ring-1 ring-white/10 hover:bg-zinc-700">
          ■ Stop watching
        </button>
      ) : (
        <button
          type="button"
          onClick={start}
          disabled={!spec || chosenModels.length === 0}
          className="w-full rounded-lg bg-gradient-to-r from-rose-500 to-indigo-500 py-2 text-[12px] font-semibold text-white shadow-[0_0_24px_rgb(244_63_94/0.35)] transition hover:brightness-110 disabled:opacity-40"
        >
          ▶ Start live run
        </button>
      )}

      <LiveStatusLine />
    </div>
  );
}

function LiveStatusLine() {
  const live = useDashboard((s) => s.live);
  const trialCount = useDashboard((s) => s.trialOrder.length);
  if (live.status === "idle" && !live.message) return null;
  const label: Record<typeof live.status, string> = {
    idle: "idle",
    connecting: "connecting…",
    streaming: `streaming · ${live.eventCount} events · ${trialCount} trials`,
    "loading-trace": "run finished · loading full trace…",
    done: `done · run ${live.reportId ?? ""} loaded for replay`,
    error: "error",
  };
  return (
    <div className="space-y-1 text-[10.5px]">
      <div className={cx("font-mono", live.status === "error" ? "text-rose-300" : live.status === "done" ? "text-emerald-300" : "text-zinc-400")}>
        {label[live.status]}
      </div>
      {live.message && <div className={cx("leading-relaxed", live.status === "error" ? "text-rose-200/80" : "text-zinc-400")}>{live.message}</div>}
    </div>
  );
}
