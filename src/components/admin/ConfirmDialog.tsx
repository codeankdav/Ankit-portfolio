"use client";

import { useEffect, useRef } from "react";
import { AlertTriangle, X } from "lucide-react";
import styles from "./adminStyles";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  note?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "danger" | "warning" | "primary";
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function ConfirmDialog({
  open,
  title,
  description,
  note,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  variant = "primary",
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    cancelRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) {
        onCancel();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, busy, onCancel]);

  if (!open) return null;

  return (
    <div
      className={styles.modalBackdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div className={`${styles.modalCard} ${styles.modalCardCompact}`}>
        <div className={styles.modalHeader}>
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <AlertTriangle
              size={20}
              style={{
                color:
                  variant === "danger"
                    ? "#f87171"
                    : variant === "warning"
                      ? "#fbbf24"
                      : "#38bdf8",
                flexShrink: 0,
              }}
              aria-hidden="true"
            />
            <h2 id="confirm-dialog-title" className={styles.modalTitle}>
              {title}
            </h2>
          </div>

          <button
            type="button"
            className={styles.iconBtn}
            onClick={onCancel}
            disabled={busy}
            aria-label="Close confirmation dialog"
          >
            <X size={16} />
          </button>
        </div>

        <p style={{ margin: 0, fontSize: "14px", lineHeight: 1.6, color: "#cbd5e1" }}>
          {description}
        </p>

        {note && (
          <div className={styles.bannerWarning} role="note">
            <span>{note}</span>
          </div>
        )}

        <div className={styles.modalFooter}>
          <button
            ref={cancelRef}
            type="button"
            className={styles.btnSecondary}
            onClick={onCancel}
            disabled={busy}
          >
            {cancelLabel}
          </button>

          <button
            type="button"
            className={variant === "danger" ? styles.btnDanger : styles.btnPrimary}
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? "Processing..." : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
