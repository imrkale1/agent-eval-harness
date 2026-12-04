import React from "react";
import { registerRoot } from "remotion";
import { Composition } from "remotion";
import { UiTour, TOUR_TOTAL } from "./UiTour";

registerRoot(() => React.createElement(Composition, { id: "UiTour", component: UiTour, durationInFrames: TOUR_TOTAL, fps: 30, width: 1920, height: 1080 }));
