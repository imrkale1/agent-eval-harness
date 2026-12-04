import React from "react";
import { Composition } from "remotion";
import { PaperTeaser, TEASER_FRAMES } from "./Paper";

export const PaperRoot: React.FC = () => (
  <Composition id="TeaserPaper" component={PaperTeaser} durationInFrames={TEASER_FRAMES} fps={30} width={1920} height={1080} />
);
