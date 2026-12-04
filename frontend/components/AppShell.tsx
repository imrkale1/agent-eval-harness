"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useEffect, useMemo, useRef } from "react";
import { loadStaticTrace, loadTraceFile } from "@/lib/loadTrace";
import { stopLiveRun } from "@/lib/live";
import { useDashboard } from "@/lib/store";
import { traceIsSimulated } from "@/lib/trace";
import { cx } from "@/components/ui/primitives";

function NavLink({ href, children }: { href: string; children: ReactNode }) {
  const pathname = usePathname();
  const active = pathname === href || (href !== "/" && pathname.startsWith(href));
  return (
    <Link
      href={href}
      className={cx(
        "rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition",
        active ? "bg-white/[0.08] text-white ring-1 ring-white/10" : "text-zinc-400 hover:text-zinc-200",
      )}
    >
      {children}
    </Link>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const mode = useDashboard((s) => s.mode);
  const trace = useDashboard((s) => s.trace);
  const traceLabel = useDashboard((s) => s.traceLabel);
  const loading = useDashboard((s) => s.loading);
  const loadError = useDashboard((s) => s.loadError);
  const simulated = useMemo(() => (trace ? traceIsSimulated(trace) : false), [trace]);
  const setMode = useDashboard((s) => s.setMode);
  const setLoadError = useDashboard((s) => s.setLoadError);
  const fileRef = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    const s = useDashboard.getState();
    if (!s.trace && s.mode === "static") void loadStaticTrace();
  }, []);

  const switchMode = (m: "static" | "live") => {
    if (m === mode) return;
    if (m === "static") {
      stopLiveRun();
      setMode("static");
      void loadStaticTrace();
    } else {
      setMode("live");
      if (pathname !== "/") router.push("/");
    }
  };

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 border-b border-white/[0.06] bg-[#07080b]/80 backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-[1680px] items-center gap-4 px-4">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 via-violet-500 to-sky-400 text-[13px] font-black text-white shadow-[0_0_20px_rgb(129_140_248/0.5)]">
              ◆
            </span>
            <span className="text-[14px] font-semibold tracking-tight text-white">
              Agent Eval <span className="text-zinc-400">Harness</span>
            </span>
          </Link>
          <nav className="ml-4 flex items-center gap-1">
            <NavLink href="/">Replay</NavLink>
            <NavLink href="/leaderboard">Leaderboard</NavLink>
          </nav>

          <div className="ml-auto flex items-center gap-3">
            {trace && (
              <span className="hidden font-mono text-[10.5px] text-zinc-500 md:inline" title={`trace ${trace.id} · ${trace.created}`}>
                {traceLabel} · {trace.id}
              </span>
            )}
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="rounded-lg px-2.5 py-1.5 text-[11.5px] text-zinc-400 ring-1 ring-white/10 hover:bg-white/5 hover:text-zinc-200"
              title="Open a trace.json from disk"
            >
              Open trace…
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void loadTraceFile(f);
                e.target.value = "";
              }}
            />
            <div className="flex rounded-lg bg-black/40 p-0.5 ring-1 ring-white/10" role="tablist" aria-label="Data source">
              <button
                type="button"
                role="tab"
                aria-selected={mode === "static"}
                onClick={() => switchMode("static")}
                className={cx("rounded-md px-2.5 py-1 text-[11.5px] font-medium", mode === "static" ? "bg-zinc-700 text-white" : "text-zinc-400 hover:text-zinc-200")}
              >
                Replay file
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === "live"}
                onClick={() => switchMode("live")}
                className={cx(
                  "flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11.5px] font-medium",
                  mode === "live" ? "bg-rose-500/80 text-white" : "text-zinc-400 hover:text-zinc-200",
                )}
              >
                <span className={cx("h-1.5 w-1.5 rounded-full", mode === "live" ? "animate-pulse bg-white" : "bg-rose-400")} />
                Live
              </button>
            </div>
          </div>
        </div>
      </header>
      {simulated && (
        <div
          role="note"
          className="border-b border-amber-400/20 bg-amber-500/[0.07] px-4 py-1.5 text-center text-[11.5px] text-amber-200/90"
        >
          <span className="font-semibold">Simulated runs.</span> This trace comes from the offline mock models
          (<span className="font-mono">mock-good</span> / <span className="font-mono">mock-naive</span>) that verify the
          benchmark itself. Latency, tokens and cost are synthetic, not real LLM measurements.
        </div>
      )}

      {loadError && (
        <div className="mx-auto mt-3 flex w-full max-w-[1680px] items-start gap-3 px-4">
          <div className="flex flex-1 items-center gap-3 rounded-xl bg-rose-500/10 px-4 py-2.5 text-[12px] text-rose-200 ring-1 ring-rose-400/25">
            <span className="font-semibold">Couldn&apos;t load trace.</span>
            <span className="font-mono text-[11px] text-rose-200/80">{loadError}</span>
            <button type="button" className="ml-auto text-rose-100 hover:underline" onClick={() => setLoadError(null)}>
              dismiss
            </button>
          </div>
        </div>
      )}

      <main className="mx-auto w-full max-w-[1680px] flex-1 px-4 py-4">
        {loading && !trace ? (
          <div className="flex h-[60vh] items-center justify-center text-sm text-zinc-500">
            <span className="mr-2 h-2 w-2 animate-pulse rounded-full bg-indigo-400" /> Loading trace…
          </div>
        ) : (
          children
        )}
      </main>
    </div>
  );
}
