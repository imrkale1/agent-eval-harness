import React from "react";
import { AbsoluteFill, Img, Sequence, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig, Easing } from "remotion";
import race from "./race.json";

export const FPS = 30;
const S = { hook: 225, route: 306, harness: 226, stats: 336, race: 350, table: 245, ui: 217, outro: 210 };
export const TOTAL = S.hook + S.route + S.harness + S.stats + S.race + S.table + S.ui + S.outro;

const C = { bg: "#0b1020", panel: "#151a2e", line: "rgba(255,255,255,0.10)", text: "#f8fafc", mute: "#94a3b8",
  fast: "#14d4b0", strong: "#a78bfa", blue: "#38bdf8", amber: "#fbbf24", red: "#f87171", green: "#34d399" };
const FONT = "Inter, 'Helvetica Neue', Arial, sans-serif";
const MONO = "'SF Mono', Menlo, Consolas, monospace";
const ease = Easing.bezier(0.2, 0.8, 0.2, 1);

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const fadeIO = (f: number, len: number, edge = 12) => interpolate(f, [0, edge, len - edge, len], [0, 1, 1, 0], clamp);
const rise = (f: number, start: number, dur = 18) => ({
  opacity: interpolate(f, [start, start + dur], [0, 1], clamp),
  transform: `translateY(${interpolate(f, [start, start + dur], [24, 0], { ...clamp, easing: ease })}px)`,
});

const Scene: React.FC<{ len: number; children: React.ReactNode }> = ({ len, children }) => {
  const f = useCurrentFrame();
  return <AbsoluteFill style={{ opacity: fadeIO(f, len), fontFamily: FONT, color: C.text }}>{children}</AbsoluteFill>;
};

const Backdrop: React.FC = () => {
  const f = useCurrentFrame();
  const shift = (f * 0.25) % 80;
  return (
    <AbsoluteFill style={{ background: C.bg }}>
      <AbsoluteFill style={{ backgroundImage: `linear-gradient(${C.line} 1px, transparent 1px), linear-gradient(90deg, ${C.line} 1px, transparent 1px)`,
        backgroundSize: "80px 80px", backgroundPosition: `${shift}px ${shift}px`, opacity: 0.35 }} />
      <AbsoluteFill style={{ background: "radial-gradient(ellipse at 50% 35%, rgba(56,189,248,0.10), transparent 60%)" }} />
    </AbsoluteFill>
  );
};

const Title: React.FC<{ children: React.ReactNode; sub?: string }> = ({ children, sub }) => {
  const f = useCurrentFrame();
  return (
    <div style={{ position: "absolute", top: 64, left: 96, right: 96, ...rise(f, 4) }}>
      <div style={{ fontSize: 58, fontWeight: 700, letterSpacing: -1 }}>{children}</div>
      {sub && <div style={{ fontSize: 28, color: C.mute, marginTop: 8 }}>{sub}</div>}
    </div>
  );
};

/* ---------------------------------------------------------------- 1. hook */
const Hook: React.FC = () => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const logo = spring({ frame: f - 4, fps, config: { damping: 14 } });
  return (
    <Scene len={S.hook}>
      <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 36 }}>
        <Img src={staticFile("logo.svg")} style={{ width: 560, transform: `scale(${0.8 + 0.2 * logo})`, opacity: logo }} />
        <div style={{ fontSize: 84, fontWeight: 800, letterSpacing: -2, textAlign: "center", ...rise(f, 30) }}>One model for every step?</div>
        <div style={{ fontSize: 38, color: C.mute, ...rise(f, 62) }}>
          Strong models are <span style={{ color: C.strong }}>slow and costly</span>. Cheap ones <span style={{ color: C.red }}>make mistakes</span>.
        </div>
      </div>
    </Scene>
  );
};

/* ------------------------------------------------------- 2. routing demo */
// Real route sequence from `system:escalate` on the refund_chain task.
const TURNS = [
  { label: "lookup_customer", route: "strong", note: "plan the task" },
  { label: "get_subscription", route: "fast" },
  { label: "check_refund_policy", route: "fast" },
  { label: "calculate_prorated_credit", route: "fast" },
  { label: "issue_credit", route: "fast", err: "429 rate limited" },
  { label: "issue_credit (retry)", route: "strong", note: "escalate after an error" },
  { label: "post_audit_log", route: "fast" },
  { label: "final answer", route: "fast" },
] as const;
const ROUTER = { x: 760, y: 560 };
const TIER = { fast: { x: 1560, y: 400 }, strong: { x: 1560, y: 720 } };
const PER = 30;
const T0 = 28;

const Route: React.FC = () => {
  const f = useCurrentFrame();
  const k = Math.min(TURNS.length - 1, Math.max(0, Math.floor((f - T0) / PER)));
  const local = f - T0 - k * PER;
  const cur = f >= T0 ? TURNS[k] : null;
  const done = TURNS.filter((_, i) => f - T0 >= (i + 1) * PER * 0.75);
  const count = (r: string) => TURNS.filter((t, i) => t.route === r && f - T0 >= i * PER + 20).length;
  const travel = (t: number) => {
    // card -> router -> tier
    const to = TURNS[k].route as "fast" | "strong";
    const p1 = interpolate(t, [0, 10], [0, 1], { ...clamp, easing: ease });
    const p2 = interpolate(t, [10, 22], [0, 1], { ...clamp, easing: ease });
    const x = t < 10 ? 420 + (ROUTER.x - 420) * p1 : ROUTER.x + (TIER[to].x - 60 - ROUTER.x) * p2;
    const y = t < 10 ? 560 + (ROUTER.y - 560) * p1 : ROUTER.y + (TIER[to].y - ROUTER.y) * p2;
    return { x, y, color: to === "fast" ? C.fast : C.strong };
  };
  const pkt = cur ? travel(local) : null;
  const pulse = (r: "fast" | "strong") => (cur && cur.route === r && local >= 22 ? interpolate(local, [22, 30], [1, 0], clamp) : 0);

  return (
    <Scene len={S.route}>
      <Title sub="Strong model to plan and after an error. Fast model for the routine steps.">A router picks the model for every step</Title>
      <svg width={1920} height={1080} style={{ position: "absolute", inset: 0 }}>
        {(["fast", "strong"] as const).map((r) => (
          <path key={r} d={`M${ROUTER.x + 80} ${ROUTER.y} C ${ROUTER.x + 400} ${ROUTER.y}, ${TIER[r].x - 400} ${TIER[r].y}, ${TIER[r].x - 100} ${TIER[r].y}`}
            fill="none" stroke={r === "fast" ? C.fast : C.strong} strokeOpacity={cur?.route === r ? 0.9 : 0.3} strokeWidth={4} strokeDasharray="10 12" />
        ))}
        <path d={`M ${420 + 160} 560 L ${ROUTER.x - 80} ${ROUTER.y}`} stroke={C.blue} strokeOpacity={0.5} strokeWidth={4} strokeDasharray="10 12" fill="none" />
        <circle cx={ROUTER.x} cy={ROUTER.y} r={80} fill="#10162b" stroke={C.blue} strokeWidth={5} />
        <text x={ROUTER.x} y={ROUTER.y + 10} textAnchor="middle" fill={C.text} fontSize={34} fontWeight={700} fontFamily={FONT}>router</text>
        {(["fast", "strong"] as const).map((r) => {
          const col = r === "fast" ? C.fast : C.strong;
          return (
            <g key={r}>
              <circle cx={TIER[r].x} cy={TIER[r].y} r={96 + 22 * pulse(r)} fill="none" stroke={col} strokeWidth={4} opacity={pulse(r)} />
              <circle cx={TIER[r].x} cy={TIER[r].y} r={92} fill="#10162b" stroke={col} strokeWidth={5} />
              <text x={TIER[r].x} y={TIER[r].y - 4} textAnchor="middle" fill={C.text} fontSize={38} fontWeight={700} fontFamily={FONT}>{r}</text>
              <text x={TIER[r].x} y={TIER[r].y + 36} textAnchor="middle" fill={C.mute} fontSize={28} fontFamily={MONO}>{count(r)} {count(r) === 1 ? "turn" : "turns"}</text>
            </g>
          );
        })}
        {pkt && local < 24 && <circle cx={pkt.x} cy={pkt.y} r={14} fill={pkt.color} />}
      </svg>

      {cur && (
        <div style={{ position: "absolute", left: 96, top: 470, width: 420, height: 180, borderRadius: 20, background: C.panel, border: `2px solid ${C.line}`, padding: 24, boxSizing: "border-box", ...rise(local, 0, 8) }}>
          <div style={{ fontFamily: MONO, color: C.mute, fontSize: 22 }}>turn {k + 1} / {TURNS.length}</div>
          <div style={{ fontFamily: MONO, fontSize: 30, fontWeight: 700, marginTop: 8 }}>{cur.label}</div>
          {"err" in cur && <div style={{ color: C.amber, fontSize: 24, marginTop: 8 }}>⚡ {cur.err}</div>}
          {"note" in cur && <div style={{ color: cur.route === "strong" ? C.strong : C.mute, fontSize: 24, marginTop: 8 }}>→ {cur.note}</div>}
        </div>
      )}

      <div style={{ position: "absolute", left: 96, right: 96, bottom: 90, display: "flex", gap: 14, alignItems: "center" }}>
        {TURNS.map((t, i) => {
          const reached = f - T0 >= i * PER + 20;
          const col = t.route === "fast" ? C.fast : C.strong;
          return (
            <div key={i} style={{ width: 54, height: 54, borderRadius: 12, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: MONO, fontWeight: 700, fontSize: 24,
              background: reached ? col : "transparent", color: reached ? "#0b1020" : C.mute, border: `2px solid ${reached ? col : C.line}` }}>{i + 1}</div>
          );
        })}
        <div style={{ marginLeft: 24, fontFamily: MONO, color: C.mute, fontSize: 24 }}>
          {done.length > 0 && `fast ${Math.round((count("fast") / Math.max(1, count("fast") + count("strong"))) * 100)}% · strong ${Math.round((count("strong") / Math.max(1, count("fast") + count("strong"))) * 100)}%`}
        </div>
      </div>
    </Scene>
  );
};

/* ------------------------------------------------------------- 3. harness */
const ARCH = ["Dependency chains", "Schema bloat (78 tools)", "Fault injection", "Parallel fan-out", "Multi-agent handoff", "Ambiguity + guardrails"];
const CHECKS = ["$80.00 credit issued to Jordan", "audit log entry written", "other customer untouched"];

const Harness: React.FC = () => {
  const f = useCurrentFrame();
  return (
    <Scene len={S.harness}>
      <Title sub="Each run happens in a sandboxed world with injected faults.">8 tasks · 6 stress archetypes</Title>
      <div style={{ position: "absolute", left: 96, top: 300, width: 800, display: "flex", flexWrap: "wrap", gap: 18 }}>
        {ARCH.map((a, i) => (
          <div key={a} style={{ padding: "18px 26px", borderRadius: 16, background: C.panel, border: `2px solid ${C.line}`, fontSize: 30, fontWeight: 600, ...rise(f, 16 + i * 8) }}>{a}</div>
        ))}
      </div>
      <div style={{ position: "absolute", right: 96, top: 280, width: 760, padding: 36, borderRadius: 24, background: C.panel, border: `2px solid ${C.line}`, ...rise(f, 40) }}>
        <div style={{ fontSize: 32, fontWeight: 700 }}>Graded on the final world state</div>
        <div style={{ color: C.mute, fontSize: 24, marginTop: 6, marginBottom: 22 }}>not on matching a tool-call script</div>
        {CHECKS.map((c, i) => {
          const p = interpolate(f, [70 + i * 22, 84 + i * 22], [0, 1], clamp);
          return (
            <div key={c} style={{ display: "flex", gap: 16, alignItems: "center", fontSize: 30, margin: "16px 0", opacity: p }}>
              <span style={{ color: C.green, fontSize: 36, fontWeight: 800, transform: `scale(${0.6 + 0.4 * p})` }}>✓</span>
              <span style={{ fontFamily: MONO, fontSize: 28 }}>{c}</span>
            </div>
          );
        })}
      </div>
    </Scene>
  );
};

/* ---------------------------------------------------------------- 4. race */
const NAMES: Record<string, string> = {
  "mock-good": "reference agent: correct",
  "mock-naive": "reference agent: naive",
  "system:escalate:mock-naive:mock-good": "router: escalate on error",
  "system:strong:mock-naive:mock-good": "router: always strong",
  "system:fast:mock-naive:mock-good": "router: always fast",
};
const SHORT: Record<string, string> = {
  "mock-good": "Reference: correct",
  "mock-naive": "Reference: naive",
  "system:escalate:mock-naive:mock-good": "Router: escalate",
  "system:strong:mock-naive:mock-good": "Router: always strong",
  "system:fast:mock-naive:mock-good": "Router: always fast",
};
const NOTE = "Harness validation run with scripted reference agents. Real-model results next.";
const RACE_COL = [C.blue, "#fb923c", C.fast, "#fbbf24", "#f472b6"];
const ROUNDS = race.rounds.length;
const cum = (model: string, r: number) => {
  let p = 0;
  for (let i = 0; i < r; i++) p += (race.rounds[i] as Record<string, number>)[model];
  return r === 0 ? 0 : p / (r * 3);
};
const rankAt = (model: string, r: number) => {
  const vals = race.models.map((m) => ({ m, v: cum(m, r) }));
  vals.sort((a, b) => b.v - a.v || race.models.indexOf(a.m) - race.models.indexOf(b.m));
  return vals.findIndex((x) => x.m === model);
};

const Race: React.FC = () => {
  const f = useCurrentFrame();
  const PERR = 26;
  const p = Math.min(ROUNDS, Math.max(0, (f - 24) / PERR));
  const i = Math.min(ROUNDS - 1, Math.floor(p));
  const t = p >= ROUNDS ? 1 : ease(p - i);
  const r0 = p >= ROUNDS ? ROUNDS : i, r1 = p >= ROUNDS ? ROUNDS : i + 1;
  const task = race.tasks[Math.min(ROUNDS - 1, Math.max(0, Math.ceil(p) - 1))];
  const ROW = 118;
  return (
    <Scene len={S.race}>
      <Title sub={p > 0 ? `Task ${Math.min(ROUNDS, Math.ceil(p))}/${ROUNDS} · ${task.title}` : "Cumulative pass rate as each task is graded"}>Same tasks. Five contestants.</Title>
      <div style={{ position: "absolute", left: 96, right: 96, top: 270 }}>
        {race.models.map((m, mi) => {
          const v0 = cum(m, r0), v1 = cum(m, r1);
          const v = v0 + (v1 - v0) * t;
          const rank = rankAt(m, r0) + (rankAt(m, r1) - rankAt(m, r0)) * t;
          return (
            <div key={m} style={{ position: "absolute", left: 0, right: 0, top: rank * ROW, height: ROW - 20, display: "flex", alignItems: "center", gap: 24 }}>
              <div style={{ width: 560, fontFamily: MONO, fontSize: 25, color: C.text }}>{NAMES[m] ?? m}</div>
              <div style={{ flex: 1, height: 52, background: "rgba(255,255,255,0.06)", borderRadius: 10, overflow: "hidden" }}>
                <div style={{ width: `${Math.max(v * 100, p > 0 ? 0.6 : 0)}%`, height: "100%", background: RACE_COL[mi % RACE_COL.length], borderRadius: 10 }} />
              </div>
              <div style={{ width: 110, textAlign: "right", fontFamily: MONO, fontWeight: 800, fontSize: 38 }}>{p > 0 ? `${Math.round(v * 100)}%` : "–"}</div>
            </div>
          );
        })}
      </div>
      <div style={{ position: "absolute", left: 96, right: 96, bottom: 56, fontSize: 24, color: C.mute, ...rise(f, 20) }}>
        {NOTE}
      </div>
    </Scene>
  );
};

/* --------------------------------------------------------------- stats */
const STATS = [
  { n: 8, label: "tasks", sub: "one per scenario" },
  { n: 6, label: "stress archetypes", sub: "chains to guardrails" },
  { n: 138, label: "tools", sub: "58 are decoys" },
  { n: 50, label: "end-state checks", sub: "graded on world state" },
  { n: 120, label: "graded trials", sub: "5 contestants x 8 tasks x 3" },
  { n: 31, label: "tests passing", sub: "every task must discriminate" },
];

const Stats: React.FC = () => {
  const f = useCurrentFrame();
  return (
    <Scene len={S.stats}>
      <Title sub="What the harness covers today">By the numbers</Title>
      <div style={{ position: "absolute", left: 96, right: 96, top: 290, display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 28 }}>
        {STATS.map((st, i) => {
          const start = 14 + i * 9;
          const v = Math.round(interpolate(f, [start, start + 36], [0, st.n], { ...clamp, easing: ease }));
          return (
            <div key={st.label} style={{ padding: "34px 36px", borderRadius: 22, background: C.panel, border: `2px solid ${C.line}`, ...rise(f, start, 14) }}>
              <div style={{ fontSize: 96, fontWeight: 800, letterSpacing: -2, fontFamily: MONO, color: C.blue }}>{v}</div>
              <div style={{ fontSize: 34, fontWeight: 700, marginTop: 4 }}>{st.label}</div>
              <div style={{ fontSize: 24, color: C.mute, marginTop: 6 }}>{st.sub}</div>
            </div>
          );
        })}
      </div>
    </Scene>
  );
};

/* --------------------------------------------------------------- table */
const pct = (v: number | null | undefined) => (v === null || v === undefined ? "–" : `${Math.round(v * 100)}%`);
const TABLE = [
  { m: "mock-good", p1: 1.0, pk: 1.0, eff: 0.932, rec: 1.0 },
  { m: "system:strong:mock-naive:mock-good", p1: 1.0, pk: 1.0, eff: 0.932, rec: 1.0 },
  { m: "system:escalate:mock-naive:mock-good", p1: 0.375, pk: 0.375, eff: 0.744, rec: 0.533 },
  { m: "mock-naive", p1: 0.0, pk: 0.0, eff: null, rec: 0.0 },
  { m: "system:fast:mock-naive:mock-good", p1: 0.0, pk: 0.0, eff: null, rec: 0.0 },
];
const Table: React.FC = () => {
  const f = useCurrentFrame();
  const cols = [["pass@1", 170], ["pass^3", 170], ["step efficiency", 250], ["fault recovery", 250]] as const;
  return (
    <Scene len={S.table}>
      <Title sub="8 tasks x 3 trials each, graded on the final world state">The leaderboard</Title>
      <div style={{ position: "absolute", left: 96, right: 96, top: 270, borderRadius: 22, background: C.panel, border: `2px solid ${C.line}`, padding: "20px 32px", ...rise(f, 8) }}>
        <div style={{ display: "flex", alignItems: "center", padding: "10px 0 16px", color: C.mute, fontSize: 24, fontFamily: MONO, borderBottom: `2px solid ${C.line}` }}>
          <div style={{ flex: 1 }}>contestant</div>
          {cols.map(([c, w]) => <div key={c} style={{ width: w, textAlign: "right" }}>{c}</div>)}
        </div>
        {TABLE.map((r, i) => {
          const o = interpolate(f, [24 + i * 12, 38 + i * 12], [0, 1], clamp);
          const col = r.pk >= 0.99 ? C.green : r.pk > 0 ? C.amber : C.red;
          return (
            <div key={r.m} style={{ display: "flex", alignItems: "center", padding: "20px 0", fontSize: 32, borderBottom: i < TABLE.length - 1 ? `1px solid ${C.line}` : "none", opacity: o }}>
              <div style={{ flex: 1, display: "flex", alignItems: "center", gap: 18 }}>
                <span style={{ width: 16, height: 16, borderRadius: 8, background: col }} />
                <span style={{ fontFamily: MONO, fontSize: 30 }}>{SHORT[r.m]}</span>
              </div>
              <div style={{ width: 170, textAlign: "right", fontFamily: MONO, fontWeight: 800 }}>{pct(r.p1)}</div>
              <div style={{ width: 170, textAlign: "right", fontFamily: MONO, fontWeight: 800 }}>{pct(r.pk)}</div>
              <div style={{ width: 250, textAlign: "right", fontFamily: MONO }}>{pct(r.eff)}</div>
              <div style={{ width: 250, textAlign: "right", fontFamily: MONO }}>{pct(r.rec)}</div>
            </div>
          );
        })}
      </div>
      <div style={{ position: "absolute", left: 96, right: 96, top: 800, fontSize: 32, ...rise(f, 90) }}>
        <span style={{ color: C.strong, fontWeight: 700 }}>Escalate</span> sent <b>35%</b> of turns to the strong model and <b>65%</b> to the fast one.
      </div>
      <div style={{ position: "absolute", left: 96, right: 96, bottom: 56, fontSize: 24, color: C.mute, ...rise(f, 20) }}>{NOTE}</div>
    </Scene>
  );
};

/* ------------------------------------------------------------ 5. dashboard */
const Frame: React.FC<{ src: string; width: number; height: number; scroll: number; style?: React.CSSProperties }> = ({ src, width, height, scroll, style }) => (
  <div style={{ width, height, borderRadius: 20, overflow: "hidden", border: `2px solid ${C.line}`, boxShadow: "0 30px 80px rgba(0,0,0,0.5)", position: "absolute", ...style }}>
    <Img src={staticFile(src)} style={{ width: "100%", transform: `translateY(${-scroll}px)` }} />
  </div>
);

const UI: React.FC = () => {
  const f = useCurrentFrame();
  const scroll = interpolate(f, [20, 120], [0, 430], { ...clamp, easing: ease });
  const swap = interpolate(f, [112, 128], [0, 1], clamp);
  return (
    <Scene len={S.ui}>
      <Title sub="Replay every turn, tool call and injected fault. Compare contestants.">A dashboard that shows what happened</Title>
      <div style={{ opacity: 1 - swap }}>
        <Frame src="replay.png" width={1500} height={760} scroll={scroll} style={{ left: 210, top: 270 }} />
      </div>
      <div style={{ opacity: swap }}>
        <Frame src="overview.png" width={1500} height={760} scroll={interpolate(f, [128, 175], [0, 40], clamp)} style={{ left: 210, top: 270 }} />
      </div>
      <div style={{ position: "absolute", left: 210, bottom: 10, fontSize: 22, color: C.mute }}>{NOTE}</div>
    </Scene>
  );
};

/* ---------------------------------------------------------------- 6. outro */
const Outro: React.FC = () => {
  const f = useCurrentFrame();
  return (
    <Scene len={S.outro}>
      <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 28 }}>
        <Img src={staticFile("logo.svg")} style={{ width: 460, ...rise(f, 4) }} />
        <div style={{ fontSize: 56, fontWeight: 800, letterSpacing: -1, ...rise(f, 20) }}>Benchmark the system, not just the model</div>
        <div style={{ fontSize: 32, color: C.mute, textAlign: "center", lineHeight: 1.4, ...rise(f, 38) }}>
          Next: real runs on Claude, Ergo, GPT and open-weight models,<br />with JEV and small-LLM decision nodes as routers.
        </div>
        <div style={{ fontFamily: MONO, fontSize: 34, color: C.blue, marginTop: 12, ...rise(f, 58) }}>github.com/imrkale1/agent-eval-harness</div>
      </div>
    </Scene>
  );
};

/* -------------------------------------------------------------------- all */
export const Launch: React.FC = () => {
  let at = 0;
  const seq = (len: number, node: React.ReactNode, key: string) => {
    const el = <Sequence key={key} from={at} durationInFrames={len}>{node}</Sequence>;
    at += len;
    return el;
  };
  return (
    <AbsoluteFill>
      <Backdrop />
      {seq(S.hook, <Hook />, "hook")}
      {seq(S.route, <Route />, "route")}
      {seq(S.harness, <Harness />, "harness")}
      {seq(S.stats, <Stats />, "stats")}
      {seq(S.race, <Race />, "race")}
      {seq(S.table, <Table />, "table")}
      {seq(S.ui, <UI />, "ui")}
      {seq(S.outro, <Outro />, "outro")}
    </AbsoluteFill>
  );
};
