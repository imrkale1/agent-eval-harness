"use client";

import "@xyflow/react/dist/style.css";

import {
  Background,
  BackgroundVariant,
  Controls,
  MarkerType,
  ReactFlow,
  ReactFlowProvider,
  useNodesInitialized,
  useReactFlow,
  type Edge,
  type OnNodesChange,
} from "@xyflow/react";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { KIND_COLOR, STATUS, faultColor } from "@/lib/colors";
import { buildGraphLayout, type GraphNodeModel } from "@/lib/graph";
import { jsonPreview } from "@/lib/format";
import { useDashboard, useVisibleEvents } from "@/lib/store";
import { type SpanNode, type SpanTree, buildSpanTree } from "@/lib/trace";
import { EmptyState, Panel } from "@/components/ui/primitives";
import { type FlowNode, type Visual, nodeTypes } from "./nodes";

function visualOf(tree: SpanTree, spanId: string): Visual {
  const n = tree.byId.get(spanId);
  return n ? n.state : "pending";
}

function edgeColor(v: Visual, n: Pick<SpanNode, "fault"> | undefined, base: string): string {
  if (v === "running") return STATUS.running;
  if (v === "error") return faultColor(n?.fault ?? "model");
  if (v === "ok") return base;
  return STATUS.muted;
}

function agentStats(agent: SpanNode) {
  let tokensIn = 0;
  let tokensOut = 0;
  let toolCalls = 0;
  let activeTurn: number | undefined;
  let error: string | undefined;
  let turns = 0;
  for (const llm of agent.children) {
    if (llm.kind !== "llm") continue;
    turns++;
    tokensIn += llm.endAttrs?.input_tokens ?? 0;
    tokensOut += llm.endAttrs?.output_tokens ?? 0;
    if (llm.state === "running") activeTurn = typeof llm.startAttrs.turn === "number" ? llm.startAttrs.turn : turns;
    if (llm.state === "error" && typeof llm.endAttrs?.error === "string") error = llm.endAttrs.error;
    toolCalls += llm.children.filter((c) => c.kind === "tool").length;
  }
  return { tokensIn, tokensOut, toolCalls, activeTurn, error, turns };
}

function GraphCanvas() {
  const { all, visible } = useVisibleEvents();
  const runId = useDashboard((s) => s.selectedRunId);
  const selectedSpanId = useDashboard((s) => s.selectedSpanId);
  const selectSpan = useDashboard((s) => s.selectSpan);
  const showFuture = useDashboard((s) => s.showUpcoming);
  const { fitView } = useReactFlow();

  const fullTree = useMemo(() => buildSpanTree(all), [all]);
  const layout = useMemo(() => buildGraphLayout(fullTree), [fullTree]);
  const tree = useMemo(() => buildSpanTree(visible), [visible]);

  // span id → graph node id, used to highlight whatever the latest event touched.
  const spanToNode = useMemo(() => {
    const m = new Map<string, string>();
    for (const n of layout.nodes) {
      m.set(n.spanId, n.id);
      if (n.viaSpanId && !m.has(n.viaSpanId)) m.set(n.viaSpanId, n.id);
    }
    for (const s of fullTree.ordered) {
      if (m.has(s.id)) continue;
      let cur: SpanNode | undefined = s;
      while (cur && !m.has(cur.id)) cur = cur.parentId ? fullTree.byId.get(cur.parentId) : undefined;
      if (cur) m.set(s.id, m.get(cur.id)!);
    }
    return m;
  }, [layout, fullTree]);

  const latestNode = tree.latestSpanId ? spanToNode.get(tree.latestSpanId) : undefined;

  // React Flow re-derives a node's measurements from the node objects we pass in. We rebuild
  // those objects on every event, so without carrying `measured` forward each update wipes the
  // measurements, the graph never counts as initialized, and fitView never runs (live runs
  // then grow off-screen). Cache the measured size per node id and attach it on every rebuild.
  const measuredRef = useRef(new Map<string, { width: number; height: number }>());
  const onNodesChange = useCallback<OnNodesChange<FlowNode>>((changes) => {
    for (const c of changes.getByType("dimensions")) {
      if (c.dimensions) measuredRef.current.set(c.id, c.dimensions);
    }
  }, []);

  const nodes: FlowNode[] = useMemo(() => {
    const out: FlowNode[] = [];
    for (const g of layout.nodes) {
      const span = tree.byId.get(g.spanId);
      const visual = visualOf(tree, g.spanId);
      const ghost = visual === "pending";
      const common = {
        visual,
        ghost,
        selected: selectedSpanId === g.spanId,
        latest: latestNode === g.id,
      };
      const base = {
        id: g.id,
        position: { x: g.x, y: g.y },
        width: g.width,
        height: g.height,
        hidden: ghost && !showFuture,
        draggable: false,
        measured: measuredRef.current.get(g.id),
      };
      if (g.kind === "agent") {
        const full = fullTree.byId.get(g.spanId)!;
        const stats = span ? agentStats(span) : { tokensIn: 0, tokensOut: 0, toolCalls: 0, turns: 0, activeTurn: undefined, error: undefined };
        const role = typeof full.startAttrs.role === "string" ? full.startAttrs.role : full.name;
        out.push({
          ...base,
          type: "agent",
          data: {
            ...common,
            role,
            model: typeof full.startAttrs.model === "string" ? full.startAttrs.model : undefined,
            worker: full.isWorker,
            instructions: typeof full.startAttrs.instructions === "string" ? full.startAttrs.instructions : undefined,
            stopReason: typeof span?.endAttrs?.stop_reason === "string" ? span.endAttrs.stop_reason : undefined,
            ...stats,
          },
        });
      } else if (g.kind === "tool") {
        const full = fullTree.byId.get(g.spanId)!;
        out.push({
          ...base,
          type: "tool",
          data: {
            ...common,
            name: full.name,
            turn: g.turn,
            fault: span?.fault ?? null,
            httpStatus: span?.httpStatus ?? null,
            parallel: full.startAttrs.parallel === true,
            argsPreview: jsonPreview(full.startAttrs.args, 44),
            durationS: span && span.end !== null ? span.end - span.start : null,
          },
        });
      } else {
        const llm = fullTree.byId.get(g.spanId)!;
        const tools = llm.children.filter((c) => c.kind === "tool");
        const started = tools.filter((t) => tree.byId.has(t.id));
        const anyRunning = started.some((t) => tree.byId.get(t.id)?.state === "running");
        const errored = started.map((t) => tree.byId.get(t.id)).filter((t) => t?.state === "error");
        const anyError = errored.length > 0;
        const fanFault = anyError ? (errored.every((t) => t?.fault === "injected") ? "injected" : "model") : null;
        const fanVisual: Visual =
          started.length === 0 ? (visual === "pending" ? "pending" : visual) : anyRunning ? "running" : anyError ? "error" : "ok";
        out.push({
          ...base,
          type: "fanout",
          hidden: started.length === 0 && !showFuture,
          data: { ...common, ghost: started.length === 0, visual: fanVisual, fault: fanFault, turn: g.turn, total: tools.length, started: started.length },
        });
      }
    }
    return out;
  }, [layout, tree, fullTree, selectedSpanId, latestNode, showFuture]);

  const edges: Edge[] = useMemo(() => {
    const nodeById = new Map<string, GraphNodeModel>(layout.nodes.map((n) => [n.id, n]));
    return layout.edges.map((e) => {
      const targetNode = nodeById.get(e.target);
      // Visibility follows the target: an edge appears once its call starts.
      const targetSpan = targetNode ? targetNode.spanId : e.spanId;
      let visual = visualOf(tree, e.kind === "handoff" ? e.spanId : targetSpan);
      let span: Pick<SpanNode, "fault"> | undefined = tree.byId.get(e.kind === "handoff" ? e.spanId : targetSpan);
      if (targetNode?.kind === "fanout") {
        const fan = nodes.find((n) => n.id === targetNode.id);
        if (fan?.type === "fanout") {
          visual = fan.data.visual;
          span = { fault: fan.data.fault };
        }
      }
      const base = e.kind === "handoff" ? KIND_COLOR.agent : "#71717a";
      const color = edgeColor(visual, span, base);
      const pending = visual === "pending";
      // Tool nodes carry their own turn badge; only hub and handoff edges get labels.
      const label =
        e.kind === "handoff"
          ? `delegate · t${e.turn ?? "?"}`
          : targetNode?.kind === "fanout" && e.turn !== undefined
            ? `turn ${e.turn}`
            : undefined;
      return {
        id: e.id,
        source: e.source,
        target: e.target,
        type: e.kind === "handoff" ? "smoothstep" : "default",
        animated: visual === "running",
        hidden: pending && !showFuture,
        label,
        labelStyle: { fill: pending ? "#52525b" : "#a1a1aa", fontSize: 10, fontFamily: "var(--font-mono)" },
        labelBgStyle: { fill: "#0b0c10", fillOpacity: 0.9 },
        labelBgPadding: [4, 2] as [number, number],
        labelBgBorderRadius: 4,
        markerEnd: { type: MarkerType.ArrowClosed, color, width: 16, height: 16 },
        style: {
          stroke: color,
          strokeWidth: e.kind === "handoff" ? 2.5 : 1.5,
          strokeDasharray: e.kind === "handoff" ? "6 4" : undefined,
          opacity: pending ? 0.15 : 1,
        },
      } satisfies Edge;
    });
  }, [layout, tree, nodes, showFuture]);

  // Re-fit when the run changes or nodes are added (live runs grow the graph). Wait until
  // React Flow has measured the new nodes, or fitView ignores them and they overflow.
  const nodeCount = layout.nodes.length;
  const nodesMeasured = useNodesInitialized();
  useEffect(() => {
    if (!nodesMeasured) return;
    const id = window.setTimeout(() => void fitView({ padding: 0.12, duration: 300, maxZoom: 1.1 }), 40);
    return () => window.clearTimeout(id);
  }, [runId, nodeCount, nodesMeasured, fitView]);

  if (!runId) return <EmptyState>Pick a trial to see its agent graph.</EmptyState>;
  if (all.length === 0) return <EmptyState>Waiting for events…</EmptyState>;

  return (
    <div className="relative h-full w-full">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        fitView
        fitViewOptions={{ padding: 0.12, maxZoom: 1.1 }}
        minZoom={0.2}
        maxZoom={1.75}
        zoomOnScroll={false}
        preventScrolling={false}
        zoomOnPinch
        onNodesChange={onNodesChange}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        onNodeClick={(_, n) => {
          const g = layout.nodes.find((x) => x.id === n.id);
          if (g) selectSpan(selectedSpanId === g.spanId ? null : g.spanId);
        }}
        onPaneClick={() => selectSpan(null)}
        forceColorMode="dark"
      >
        <Background variant={BackgroundVariant.Dots} gap={18} size={1} color="#27272a" />
        <Controls showInteractive={false} position="bottom-left" />
      </ReactFlow>
    </div>
  );
}

function Legend({ color, label, dashed }: { color: string; label: string; dashed?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      {dashed ? (
        <span className="inline-block h-0 w-3 border-t-2 border-dashed" style={{ borderColor: color }} />
      ) : (
        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
      )}
      {label}
    </span>
  );
}

function GraphLegend() {
  const showUpcoming = useDashboard((s) => s.showUpcoming);
  const setShowUpcoming = useDashboard((s) => s.setShowUpcoming);
  return (
    <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 text-[10px] text-zinc-400">
      <Legend color={STATUS.running} label="running" />
      <Legend color={STATUS.ok} label="ok" />
      <Legend color={STATUS.injected} label="⚡ injected fault" />
      <Legend color={STATUS.model} label="▲ model error" />
      <Legend color={KIND_COLOR.agent} label="handoff" dashed />
      <label className="ml-1 flex cursor-pointer items-center gap-1.5 rounded-md bg-white/[0.03] px-1.5 py-0.5 ring-1 ring-white/5 hover:text-zinc-200">
        <input type="checkbox" className="accent-indigo-500" checked={showUpcoming} onChange={(e) => setShowUpcoming(e.target.checked)} />
        show upcoming
      </label>
    </div>
  );
}

export function AgentGraph() {
  return (
    <Panel
      title="Agent & tool graph"
      subtitle="Built from span nesting · click a node to focus it · ⌘/Ctrl + scroll to zoom"
      actions={<GraphLegend />}
      className="h-full"
      bodyClassName="relative"
    >
      <ReactFlowProvider>
        <GraphCanvas />
      </ReactFlowProvider>
    </Panel>
  );
}
