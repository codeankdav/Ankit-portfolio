"use client";

import { Eye, RotateCcw, Save, UploadCloud } from "lucide-react";
import styles from "@/components/admin/adminStyles";
import { formatAdminDate } from "@/components/admin/types";

interface CmsStatusBarProps {
  draftVersion: number;
  publishedVersion: number;
  isPublished: boolean;
  hasUnpublishedChanges: boolean;
  hasLocalDirty: boolean;
  publishedAt: string | null;
  saving: boolean;
  publishing: boolean;
  mfaEnrolled: boolean;
  publishLabel?: string;
  onDiscardLocal?: () => void;
  onSaveDraft: () => void;
  onPreviewDraft?: () => void;
  onPublish: () => void;
  onUnpublish?: () => void;
}

export default function CmsStatusBar({
  draftVersion,
  publishedVersion,
  isPublished,
  hasUnpublishedChanges,
  hasLocalDirty,
  publishedAt,
  saving,
  publishing,
  mfaEnrolled,
  publishLabel = "Publish Changes",
  onDiscardLocal,
  onSaveDraft,
  onPreviewDraft,
  onPublish,
  onUnpublish,
}: CmsStatusBarProps) {
  return (
    <div
      className={styles.panel}
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        flexWrap: "wrap",
        gap: "12px",
        padding: "14px 18px",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
        <span
          className={`${styles.statusBadge} ${
            isPublished ? styles.statusPublished : styles.statusDraft
          }`}
        >
          {isPublished ? `Live · v${publishedVersion}` : "Unpublished"}
        </span>

        <span className={`${styles.statusBadge} ${styles.statusRead}`}>
          Draft · v{draftVersion}
        </span>

        {hasUnpublishedChanges && (
          <span className={`${styles.statusBadge} ${styles.statusPending}`}>
            Pending Publication
          </span>
        )}

        {hasLocalDirty && (
          <span className={`${styles.statusBadge} ${styles.statusFeatured}`}>
            Unsaved Edits
          </span>
        )}

        {publishedAt && (
          <span style={{ fontSize: "12px", color: "#94a3b8" }}>
            Last published {formatAdminDate(publishedAt)}
          </span>
        )}
      </div>

      <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
        {onDiscardLocal && hasLocalDirty && (
          <button
            type="button"
            className={styles.btnSecondary}
            onClick={onDiscardLocal}
            disabled={saving || publishing}
          >
            <RotateCcw size={14} />
            Discard Local
          </button>
        )}

        {onPreviewDraft && (
          <button
            type="button"
            className={styles.btnSecondary}
            onClick={onPreviewDraft}
            disabled={saving || publishing}
          >
            <Eye size={14} />
            Preview Draft
          </button>
        )}

        <button
          type="button"
          className={styles.btnSecondary}
          onClick={onSaveDraft}
          disabled={!hasLocalDirty || saving || publishing}
        >
          <Save size={14} />
          {saving ? "Saving Draft..." : "Save Draft"}
        </button>

        <button
          type="button"
          className={styles.btnPrimary}
          onClick={onPublish}
          disabled={!mfaEnrolled || saving || publishing || hasLocalDirty}
          title={
            !mfaEnrolled
              ? "Enroll 2FA in Security Center before publishing"
              : hasLocalDirty
              ? "Save local draft changes before publishing"
              : undefined
          }
        >
          <UploadCloud size={14} />
          {publishing ? "Publishing..." : publishLabel}
        </button>

        {onUnpublish && isPublished && (
          <button
            type="button"
            className={styles.btnDanger}
            onClick={onUnpublish}
            disabled={!mfaEnrolled || saving || publishing}
          >
            Unpublish
          </button>
        )}
      </div>
    </div>
  );
}
