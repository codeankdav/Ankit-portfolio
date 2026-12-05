"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import gsap from "gsap";
import {
  motion,
  useMotionTemplate,
  useMotionValue,
  useSpring,
} from "motion/react";
import HeroAmbientBackground from "@/components/HeroAmbientBackground";
import MagneticButton from "@/components/MagneticButton";
import { usePublicCms } from "@/components/PublicCmsProvider";
import {
  isLowPowerDevice,
  useHydratedReducedMotion,
  useScrollChoreography,
} from "@/components/cinematic/ScrollPrimitives";
import {
  HERO_TRIAD_ITEMS,
  setHeroTriadHitTarget,
  setHeroTriadHover,
  type HeroTriadId,
} from "@/components/three/heroStageRuntime";

const CINEMATIC_EASE = [0.16, 1, 0.3, 1] as const;

const DEFAULT_HERO_INTRO =
  "transforming ideas into interactive digital experiences through code, design and technology.";

function parseLine1Words(line: string): Array<{ key: string; text: string; muted: boolean }> {
  const tokens = line.trim().split(/\s+/).filter(Boolean);
  return tokens.map((text, idx) => ({
    key: `${text}-${idx}`,
    text,
    muted: tokens.length > 1 ? idx === tokens.length - 1 : false,
  }));
}

function parseLine2Words(
  line: string
): Array<{ key: string; text: string; bareText: string; hasDot: boolean; accent: boolean }> {
  const tokens = line.trim().split(/\s+/).filter(Boolean);
  return tokens.map((text, idx) => {
    const accent = idx === tokens.length - 1;
    const hasDot = accent && text.endsWith(".");
    const bareText = hasDot ? text.slice(0, -1) : text;
    return {
      key: `${text}-${idx}`,
      text,
      bareText,
      hasDot,
      accent,
    };
  });
}

export default function Hero() {
  const { hero, protectedIdentity } = usePublicCms();
  const containerRef = useRef<HTMLElement>(null);
  const [heroVisible, setHeroVisible] = useState(true);
  const [hoveredTriad, setHoveredTriad] = useState<HeroTriadId | null>(null);
  const shouldReduceMotion = useHydratedReducedMotion();
  const lite3D = isLowPowerDevice();

  const nameChars = useMemo(
    () => Array.from(protectedIdentity.ownerNameUpper),
    [protectedIdentity.ownerNameUpper]
  );

  const line1Words = useMemo(
    () => parseLine1Words(hero.headlineLine1),
    [hero.headlineLine1]
  );

  const line2Words = useMemo(
    () => parseLine2Words(hero.headlineLine2),
    [hero.headlineLine2]
  );

  const isLongHeadline =
    hero.headlineLine1.length > 29 ||
    hero.headlineLine2.length > 24 ||
    line1Words.length > 5 ||
    line2Words.length > 4;

  const fullHeadlineSrOnly = [hero.headlineLine1, hero.headlineLine2]
    .map((s) => s.trim())
    .filter(Boolean)
    .join(" ");

  const l1XTo = useRef<gsap.QuickToFunc | null>(null);
  const l1YTo = useRef<gsap.QuickToFunc | null>(null);
  const l1RotYTo = useRef<gsap.QuickToFunc | null>(null);
  const l2XTo = useRef<gsap.QuickToFunc | null>(null);
  const l2YTo = useRef<gsap.QuickToFunc | null>(null);
  const l2RotYTo = useRef<gsap.QuickToFunc | null>(null);
  const lowerXTo = useRef<gsap.QuickToFunc | null>(null);
  const lowerYTo = useRef<gsap.QuickToFunc | null>(null);
  const canHoverDepthRef = useRef(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        setHeroVisible(entry.isIntersecting);
      },
      { threshold: 0.05 }
    );
    observer.observe(el);

    const fineQuery = window.matchMedia("(hover: hover) and (pointer: fine)");
    const reduceQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const syncCap = () => {
      canHoverDepthRef.current =
        fineQuery.matches && !reduceQuery.matches && !isLowPowerDevice();
    };
    syncCap();
    fineQuery.addEventListener("change", syncCap);
    reduceQuery.addEventListener("change", syncCap);

    const p1 = el.querySelector<HTMLElement>(".hero-plane-1-parallax");
    const p2 = el.querySelector<HTMLElement>(".hero-plane-2-parallax");
    const lower = el.querySelector<HTMLElement>(".hero-lower-parallax");

    if (p1) {
      l1XTo.current = gsap.quickTo(p1, "x", { duration: 0.52, ease: "power3.out" });
      l1YTo.current = gsap.quickTo(p1, "y", { duration: 0.52, ease: "power3.out" });
      l1RotYTo.current = gsap.quickTo(p1, "rotationY", { duration: 0.52, ease: "power3.out" });
    }
    if (p2) {
      l2XTo.current = gsap.quickTo(p2, "x", { duration: 0.45, ease: "power3.out" });
      l2YTo.current = gsap.quickTo(p2, "y", { duration: 0.45, ease: "power3.out" });
      l2RotYTo.current = gsap.quickTo(p2, "rotationY", { duration: 0.45, ease: "power3.out" });
    }
    if (lower) {
      lowerXTo.current = gsap.quickTo(lower, "x", { duration: 0.55, ease: "power3.out" });
      lowerYTo.current = gsap.quickTo(lower, "y", { duration: 0.55, ease: "power3.out" });
    }

    return () => {
      setHeroTriadHover(null);
      observer.disconnect();
      fineQuery.removeEventListener("change", syncCap);
      reduceQuery.removeEventListener("change", syncCap);
    };
  }, []);

  useEffect(() => {
    setHeroTriadHover(hoveredTriad);
  }, [hoveredTriad]);

  // Scroll-synchronized depth separation & continuous transition into About
  useScrollChoreography(
    containerRef,
    ({ isDesktop, enable3D, root }) => {
      const stage = root.querySelector<HTMLElement>(".hero-studio-grid");
      const identityRow = root.querySelector<HTMLElement>(".hero-identity-row");
      const tier1 = root.querySelector<HTMLElement>(".hero-scroll-plane-1");
      const tier2 = root.querySelector<HTMLElement>(".hero-scroll-plane-2");
      const lowerScroll = root.querySelector<HTMLElement>(".hero-scroll-lower");
      const stem = root.querySelector<HTMLElement>(".hero-scroll-stem-wrap");

      const tl = gsap.timeline({
        scrollTrigger: {
          trigger: root,
          start: "top top",
          end: "bottom 8%",
          scrub: 0.65,
          invalidateOnRefresh: true,
        },
      });

      if (stage && enable3D) {
        tl.to(
          stage,
          {
            rotateX: 6.5,
            transformOrigin: "center 52%",
            ease: "none",
          },
          0
        );
      }

      if (identityRow) {
        tl.to(
          identityRow,
          { yPercent: -26, opacity: 0.14, ease: "none" },
          0
        );
      }

      if (tier1) {
        tl.to(
          tier1,
          {
            xPercent: isDesktop ? -6 : -3,
            yPercent: isDesktop ? -20 : -12,
            z: enable3D ? -155 : 0,
            rotateY: enable3D ? -9 : 0,
            scale: 0.91,
            opacity: 0.09,
            ease: "none",
          },
          0
        );
      }

      if (tier2) {
        tl.to(
          tier2,
          {
            xPercent: isDesktop ? 5 : 2,
            yPercent: isDesktop ? -8 : -4,
            z: enable3D ? 85 : 0,
            rotateY: enable3D ? 7 : 0,
            scale: isDesktop ? 1.04 : 1.01,
            opacity: 0.1,
            ease: "none",
          },
          0
        );
      }

      if (lowerScroll) {
        tl.to(
          lowerScroll,
          {
            yPercent: -22,
            z: enable3D ? -55 : 0,
            opacity: 0.07,
            ease: "none",
          },
          0
        );
      }

      if (stem) {
        tl.to(stem, { y: 16, opacity: 0, ease: "none" }, 0);
      }
    },
    []
  );

  const spotX = useMotionValue(34);
  const spotY = useMotionValue(46);
  const smoothSpotX = useSpring(spotX, { stiffness: 135, damping: 24 });
  const smoothSpotY = useSpring(spotY, { stiffness: 135, damping: 24 });
  const pointerSpotlight = useMotionTemplate`radial-gradient(640px circle at ${smoothSpotX}% ${smoothSpotY}%, rgba(56, 189, 248, 0.12), rgba(148, 163, 184, 0.04) 44%, transparent 74%)`;

  const handleHeroPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (shouldReduceMotion || !heroVisible || !containerRef.current) return;
    if (e.pointerType && e.pointerType !== "mouse") return;
    const rect = containerRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    spotX.set((nx + 0.5) * 100);
    spotY.set((ny + 0.5) * 100);

    if (canHoverDepthRef.current) {
      l1XTo.current?.(-nx * 11);
      l1YTo.current?.(-ny * 6);
      l1RotYTo.current?.(-nx * 2);
      l2XTo.current?.(nx * 15);
      l2YTo.current?.(ny * 7);
      l2RotYTo.current?.(nx * 3.2);
      lowerXTo.current?.(nx * 8);
      lowerYTo.current?.(ny * 4);
    }
  };

  const handleHeroPointerLeave = () => {
    l1XTo.current?.(0);
    l1YTo.current?.(0);
    l1RotYTo.current?.(0);
    l2XTo.current?.(0);
    l2YTo.current?.(0);
    l2RotYTo.current?.(0);
    lowerXTo.current?.(0);
    lowerYTo.current?.(0);
  };

  return (
    <section
      ref={containerRef}
      onPointerMove={handleHeroPointerMove}
      onPointerLeave={handleHeroPointerLeave}
      className="hero hero-studio-viewport"
      id="home"
    >
      <HeroAmbientBackground />

      {!shouldReduceMotion && (
        <motion.div
          className="hero-pointer-wash"
          aria-hidden="true"
          style={{ backgroundImage: pointerSpotlight }}
        />
      )}

      <div className="hero-readability-scrim" aria-hidden="true" />

      {/* Transparent Projected Hit Targets for Subtle Right-Side Hover Lighting */}
      <div className="hero-triad-overlay" aria-hidden="true">
        {HERO_TRIAD_ITEMS.map((item) => (
          <button
            key={item.id}
            ref={(el) => {
              setHeroTriadHitTarget(item.id, el);
            }}
            type="button"
            tabIndex={-1}
            className="hero-triad-hit"
            onPointerEnter={() => setHoveredTriad(item.id)}
            onPointerLeave={() => setHoveredTriad(null)}
          />
        ))}
      </div>

      <div className="hero-studio-shell">
        <div className="hero-studio-grid hero-3d-perspective">
          {/* Integrated Editorial Identity Line — Sequential Letter Reveal + Light Sweep */}
          <motion.div
            className="hero-identity-row"
            initial={shouldReduceMotion ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: shouldReduceMotion ? 0 : 0.6, ease: CINEMATIC_EASE }}
          >
            <motion.span
              className="hero-role-rule"
              aria-hidden="true"
              initial={shouldReduceMotion ? false : { scaleX: 0 }}
              animate={{ scaleX: 1 }}
              transition={{ duration: shouldReduceMotion ? 0 : 0.72, delay: 0.08, ease: CINEMATIC_EASE }}
            />

            <span className="hero-identity-name-wrap">
              <span className="sr-only">{protectedIdentity.ownerName}</span>
              <span className="hero-identity-name" aria-hidden="true">
                {nameChars.map((ch, idx) => (
                  <span
                    key={`${ch}-${idx}`}
                    className={`hero-name-char-clip ${ch === " " ? "is-space" : ""}`}
                  >
                    <motion.span
                      className="hero-name-char"
                      initial={
                        shouldReduceMotion
                          ? false
                          : { opacity: 0, y: 12 }
                      }
                      animate={{ opacity: 1, y: 0 }}
                      transition={{
                        duration: shouldReduceMotion ? 0 : 0.48,
                        delay: shouldReduceMotion ? 0 : 0.06 + idx * 0.026,
                        ease: CINEMATIC_EASE,
                      }}
                    >
                      {ch === " " ? "\u00A0" : ch}
                    </motion.span>
                  </span>
                ))}
              </span>

              {!shouldReduceMotion && (
                <motion.span
                  className="hero-name-sweep"
                  aria-hidden="true"
                  initial={{ x: "-130%", opacity: 0 }}
                  animate={{ x: "145%", opacity: [0, 0.85, 0.9, 0] }}
                  transition={{
                    duration: 0.95,
                    delay: 0.56,
                    ease: [0.22, 1, 0.36, 1],
                  }}
                />
              )}
            </span>

            {hero.roleTag && (
              <>
                <span className="hero-identity-divider" aria-hidden="true" />
                <span className="hero-role-tag">{hero.roleTag}</span>
              </>
            )}
          </motion.div>

          {/* Main Left-Aligned Headline — Preserved Layout with Refined Depth & Sweep */}
          <h1
            className={`hero-studio-headline ${
              isLongHeadline ? "hero-studio-headline-compact" : ""
            }`.trim()}
          >
            <span className="sr-only">
              {fullHeadlineSrOnly || protectedIdentity.ownerName}
            </span>

            {line1Words.length > 0 && (
              <span className="hero-scroll-plane-1" aria-hidden="true">
                <span className="hero-plane-1-parallax hero-line-row hero-line-row-setup">
                  {line1Words.map((word, idx) => (
                    <span key={word.key} className="hero-word-clip">
                      <motion.span
                        className={`hero-studio-word hero-word-top ${
                          word.muted ? "hero-word-websites" : ""
                        }`}
                        initial={
                          shouldReduceMotion
                            ? false
                            : lite3D
                              ? { opacity: 0, y: 20 }
                              : {
                                  opacity: 0,
                                  y: 34,
                                  rotateX: -38,
                                  z: -32,
                                }
                        }
                        animate={{ opacity: 1, y: 0, rotateX: 0, z: 0 }}
                        transition={{
                          duration: shouldReduceMotion ? 0 : 0.74,
                          delay: shouldReduceMotion ? 0 : 0.18 + idx * 0.068,
                          ease: CINEMATIC_EASE,
                        }}
                      >
                        {word.text}
                      </motion.span>
                    </span>
                  ))}
                </span>
              </span>
            )}

            {line2Words.length > 0 && (
              <span className="hero-scroll-plane-2" aria-hidden="true">
                <span className="hero-plane-2-parallax hero-line-row hero-line-indent hero-line-row-monument">
                  {line2Words.map((word, idx) => (
                    <span
                      key={word.key}
                      className={`hero-word-clip ${word.accent ? "hero-word-clip-focal" : ""}`}
                    >
                      <motion.span
                        className={`hero-studio-word hero-word-monument ${
                          word.accent ? "hero-word-experiences" : ""
                        }`}
                        initial={
                          shouldReduceMotion
                            ? false
                            : lite3D
                              ? { opacity: 0, y: 26 }
                              : {
                                  opacity: 0,
                                  y: 42,
                                  rotateX: -36,
                                  z: -48,
                                }
                        }
                        animate={{ opacity: 1, y: 0, rotateX: 0, z: 0 }}
                        transition={{
                          duration: shouldReduceMotion ? 0 : 0.84,
                          delay: shouldReduceMotion ? 0 : 0.48 + idx * 0.1,
                          ease: CINEMATIC_EASE,
                        }}
                      >
                        {word.accent ? (
                          <span className="hero-experiences-dimensional">
                            <span className="hero-experiences-face">
                              {word.bareText}
                              {word.hasDot && (
                                <span className="hero-cyan-dot">.</span>
                              )}
                            </span>
                            {!shouldReduceMotion && (
                              <motion.span
                                className="hero-light-sweep"
                                aria-hidden="true"
                                initial={{ x: "-135%", opacity: 0 }}
                                animate={{ x: "145%", opacity: [0, 0.82, 0.88, 0] }}
                                transition={{
                                  duration: 1.15,
                                  delay: 1.02,
                                  ease: [0.22, 1, 0.36, 1],
                                }}
                              />
                            )}
                            <motion.span
                              className="hero-focal-underline"
                              aria-hidden="true"
                              initial={shouldReduceMotion ? false : { scaleX: 0 }}
                              animate={{ scaleX: 1 }}
                              transition={{
                                duration: shouldReduceMotion ? 0 : 0.82,
                                delay: 0.82,
                                ease: CINEMATIC_EASE,
                              }}
                            />
                          </span>
                        ) : (
                          word.text
                        )}
                      </motion.span>
                    </span>
                  ))}
                </span>
              </span>
            )}
          </h1>

          {/* Supporting Editorial Copy & Refined Action */}
          <div className="hero-scroll-lower">
            <div className="hero-lower-parallax">
              <motion.div
                className="hero-editorial-footer"
                initial={
                  shouldReduceMotion
                    ? false
                    : { opacity: 0, y: 18 }
                }
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: shouldReduceMotion ? 0 : 0.76,
                  delay: shouldReduceMotion ? 0 : 0.76,
                  ease: CINEMATIC_EASE,
                }}
              >
                {hero.intro && (
                  <p className="hero-supporting-copy">
                    {hero.intro.trim() === DEFAULT_HERO_INTRO ? (
                      <>
                        I&apos;m {protectedIdentity.ownerName} — transforming ideas into{" "}
                        <span className="hero-copy-emphasis">
                          interactive digital experiences
                        </span>{" "}
                        through code, design and technology.
                      </>
                    ) : (
                      <>
                        I&apos;m {protectedIdentity.ownerName} — {hero.intro}
                      </>
                    )}
                  </p>
                )}

                <div className="hero-cta-row">
                  <MagneticButton
                    href={hero.ctaHref}
                    className="hero-explore-btn"
                    ariaLabel={`${hero.ctaLabel} — jump to section`}
                    strength={0.26}
                  >
                    <span>{hero.ctaLabel}</span>
                    <ArrowRight
                      size={16}
                      strokeWidth={2}
                      className="hero-explore-arrow-icon"
                      aria-hidden="true"
                    />
                  </MagneticButton>

                  {hero.badgeText && (
                    <span className="hero-edition-note" aria-hidden="true">
                      {hero.badgeText}
                    </span>
                  )}
                </div>
              </motion.div>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Scroll Progression Indicator */}
      <motion.div
        className="hero-scroll-stem-wrap"
        initial={shouldReduceMotion ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{
          duration: shouldReduceMotion ? 0 : 0.65,
          delay: shouldReduceMotion ? 0 : 0.94,
          ease: CINEMATIC_EASE,
        }}
      >
        <Link
          href="#about"
          className="hero-scroll-stem-link"
          aria-label="Scroll to About section"
        >
          <span className="hero-scroll-label">SCROLL</span>
          <span className="hero-scroll-stem-track" aria-hidden="true">
            <span className="hero-scroll-stem-beam" />
          </span>
          <span className="hero-scroll-stem-chevron" aria-hidden="true" />
        </Link>
      </motion.div>
    </section>
  );
}
