
"use client";

import dynamic from "next/dynamic";
import ErrorBoundary from "./ErrorBoundary";

const Scene = dynamic(
  () => import("./Scene"),
  {
    ssr: false,
    loading: () => (
      <div className="scene-loading">
        INITIALIZING 3D ENVIRONMENT...
      </div>
    ),
  }
);

export default function SceneCanvas() {
  return (
    <div className="scene-canvas">
      <ErrorBoundary>
        <Scene />
      </ErrorBoundary>
    </div>
  );
}
