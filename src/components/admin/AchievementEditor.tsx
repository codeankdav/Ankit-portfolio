"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { AlertTriangle, Eye, FileText, Save, Trash2, X } from "lucide-react";
import { withAdminCsrfHeaders } from "@/lib/csrf-client";
import ConfirmDialog from "./ConfirmDialog";
import MediaPreview from "./MediaPreview";
import MediaUploader from "./MediaUploader";
import {
  ACHIEVEMENT_CATEGORY_LABELS,
  getUploadPurposeForAchievementCategory,
  isCertificateCompatibleWithCategory,
  resolveAdminAssetPreviewSrc,
  toDateInputValue,
  type AchievementCategory,
  type AdminAchievement,
} from "./types";
import styles from "./adminStyles";

interface AchievementEditorProps {
  open: boolean;
  achievement: AdminAchievement | null;
  onClose: () => void;
  onSaved: (message: string) => void;
  onUnauthorized: () => void;
}

interface AchievementFormState {
  title: string;
  category: AchievementCategory;
  issuingOrganization: string;
  issueDate: string;
  credentialId: string;
  verificationUrl: string;
  certificateUrl: string;
  certificateMime: string;
  description: string;
  featured: boolean;
  published: boolean;
  displayOrder: number;
}

function buildInitialState(
  achievement: AdminAchievement | null
): AchievementFormState {
  if (!achievement) {
    return {
      title: "",
      category: "CERTIFICATION",
      issuingOrganization: "",
      issueDate: "",
      credentialId: "",
      verificationUrl: "",
      certificateUrl: "",
      certificateMime: "",
      description: "",
      featured: false,
      published: false,
      displayOrder: 0,
    };
  }

  return {
    title: achievement.title,
    category: achievement.category,
    issuingOrganization: achievement.issuingOrganization || "",
    issueDate: toDateInputValue(achievement.issueDate),
    credentialId: achievement.credentialId || "",
    verificationUrl: achievement.verificationUrl || "",
    certificateUrl: achievement.certificateUrl || "",
    certificateMime: achievement.certificateMime || "",
    description: achievement.description || "",
    featured: achievement.featured,
    published: achievement.published,
    displayOrder: achievement.displayOrder ?? 0,
  };
}

export default function AchievementEditor({
  open,
  achievement,
  onClose,
  onSaved,
  onUnauthorized,
}: AchievementEditorProps) {
  const initialSnapshot = useMemo(
    () => buildInitialState(achievement),
    [achievement]
  );
  const [form, setForm] = useState<AchievementFormState>(initialSnapshot);
  const [activeUploads, setActiveUploads] = useState(0);
  const [sessionUnattachedUploads, setSessionUnattachedUploads] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);
  const [confirmPublishOpen, setConfirmPublishOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const titleInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => titleInputRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [open]);

  const isDirty = useMemo(
    () => JSON.stringify(form) !== JSON.stringify(initialSnapshot),
    [form, initialSnapshot]
  );

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === "Escape" &&
        !saving &&
        !previewOpen &&
        !confirmDiscardOpen &&
        !confirmPublishOpen
      ) {
        if (isDirty || sessionUnattachedUploads.length > 0) {
          setConfirmDiscardOpen(true);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    open,
    saving,
    previewOpen,
    confirmDiscardOpen,
    confirmPublishOpen,
    isDirty,
    sessionUnattachedUploads.length,
    onClose,
  ]);

  if (!open) return null;

  const isUploading = activeUploads > 0;
  const certificateCompatible = isCertificateCompatibleWithCategory(
    form.certificateUrl,
    form.category
  );
  const uploadPurpose = getUploadPurposeForAchievementCategory(form.category);
  const previewSrc = resolveAdminAssetPreviewSrc(form.certificateUrl);
  const isPdf =
    form.certificateMime.toLowerCase() === "application/pdf" ||
    form.certificateUrl.toLowerCase().includes(".pdf");

  function requestClose() {
    if (saving) return;
    if (isDirty || sessionUnattachedUploads.length > 0) {
      setConfirmDiscardOpen(true);
      return;
    }
    onClose();
  }

  async function persistAchievement() {
    if (saving || isUploading || !certificateCompatible) return;

    setSaving(true);
    setError("");

    const payload = {
      title: form.title.trim(),
      category: form.category,
      issuingOrganization: form.issuingOrganization.trim() || null,
      issueDate: form.issueDate || null,
      credentialId: form.credentialId.trim() || null,
      verificationUrl: form.verificationUrl.trim() || "",
      certificateUrl: form.certificateUrl.trim() || "",
      description: form.description.trim() || null,
      featured: form.featured,
      published: form.published,
      displayOrder: Number.isFinite(form.displayOrder)
        ? Math.max(0, Math.min(9999, Math.trunc(form.displayOrder)))
        : 0,
    };

    try {
      const res = await fetch(
        achievement
          ? `/api/admin/achievements/${achievement.id}`
          : "/api/admin/achievements",
        {
          method: achievement ? "PATCH" : "POST",
          headers: withAdminCsrfHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify(payload),
        }
      );

      if (res.status === 401) {
        onUnauthorized();
        return;
      }

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Unable to save achievement.");
      }

      setConfirmPublishOpen(false);
      onSaved(
        achievement
          ? "Achievement updated successfully."
          : form.published
            ? "Achievement created and published."
            : "Achievement saved as draft."
      );
    } catch (err) {
      setConfirmPublishOpen(false);
      setError(
        err instanceof Error ? err.message : "Unable to save achievement."
      );
    } finally {
      setSaving(false);
    }
  }

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (saving || isUploading || !certificateCompatible) return;

    const transitionsToPublished =
      form.published && (!achievement || !achievement.published);

    if (transitionsToPublished) {
      setConfirmPublishOpen(true);
      return;
    }

    void persistAchievement();
  }

  return (
    <>
      <div
        className={styles.modalBackdrop}
        role="dialog"
        aria-modal="true"
        aria-labelledby="achievement-editor-title"
        onClick={(e) => {
          if (e.target === e.currentTarget) requestClose();
        }}
      >
        <div className={styles.modalCard}>
          <div className={styles.modalHeader}>
            <div>
              <span className={styles.eyebrow}>ACHIEVEMENTS &amp; CREDENTIALS</span>
              <h2 id="achievement-editor-title" className={styles.modalTitle}>
                {achievement
                  ? `Edit: ${achievement.title}`
                  : "Add New Achievement / Certificate"}
              </h2>
            </div>

            <button
              type="button"
              className={styles.iconBtn}
              onClick={requestClose}
              disabled={saving}
              aria-label="Close achievement editor"
            >
              <X size={16} />
            </button>
          </div>

          {error && (
            <div className={styles.bannerError} role="alert">
              <span>{error}</span>
            </div>
          )}

          {isUploading && (
            <div className={styles.bannerWarning} role="status">
              <span>Certificate upload in progress. Saving unlocks once complete.</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className={styles.formStack}>
            <div className={styles.formGrid2}>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>Title *</span>
                <input
                  ref={titleInputRef}
                  className={styles.input}
                  required
                  minLength={2}
                  maxLength={160}
                  value={form.title}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, title: e.target.value }))
                  }
                  placeholder="e.g. AWS Academy Cloud Foundations"
                />
              </label>

              <label className={styles.field}>
                <span className={styles.fieldLabel}>Category *</span>
                <select
                  className={styles.select}
                  value={form.category}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      category: e.target.value as AchievementCategory,
                    }))
                  }
                >
                  {(Object.keys(ACHIEVEMENT_CATEGORY_LABELS) as AchievementCategory[]).map(
                    (cat) => (
                      <option key={cat} value={cat}>
                        {ACHIEVEMENT_CATEGORY_LABELS[cat]}
                      </option>
                    )
                  )}
                </select>
              </label>
            </div>

            <div className={styles.formGrid3}>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>Issuing Organization</span>
                <input
                  className={styles.input}
                  maxLength={140}
                  value={form.issuingOrganization}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      issuingOrganization: e.target.value,
                    }))
                  }
                  placeholder="e.g. AWS Academy, MLH, Coursera"
                />
              </label>

              <label className={styles.field}>
                <span className={styles.fieldLabel}>Issue Date</span>
                <input
                  className={styles.input}
                  type="date"
                  value={form.issueDate}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, issueDate: e.target.value }))
                  }
                />
              </label>

              <label className={styles.field}>
                <span className={styles.fieldLabel}>Display Order</span>
                <input
                  className={styles.input}
                  type="number"
                  min={0}
                  max={9999}
                  value={form.displayOrder}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      displayOrder: Number.parseInt(e.target.value || "0", 10) || 0,
                    }))
                  }
                />
              </label>
            </div>

            <div className={styles.formGrid2}>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>Credential ID</span>
                <input
                  className={styles.input}
                  maxLength={120}
                  value={form.credentialId}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, credentialId: e.target.value }))
                  }
                  placeholder="Optional certificate or badge ID"
                />
              </label>

              <label className={styles.field}>
                <span className={styles.fieldLabel}>Verification URL</span>
                <input
                  className={styles.input}
                  type="url"
                  value={form.verificationUrl}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, verificationUrl: e.target.value }))
                  }
                  placeholder="https://..."
                />
              </label>
            </div>

            <label className={styles.field}>
              <span className={styles.fieldLabel}>Description / Summary</span>
              <textarea
                className={styles.textarea}
                maxLength={3000}
                rows={3}
                value={form.description}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, description: e.target.value }))
                }
                placeholder="Optional hackathon outcome, internship role, or credential scope..."
              />
            </label>

            {/* Certificate Image or PDF Upload */}
            <div className={styles.panel} style={{ padding: "14px" }}>
              <div>
                <span className={styles.fieldLabel}>Certificate Image or PDF</span>
                <p className={styles.fieldHelp} style={{ margin: "2px 0 0" }}>
                  Upload target automatically follows category ({uploadPurpose}). MIME type is verified server-side.
                </p>
              </div>

              {!certificateCompatible && (
                <div className={styles.bannerWarning} role="alert">
                  <div style={{ display: "flex", gap: "10px", alignItems: "flex-start" }}>
                    <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: "2px" }} />
                    <div>
                      <strong>Category Storage Mismatch:</strong> The attached certificate was stored under a different category folder than{" "}
                      <strong>{ACHIEVEMENT_CATEGORY_LABELS[form.category]}</strong>. Please upload a valid replacement certificate for this category or clear the current attachment before saving.
                    </div>
                  </div>
                </div>
              )}

              {form.certificateUrl && (
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", flexWrap: "wrap" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                    <div className={styles.thumbBox} style={{ width: "86px", height: "58px" }}>
                      {isPdf || !previewSrc ? (
                        <FileText size={20} style={{ color: "#38bdf8" }} aria-hidden="true" />
                      ) : (
                        /* eslint-disable-next-line @next/next/no-img-element -- Authenticated private certificate thumbnail */
                        <img
                          src={previewSrc}
                          alt="Attached certificate"
                          className={styles.thumbImg}
                        />
                      )}
                    </div>
                    <div>
                      <span className={styles.primaryName} style={{ fontSize: "13px" }}>
                        {isPdf ? "PDF Certificate Attached" : "Image Certificate Attached"}
                      </span>
                      <span className={styles.secondaryMeta}>
                        Verified MIME: {form.certificateMime || "Verified by server"}
                      </span>
                    </div>
                  </div>

                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className={styles.btnSecondary}
                      onClick={() => setPreviewOpen(true)}
                    >
                      <Eye size={14} />
                      <span>Preview</span>
                    </button>
                    <button
                      type="button"
                      className={styles.btnDanger}
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          certificateUrl: "",
                          certificateMime: "",
                        }))
                      }
                    >
                      <Trash2 size={14} />
                      <span>Clear</span>
                    </button>
                  </div>
                </div>
              )}

              <MediaUploader
                purpose={uploadPurpose}
                allowPdf
                accept="image/png,image/jpeg,image/webp,application/pdf,.png,.jpg,.jpeg,.webp,.pdf"
                label={
                  form.certificateUrl
                    ? `Drop or choose file to replace (${ACHIEVEMENT_CATEGORY_LABELS[form.category]})`
                    : `Drop or choose certificate (${ACHIEVEMENT_CATEGORY_LABELS[form.category]})`
                }
                helperText="PNG, JPEG, WebP, or PDF · Max 4 MB"
                disabled={saving}
                onUnauthorized={onUnauthorized}
                onUploadingChange={(busy) =>
                  setActiveUploads((n) => Math.max(0, n + (busy ? 1 : -1)))
                }
                onUploaded={(asset) => {
                  setSessionUnattachedUploads((prev) => [...prev, asset.assetRef]);
                  setForm((prev) => ({
                    ...prev,
                    certificateUrl: asset.assetRef,
                    certificateMime: asset.mimeType,
                  }));
                }}
              />
            </div>

            <div className={styles.checkboxRow}>
              <label className={styles.checkboxLabel}>
                <input
                  type="checkbox"
                  checked={form.featured}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, featured: e.target.checked }))
                  }
                />
                <span>Featured credential</span>
              </label>

              <label className={styles.checkboxLabel}>
                <input
                  type="checkbox"
                  checked={form.published}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, published: e.target.checked }))
                  }
                />
                <span>Publish publicly (default draft for privacy review)</span>
              </label>
            </div>

            <div className={styles.modalFooter}>
              <button
                type="button"
                className={styles.btnSecondary}
                onClick={requestClose}
                disabled={saving}
              >
                Cancel
              </button>

              <button
                type="submit"
                className={styles.btnPrimary}
                disabled={saving || isUploading || !certificateCompatible}
              >
                <Save size={15} />
                <span>
                  {saving
                    ? "Saving..."
                    : isUploading
                      ? "Wait for Upload..."
                      : achievement
                        ? "Update Achievement"
                        : "Save Achievement"}
                </span>
              </button>
            </div>
          </form>
        </div>
      </div>

      <MediaPreview
        open={previewOpen}
        title={form.title || "Certificate Preview"}
        subtitle={`${ACHIEVEMENT_CATEGORY_LABELS[form.category]}${form.issuingOrganization ? ` · ${form.issuingOrganization}` : ""}`}
        assetRef={form.certificateUrl || null}
        mimeType={form.certificateMime || null}
        onClose={() => setPreviewOpen(false)}
      />

      <ConfirmDialog
        open={confirmPublishOpen}
        title="Confirm Publishing Certificate"
        description={`You are about to make "${form.title}" publicly accessible on your portfolio.`}
        note="Privacy Reminder: Before publishing any certificate image or PDF, verify that sensitive personal details (such as home address, phone number, signatures, or private government IDs) are redacted or excluded."
        confirmLabel="Confirm & Publish"
        variant="warning"
        busy={saving}
        onCancel={() => setConfirmPublishOpen(false)}
        onConfirm={() => void persistAchievement()}
      />

      <ConfirmDialog
        open={confirmDiscardOpen}
        title="Discard Unsaved Achievement Changes?"
        description="Unsaved form changes will be discarded. Any saved database records remain untouched."
        note={
          sessionUnattachedUploads.length > 0
            ? `${sessionUnattachedUploads.length} uploaded certificate file(s) from this session were not saved to a record yet.`
            : undefined
        }
        confirmLabel="Discard Changes"
        cancelLabel="Keep Editing"
        variant="warning"
        onConfirm={onClose}
        onCancel={() => setConfirmDiscardOpen(false)}
      />
    </>
  );
}
