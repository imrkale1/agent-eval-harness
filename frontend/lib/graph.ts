/**
 * Agent & tool graph model, derived from span nesting:
 *
 *   agent ──turn N──▶ tool                       (one node per tool call)
 *   agent ──turn N──▶ [fan-out ×k] ──▶ tool…     (parallel calls in one turn)
 *   agent ──delegate · turn N──▶ worker agent    (agent span nested under a tool span)
 *
 * The layout is computed from the *full* event list so nodes don't jump while
 * scrubbing; status is overlaid separately from events.slice(0, cursor).
 */
import dagre from "@dagrejs/dagre";
import type { SpanNode, SpanTree } from "./trace";

export type GraphNodeKind = "agent" | "tool" | "fanout";
export type GraphEdgeKind = "call" | "fanout" | "handoff";

export interface GraphNodeModel {
  id: string;
  kind: GraphNodeKind;
  /** Span that drives this node's status (agent span / tool span / llm span for fan-out). */
  spanId: string;
  /** For worker agents: the delegate tool span that spawned it. */
  viaSpanId?: string;
  turn?: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface GraphEdgeModel {
  id: string;
  kind: GraphEdgeKind;
  source: string;
  target: string;
  /** Span whose status colors the edge (tool span, or the delegate span for handoffs). */
  spanId: string;
  turn?: number;
}

export interface GraphLayout {
  nodes: GraphNodeModel[];
  edges: GraphEdgeModel[];
}

export const NODE_SIZE: Record<GraphNodeKind, { width: number; height: number }> = {
  agent: { width: 260, height: 96 },
  tool: { width: 224, height: 70 },
  fanout: { width: 132, height: 40 },
};

function turnOf(llm: SpanNode): number | undefined {
  const t = llm.startAttrs.turn;
  if (typeof t === "number") return t;
  const m = /turn\s+(\d+)/.exec(llm.name);
  return m ? Number(m[1]) : undefined;
}

export function buildGraphLayout(tree: SpanTree): GraphLayout {
  const nodes: Omit<GraphNodeModel, "x" | "y">[] = [];
  const edges: GraphEdgeModel[] = [];

  const addNode = (n: Omit<GraphNodeModel, "x" | "y" | "width" | "height">) => {
    nodes.push({ ...n, ...NODE_SIZE[n.kind] });
  };

  const visitAgent = (agent: SpanNode, viaSpanId?: string) => {
    addNode({ id: agent.id, kind: "agent", spanId: agent.id, viaSpanId });

    for (const llm of agent.children) {
      if (llm.kind !== "llm") continue;
      const turn = turnOf(llm);
      const tools = llm.children.filter((c) => c.kind === "tool");
      const isFan = tools.length > 1 && tools.some((t) => t.startAttrs.parallel === true);
      let source = agent.id;
      if (isFan) {
        const hub = `fan-${llm.id}`;
        addNode({ id: hub, kind: "fanout", spanId: llm.id, turn });
        edges.push({ id: `e-${agent.id}-${hub}`, kind: "call", source: agent.id, target: hub, spanId: llm.id, turn });
        source = hub;
      }
      for (const tool of tools) {
        const workers = tool.children.filter((c) => c.kind === "agent");
        if (workers.length > 0) {
          // The delegate call collapses into orchestrator → worker edges.
          for (const w of workers) {
            edges.push({ id: `e-${source}-${w.id}`, kind: "handoff", source, target: w.id, spanId: tool.id, turn });
            visitAgent(w, tool.id);
          }
        } else {
          addNode({ id: tool.id, kind: "tool", spanId: tool.id, turn });
          edges.push({
            id: `e-${source}-${tool.id}`,
            kind: isFan ? "fanout" : "call",
            source,
            target: tool.id,
            spanId: tool.id,
            turn,
          });
        }
      }
    }
  };

  for (const root of tree.roots) {
    if (root.kind === "agent") visitAgent(root);
  }

  const g = new dagre.graphlib.Graph();
  g.setGraph({ rankdir: "LR", nodesep: 16, ranksep: 64, marginx: 16, marginy: 16 });
  g.setDefaultEdgeLabel(() => ({}));
  for (const n of nodes) g.setNode(n.id, { width: n.width, height: n.height });
  for (const e of edges) g.setEdge(e.source, e.target);
  dagre.layout(g);

  const placed: GraphNodeModel[] = nodes.map((n) => {
    const p = g.node(n.id);
    return { ...n, x: (p?.x ?? 0) - n.width / 2, y: (p?.y ?? 0) - n.height / 2 };
  });

  // Dagre doesn't preserve sibling order. Re-stack the leaf children of each
  // source top-to-bottom in call order (leaves only, so subtrees stay intact).
  const byId = new Map(placed.map((n) => [n.id, n]));
  const hasOut = new Set(edges.map((e) => e.source));
  const index = new Map(nodes.map((n, i) => [n.id, i]));
  const leavesBySource = new Map<string, GraphNodeModel[]>();
  for (const e of edges) {
    const t = byId.get(e.target);
    if (!t || hasOut.has(t.id)) continue;
    const list = leavesBySource.get(e.source) ?? [];
    list.push(t);
    leavesBySource.set(e.source, list);
  }
  for (const leaves of leavesBySource.values()) {
    if (leaves.length < 2) continue;
    const slots = leaves.map((l) => l.y).sort((a, b) => a - b);
    leaves.sort((a, b) => (index.get(a.id) ?? 0) - (index.get(b.id) ?? 0));
    leaves.forEach((l, i) => (l.y = slots[i]));
  }

  return { nodes: placed, edges };
}
