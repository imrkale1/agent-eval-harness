import React from "react";
import { AbsoluteFill, Composition, Img, Easing, interpolate, staticFile, useCurrentFrame } from "remotion";

const C = { bg: "#0b1020", panel: "#151a2e", line: "rgba(255,255,255,0.12)", text: "#f8fafc", mute: "#94a3b8",
  fast: "#14d4b0", strong: "#a78bfa", blue: "#38bdf8", amber: "#fbbf24", red: "#f87171", green: "#34d399" };
const FONT = "Inter, 'Helvetica Neue', Arial, sans-serif";
const MONO = "'SF Mono', Menlo, Consolas, monospace";
const ease = Easing.bezier(0.2, 0.8, 0.2, 1);
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const lerp = (f: number, a: number, b: number, from: number, to: number, e = true) =>
  interpolate(f, [a, b], [from, to], { ...clamp, easing: e ? ease : undefined });

const A_END = 129, B_END = 219, TITLE_AT = 276;
const TASKS = ["lookup_customer", "get_subscription", "check_policy", "calc_credit", "issue_credit", "post_audit_log"];

const Chip: React.FC<{ x: number; y: number; label: string; color?: string; scale?: number; opacity?: number }> = ({ x, y, label, color = C.blue, scale = 1, opacity = 1 }) => (
  <div style={{ position: "absolute", left: x, top: y, transform: `translate(-50%, -50%) scale(${scale})`, opacity, padding: "12px 22px", borderRadius: 12,
    background: C.panel, border: `3px solid ${color}`, fontFamily: MONO, fontSize: 26, fontWeight: 700, color: C.text, whiteSpace: "nowrap" }}>{label}</div>
);

const Caption: React.FC<{ text: string; f: number; start: number; end: number }> = ({ text, f, start, end }) => (
  <div style={{ position: "absolute", left: 0, right: 0, top: 90, textAlign: "center", fontSize: 54, fontWeight: 800, letterSpacing: -1,
    opacity: lerp(f, start, start + 10, 0, 1) * lerp(f, end - 8, end, 1, 0), transform: `translateY(${lerp(f, start, start + 14, 18, 0)}px)` }}>{text}</div>
);

const Teaser: React.FC = () => {
  const f = useCurrentFrame();

  /* ---- Beat A: the lone model drowns in tasks ---- */
  const aOn = f < A_END + 10;
  const aOpacity = lerp(f, A_END - 8, A_END + 10, 1, 0);
  const pile = Math.min(TASKS.length, Math.max(0, Math.floor((f - 10) / 16)));
  const meter = lerp(f, 12, A_END - 6, 0.06, 0.98);
  const shake = f > 60 && f < A_END ? Math.sin(f * 1.7) * lerp(f, 60, A_END, 0, 7) : 0;

  /* ---- Beat B: router ---- */
  const bIn = lerp(f, A_END, A_END + 14, 0, 1);
  const bOut = lerp(f, B_END - 6, B_END + 8, 1, 0);
  const R = { x: 640, y: 560 }, FAST = { x: 1400, y: 360 }, STRONG = { x: 1400, y: 780 };
  const route = (i: number) => {
    const t0 = A_END + 14 + i * 13;            // when chip i leaves the left edge
    const p1 = lerp(f, t0, t0 + 14, 0, 1);      // left -> router
    const p2 = lerp(f, t0 + 14, t0 + 30, 0, 1); // router -> tier
    const dest = i === 3 ? "strong" : i === 1 || i === 4 ? "strong" : "fast";
    const first = i === 2 ? "fast" : dest;      // chip 2 tries fast, fails, is bounced to strong
    const tierPos = (d: string) => (d === "fast" ? FAST : STRONG);
    let x = 140 + (R.x - 140) * p1, y = R.y + 0 * p1;
    if (f >= t0 + 14) { const tp = tierPos(first); x = R.x + (tp.x - 90 - R.x) * p2; y = R.y + (tp.y - R.y) * p2; }
    let color = first === "fast" ? C.fast : C.strong, label = TASKS[i], err = false;
    if (i === 2 && f >= t0 + 30) {
      const back = lerp(f, t0 + 38, t0 + 58, 0, 1);
      const a = tierPos("fast"), b = tierPos("strong");
      x = a.x - 90 + (b.x - 90 - (a.x - 90)) * back; y = a.y + (b.y - a.y) * back;
      err = f < t0 + 52; color = f < t0 + 52 ? C.red : C.strong;
    }
    const life = i === 2 ? 62 : 46;
    return { x, y, color, label, err, vis: f >= t0 && f < t0 + life ? 1 : 0 };
  };

  /* ---- Beat C: end-state checks ---- */
  const checks = ["credit issued", "audit log written", "nothing else touched"];
  const cIn = lerp(f, B_END, B_END + 10, 0, 1);
  const cOut = lerp(f, TITLE_AT - 6, TITLE_AT + 6, 1, 0);
  const tIn = lerp(f, TITLE_AT, TITLE_AT + 14, 0, 1);

  return (
    <AbsoluteFill style={{ background: C.bg, fontFamily: FONT, color: C.text }}>
      <AbsoluteFill style={{ backgroundImage: `linear-gradient(${C.line} 1px, transparent 1px), linear-gradient(90deg, ${C.line} 1px, transparent 1px)`,
        backgroundSize: "80px 80px", backgroundPosition: `${(f * 0.3) % 80}px ${(f * 0.3) % 80}px`, opacity: 0.3 }} />
      <AbsoluteFill style={{ background: "radial-gradient(ellipse at 50% 40%, rgba(56,189,248,0.10), transparent 60%)" }} />

      {/* Beat A */}
      {aOn && (
        <AbsoluteFill style={{ opacity: aOpacity }}>
          <Caption text="One model for every step" f={f} start={0} end={A_END + 4} />
          <div style={{ position: "absolute", left: 960 - 260 + shake, top: 330, width: 520, height: 300, borderRadius: 28, background: C.panel,
            border: `4px solid ${C.strong}`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 44, fontWeight: 800, transform: `scale(${1 + meter * 0.06})` }}>
            one big model
          </div>
          {Array.from({ length: pile }).map((_, i) => (
            <Chip key={i} x={300} y={330 + i * 62} label={TASKS[i]} color={C.blue} scale={lerp(f, 10 + i * 16, 22 + i * 16, 0.6, 1)} opacity={lerp(f, 10 + i * 16, 22 + i * 16, 0, 1)} />
          ))}
          {[["latency", C.amber], ["cost", C.red]].map(([name, col], k) => (
            <div key={name} style={{ position: "absolute", left: 560 + k * 420, top: 760, width: 380 }}>
              <div style={{ fontFamily: MONO, fontSize: 26, color: C.mute, marginBottom: 8 }}>{name}</div>
              <div style={{ height: 26, borderRadius: 13, background: "rgba(255,255,255,0.08)", overflow: "hidden" }}>
                <div style={{ width: `${(k === 0 ? meter : meter * 0.85) * 100}%`, height: "100%", background: col }} />
              </div>
            </div>
          ))}
        </AbsoluteFill>
      )}

      {/* Beat B */}
      {f >= A_END - 4 && f < B_END + 10 && (
        <AbsoluteFill style={{ opacity: bIn * bOut }}>
          <Caption text="A router picks the model for each turn" f={f} start={A_END} end={B_END + 4} />
          <svg width={1920} height={1080} style={{ position: "absolute", inset: 0 }}>
            <path d={`M 180 ${R.y} L ${R.x - 70} ${R.y}`} stroke={C.blue} strokeOpacity={0.5} strokeWidth={4} strokeDasharray="10 12" fill="none" />
            {[FAST, STRONG].map((p, i) => (
              <path key={i} d={`M ${R.x + 70} ${R.y} C ${R.x + 400} ${R.y}, ${p.x - 500} ${p.y}, ${p.x - 100} ${p.y}`} stroke={i === 0 ? C.fast : C.strong} strokeOpacity={0.5} strokeWidth={4} strokeDasharray="10 12" fill="none" />
            ))}
            <circle cx={R.x} cy={R.y} r={70} fill="#10162b" stroke={C.blue} strokeWidth={5} />
            <text x={R.x} y={R.y - 92} textAnchor="middle" fill={C.text} fontSize={34} fontWeight={700} fontFamily={FONT}>router</text>
            {[["fast", FAST, C.fast], ["strong", STRONG, C.strong]].map(([n, p, col]) => (
              <g key={n as string}>
                <circle cx={(p as typeof FAST).x} cy={(p as typeof FAST).y} r={90} fill="#10162b" stroke={col as string} strokeWidth={5} />
                <text x={(p as typeof FAST).x} y={(p as typeof FAST).y - 112} textAnchor="middle" fill={C.text} fontSize={36} fontWeight={700} fontFamily={FONT}>{n as string}</text>
              </g>
            ))}
          </svg>
          {TASKS.slice(0, 5).map((_, i) => {
            const r = route(i);
            if (r.vis === 0) return null;
            return (
              <React.Fragment key={i}>
                <Chip x={r.x} y={r.y} label={r.label} color={r.color} />
                {r.err && <div style={{ position: "absolute", left: r.x + 150, top: r.y - 60, padding: "6px 16px", borderRadius: 10, background: C.red, color: "#0b1020", fontFamily: MONO, fontWeight: 800, fontSize: 28, transform: "rotate(-6deg)" }}>429</div>}
              </React.Fragment>
            );
          })}
          <div style={{ position: "absolute", left: 960, top: 940, width: 760, textAlign: "center", transform: "translateX(-50%)", fontSize: 30, color: C.mute,
            opacity: lerp(f, 172, 184, 0, 1) }}>error? <span style={{ color: C.strong, fontWeight: 700 }}>escalate to the strong model</span></div>
        </AbsoluteFill>
      )}

      {/* Beat C */}
      {f >= B_END - 2 && (
        <AbsoluteFill style={{ opacity: cIn * cOut }}>
          <Caption text="Graded on the end state" f={f} start={B_END} end={TITLE_AT + 4} />
          <div style={{ position: "absolute", left: 960, top: 360, transform: "translateX(-50%)", width: 900 }}>
            {checks.map((c, i) => {
              const p = lerp(f, B_END + 10 + i * 14, B_END + 24 + i * 14, 0, 1);
              return (
                <div key={c} style={{ display: "flex", alignItems: "center", gap: 28, margin: "26px 0", padding: "26px 36px", borderRadius: 20, background: C.panel,
                  border: `2px solid ${C.line}`, opacity: p, transform: `translateX(${(1 - p) * 60}px)` }}>
                  <span style={{ color: C.green, fontSize: 64, fontWeight: 800, transform: `scale(${0.6 + 0.4 * p})` }}>✓</span>
                  <span style={{ fontFamily: MONO, fontSize: 44 }}>{c}</span>
                </div>
              );
            })}
          </div>
        </AbsoluteFill>
      )}

      {/* Title card */}
      {f >= TITLE_AT && (
        <AbsoluteFill style={{ opacity: tIn, background: C.bg, alignItems: "center", justifyContent: "center", flexDirection: "column", gap: 28 }}>
          <Img src={staticFile("logo.svg")} style={{ width: 760, transform: `scale(${0.9 + 0.1 * tIn})` }} />
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  );
};

export const RootClean: React.FC = () => (
  <Composition id="TeaserClean" component={Teaser} durationInFrames={300} fps={30} width={1920} height={1080} />
);
