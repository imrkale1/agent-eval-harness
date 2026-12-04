import React from "react";
import { AbsoluteFill, Sequence, interpolate, useCurrentFrame } from "remotion";
import { C, MONO, Backdrop, Scanlines, Title, Robot, Check, box, q, clamp, rise, shadowText } from "./Pixel";

export const TEASER_FRAMES = 300;
const A_END = 129, B_END = 219; // 4.3s, 7.3s

const Beat: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const f = useCurrentFrame();
  return <AbsoluteFill style={{ fontFamily: MONO, color: C.text, opacity: q(interpolate(f, [0, 6], [0, 1], clamp), 0.5) }}>{children}</AbsoluteFill>;
};

const Block: React.FC<{ x: number; y: number; c: string; s?: number; label?: string }> = ({ x, y, c, s = 48, label }) => (
  <div style={{ position: "absolute", left: x - s / 2, top: y - s / 2, width: s, height: s, background: c, boxShadow: `0 0 0 5px ${C.ink}, inset -8px -8px 0 rgba(0,0,0,0.25), inset 8px 8px 0 rgba(255,255,255,0.3)`, display: "flex", alignItems: "center", justifyContent: "center", color: C.ink, fontWeight: 800, fontSize: 18 }}>{label}</div>
);
const BLOCK_COLS = [C.blue, C.amber, C.fast, "#ff9f43", C.strong, "#ff7ac6"];

/* ---------------------------------------------------------------- Beat A */
const BeatA: React.FC = () => {
  const f = useCurrentFrame();
  const shake = Math.floor(f / 3) % 2 ? 6 : -6;
  const stress = interpolate(f, [0, 120], [0, 1], clamp);
  const body = stress > 0.66 ? C.red : stress > 0.33 ? "#ff9f43" : C.amber;
  const BELT_Y = 800, PILE_X = 1060;
  const nBlocks = Math.floor(f / 7);
  // blocks on belt travelling right; first ones arrive then pile
  const items = Array.from({ length: nBlocks + 1 }, (_, i) => {
    const t0 = i * 7;
    const x = 120 + (f - t0) * 14;
    return { i, x, t0 };
  }).filter((b) => b.t0 <= f);
  const meter = q(interpolate(f, [8, 125], [0, 1], clamp), 0.05);
  const drops = [0, 1, 2].map((d) => ({ x: 1240 + d * 70, y: 330 + ((f * 6 + d * 40) % 120) }));
  return (
    <Beat>
      <Title sub="slow and costly">One model for every step</Title>
      {/* belt */}
      <div style={{ position: "absolute", left: 60, top: BELT_Y + 30, width: PILE_X + 60, height: 24, background: C.line, boxShadow: `0 6px 0 ${C.ink}` }} />
      {Array.from({ length: 22 }, (_, i) => (
        <div key={i} style={{ position: "absolute", left: 60 + ((i * 48 + q(f * 6, 6)) % (PILE_X + 60)), top: BELT_Y + 36, width: 12, height: 12, background: C.ink }} />
      ))}
      {items.map(({ i, x }) => {
        const stopX = PILE_X - 70 - Math.floor(i / 4) * 0; // arrival point
        if (x < stopX) return <Block key={i} x={q(x, 12)} y={BELT_Y} c={BLOCK_COLS[i % 6]} />;
        // piled: stack by arrival order
        const k = items.filter((b) => b.x >= stopX && b.i <= i).length - 1;
        const col = k % 3, row = Math.floor(k / 3);
        return <Block key={i} x={stopX - col * 58} y={BELT_Y - 58 * row} c={BLOCK_COLS[i % 6]} />;
      })}
      {/* big robot */}
      <div style={{ position: "absolute", left: 1000, top: 270, transform: `translateX(${shake}px)` }}>
        <Robot body={body} s={26} f={f} hop={0} />
      </div>
      {drops.map((d, i) => <div key={i} style={{ position: "absolute", left: d.x, top: q(d.y, 8), width: 16, height: 24, background: C.blue, boxShadow: `0 0 0 4px ${C.ink}` }} />)}
      {/* meter */}
      <div style={{ position: "absolute", right: 90, top: 250, width: 120 }}>
        <div style={{ fontSize: 26, fontWeight: 800, color: C.amber, marginBottom: 10, textAlign: "center" }}>COST</div>
        <div style={{ position: "relative", height: 440, background: C.ink, border: `6px solid ${C.line}` }}>
          <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: `${meter * 100}%`, backgroundImage: `repeating-linear-gradient(0deg, ${meter > 0.66 ? C.red : C.amber} 0px, ${meter > 0.66 ? C.red : C.amber} 20px, transparent 20px, transparent 26px)` }} />
        </div>
      </div>
      <div style={{ position: "absolute", left: 96, top: 640, fontSize: 30, fontWeight: 800, color: C.mute, ...shadowText() }}>
        tasks piling up{".".repeat(1 + (Math.floor(f / 8) % 3))}
      </div>
    </Beat>
  );
};

/* ---------------------------------------------------------------- Beat B */
const ROUTER = { x: 780, y: 560 };
const FASTP = { x: 1500, y: 340 };
const STRP = { x: 1500, y: 790 };
type WP = [number, number, number]; // t, x, y
const path = (pts: WP[], t: number) => {
  if (t <= pts[0][0] || t >= pts[pts.length - 1][0]) return null;
  for (let i = 0; i < pts.length - 1; i++) {
    const [t0, x0, y0] = pts[i], [t1, x1, y1] = pts[i + 1];
    if (t >= t0 && t <= t1) { const p = (t - t0) / (t1 - t0); return { x: x0 + (x1 - x0) * p, y: y0 + (y1 - y0) * p }; }
  }
  return null;
};
const BL = { x: 120, y: 560 };
const toFast = { x: FASTP.x - 130, y: FASTP.y + 20 }, toStr = { x: STRP.x - 160, y: STRP.y - 20 };
const BLOCKS: { pts: WP[]; c: string; err?: boolean }[] = [
  { c: C.blue, pts: [[2, BL.x, BL.y], [12, ROUTER.x - 90, ROUTER.y], [26, toFast.x, toFast.y]] },
  { c: C.amber, pts: [[14, BL.x, BL.y], [24, ROUTER.x - 90, ROUTER.y], [38, toFast.x, toFast.y]] },
  { c: "#ff7ac6", err: true, pts: [[26, BL.x, BL.y], [36, ROUTER.x - 90, ROUTER.y], [50, toFast.x, toFast.y], [58, toFast.x, toFast.y], [66, ROUTER.x + 20, ROUTER.y], [82, toStr.x, toStr.y]] },
];
const BeatB: React.FC = () => {
  const f = useCurrentFrame();
  const appear = f >= 2;
  const colHit = (p: WP[], t: number, tx: number, ty: number) => { const o = path(p, t); return !!o && Math.hypot(o.x - tx, o.y - ty) < 20; };
  const fastHop = BLOCKS.some((b) => !b.err && f >= b.pts[2][0] && f < b.pts[2][0] + 6);
  const strongHop = f >= 82 && f < 90;
  const errOn = f >= 50 && f < 66;
  void colHit;
  return (
    <Beat>
      <Title sub="fast for routine turns, strong after an error">A router picks the model for each turn</Title>
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <div key={i} style={{ position: "absolute", left: 60 + i * 56, top: BL.y + 30, width: 36, height: 12, background: C.line }} />)}
      {appear && (
        <>
          <div style={{ position: "absolute", left: ROUTER.x - 63, top: ROUTER.y - 63 }}><Robot body={C.blue} s={9} f={f} hop={f >= 8 && f < 14 ? 12 : 0} /></div>
          <div style={{ position: "absolute", left: ROUTER.x - 150, width: 300, top: ROUTER.y + 84, textAlign: "center", fontSize: 34, fontWeight: 800, color: C.blue, ...shadowText() }}>ROUTER</div>
        </>
      )}
      <div style={{ position: "absolute", left: FASTP.x - 63, top: FASTP.y - 63 - (fastHop ? 18 : 0) }}><Robot body={C.fast} s={9} f={f} /></div>
      <div style={{ position: "absolute", left: FASTP.x - 150, width: 300, top: FASTP.y + 80, textAlign: "center", fontSize: 36, fontWeight: 800, color: C.fast, ...shadowText() }}>FAST</div>
      <div style={{ position: "absolute", left: STRP.x - 91, top: STRP.y - 91 - (strongHop ? 22 : 0) }}><Robot body={C.strong} s={13} f={f} /></div>
      <div style={{ position: "absolute", left: STRP.x - 150, width: 300, top: STRP.y + 104, textAlign: "center", fontSize: 36, fontWeight: 800, color: C.strong, ...shadowText() }}>STRONG</div>
      {BLOCKS.map((b, i) => {
        const o = path(b.pts, f);
        if (!o) return null;
        const hot = b.err && f >= 40 && f < 66;
        return <Block key={i} x={q(o.x, 12)} y={q(o.y, 12)} c={hot && Math.floor(f / 3) % 2 ? C.red : b.c} />;
      })}
      {errOn && (
        <div style={{ position: "absolute", left: toFast.x - 130, top: toFast.y - 120, padding: "10px 18px", fontSize: 36, fontWeight: 800, color: C.text, ...box(C.ink, C.red, 5) }}>429 ERROR</div>
      )}
      {f >= 62 && f < 92 && (
        <div style={{ position: "absolute", left: 1000, top: 880, fontSize: 32, fontWeight: 800, color: C.strong, ...shadowText() }}>escalate to STRONG</div>
      )}
    </Beat>
  );
};

/* ---------------------------------------------------------------- Beat C */
const CH = ["Credit issued", "Audit log written", "Nothing else touched"];
const BeatC: React.FC = () => {
  const f = useCurrentFrame();
  const card = f >= 57;
  return (
    <Beat>
      <Title sub="graded on the final world state">Then the harness grades the result</Title>
      <div style={{ position: "absolute", left: 360, top: 330, width: 1200, padding: "30px 50px", boxSizing: "border-box", ...box(C.amber, C.panel) }}>
        {CH.map((c, i) => {
          const on = f >= 6 + i * 14;
          return (
            <div key={c} style={{ display: "flex", alignItems: "center", gap: 36, margin: "26px 0", height: 80, opacity: on ? 1 : 0.25 }}>
              <div style={{ width: 80, display: "flex", justifyContent: "center", transform: `scale(${on && f < 10 + i * 14 ? 1.3 : 1})` }}>{on ? <Check s={10} /> : <div style={{ width: 50, height: 50, border: `6px solid ${C.line}` }} />}</div>
              <span style={{ fontSize: 56, fontWeight: 800, ...shadowText() }}>{c}</span>
            </div>
          );
        })}
      </div>
      {card && (
        <AbsoluteFill style={{ background: C.bg, opacity: q(interpolate(f, [57, 61], [0, 1], clamp), 0.5), alignItems: "center", justifyContent: "center", gap: 36, display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", alignItems: "flex-end", gap: 50 }}>
            <Robot body={C.fast} s={8} f={f} hop={Math.floor(f / 6) % 2 ? 16 : 0} />
            <Robot body={C.blue} s={8} f={f} hop={Math.floor(f / 6) % 2 ? 0 : 16} />
            <Robot body={C.strong} s={10} f={f} hop={Math.floor(f / 6) % 2 ? 16 : 0} />
          </div>
          <div style={{ fontSize: 104, fontWeight: 800, color: C.amber, letterSpacing: 4, ...shadowText(C.ink, 8) }}>AGENT EVAL HARNESS</div>
        </AbsoluteFill>
      )}
    </Beat>
  );
};

export const TeaserPixel: React.FC = () => (
  <AbsoluteFill>
    <Backdrop />
    <Sequence from={0} durationInFrames={A_END}><BeatA /></Sequence>
    <Sequence from={A_END} durationInFrames={B_END - A_END}><BeatB /></Sequence>
    <Sequence from={B_END} durationInFrames={TEASER_FRAMES - B_END}><BeatC /></Sequence>
    <Scanlines />
  </AbsoluteFill>
);
