import React from "react";
import { AbsoluteFill, Img, Sequence, interpolate, staticFile, useCurrentFrame, Easing } from "remotion";

const SCREENS = [
  { img: "leaderboard.png", h: 1000, title: "Leaderboard", sub: "pass@1, pass^k and the reliability trade-off, per contestant" },
  { img: "replay.png", h: 1000, title: "Replay", sub: "Step through every turn, tool call and injected fault" },
  { img: "routing.png", h: 1250, title: "Routing lane", sub: "See which model handled each step, fast or strong" },
  { img: "overview.png", h: 1000, title: "Overview", sub: "One card per contestant, a pass/fail bar per task" },
];
const LEN = 100;
export const TOUR_TOTAL = LEN * SCREENS.length;

const Screen: React.FC<(typeof SCREENS)[number] & { n: number }> = ({ img, h, title, sub, n }) => {
  const f = useCurrentFrame();
  const W = 1500; // displayed width
  const scale = W / 1440;
  const dispH = h * scale;
  const viewH = 780;
  const maxScroll = Math.max(0, dispH - viewH);
  const scroll = interpolate(f, [12, LEN - 8], [0, maxScroll], { easing: Easing.inOut(Easing.cubic), extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const zoom = interpolate(f, [0, LEN], [1.0, 1.04]);
  const inO = interpolate(f, [0, 8], [0, 1], { extrapolateRight: "clamp" });
  const outO = interpolate(f, [LEN - 6, LEN], [1, 0], { extrapolateLeft: "clamp" });
  const slide = interpolate(f, [0, 14], [40, 0], { easing: Easing.out(Easing.cubic), extrapolateRight: "clamp" });
  return (
    <AbsoluteFill style={{ background: "#0b0f17", opacity: inO * outO, fontFamily: "Inter, system-ui, sans-serif" }}>
      <div style={{ position: "absolute", top: 50, left: 100, color: "#e6edf7" }}>
        <div style={{ fontSize: 22, letterSpacing: 4, color: "#6ea8ff", textTransform: "uppercase" }}>{n} / {SCREENS.length}</div>
        <div style={{ fontSize: 64, fontWeight: 700, marginTop: 4 }}>{title}</div>
        <div style={{ fontSize: 28, color: "#9fb0c8", marginTop: 4 }}>{sub}</div>
      </div>
      <div style={{ position: "absolute", left: 210, top: 250 + slide, width: W, height: viewH, overflow: "hidden", borderRadius: 18, boxShadow: "0 30px 80px rgba(0,0,0,.6)", border: "1px solid #25314a", transform: `scale(${zoom})`, transformOrigin: "50% 0" }}>
        <Img src={staticFile(img)} style={{ width: W, transform: `translateY(${-scroll}px)`, display: "block" }} />
      </div>
    </AbsoluteFill>
  );
};

export const UiTour: React.FC = () => (
  <AbsoluteFill style={{ background: "#0b0f17" }}>
    {SCREENS.map((s, i) => (
      <Sequence key={s.img} from={i * LEN} durationInFrames={LEN}>
        <Screen {...s} n={i + 1} />
      </Sequence>
    ))}
  </AbsoluteFill>
);
