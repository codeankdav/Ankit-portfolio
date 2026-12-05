"use client";

import { useRef, useState } from "react";
import { Award, Briefcase, GraduationCap, ArrowUpRight } from "lucide-react";
import gsap from "gsap";
import { usePublicCms } from "@/components/PublicCmsProvider";
import type { PublicCmsEducation, PublicCmsExperience } from "@/lib/public-cms-types";
import {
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

const EMPLOYMENT_LABELS: Record<string, string> = {
  FULL_TIME: "FULL-TIME",
  INTERNSHIP: "INTERNSHIP",
  CONTRACT: "CONTRACT",
  PART_TIME: "PART-TIME",
  FREELANCE: "FREELANCE",
};

function parseDateExpression(period: string) {
  const parts = period.split(/[–-]/).map((p) => p.trim());
  if (parts.length >= 2) {
    return { startYear: parts[0], endPhase: parts.slice(1).join(" – ") };
  }
  return { startYear: period, endPhase: "" };
}

function EducationTimelineCard({
  item,
  index,
}: {
  item: PublicCmsEducation;
  index: number;
}) {
  const cardSensorRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLElement>(null);
  const [expanded, setExpanded] = useState(false);

  const isCurrent =
    item.isCurrent || item.period.toLowerCase().includes("present") || index === 0;
  const { startYear, endPhase } = parseDateExpression(item.period);
  const tags =
    item.focusAreas.length > 0
      ? item.focusAreas
      : ["Computer Science", "DBMS & SQL", "Software Engineering"];

  const { onPointerMove, onPointerLeave } = usePointer3DTilt(cardRef, {
    maxTilt: 4.5,
    magnetic: 3,
    lift: 3,
    sensorRef: cardSensorRef,
  });

  return (
    <div
      className={`experience-timeline-item ${isCurrent ? "is-current" : "is-previous"}`}
    >
      <div className="experience-date-track stage-3d-perspective">
        <div className="experience-expressive-date">
          <span className="experience-year-num type-3d-extrude">{startYear}</span>
          {endPhase && (
            <span className="experience-year-span">— {endPhase}</span>
          )}
        </div>
        {isCurrent && (
          <span className="experience-status-pill">
            <span className="experience-status-dot" aria-hidden="true" />
            ACTIVE
          </span>
        )}
      </div>

      <div className="experience-timeline-rail" aria-hidden="true">
        <span className="experience-timeline-node" />
        <span className="experience-timeline-line" />
      </div>

      <div className="journey-card-reveal stage-3d-perspective">
        <div
          ref={cardSensorRef}
          onPointerMove={onPointerMove}
          onPointerLeave={onPointerLeave}
          className="journey-perspective-root"
        >
          <article
            ref={cardRef}
            onClick={() => setExpanded((prev) => !prev)}
            className={`journey-card journey-card-open glass-edge-sheen ${isCurrent ? "is-current" : "is-previous"} ${expanded ? "is-expanded" : ""}`}
            style={{ transformStyle: "preserve-3d", willChange: "transform" }}
          >
            <span className="journey-milestone-glow" aria-hidden="true" />
            <div className="journey-mobile-date">
              <span className="journey-period-badge">{item.period}</span>
              {isCurrent && <span className="experience-status-pill">ACTIVE</span>}
            </div>
            <h4 className="journey-milestone-title">
              <SplitWordReveal
                text={item.degree}
                scrubScroll={false}
                delay={0.08 + index * 0.1}
              />
            </h4>
            <p className="journey-org">
              {item.institution}
              {item.fieldOfStudy ? ` · ${item.fieldOfStudy}` : ""}
            </p>
            <p className="journey-desc">
              <LineByLineReveal
                delay={0.14 + index * 0.1}
                stagger={0.08}
                lines={[
                  <HighlightKeywords
                    key="jd"
                    travelling
                    text={item.description}
                    keywords={[
                      "computer science",
                      "programming",
                      "databases",
                      "software development",
                    ]}
                  />,
                ]}
              />
            </p>

            {tags.length > 0 && (
              <div className="journey-focus-tracks">
                {tags.map((track) => (
                  <span key={track} className="journey-track-tag">
                    {track}
                  </span>
                ))}
              </div>
            )}
          </article>
        </div>
      </div>
    </div>
  );
}

function WorkExperienceTimelineCard({
  item,
  index,
}: {
  item: PublicCmsExperience;
  index: number;
}) {
  const cardSensorRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLElement>(null);
  const [expanded, setExpanded] = useState(false);

  const periodLabel = item.isCurrent
    ? `${item.startPeriod} – Present`
    : item.endPeriod
      ? `${item.startPeriod} – ${item.endPeriod}`
      : item.startPeriod;

  const { onPointerMove, onPointerLeave } = usePointer3DTilt(cardRef, {
    maxTilt: 4.5,
    magnetic: 3,
    lift: 3,
    sensorRef: cardSensorRef,
  });

  const typeLabel = EMPLOYMENT_LABELS[item.employmentType] || item.employmentType;

  return (
    <div
      className={`experience-timeline-item ${item.isCurrent ? "is-current" : "is-previous"}`}
    >
      <div className="experience-date-track stage-3d-perspective">
        <div className="experience-expressive-date">
          <span className="experience-year-num type-3d-extrude">{item.startPeriod}</span>
          <span className="experience-year-span">
            — {item.isCurrent ? "PRESENT" : item.endPeriod || typeLabel}
          </span>
        </div>
        <span className="experience-status-pill">
          {item.isCurrent && <span className="experience-status-dot" aria-hidden="true" />}
          {typeLabel}
        </span>
      </div>

      <div className="experience-timeline-rail" aria-hidden="true">
        <span className="experience-timeline-node" />
        <span className="experience-timeline-line" />
      </div>

      <div className="journey-card-reveal stage-3d-perspective">
        <div
          ref={cardSensorRef}
          onPointerMove={onPointerMove}
          onPointerLeave={onPointerLeave}
          className="journey-perspective-root"
        >
          <article
            ref={cardRef}
            onClick={() => setExpanded((prev) => !prev)}
            className={`journey-card journey-card-open glass-edge-sheen ${item.isCurrent ? "is-current" : "is-previous"} ${expanded ? "is-expanded" : ""}`}
            style={{ transformStyle: "preserve-3d", willChange: "transform" }}
          >
            <span className="journey-milestone-glow" aria-hidden="true" />
            <div className="journey-mobile-date">
              <span className="journey-period-badge">{periodLabel}</span>
              <span className="experience-status-pill">{typeLabel}</span>
            </div>
            <h4 className="journey-milestone-title">
              <SplitWordReveal
                text={item.role}
                scrubScroll={false}
                delay={0.08 + index * 0.1}
              />
            </h4>
            <p className="journey-org">
              {item.organization}
              {item.location ? ` · ${item.location}` : ""}
            </p>
            <p className="journey-desc">
              <LineByLineReveal
                delay={0.14 + index * 0.1}
                stagger={0.08}
                lines={[
                  <HighlightKeywords
                    key={`exp-${item.id}`}
                    travelling
                    text={item.description}
                    keywords={[]}
                  />,
                ]}
              />
            </p>

            {item.highlights.length > 0 && (
              <div className="journey-focus-tracks">
                {item.highlights.map((h) => (
                  <span key={h} className="journey-track-tag">
                    {h}
                  </span>
                ))}
              </div>
            )}
          </article>
        </div>
      </div>
    </div>
  );
}

function CertificationInteractiveRow({
  item,
  index,
}: {
  item: string;
  index: number;
}) {
  const sensorRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLElement>(null);
  const { onPointerMove, onPointerLeave } = usePointer3DTilt(rowRef, {
    maxTilt: 4,
    magnetic: 3,
    lift: 2,
    sensorRef,
  });

  return (
    <AlternatingEntrance
      direction="right"
      delay={0.06 + index * 0.08}
      className="certification-card-reveal"
    >
      <div
        ref={sensorRef}
        onPointerMove={onPointerMove}
        onPointerLeave={onPointerLeave}
        className="experience-cert-node-row"
        style={{ perspective: "950px" }}
      >
        <div className="experience-cert-marker" aria-hidden="true">
          <span className="experience-cert-beacon" />
        </div>
        <article
          ref={rowRef}
          className={`certification-card certification-open-row cert-step-${index} glass-edge-sheen`}
          style={{ transformStyle: "preserve-3d", willChange: "transform" }}
        >
          <div className="certification-icon">
            <Award size={19} />
          </div>

          <div>
            <span>CREDENTIAL 0{index + 1}</span>
            <h4>{item}</h4>
          </div>

          <ArrowUpRight size={18} className="cert-arrow" />
        </article>
      </div>
    </AlternatingEntrance>
  );
}

export default function Experience() {
  const { education, experience } = usePublicCms();
  const sectionRef = useRef<HTMLElement>(null);

  useScrollChoreography(
    sectionRef,
    ({ isDesktop, enable3D, root }) => {
      const headLine1 = root.querySelector<HTMLElement>(".exp-heading-line-1");
      const headLine2 = root.querySelector<HTMLElement>(".exp-heading-line-2");
      const rule = root.querySelector<HTMLElement>(".experience-header-rule");
      const items = Array.from(
        root.querySelectorAll<HTMLElement>(".experience-timeline-item")
      );
      const certCards = Array.from(
        root.querySelectorAll<HTMLElement>(".certification-card")
      );

      const headerTl = gsap.timeline({
        scrollTrigger: {
          trigger: root,
          start: "top 86%",
          end: "top 28%",
          scrub: 0.65,
          invalidateOnRefresh: true,
        },
      });

      if (rule) {
        headerTl.fromTo(
          rule,
          { scaleX: 0.2, transformOrigin: "left center" },
          { scaleX: 1, ease: "none" },
          0
        );
      }
      if (headLine1) {
        headerTl.fromTo(
          headLine1,
          {
            x: isDesktop ? -28 : -8,
            z: enable3D ? -75 : 0,
            rotateX: enable3D ? 18 : 0,
          },
          { x: 0, z: 0, rotateX: 0, ease: "none" },
          0
        );
      }
      if (headLine2) {
        headerTl.fromTo(
          headLine2,
          {
            x: isDesktop ? 36 : 10,
            z: enable3D ? 60 : 0,
            rotateY: enable3D ? -14 : 0,
            scale: isDesktop ? 1.07 : 1.02,
          },
          { x: 0, z: 0, rotateY: 0, scale: 1, ease: "none" },
          0
        );
      }

      items.forEach((item) => {
        const yearNum = item.querySelector<HTMLElement>(".experience-year-num");
        const node = item.querySelector<HTMLElement>(".experience-timeline-node");
        const line = item.querySelector<HTMLElement>(".experience-timeline-line");
        const title = item.querySelector<HTMLElement>(".journey-milestone-title");
        const glow = item.querySelector<HTMLElement>(".journey-milestone-glow");

        const itemTl = gsap.timeline({
          scrollTrigger: {
            trigger: item,
            start: "top 88%",
            end: "bottom 38%",
            scrub: 0.65,
            invalidateOnRefresh: true,
          },
        });

        if (yearNum) {
          itemTl.fromTo(
            yearNum,
            {
              scale: isDesktop ? 1.18 : 1.08,
              x: isDesktop ? -18 : -6,
              z: enable3D ? -85 : 0,
              rotateY: enable3D ? 20 : 0,
              opacity: 0.55,
            },
            { scale: 1, x: 0, z: 0, rotateY: 0, opacity: 1, ease: "power2.out" },
            0
          );
        }
        if (node) {
          itemTl.fromTo(
            node,
            { scale: 0.65, opacity: 0.4 },
            { scale: 1.18, opacity: 1, duration: 0.45, ease: "power2.out" },
            0.05
          );
        }
        if (line) {
          itemTl.fromTo(
            line,
            { scaleY: 0.1, transformOrigin: "top center" },
            { scaleY: 1, duration: 0.85, ease: "none" },
            0.08
          );
        }
        if (title) {
          itemTl.fromTo(
            title,
            {
              x: isDesktop ? 24 : 10,
              z: enable3D ? 45 : 0,
              rotateX: enable3D ? -12 : 0,
            },
            { x: 0, z: 0, rotateX: 0, duration: 0.6, ease: "power2.out" },
            0.06
          );
        }
        if (glow) {
          itemTl
            .fromTo(
              glow,
              { opacity: 0.25 },
              { opacity: 1, duration: 0.45, ease: "power1.out" },
              0.1
            )
            .to(
              glow,
              { opacity: 0.68, duration: 0.45, ease: "power1.in" },
              0.55
            );
        }
      });

      certCards.forEach((cert, cIdx) => {
        gsap.fromTo(
          cert,
          {
            x: isDesktop ? 26 + cIdx * 8 : 10,
            z: enable3D ? -55 : 0,
            rotateX: enable3D ? 12 : 0,
            opacity: 0.6,
          },
          {
            x: 0,
            z: 0,
            rotateX: 0,
            opacity: 1,
            ease: "power2.out",
            scrollTrigger: {
              trigger: cert,
              start: "top 92%",
              end: "top 58%",
              scrub: 0.55,
              invalidateOnRefresh: true,
            },
          }
        );
      });
    },
    [education.length, experience.length]
  );

  return (
    <section
      ref={sectionRef}
      className="experience-section section-space theme-experience"
      id="experience"
    >
      <SectionAtmosphere variant="experience" />
      <SectionConduit position="top" tone="cyan" label="CHAPTER 05 // EXPERIENCE" />

      <div className="experience-editorial-header stage-3d-perspective">
        <div className="experience-header-eyebrow">
          <ProgressiveParagraph>
            <span className="eyebrow eyebrow-electric">05 / EXPERIENCE — PROFESSIONAL JOURNEY</span>
          </ProgressiveParagraph>
          <span className="experience-header-rule" aria-hidden="true" />
        </div>

        <div className="experience-header-right">
          <IlluminatedHeading tone="cyan">
            <h2 className="experience-editorial-heading">
              <span className="section-heading-line block exp-heading-line-1">
                <SplitWordReveal text="Learning." scrubScroll letterSpacingSettle />
              </span>
              <span className="section-heading-line block exp-heading-line-2">
                <SplitWordReveal
                  text="Building. Growing."
                  wordClassName="experience-metallic-blue-accent"
                  scrubScroll
                  letterSpacingSettle
                  sweepOnView
                />
              </span>
            </h2>
          </IlluminatedHeading>

          <ProgressiveParagraph delay={0.12}>
            <p className="experience-header-sub">
              My academic journey and professional development.
            </p>
          </ProgressiveParagraph>
        </div>
      </div>

      <div className="journey-grid journey-grid-editorial">
        <div className="journey-column journey-column-timeline">
          {experience.length > 0 && (
            <div style={{ marginBottom: "38px" }}>
              <h3 className="journey-title">
                <Briefcase size={21} />
                Experience
              </h3>
              <div className="experience-timeline-list">
                {experience.map((item, index) => (
                  <WorkExperienceTimelineCard
                    key={item.id}
                    item={item}
                    index={index}
                  />
                ))}
              </div>
            </div>
          )}

          <h3 className="journey-title">
            <GraduationCap size={21} />
            Education
          </h3>

          <div className="experience-timeline-list">
            {education.length > 0 ? (
              education.map((item, index) => (
                <EducationTimelineCard
                  key={item.id}
                  item={item}
                  index={index}
                />
              ))
            ) : (
              <p style={{ color: "var(--muted-dim)", fontSize: "0.95rem" }}>
                No published education milestones available.
              </p>
            )}
          </div>
        </div>
      </div>

      <SectionConduit
        position="bottom"
        tone="cyan"
        label="FINALE // COLLABORATION"
        bridgeTitle="06 // 3D FINALE"
      />
    </section>
  );
}
