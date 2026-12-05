"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ExternalLink,
  FileText,
  ImageOff,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";

interface AchievementPreviewModalProps {
  open: boolean;
  title: string;
  subtitle?: string | null;
  fileUrl: string | null;
  mimeType: string | null;
  onClose: () => void;
}

export default function AchievementPreviewModal({
  open,
  title,
  subtitle,
  fileUrl,
  mimeType,
  onClose,
}: AchievementPreviewModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  const [zoom, setZoom] = useState(1);
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const [errorUrl, setErrorUrl] = useState<string | null>(null);

  const isPdf =
    mimeType?.toLowerCase() === "application/pdf" ||
    Boolean(fileUrl?.toLowerCase().includes(".pdf"));

  const isLoaded = Boolean(fileUrl && loadedUrl === fileUrl);
  const hasError = Boolean(fileUrl && errorUrl === fileUrl);

  useEffect(() => {
    if (!open || typeof document === "undefined") return;

    openerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const focusTimer = window.setTimeout(() => {
      closeBtnRef.current?.focus();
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

      if (event.key === "Tab" && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusables.length === 0) return;

        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;

        if (event.shiftKey && (active === first || !dialogRef.current.contains(active))) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && active === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open || !fileUrl || typeof document === "undefined") {
    return null;
  }

  return createPortal(
    <div
      className="ach-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ach-modal-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div ref={dialogRef} className="ach-modal-dialog">
        <div className="ach-modal-header">
          <div className="ach-modal-heading">
            <span className="ach-doc-tag">
              {isPdf ? "PDF CERTIFICATE PREVIEW" : "CERTIFICATE PREVIEW"}
              {subtitle ? ` · ${subtitle}` : ""}
            </span>
            <h3 id="ach-modal-title" className="ach-modal-title">
              {title}
            </h3>
          </div>

          <div className="ach-modal-controls">
            {!isPdf && !hasError && (
              <>
                <button
                  type="button"
                  className="ach-modal-tool-btn"
                  onClick={() => setZoom((z) => Math.max(0.75, Number((z - 0.25).toFixed(2))))}
                  disabled={zoom <= 0.75}
                  aria-label="Zoom out certificate"
                >
                  <ZoomOut size={15} />
                  <span>-</span>
                </button>
                <button
                  type="button"
                  className="ach-modal-tool-btn"
                  onClick={() => setZoom(1)}
                  disabled={zoom === 1}
                  aria-label="Reset zoom"
                >
                  <RotateCcw size={14} />
                  <span>{Math.round(zoom * 100)}%</span>
                </button>
                <button
                  type="button"
                  className="ach-modal-tool-btn"
                  onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.25).toFixed(2))))}
                  disabled={zoom >= 2.5}
                  aria-label="Zoom in certificate"
                >
                  <ZoomIn size={15} />
                  <span>+</span>
                </button>
              </>
            )}

            <a
              href={fileUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="ach-modal-tool-btn"
            >
              <ExternalLink size={14} />
              <span>{isPdf ? "Open PDF" : "Open File"}</span>
            </a>

            <button
              ref={closeBtnRef}
              type="button"
              className="ach-modal-tool-btn"
              onClick={onClose}
              aria-label="Close certificate viewer"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="ach-modal-stage">
          {!isLoaded && !hasError && <div className="ach-shimmer" aria-hidden="true" />}

          {hasError ? (
            <div className="ach-state-copy" style={{ padding: "24px", textAlign: "center" }}>
              <ImageOff size={28} style={{ margin: "0 auto 10px", color: "#94a3b8" }} />
              <p style={{ margin: "0 0 12px" }}>
                Inline preview is unavailable in this browser.
              </p>
              <a
                href={fileUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="ach-action-link"
              >
                <FileText size={14} />
                <span>Open Certificate in New Tab</span>
              </a>
            </div>
          ) : isPdf ? (
            <iframe
              key={fileUrl}
              src={fileUrl}
              title={`PDF Certificate — ${title}`}
              className="ach-modal-pdf"
              onLoad={() => setLoadedUrl(fileUrl)}
              onError={() => setErrorUrl(fileUrl)}
            />
          ) : (
            <div className="ach-modal-img-wrap">
              {/* eslint-disable-next-line @next/next/no-img-element -- Direct unoptimized proxy URL preserves private cache restrictions */}
              <img
                key={fileUrl}
                src={fileUrl}
                alt={`${title} certificate`}
                className="ach-modal-img"
                style={
                  zoom > 1
                    ? {
                        width: `${Math.round(zoom * 100)}%`,
                        maxWidth: "none",
                        maxHeight: "none",
                      }
                    : zoom < 1
                      ? { transform: `scale(${zoom})` }
                      : undefined
                }
                decoding="async"
                referrerPolicy="no-referrer"
                onLoad={() => setLoadedUrl(fileUrl)}
                onError={() => setErrorUrl(fileUrl)}
              />
            </div>
          )}
        </div>

        {isPdf && (
          <p className="ach-modal-pdf-mobile-note">
            If your mobile browser does not display embedded PDFs inline, use Open PDF above.
          </p>
        )}
      </div>
    </div>,
    document.body
  );
}
