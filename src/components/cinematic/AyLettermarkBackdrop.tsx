"use client";

import { useId, useRef } from "react";
import gsap from "gsap";
import { ensureScrollTrigger, useScrollChoreography } from "./ScrollPrimitives";

type AyLettermarkBackdropProps = {
  variant: "projects" | "contact";
  className?: string;
};

/**
 * Shared oversized outlined "AY" background monogram echoed across
 * Projects and Let's Connect with restrained silver-blue strokes,
 * inner cyan illumination, animated diagonal light sweep, and
 * scroll-synchronized presence strictly behind foreground content.
 */
export function AyLettermarkBackdrop({
  variant,
  className = "",
}: AyLettermarkBackdropProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const glowRef = useRef<HTMLDivElement | null>(null);
  const sweepRef = useRef<SVGPathElement | null>(null);
  const uid = useId().replace(/:/g, "");

  const strokeGradId = `ay-stroke-${variant}-${uid}`;
  const fillGradId = `ay-fill-${variant}-${uid}`;
  const sweepGradId = `ay-sweep-${variant}-${uid}`;
  const clipId = `ay-clip-${variant}-${uid}`;
  const filterId = `ay-glow-${variant}-${uid}`;

  useScrollChoreography(
    rootRef,
    ({ isDesktop, root }) => {
      ensureScrollTrigger();
      const targetEl = rootRef.current;
      const svgEl = svgRef.current;
      const glowEl = glowRef.current;
      if (!targetEl || !svgEl) return;

      const sectionEl =
        targetEl.closest("section, footer") ?? targetEl.parentElement ?? root;

      if (variant === "projects") {
        gsap.fromTo(
          svgEl,
          {
            y: isDesktop ? -34 : -14,
            scale: 0.94,
            opacity: 0.56,
          },
          {
            y: isDesktop ? 56 : 20,
            scale: 1.03,
            opacity: 0.94,
            ease: "none",
            scrollTrigger: {
              trigger: sectionEl,
              start: "top 86%",
              end: "bottom 28%",
              scrub: 1.15,
            },
          }
        );

        if (glowEl) {
          gsap.fromTo(
            glowEl,
            { opacity: 0.45, scale: 0.9 },
            {
              opacity: 1,
              scale: 1.08,
              ease: "none",
              scrollTrigger: {
                trigger: sectionEl,
                start: "top 80%",
                end: "center 35%",
                scrub: 1.05,
              },
            }
          );
        }
      } else {
        gsap.fromTo(
          svgEl,
          {
            y: isDesktop ? 38 : 16,
            scale: 0.92,
            opacity: 0.5,
          },
          {
            y: isDesktop ? -18 : -6,
            scale: 1.04,
            opacity: 1,
            ease: "none",
            scrollTrigger: {
              trigger: sectionEl,
              start: "top 92%",
              end: "center 52%",
              scrub: 1.05,
            },
          }
        );

        if (glowEl) {
          gsap.fromTo(
            glowEl,
            { opacity: 0.4, scale: 0.88 },
            {
              opacity: 1,
              scale: 1.12,
              ease: "none",
              scrollTrigger: {
                trigger: sectionEl,
                start: "top 88%",
                end: "center 48%",
                scrub: 1.05,
              },
            }
          );
        }
      }
    },
    [variant]
  );

  return (
    <div
      ref={rootRef}
      className={`ay-lettermark-backdrop ay-lettermark-${variant} ${className}`.trim()}
      aria-hidden="true"
    >
      <div ref={glowRef} className="ay-lettermark-inner-glow" />

      <svg
        ref={svgRef}
        className="ay-lettermark-svg"
        viewBox="0 0 920 520"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        preserveAspectRatio="xMidYMid meet"
      >
        <defs>
          <linearGradient
            id={strokeGradId}
            x1="90"
            y1="40"
            x2="830"
            y2="480"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#E2EEFF" stopOpacity="0.58" />
            <stop offset="34%" stopColor="#7DD3FC" stopOpacity="0.88" />
            <stop offset="68%" stopColor="#93C5FD" stopOpacity="0.62" />
            <stop offset="100%" stopColor="#38BDF8" stopOpacity="0.44" />
          </linearGradient>

          <linearGradient
            id={fillGradId}
            x1="120"
            y1="60"
            x2="780"
            y2="470"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#1E3A5F" stopOpacity="0.18" />
            <stop offset="50%" stopColor="#0EA5E9" stopOpacity="0.12" />
            <stop offset="100%" stopColor="#082F49" stopOpacity="0.22" />
          </linearGradient>

          <linearGradient
            id={sweepGradId}
            x1="0"
            y1="0"
            x2="260"
            y2="520"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#38BDF8" stopOpacity="0" />
            <stop offset="42%" stopColor="#7DD3FC" stopOpacity="0.18" />
            <stop offset="52%" stopColor="#E0F2FE" stopOpacity="0.34" />
            <stop offset="62%" stopColor="#38BDF8" stopOpacity="0.14" />
            <stop offset="100%" stopColor="#38BDF8" stopOpacity="0" />
          </linearGradient>

          <filter id={filterId} x="-15%" y="-15%" width="130%" height="130%">
            <feGaussianBlur stdDeviation="5.5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>

          {/* Architectural DIN-proportioned AY paths matching hero typeface */}
          <clipPath id={clipId}>
            <path
              fillRule="evenodd"
              clipRule="evenodd"
              d="M238 56H316L458 464H382L349 366H205L172 464H96L238 56ZM277 148L225 304H329L277 148ZM466 56H549L632 230L715 56H798L668 302V464H596V302L466 56Z"
            />
          </clipPath>
        </defs>

        {/* Subtle inner cyan/silver atmospheric fill */}
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M238 56H316L458 464H382L349 366H205L172 464H96L238 56ZM277 148L225 304H329L277 148ZM466 56H549L632 230L715 56H798L668 302V464H596V302L466 56Z"
          fill={`url(#${fillGradId})`}
        />

        {/* Animated diagonal inner light sweep clipped strictly to AY */}
        <g clipPath={`url(#${clipId})`}>
          <path
            ref={sweepRef}
            className="ay-lettermark-sweep-band"
            d="M-240 0H120L-60 520H-420L-240 0Z"
            fill={`url(#${sweepGradId})`}
          />
        </g>

        {/* Soft glowing secondary outline */}
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M238 56H316L458 464H382L349 366H205L172 464H96L238 56ZM277 148L225 304H329L277 148ZM466 56H549L632 230L715 56H798L668 302V464H596V302L466 56Z"
          stroke="#38BDF8"
          strokeOpacity="0.28"
          strokeWidth="3.2"
          filter={`url(#${filterId})`}
        />

        {/* Crisp silver-blue primary outline */}
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M238 56H316L458 464H382L349 366H205L172 464H96L238 56ZM277 148L225 304H329L277 148ZM466 56H549L632 230L715 56H798L668 302V464H596V302L466 56Z"
          stroke={`url(#${strokeGradId})`}
          strokeWidth="1.65"
          strokeLinejoin="miter"
        />

        {/* Recessed hairline architectural bevel edge */}
        <path
          className="ay-lettermark-wire-echo"
          fillRule="evenodd"
          clipRule="evenodd"
          transform="translate(10, 8)"
          d="M238 56H316L458 464H382L349 366H205L172 464H96L238 56ZM277 148L225 304H329L277 148ZM466 56H549L632 230L715 56H798L668 302V464H596V302L466 56Z"
          stroke="#7DD3FC"
          strokeOpacity="0.22"
          strokeWidth="1"
        />
      </svg>
    </div>
  );
}
