"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useEffect, useMemo, useRef } from "react";
import { loadStaticTrace, loadTraceFile } from "@/lib/loadTrace";
import { stopLiveRun } from "@/lib/live";
import { useDashboard } from "@/lib/store";
import { traceIsSimulated } from "@/lib/trace";
import { FileIcon, HomeIcon, LiveIcon, ReplayIcon, TrophyIcon } from "@/components/ui/icons";
import { cx } from "@/components/ui/primitives";

/** Header action: load a trace.json from disk. */
export function OpenTraceButton() {
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        onClick={() => fileRef.current?.click()}
        className="flex items-center gap-2 rounded-lg border border-white/10 px-4 py-2 text-[13.5px] text-zinc-200 hover:bg-white/[0.04]"
        title="Open a trace.json from disk"
      >
        <FileIcon />
        Open trace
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
    </>
  );
}

function useNav() {
  const mode = useDashboard((s) => s.mode);
  const setMode = useDashboard((s) => s.setMode);
  const router = useRouter();
  const pathname = usePathname();

  const goReplay = () => {
    if (mode === "live") {
      stopLiveRun();
      setMode("static");
      void loadStaticTrace();
    }
    router.push("/replay");
  };
  const goLive = () => {
    if (mode !== "live") setMode("live");
    router.push("/replay");
  };

  const onReplay = pathname.startsWith("/replay");
  return [
    { key: "overview", label: "Overview", icon: <HomeIcon />, href: "/", active: pathname === "/" },
    { key: "replay", label: "Replay", icon: <ReplayIcon />, onClick: goReplay, active: onReplay && mode === "static" },
    { key: "leaderboard", label: "Leaderboard", icon: <TrophyIcon />, href: "/leaderboard", active: pathname.startsWith("/leaderboard") },
    { key: "live", label: "Live run", icon: <LiveIcon />, onClick: goLive, active: onReplay && mode === "live" },
  ];
}

function NavItem({ item, compact }: { item: ReturnType<typeof useNav>[number]; compact?: boolean }) {
  const cls = cx(
    "relative flex items-center gap-3 rounded-lg text-[14.5px] transition",
    compact ? "px-3 py-1.5" : "px-3.5 py-2.5",
    item.active ? "bg-white/[0.06] text-white" : "text-zinc-400 hover:bg-white/[0.03] hover:text-zinc-200",
  );
  const body = (
    <>
      {item.active && !compact && <span className="absolute -left-4 top-1.5 bottom-1.5 w-[3px] rounded-r bg-sky-400" />}
      {!compact && item.icon}
      {item.label}
    </>
  );
  return item.href ? (
    <Link href={item.href} className={cls} aria-current={item.active ? "page" : undefined}>
      {body}
    </Link>
  ) : (
    <button type="button" onClick={item.onClick} className={cx(cls, "w-full text-left")} aria-current={item.active ? "page" : undefined}>
      {body}
    </button>
  );
}

function Logo() {
  return (
    <Link href="/" className="flex items-center gap-2.5 px-1">
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-500/15 text-[15px] text-sky-300">◆</span>
      <span className="whitespace-nowrap text-[15px] font-semibold text-white">Agent Eval</span>
    </Link>
  );
}

function StatusLine({ simulated }: { simulated: boolean }) {
  const mode = useDashboard((s) => s.mode);
  const trace = useDashboard((s) => s.trace);
  const traceLabel = useDashboard((s) => s.traceLabel);
  const live = useDashboard((s) => s.live);
  const streaming = mode === "live" && (live.status === "connecting" || live.status === "streaming");

  let left: ReactNode = "No trace loaded";
  if (mode === "live") left = `Live · ${live.status}${live.eventCount ? ` · ${live.eventCount} events` : ""}`;
  else if (trace) left = `Replay · ${traceLabel ?? "trace"} · ${trace.created.replace("T", " ")}`;

  return (
    <footer className="flex items-center justify-between gap-4 px-6 pb-4 text-[12.5px] text-zinc-500 md:px-10">
      <span className="flex min-w-0 items-center gap-2">
        <span className={cx("h-2 w-2 shrink-0 rounded-full", streaming ? "animate-pulse bg-rose-400" : trace ? "bg-emerald-500" : "bg-zinc-600")} />
        <span className="truncate">{left}</span>
      </span>
      {simulated && (
        <span role="note" className="shrink-0 text-amber-300/80" title="Latency, tokens and cost come from the offline mock models and are synthetic, not real LLM measurements.">
          Simulated data (mock models)
        </span>
      )}
    </footer>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const trace = useDashboard((s) => s.trace);
  const loading = useDashboard((s) => s.loading);
  const loadError = useDashboard((s) => s.loadError);
  const setLoadError = useDashboard((s) => s.setLoadError);
  const simulated = useMemo(() => (trace ? traceIsSimulated(trace) : false), [trace]);
  const nav = useNav();

  useEffect(() => {
    const s = useDashboard.getState();
    if (!s.trace && s.mode === "static") void loadStaticTrace();
  }, []);

  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-[240px] shrink-0 flex-col gap-8 border-r border-white/[0.06] bg-[#0f0f11] px-4 py-6 md:flex">
        <Logo />
        <nav className="flex flex-col gap-1" aria-label="Main">
          {nav.map((item) => (
            <NavItem key={item.key} item={item} />
          ))}
        </nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b border-white/[0.06] px-4 py-3 md:hidden">
          <Logo />
          <nav className="ml-auto flex gap-1 overflow-x-auto" aria-label="Main">
            {nav.map((item) => (
              <NavItem key={item.key} item={item} compact />
            ))}
          </nav>
        </header>

        {loadError && (
          <div className="mx-6 mt-4 flex items-center gap-3 rounded-lg bg-rose-500/10 px-4 py-2.5 text-[13px] text-rose-200 ring-1 ring-rose-400/25 md:mx-10">
            <span className="font-semibold">Couldn&apos;t load trace.</span>
            <span className="truncate font-mono text-[12px] text-rose-200/80">{loadError}</span>
            <button type="button" className="ml-auto text-rose-100 hover:underline" onClick={() => setLoadError(null)}>
              Dismiss
            </button>
          </div>
        )}

        <main className="w-full max-w-[1600px] flex-1 px-6 py-8 md:px-10">
          {loading && !trace ? (
            <div className="flex h-[60vh] items-center justify-center text-sm text-zinc-500">
              <span className="mr-2 h-2 w-2 animate-pulse rounded-full bg-sky-400" /> Loading trace…
            </div>
          ) : (
            children
          )}
        </main>

        <StatusLine simulated={simulated} />
      </div>
    </div>
  );
}
