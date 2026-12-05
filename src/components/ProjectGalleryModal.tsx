"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, ImageOff, X } from "lucide-react";

export interface ProjectMediaSlide {
  src: string;
  label: string;
}

interface ProjectGalleryModalProps {
  open: boolean;
  projectTitle: string;
  slides: ProjectMediaSlide[];
  activeIndex: number;
  onSelectIndex: (index: number) => void;
  onClose: () => void;
}

export default function ProjectGalleryModal({
  open,
  projectTitle,
  slides,
  activeIndex,
  onSelectIndex,
  onClose,
}: ProjectGalleryModalProps) {
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const touchStartXRef = useRef<number | null>(null);

  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const [errorSrc, setErrorSrc] = useState<string | null>(null);

  const safeIndex =
    slides.length > 0 ? Math.max(0, Math.min(activeIndex, slides.length - 1)) : 0;
  const activeSlide = slides[safeIndex] ?? null;
  const activeSrc = activeSlide?.src ?? "";
  const isLoaded = Boolean(activeSrc && loadedSrc === activeSrc);
  const hasError = Boolean(activeSrc && errorSrc === activeSrc);

  useEffect(() => {
    if (!open || typeof document === "undefined") return;

    openerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const focusTimer = window.setTimeout(() => {
      closeButtonRef.current?.focus();
    }, 0);

    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = previousOverflow;
      openerRef.current?.focus();
    };
  }, [open]);

  useEffect(() => {
    if (!open || typeof window === "undefined") return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }

      if (slides.length <= 1) return;

      if (event.key === "ArrowRight") {
        event.preventDefault();
        onSelectIndex((safeIndex + 1) % slides.length);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        onSelectIndex((safeIndex - 1 + slides.length) % slides.length);
      } else if (event.key === "Home") {
        event.preventDefault();
        onSelectIndex(0);
      } else if (event.key === "End") {
        event.preventDefault();
        onSelectIndex(slides.length - 1);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, safeIndex, slides.length, onClose, onSelectIndex]);

  if (!open || !activeSlide || typeof document === "undefined") {
    return null;
  }

  return createPortal(
    <div
      className="proj-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="project-gallery-modal-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="proj-modal-dialog">
        <div className="proj-modal-header">
          <div className="proj-modal-heading-meta">
            <span className="proj-modal-kicker">
              {activeSlide.label} · {String(safeIndex + 1).padStart(2, "0")} /{" "}
              {String(slides.length).padStart(2, "0")}
            </span>
            <h3 id="project-gallery-modal-title" className="proj-modal-title">
              {projectTitle}
            </h3>
          </div>

          <div className="proj-modal-actions">
            {slides.length > 1 && (
              <span className="proj-counter-pill" aria-live="polite">
                {safeIndex + 1} / {slides.length}
              </span>
            )}
            <button
              ref={closeButtonRef}
              type="button"
              className="proj-modal-close"
              onClick={onClose}
              aria-label="Close gallery preview"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div
          className="proj-modal-stage"
          onTouchStart={(event) => {
            touchStartXRef.current = event.changedTouches[0]?.clientX ?? null;
          }}
          onTouchEnd={(event) => {
            if (slides.length <= 1 || touchStartXRef.current === null) return;
            const endX = event.changedTouches[0]?.clientX ?? touchStartXRef.current;
            const deltaX = endX - touchStartXRef.current;
            touchStartXRef.current = null;
            if (Math.abs(deltaX) < 42) return;
            if (deltaX < 0) {
              onSelectIndex((safeIndex + 1) % slides.length);
            } else {
              onSelectIndex((safeIndex - 1 + slides.length) % slides.length);
            }
          }}
        >
          {!isLoaded && !hasError && <div className="proj-media-skeleton" aria-hidden="true" />}

          {hasError ? (
            <div className="proj-state-copy" style={{ padding: "24px", textAlign: "center" }}>
              <ImageOff size={28} style={{ margin: "0 auto 8px", color: "#94a3b8" }} />
              <p style={{ margin: 0 }}>
                Unable to load this screenshot right now.
              </p>
            </div>
          ) : (
            /* eslint-disable-next-line @next/next/no-img-element -- Direct no-store streaming for private media proxy without Next/Image cache */
            <img
              key={activeSrc}
              src={activeSrc}
              alt={`${projectTitle} — ${activeSlide.label}`}
              className="proj-modal-img"
              decoding="async"
              referrerPolicy="no-referrer"
              onLoad={() => setLoadedSrc(activeSrc)}
              onError={() => setErrorSrc(activeSrc)}
            />
          )}

          {slides.length > 1 && (
            <>
              <button
                type="button"
                className="proj-modal-arrow proj-modal-prev"
                onClick={() =>
                  onSelectIndex((safeIndex - 1 + slides.length) % slides.length)
                }
                aria-label="Previous screenshot"
              >
                <ChevronLeft size={20} />
              </button>
              <button
                type="button"
                className="proj-modal-arrow proj-modal-next"
                onClick={() => onSelectIndex((safeIndex + 1) % slides.length)}
                aria-label="Next screenshot"
              >
                <ChevronRight size={20} />
              </button>
            </>
          )}
        </div>

        {slides.length > 1 && (
          <div className="proj-modal-footer">
            <div className="proj-thumb-strip" role="tablist" aria-label="Gallery screenshots">
              {slides.map((slide, idx) => (
                <button
                  key={`${slide.src}-${idx}`}
                  type="button"
                  role="tab"
                  aria-selected={idx === safeIndex}
                  aria-label={`View ${slide.label}`}
                  onClick={() => onSelectIndex(idx)}
                  className={`proj-thumb-btn ${idx === safeIndex ? "is-active" : ""}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- Unoptimized thumbnail proxy preview */}
                  <img
                    src={slide.src}
                    alt={`${projectTitle} thumbnail ${idx + 1}`}
                    className="proj-thumb-img"
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                  />
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
