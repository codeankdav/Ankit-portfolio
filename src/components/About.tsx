"use client";

import React, { useRef, useState } from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import gsap from "gsap";
import MagneticButton from "@/components/MagneticButton";
import { usePublicCms } from "@/components/PublicCmsProvider";
import ResumeActions from "@/components/ResumeActions";

function GithubIcon({ size = 16 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4" />
      <path d="M9 18c-4.51 2-5-2-7-2" />
    </svg>
  );
}

function LinkedinIcon({ size = 16 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7h-4v-7a6 6 0 0 1 6-6z" />
      <rect width="4" height="12" x="2" y="9" />
      <circle cx="4" cy="4" r="2" />
    </svg>
  );
}
import {
  AccentPhrase,
  AlternatingEntrance,
  HighlightKeywords,
  IlluminatedHeading,
  LineByLineReveal,
  ProgressiveParagraph,
  SectionAtmosphere,
  SectionConduit,
  SplitWordReveal,
  usePointer3DTilt,
  useScrollChoreography,
} from "@/components/cinematic/ScrollPrimitives";

const DEFAULT_ABOUT_BIOGRAPHY =
  "I build modern, scalable and intelligent digital experiences by combining frontend creativity with backend engineering.";

function splitBiographyLines(text: string): string[] {
  const normalized = text.trim();
  if (!normalized) return [];
  if (normalized === DEFAULT_ABOUT_BIOGRAPHY) {
    return [
      "I build modern, scalable and intelligent digital experiences",
      "by combining frontend creativity with backend engineering.",
    ];
  }
  const mid = Math.floor(normalized.length / 2);
  const splitIdx = normalized.indexOf(" ", mid);
  if (splitIdx === -1 || normalized.length < 70) {
    return [normalized];
  }
  return [normalized.slice(0, splitIdx), normalized.slice(splitIdx + 1)];
}

export default function About() {
  const { about, contact, protectedIdentity } = usePublicCms();
  const sectionRef = useRef<HTMLElement>(null);
  const manifestoSensorRef = useRef<HTMLDivElement>(null);
  const manifestoRef = useRef<HTMLDivElement>(null);
  const [activePillar, setActivePillar] = useState<number | null>(null);

  const pillars = about.pillars;
  const bioLines = splitBiographyLines(about.biography ?? "");
  const defaultTags = [
    { label: "Scalable Systems", idx: 0 },
    { label: "AI Product Exploration", idx: 1 },
    { label: "Continuous Mastery", idx: 2 },
  ];
  const interactiveTags =
    pillars.length === 3 &&
    pillars[0]?.title === "Development" &&
    pillars[1]?.title === "Innovation" &&
    pillars[2]?.title === "Learning"
      ? defaultTags
      : pillars.map((p, idx) => ({ label: p.title, idx }));

  const { onPointerMove: onManifestoMove, onPointerLeave: onManifestoLeave } =
    usePointer3DTilt(manifestoRef, {
      maxTilt: 3.5,
      magnetic: 2,
      lift: 2,
      sensorRef: manifestoSensorRef,
    });

  useScrollChoreography(
    sectionRef,
    ({ isDesktop, enable3D, root }) => {
      const ribbonTop = root.querySelector<HTMLElement>(".about-kinetic-ribbon-top");
      const ribbonBottom = root.querySelector<HTMLElement>(".about-kinetic-ribbon-bottom");
      const numeral = root.querySelector<HTMLElement>(".about-oversized-num");
      const line1 = root.querySelector<HTMLElement>(".about-heading-line-1");
      const line2 = root.querySelector<HTMLElement>(".about-heading-line-2");
      const bioCol = root.querySelector<HTMLElement>(".about-bio-col");
      const pillarRows = Array.from(
        root.querySelectorAll<HTMLElement>(".about-pillar-open-row")
      );

      const entryTl = gsap.timeline({
        scrollTrigger: {
          trigger: root,
          start: "top 88%",
          end: "top 24%",
          scrub: 0.65,
          invalidateOnRefresh: true,
        },
      });

      if (numeral) {
        entryTl.fromTo(
          numeral,
          {
            x: isDesktop ? -34 : -10,
            z: enable3D ? -110 : 0,
            rotateY: enable3D ? 22 : 0,
            scale: 1.16,
            opacity: 0.4,
          },
          { x: 0, z: 0, rotateY: 0, scale: 1, opacity: 1, ease: "none" },
          0
        );
      }
      if (line1) {
        entryTl.fromTo(
          line1,
          {
            x: isDesktop ? -48 : -14,
            z: enable3D ? -90 : 0,
            rotateX: enable3D ? 18 : 0,
            rotateY: enable3D ? -14 : 0,
            scale: isDesktop ? 1.08 : 1.02,
          },
          { x: 0, z: 0, rotateX: 0, rotateY: 0, scale: 1, ease: "none" },
          0
        );
      }
      if (line2) {
        entryTl.fromTo(
          line2,
          {
            x: isDesktop ? 44 : 12,
            z: enable3D ? 60 : 0,
            rotateX: enable3D ? -14 : 0,
            rotateY: enable3D ? 12 : 0,
            scale: isDesktop ? 1.1 : 1.03,
          },
          { x: 0, z: 0, rotateX: 0, rotateY: 0, scale: 1, ease: "none" },
          0
        );
      }

      pillarRows.forEach((row, idx) => {
        entryTl.fromTo(
          row,
          {
            x: isDesktop ? (idx % 2 === 0 ? -24 : 24) : -10,
            z: enable3D ? -50 : 0,
            rotateX: enable3D ? 12 : 0,
            opacity: 0.5,
          },
          { x: 0, z: 0, rotateX: 0, opacity: 1, duration: 0.55, ease: "power2.out" },
          0.12 + idx * 0.1
        );
      });

      const parallaxTl = gsap.timeline({
        scrollTrigger: {
          trigger: root,
          start: "top bottom",
          end: "bottom top",
          scrub: 0.75,
          invalidateOnRefresh: true,
        },
      });

      if (ribbonTop) {
        parallaxTl.fromTo(
          ribbonTop,
          { xPercent: -12, z: enable3D ? -140 : 0 },
          { xPercent: 9, z: enable3D ? -140 : 0, ease: "none" },
          0
        );
      }
      if (ribbonBottom) {
        parallaxTl.fromTo(
          ribbonBottom,
          { xPercent: 12, z: enable3D ? -100 : 0 },
          { xPercent: -9, z: enable3D ? -100 : 0, ease: "none" },
          0
        );
      }
      if (bioCol && isDesktop) {
        parallaxTl.fromTo(
          bioCol,
          { y: 42, rotateY: enable3D ? 4 : 0 },
          { y: -32, rotateY: enable3D ? -2 : 0, ease: "none" },
          0
        );
      }
    },
    []
  );

  return (
    <section
      ref={sectionRef}
      className="about-section section-space theme-about"
      id="about"
    >
      <SectionAtmosphere variant="about" />
      <SectionConduit position="top" tone="cyan" label="CHAPTER 02 // ABOUT" />

      <div className="about-kinetic-ribbons" aria-hidden="true">
        <span className="about-kinetic-ribbon about-kinetic-ribbon-top">
          BEYOND CODE // ENGINEERING SYSTEMS // BEYOND CODE
        </span>
        <span className="about-kinetic-ribbon about-kinetic-ribbon-bottom">
          DRIVEN BY CURIOSITY // ARCHITECTURAL INTERFACES // 2026
        </span>
      </div>

      <div className="about-shell">
        <div className="about-asymmetric-grid">
          {/* LEFT 3D STATEMENT PLANE + INTERACTIVE PILLARS */}
          <div className="about-statement-col">
            <div className="about-numeral-header">
              <span className="about-oversized-num type-3d-extrude" aria-hidden="true">
                01
              </span>
              <div className="about-eyebrow-stack">
                <span className="eyebrow eyebrow-electric">02 / ABOUT — ABOUT ME</span>
                <span className="about-meta-tag" aria-hidden="true">
                  ENGINEERING &amp; DESIGN
                </span>
              </div>
            </div>

            <IlluminatedHeading tone="cyan" className="about-illuminated-title">
              <h2 className="about-editorial-heading">
                <span className="section-heading-line block about-heading-line-1">
                  <SplitWordReveal text="Beyond Code." scrubScroll letterSpacingSettle />
                </span>
                <span className="section-heading-line block about-heading-line-2">
                  <span data-cursor="lens" data-cursor-label="FOCUS">
                    <SplitWordReveal
                      text="Driven by Curiosity."
                      wordClassName="about-metallic-blue-accent"
                      scrubScroll
                      letterSpacingSettle
                      sweepOnView
                    />
                  </span>
                </span>
              </h2>
            </IlluminatedHeading>

            {about.aboutSubtitle && (
              <ProgressiveParagraph delay={0.08}>
                <p className="about-statement-sub">{about.aboutSubtitle}</p>
              </ProgressiveParagraph>
            )}

            {pillars.length > 0 && (
              <div className="about-pillars-open-list">
                {pillars.map((item, idx) => (
                  <button
                    key={`${item.tag}-${item.title}-${idx}`}
                    type="button"
                    onMouseEnter={() => setActivePillar(idx)}
                    onMouseLeave={() => setActivePillar(null)}
                    onFocus={() => setActivePillar(idx)}
                    onBlur={() => setActivePillar(null)}
                    onClick={() => setActivePillar((prev) => (prev === idx ? null : idx))}
                    className={`about-pillar-open-row offset-${idx} ${activePillar === idx ? "is-pillar-active" : ""}`}
                  >
                    <div className="about-pillar-open-meta">
                      <span className="about-pillar-index">
                        {String(idx + 1).padStart(2, "0")} / {item.tag}
                      </span>
                    </div>
                    <div className="about-pillar-open-body">
                      <h4>{item.title}</h4>
                      <p>{item.text}</p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* RIGHT FOREGROUND BIOGRAPHY PLANE WITH CURSOR DEPTH & INTERACTIVE TRIGGERS */}
          <div className="about-bio-col">
            <AlternatingEntrance direction="right" delay={0.1}>
              <div
                ref={manifestoSensorRef}
                onPointerMove={onManifestoMove}
                onPointerLeave={onManifestoLeave}
                style={{ perspective: "1150px" }}
              >
                <div
                  ref={manifestoRef}
                  className="about-open-manifesto glass-edge-sheen"
                  style={{ transformStyle: "preserve-3d", willChange: "transform" }}
                >
                  <div className="about-availability-row">
                    <span className="about-availability-badge">
                      <span className="about-availability-dot" aria-hidden="true" />
                      <span>
                        {(
                          about.designation ||
                          about.availabilityStatus ||
                          protectedIdentity.brandCode
                        ).toUpperCase()}
                      </span>
                    </span>
                    <span className="about-slab-role">{protectedIdentity.brandCode}</span>
                  </div>

                  <ProgressiveParagraph delay={0.05}>
                    <div
                      className={
                        about.hasProfilePhoto && about.profilePhotoUrl
                          ? "about-manifesto-identity-bar"
                          : undefined
                      }
                    >
                      {about.hasProfilePhoto && about.profilePhotoUrl && (
                        <div className="about-portrait-frame">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={about.profilePhotoUrl}
                            alt={`${protectedIdentity.ownerName} portrait`}
                            data-cms-photo="true"
                            className="about-portrait-img"
                          />
                        </div>
                      )}
                      <h3 className="about-manifesto-lead">
                        Hello, I&apos;m <span>{protectedIdentity.ownerName}.</span>
                      </h3>
                    </div>
                  </ProgressiveParagraph>

                  {about.hasPublishedProfile && about.manifestoIntro && (
                    <ProgressiveParagraph delay={0.1}>
                      <p className="about-manifesto-sub">
                        {about.manifestoIntro.includes("meaningful digital experiences") ? (
                          <>
                            {about.manifestoIntro.split("meaningful digital experiences")[0]}
                            <AccentPhrase delay={0.22}>
                              meaningful digital experiences
                            </AccentPhrase>
                            {about.manifestoIntro.split("meaningful digital experiences")[1]}
                          </>
                        ) : (
                          about.manifestoIntro
                        )}
                      </p>
                    </ProgressiveParagraph>
                  )}

                  {about.hasPublishedProfile && bioLines.length > 0 && (
                    <p className="about-hero-summary">
                      <LineByLineReveal
                        delay={0.14}
                        stagger={0.08}
                        lines={bioLines.map((line, i) => (
                          <HighlightKeywords
                            key={`ab-${i}`}
                            travelling
                            text={line}
                            keywords={
                              about.biography === DEFAULT_ABOUT_BIOGRAPHY
                                ? [
                                    "modern, scalable",
                                    "intelligent digital experiences",
                                    "frontend creativity",
                                    "backend engineering",
                                  ]
                                : []
                            }
                          />
                        ))}
                      />
                    </p>
                  )}

                  {!about.hasPublishedProfile && (
                    <p className="about-hero-summary" style={{ color: "var(--muted-dim)" }}>
                      Profile overview has not been published yet.
                    </p>
                  )}

                  {interactiveTags.length > 0 && (
                    <div className="about-interactive-anchors">
                      {interactiveTags.map((tag) => (
                        <button
                          key={tag.label}
                          type="button"
                          onMouseEnter={() => setActivePillar(tag.idx)}
                          onMouseLeave={() => setActivePillar(null)}
                          onClick={() =>
                            setActivePillar((prev) => (prev === tag.idx ? null : tag.idx))
                          }
                          className={`about-anchor-pill ${activePillar === tag.idx ? "is-lit" : ""}`}
                        >
                          {tag.label}
                        </button>
                      ))}
                    </div>
                  )}

                  {(about.location || about.focusArea) && (
                    <div className="about-bio-meta-strip">
                      {about.location && (
                        <span>LOCATION // {about.location.toUpperCase()}</span>
                      )}
                      {about.focusArea && (
                        <span>FOCUS // {about.focusArea.toUpperCase()}</span>
                      )}
                    </div>
                  )}

                  <ProgressiveParagraph delay={0.2} className="about-hero-actions">
                    {contact.githubUrl && (
                      <MagneticButton
                        href={contact.githubUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="about-github-cta"
                        strength={0.26}
                      >
                        Explore my GitHub
                        <ArrowUpRight size={16} className="btn-icon" aria-hidden="true" />
                      </MagneticButton>
                    )}

                    <ResumeActions />

                    {(contact.githubUrl || contact.linkedinUrl) && (
                      <div className="about-social-links">
                        {contact.githubUrl && (
                          <Link
                            href={contact.githubUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="about-social-icon-link"
                            aria-label="GitHub"
                          >
                            <GithubIcon size={16} />
                          </Link>
                        )}
                        {contact.linkedinUrl && (
                          <Link
                            href={contact.linkedinUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="about-social-icon-link"
                            aria-label="LinkedIn"
                          >
                            <LinkedinIcon size={16} />
                          </Link>
                        )}
                      </div>
                    )}
                  </ProgressiveParagraph>
                </div>
              </div>
            </AlternatingEntrance>
          </div>
        </div>
      </div>

      <SectionConduit
        position="bottom"
        tone="cyan"
        label="ENTERING // ARSENAL"
        bridgeTitle="03 // 3D SKILL SHOWCASE"
      />
    </section>
  );
}
