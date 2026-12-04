import React, { createContext, useContext } from "react";
import { AbsoluteFill, Easing, interpolate, useCurrentFrame } from "remotion";

export const TEASER_FRAMES = 300;

export const C = {
  cream: "#f7ecd3", brown: "#4a2f1c", dark: "#3a2314", terra: "#d4603f", mustard: "#e9b44c", mustardD: "#c98f2e",
  sage: "#7ea67a", teal: "#3e8089", plum: "#8a5a83", red: "#d6322e", blue: "#86bdd6", board: "#b98350", silver: "#b3aca2",
};
export const FONT = `"Marker Felt","Chalkboard SE","Bradley Hand","Comic Sans MS","Segoe Print",cursive,sans-serif`;

/* ---------- time helpers: everything animates on a ~12fps stepped clock ---------- */
export const Ctx = createContext({ t: 0, step: 0 });
const useT = () => useContext(Ctx);
export const rnd = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
export const cl = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
export const L = (t: number, a: number, b: number, v0: number, v1: number, e?: (n: number) => number) =>
  interpolate(t, [a, b], [v0, v1], { ...cl, easing: e });
export const OUT = Easing.out(Easing.cubic);
export const INO = Easing.inOut(Easing.cubic);
export const IN = Easing.in(Easing.cubic);
export const BACK = Easing.out(Easing.back(2.2));
export const pop = (t: number, s: number, d = 8) => L(t, s, s + d, 0, 1, BACK);
export const bounce = (t: number, s: number, d = 8, h = 22) => (t >= s && t < s + d ? -Math.sin(((t - s) / d) * Math.PI) * h : 0);

/* ---------- paper primitives ---------- */
export const ed = { stroke: "rgba(255,246,220,0.6)", strokeWidth: 3, strokeLinejoin: "round" as const };

export const G: React.FC<{ x?: number; y?: number; rot?: number; s?: number; children?: React.ReactNode }> = ({ x = 0, y = 0, rot = 0, s = 1, children }) => (
  <g transform={`translate(${x} ${y}) rotate(${rot}) scale(${s})`}>{children}</g>
);

type PP = { x?: number; y?: number; rot?: number; s?: number; sx?: number; o?: number; seed?: number; wob?: number; children?: React.ReactNode };
export const Paper: React.FC<PP> = ({ x = 0, y = 0, rot = 0, s = 1, sx = 1, o = 1, seed = 1, wob = 0.7, children }) => {
  const { step } = useT();
  if (s <= 0.001 || o <= 0.001) return null;
  const jx = (rnd(step * 3.1 + seed) - 0.5) * 3 * wob;
  const jy = (rnd(step * 5.7 + seed * 2) - 0.5) * 3 * wob;
  const jr = (rnd(step * 2.3 + seed * 3) - 0.5) * 1.0 * wob;
  return (
    <g transform={`translate(${x + jx} ${y + jy}) rotate(${rot + jr}) scale(${s * sx} ${s})`} opacity={o}>
      <g filter="url(#shadow)">{children}</g>
    </g>
  );
};

type RP = { w: number; h: number; r?: number; fill: string; cx?: number; cy?: number } & React.SVGProps<SVGRectElement>;
export const R: React.FC<RP> = ({ w, h, r = 14, fill, cx = 0, cy = 0, ...rest }) => (
  <rect x={cx - w / 2} y={cy - h / 2} width={w} height={h} rx={r} fill={fill} filter="url(#rough)" {...ed} {...rest} />
);
export const Ci: React.FC<{ r: number; fill: string; cx?: number; cy?: number } & React.SVGProps<SVGCircleElement>> = ({ r, fill, cx = 0, cy = 0, ...rest }) => (
  <circle cx={cx} cy={cy} r={r} fill={fill} filter="url(#rough)" {...ed} {...rest} />
);
export const Pg: React.FC<{ d: string; fill: string } & React.SVGProps<SVGPathElement>> = ({ d, fill, ...rest }) => (
  <path d={d} fill={fill} filter="url(#rough)" {...ed} {...rest} />
);
export const T: React.FC<{ children: React.ReactNode; size?: number; fill?: string; x?: number; y?: number; rot?: number; anchor?: "start" | "middle" | "end"; weight?: number }> = ({
  children, size = 40, fill = C.brown, x = 0, y = 0, rot = 0, anchor = "middle", weight = 800,
}) => (
  <text x={x} y={y} fontFamily={FONT} fontSize={size} fontWeight={weight} fill={fill} textAnchor={anchor} dominantBaseline="central"
    transform={`rotate(${rot} ${x} ${y})`} filter="url(#roughSm)">{children}</text>
);
export const starPts = (r1: number, r2: number) =>
  Array.from({ length: 10 }, (_, i) => { const a = (i * Math.PI) / 5 - Math.PI / 2; const r = i % 2 ? r2 : r1; return `${(r * Math.cos(a)).toFixed(1)},${(r * Math.sin(a)).toFixed(1)}`; }).join(" ");

/* ---------- task card ---------- */
export const WORDS = ["refund", "lookup", "notify", "update", "verify", "log", "cancel", "audit"];
export const TABS = [C.terra, C.teal, C.mustard, C.plum, C.sage];
export const Card: React.FC<{ label: string; tab: string; x: number; y: number; rot?: number; s?: number; sx?: number; o?: number; back?: boolean; seed?: number; children?: React.ReactNode }> = ({
  label, tab, x, y, rot = 0, s = 1, sx = 1, o = 1, back = false, seed = 1, children,
}) => (
  <Paper x={x} y={y} rot={rot} s={s} sx={sx} o={o} seed={seed}>
    <R w={190} h={96} r={8} fill={back ? C.sage : C.cream} />
    {!back && <R w={20} h={80} r={4} fill={tab} cx={-76} />}
    {!back && <R w={96} h={7} r={3} fill="#d9c7a0" cx={14} cy={-22} stroke="none" />}
    {!back && <R w={70} h={7} r={3} fill="#d9c7a0" cx={1} cy={-6} stroke="none" />}
    <T size={28} x={back ? 0 : 14} y={back ? 0 : 22} fill={back ? C.cream : C.brown}>{back ? "retry" : label}</T>
    {children}
  </Paper>
);

type Seg = { a: number; b: number; from: [number, number]; to: [number, number]; hop?: number };
const posAt = (t: number, segs: Seg[]): [number, number] => {
  if (t <= segs[0].a) return segs[0].from;
  for (const g of segs) {
    if (t <= g.b) {
      const p = L(t, g.a, g.b, 0, 1, INO);
      return [g.from[0] + (g.to[0] - g.from[0]) * p, g.from[1] + (g.to[1] - g.from[1]) * p - Math.sin(p * Math.PI) * (g.hop ?? 0)];
    }
  }
  return segs[segs.length - 1].to;
};

/* ---------- beat A: the lone robot ---------- */
export const Robot: React.FC<{ t: number; prog: number; x: number; y: number; s: number }> = ({ t, prog, x, y, s }) => {
  const shake = prog * 7;
  const sx = (rnd(t * 0.4 + 1) - 0.5) * shake;
  const sy = (rnd(t * 0.4 + 2) - 0.5) * shake * 0.6;
  const aL = 28 + 32 * Math.sin(t * 0.42) * (0.5 + prog);
  const aR = -28 - 32 * Math.sin(t * 0.42 + 2) * (0.5 + prog);
  const xEyes = prog > 0.55;
  const look = Math.sin(t * 0.3) * 8;
  return (
    <G x={x + sx} y={y + sy} s={s}>
      <Paper x={-95} y={250} seed={11}><R w={66} h={110} fill={C.brown} /><R w={110} h={32} r={12} fill={C.dark} cy={58} /></Paper>
      <Paper x={95} y={250} seed={12}><R w={66} h={110} fill={C.brown} /><R w={110} h={32} r={12} fill={C.dark} cy={58} /></Paper>
      <Paper x={-190} y={-40} rot={aL} seed={13}><R w={56} h={190} r={24} fill={C.mustardD} cy={95} /><Ci r={36} fill={C.mustard} cy={195} /></Paper>
      <Paper x={190} y={-40} rot={aR} seed={14}><R w={56} h={190} r={24} fill={C.mustardD} cy={95} /><Ci r={36} fill={C.mustard} cy={195} /></Paper>
      <Paper y={40} seed={15}><R w={340} h={330} r={44} fill={C.terra} /></Paper>
      <Paper y={60} seed={16}>
        <R w={250} h={124} r={18} fill={C.cream} />
        <T size={34} y={-20}>EVERY</T>
        <T size={34} y={22}>STEP</T>
      </Paper>
      {[-80, 0, 80].map((lx, i) => (
        <Paper key={i} x={lx} y={-70} seed={17 + i}>
          <Ci r={15} fill={i === 2 && Math.floor(t / 5) % 2 === 0 && prog > 0.3 ? C.red : i === 0 ? C.sage : C.mustard} />
        </Paper>
      ))}
      {prog > 0.65 && [0, 1, 2].map((k) => {
        const p = ((t * 2.2 + k * 42) % 126) / 126;
        return <Paper key={k} x={-50 + k * 50 + Math.sin(p * 6 + k) * 12} y={-330 - p * 120} o={1 - p} s={0.7 + p * 0.9} seed={30 + k}><Ci r={26} fill="#d8cdb8" /></Paper>;
      })}
      <Paper y={-215} seed={20}>
        <R w={6} h={60} r={3} fill={C.brown} cy={-110} stroke="none" />
        <Ci r={17} fill={C.terra} cy={-148 + Math.sin(t * 0.5) * 5} />
        <R w={270} h={170} r={40} fill={C.mustard} />
        {xEyes ? (
          <g stroke={C.brown} strokeWidth={9} strokeLinecap="round" filter="url(#roughSm)">
            {[-58, 58].map((ex) => (
              <g key={ex}><line x1={ex - 17} y1={-24} x2={ex + 17} y2={10} /><line x1={ex + 17} y1={-24} x2={ex - 17} y2={10} /></g>
            ))}
          </g>
        ) : (
          <>
            {[-58, 58].map((ex) => (<g key={ex}><Ci r={34} fill={C.cream} cx={ex} cy={-8} /><Ci r={13} fill={C.brown} cx={ex + look} cy={-6} stroke="none" /></g>))}
          </>
        )}
        <path d="M-52 46 q13 -18 26 0 t26 0 t26 0 t26 0" fill="none" stroke={C.brown} strokeWidth={8} strokeLinecap="round" filter="url(#roughSm)" />
      </Paper>
      {prog > 0.3 && [0, 1].map((k) => {
        const p = ((t * 2.6 + k * 45) % 90) / 90;
        return <Paper key={k} x={-165 + k * 330} y={-250 + p * 80} o={1 - p * p} seed={40 + k}><Pg d="M0 -22 C14 0 14 14 0 14 C-14 14 -14 0 0 -22 Z" fill={C.blue} /></Paper>;
      })}
    </G>
  );
};

const wedge = (Rr: number, a0: number, a1: number) => {
  const p = (a: number) => [Rr * Math.cos(Math.PI - a), -Rr * Math.sin(Math.PI - a)];
  const [x0, y0] = p(a0); const [x1, y1] = p(a1);
  return `M0 0 L${x0.toFixed(1)} ${y0.toFixed(1)} A${Rr} ${Rr} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)} Z`;
};
export const Gauge: React.FC<{ t: number; prog: number; x: number; y: number; s: number }> = ({ t, prog, x, y, s }) => {
  const ang = L(prog, 0, 1, -78, 80) + (rnd(t * 0.5) - 0.5) * 5 * prog;
  return (
    <G x={x} y={y} s={s}>
      <Paper seed={51}><Pg d="M-240 0 A240 240 0 0 1 240 0 Z" fill={C.cream} /></Paper>
      <Paper seed={52}>
        <Pg d={wedge(215, 0, Math.PI / 3)} fill={C.sage} />
        <Pg d={wedge(215, Math.PI / 3, (2 * Math.PI) / 3)} fill={C.mustard} />
        <Pg d={wedge(215, (2 * Math.PI) / 3, Math.PI)} fill={C.terra} />
      </Paper>
      <Paper seed={56}><Pg d="M-118 0 A118 118 0 0 1 118 0 Z" fill={C.cream} /></Paper>
      <Paper y={40} seed={53}><R w={500} h={76} r={16} fill={C.brown} /><T size={36} fill={C.cream}>SLOW / COSTLY</T></Paper>
      <Paper rot={ang} seed={54}><Pg d="M-11 0 L0 -190 L11 0 Z" fill={C.brown} /></Paper>
      <Paper seed={55}><Ci r={24} fill={C.terra} /></Paper>
    </G>
  );
};

const cardA = (i: number, t: number): { x: number; y: number; rot: number } | null => {
  const ts = i * 9;
  if (t < ts) return null;
  const xp = 1010 + (rnd(i + 5) - 0.5) * 30;
  const yp = 806 - 30 * i;
  const rot = (rnd(i + 9) - 0.5) * 10;
  if (t <= ts + 40) return { x: -130 + (760 + 130) * L(t, ts, ts + 40, 0, 1), y: 806, rot: 0 };
  const p = L(t, ts + 40, ts + 50, 0, 1, OUT);
  return { x: 760 + (xp - 760) * p, y: 806 + (yp - 806) * p - Math.sin(p * Math.PI) * 30, rot: rot * p };
};

const Belt: React.FC<{ t: number }> = ({ t }) => (
  <>
    {[200, 560, 920, 1280, 1640].map((wx, i) => (
      <Paper key={i} x={wx} y={965} wob={0.4} seed={60 + i}>
        <Ci r={36} fill={C.mustard} />
        <g transform={`rotate(${t * 7})`}><R w={8} h={54} r={3} fill={C.mustardD} stroke="none" /><R w={54} h={8} r={3} fill={C.mustardD} stroke="none" /></g>
      </Paper>
    ))}
    <Paper x={960} y={900} wob={0.3} seed={59}>
      <R w={2100} h={90} r={12} fill={C.brown} />
      {Array.from({ length: 18 }, (_, i) => (
        <R key={i} w={60} h={10} r={4} fill={C.dark} cx={((i * 130 + t * 14) % 2340) - 1170} cy={-12} stroke="none" />
      ))}
    </Paper>
  </>
);

/* ---------- beat B: router + helpers ---------- */
const Router: React.FC<{ t: number }> = ({ t }) => {
  const up = t >= 150 && t < 182;
  const down = t >= 182;
  const lx = 8; const ly = up ? -8 : down ? 8 : 0;
  const tilt = up ? -4 : down ? 4 : 0;
  const s = 0.55 + 0.45 * pop(t, 129, 10);
  return (
    <G x={620} y={470 + Math.sin(t * 0.3) * 3} s={s} rot={tilt}>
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
        {[-48, 48].map((ex) => (<g key={ex}><Ci r={25} fill={C.cream} cx={ex} cy={-18} /><Ci r={10} fill={C.brown} cx={ex + lx} cy={-18 + ly} stroke="none" /></g>))}
        <path d="M-34 38 q34 28 68 0" fill="none" stroke={C.cream} strokeWidth={8} strokeLinecap="round" filter="url(#roughSm)" />
      </Paper>
      <Paper y={150} seed={75}><R w={170} h={50} r={10} fill={C.cream} /><T size={32}>ROUTER</T></Paper>
    </G>
  );
};

const Fast: React.FC<{ t: number }> = ({ t }) => {
  const s = 0.5 + 0.5 * pop(t, 136, 9);
  const err = t >= 180 && t < 198;
  const by = bounce(t, 168, 8) + bounce(t, 186, 6, 10);
  const ok = t >= 170 && t < 200;
  return (
    <G x={1400} y={300 + by} s={s}>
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
      {ok && <Paper x={96} y={-82} s={pop(t, 170, 6)} seed={85}><Ci r={26} fill={C.sage} stroke={C.cream} /><polyline points="-12,0 -3,10 13,-9" fill="none" stroke={C.cream} strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" /></Paper>}
    </G>
  );
};

const Strong: React.FC<{ t: number }> = ({ t }) => {
  const s = 0.5 + 0.5 * pop(t, 142, 10);
  const by = bounce(t, 204, 8, 18) + bounce(t, 216, 8, 26);
  const flex = (t >= 204 && t < 214) || t >= 216 ? 10 : 0;
  return (
    <G x={1400} y={740 + by} s={s}>
      <Paper x={-205} y={-40} rot={20 + flex} seed={90}><R w={78} h={170} r={30} fill="#6f4568" cy={60} /><Ci r={46} fill={C.plum} cy={150} /></Paper>
      <Paper x={205} y={-40} rot={-20 - flex} seed={91}><R w={78} h={170} r={30} fill="#6f4568" cy={60} /><Ci r={46} fill={C.plum} cy={150} /></Paper>
      <Paper seed={92}>
        <R w={330} h={290} r={54} fill={C.plum} />
        {[-62, 62].map((ex) => (<g key={ex}><Ci r={29} fill={C.cream} cx={ex} cy={-52} /><Ci r={11} fill={C.brown} cx={ex} cy={-48} stroke="none" /></g>))}
        <line x1={-100} y1={-104} x2={-30} y2={-86} stroke={C.brown} strokeWidth={13} strokeLinecap="round" filter="url(#roughSm)" />
        <line x1={100} y1={-104} x2={30} y2={-86} stroke={C.brown} strokeWidth={13} strokeLinecap="round" filter="url(#roughSm)" />
        <R w={110} h={44} r={14} fill={C.cream} cy={-6} />
        <g transform="translate(0 84)"><Pg d={`M${starPts(54, 24).split(" ").map((p) => p).join(" L")} Z`.replace("M", "M")} fill={C.mustard} /></g>
      </Paper>
      <Paper y={190} seed={93}><R w={210} h={58} r={12} fill={C.cream} /><T size={40}>STRONG</T></Paper>
    </G>
  );
};

/* ---------- beat C ---------- */
const Strip: React.FC<{ t: number; y: number; label: string; start: number; i: number }> = ({ t, y, label, start, i }) => {
  const p = pop(t, start, 7);
  if (p <= 0.01) return null;
  const draw = L(t, start + 3, start + 10, 70, 0);
  return (
    <Paper x={960 + (1 - Math.min(p, 1)) * 140} y={y} s={0.6 + 0.4 * p} rot={(i - 1) * 1.2} seed={100 + i}>
      <R w={720} h={118} r={18} fill="#fff4da" />
      <R w={96} h={30} r={4} fill={C.mustard} cx={-330} cy={-58} transform="rotate(-18 -330 -58)" opacity={0.85} stroke="none" />
      <Ci r={38} fill={C.sage} cx={-290} />
      <polyline points="-310,2 -296,17 -268,-14" fill="none" stroke={C.cream} strokeWidth={11} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={70} strokeDashoffset={draw} filter="url(#roughSm)" />
      <T size={46} x={-225} anchor="start">{label}</T>
    </Paper>
  );
};

export const Logo: React.FC = () => (
  <g>
    {[[-85, 0, 22, C.sage], [0, 0, 31, C.mustard], [90, 0, 42, C.plum]].map(([yy, , rr, col], i) => (
      <line key={i} x1={-100} y1={0} x2={80} y2={yy as number} stroke={C.brown} strokeWidth={8} strokeLinecap="round" filter="url(#roughSm)" />
    ))}
    <Ci r={34} fill={C.terra} cx={-100} />
    <Ci r={22} fill={C.sage} cx={80} cy={-85} />
    <Ci r={31} fill={C.mustard} cx={80} cy={0} />
    <Ci r={42} fill={C.plum} cx={80} cy={90} />
  </g>
);

export const PaperDefs: React.FC<{ seedN: number }> = ({ seedN }) => (
  <defs>
            <filter id="rough" x="-10%" y="-10%" width="120%" height="120%" colorInterpolationFilters="sRGB">
              <feTurbulence type="fractalNoise" baseFrequency="0.035 0.045" numOctaves={3} seed={seedN} result="n" />
              <feDisplacementMap in="SourceGraphic" in2="n" scale={8} xChannelSelector="R" yChannelSelector="G" />
            </filter>
            <filter id="roughSm" x="-10%" y="-20%" width="120%" height="140%" colorInterpolationFilters="sRGB">
              <feTurbulence type="fractalNoise" baseFrequency="0.05" numOctaves={2} seed={seedN + 7} result="n" />
              <feDisplacementMap in="SourceGraphic" in2="n" scale={3.5} xChannelSelector="R" yChannelSelector="G" />
            </filter>
            <filter id="shadow" x="-25%" y="-25%" width="160%" height="160%" colorInterpolationFilters="sRGB">
              <feDropShadow dx={5} dy={9} stdDeviation={5.5} floodColor="#3b2412" floodOpacity={0.4} />
            </filter>
            <filter id="grain" x="0" y="0" width="100%" height="100%">
              <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves={2} seed={3} />
              <feColorMatrix type="matrix" values="0 0 0 0 0.25  0 0 0 0 0.15  0 0 0 0 0.05  0 0 0 1.3 -0.4" />
            </filter>
            <filter id="fibers" x="0" y="0" width="100%" height="100%">
              <feTurbulence type="fractalNoise" baseFrequency="0.006 0.22" numOctaves={3} seed={9} />
              <feColorMatrix type="matrix" values="0 0 0 0 0.3  0 0 0 0 0.18  0 0 0 0 0.08  0 0 0 1.6 -0.6" />
            </filter>
            <radialGradient id="kraft" cx="50%" cy="42%" r="75%">
              <stop offset="0" stopColor="#dfbd8a" />
              <stop offset="1" stopColor="#bf9460" />
            </radialGradient>
            <pattern id="corr" width="14" height="14" patternUnits="userSpaceOnUse">
              <rect width="14" height="7" fill="rgba(120,75,35,0.06)" />
            </pattern>
          </defs>
);

/* ---------- main ---------- */
export const PaperTeaser: React.FC = () => {
  const frame = useCurrentFrame();
  const step = Math.floor(frame / 2.5);
  const t = step * 2.5;
  const seedN = 1 + (step % 3);
  const prog = L(t, 6, 126, 0.05, 1);

  const showA = t < 140;
  const showB = t > 126 && t < 244;
  const showC = t >= 220;

  const beatStart = t < 129 ? 0 : t < 219 ? 129 : 219;
  const ribbonText = t < 129 ? "one model for every step" : t < 219 ? "a router picks the right model" : "graded on the end state";
  const rp = pop(t, beatStart + 1, 6);

  // beat B card tracks
  const c1 = posAt(t, [
    { a: 134, b: 148, from: [-130, 650], to: [618, 650] },
    { a: 150, b: 168, from: [618, 650], to: [1330, 340], hop: 90 },
  ]);
  const c2 = posAt(t, [
    { a: 146, b: 160, from: [-130, 650], to: [618, 650] },
    { a: 162, b: 178, from: [618, 650], to: [1330, 345], hop: 70 },
    { a: 198, b: 216, from: [1330, 345], to: [1215, 770], hop: -40 },
  ]);
  const c3 = posAt(t, [
    { a: 166, b: 180, from: [-130, 650], to: [618, 650] },
    { a: 182, b: 202, from: [618, 650], to: [1215, 690], hop: 60 },
  ]);
  const flip = L(t, 188, 198, 0, 1);
  const c2sx = Math.max(0.03, Math.abs(Math.cos(flip * Math.PI)));
  const bExitX = -L(t, 219, 236, 0, 1, INO) * 2300;

  return (
    <Ctx.Provider value={{ t, step }}>
      <AbsoluteFill style={{ background: C.board }}>
        <svg width={1920} height={1080} viewBox="0 0 1920 1080" style={{ position: "absolute", inset: 0 }}>
          <PaperDefs seedN={seedN} />

          <rect width={1920} height={1080} fill="url(#kraft)" />
          <rect width={1920} height={1080} fill="url(#corr)" />

          {/* background paper scraps */}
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

          {/* ribbon caption */}
          <Paper x={960} y={86} sx={0.6 + 0.4 * rp} s={0.8 + 0.2 * rp} o={L(t, 274, 278, 1, 0)} wob={0.5} seed={300}>
            <R w={860} h={92} r={14} fill={C.mustard} />
            <T size={50} y={2}>{ribbonText}</T>
          </Paper>

          {/* BEAT A */}
          {showA && (
            <g>
              <G y={L(t, 120, 136, 0, 400, IN)}>
                <Belt t={t} />
                {Array.from({ length: 8 }, (_, i) => {
                  const c = cardA(i, t);
                  return c ? <Card key={i} label={WORDS[i]} tab={TABS[i % 5]} x={c.x} y={c.y} rot={c.rot} seed={310 + i} /> : null;
                })}
              </G>
              <G x={-L(t, 116, 132, 0, 700, INO)}>
                <Gauge t={t} prog={prog} x={330} y={400} s={0.6 + 0.4 * pop(t, 3, 8)} />
              </G>
              <Robot t={t} prog={prog} x={1450 + L(t, 116, 134, 0, 900, IN)} y={470} s={0.6 + 0.4 * pop(t, 0, 8)} />
            </g>
          )}

          {/* BEAT B */}
          {showB && (
            <g transform={`translate(${bExitX} 0)`}>
              <Paper x={250} y={716} wob={0.3} seed={400} s={pop(t, 131, 8)}><R w={760} h={26} r={8} fill={C.brown} /></Paper>
              <g filter="url(#shadow)" opacity={L(t, 144, 150, 0, 1)}>
                {[
                  "M730 440 C900 430 1000 330 1180 320",
                  "M720 520 C900 560 1000 700 1170 722",
                ].map((d, i) => (
                  <path key={i} d={d} fill="none" stroke={C.cream} strokeWidth={14} strokeLinecap="round" strokeDasharray="30 20" strokeDashoffset={-t * 2} filter="url(#rough)" />
                ))}
              </g>
              <Router t={t} />
              <Fast t={t} />
              <Strong t={t} />
              {t >= 134 && t < 178 && (
                <Card label={WORDS[0]} tab={C.terra} x={c1[0]} y={c1[1]} s={t < 168 ? 1 : L(t, 168, 176, 1, 0.3)} o={t < 168 ? 1 : L(t, 168, 176, 1, 0)} seed={410} rot={-3} />
              )}
              {t >= 166 && t < 214 && (
                <Card label={WORDS[2]} tab={C.plum} x={c3[0]} y={c3[1]} s={t < 202 ? 1 : L(t, 202, 212, 1, 0.3)} o={t < 202 ? 1 : L(t, 202, 212, 1, 0)} seed={420} rot={3} />
              )}
              {t >= 146 && t < 232 && (
                <Card label={WORDS[1]} tab={C.mustard} x={c2[0]} y={c2[1]} sx={c2sx} s={(1 + 0.12 * Math.sin(flip * Math.PI)) * (t < 216 ? 1 : L(t, 216, 226, 1, 0.3))}
                  o={t < 216 ? 1 : L(t, 216, 226, 1, 0)} back={flip > 0.5} seed={430} rot={L(t, 188, 198, 0, 360) > 0 && t < 198 ? 0 : 0}>
                  {flip < 0.5 && t >= 180 && (
                    <G x={72} y={-30} rot={-14} s={0.78 * L(t, 180, 185, 2.6, 1, OUT)}>
                      <Ci r={50} fill="none" stroke={C.red} strokeWidth={8} />
                      <Ci r={40} fill="none" stroke={C.red} strokeWidth={3} />
                      <T size={46} fill={C.red}>429</T>
                    </G>
                  )}
                </Card>
              )}
              {t >= 198 && (
                <Paper x={1170} y={520} rot={-6} s={pop(t, 198, 6)} seed={440}><R w={200} h={50} r={10} fill={C.cream} /><T size={32} fill={C.red}>escalate!</T></Paper>
              )}
            </g>
          )}

          {/* BEAT C */}
          {showC && t < 284 && (
            <g>
              <Paper x={960} y={560 + L(t, 222, 234, 900, 0, OUT)} wob={0.4} seed={500}>
                <R w={900} h={770} r={28} fill={C.board} />
                <R w={820} h={700} r={14} fill={C.cream} cy={12} />
                <T size={40} y={-292} fill={C.terra}>final state of the world</T>
                <R w={210} h={72} r={14} fill={C.silver} cy={-385} />
                <Ci r={12} fill={C.board} cy={-385} stroke="none" />
              </Paper>
              <Strip t={t} y={420} label="credit issued" start={236} i={0} />
              <Strip t={t} y={580} label="audit log written" start={250} i={1} />
              <Strip t={t} y={740} label="nothing else touched" start={264} i={2} />
            </g>
          )}

          {/* title card */}
          {t >= 276 && (
            <G x={960} y={540} rot={L(t, 276, 288, -12, -1.5, OUT)} s={L(t, 276, 288, 0.15, 1, BACK)}>
              <Paper wob={0.4} seed={600}>
                <R w={1560} h={680} r={34} fill={C.cream} />
                <R w={1490} h={610} r={24} fill="none" stroke={C.terra} strokeWidth={6} strokeDasharray="20 14" />
              </Paper>
              <G y={-175} s={0.8}><Logo /></G>
              <Paper y={70} wob={0.4} seed={601}><T size={132} weight={900}>Agent Eval Harness</T></Paper>
              <Paper y={200} wob={0.4} seed={602}><R w={780} h={70} r={14} fill={C.mustard} /><T size={42}>graded on the end state</T></Paper>
            </G>
          )}

          {/* paper texture over everything */}
          <rect width={1920} height={1080} fill="#fff" filter="url(#fibers)" opacity={0.35} style={{ mixBlendMode: "multiply" }} />
          <rect width={1920} height={1080} fill="#fff" filter="url(#grain)" opacity={0.55} style={{ mixBlendMode: "multiply" }} />
        </svg>
      </AbsoluteFill>
    </Ctx.Provider>
  );
};
