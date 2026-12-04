"use client";

import { useMemo } from "react";
import { modelColor } from "@/lib/colors";
import { archetypeLabel, fmtSec, fmtTokens, fmtUsd } from "@/lib/format";
import { useDashboard, useSelectedTrial } from "@/lib/store";
import { buildSpanTree } from "@/lib/trace";
import { CARD, Chip, PassBadge, Stat, cx } from "@/components/ui/primitives";

export function TrialHeader() {
  const trial = useSelectedTrial();
  const trace = useDashboard((s) => s.trace);
  const tree = useMemo(() => buildSpanTree(trial?.events ?? []), [trial]);
  if (!trial) return null;

  const rec = trial.record;
  const spec = trace?.specs?.find((s) => s.id === trial.task);
  const models = trace?.models ?? [];
  // Derived from spans so live trials show numbers before grading.
  let tokensIn = 0;
  let tokensOut = 0;
  let turns = 0;
  let calls = 0;
  for (const s of tree.ordered) {
    if (s.kind === "llm") {
      turns++;
      tokensIn += s.endAttrs?.input_tokens ?? 0;
      tokensOut += s.endAttrs?.output_tokens ?? 0;
    } else if (s.kind === "tool") calls++;
  }
  const finished = !!rec || tree.roots.every((r) => r.end !== null);

  return (
    <div className={cx(CARD, "flex flex-wrap items-center gap-x-8 gap-y-4 px-6 py-5")}>
      <div className="min-w-[min(100%,340px)] flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="line-clamp-2 text-[18px] font-semibold text-white">{spec?.title ?? trial.task}</h2>
          <PassBadge passed={rec ? rec.passed : null} />
          {!rec && finished && <Chip>awaiting grade</Chip>}
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <Chip color={modelColor(trial.model, models)}>● {trial.model}</Chip>
          <Chip>trial {trial.trial}</Chip>
          {(spec?.archetype ?? rec?.archetype) && <Chip>{archetypeLabel(String(spec?.archetype ?? rec?.archetype))}</Chip>}
        </div>
        {spec?.prompt && (
          <p className="mt-2 line-clamp-2 max-w-4xl text-[13px] leading-relaxed text-zinc-400" title={spec.prompt}>
            <span className="mr-1 font-semibold text-zinc-500">Prompt</span>
            {spec.prompt}
          </p>
        )}
      </div>
      <div className="grid grid-cols-3 gap-x-8 gap-y-3 sm:grid-cols-6">
        <Stat label="latency" value={fmtSec(rec?.latency_s ?? tree.now)} />
        <Stat label="turns" value={rec?.turns ?? turns} />
        <Stat label="tool calls" value={calls} />
        <Stat label="tokens in / out" value={`${fmtTokens(rec?.input_tokens ?? tokensIn)}/${fmtTokens(rec?.output_tokens ?? tokensOut)}`} />
        <Stat label="cost" value={fmtUsd(rec?.cost_usd ?? null)} />
        <Stat label="stop" value={rec?.stop_reason ?? (finished ? "—" : "running")} />
      </div>
    </div>
  );
}
