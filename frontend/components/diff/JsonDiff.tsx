"use client";

import ReactDiffViewer, { DiffMethod } from "react-diff-viewer-continued";
import type { WorldState } from "@/lib/trace";

/** Line diff of the pretty-printed world snapshots (react-diff-viewer-continued). */
export default function JsonDiff({ before, after }: { before: WorldState; after: WorldState }) {
  return (
    <div className="overflow-hidden rounded-lg text-[11px] ring-1 ring-white/5">
      <ReactDiffViewer
        oldValue={JSON.stringify(before, null, 2)}
        newValue={JSON.stringify(after, null, 2)}
        splitView
        useDarkTheme
        disableWorker
        compareMethod={DiffMethod.LINES}
        showDiffOnly
        extraLinesSurroundingDiff={2}
        leftTitle="world_before"
        rightTitle="world_after"
        styles={{
          variables: {
            dark: {
              diffViewerBackground: "#0b0c10",
              diffViewerColor: "#d4d4d8",
              diffViewerTitleColor: "#a1a1aa",
              addedColor: "#d1fae5",
              removedColor: "#fecaca",
              diffViewerTitleBackground: "#111217",
              gutterBackground: "#0e0f14",
              gutterBackgroundDark: "#0b0c10",
              addedBackground: "rgba(10,172,35,0.12)",
              addedGutterBackground: "rgba(10,172,35,0.18)",
              removedBackground: "rgba(220,60,61,0.12)",
              removedGutterBackground: "rgba(220,60,61,0.18)",
              wordAddedBackground: "rgba(10,172,35,0.35)",
              wordRemovedBackground: "rgba(220,60,61,0.35)",
            },
          },
          contentText: { fontFamily: "var(--font-mono)", fontSize: "11px" },
        }}
      />
    </div>
  );
}
