"use client";

import React, { Suspense, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import ErrorBoundary, { ArchitecturalWebGLFallback } from "./ErrorBoundary";
import type { FlowSceneState } from "./Scene";
import type { PublicCmsSkillCategory } from "@/lib/public-cms-types";

const Scene = dynamic(() => import("./Scene"), {
  ssr: false,
  loading: () => <ArchitecturalWebGLFallback />,
});

interface SceneCanvasProps {
  active?: boolean;
  flowStateRef: React.MutableRefObject<FlowSceneState>;
  scrollSignalRef?: React.MutableRefObject<(() => void) | null>;
  skills?: PublicCmsSkillCategory[];
}

function detectWebGLSupport(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const canvas = document.createElement("canvas");
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext("webgl2") ||
          canvas.getContext("webgl") ||
          canvas.getContext("experimental-webgl"))
    );
  } catch {
    return false;
  }
}

export default function SceneCanvas({
  active = true,
  flowStateRef,
  scrollSignalRef,
  skills = [],
}: SceneCanvasProps) {
  const [webglReady, setWebglReady] = useState(true);
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    setWebglReady(detectWebGLSupport());

    const mq = window.matchMedia("(max-width: 767px)");
    const updateViewport = () => setIsMobile(mq.matches);
    updateViewport();

    mq.addEventListener("change", updateViewport);
    return () => mq.removeEventListener("change", updateViewport);
  }, []);

  if (!webglReady) {
    return (
      <div className="scene-canvas">
        <ArchitecturalWebGLFallback />
      </div>
    );
  }

  return (
    <div className="scene-canvas">
      <ErrorBoundary fallback={<ArchitecturalWebGLFallback />}>
        <Suspense fallback={<ArchitecturalWebGLFallback />}>
          <Scene
            active={active}
            isMobile={isMobile}
            flowStateRef={flowStateRef}
            scrollSignalRef={scrollSignalRef}
            skills={skills}
          />
        </Suspense>
      </ErrorBoundary>
    </div>
  );
}
