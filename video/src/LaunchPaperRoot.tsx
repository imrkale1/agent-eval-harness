import React from "react";
import { Composition } from "remotion";
import { LaunchPaper, LP_TOTAL } from "./LaunchPaper";

export const LaunchPaperRoot: React.FC = () => (
  <Composition id="LaunchPaper" component={LaunchPaper} durationInFrames={LP_TOTAL} fps={30} width={1920} height={1080} />
);
