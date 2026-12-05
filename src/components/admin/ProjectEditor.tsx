"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Eye,
  Save,
  Trash2,
  X,
} from "lucide-react";
import { withAdminCsrfHeaders } from "@/lib/csrf-client";
import ConfirmDialog from "./ConfirmDialog";
import MediaPreview from "./MediaPreview";
import MediaUploader from "./MediaUploader";
import {
  isManagedBlobAssetRef,
  resolveAdminAssetPreviewSrc,
  slugifyProjectTitle,
  type AdminProject,
} from "./types";
import styles from "./adminStyles";

interface ProjectEditorProps {
  open: boolean;
  project: AdminProject | null;
  onClose: () => void;
  onSaved: (message: string) => void;
  onUnauthorized: () => void;
}

interface ProjectFormState {
  title: string;
  slug: string;
  category: string;
  description: string;
  technologies: string;
  image: string;
  screenshots: string[];
  githubUrl: string;
  liveUrl: string;
  featured: boolean;
  published: boolean;
  displayOrder: number;
}

function buildInitialState(project: AdminProject | null): ProjectFormState {
  if (!project) {
    return {
      title: "",
      slug: "",
      category: "",
      description: "",
      technologies: "",
      image: "",
      screenshots: [],
      githubUrl: "",
      liveUrl: "",
      featured: false,
      published: false,
      displayOrder: 0,
    };
  }

  return {
    title: project.title,
    slug: project.slug,
    category: project.category,
    description: project.description,
    technologies: project.technologies.join(", "),
    image: project.image || "",
    screenshots: [...(project.screenshots || [])],
    githubUrl: project.githubUrl || "",
    liveUrl: project.liveUrl || "",
    featured: project.featured,
    published: project.published,
    displayOrder: project.displayOrder ?? 0,
  };
}

export default function ProjectEditor({
  open,
  project,
  onClose,
  onSaved,
  onUnauthorized,
}: ProjectEditorProps) {
  const initialSnapshot = useMemo(() => buildInitialState(project), [project]);
  const [form, setForm] = useState<ProjectFormState>(initialSnapshot);
  const [activeUploads, setActiveUploads] = useState(0);
  const [sessionUnattachedUploads, setSessionUnattachedUploads] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [showExternalCoverInput, setShowExternalCoverInput] = useState(() =>
    Boolean(initialSnapshot.image && !isManagedBlobAssetRef(initialSnapshot.image))
  );
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);
  const [previewTarget, setPreviewTarget] = useState<{
    title: string;
    ref: string;
  } | null>(null);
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
      if (e.key === "Escape" && !saving && !previewTarget && !confirmDiscardOpen) {
        if (isDirty || sessionUnattachedUploads.length > 0) {
          setConfirmDiscardOpen(true);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, saving, previewTarget, confirmDiscardOpen, isDirty, sessionUnattachedUploads.length, onClose]);

  if (!open) return null;

  const isUploading = activeUploads > 0;
  const coverPreviewSrc = resolveAdminAssetPreviewSrc(form.image);

  function requestClose() {
    if (saving) return;
    if (isDirty || sessionUnattachedUploads.length > 0) {
      setConfirmDiscardOpen(true);
      return;
    }
    onClose();
  }

  function moveScreenshot(index: number, delta: -1 | 1) {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= form.screenshots.length) return;
    setForm((prev) => {
      const next = [...prev.screenshots];
      const [moved] = next.splice(index, 1);
      next.splice(nextIdx, 0, moved);
      return { ...prev, screenshots: next };
    });
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (saving || isUploading) return;

    setSaving(true);
    setError("");

    const techList = form.technologies
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);

    const payload = {
      title: form.title.trim(),
      slug: form.slug.trim(),
      category: form.category.trim(),
      description: form.description.trim(),
      technologies: techList,
      image: form.image.trim() || "",
      screenshots: form.screenshots,
      githubUrl: form.githubUrl.trim() || "",
      liveUrl: form.liveUrl.trim() || "",
      featured: form.featured,
      published: form.published,
      displayOrder: Number.isFinite(form.displayOrder)
        ? Math.max(0, Math.min(9999, Math.trunc(form.displayOrder)))
        : 0,
    };

    try {
      const response = await fetch(
        project ? `/api/admin/projects/${project.id}` : "/api/admin/projects",
        {
          method: project ? "PATCH" : "POST",
          headers: withAdminCsrfHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify(payload),
        }
      );

      if (response.status === 401) {
        onUnauthorized();
        return;
      }

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Unable to save project.");
      }

      onSaved(
        project
          ? "Project updated successfully."
          : "Project created as draft successfully."
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save project.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <div
        className={styles.modalBackdrop}
        role="dialog"
        aria-modal="true"
        aria-labelledby="project-editor-title"
        onClick={(e) => {
          if (e.target === e.currentTarget) requestClose();
        }}
      >
        <div className={styles.modalCard}>
          <div className={styles.modalHeader}>
            <div>
              <span className={styles.eyebrow}>PROJECT EDITOR</span>
              <h2 id="project-editor-title" className={styles.modalTitle}>
                {project ? `Edit: ${project.title}` : "Create New Project"}
              </h2>
            </div>

            <button
              type="button"
              className={styles.iconBtn}
              onClick={requestClose}
              disabled={saving}
              aria-label="Close project editor"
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
              <span>Media upload in progress. Saving unlocks automatically when complete.</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className={styles.formStack}>
            <div className={styles.formGrid2}>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>Project Title *</span>
                <input
                  ref={titleInputRef}
                  className={styles.input}
                  required
                  minLength={2}
                  maxLength={100}
                  value={form.title}
                  onChange={(e) => {
                    const nextTitle = e.target.value;
                    setForm((prev) => ({
                      ...prev,
                      title: nextTitle,
                      slug: project ? prev.slug : slugifyProjectTitle(nextTitle),
                    }));
                  }}
                  placeholder="e.g. FakeGuard"
                />
              </label>

              <label className={styles.field}>
                <span className={styles.fieldLabel}>URL Slug *</span>
                <input
                  className={styles.input}
                  required
                  minLength={2}
                  maxLength={120}
                  pattern="[a-z0-9-]+"
                  value={form.slug}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, slug: e.target.value }))
                  }
                  placeholder="e.g. fakeguard"
                />
                <span className={styles.fieldHelp}>Lowercase letters, numbers, hyphens only</span>
              </label>
            </div>

            <div className={styles.formGrid3}>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>Category *</span>
                <input
                  className={styles.input}
                  required
                  minLength={2}
                  maxLength={80}
                  value={form.category}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, category: e.target.value }))
                  }
                  placeholder="e.g. AI TRUST & SECURITY"
                />
              </label>

              <label className={styles.field}>
                <span className={styles.fieldLabel}>Technologies *</span>
                <input
                  className={styles.input}
                  required
                  value={form.technologies}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, technologies: e.target.value }))
                  }
                  placeholder="Next.js, Python, FastAPI"
                />
                <span className={styles.fieldHelp}>Comma-separated (max 15 tags)</span>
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
                <span className={styles.fieldHelp}>Lower number appears first</span>
              </label>
            </div>

            <label className={styles.field}>
              <span className={styles.fieldLabel}>Description *</span>
              <textarea
                className={styles.textarea}
                required
                minLength={10}
                maxLength={3000}
                rows={4}
                value={form.description}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, description: e.target.value }))
                }
                placeholder="Describe problem statement, system architecture, and outcomes..."
              />
            </label>

            <div className={styles.formGrid2}>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>GitHub Repository URL</span>
                <input
                  className={styles.input}
                  type="url"
                  value={form.githubUrl}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, githubUrl: e.target.value }))
                  }
                  placeholder="https://github.com/..."
                />
              </label>

              <label className={styles.field}>
                <span className={styles.fieldLabel}>Live Website URL</span>
                <input
                  className={styles.input}
                  type="url"
                  value={form.liveUrl}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, liveUrl: e.target.value }))
                  }
                  placeholder="https://..."
                />
              </label>
            </div>

            {/* Landing Page Cover Upload Section */}
            <div className={styles.panel} style={{ padding: "14px" }}>
              <div className={styles.panelHeader}>
                <div>
                  <span className={styles.fieldLabel}>Landing Page Cover Screenshot</span>
                  <p className={styles.fieldHelp} style={{ margin: "2px 0 0" }}>
                    Stored privately in Vercel Blob (projects/covers/). PNG, JPEG, or WebP up to 4 MB.
                  </p>
                </div>
                <button
                  type="button"
                  className={styles.btnSecondary}
                  style={{ padding: "5px 10px", fontSize: "12px" }}
                  onClick={() => setShowExternalCoverInput((prev) => !prev)}
                >
                  {showExternalCoverInput ? "Hide URL Input" : "Use External URL"}
                </button>
              </div>

              {coverPreviewSrc ? (
                <div style={{ display: "flex", alignItems: "center", gap: "14px", flexWrap: "wrap" }}>
                  <div className={styles.thumbBox} style={{ width: "120px", height: "78px" }}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- Authenticated private Blob proxy preview */}
                    <img src={coverPreviewSrc} alt="Cover preview" className={styles.thumbImg} />
                  </div>
                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className={styles.btnSecondary}
                      onClick={() =>
                        setPreviewTarget({
                          title: `${form.title || "Project"} — Cover`,
                          ref: form.image,
                        })
                      }
                    >
                      <Eye size={14} />
                      <span>Preview</span>
                    </button>
                    <button
                      type="button"
                      className={styles.btnDanger}
                      onClick={() => setForm((prev) => ({ ...prev, image: "" }))}
                    >
                      <Trash2 size={14} />
                      <span>Clear Cover</span>
                    </button>
                  </div>
                </div>
              ) : null}

              <MediaUploader
                purpose="PROJECT_COVER"
                accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
                label={form.image ? "Drop or choose image to replace cover" : "Drop or choose cover image"}
                helperText="PNG, JPEG, or WebP · Max 4 MB"
                disabled={saving}
                onUnauthorized={onUnauthorized}
                onUploadingChange={(busy) =>
                  setActiveUploads((n) => Math.max(0, n + (busy ? 1 : -1)))
                }
                onUploaded={(asset) => {
                  setSessionUnattachedUploads((prev) => [...prev, asset.assetRef]);
                  setForm((prev) => ({ ...prev, image: asset.assetRef }));
                }}
              />

              {showExternalCoverInput && (
                <label className={styles.field}>
                  <span className={styles.fieldLabel}>External Cover HTTPS URL (Optional)</span>
                  <input
                    className={styles.input}
                    type="url"
                    value={form.image}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, image: e.target.value }))
                    }
                    placeholder="https://..."
                  />
                </label>
              )}
            </div>

            {/* Project Gallery Screenshots Upload & Reorder */}
            <div className={styles.panel} style={{ padding: "14px" }}>
              <div>
                <span className={styles.fieldLabel}>
                  Project Gallery Screenshots ({form.screenshots.length}/20)
                </span>
                <p className={styles.fieldHelp} style={{ margin: "2px 0 0" }}>
                  Upload multiple screenshots into projects/gallery/. Reorder using arrows before saving.
                </p>
              </div>

              {form.screenshots.length > 0 && (
                <div className={styles.galleryGrid}>
                  {form.screenshots.map((shotRef, idx) => {
                    const shotSrc = resolveAdminAssetPreviewSrc(shotRef);
                    return (
                      <div key={`${shotRef}-${idx}`} className={styles.galleryItem}>
                        {shotSrc ? (
                          /* eslint-disable-next-line @next/next/no-img-element -- Authenticated private Blob gallery thumbnail */
                          <img
                            src={shotSrc}
                            alt={`Gallery screenshot ${idx + 1}`}
                            className={styles.galleryImg}
                          />
                        ) : (
                          <div className={styles.thumbBox} style={{ width: "100%", height: "100px" }}>
                            Invalid ref
                          </div>
                        )}
                        <div className={styles.galleryControls}>
                          <div style={{ display: "flex", gap: "4px" }}>
                            <button
                              type="button"
                              className={styles.iconBtn}
                              style={{ width: "26px", height: "26px" }}
                              disabled={idx === 0}
                              onClick={() => moveScreenshot(idx, -1)}
                              title="Move left"
                              aria-label={`Move screenshot ${idx + 1} earlier`}
                            >
                              <ArrowLeft size={13} />
                            </button>
                            <button
                              type="button"
                              className={styles.iconBtn}
                              style={{ width: "26px", height: "26px" }}
                              disabled={idx === form.screenshots.length - 1}
                              onClick={() => moveScreenshot(idx, 1)}
                              title="Move right"
                              aria-label={`Move screenshot ${idx + 1} later`}
                            >
                              <ArrowRight size={13} />
                            </button>
                          </div>
                          <div style={{ display: "flex", gap: "4px" }}>
                            <button
                              type="button"
                              className={styles.iconBtn}
                              style={{ width: "26px", height: "26px" }}
                              onClick={() =>
                                setPreviewTarget({
                                  title: `${form.title || "Project"} — Screenshot ${idx + 1}`,
                                  ref: shotRef,
                                })
                              }
                              title="Preview screenshot"
                              aria-label={`Preview screenshot ${idx + 1}`}
                            >
                              <Eye size={13} />
                            </button>
                            <button
                              type="button"
                              className={`${styles.iconBtn} ${styles.iconBtnDanger}`}
                              style={{ width: "26px", height: "26px" }}
                              onClick={() =>
                                setForm((prev) => ({
                                  ...prev,
                                  screenshots: prev.screenshots.filter((_, sIdx) => sIdx !== idx),
                                }))
                              }
                              title="Remove from project"
                              aria-label={`Remove screenshot ${idx + 1}`}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {form.screenshots.length < 20 && (
                <MediaUploader
                  purpose="PROJECT_GALLERY"
                  accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
                  label="Add gallery screenshot"
                  helperText="PNG, JPEG, or WebP · Max 4 MB per screenshot"
                  disabled={saving}
                  onUnauthorized={onUnauthorized}
                  onUploadingChange={(busy) =>
                    setActiveUploads((n) => Math.max(0, n + (busy ? 1 : -1)))
                  }
                  onUploaded={(asset) => {
                    setSessionUnattachedUploads((prev) => [...prev, asset.assetRef]);
                    setForm((prev) => ({
                      ...prev,
                      screenshots: [...prev.screenshots, asset.assetRef].slice(0, 20),
                    }));
                  }}
                />
              )}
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
                <span>Featured showcase</span>
              </label>

              <label className={styles.checkboxLabel}>
                <input
                  type="checkbox"
                  checked={form.published}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, published: e.target.checked }))
                  }
                />
                <span>Published (visible on public portfolio)</span>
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
                disabled={saving || isUploading}
              >
                <Save size={15} />
                <span>
                  {saving
                    ? "Saving..."
                    : isUploading
                      ? "Wait for Upload..."
                      : project
                        ? "Update Project"
                        : "Save Project"}
                </span>
              </button>
            </div>
          </form>
        </div>
      </div>

      <MediaPreview
        open={Boolean(previewTarget)}
        title={previewTarget?.title || ""}
        assetRef={previewTarget?.ref || null}
        onClose={() => setPreviewTarget(null)}
      />

      <ConfirmDialog
        open={confirmDiscardOpen}
        title="Discard Unsaved Project Changes?"
        description="Your unsaved edits will be lost. Existing saved project assets in storage remain untouched."
        note={
          sessionUnattachedUploads.length > 0
            ? `${sessionUnattachedUploads.length} newly uploaded file(s) from this session were not attached to a saved project yet.`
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
