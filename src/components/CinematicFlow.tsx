"use client";

import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import AmbientStage from "@/components/AmbientStage";
import { usePublicCms } from "@/components/PublicCmsProvider";
import SceneCanvas from "@/components/three/SceneCanvas";
import {
  createInitialFlowState,
  type FlowSceneState,
} from "@/components/three/Scene";

const SECTION_IDS = [
  "home",
  "about",
  "skills",
  "projects",
  "experience",
  "contact",
] as const;

/**
 * Continuous normalized progress targets (0.0 -> 1.0) matching sections:
 *   0.0 Hero -> 0.2 About -> 0.4 Skills -> 0.6 Projects -> 0.8 Experience -> 1.0 Contact/Footer
 */
const SECTION_STORY_TARGETS = [0.0, 0.2, 0.4, 0.6, 0.8, 1.0] as const;

function computeSectionAnchors(): number[] {
  if (typeof window === "undefined") {
    return [0, 0.16, 0.35, 0.56, 0.78, 1];
  }

  const maxScroll = Math.max(
    1,
    document.documentElement.scrollHeight - (window.innerHeight || 900)
  );
  const vh = window.innerHeight || 900;
  const scrollY = window.scrollY;

  const measured: Array<number | null> = SECTION_IDS.map((id, idx) => {
    if (idx === 0) return 0;
    if (idx === SECTION_IDS.length - 1) return 1;
    const el = document.getElementById(id);
    if (!el) return null;
    const absTop = el.getBoundingClientRect().top + scrollY;
    const targetY = Math.max(0, Math.min(maxScroll, absTop - vh * 0.26));
    return targetY / maxScroll;
  });

  // Fill any hidden intermediate sections monotonically between adjacent present sections
  const anchors = measured.map((val, idx) => {
    if (val !== null) return val;
    let prevIdx = idx - 1;
    while (prevIdx > 0 && measured[prevIdx] === null) prevIdx -= 1;
    let nextIdx = idx + 1;
    while (nextIdx < measured.length - 1 && measured[nextIdx] === null) nextIdx += 1;
    const prevVal = measured[prevIdx] ?? 0;
    const nextVal = measured[nextIdx] ?? 1;
    const ratio = (idx - prevIdx) / Math.max(1, nextIdx - prevIdx);
    return prevVal + (nextVal - prevVal) * ratio;
  });

  for (let i = 1; i < anchors.length - 1; i += 1) {
    if (anchors[i] <= anchors[i - 1] + 0.005) {
      anchors[i] = Math.min(0.995, anchors[i - 1] + 0.005);
    }
  }
  anchors[anchors.length - 1] = 1;

  return anchors;
}

export function mapScrollProgressToAtmosphereStory(
  rawScrollProgress: number,
  anchors: readonly number[]
): { progress: number; chapter: number } {
  const p = Math.max(0, Math.min(1, rawScrollProgress));
  const lastIdx = anchors.length - 1;

  for (let i = 0; i < lastIdx; i += 1) {
    if (p >= anchors[i] && p <= anchors[i + 1]) {
      const span = Math.max(0.001, anchors[i + 1] - anchors[i]);
      const local = (p - anchors[i]) / span;
      const storyStart = SECTION_STORY_TARGETS[i];
      const storyEnd = SECTION_STORY_TARGETS[i + 1];
      return {
        progress: storyStart + (storyEnd - storyStart) * local,
        chapter: i + local,
      };
    }
  }

  return { progress: 1, chapter: lastIdx };
}

/**
 * Single page-level persistent atmospheric background controller.
 * Scrubs one deterministic GSAP ScrollTrigger across #portfolio-content
 * without pinning or altering DOM heights, and exposes desktop pointer telemetry.
 */
export default function CinematicFlow() {
  const { skills, visibility } = usePublicCms();
  const shouldReduceMotion = Boolean(useReducedMotion());
  const [tabVisible, setTabVisible] = useState(true);

  const showSkillsRef = useRef(visibility.showSkills);

  const flowStateRef = useRef<FlowSceneState>(createInitialFlowState());
  const scrollSignalRef = useRef<(() => void) | null>(null);
  const veilRef = useRef<HTMLDivElement | null>(null);
  const contrastVeilRef = useRef<HTMLDivElement | null>(null);
  const sectionAnchorsRef = useRef<number[]>([0, 0.16, 0.35, 0.56, 0.78, 1]);

  useEffect(() => {
    if (typeof window === "undefined") return;

    gsap.registerPlugin(ScrollTrigger);

    const smoothstep = (edge0: number, edge1: number, x: number) => {
      const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
      return t * t * (3 - 2 * t);
    };

    let lastVeilOpacity = -1;
    let lastContrastOpacity = -1;
    const applyProgress = (rawScrollP: number) => {
      const mapped = mapScrollProgressToAtmosphereStory(
        rawScrollP,
        sectionAnchorsRef.current
      );
      flowStateRef.current.progress = mapped.progress;
      flowStateRef.current.chapter = mapped.chapter;
      flowStateRef.current.revision += 1;

      const pastHero = Math.max(0, Math.min(1, (mapped.chapter - 0.18) / 0.65));
      // Lift dark foreground veils cleanly while inside Technical Arsenal (#skills chapter ~2.0..2.85)
      // so illuminated 3D technology badges shine unobstructed while Scene.tsx calms background shaders behind them.
      const arsenalLift = showSkillsRef.current
        ? smoothstep(1.78, 2.02, mapped.chapter) *
          (1 - smoothstep(2.68, 2.94, mapped.chapter))
        : 0;
      const targetVeil = pastHero * (1 - arsenalLift * 0.86);
      const targetContrast = 1 - arsenalLift * 0.84;

      if (veilRef.current && Math.abs(targetVeil - lastVeilOpacity) >= 0.005) {
        lastVeilOpacity = targetVeil;
        veilRef.current.style.opacity = targetVeil.toFixed(3);
      }
      if (
        contrastVeilRef.current &&
        Math.abs(targetContrast - lastContrastOpacity) >= 0.005
      ) {
        lastContrastOpacity = targetContrast;
        contrastVeilRef.current.style.opacity = targetContrast.toFixed(3);
      }
      scrollSignalRef.current?.();
    };

    const refreshAnchors = () => {
      sectionAnchorsRef.current = computeSectionAnchors();
    };

    refreshAnchors();

    const scrubProxy = { progress: 0 };

    const ctx = gsap.context(() => {
      gsap.to(scrubProxy, {
        progress: 1,
        ease: "none",
        scrollTrigger: {
          id: "ay-scroll-atmosphere",
          trigger: "#portfolio-content",
          start: "top top",
          end: "bottom bottom",
          scrub: shouldReduceMotion ? true : 0.75,
          invalidateOnRefresh: true,
          onRefresh: (self) => {
            refreshAnchors();
            applyProgress(self.progress);
          },
          onUpdate: () => {
            applyProgress(scrubProxy.progress);
          },
        },
      });
    });

    const settleTimer = window.setTimeout(() => {
      refreshAnchors();
      ScrollTrigger.refresh();
    }, 350);

    // Debounce ResizeObserver and ignore tiny sub-2px jitter to prevent ScrollTrigger refresh loops
    let resizeTimer: number | null = null;
    let lastObservedHeight = document.getElementById("portfolio-content")?.scrollHeight ?? 0;
    const contentEl = document.getElementById("portfolio-content");
    const resizeObserver =
      contentEl && typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
          const nextHeight = contentEl.scrollHeight;
          if (Math.abs(nextHeight - lastObservedHeight) < 3) return;
          lastObservedHeight = nextHeight;
          if (resizeTimer !== null) window.clearTimeout(resizeTimer);
          resizeTimer = window.setTimeout(() => {
            resizeTimer = null;
            refreshAnchors();
            ScrollTrigger.refresh();
          }, 180);
        })
        : null;
    if (resizeObserver && contentEl) {
      resizeObserver.observe(contentEl);
    }

    const handleVisibility = () => {
      const visible = document.visibilityState !== "hidden";
      setTabVisible(visible);
      if (visible) {
        scrollSignalRef.current?.();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);

    const finePointer =
      !shouldReduceMotion &&
      window.matchMedia("(hover: hover) and (pointer: fine)").matches;

    const handlePointerMove = (e: PointerEvent) => {
      const w = Math.max(1, window.innerWidth);
      const h = Math.max(1, window.innerHeight);
      flowStateRef.current.pointerX = Math.max(0, Math.min(1, e.clientX / w));
      flowStateRef.current.pointerY = Math.max(0, Math.min(1, e.clientY / h));
      flowStateRef.current.pointerActive = true;
    };

    const handlePointerLeave = () => {
      flowStateRef.current.pointerActive = false;
    };

    if (finePointer) {
      window.addEventListener("pointermove", handlePointerMove, { passive: true });
      document.addEventListener("mouseleave", handlePointerLeave);
    }

    return () => {
      window.clearTimeout(settleTimer);
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      resizeObserver?.disconnect();
      document.removeEventListener("visibilitychange", handleVisibility);
      if (finePointer) {
        window.removeEventListener("pointermove", handlePointerMove);
        document.removeEventListener("mouseleave", handlePointerLeave);
      }
      ctx.revert();
    };
  }, [shouldReduceMotion]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    showSkillsRef.current = visibility.showSkills;
    sectionAnchorsRef.current = computeSectionAnchors();
    ScrollTrigger.refresh();
  }, [
    visibility.showAbout,
    visibility.showSkills,
    visibility.showProjects,
    visibility.showExperience,
    visibility.showAchievements,
  ]);

  return (
    <div className="cinematic-flow-root" aria-hidden="true">
      <AmbientStage veilRef={veilRef} />

      <div className="cinematic-flow-canvas-layer">
        <SceneCanvas
          active={tabVisible && !shouldReduceMotion}
          flowStateRef={flowStateRef}
          scrollSignalRef={scrollSignalRef}
          skills={skills}
        />
      </div>

      <div ref={contrastVeilRef} className="cinematic-flow-contrast-veil" />
    </div>
  );
}
