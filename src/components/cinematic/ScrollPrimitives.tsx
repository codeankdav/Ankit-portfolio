"use client";

import React, {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import {
  motion,
  useMotionValue,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
} from "motion/react";

const CINEMATIC_EASE = [0.16, 1, 0.3, 1] as const;

const emptySubscribe = () => () => {};

/**
 * Hydration-safe wrapper around Motion's useReducedMotion().
 * Returns `false` on SSR and initial hydration pass so server/client DOM match byte-for-byte,
 * preventing React #418 hydration mismatches when `prefers-reduced-motion: reduce` is active.
 */
export function useHydratedReducedMotion(): boolean {
  const reduced = useReducedMotion();
  const hydrated = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
  return hydrated ? Boolean(reduced) : false;
}

let scrollTriggerRegistered = false;
export function ensureScrollTrigger() {
  if (!scrollTriggerRegistered && typeof window !== "undefined") {
    gsap.registerPlugin(ScrollTrigger);
    scrollTriggerRegistered = true;
  }
}

/**
 * Returns true when expensive 3D transforms should automatically downgrade
 * (e.g., low-core CPU / constrained hardware) while preserving readable layout.
 */
export function isLowPowerDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  const cores = navigator.hardwareConcurrency;
  if (typeof cores === "number" && cores > 0 && cores <= 2) return true;
  return false;
}

/**
 * Zero-re-render desktop pointer 3D tilt + controlled magnetic offset + spotlight CSS variables.
 * Uses GSAP quickTo on DOM elements cleanly outside React state and degrades gracefully on touch/reduced-motion.
 */
export function usePointer3DTilt(
  cardRef: React.RefObject<HTMLElement | null>,
  options: {
    maxTilt?: number;
    magnetic?: number;
    lift?: number;
    innerSelector?: string;
    innerParallax?: number;
    sensorRef?: React.RefObject<HTMLElement | null>;
  } = {}
) {
  const {
    maxTilt = 7,
    magnetic = 4,
    lift = 4,
    innerSelector,
    innerParallax = 10,
    sensorRef,
  } = options;

  const rotXTo = useRef<gsap.QuickToFunc | null>(null);
  const rotYTo = useRef<gsap.QuickToFunc | null>(null);
  const xTo = useRef<gsap.QuickToFunc | null>(null);
  const yTo = useRef<gsap.QuickToFunc | null>(null);
  const innerXTo = useRef<gsap.QuickToFunc | null>(null);
  const innerYTo = useRef<gsap.QuickToFunc | null>(null);
  const canHoverRef = useRef(false);

  useEffect(() => {
    const el = cardRef.current;
    if (!el || typeof window === "undefined") return;

    const fineQuery = window.matchMedia("(hover: hover) and (pointer: fine)");
    const reduceQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

    const syncCap = () => {
      canHoverRef.current = fineQuery.matches && !reduceQuery.matches && !isLowPowerDevice();
    };
    syncCap();
    fineQuery.addEventListener("change", syncCap);
    reduceQuery.addEventListener("change", syncCap);

    rotXTo.current = gsap.quickTo(el, "rotationX", { duration: 0.35, ease: "power3.out" });
    rotYTo.current = gsap.quickTo(el, "rotationY", { duration: 0.35, ease: "power3.out" });
    xTo.current = gsap.quickTo(el, "x", { duration: 0.38, ease: "power3.out" });
    yTo.current = gsap.quickTo(el, "y", { duration: 0.38, ease: "power3.out" });

    if (innerSelector) {
      const innerEl = el.querySelector<HTMLElement>(innerSelector);
      if (innerEl) {
        innerXTo.current = gsap.quickTo(innerEl, "x", { duration: 0.4, ease: "power3.out" });
        innerYTo.current = gsap.quickTo(innerEl, "y", { duration: 0.4, ease: "power3.out" });
      }
    }

    return () => {
      fineQuery.removeEventListener("change", syncCap);
      reduceQuery.removeEventListener("change", syncCap);
      gsap.set(el, { clearProps: "rotationX,rotationY,x,y" });
      if (innerSelector) {
        const innerEl = el.querySelector<HTMLElement>(innerSelector);
        if (innerEl) gsap.set(innerEl, { clearProps: "x,y" });
      }
    };
  }, [cardRef, innerSelector]);

  const onPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const el = cardRef.current;
    if (!canHoverRef.current || !el) return;
    if (e.pointerType && e.pointerType !== "mouse") return;
    // Measure pointer geometry against the stationary outer wrapper when provided
    // so 3D rotation on `el` never shifts hit coordinates or triggers pointerleave jitter.
    const measureEl = sensorRef?.current ?? el;
    const rect = measureEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const nx = (e.clientX - rect.left) / rect.width - 0.5; // -0.5..0.5
    const ny = (e.clientY - rect.top) / rect.height - 0.5;

    rotYTo.current?.(nx * maxTilt * 2);
    rotXTo.current?.(-ny * maxTilt * 2);
    xTo.current?.(nx * magnetic * 2);
    yTo.current?.(ny * magnetic * 2 - lift);

    innerXTo.current?.(nx * innerParallax * 2);
    innerYTo.current?.(ny * innerParallax * 2);

    el.style.setProperty("--spot-x", `${((e.clientX - rect.left) / rect.width) * 100}%`);
    el.style.setProperty("--spot-y", `${((e.clientY - rect.top) / rect.height) * 100}%`);
  };

  const onPointerLeave = () => {
    rotXTo.current?.(0);
    rotYTo.current?.(0);
    xTo.current?.(0);
    yTo.current?.(0);
    innerXTo.current?.(0);
    innerYTo.current?.(0);
  };

  return { onPointerMove, onPointerLeave };
}

/**
 * Unified GSAP ScrollTrigger lifecycle hook with responsive matchMedia choreography.
 * Automatically disables scrubbing under `prefers-reduced-motion: reduce`, downgrades
 * heavy Z-axis perspective transforms on mobile or constrained devices, and cleans up on unmount.
 */
export function useScrollChoreography(
  scopeRef: React.RefObject<HTMLElement | null>,
  build: (args: { isDesktop: boolean; enable3D: boolean; root: HTMLElement }) => void,
  deps: React.DependencyList = []
) {
  const shouldReduceMotion = useHydratedReducedMotion();

  useEffect(() => {
    const root = scopeRef.current;
    if (!root || shouldReduceMotion || typeof window === "undefined") return;

    ensureScrollTrigger();
    const lite3D = isLowPowerDevice();
    const mm = gsap.matchMedia();

    mm.add(
      {
        isDesktop: "(min-width: 861px) and (prefers-reduced-motion: no-preference)",
        isMobile: "(max-width: 860px) and (prefers-reduced-motion: no-preference)",
      },
      (context) => {
        const isDesktop = Boolean(context.conditions?.isDesktop);
        const enable3D = isDesktop && !lite3D;
        build({ isDesktop, enable3D, root });
      },
      scopeRef
    );

    return () => {
      mm.revert();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shouldReduceMotion, ...deps]);
}

interface SplitWordRevealProps {
  text: string;
  className?: string;
  wordClassName?: string;
  scrubScroll?: boolean;
  mountImmediate?: boolean;
  delay?: number;
  wordStagger?: number;
  letterSpacingSettle?: boolean;
  sweepOnView?: boolean;
  depth3D?: boolean;
  dataGroup?: string;
}

/**
 * Accessible word-by-word heading reveal with optional 3D Z/rotateX unfolding
 * and restrained electric-blue scroll illumination peak-and-settle.
 */
export function SplitWordReveal({
  text,
  className = "",
  wordClassName = "",
  scrubScroll = false,
  mountImmediate = false,
  delay = 0,
  wordStagger = 0.08,
  letterSpacingSettle = false,
  sweepOnView = false,
  depth3D = true,
  dataGroup,
}: SplitWordRevealProps) {
  const containerRef = useRef<HTMLSpanElement>(null);
  const shouldReduceMotion = useHydratedReducedMotion();
  const words = useMemo(() => text.split(" "), [text]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || shouldReduceMotion || !scrubScroll || mountImmediate) return;

    ensureScrollTrigger();
    const wordEls = Array.from(el.querySelectorAll<HTMLElement>(".split-word-item"));
    if (wordEls.length === 0) return;

    const mm = gsap.matchMedia();
    const lite = isLowPowerDevice();

    mm.add(
      {
        isDesktop: "(min-width: 861px) and (prefers-reduced-motion: no-preference)",
        isMobile: "(max-width: 860px) and (prefers-reduced-motion: no-preference)",
      },
      (context) => {
        const use3D = Boolean(context.conditions?.isDesktop) && depth3D && !lite;

        const tl = gsap.timeline({
          scrollTrigger: {
            trigger: el,
            start: "top 90%",
            end: "top 44%",
            scrub: 0.6,
            invalidateOnRefresh: true,
          },
        });

        if (letterSpacingSettle) {
          tl.fromTo(
            el,
            { letterSpacing: "0.03em" },
            { letterSpacing: "-0.03em", duration: 0.9, ease: "none" },
            0
          );
        }

        wordEls.forEach((wordEl, idx) => {
          const at = idx * 0.14;
          const zStart = use3D ? (idx % 2 === 0 ? -90 : 70) : 0;
          const rotXStart = use3D ? (idx % 2 === 0 ? -24 : 18) : 0;
          const rotYStart = use3D ? (idx % 2 === 0 ? 12 : -12) : 0;

          tl.fromTo(
            wordEl,
            {
              opacity: 0.45,
              y: 16,
              z: zStart,
              rotateX: rotXStart,
              rotateY: rotYStart,
              filter: "blur(2.5px)",
              textShadow: "0 0 0px rgba(59, 130, 246, 0)",
            },
            {
              opacity: 1,
              y: 0,
              z: 0,
              rotateX: 0,
              rotateY: 0,
              filter: "blur(0px)",
              textShadow:
                "0 0 22px rgba(96, 165, 250, 0.46), 0 0 8px rgba(244, 247, 252, 0.28)",
              duration: 0.48,
              ease: "power2.out",
            },
            at
          ).to(
            wordEl,
            {
              textShadow: "0 8px 22px rgba(4, 9, 24, 0.55)",
              duration: 0.36,
              ease: "power1.out",
            },
            at + 0.44
          );
        });
      },
      containerRef
    );

    return () => mm.revert();
  }, [depth3D, letterSpacingSettle, mountImmediate, scrubScroll, shouldReduceMotion, text]);

  return (
    <span
      ref={containerRef}
      className={`split-word-root ${sweepOnView ? "has-light-sweep" : ""} ${className}`.trim()}
    >
      <span className="sr-only">{text}</span>
      <span aria-hidden="true" className="split-word-visual">
        {words.map((word, idx) =>
          scrubScroll || dataGroup ? (
            <React.Fragment key={`${word}-${idx}`}>
              <span
                data-word-idx={idx}
                data-word-group={dataGroup}
                className={`split-word-item ${wordClassName}`.trim()}
              >
                {word}
              </span>
              {idx < words.length - 1 ? " " : null}
            </React.Fragment>
          ) : (
            <React.Fragment key={`${word}-${idx}`}>
              <motion.span
                data-word-idx={idx}
                className={`split-word-item ${wordClassName}`.trim()}
                initial={
                  shouldReduceMotion
                    ? false
                    : { opacity: 0.15, y: 16, rotateX: -20, filter: "blur(2.5px)" }
                }
                {...(mountImmediate
                  ? { animate: { opacity: 1, y: 0, rotateX: 0, filter: "blur(0px)" } }
                  : {
                      whileInView: { opacity: 1, y: 0, rotateX: 0, filter: "blur(0px)" },
                      viewport: { once: true, amount: 0.14 },
                    })}
                transition={{
                  duration: shouldReduceMotion ? 0 : 0.62,
                  delay: shouldReduceMotion ? 0 : delay + idx * wordStagger,
                  ease: CINEMATIC_EASE,
                }}
              >
                {word}
              </motion.span>
              {idx < words.length - 1 ? " " : null}
            </React.Fragment>
          )
        )}
      </span>
      {sweepOnView && !shouldReduceMotion && (
        <motion.span
          className="text-light-sweep"
          aria-hidden="true"
          initial={{ x: "-120%", opacity: 0 }}
          whileInView={{ x: "145%", opacity: [0, 0.82, 0] }}
          viewport={{ once: true, amount: 0.2 }}
          transition={{ duration: 1.25, delay: 0.2, ease: CINEMATIC_EASE }}
        />
      )}
    </span>
  );
}

interface AlternatingEntranceProps {
  children: React.ReactNode;
  direction?: "left" | "right" | "up";
  delay?: number;
  className?: string;
}

export function AlternatingEntrance({
  children,
  direction = "left",
  delay = 0,
  className = "",
}: AlternatingEntranceProps) {
  const shouldReduceMotion = useHydratedReducedMotion();
  const initialOffset =
    direction === "left"
      ? { opacity: 0.08, x: -24, y: 0 }
      : direction === "right"
        ? { opacity: 0.08, x: 24, y: 0 }
        : { opacity: 0.08, x: 0, y: 20 };

  return (
    <motion.div
      className={className}
      initial={shouldReduceMotion ? false : initialOffset}
      whileInView={{ opacity: 1, x: 0, y: 0 }}
      viewport={{ once: true, amount: 0.08 }}
      transition={{
        duration: shouldReduceMotion ? 0 : 0.66,
        delay: shouldReduceMotion ? 0 : delay,
        ease: CINEMATIC_EASE,
      }}
    >
      {children}
    </motion.div>
  );
}

interface LineByLineRevealProps {
  lines: readonly React.ReactNode[];
  className?: string;
  lineClassName?: string;
  delay?: number;
  stagger?: number;
  mountImmediate?: boolean;
}

const lineContainerVariants = {
  hidden: { opacity: 1 },
  visible: ({ delay, stagger }: { delay: number; stagger: number }) => ({
    opacity: 1,
    transition: {
      delayChildren: delay,
      staggerChildren: stagger,
    },
  }),
};

const lineItemVariants = {
  hidden: { opacity: 0.14, y: 12, filter: "blur(2px)" },
  visible: {
    opacity: 1,
    y: 0,
    filter: "blur(0px)",
    transition: { duration: 0.56, ease: CINEMATIC_EASE },
  },
};

export function LineByLineReveal({
  lines,
  className = "",
  lineClassName = "",
  delay = 0,
  stagger = 0.085,
  mountImmediate = false,
}: LineByLineRevealProps) {
  const shouldReduceMotion = useHydratedReducedMotion();

  if (shouldReduceMotion) {
    return (
      <span className={`line-reveal-stack block ${className}`.trim()}>
        {lines.map((line, i) => (
          <span key={i} className={`line-reveal-item block ${lineClassName}`.trim()}>
            {line}
          </span>
        ))}
      </span>
    );
  }

  return (
    <motion.span
      className={`line-reveal-stack block ${className}`.trim()}
      custom={{ delay, stagger }}
      variants={lineContainerVariants}
      initial="hidden"
      {...(mountImmediate
        ? { animate: "visible" }
        : { whileInView: "visible", viewport: { once: true, amount: 0.06 } })}
    >
      {lines.map((line, i) => (
        <motion.span
          key={i}
          className={`line-reveal-item block ${lineClassName}`.trim()}
          variants={lineItemVariants}
        >
          {line}
        </motion.span>
      ))}
    </motion.span>
  );
}

interface HighlightKeywordsProps {
  text: string;
  keywords: readonly string[];
  className?: string;
  tone?: "cyan" | "gradient";
  travelling?: boolean;
}

/**
 * Splits prose safely around keyword spans and applies cool-white / electric-blue emphasis,
 * peaking calmly on scroll before settling so body copy stays easy to read.
 */
export function HighlightKeywords({
  text,
  keywords,
  className = "",
  tone = "cyan",
  travelling = false,
}: HighlightKeywordsProps) {
  const containerRef = useRef<HTMLSpanElement>(null);
  const shouldReduceMotion = useHydratedReducedMotion();

  const segments = useMemo(() => {
    if (!keywords.length) return [{ text, hit: false }];
    const escaped = keywords
      .slice()
      .sort((a, b) => b.length - a.length)
      .map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    const regex = new RegExp(`(${escaped.join("|")})`, "gi");
    const parts = text.split(regex);
    return parts
      .filter((p) => p.length > 0)
      .map((part) => ({
        text: part,
        hit: keywords.some((k) => k.toLowerCase() === part.toLowerCase()),
      }));
  }, [keywords, text]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || !travelling || shouldReduceMotion) return;

    ensureScrollTrigger();
    const hits = Array.from(el.querySelectorAll<HTMLElement>(".keyword-luminous"));
    if (hits.length === 0) return;

    const ctx = gsap.context(() => {
      const tl = gsap.timeline({
        scrollTrigger: {
          trigger: el,
          start: "top 86%",
          end: "top 38%",
          scrub: 0.55,
          invalidateOnRefresh: true,
        },
      });
      hits.forEach((hitEl, idx) => {
        const at = idx * 0.25;
        tl.fromTo(
          hitEl,
          {
            color: "rgba(244, 247, 252, 0.86)",
            textShadow: "0 0 0px rgba(96, 165, 250, 0)",
          },
          {
            color: "#93c5fd",
            textShadow:
              "0 0 16px rgba(59, 130, 246, 0.45), 0 0 6px rgba(244, 247, 252, 0.25)",
            duration: 0.4,
            ease: "power2.out",
          },
          at
        ).to(
          hitEl,
          {
            color: "#f4f7fc",
            textShadow: "0 0 8px rgba(96, 165, 250, 0.18)",
            duration: 0.45,
            ease: "power1.out",
          },
          at + 0.38
        );
      });
    }, containerRef);

    return () => ctx.revert();
  }, [keywords, text, travelling, shouldReduceMotion]);

  return (
    <span ref={containerRef} className={className}>
      {segments.map((seg, i) =>
        seg.hit ? (
          <span
            key={i}
            className={`keyword-luminous tone-${tone} is-lit ${travelling ? "is-travelling" : ""}`.trim()}
          >
            {seg.text}
          </span>
        ) : (
          <React.Fragment key={i}>{seg.text}</React.Fragment>
        )
      )}
    </span>
  );
}

interface ProgressiveParagraphProps {
  children: React.ReactNode;
  className?: string;
  delay?: number;
  amount?: number;
}

export function ProgressiveParagraph({
  children,
  className = "",
  delay = 0,
  amount = 0.08,
}: ProgressiveParagraphProps) {
  const shouldReduceMotion = useHydratedReducedMotion();

  return (
    <motion.div
      className={className}
      initial={shouldReduceMotion ? false : { opacity: 0.14, y: 14 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount }}
      transition={{
        duration: shouldReduceMotion ? 0 : 0.6,
        delay: shouldReduceMotion ? 0 : delay,
        ease: CINEMATIC_EASE,
      }}
    >
      {children}
    </motion.div>
  );
}

interface AccentPhraseProps {
  children: React.ReactNode;
  delay?: number;
}

export function AccentPhrase({ children, delay = 0.18 }: AccentPhraseProps) {
  const shouldReduceMotion = useHydratedReducedMotion();

  return (
    <span className="about-inline-accent">
      {children}
      <motion.span
        className="about-inline-accent-bar"
        aria-hidden="true"
        initial={shouldReduceMotion ? false : { scaleX: 0, opacity: 0.4 }}
        whileInView={{ scaleX: 1, opacity: 1 }}
        viewport={{ once: true, amount: 0.2 }}
        transition={{
          duration: shouldReduceMotion ? 0 : 0.72,
          delay: shouldReduceMotion ? 0 : delay,
          ease: CINEMATIC_EASE,
        }}
      />
    </span>
  );
}

interface IlluminatedHeadingProps {
  children: React.ReactNode;
  className?: string;
  tone?: "violet" | "cyan" | "dual";
}

export function IlluminatedHeading({
  children,
  className = "",
  tone = "cyan",
}: IlluminatedHeadingProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const shouldReduceMotion = useHydratedReducedMotion();
  const [hovered, setHovered] = useState(false);

  const glowX = useMotionValue(0);
  const glowY = useMotionValue(0);
  const smoothX = useSpring(glowX, { stiffness: 160, damping: 24 });
  const smoothY = useSpring(glowY, { stiffness: 160, damping: 24 });

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (shouldReduceMotion || !containerRef.current) return;
    if (
      typeof window !== "undefined" &&
      !window.matchMedia("(hover: hover) and (pointer: fine)").matches
    ) {
      return;
    }
    const rect = containerRef.current.getBoundingClientRect();
    glowX.set(e.clientX - rect.left);
    glowY.set(e.clientY - rect.top);
  };

  return (
    <div
      ref={containerRef}
      onMouseMove={handleMouseMove}
      onMouseEnter={() => !shouldReduceMotion && setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className={`illuminated-heading tone-${tone} ${className}`.trim()}
    >
      <span className="illuminated-heading-bloom" aria-hidden="true" />
      {hovered && !shouldReduceMotion && (
        <motion.span
          className="illuminated-heading-spotlight"
          aria-hidden="true"
          style={{ x: smoothX, y: smoothY }}
        />
      )}
      <div className="illuminated-heading-content">{children}</div>
    </div>
  );
}

interface SectionAtmosphereProps {
  variant?: "about" | "skills" | "projects" | "experience" | "contact";
  className?: string;
}

export function SectionAtmosphere({
  variant = "about",
  className = "",
}: SectionAtmosphereProps) {
  const ref = useRef<HTMLDivElement>(null);
  const shouldReduceMotion = useHydratedReducedMotion();

  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start end", "end start"],
  });

  const opacity = useTransform(scrollYProgress, [0, 0.24, 0.76, 1], [0.18, 0.9, 0.9, 0.18]);

  return (
    <div
      ref={ref}
      className={`section-atmosphere variant-${variant} ${className}`.trim()}
      aria-hidden="true"
    >
      <motion.div
        className="section-atmosphere-glow"
        style={shouldReduceMotion ? undefined : { opacity }}
      />
    </div>
  );
}

interface SectionConduitProps {
  position?: "top" | "bottom";
  tone?: "violet" | "cyan";
  label?: string;
  bridgeTitle?: string;
}

export function SectionConduit({
  position = "top",
  tone = "cyan",
  label,
  bridgeTitle,
}: SectionConduitProps) {
  const ref = useRef<HTMLDivElement>(null);
  const shouldReduceMotion = useHydratedReducedMotion();

  useScrollChoreography(
    ref,
    ({ enable3D, root }) => {
      const line = root.querySelector<HTMLElement>(".section-conduit-line");
      const node = root.querySelector<HTMLElement>(".section-conduit-node");
      const bridge = root.querySelector<HTMLElement>(".section-conduit-bridge");

      const tl = gsap.timeline({
        scrollTrigger: {
          trigger: root,
          start: "top 94%",
          end: "bottom 35%",
          scrub: 0.65,
          invalidateOnRefresh: true,
        },
      });

      if (line) {
        tl.fromTo(line, { scaleY: 0.15 }, { scaleY: 1, duration: 1, ease: "none" }, 0);
      }
      if (node) {
        tl.fromTo(node, { y: -18, opacity: 0.35 }, { y: 18, opacity: 1, duration: 1, ease: "none" }, 0);
      }
      if (bridge) {
        tl.fromTo(
          bridge,
          {
            xPercent: -6,
            rotateX: enable3D ? 22 : 0,
            z: enable3D ? -45 : 0,
            opacity: 0.4,
            letterSpacing: "0.26em",
          },
          {
            xPercent: 4,
            rotateX: 0,
            z: 0,
            opacity: 0.95,
            letterSpacing: "0.14em",
            duration: 1,
            ease: "none",
          },
          0
        );
      }
    },
    []
  );

  return (
    <div
      ref={ref}
      className={`section-conduit pos-${position} tone-${tone}`}
      aria-hidden="true"
    >
      <span className="section-conduit-halo" />
      <span className="section-conduit-line" />
      <span className="section-conduit-node" />
      {label && <span className="section-conduit-label">{label}</span>}
      {bridgeTitle && !shouldReduceMotion && (
        <span className="section-conduit-bridge">{bridgeTitle}</span>
      )}
    </div>
  );
}
