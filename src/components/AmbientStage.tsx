"use client";

import type React from "react";

/**
 * Restrained static obsidian framing overlay paired with a scroll-reactive reading veil
 * driven directly via ref (no CSS transitions or :root style recalc loops).
 */
export default function AmbientStage({
  veilRef,
}: {
  veilRef?: React.RefObject<HTMLDivElement | null>;
}) {
  return (
    <div className="ambient-stage" aria-hidden="true">
      <div ref={veilRef} className="ambient-stage-scroll-veil" />
      <div className="ambient-stage-vignette" />
    </div>
  );
}
