import React from "react";
import { AbsoluteFill, Img, Sequence, staticFile, useCurrentFrame } from "remotion";
import race from "./race.json";
import { BACK, C, Card, Ci, Ctx, FONT, G, INO, L, OUT, Paper, PaperDefs, Pg, R, Robot, T, Logo, pop, bounce, rnd, starPts } from "./Paper";

// Scene lengths: identical to Launch.tsx (narration is timed to them).
const S = { hook: 225, route: 306, harness: 226, stats: 336, race: 350, table: 245, ui: 217, outro: 210 };
export const LP_TOTAL = S.hook + S.route + S.harness + S.stats + S.race + S.table + S.ui + S.outro;

const NOTE = "Harness validation run with scripted reference agents. Real-model results next.";

/* ---------------------------------------------------------------- helpers */
const Scene: React.FC<{ under?: (t: number) => React.ReactNode; children: (t: number) => React.ReactNode }> = ({ under, children }) => {
  const f = useCurrentFrame();
  const step = Math.floor(f / 2.5);
  const t = step * 2.5;
  return (
    <Ctx.Provider value={{ t, step }}>
      <AbsoluteFill>
        {under && under(t)}
        <svg width={1920} height={1080} viewBox="0 0 1920 1080" style={{ position: "absolute", inset: 0 }}>{children(t)}</svg>
      </AbsoluteFill>
    </Ctx.Provider>
  );
};

const Ribbon: React.FC<{ t: number; text: string; sub?: string; w?: number; subW?: number }> = ({ t, text, sub, w = 1000, subW = 1400 }) => {
  const p = pop(t, 1, 6);
  const p2 = pop(t, 9, 6);
  return (
    <>
      <Paper x={960} y={84} sx={0.6 + 0.4 * p} s={0.8 + 0.2 * p} wob={0.5} seed={300}>
        <R w={w} h={96} r={14} fill={C.mustard} />
        <T size={52} y={2}>{text}</T>
      </Paper>
      {sub && (
        <Paper x={960} y={172} sx={0.6 + 0.4 * p2} s={0.8 + 0.2 * p2} wob={0.5} seed={301}>
          <R w={subW} h={54} r={12} fill={C.cream} />
          <T size={30} y={2} weight={700}>{sub}</T>
        </Paper>
      )}
    </>
  );
};

const Caption: React.FC<{ t: number }> = ({ t }) => (
  <Paper x={960} y={1030} s={0.7 + 0.3 * pop(t, 6, 6)} wob={0.4} seed={310}>
    <R w={1500} h={54} r={12} fill={C.cream} />
    <T size={30} y={2} weight={700}>{NOTE}</T>
  </Paper>
);

const FastBot: React.FC<{ x: number; y: number; s?: number; t: number; err?: boolean; okS?: number; by?: number; pulse?: number; count?: number }> = ({ x, y, s = 1, t, err, okS = 0, by = 0, pulse = 0, count }) => (
  <G x={x} y={y + by} s={s * (1 + 0.06 * pulse)}>
    {[-34, 0, 34].map((yy, i) => (
      <Paper key={i} x={-150 - (Math.floor(t / 2.5) % 3) * 10} y={yy} seed={80 + i}><R w={50 - i * 8} h={8} r={4} fill={C.cream} /></Paper>
    ))}
    <Paper seed={83}>
      <R w={210} h={180} r={36} fill={C.sage} />
      {[-40, 40].map((ex) => (<g key={ex}><Ci r={20} fill={C.cream} cx={ex} cy={-36} /><Ci r={8} fill={C.brown} cx={ex + 4} cy={-36} stroke="none" /></g>))}
      <path d={err ? "M-24 -4 q24 -14 48 0" : "M-26 -8 q26 22 52 0"} fill="none" stroke={C.brown} strokeWidth={7} strokeLinecap="round" filter="url(#roughSm)" />
      <Pg d="M4 18 L-20 62 L-2 62 L-12 92 L24 46 L4 46 L16 18 Z" fill={C.mustard} transform="translate(0 -4) scale(0.8)" />
    </Paper>
    <Paper y={125} seed={84}><R w={150} h={48} r={10} fill={C.cream} /><T size={32}>FAST</T></Paper>
    {count !== undefined && <Paper y={178} seed={86}><R w={150} h={40} r={10} fill={C.cream} /><T size={26} weight={700}>{count} {count === 1 ? "turn" : "turns"}</T></Paper>}
    {okS > 0.01 && <Paper x={96} y={-82} s={okS} seed={85}><Ci r={26} fill={C.sage} stroke={C.cream} /><polyline points="-12,0 -3,10 13,-9" fill="none" stroke={C.cream} strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" /></Paper>}
  </G>
);

const StrongBot: React.FC<{ x: number; y: number; s?: number; by?: number; flex?: number; pulse?: number; count?: number }> = ({ x, y, s = 1, by = 0, flex = 0, pulse = 0, count }) => (
  <G x={x} y={y + by} s={s * (1 + 0.05 * pulse)}>
    <Paper x={-205} y={-40} rot={20 + flex} seed={90}><R w={78} h={170} r={30} fill="#6f4568" cy={60} /><Ci r={46} fill={C.plum} cy={150} /></Paper>
    <Paper x={205} y={-40} rot={-20 - flex} seed={91}><R w={78} h={170} r={30} fill="#6f4568" cy={60} /><Ci r={46} fill={C.plum} cy={150} /></Paper>
    <Paper seed={92}>
      <R w={330} h={290} r={54} fill={C.plum} />
      {[-62, 62].map((ex) => (<g key={ex}><Ci r={29} fill={C.cream} cx={ex} cy={-52} /><Ci r={11} fill={C.brown} cx={ex} cy={-48} stroke="none" /></g>))}
      <line x1={-100} y1={-104} x2={-30} y2={-86} stroke={C.brown} strokeWidth={13} strokeLinecap="round" filter="url(#roughSm)" />
      <line x1={100} y1={-104} x2={30} y2={-86} stroke={C.brown} strokeWidth={13} strokeLinecap="round" filter="url(#roughSm)" />
      <R w={110} h={44} r={14} fill={C.cream} cy={-6} />
      <g transform="translate(0 84)"><Pg d={`M${starPts(54, 24).split(" ").join(" L")} Z`} fill={C.mustard} /></g>
    </Paper>
    <Paper y={190} seed={93}><R w={210} h={58} r={12} fill={C.cream} /><T size={40}>STRONG</T></Paper>
    {count !== undefined && <Paper y={252} seed={94}><R w={170} h={42} r={10} fill={C.cream} /><T size={27} weight={700}>{count} {count === 1 ? "turn" : "turns"}</T></Paper>}
  </G>
);

const RouterBot: React.FC<{ x: number; y: number; t: number; look: [number, number]; tilt?: number; s?: number }> = ({ x, y, t, look, tilt = 0, s = 1 }) => (
  <G x={x} y={y + Math.sin(t * 0.3) * 3} s={s} rot={tilt}>
    <Paper x={-60} y={112} seed={71}><R w={50} h={36} r={8} fill={C.brown} /></Paper>
    <Paper x={60} y={112} seed={72}><R w={50} h={36} r={8} fill={C.brown} /></Paper>
    <Paper y={-130} seed={73}>
      <R w={6} h={50} r={3} fill={C.brown} stroke="none" cy={5} />
      <Ci r={15} fill={C.mustard} cy={-26} />
      {[26, 44].map((rr) => (<Pg key={rr} d={`M${-rr} ${-26 - rr * 0.35} A${rr} ${rr} 0 0 1 ${rr} ${-26 - rr * 0.35}`} fill="none" stroke={C.brown} strokeWidth={5} strokeLinecap="round" opacity={0.7 + 0.3 * Math.sin(t * 0.6 - rr)} />))}
    </Paper>
    <Paper seed={74}>
      <R w={250} h={200} r={44} fill={C.teal} />
      <R w={190} h={80} r={30} fill="#2f666d" cy={-18} stroke="none" />
      {[-48, 48].map((ex) => (<g key={ex}><Ci r={25} fill={C.cream} cx={ex} cy={-18} /><Ci r={10} fill={C.brown} cx={ex + look[0]} cy={-18 + look[1]} stroke="none" /></g>))}
      <path d="M-34 38 q34 28 68 0" fill="none" stroke={C.cream} strokeWidth={8} strokeLinecap="round" filter="url(#roughSm)" />
    </Paper>
    <Paper y={150} seed={75}><R w={170} h={50} r={10} fill={C.cream} /><T size={32}>ROUTER</T></Paper>
  </G>
);

const Stamp: React.FC<{ s: number }> = ({ s }) => (
  <G x={72} y={-30} rot={-14} s={0.78 * s}>
    <Ci r={50} fill="none" stroke={C.red} strokeWidth={8} />
    <Ci r={40} fill="none" stroke={C.red} strokeWidth={3} />
    <T size={46} fill={C.red}>429</T>
  </G>
);

/* --------------------------------------------------------------- 1. hook */
const Hook: React.FC = () => (
  <Scene>
    {(t) => {
      const p = pop(t, 2, 12);
      const prog = L(t, 20, 200, 0.2, 1);
      return (
        <>
          <Paper x={640} y={440} rot={-1.8 * p} s={0.4 + 0.6 * p} wob={0.4} seed={600}>
            <R w={1020} h={600} r={34} fill={C.cream} />
            <R w={960} h={540} r={24} fill="none" stroke={C.terra} strokeWidth={6} strokeDasharray="20 14" />
          </Paper>
          <G x={640} y={440} rot={-1.8 * p} s={0.4 + 0.6 * p}>
            <G x={-60} y={-185} s={0.62 * pop(t, 14, 8)}><Logo /></G>
            <Paper y={-50} wob={0.4} seed={601} s={pop(t, 20, 8)}><T size={108} weight={900}>One model for</T></Paper>
            <Paper y={80} wob={0.4} seed={602} s={pop(t, 28, 8)}><T size={108} weight={900} fill={C.terra}>every step?</T></Paper>
            <Paper y={190} wob={0.4} seed={603} s={pop(t, 36, 8)}><R w={600} h={60} r={12} fill={C.mustard} /><T size={34}>Agent Eval Harness</T></Paper>
          </G>
          <Paper x={560} y={885} rot={-2} s={pop(t, 62, 9)} seed={620}><R w={500} h={86} r={16} fill={C.plum} /><T size={48} fill={C.cream}>Strong is slow.</T></Paper>
          <Paper x={1250} y={885} rot={1.5} s={pop(t, 92, 9)} seed={621}><R w={690} h={86} r={16} fill={C.terra} /><T size={48} fill={C.cream}>Cheap makes mistakes.</T></Paper>
          <Robot t={t} prog={prog} x={1480} y={450} s={(0.55 + 0.45 * pop(t, 6, 10)) * 0.92} />
          <Paper x={1480} y={780} s={pop(t, 62, 9)} seed={622}><R w={260} h={52} r={12} fill={C.cream} /><T size={30}>strong + slow</T></Paper>
        </>
      );
    }}
  </Scene>
);

/* -------------------------------------------------------------- 2. route */
const TURNS = [
  { label: "lookup_customer", route: "strong", note: "plan the task" },
  { label: "get_subscription", route: "fast" },
  { label: "check_refund_policy", route: "fast" },
  { label: "calculate_prorated_credit", route: "fast" },
  { label: "issue_credit", route: "fast", err: "429 rate limited" },
  { label: "issue_credit (retry)", route: "strong", note: "escalate after an error" },
  { label: "post_audit_log", route: "fast" },
  { label: "final answer", route: "fast" },
] as { label: string; route: "fast" | "strong"; err?: string; note?: string }[];
const RT = { x: 880, y: 560 };
const TIER = { fast: { x: 1560, y: 360 }, strong: { x: 1560, y: 730 } };
const PER = 30;
const T0 = 28;

const Route: React.FC = () => (
  <Scene>
    {(t) => {
      const k = Math.min(TURNS.length - 1, Math.max(0, Math.floor((t - T0) / PER)));
      const local = t - T0 - k * PER;
      const started = t >= T0;
      const cur = TURNS[k];
      const count = (r: string) => TURNS.filter((tt, i) => tt.route === r && t - T0 >= i * PER + 20).length;
      const nf = count("fast"), ns = count("strong");

      // flying card position
      const to = cur.route;
      const fastPos: [number, number] = [TIER.fast.x - 150, TIER.fast.y + 20];
      const strongPos: [number, number] = [TIER.strong.x - 150, TIER.strong.y - 20];
      const endPos = to === "fast" ? fastPos : strongPos;
      let cx: number, cy: number, sxc = 1, back = false, stamp = 0, co = 1, cs = 1;
      if (k === 5) {
        const fl = L(local, 0, 8, 0, 1);
        sxc = Math.max(0.03, Math.abs(Math.cos(fl * Math.PI)));
        back = fl > 0.5;
        const p = L(local, 8, 22, 0, 1, INO);
        cx = fastPos[0] + (strongPos[0] - fastPos[0]) * p;
        cy = fastPos[1] + (strongPos[1] - fastPos[1]) * p - Math.sin(p * Math.PI) * 30;
        cs = 1 + 0.1 * Math.sin(fl * Math.PI);
        co = local < 24 ? 1 : L(local, 24, 30, 1, 0);
      } else {
        const p1 = L(local, 0, 10, 0, 1, INO), p2 = L(local, 10, 22, 0, 1, INO);
        if (local < 10) { cx = 520 + (RT.x - 520) * p1; cy = 560 + (RT.y - 560) * p1; }
        else { cx = RT.x + (endPos[0] - RT.x) * p2; cy = RT.y + (endPos[1] - RT.y) * p2 - Math.sin(p2 * Math.PI) * 50; }
        if (k === 4) stamp = L(local, 22, 27, 2.6, 1, OUT);
        co = k === 4 || local < 24 ? 1 : L(local, 24, 30, 1, 0);
        if (k !== 4 && local >= 22) cs = L(local, 22, 30, 1, 0.4);
      }
      const showCard = started && (k !== 7 || local < 30) && (t < T0 + TURNS.length * PER);
      const look: [number, number] = !started ? [0, 0] : [8, cur.route === "fast" ? -8 : 8];
      const tilt = !started ? 0 : cur.route === "fast" ? -4 : 4;
      const arrive = (r: string) => (started && cur.route === r && local >= 22 && local < 30 ? Math.sin(((local - 22) / 8) * Math.PI) : 0);
      const err = k === 4 && local >= 22 || (k === 5 && local < 14);
      const dispK = started ? k : 0;
      const showDone = t >= T0 + TURNS.length * PER;
      const total = nf + ns;

      return (
        <>
          <Ribbon t={t} text="A router picks the model for every step" sub="Strong model to plan and after an error. Fast model for the routine steps." w={1280} subW={1500} />
          {/* routes */}
          <g filter="url(#shadow)">
            {(["fast", "strong"] as const).map((r) => (
              <path key={r} d={`M${RT.x + 130} ${RT.y - 20} C ${RT.x + 400} ${RT.y - 20}, ${TIER[r].x - 560} ${TIER[r].y}, ${TIER[r].x - 200} ${TIER[r].y + (r === "fast" ? 30 : -30)}`}
                fill="none" stroke={C.cream} strokeOpacity={started && cur.route === r ? 1 : 0.55} strokeWidth={14} strokeLinecap="round" strokeDasharray="30 20" strokeDashoffset={-t * 2} filter="url(#rough)" />
            ))}
          </g>
          <Paper x={330} y={560} rot={-1.5} s={pop(t, 4, 8)} seed={700}>
            <R w={470} h={290} r={20} fill={C.cream} />
            <R w={26} h={250} r={4} fill={started && cur.route === "strong" ? C.plum : C.sage} cx={-200} />
          </Paper>
          {started && (
            <G x={330} y={560} rot={-1.5}>
              <T size={30} x={-170} y={-100} anchor="start" weight={700}>turn {dispK + 1} / {TURNS.length}</T>
              <T size={cur.label.length > 22 ? 34 : 40} x={-170} y={-40} anchor="start">{cur.label}</T>
              {cur.err && <T size={32} x={-170} y={30} anchor="start" fill={C.red}>{cur.err}</T>}
              {cur.note && <T size={30} x={-170} y={cur.err ? 78 : 40} anchor="start" fill={cur.route === "strong" ? C.plum : C.brown} weight={700}>{"-> " + cur.note}</T>}
            </G>
          )}
          <RouterBot x={RT.x} y={RT.y} t={t} look={look} tilt={tilt} s={0.8 + 0.2 * pop(t, 6, 8)} />
          <FastBot x={TIER.fast.x} y={TIER.fast.y} t={t} err={err} okS={started && cur.route === "fast" && k !== 4 ? pop(t, T0 + k * PER + 22, 5) * (local < 30 ? 1 : 0) : 0}
            by={bounce(t, T0 + k * PER + 22, 8, 16) * (cur.route === "fast" ? 1 : 0)} pulse={arrive("fast")} count={nf} s={0.95 * (0.6 + 0.4 * pop(t, 2, 8))} />
          <StrongBot x={TIER.strong.x} y={TIER.strong.y} s={0.8 * (0.6 + 0.4 * pop(t, 4, 8))} by={bounce(t, T0 + k * PER + 22, 8, 16) * (cur.route === "strong" ? 1 : 0)}
            flex={cur.route === "strong" && local >= 22 ? 10 : 0} pulse={arrive("strong")} count={ns} />
          {started && cur.route === "strong" && k === 5 && local >= 4 && (
            <Paper x={1230} y={560} rot={-6} s={pop(t, T0 + k * PER + 4, 6)} seed={440}><R w={210} h={52} r={10} fill={C.cream} /><T size={32} fill={C.red}>escalate!</T></Paper>
          )}
          {showCard && (
            <Card label={`#${dispK + 1}`} tab={to === "fast" ? C.sage : C.plum} x={cx} y={cy} sx={sxc} s={cs} o={co} back={back} seed={430} rot={k === 5 ? 0 : -3}>
              {stamp > 0 && !back && <Stamp s={stamp} />}
            </Card>
          )}
          {/* chips */}
          {TURNS.map((tt, i) => {
            const reached = t - T0 >= i * PER + 20;
            const col = tt.route === "fast" ? C.sage : C.plum;
            return (
              <Paper key={i} x={130 + i * 78} y={975} seed={800 + i} s={0.9 + 0.1 * pop(t, T0 + i * PER + 20, 5)}>
                <R w={62} h={62} r={12} fill={reached ? col : C.cream} />
                <T size={34} fill={reached ? C.cream : C.brown}>{i + 1}</T>
              </Paper>
            );
          })}
          {total > 0 && (
            <Paper x={1000} y={975} seed={820}><R w={440} h={58} r={12} fill={C.cream} />
              <T size={32} weight={700}>{`fast ${Math.round((nf / total) * 100)}% · strong ${Math.round((ns / total) * 100)}%`}</T>
            </Paper>
          )}
          {showDone && null}
        </>
      );
    }}
  </Scene>
);

/* ------------------------------------------------------------ 3. harness */
const ARCH = ["Dependency chains", "Schema bloat (78 tools)", "Fault injection", "Parallel fan-out", "Multi-agent handoff", "Ambiguity + guardrails"];
const CHECKS = ["$80.00 credit issued to Jordan", "audit log entry written", "other customer untouched"];
const ARCH_COL = [C.teal, C.terra, C.plum, C.sage, C.mustard, C.teal];

const Harness: React.FC = () => (
  <Scene>
    {(t) => (
      <>
        <Ribbon t={t} text="8 tasks · 6 stress archetypes" sub="Each run happens in a sandboxed world with injected faults." w={1000} subW={1250} />
        {ARCH.map((a, i) => {
          const col = i % 2, row = Math.floor(i / 2);
          const p = pop(t, 16 + i * 8, 8);
          return (
            <Paper key={a} x={290 + col * 470} y={380 + row * 170} rot={(i % 3 - 1) * 2} s={p} seed={900 + i}>
              <R w={450} h={120} r={18} fill={ARCH_COL[i]} />
              <T size={i === 1 ? 33 : 38} fill={ARCH_COL[i] === C.mustard ? C.brown : C.cream}>{a}</T>
            </Paper>
          );
        })}
        <Paper x={1440} y={640 + L(t, 40, 54, 800, 0, OUT)} rot={0.8} wob={0.4} seed={500}>
          <R w={820} h={760} r={28} fill={C.board} />
          <R w={740} h={690} r={14} fill={C.cream} cy={10} />
          <R w={210} h={64} r={14} fill={C.silver} cy={-385} />
          <Ci r={11} fill={C.board} cy={-385} stroke="none" />
          <T size={38} y={-290} fill={C.terra}>Graded on the final world state</T>
          <T size={28} y={-244} weight={700}>not on matching a tool-call script</T>
        </Paper>
        {CHECKS.map((c, i) => {
          const start = 70 + i * 22;
          const p = pop(t, start, 7);
          if (p <= 0.01) return null;
          const draw = L(t, start + 3, start + 10, 70, 0);
          return (
            <Paper key={c} x={1440 + (1 - Math.min(p, 1)) * 140} y={520 + i * 140} s={0.6 + 0.4 * p} rot={(i - 1) * 1.2} seed={950 + i}>
              <R w={680} h={106} r={18} fill="#fff4da" />
              <Ci r={34} fill={C.sage} cx={-285} />
              <polyline points="-304,2 -292,15 -266,-12" fill="none" stroke={C.cream} strokeWidth={10} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={70} strokeDashoffset={draw} filter="url(#roughSm)" />
              <T size={32} x={-235} anchor="start">{c}</T>
            </Paper>
          );
        })}
      </>
    )}
  </Scene>
);

/* ---------------------------------------------------------------- 4. stats */
const STATS = [
  { n: 8, label: "tasks", sub: "one per scenario", col: C.teal },
  { n: 6, label: "stress archetypes", sub: "chains to guardrails", col: C.terra },
  { n: 138, label: "tools", sub: "58 are decoys", col: C.plum },
  { n: 50, label: "end-state checks", sub: "graded on world state", col: C.sage },
  { n: 120, label: "graded trials", sub: "5 contestants x 8 tasks x 3", col: C.mustardD },
  { n: 31, label: "tests passing", sub: "every task must discriminate", col: C.teal },
];
const Stats: React.FC = () => (
  <Scene>
    {(t) => (
      <>
        <Ribbon t={t} text="By the numbers" sub="What the harness covers today" w={800} subW={820} />
        {STATS.map((st, i) => {
          const start = 14 + i * 9;
          const v = Math.round(L(t, start, start + 36, 0, st.n, OUT));
          const p = pop(t, start, 9);
          const col = i % 3, row = Math.floor(i / 3);
          return (
            <Paper key={st.label} x={400 + col * 560} y={470 + row * 350} rot={((i * 7) % 5 - 2) * 0.9} s={p} seed={1000 + i}>
              <R w={520} h={310} r={24} fill={C.cream} />
              <R w={520} h={46} r={20} fill={st.col} cy={-132} stroke="none" />
              <T size={140} y={-26} weight={900} fill={st.col === C.mustardD ? C.brown : st.col}>{v}</T>
              <T size={42} y={78}>{st.label}</T>
              <T size={27} y={122} weight={700} fill="#7a5a3a">{st.sub}</T>
            </Paper>
          );
        })}
      </>
    )}
  </Scene>
);

/* ----------------------------------------------------------------- 5. race */
const SHORT: Record<string, string> = {
  "mock-good": "Reference: correct",
  "mock-naive": "Reference: naive",
  "system:escalate:mock-naive:mock-good": "Router: escalate",
  "system:strong:mock-naive:mock-good": "Router: always strong",
  "system:fast:mock-naive:mock-good": "Router: always fast",
};
const RACE_COL = [C.teal, C.terra, C.sage, C.mustard, C.plum];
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
const Race: React.FC = () => (
  <Scene>
    {(t) => {
      const PERR = 26;
      const p = Math.min(ROUNDS, Math.max(0, (t - 24) / PERR));
      const i = Math.min(ROUNDS - 1, Math.floor(p));
      const e = p >= ROUNDS ? 1 : INO(p - i);
      const r0 = p >= ROUNDS ? ROUNDS : i, r1 = p >= ROUNDS ? ROUNDS : i + 1;
      const task = race.tasks[Math.min(ROUNDS - 1, Math.max(0, Math.ceil(p) - 1))];
      const ROW = 112;
      const X0 = 700, W = 960;
      return (
        <>
          <Ribbon t={t} text="Same tasks. Five contestants." w={1000}
            sub={p > 0 ? `Task ${Math.min(ROUNDS, Math.ceil(p))}/${ROUNDS} · ${task.title}` : "Cumulative pass rate as each task is graded"} subW={1560} />
          {race.models.map((m, mi) => {
            const v = cum(m, r0) + (cum(m, r1) - cum(m, r0)) * e;
            const rank = rankAt(m, r0) + (rankAt(m, r1) - rankAt(m, r0)) * e;
            const y = 320 + rank * ROW;
            const bw = Math.max(v * W, p > 0 ? 14 : 0);
            return (
              <React.Fragment key={m}>
                <Paper x={X0 - 340} y={y} seed={1100 + mi} s={pop(t, 4 + mi * 3, 7)}><R w={620} h={74} r={14} fill={C.cream} /><R w={16} h={58} r={4} fill={RACE_COL[mi]} cx={-286} stroke="none" /><T size={34} x={-262} anchor="start">{SHORT[m]}</T></Paper>
                <Paper x={X0 + W / 2} y={y} wob={0.2} seed={1120 + mi}><R w={W + 20} h={70} r={14} fill="rgba(74,47,28,0.28)" stroke="none" /></Paper>
                {bw > 0 && <Paper x={X0 + bw / 2} y={y} wob={0.4} seed={1130 + mi}><R w={bw} h={60} r={12} fill={RACE_COL[mi]} /></Paper>}
                <Paper x={1790} y={y} seed={1140 + mi}><R w={150} h={66} r={12} fill={C.cream} /><T size={44} weight={900}>{p > 0 ? `${Math.round(v * 100)}%` : "–"}</T></Paper>
              </React.Fragment>
            );
          })}
          <Caption t={t} />
        </>
      );
    }}
  </Scene>
);

/* ----------------------------------------------------------------- 6. table */
const pct = (v: number | null | undefined) => (v === null || v === undefined ? "–" : `${Math.round(v * 100)}%`);
const TABLE = [
  { m: "mock-good", p1: 1.0, pk: 1.0, eff: 0.932, rec: 1.0 },
  { m: "system:strong:mock-naive:mock-good", p1: 1.0, pk: 1.0, eff: 0.932, rec: 1.0 },
  { m: "system:escalate:mock-naive:mock-good", p1: 0.375, pk: 0.375, eff: 0.744, rec: 0.533 },
  { m: "mock-naive", p1: 0.0, pk: 0.0, eff: null, rec: 0.0 },
  { m: "system:fast:mock-naive:mock-good", p1: 0.0, pk: 0.0, eff: null, rec: 0.0 },
] as { m: string; p1: number; pk: number; eff: number | null; rec: number }[];
const Table: React.FC = () => (
  <Scene>
    {(t) => {
      const cols: [string, number][] = [["pass@1", 1010], ["pass^3", 1260], ["step efficiency", 1560], ["fault recovery", 1800]];
      const rows = 5, rh = 88, top = 300;
      return (
        <>
          <Ribbon t={t} text="The leaderboard" sub="8 tasks x 3 trials each, graded on the final world state" w={820} subW={1180} />
          <Paper x={960} y={top + (rh * (rows + 1)) / 2 + 20} rot={0} s={pop(t, 6, 8)} wob={0.3} seed={1200}>
            <R w={1760} h={rh * (rows + 1) + 50} r={26} fill={C.cream} />
          </Paper>
          <G>
            {t >= 10 && (
              <>
                <T size={32} x={150} y={top + 30} anchor="start" fill="#7a5a3a">contestant</T>
                {cols.map(([c, rx]) => <T key={c} size={30} x={rx} y={top + 30} anchor="end" fill="#7a5a3a">{c}</T>)}
                <line x1={130} y1={top + 68} x2={1790} y2={top + 68} stroke={C.brown} strokeWidth={4} strokeLinecap="round" filter="url(#roughSm)" opacity={0.6} />
              </>
            )}
          </G>
          {TABLE.map((r, i) => {
            const p = pop(t, 24 + i * 12, 8);
            if (p <= 0.01) return null;
            const y = top + 68 + rh * (i + 0.5) + 12;
            const col = r.pk >= 0.99 ? C.sage : r.pk > 0 ? C.mustard : C.terra;
            const dx = (1 - Math.min(p, 1)) * 120;
            return (
              <g key={r.m} transform={`translate(${dx} 0)`} opacity={Math.min(1, p * 1.5)}>
                <Paper x={960} y={y} wob={0.3} seed={1210 + i}><R w={1680} h={rh - 12} r={14} fill={i % 2 ? "#f1e2c2" : "#fbf3df"} stroke="none" /></Paper>
                <Paper x={165} y={y} seed={1220 + i}><Ci r={15} fill={col} /></Paper>
                <T size={38} x={205} y={y} anchor="start" weight={800}>{SHORT[r.m]}</T>
                <T size={44} x={cols[0][1]} y={y} anchor="end" weight={900}>{pct(r.p1)}</T>
                <T size={44} x={cols[1][1]} y={y} anchor="end" weight={900}>{pct(r.pk)}</T>
                <T size={38} x={cols[2][1]} y={y} anchor="end" weight={700}>{pct(r.eff)}</T>
                <T size={38} x={cols[3][1]} y={y} anchor="end" weight={700}>{pct(r.rec)}</T>
              </g>
            );
          })}
          <Paper x={960} y={942} s={pop(t, 90, 8)} rot={-0.6} seed={1250}>
            <R w={1500} h={70} r={16} fill={C.mustard} />
            <text x={0} y={2} fontFamily={FONT} fontSize={38} fontWeight={800} fill={C.brown} textAnchor="middle" dominantBaseline="central" filter="url(#roughSm)">
              <tspan fill={C.plum}>Escalate</tspan> sent 35% of turns to the strong model and 65% to the fast one.
            </text>
          </Paper>
          <Caption t={t} />
        </>
      );
    }}
  </Scene>
);

/* -------------------------------------------------------------------- 7. ui */
const Shot: React.FC<{ src: string; x: number; y: number; rot: number; scroll: number; imgH: number; opacity?: number }> = ({ src, x, y, rot, scroll, imgH, opacity = 1 }) => {
  const FW = 1440, FH = 680;
  return (
    <div style={{ position: "absolute", left: x - (FW + 44) / 2, top: y - (FH + 44) / 2, width: FW + 44, height: FH + 44, transform: `rotate(${rot}deg)`, opacity }}>
      <div style={{ position: "absolute", inset: 0, background: C.cream, borderRadius: 10, filter: "url(#rough) drop-shadow(8px 14px 12px rgba(59,36,18,0.45))" }} />
      <div style={{ position: "absolute", left: 22, top: 22, width: FW, height: FH, overflow: "hidden", background: "#fff" }}>
        <Img src={staticFile(src)} style={{ width: FW, height: imgH, transform: `translateY(${-scroll}px)`, display: "block" }} />
      </div>
      {[[-6, -4, -20], [FW + 44 - 96, -4, 14]].map(([tx, ty, tr], i) => (
        <div key={i} style={{ position: "absolute", left: tx, top: ty, width: 120, height: 36, background: "rgba(233,180,76,0.85)", transform: `rotate(${tr}deg)`, filter: "url(#roughSm)" }} />
      ))}
    </div>
  );
};

const UI: React.FC = () => (
  <Scene
    under={(t) => {
      const scroll = L(t, 20, 120, 0, 380, INO);
      const swapX = L(t, 112, 128, 1, 0, OUT);
      return (
        <>
          <Shot src="replay.png" x={960} y={620} rot={-0.8} scroll={scroll} imgH={1325} opacity={L(t, 4, 10, 0, 1)} />
          <Shot src="overview.png" x={960 + swapX * 1800} y={620} rot={0.8} scroll={L(t, 128, 175, 0, 40, INO)} imgH={960} opacity={t >= 112 ? 1 : 0} />
        </>
      );
    }}
  >
    {(t) => (
      <>
        <Ribbon t={t} text="A dashboard that shows what happened" sub="Replay every turn, tool call and injected fault. Compare contestants." w={1260} subW={1500} />
        <Caption t={t} />
      </>
    )}
  </Scene>
);

/* ------------------------------------------------------------------ 8. outro */
const Outro: React.FC = () => (
  <Scene>
    {(t) => {
      const p = pop(t, 0, 12);
      return (
        <>
          <Paper x={960} y={535} rot={-1.2 * p} s={0.4 + 0.6 * p} wob={0.4} seed={1300}>
            <R w={1640} h={860} r={36} fill={C.cream} />
            <R w={1570} h={790} r={26} fill="none" stroke={C.terra} strokeWidth={6} strokeDasharray="20 14" />
          </Paper>
          <G x={960} y={535} rot={-1.2 * p} s={0.4 + 0.6 * p}>
            <G x={-130} y={-335} s={0.5 * pop(t, 6, 8)}><Logo /></G>
            <Paper y={-175} wob={0.4} seed={1301} s={pop(t, 8, 8)}><T size={116} weight={900}>Agent Eval Harness</T></Paper>
            <Paper y={-62} wob={0.4} seed={1302} s={pop(t, 20, 8)}><R w={1240} h={84} r={14} fill={C.mustard} /><T size={52}>Benchmark the system, not just the model</T></Paper>
            <Paper y={80} wob={0.3} seed={1303} s={pop(t, 38, 8)}>
              <T size={36} y={-24}>Next: real runs on Claude, Ergo, GPT and open-weight models,</T>
              <T size={36} y={28}>with JEV and small-LLM decision nodes as routers.</T>
            </Paper>
            <Paper y={250} wob={0.4} seed={1304} s={pop(t, 58, 8)}><R w={920} h={86} r={16} fill={C.teal} /><T size={44} fill={C.cream}>github.com/imrkale1/agent-eval-harness</T></Paper>
          </G>
        </>
      );
    }}
  </Scene>
);

/* -------------------------------------------------------------------- all */
export const LaunchPaper: React.FC = () => {
  const frame = useCurrentFrame();
  const step = Math.floor(frame / 2.5);
  const seedN = 1 + (step % 3);
  let at = 0;
  const seq = (len: number, node: React.ReactNode, key: string) => {
    const el = <Sequence key={key} from={at} durationInFrames={len}>{node}</Sequence>;
    at += len;
    return el;
  };
  return (
    <Ctx.Provider value={{ t: step * 2.5, step }}>
      <AbsoluteFill style={{ background: C.board }}>
        <svg width={1920} height={1080} viewBox="0 0 1920 1080" style={{ position: "absolute", inset: 0 }}>
          <PaperDefs seedN={seedN} />
          <rect width={1920} height={1080} fill="url(#kraft)" />
          <rect width={1920} height={1080} fill="url(#corr)" />
          <g opacity={0.5}>
            {Array.from({ length: 9 }, (_, i) => {
              const px = [90, 1800, 240, 1700, 860, 1220, 60, 1860, 540][i];
              const py = [980, 120, 60, 960, 1010, 40, 520, 600, 1030][i];
              const col = [C.cream, C.sage, C.terra, C.mustard, C.teal, C.cream, C.plum, C.sage, C.mustard][i];
              return (
                <Paper key={i} x={px} y={py} rot={i * 37 + (step % 4) * 2} wob={0.5} seed={200 + i}>
                  {i % 2 ? <Pg d="M-30 22 L0 -34 L34 24 Z" fill={col} /> : <R w={56 + i * 3} h={38} r={6} fill={col} />}
                </Paper>
              );
            })}
          </g>
        </svg>
        {seq(S.hook, <Hook />, "hook")}
        {seq(S.route, <Route />, "route")}
        {seq(S.harness, <Harness />, "harness")}
        {seq(S.stats, <Stats />, "stats")}
        {seq(S.race, <Race />, "race")}
        {seq(S.table, <Table />, "table")}
        {seq(S.ui, <UI />, "ui")}
        {seq(S.outro, <Outro />, "outro")}
        <svg width={1920} height={1080} viewBox="0 0 1920 1080" style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
          <rect width={1920} height={1080} fill="#fff" filter="url(#fibers)" opacity={0.35} style={{ mixBlendMode: "multiply" }} />
          <rect width={1920} height={1080} fill="#fff" filter="url(#grain)" opacity={0.55} style={{ mixBlendMode: "multiply" }} />
        </svg>
      </AbsoluteFill>
    </Ctx.Provider>
  );
};
