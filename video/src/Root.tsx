import { Composition } from "remotion";
import { Launch, FPS, TOTAL } from "./Launch";

export const Root = () => (
  <Composition id="Launch" component={Launch} durationInFrames={TOTAL} fps={FPS} width={1920} height={1080} />
);
