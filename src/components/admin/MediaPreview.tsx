"use client";

import { useEffect, useState } from "react";
import { ExternalLink, FileText, X } from "lucide-react";
import { resolveAdminAssetPreviewSrc } from "./types";
import styles from "./adminStyles";

interface MediaPreviewProps {
  open: boolean;
  title: string;
  subtitle?: string;
  assetRef: string | null;
  mimeType?: string | null;
  onClose: () => void;
}

export default function MediaPreview({
  open,
  title,
  subtitle,
  assetRef,
  mimeType,
  onClose,
}: MediaPreviewProps) {
  const [failedAssetRef, setFailedAssetRef] = useState<string | null>(null);
  const loadError = Boolean(assetRef && failedAssetRef === assetRef);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open || !assetRef) return null;

  const src = resolveAdminAssetPreviewSrc(assetRef);
  const isPdf =
    mimeType?.toLowerCase() === "application/pdf" ||
    assetRef.toLowerCase().includes(".pdf");

  return (
    <div
      className={styles.modalBackdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="media-preview-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={styles.modalCard}>
        <div className={styles.modalHeader}>
          <div>
            <span className={styles.eyebrow}>AUTHENTICATED PRIVATE PREVIEW</span>
            <h2 id="media-preview-title" className={styles.modalTitle}>
              {title}
            </h2>
            {subtitle && (
              <p className={styles.panelSub} style={{ marginTop: "4px" }}>
                {subtitle}
              </p>
            )}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            {src && (
              <a
                href={src}
                target="_blank"
                rel="noreferrer"
                className={styles.btnSecondary}
              >
                <ExternalLink size={15} />
                <span>Open File</span>
              </a>
            )}
            <button
              type="button"
              className={styles.iconBtn}
              onClick={onClose}
              aria-label="Close preview"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {!src ? (
          <div className={styles.bannerError}>
            <span>Invalid or unsupported asset reference for preview.</span>
          </div>
        ) : loadError ? (
          <div className={styles.bannerError}>
            <span>
              Unable to render preview inline. Use Open File to verify the streamed asset.
            </span>
          </div>
        ) : isPdf ? (
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            <iframe
              src={src}
              title={`PDF Preview — ${title}`}
              className={styles.previewPdf}
              onError={() => setFailedAssetRef(assetRef)}
            />
            <div style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "12px", color: "#94a3b8" }}>
              <FileText size={14} />
              <span>PDF streamed securely through authenticated admin proxy.</span>
            </div>
          </div>
        ) : (
          /* eslint-disable-next-line @next/next/no-img-element -- Bypass Next shared image cache for private Blob previews */
          <img
            src={src}
            alt={title}
            className={styles.previewFrame}
            onError={() => setFailedAssetRef(assetRef)}
          />
        )}
      </div>
    </div>
  );
}
