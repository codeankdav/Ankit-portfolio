"use client";

import { useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Maximize2 } from "lucide-react";
import ProjectGalleryModal, { type ProjectMediaSlide } from "./ProjectGalleryModal";

export interface StageProjectMedia {
  id: string;
  title: string;
  slug: string;
  category: string;
  technologies: string[];
  image: string | null;
  screenshots: string[];
}

function getNeutralMonogram(title: string): string {
  const words = title
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0] ?? ""}${words[1][0] ?? ""}`.toUpperCase();
  }
  return (title.trim().slice(0, 2) || "PR").toUpperCase();
}

export function buildProjectMediaSlides(project: {
  image: string | null;
  screenshots: string[];
}): ProjectMediaSlide[] {
  const list: ProjectMediaSlide[] = [];
  if (project.image) {
    list.push({ src: project.image, label: "Cover Screenshot" });
  }
  (project.screenshots || []).forEach((src, idx) => {
    if (src) {
      list.push({ src, label: `Screenshot ${idx + 1}` });
    }
  });
  return list;
}

export function ProjectViewportNeutralPlaceholder({
  project,
  index,
}: {
  project: Pick<StageProjectMedia, "title" | "slug" | "category" | "technologies">;
  index: number;
}) {
  const initials = getNeutralMonogram(project.title);

  return (
    <div className="proj-placeholder-stage" aria-hidden="true">
      <div className="arch-chrome-bar">
        <div className="arch-dots">
          <span />
          <span />
          <span />
        </div>
        <span className="arch-chrome-title">
          {`${project.slug.toUpperCase()} // CASE STUDY`}
        </span>
        <span className="arch-chrome-badge">SYSTEM PREVIEW</span>
      </div>

      <div className="proj-placeholder-body">
        <div className="proj-placeholder-emblem">
          <span className="proj-placeholder-monogram">{initials}</span>
          <span className="proj-placeholder-caption">
            Screenshot preview pending
          </span>
        </div>

        <div className="proj-placeholder-meta">
          <div className="proj-placeholder-card">
            <span className="arch-telemetry-kicker">PROJECT DOMAIN</span>
            <span className="proj-placeholder-title">{project.title}</span>
            <span className="proj-placeholder-caption">{project.category}</span>
          </div>

          {project.technologies.length > 0 && (
            <div className="proj-placeholder-card">
              <span className="arch-telemetry-kicker">TECHNOLOGY STACK</span>
              <div className="arch-module-pills">
                {project.technologies.slice(0, 6).map((tech) => (
                  <span key={tech} className="arch-module-pill">
                    {tech}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="arch-telemetry-foot">
            <span>CASE // {String(index + 1).padStart(2, "0")}</span>
            <span>NO COVER UPLOADED</span>
          </div>
        </div>
      </div>
    </div>
  );
}

interface ProjectMediaViewportProps {
  project: StageProjectMedia;
  index: number;
  layoutMode: "featured" | "panoramic";
  slides: ProjectMediaSlide[];
  activeIndex: number;
  onOpenModal: () => void;
}

export function ProjectMediaViewport({
  project,
  index,
  layoutMode,
  slides,
  activeIndex,
  onOpenModal,
}: ProjectMediaViewportProps) {
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const [errorSrc, setErrorSrc] = useState<string | null>(null);

  const safeIdx =
    slides.length > 0 ? Math.max(0, Math.min(activeIndex, slides.length - 1)) : 0;
  const activeSlide = slides[safeIdx] ?? null;

  if (!activeSlide || errorSrc === activeSlide.src) {
    return <ProjectViewportNeutralPlaceholder project={project} index={index} />;
  }

  const isLoadingImage = loadedSrc !== activeSlide.src;

  return (
    <div className={`project-image-depth-stage mode-${layoutMode}`}>
      <div className="project-image-echo" aria-hidden="true" />
      <div className="proj-media-frame">
        <button
          type="button"
          className="proj-viewport-btn"
          onClick={(event) => {
            event.stopPropagation();
            onOpenModal();
          }}
          aria-label={`Open fullscreen preview for ${project.title} (${activeSlide.label})`}
        >
          {isLoadingImage && (
            <div className="proj-media-skeleton" aria-hidden="true" />
          )}
          {/* eslint-disable-next-line @next/next/no-img-element -- Direct unoptimized rendering preserves /api/projects/[id]/media private no-store authorization */}
          <img
            src={activeSlide.src}
            alt={`${project.title} — ${activeSlide.label}`}
            className="proj-media-img"
            loading={index === 0 && safeIdx === 0 ? "eager" : "lazy"}
            decoding="async"
            referrerPolicy="no-referrer"
            onLoad={() => setLoadedSrc(activeSlide.src)}
            onError={() => setErrorSrc(activeSlide.src)}
          />
          <span className="proj-media-expand-pill" aria-hidden="true">
            <Maximize2 size={11} />
            <span>
              {slides.length > 1
                ? `Gallery (${safeIdx + 1}/${slides.length})`
                : "View Full"}
            </span>
          </span>
        </button>
      </div>
    </div>
  );
}

export function ProjectGalleryControls({
  projectTitle,
  slides,
  activeIndex,
  onSelectIndex,
}: {
  projectTitle: string;
  slides: ProjectMediaSlide[];
  activeIndex: number;
  onSelectIndex: (index: number) => void;
}) {
  const touchStartXRef = useRef<number | null>(null);

  if (slides.length <= 1) {
    return null;
  }

  const safeIdx = Math.max(0, Math.min(activeIndex, slides.length - 1));

  return (
    <div
      className="proj-gallery-bar"
      onClick={(event) => event.stopPropagation()}
      onTouchStart={(event) => {
        touchStartXRef.current = event.changedTouches[0]?.clientX ?? null;
      }}
      onTouchEnd={(event) => {
        if (touchStartXRef.current === null) return;
        const endX = event.changedTouches[0]?.clientX ?? touchStartXRef.current;
        const deltaX = endX - touchStartXRef.current;
        touchStartXRef.current = null;
        if (Math.abs(deltaX) < 40) return;
        if (deltaX < 0) {
          onSelectIndex((safeIdx + 1) % slides.length);
        } else {
          onSelectIndex((safeIdx - 1 + slides.length) % slides.length);
        }
      }}
    >
      <div
        className="proj-thumb-strip"
        role="tablist"
        aria-label={`${projectTitle} screenshots`}
      >
        {slides.map((slide, idx) => (
          <button
            key={`${slide.src}-${idx}`}
            type="button"
            role="tab"
            aria-selected={idx === safeIdx}
            aria-label={`Select ${slide.label}`}
            onClick={() => onSelectIndex(idx)}
            className={`proj-thumb-btn ${idx === safeIdx ? "is-active" : ""}`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- Direct proxy thumbnail without Next shared optimization cache */}
            <img
              src={slide.src}
              alt={`${projectTitle} ${slide.label} thumbnail`}
              className="proj-thumb-img"
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
            />
          </button>
        ))}
      </div>

      <div className="proj-nav-cluster">
        <span className="proj-counter-pill">
          {String(safeIdx + 1).padStart(2, "0")} / {String(slides.length).padStart(2, "0")}
        </span>
        <button
          type="button"
          className="proj-nav-btn"
          onClick={() => onSelectIndex((safeIdx - 1 + slides.length) % slides.length)}
          aria-label={`Previous screenshot for ${projectTitle}`}
        >
          <ChevronLeft size={16} />
        </button>
        <button
          type="button"
          className="proj-nav-btn"
          onClick={() => onSelectIndex((safeIdx + 1) % slides.length)}
          aria-label={`Next screenshot for ${projectTitle}`}
        >
          <ChevronRight size={16} />
        </button>
      </div>
    </div>
  );
}

export function useProjectGalleryState(project: StageProjectMedia) {
  const slides = useMemo(() => buildProjectMediaSlides(project), [project]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [modalOpen, setModalOpen] = useState(false);

  const clampedIndex =
    slides.length > 0 ? Math.min(activeIndex, slides.length - 1) : 0;

  return {
    slides,
    activeIndex: clampedIndex,
    setActiveIndex,
    modalOpen,
    openModal: () => {
      if (slides.length > 0) setModalOpen(true);
    },
    closeModal: () => setModalOpen(false),
    modalElement: (
      <ProjectGalleryModal
        open={modalOpen}
        projectTitle={project.title}
        slides={slides}
        activeIndex={clampedIndex}
        onSelectIndex={setActiveIndex}
        onClose={() => setModalOpen(false)}
      />
    ),
  };
}
