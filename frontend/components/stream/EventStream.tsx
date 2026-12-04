"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { KIND_COLOR, STATUS } from "@/lib/colors";
import { fmtSec, fmtTokens } from "@/lib/format";
import { useDashboard, useVisibleEvents } from "@/lib/store";
import { type ChatMessageEvent, type SpanNode, type SpanTree, buildSpanTree, owningAgent } from "@/lib/trace";
import { JsonView } from "@/components/ui/JsonView";
import { EmptyState, FaultTag, Panel, StatusPill, cx } from "@/components/ui/primitives";

type Item =
  | { type: "message"; key: string; ev: ChatMessageEvent }
  | { type: "span"; key: string; spanId: string }
  | { type: "agent_end"; key: string; spanId: string };

function scrollWithin(box: HTMLElement, el: HTMLElement) {
  const top = el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
  if (top < box.scrollTop || top + el.offsetHeight > box.scrollTop + box.clientHeight) {
    box.scrollTo({ top: top - 12, behavior: "smooth" });
  }
}

export function EventStream() {
  const { visible, all } = useVisibleEvents();
  const selectedSpanId = useDashboard((s) => s.selectedSpanId);
  const selectSpan = useDashboard((s) => s.selectSpan);
  const tree = useMemo(() => buildSpanTree(visible), [visible]);
  const boxRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);

  const items: Item[] = useMemo(() => {
    const out: Item[] = [];
    for (const ev of visible) {
      if (ev.type === "message") out.push({ type: "message", key: `m${ev.seq}`, ev });
      else if (ev.type === "span_start") out.push({ type: "span", key: `s${ev.seq}`, spanId: ev.span_id });
      else if (ev.type === "span_end" && tree.byId.get(ev.span_id)?.kind === "agent")
        out.push({ type: "agent_end", key: `e${ev.seq}`, spanId: ev.span_id });
    }
    return out;
  }, [visible, tree]);

  // Follow the bottom unless the user scrolled up.
  useEffect(() => {
    const box = boxRef.current;
    if (box && stickRef.current) box.scrollTop = box.scrollHeight;
  }, [items.length]);

  useEffect(() => {
    const box = boxRef.current;
    if (!box || !selectedSpanId) return;
    const el = box.querySelector<HTMLElement>(`[data-span="${CSS.escape(selectedSpanId)}"]`);
    if (el) scrollWithin(box, el);
  }, [selectedSpanId]);

  return (
    <Panel
      title="Event stream"
      subtitle={`${visible.length} / ${all.length} events`}
      className="h-full"
      bodyClassName="flex flex-col"
    >
      {items.length === 0 ? (
        <EmptyState>{all.length ? "Scrub forward to see events." : "No events yet."}</EmptyState>
      ) : (
        <div
          ref={boxRef}
          onScroll={(e) => {
            const b = e.currentTarget;
            stickRef.current = b.scrollHeight - b.scrollTop - b.clientHeight < 40;
          }}
          className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-3"
        >
          {items.map((it) => (
            <div key={it.key} className="animate-fade-in">
              {it.type === "message" ? (
                <MessageItem ev={it.ev} tree={tree} />
              ) : it.type === "agent_end" ? (
                <AgentEndItem span={tree.byId.get(it.spanId)!} />
              ) : (
                <SpanItem
                  span={tree.byId.get(it.spanId)!}
                  tree={tree}
                  selected={selectedSpanId === it.spanId}
                  onSelect={() => selectSpan(selectedSpanId === it.spanId ? null : it.spanId)}
                />
              )}
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}

function MessageItem({ ev, tree }: { ev: ChatMessageEvent; tree: SpanTree }) {
  const [expanded, setExpanded] = useState(false);
  const span = tree.byId.get(ev.span_id);
  const agent = span ? owningAgent(tree, span) : null;
  const user = ev.role === "user";
  const text = ev.content ?? "";
  const long = text.length > 280;
  return (
    <div className={cx("flex", user ? "justify-start" : "justify-end")}>
      <div
        className={cx(
          "max-w-[92%] rounded-xl px-3 py-2 text-[12px] leading-relaxed",
          user ? "rounded-tl-sm bg-zinc-800/70 text-zinc-200 ring-1 ring-white/5" : "rounded-tr-sm bg-indigo-500/15 text-indigo-50 ring-1 ring-indigo-400/25",
        )}
      >
        <div className="mb-0.5 flex items-center gap-1.5 text-[9.5px] font-semibold uppercase tracking-wider">
          <span className={user ? "text-zinc-400" : "text-indigo-300"}>{user ? "user" : "assistant"}</span>
          {agent && <span className="font-normal normal-case text-zinc-500">· {agent.startAttrs.role ?? agent.name}</span>}
          <span className="ml-auto font-mono font-normal normal-case text-zinc-600">{ev.t.toFixed(2)}s</span>
        </div>
        <div className={cx("whitespace-pre-wrap", !expanded && long && "line-clamp-4")}>{text || <em className="text-zinc-500">(empty)</em>}</div>
        {long && (
          <button type="button" className="mt-1 text-[10.5px] text-indigo-300 hover:underline" onClick={() => setExpanded((x) => !x)}>
            {expanded ? "show less" : "show more"}
          </button>
        )}
      </div>
    </div>
  );
}

function AgentEndItem({ span }: { span: SpanNode }) {
  const ok = span.state === "ok";
  const a = span.endAttrs ?? {};
  return (
    <div className="flex items-center gap-2 py-1 text-[10.5px] text-zinc-500">
      <span className="h-px flex-1 bg-white/5" />
      <span style={{ color: ok ? STATUS.ok : STATUS.model }}>{ok ? "■" : "▲"}</span>
      <span>
        <span className="text-zinc-300">{String(span.startAttrs.role ?? span.name)}</span> finished
        {a.stop_reason ? ` · ${a.stop_reason}` : ""}
        {typeof a.turns === "number" ? ` · ${a.turns} turns` : ""}
        {typeof a.tool_calls === "number" ? ` · ${a.tool_calls} calls` : ""} · {fmtSec(span.end !== null ? span.end - span.start : null)}
      </span>
      <span className="h-px flex-1 bg-white/5" />
    </div>
  );
}

function SpanItem({ span, tree, selected, onSelect }: { span: SpanNode; tree: SpanTree; selected: boolean; onSelect: () => void }) {
  if (span.kind === "agent") {
    const attrs = span.startAttrs;
    return (
      <div data-span={span.id} className="py-1">
        <div className="flex items-center gap-2 text-[10.5px] text-zinc-500">
          <span className="h-px flex-1 bg-white/5" />
          <span style={{ color: KIND_COLOR.agent }}>{span.isWorker ? "◇" : "◆"}</span>
          <span>
            {span.isWorker ? "handoff → " : ""}
            <span className="font-semibold text-zinc-200">{String(attrs.role ?? span.name)}</span>
            {attrs.model ? <span className="font-mono"> · {attrs.model}</span> : null}
          </span>
          <span className="h-px flex-1 bg-white/5" />
        </div>
        {span.isWorker && typeof attrs.instructions === "string" && (
          <div className="mx-6 mt-1 rounded-md border border-violet-400/20 bg-violet-500/[0.06] px-2 py-1 text-[11px] text-violet-100/90">
            <span className="mr-1 text-[9.5px] font-semibold uppercase tracking-wider text-violet-300">instructions</span>
            {attrs.instructions}
          </div>
        )}
      </div>
    );
  }

  if (span.kind === "llm") {
    const a = span.endAttrs;
    const turn = typeof span.startAttrs.turn === "number" ? span.startAttrs.turn : null;
    return (
      <div
        data-span={span.id}
        onClick={onSelect}
        className={cx(
          "flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 font-mono text-[10.5px] text-zinc-500 hover:bg-white/[0.03]",
          selected && "bg-indigo-500/10 ring-1 ring-indigo-400/30",
        )}
      >
        <span style={{ color: KIND_COLOR.llm }}>✦</span>
        <span className="text-zinc-300">{turn !== null ? `turn ${turn}` : span.name}</span>
        {span.state === "running" ? (
          <span className="animate-pulse text-sky-300">thinking…</span>
        ) : span.state === "error" ? (
          <span className="text-rose-300">adapter error{a?.error ? `: ${a.error}` : ""}</span>
        ) : (
          <>
            <span>
              {fmtTokens(a?.input_tokens ?? 0)}→{fmtTokens(a?.output_tokens ?? 0)} tok
            </span>
            {typeof a?.tok_s === "number" && <span>{Math.round(a.tok_s)} tok/s</span>}
            {typeof a?.n_tool_calls === "number" && a.n_tool_calls > 0 && <span>· {a.n_tool_calls} call{a.n_tool_calls > 1 ? "s" : ""}</span>}
            <span className="ml-auto">{fmtSec(span.end !== null ? span.end - span.start : null)}</span>
          </>
        )}
      </div>
    );
  }

  // tool call card
  const result = span.endAttrs?.result;
  const errored = span.state === "error";
  const workers = span.children.filter((c) => c.kind === "agent");
  const parent = span.parentId ? tree.byId.get(span.parentId) : undefined;
  const turn = parent && typeof parent.startAttrs.turn === "number" ? parent.startAttrs.turn : null;
  return (
    <div
      data-span={span.id}
      onClick={onSelect}
      className={cx(
        "cursor-pointer space-y-1.5 rounded-lg border bg-zinc-950/60 p-2 transition-colors",
        errored ? (span.fault === "injected" ? "border-amber-500/25" : "border-rose-500/25") : "border-white/[0.06]",
        selected && "ring-2 ring-indigo-400/50",
      )}
    >
      <div className="flex items-center gap-2">
        <span className="font-mono text-[11px]" style={{ color: KIND_COLOR.tool }}>
          ƒ
        </span>
        <span className="font-mono text-[12px] font-semibold text-zinc-100">{span.name}</span>
        {span.startAttrs.parallel === true && (
          <span className="rounded bg-sky-500/10 px-1 text-[9px] font-semibold uppercase tracking-wider text-sky-300">∥ parallel</span>
        )}
        {turn !== null && <span className="font-mono text-[9.5px] text-zinc-600">turn {turn}</span>}
        <span className="ml-auto flex items-center gap-1.5">
          {span.fault && <FaultTag fault={span.fault} />}
          {span.httpStatus !== null ? (
            <StatusPill status={span.httpStatus} fault={span.fault} />
          ) : span.state === "running" ? (
            <span className="animate-pulse font-mono text-[10.5px] text-sky-300">pending…</span>
          ) : null}
        </span>
      </div>
      <div onClick={(e) => e.stopPropagation()} className="space-y-1">
        <JsonView label="args" value={span.startAttrs.args} />
        {span.toolError && (
          <JsonView label="error payload" value={span.toolError.payload} tone={span.toolError.injected ? "amber" : "rose"} />
        )}
        {result !== undefined && !span.toolError && <JsonView label="result" value={result} tone={errored ? "rose" : "zinc"} />}
      </div>
      {workers.length > 0 && (
        <div className="text-[10.5px] text-violet-300">
          ◇ delegated to {workers.map((w) => String(w.startAttrs.role ?? w.name)).join(", ")}
        </div>
      )}
    </div>
  );
}
