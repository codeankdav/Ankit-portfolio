"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, ChevronDown, ExternalLink, Layers, RefreshCw } from "lucide-react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { motion, useReducedMotion } from "motion/react";
import {
  ensureScrollTrigger,
  HighlightKeywords,
  IlluminatedHeading,
  ProgressiveParagraph,
  SectionAtmosphere,
  SectionConduit,
  SplitWordReveal,
  usePointer3DTilt,
  useScrollChoreography,
} from "@/components/cinematic/ScrollPrimitives";
import {
  ProjectGalleryControls,
  ProjectMediaViewport,
  useProjectGalleryState,
} from "./ProjectMediaStage";
import "./projects-gallery.css";

const CINEMATIC_EASE = [0.16, 1, 0.3, 1] as const;

function GithubIcon({ size = 16 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4" />
      <path d="M9 18c-4.51 2-5-2-7-2" />
    </svg>
  );
}

export type PublicProject = {
  id: string;
  title: string;
  slug: string;
  category: string;
  description: string;
  technologies: string[];
  image: string | null;
  screenshots: string[];
  githubUrl: string | null;
  liveUrl: string | null;
  featured: boolean;
  published?: boolean;
  displayOrder?: number;
  createdAt?: string;
  updatedAt?: string;
};

function getSafeExternalHref(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "#") return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function normalizeProjectDto(raw: unknown): PublicProject | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  if (
    typeof item.id !== "string" ||
    typeof item.title !== "string" ||
    typeof item.slug !== "string"
  ) {
    return null;
  }

  return {
    id: item.id,
    title: item.title,
    slug: item.slug,
    category: typeof item.category === "string" ? item.category : "SOFTWARE SYSTEM",
    description: typeof item.description === "string" ? item.description : "",
    technologies: Array.isArray(item.technologies)
      ? item.technologies.filter((t): t is string => typeof t === "string" && t.trim().length > 0)
      : [],
    image: typeof item.image === "string" && item.image.trim() ? item.image.trim() : null,
    screenshots: Array.isArray(item.screenshots)
      ? item.screenshots.filter((s): s is string => typeof s === "string" && s.trim().length > 0)
      : [],
    githubUrl: typeof item.githubUrl === "string" ? item.githubUrl : null,
    liveUrl: typeof item.liveUrl === "string" ? item.liveUrl : null,
    featured: Boolean(item.featured),
    published: typeof item.published === "boolean" ? item.published : true,
    displayOrder: typeof item.displayOrder === "number" ? item.displayOrder : 0,
  };
}

function ProjectMetaControls({
  project,
  detailsExpanded,
  onToggleDetails,
  reduceMotion,
}: {
  project: PublicProject;
  detailsExpanded: boolean;
  onToggleDetails: () => void;
  reduceMotion: boolean;
}) {
  const githubHref = getSafeExternalHref(project.githubUrl);
  const liveHref = getSafeExternalHref(project.liveUrl);

  const architectureSummary = project.technologies.length
    ? `Composed across ${project.technologies.join(", ")} for ${project.category.toLowerCase()} workflows.`
    : `Engineered around ${project.category.toLowerCase()} system principles.`;

  return (
    <>
      {project.technologies.length > 0 && (
        <div className="project-tags project-tags-open">
          {project.technologies.map((tech, techIdx) => (
            <motion.span
              key={tech}
              className="tech-token-inline"
              initial={reduceMotion ? false : { opacity: 0.25, y: 8 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.08 }}
              transition={{
                duration: reduceMotion ? 0 : 0.42,
                delay: reduceMotion ? 0 : 0.06 + techIdx * 0.04,
                ease: CINEMATIC_EASE,
              }}
            >
              {techIdx > 0 && (
                <span className="tech-token-sep" aria-hidden="true">/</span>
              )}
              <span className="tech-token-chip">{tech}</span>
            </motion.span>
          ))}
        </div>
      )}

      <div className="project-details-drawer-wrap">
        <button
          type="button"
          onClick={onToggleDetails}
          aria-expanded={detailsExpanded}
          className="project-details-toggle"
        >
          <Layers size={13} aria-hidden="true" />
          <span>{detailsExpanded ? "Hide Architecture" : "Inspect Details"}</span>
          <ChevronDown
            size={14}
            className={`project-toggle-icon ${detailsExpanded ? "is-rotated" : ""}`}
            aria-hidden="true"
          />
        </button>

        <div className={`project-details-drawer ${detailsExpanded ? "is-open" : ""}`}>
          <div className="project-details-inner">
            <p className="project-arch-summary">{architectureSummary}</p>
            <div className="project-arch-metrics">
              <span>STACK DEPTH: {project.technologies.length} TECH</span>
              <span>STATUS: {liveHref ? "LIVE DEPLOYMENT" : "REPOSITORY / CASE STUDY"}</span>
            </div>
          </div>
        </div>
      </div>

      {(githubHref || liveHref) && (
        <div className="project-links project-links-inline">
          {/* Rendered outside 3D-tilted card in ProjectLinksBar */}
        </div>
      )}
    </>
  );
}

function ProjectLinksBar({ project }: { project: PublicProject }) {
  const githubHref = getSafeExternalHref(project.githubUrl);
  const liveHref = getSafeExternalHref(project.liveUrl);
  if (!githubHref && !liveHref) return null;

  return (
    <div className="project-links" style={{ marginTop: "14px", position: "relative", zIndex: 5 }}>
      {githubHref && (
        <a
          href={githubHref}
          target="_blank"
          rel="noopener noreferrer"
          className="project-link-btn"
        >
          <GithubIcon size={16} />
          <span>Source Code</span>
          <ArrowUpRight size={14} className="project-link-arrow" aria-hidden="true" />
        </a>
      )}

      {liveHref && (
        <a
          href={liveHref}
          target="_blank"
          rel="noopener noreferrer"
          className="project-link-btn project-link-btn-primary"
        >
          <ExternalLink size={16} />
          <span>Live Demo</span>
          <ArrowUpRight size={14} className="project-link-arrow" aria-hidden="true" />
        </a>
      )}
    </div>
  );
}

function FeaturedProjectShowcase({
  project,
  index,
  totalCount,
  reduceMotion,
}: {
  project: PublicProject;
  index: number;
  totalCount: number;
  reduceMotion: boolean;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLElement>(null);
  const [detailsExpanded, setDetailsExpanded] = useState(false);

  const gallery = useProjectGalleryState(project);

  const { onPointerMove, onPointerLeave } = usePointer3DTilt(stageRef, {
    maxTilt: 4.2,
    magnetic: 4,
    lift: 4,
    innerSelector: ".project-preview-depth-layer",
    innerParallax: 18,
    sensorRef: rootRef,
  });

  const chapterCode = String(index + 1).padStart(2, "0");
  const highlightTokens = useMemo(
    () => [project.category, ...project.technologies.slice(0, 4)],
    [project.category, project.technologies]
  );

  return (
    <div className="project-sequence-unit">
      <div
        ref={rootRef}
        onPointerMove={onPointerMove}
        onPointerLeave={onPointerLeave}
        className="project-perspective-root"
        style={{ perspective: "1450px", width: "100%" }}
      >
        <article
          ref={stageRef}
          data-stage="featured"
          className={`project-editorial-showcase project-featured-monolith ${detailsExpanded ? "is-expanded" : ""}`}
          style={{ willChange: "transform" }}
        >
          <div className="project-featured-topline" aria-hidden="true">
            <span className="project-stage-serial">
              {project.featured
                ? `${chapterCode} // FEATURED CASE STUDY`
                : `${chapterCode} // PRIMARY CASE STUDY`}
            </span>
            <span className="project-stage-rule" />
            <span className="project-stage-mode">
              ARCHIVE {chapterCode} OF {String(totalCount).padStart(2, "0")}
            </span>
          </div>

          <div className="project-featured-grid">
            <div className="project-featured-visual-col">
              <div className="proj-stage-wrap">
                <div
                  className="project-visual project-featured-viewport"
                  data-cursor={gallery.slides.length > 0 ? "lens" : undefined}
                  data-cursor-label={gallery.slides.length > 0 ? "EXPAND" : undefined}
                >
                  <div className="project-pointer-spotlight" aria-hidden="true" />
                  <div className="project-glass-reflection" aria-hidden="true" />
                  <div className="project-visual-curtain">
                    <div className="project-preview-depth-layer">
                      <ProjectMediaViewport
                        project={project}
                        index={index}
                        layoutMode="featured"
                        slides={gallery.slides}
                        activeIndex={gallery.activeIndex}
                        onOpenModal={gallery.openModal}
                      />
                    </div>
                  </div>
                  {gallery.slides.length > 0 && (
                    <span className="project-index">{chapterCode} / PROJECT</span>
                  )}
                </div>

                <ProjectGalleryControls
                  projectTitle={project.title}
                  slides={gallery.slides}
                  activeIndex={gallery.activeIndex}
                  onSelectIndex={gallery.setActiveIndex}
                />
              </div>
            </div>

            <div className="project-featured-copy-col">
              <div className="project-featured-copy-inner">
                <span className="project-numeral-ghost" aria-hidden="true">
                  {chapterCode}
                </span>

                <div className="project-meta-top">
                  <span className="project-category">{project.category}</span>
                  {project.featured && (
                    <span className="project-featured-badge">FEATURED WORK</span>
                  )}
                </div>

                <div className="project-title-row">
                  <h3 className="project-title-heading project-showcase-title project-title-heroic">
                    <SplitWordReveal
                      text={project.title}
                      wordClassName="project-title-featured-grad"
                      scrubScroll={false}
                      sweepOnView
                      delay={0.06}
                    />
                  </h3>
                  <ArrowUpRight size={28} className="project-arrow" aria-hidden="true" />
                </div>

                <p className="project-description">
                  <HighlightKeywords
                    travelling
                    text={project.description}
                    keywords={highlightTokens}
                    tone="gradient"
                  />
                </p>

                <ProjectMetaControls
                  project={project}
                  detailsExpanded={detailsExpanded}
                  onToggleDetails={() => setDetailsExpanded((prev) => !prev)}
                  reduceMotion={reduceMotion}
                />
              </div>
            </div>
          </div>
        </article>
      </div>
      <ProjectLinksBar project={project} />

      {index < totalCount - 1 && (
        <div className="project-transition-conduit" aria-hidden="true">
          <svg viewBox="0 0 600 84" className="project-conduit-svg" fill="none" preserveAspectRatio="none">
            <path
              d="M120 4 V32 C120 46 132 52 146 52 H454 C468 52 480 58 480 72 V80"
              stroke="rgba(125, 211, 252, 0.24)"
              strokeWidth="1.2"
            />
            <path
              className="project-conduit-pulse"
              d="M120 4 V32 C120 46 132 52 146 52 H454 C468 52 480 58 480 72 V80"
              stroke="rgba(56, 189, 248, 0.85)"
              strokeWidth="1.6"
              strokeDasharray="110 520"
            />
            <circle cx="120" cy="4" r="3.5" fill="#7dd3fc" />
            <circle cx="480" cy="80" r="4" fill="#38bdf8" />
          </svg>
        </div>
      )}

      {gallery.modalElement}
    </div>
  );
}

function PanoramicProjectShowcase({
  project,
  index,
  totalCount,
  reduceMotion,
}: {
  project: PublicProject;
  index: number;
  totalCount: number;
  reduceMotion: boolean;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLElement>(null);
  const [detailsExpanded, setDetailsExpanded] = useState(false);

  const gallery = useProjectGalleryState(project);

  const { onPointerMove, onPointerLeave } = usePointer3DTilt(stageRef, {
    maxTilt: 4.5,
    magnetic: 4,
    lift: 4,
    innerSelector: ".project-preview-depth-layer",
    innerParallax: 18,
    sensorRef: rootRef,
  });

  const chapterCode = String(index + 1).padStart(2, "0");
  const highlightTokens = useMemo(
    () => [project.category, ...project.technologies.slice(0, 4)],
    [project.category, project.technologies]
  );

  return (
    <div className="project-sequence-unit">
      <div
        ref={rootRef}
        onPointerMove={onPointerMove}
        onPointerLeave={onPointerLeave}
        className="project-perspective-root"
        style={{ perspective: "1450px", width: "100%" }}
      >
        <article
          ref={stageRef}
          data-stage="panoramic"
          className={`project-editorial-showcase project-panoramic-exhibition ${detailsExpanded ? "is-expanded" : ""}`}
          style={{ willChange: "transform" }}
        >
          <div className="project-panoramic-masthead">
            <div className="project-panoramic-title-block">
              <div className="project-meta-top">
                <span className="project-stage-serial">{chapterCode} / ARCHIVE</span>
                <span className="project-category">{project.category}</span>
                {project.featured && (
                  <span className="project-featured-badge">FEATURED</span>
                )}
              </div>
              <div className="project-title-row">
                <h3 className="project-title-heading project-showcase-title project-title-panoramic">
                  <SplitWordReveal
                    text={project.title}
                    scrubScroll={false}
                    sweepOnView
                    delay={0.08}
                  />
                </h3>
                <ArrowUpRight size={26} className="project-arrow" aria-hidden="true" />
              </div>
            </div>

            <div className="project-panoramic-aside-stat">
              <span className="project-numeral-large" aria-hidden="true">
                {chapterCode}
              </span>
              <span className="project-stage-mode">
                {project.technologies.length} STACK LAYERS // ARCHIVE {chapterCode} OF {String(totalCount).padStart(2, "0")}
              </span>
            </div>
          </div>

          <div className="project-panoramic-body">
            <div className="project-panoramic-visual-col">
              <div className="proj-stage-wrap">
                <div
                  className="project-visual project-panoramic-viewport"
                  data-cursor={gallery.slides.length > 0 ? "lens" : undefined}
                  data-cursor-label={gallery.slides.length > 0 ? "EXPAND" : undefined}
                >
                  <div className="project-pointer-spotlight" aria-hidden="true" />
                  <div className="project-glass-reflection" aria-hidden="true" />
                  <div className="project-visual-curtain">
                    <div className="project-preview-depth-layer">
                      <ProjectMediaViewport
                        project={project}
                        index={index}
                        layoutMode="panoramic"
                        slides={gallery.slides}
                        activeIndex={gallery.activeIndex}
                        onOpenModal={gallery.openModal}
                      />
                    </div>
                  </div>
                </div>

                <ProjectGalleryControls
                  projectTitle={project.title}
                  slides={gallery.slides}
                  activeIndex={gallery.activeIndex}
                  onSelectIndex={gallery.setActiveIndex}
                />
              </div>
            </div>

            <div className="project-panoramic-spec-col">
              <div className="project-panoramic-spec-inner">
                <span className="project-spec-kicker">SYSTEM BRIEF</span>
                <p className="project-description">
                  <HighlightKeywords
                    travelling
                    text={project.description}
                    keywords={highlightTokens}
                    tone="gradient"
                  />
                </p>

                <ProjectMetaControls
                  project={project}
                  detailsExpanded={detailsExpanded}
                  onToggleDetails={() => setDetailsExpanded((prev) => !prev)}
                  reduceMotion={reduceMotion}
                />
              </div>
            </div>
          </div>
        </article>
      </div>
      <ProjectLinksBar project={project} />

      {index < totalCount - 1 && (
        <div className="project-transition-conduit" aria-hidden="true">
          <svg viewBox="0 0 600 84" className="project-conduit-svg" fill="none" preserveAspectRatio="none">
            <path
              d={
                index % 2 === 1
                  ? "M480 4 V32 C480 46 468 52 454 52 H146 C132 52 120 58 120 72 V80"
                  : "M120 4 V32 C120 46 132 52 146 52 H454 C468 52 480 58 480 72 V80"
              }
              stroke="rgba(125, 211, 252, 0.24)"
              strokeWidth="1.2"
            />
            <circle cx={index % 2 === 1 ? 480 : 120} cy="4" r="3.5" fill="#7dd3fc" />
            <circle cx={index % 2 === 1 ? 120 : 480} cy="80" r="4" fill="#38bdf8" />
          </svg>
        </div>
      )}

      {gallery.modalElement}
    </div>
  );
}

export default function Projects() {
  const sectionRef = useRef<HTMLElement>(null);
  const [projects, setProjects] = useState<PublicProject[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadNonce, setReloadNonce] = useState(0);
  const shouldReduceMotion = useReducedMotion();

  useEffect(() => {
    const controller = new AbortController();

    async function loadProjects() {
      try {
        setError("");
        setLoading(true);

        const response = await fetch("/api/projects", {
          method: "GET",
          cache: "no-store",
          signal: controller.signal,
        });

        if (!response.ok) {
          throw new Error(`Unable to load published projects (HTTP ${response.status}).`);
        }

        const payload = await response.json();
        if (!Array.isArray(payload)) {
          throw new Error("Received an unexpected project response format.");
        }

        const normalized = payload
          .map(normalizeProjectDto)
          .filter((item): item is PublicProject => item !== null);

        if (!controller.signal.aborted) {
          setProjects(normalized);
        }
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") {
          return;
        }
        if (!controller.signal.aborted) {
          setProjects([]);
          setError(
            err instanceof Error
              ? err.message
              : "Unable to connect to portfolio backend. Please retry."
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    void loadProjects();

    return () => controller.abort();
  }, [reloadNonce]);

  const projectsSignature = useMemo(
    () => projects.map((p) => p.id).join(","),
    [projects]
  );

  useScrollChoreography(
    sectionRef,
    ({ isDesktop, enable3D, root }) => {
      ensureScrollTrigger();
      const headLine1 = root.querySelector<HTMLElement>(".projects-heading-line-1");
      const headLine2 = root.querySelector<HTMLElement>(".projects-heading-indent");
      const datumRule = root.querySelector<HTMLElement>(".projects-masthead-datum");

      if (headLine1 || headLine2 || datumRule) {
        const headTl = gsap.timeline({
          scrollTrigger: {
            trigger: root,
            start: "top 86%",
            end: "top 24%",
            scrub: 0.68,
            invalidateOnRefresh: true,
          },
        });
        if (headLine1) {
          headTl.fromTo(
            headLine1,
            {
              x: isDesktop ? -38 : -10,
              z: enable3D ? -95 : 0,
              rotateX: enable3D ? 16 : 0,
              scale: isDesktop ? 1.07 : 1.02,
            },
            { x: 0, z: 0, rotateX: 0, scale: 1, ease: "none" },
            0
          );
        }
        if (headLine2) {
          headTl.fromTo(
            headLine2,
            {
              x: isDesktop ? 44 : 12,
              z: enable3D ? 80 : 0,
              rotateY: enable3D ? -14 : 0,
              scale: isDesktop ? 1.08 : 1.02,
            },
            { x: 0, z: 0, rotateY: 0, scale: 1, ease: "none" },
            0
          );
        }
        if (datumRule) {
          headTl.fromTo(
            datumRule,
            { scaleX: 0.15, transformOrigin: "left center", opacity: 0.25 },
            { scaleX: 1, opacity: 1, ease: "none" },
            0.12
          );
        }
      }

      const cards = Array.from(
        root.querySelectorAll<HTMLElement>(".project-editorial-showcase")
      );

      cards.forEach((card, idx) => {
        const isPanoramic = idx > 0;
        const curtain = card.querySelector<HTMLElement>(".project-visual-curtain");
        const depthLayer = card.querySelector<HTMLElement>(".project-preview-depth-layer");
        const titleHeading = card.querySelector<HTMLElement>(".project-showcase-title");
        const metaTop = card.querySelector<HTMLElement>(".project-meta-top");
        const desc = card.querySelector<HTMLElement>(".project-description");

        const cardTl = gsap.timeline({
          scrollTrigger: {
            trigger: card,
            start: "top 88%",
            end: "top 28%",
            scrub: 0.7,
            invalidateOnRefresh: true,
          },
        });

        if (curtain) {
          cardTl.fromTo(
            curtain,
            {
              clipPath: isPanoramic
                ? "inset(18% 0% 0% 0%)"
                : "inset(0% 28% 0% 0%)",
              scale: 1.04,
            },
            {
              clipPath: "inset(0% 0% 0% 0%)",
              scale: 1,
              ease: "power2.out",
            },
            0
          );
        }

        if (depthLayer) {
          cardTl.fromTo(
            depthLayer,
            {
              scale: isDesktop ? 1.1 : 1.04,
              y: isDesktop ? 18 : 8,
              rotateX: enable3D && isPanoramic ? 8 : 0,
            },
            { scale: 1, y: 0, rotateX: 0, ease: "power2.out" },
            0
          );
        }

        if (titleHeading) {
          cardTl.fromTo(
            titleHeading,
            {
              x: isDesktop ? (isPanoramic ? -24 : 24) : 0,
              z: enable3D ? 60 : 0,
              rotateY: enable3D ? (isPanoramic ? -10 : 12) : 0,
              transformOrigin: "left center",
            },
            { x: 0, z: 0, rotateY: 0, ease: "power2.out" },
            0
          );
        }

        if (metaTop) {
          cardTl.fromTo(
            metaTop,
            { y: 12, opacity: 0.45 },
            { y: 0, opacity: 1, ease: "power1.out" },
            0.08
          );
        }

        if (desc) {
          cardTl.fromTo(
            desc,
            { y: 14, opacity: 0.68 },
            { y: 0, opacity: 1, ease: "power1.out" },
            0.14
          );
        }
      });

      ScrollTrigger.refresh();
    },
    [projectsSignature, loading, error]
  );

  return (
    <section
      ref={sectionRef}
      className="projects-section section-space theme-projects"
      id="projects"
    >
      <SectionAtmosphere variant="projects" />
      <SectionConduit position="top" tone="cyan" label="CHAPTER 04 // PROJECTS" />

      <div className="projects-editorial-header stage-3d-perspective">
        <div className="projects-header-left">
          <ProgressiveParagraph>
            <div className="projects-header-kicker-row">
              <span className="eyebrow eyebrow-electric">04 / PROJECTS — SELECTED WORK</span>
              <span className="projects-count-pill">
                {loading
                  ? "SYNCING PROJECTS"
                  : `${String(projects.length).padStart(2, "0")} ARCHITECTURAL SYSTEMS`}
              </span>
            </div>
          </ProgressiveParagraph>

          <IlluminatedHeading tone="cyan">
            <h2 className="projects-oversized-heading">
              <span className="section-heading-line block projects-heading-line-1">
                <SplitWordReveal text="SELECTED" scrubScroll letterSpacingSettle />
              </span>
              <span className="section-heading-line block projects-heading-indent">
                <SplitWordReveal
                  text="WORK."
                  wordClassName="projects-metallic-blue-accent"
                  scrubScroll
                  letterSpacingSettle
                  sweepOnView
                />
              </span>
            </h2>
          </IlluminatedHeading>
        </div>

        <ProgressiveParagraph delay={0.14} className="projects-header-right">
          <p className="projects-editorial-lead">Ideas Into Reality.</p>
          <p className="projects-editorial-sub">
            A curated exhibition of production systems, AI verification architecture and interactive product explorations.
          </p>
        </ProgressiveParagraph>

        <div className="projects-masthead-datum" aria-hidden="true" />
      </div>

      {loading ? (
        <div
          className="projects-showcase-stack proj-skeleton-grid"
          aria-busy="true"
          aria-label="Loading published projects"
        >
          {[0, 1].map((slot) => (
            <div key={slot} className="proj-skeleton-case">
              <div className="proj-skeleton-box" style={{ minHeight: "320px" }} />
              <div style={{ display: "flex", flexDirection: "column", gap: "16px", justifyContent: "center" }}>
                <div className="proj-skeleton-box" style={{ height: "16px", width: "42%" }} />
                <div className="proj-skeleton-box" style={{ height: "38px", width: "78%" }} />
                <div className="proj-skeleton-box" style={{ height: "72px", width: "100%" }} />
                <div className="proj-skeleton-box" style={{ height: "34px", width: "55%" }} />
              </div>
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="projects-showcase-stack">
          <div className="proj-state-card proj-state-error" role="alert">
            <span className="proj-state-kicker">BACKEND CONNECTION ERROR</span>
            <h3 className="proj-state-title">Unable to Load Published Projects</h3>
            <p className="proj-state-copy">{error}</p>
            <button
              type="button"
              className="project-link-btn project-link-btn-primary"
              onClick={() => setReloadNonce((n) => n + 1)}
            >
              <RefreshCw size={15} aria-hidden="true" />
              <span>Retry Loading Projects</span>
            </button>
          </div>
        </div>
      ) : projects.length === 0 ? (
        <div className="projects-showcase-stack">
          <div className="proj-state-card" role="status">
            <span className="proj-state-kicker">ARCHIVE STATUS</span>
            <h3 className="proj-state-title">No Published Projects Yet</h3>
            <p className="proj-state-copy">
              Published case studies from the portfolio database will appear here once enabled in Admin Studio.
            </p>
          </div>
        </div>
      ) : (
        <div className="projects-showcase-stack projects-3d-stack">
          {projects.map((project, index) =>
            index === 0 ? (
              <FeaturedProjectShowcase
                key={project.id}
                project={project}
                index={index}
                totalCount={projects.length}
                reduceMotion={!!shouldReduceMotion}
              />
            ) : (
              <PanoramicProjectShowcase
                key={project.id}
                project={project}
                index={index}
                totalCount={projects.length}
                reduceMotion={!!shouldReduceMotion}
              />
            )
          )}
        </div>
      )}

      <SectionConduit
        position="bottom"
        tone="cyan"
        label="ENTERING // JOURNEY"
        bridgeTitle="05 // 3D CHRONOLOGY"
      />
    </section>
  );
}
