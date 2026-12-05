"use client";

import { useState, type FormEvent } from "react";
import {
  ArrowDown,
  ArrowUp,
  Briefcase,
  Eye,
  EyeOff,
  GraduationCap,
  Pencil,
  Plus,
  Trash2,
  UploadCloud,
} from "lucide-react";
import ConfirmDialog from "@/components/admin/ConfirmDialog";
import styles from "@/components/admin/adminStyles";
import {
  cmsFetchJson,
  CmsClientRequestError,
  getCollectionItemLifecycleStatus,
} from "./cmsClientHelpers";
import {
  EMPLOYMENT_TYPE_LABELS,
  type CmsEducationRow,
  type CmsEmploymentType,
  type CmsExperienceRow,
} from "./CmsTypes";

interface EducationExperienceManagerProps {
  education: CmsEducationRow[];
  experience: CmsExperienceRow[];
  onRefresh: () => Promise<void>;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
  onUnauthorized: () => void;
}

export default function EducationExperienceManager({
  education,
  experience,
  onRefresh,
  onNotice,
  onError,
  onUnauthorized,
}: EducationExperienceManagerProps) {
  const [activeTab, setActiveTab] = useState<"education" | "experience">("education");
  const [busy, setBusy] = useState(false);
  const [publishing, setPublishing] = useState(false);

  const [eduModalOpen, setEduModalOpen] = useState(false);
  const [editingEdu, setEditingEdu] = useState<CmsEducationRow | null>(null);
  const [deletingEdu, setDeletingEdu] = useState<CmsEducationRow | null>(null);
  const [eduForm, setEduForm] = useState({
    institution: "",
    degree: "",
    fieldOfStudy: "",
    period: "",
    isCurrent: false,
    description: "",
    focusAreasText: "",
    isVisibleInDraft: true,
  });

  const [expModalOpen, setExpModalOpen] = useState(false);
  const [editingExp, setEditingExp] = useState<CmsExperienceRow | null>(null);
  const [deletingExp, setDeletingExp] = useState<CmsExperienceRow | null>(null);
  const [expForm, setExpForm] = useState({
    organization: "",
    role: "",
    employmentType: "INTERNSHIP" as CmsEmploymentType,
    startPeriod: "",
    endPeriod: "",
    isCurrent: false,
    location: "",
    description: "",
    highlightsText: "",
    isVisibleInDraft: true,
  });

  const orderedEdu = [...education].sort((a, b) => a.displayOrder - b.displayOrder);
  const orderedExp = [...experience].sort((a, b) => a.displayOrder - b.displayOrder);

  function handleClientError(err: unknown, fallback: string) {
    if (err instanceof CmsClientRequestError) {
      if (err.details.kind === "unauthorized") {
        onUnauthorized();
        return;
      }
      if (err.details.kind === "conflict") void onRefresh();
      onError(err.details.message);
      return;
    }
    onError(err instanceof Error ? err.message : fallback);
  }

  function openNewEdu() {
    setEditingEdu(null);
    setEduForm({
      institution: "",
      degree: "",
      fieldOfStudy: "",
      period: "",
      isCurrent: false,
      description: "",
      focusAreasText: "",
      isVisibleInDraft: true,
    });
    setEduModalOpen(true);
  }

  function openEditEdu(row: CmsEducationRow) {
    setEditingEdu(row);
    setEduForm({
      institution: row.institution,
      degree: row.degree,
      fieldOfStudy: row.fieldOfStudy ?? "",
      period: row.period,
      isCurrent: row.isCurrent,
      description: row.description,
      focusAreasText: row.focusAreas.join(", "),
      isVisibleInDraft: row.isVisibleInDraft,
    });
    setEduModalOpen(true);
  }

  async function saveEdu(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    const focusAreas = eduForm.focusAreasText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 6);

    try {
      if (editingEdu) {
        await cmsFetchJson(`/api/admin/cms/education/${editingEdu.id}`, {
          method: "PATCH",
          body: {
            expectedVersion: editingEdu.version,
            institution: eduForm.institution.trim(),
            degree: eduForm.degree.trim(),
            fieldOfStudy: eduForm.fieldOfStudy.trim() || null,
            period: eduForm.period.trim(),
            isCurrent: eduForm.isCurrent,
            description: eduForm.description.trim(),
            focusAreas,
            isVisibleInDraft: eduForm.isVisibleInDraft,
          },
        });
        onNotice(`Updated draft education "${eduForm.degree}".`);
      } else {
        await cmsFetchJson("/api/admin/cms/education", {
          method: "POST",
          body: {
            institution: eduForm.institution.trim(),
            degree: eduForm.degree.trim(),
            fieldOfStudy: eduForm.fieldOfStudy.trim() || null,
            period: eduForm.period.trim(),
            isCurrent: eduForm.isCurrent,
            description: eduForm.description.trim(),
            focusAreas,
            displayOrder: orderedEdu.length,
            isVisibleInDraft: eduForm.isVisibleInDraft,
          },
        });
        onNotice(`Added draft education "${eduForm.degree}".`);
      }
      setEduModalOpen(false);
      await onRefresh();
    } catch (err) {
      handleClientError(err, "Unable to save education record.");
    } finally {
      setBusy(false);
    }
  }

  async function moveEdu(idx: number, dir: -1 | 1) {
    const target = idx + dir;
    if (target < 0 || target >= orderedEdu.length || busy) return;
    const a = orderedEdu[idx];
    const b = orderedEdu[target];
    setBusy(true);
    try {
      await cmsFetchJson(`/api/admin/cms/education/${a.id}`, {
        method: "PATCH",
        body: { expectedVersion: a.version, displayOrder: target },
      });
      await cmsFetchJson(`/api/admin/cms/education/${b.id}`, {
        method: "PATCH",
        body: { expectedVersion: b.version, displayOrder: idx },
      });
      await onRefresh();
    } catch (err) {
      handleClientError(err, "Failed to reorder education.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmDeleteEdu() {
    if (!deletingEdu || busy) return;
    setBusy(true);
    try {
      const res = await cmsFetchJson<{ deferredUntilPublish?: boolean }>(
        `/api/admin/cms/education/${deletingEdu.id}`,
        { method: "DELETE" }
      );
      setDeletingEdu(null);
      await onRefresh();
      onNotice(
        res.deferredUntilPublish
          ? `"${deletingEdu.degree}" staged for removal on next publish.`
          : `Removed unpublished education "${deletingEdu.degree}".`
      );
    } catch (err) {
      handleClientError(err, "Failed to remove education.");
    } finally {
      setBusy(false);
    }
  }

  function openNewExp() {
    setEditingExp(null);
    setExpForm({
      organization: "",
      role: "",
      employmentType: "INTERNSHIP",
      startPeriod: "",
      endPeriod: "",
      isCurrent: false,
      location: "",
      description: "",
      highlightsText: "",
      isVisibleInDraft: true,
    });
    setExpModalOpen(true);
  }

  function openEditExp(row: CmsExperienceRow) {
    setEditingExp(row);
    setExpForm({
      organization: row.organization,
      role: row.role,
      employmentType: row.employmentType,
      startPeriod: row.startPeriod,
      endPeriod: row.endPeriod ?? "",
      isCurrent: row.isCurrent,
      location: row.location ?? "",
      description: row.description,
      highlightsText: row.highlights.join("\n"),
      isVisibleInDraft: row.isVisibleInDraft,
    });
    setExpModalOpen(true);
  }

  async function saveExp(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    const highlights = expForm.highlightsText
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 8);

    try {
      if (editingExp) {
        await cmsFetchJson(`/api/admin/cms/experience/${editingExp.id}`, {
          method: "PATCH",
          body: {
            expectedVersion: editingExp.version,
            organization: expForm.organization.trim(),
            role: expForm.role.trim(),
            employmentType: expForm.employmentType,
            startPeriod: expForm.startPeriod.trim(),
            endPeriod: expForm.isCurrent ? null : expForm.endPeriod.trim() || null,
            isCurrent: expForm.isCurrent,
            location: expForm.location.trim() || null,
            description: expForm.description.trim(),
            highlights,
            isVisibleInDraft: expForm.isVisibleInDraft,
          },
        });
        onNotice(`Updated draft experience "${expForm.role}".`);
      } else {
        await cmsFetchJson("/api/admin/cms/experience", {
          method: "POST",
          body: {
            organization: expForm.organization.trim(),
            role: expForm.role.trim(),
            employmentType: expForm.employmentType,
            startPeriod: expForm.startPeriod.trim(),
            endPeriod: expForm.isCurrent ? null : expForm.endPeriod.trim() || null,
            isCurrent: expForm.isCurrent,
            location: expForm.location.trim() || null,
            description: expForm.description.trim(),
            highlights,
            displayOrder: orderedExp.length,
            isVisibleInDraft: expForm.isVisibleInDraft,
          },
        });
        onNotice(`Added draft experience "${expForm.role}".`);
      }
      setExpModalOpen(false);
      await onRefresh();
    } catch (err) {
      handleClientError(err, "Unable to save experience record.");
    } finally {
      setBusy(false);
    }
  }

  async function moveExp(idx: number, dir: -1 | 1) {
    const target = idx + dir;
    if (target < 0 || target >= orderedExp.length || busy) return;
    const a = orderedExp[idx];
    const b = orderedExp[target];
    setBusy(true);
    try {
      await cmsFetchJson(`/api/admin/cms/experience/${a.id}`, {
        method: "PATCH",
        body: { expectedVersion: a.version, displayOrder: target },
      });
      await cmsFetchJson(`/api/admin/cms/experience/${b.id}`, {
        method: "PATCH",
        body: { expectedVersion: b.version, displayOrder: idx },
      });
      await onRefresh();
    } catch (err) {
      handleClientError(err, "Failed to reorder experience.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmDeleteExp() {
    if (!deletingExp || busy) return;
    setBusy(true);
    try {
      const res = await cmsFetchJson<{ deferredUntilPublish?: boolean }>(
        `/api/admin/cms/experience/${deletingExp.id}`,
        { method: "DELETE" }
      );
      setDeletingExp(null);
      await onRefresh();
      onNotice(
        res.deferredUntilPublish
          ? `"${deletingExp.role}" staged for removal upon next collection publish.`
          : `Deleted draft experience "${deletingExp.role}".`
      );
    } catch (err) {
      handleClientError(err, "Failed to remove experience.");
    } finally {
      setBusy(false);
    }
  }

  async function publishCollections() {
    if (busy || publishing) return;
    setPublishing(true);
    try {
      await cmsFetchJson("/api/admin/cms/publish", {
        method: "POST",
        body: { scope: "collections" },
      });
      await onRefresh();
      onNotice("Published Education & Experience updates to public API.");
    } catch (err) {
      handleClientError(err, "Unable to publish collections.");
    } finally {
      setPublishing(false);
    }
  }

  function renderStatusBadge(statusKey: string, label: string) {
    const cls =
      statusKey === "published"
        ? styles.statusPublished
        : statusKey === "new_draft"
        ? styles.statusDraft
        : statusKey === "pending_removal"
        ? styles.statusRemoval
        : statusKey === "hidden"
        ? styles.statusHidden
        : styles.statusPending;
    return <span className={`${styles.statusBadge} ${cls}`}>{label}</span>;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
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
        <div className={styles.subTabs} style={{ borderBottom: "none", paddingBottom: 0 }}>
          <button
            type="button"
            className={`${styles.subTab} ${activeTab === "education" ? styles.subTabActive : ""}`}
            onClick={() => setActiveTab("education")}
          >
            <GraduationCap size={15} />
            Education ({orderedEdu.length})
          </button>
          <button
            type="button"
            className={`${styles.subTab} ${activeTab === "experience" ? styles.subTabActive : ""}`}
            onClick={() => setActiveTab("experience")}
          >
            <Briefcase size={15} />
            Experience ({orderedExp.length})
          </button>
        </div>

        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <button
            type="button"
            className={styles.btnSecondary}
            onClick={activeTab === "education" ? openNewEdu : openNewExp}
            disabled={busy || publishing}
          >
            <Plus size={14} />
            {activeTab === "education" ? "Add Education" : "Add Experience"}
          </button>

          <button
            type="button"
            className={styles.btnPrimary}
            onClick={() => void publishCollections()}
            disabled={busy || publishing}
          >
            <UploadCloud size={15} />
            {publishing ? "Publishing..." : "Publish Collections"}
          </button>
        </div>
      </div>

      {activeTab === "education" ? (
        <section className={styles.panel}>
          <div className={styles.panelHeader}>
            <div>
              <h2 className={styles.panelTitle}>Academic Education</h2>
              <p className={styles.panelSub}>
                Manage academic degrees, study focus areas, periods, and draft visibility.
              </p>
            </div>
          </div>

          {orderedEdu.length === 0 ? (
            <div className={styles.emptyState}>
              No education entries recorded.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              {orderedEdu.map((row, idx) => {
                const status = getCollectionItemLifecycleStatus({
                  isPublished: row.isPublished,
                  deletedInDraft: row.deletedInDraft,
                  isVisibleInDraft: row.isVisibleInDraft,
                  publishedSnapshot: row.publishedSnapshot,
                  draftComparable: {
                    institution: row.institution,
                    degree: row.degree,
                    fieldOfStudy: row.fieldOfStudy,
                    period: row.period,
                    isCurrent: row.isCurrent,
                    description: row.description,
                    focusAreas: row.focusAreas,
                    displayOrder: row.displayOrder,
                  },
                });
                return (
                  <article key={row.id} className={styles.diffBox}>
                    <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "10px", alignItems: "flex-start" }}>
                      <div>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                          <strong className={styles.primaryName}>{row.degree}</strong>
                          {renderStatusBadge(status.key, status.label)}
                          {row.isCurrent && (
                            <span className={`${styles.statusBadge} ${styles.statusFeatured}`}>
                              Current
                            </span>
                          )}
                        </div>
                        <div className={styles.secondaryMeta}>
                          {row.institution} · {row.period}
                          {row.fieldOfStudy ? ` · ${row.fieldOfStudy}` : ""}
                        </div>
                      </div>

                      <div className={styles.rowActions}>
                        <button
                          type="button"
                          className={styles.iconBtn}
                          aria-label={`Move ${row.degree} up`}
                          disabled={idx === 0 || busy}
                          onClick={() => void moveEdu(idx, -1)}
                        >
                          <ArrowUp size={14} />
                        </button>
                        <button
                          type="button"
                          className={styles.iconBtn}
                          aria-label={`Move ${row.degree} down`}
                          disabled={idx === orderedEdu.length - 1 || busy}
                          onClick={() => void moveEdu(idx, 1)}
                        >
                          <ArrowDown size={14} />
                        </button>
                        <button
                          type="button"
                          className={styles.iconBtn}
                          aria-label={`Toggle ${row.degree} visibility`}
                          disabled={busy}
                          onClick={async () => {
                            setBusy(true);
                            try {
                              await cmsFetchJson(`/api/admin/cms/education/${row.id}`, {
                                method: "PATCH",
                                body: {
                                  expectedVersion: row.version,
                                  isVisibleInDraft: !row.isVisibleInDraft,
                                },
                              });
                              await onRefresh();
                            } catch (err) {
                              handleClientError(err, "Toggle failed.");
                            } finally {
                              setBusy(false);
                            }
                          }}
                        >
                          {row.isVisibleInDraft ? <Eye size={14} /> : <EyeOff size={14} />}
                        </button>
                        <button
                          type="button"
                          className={styles.iconBtn}
                          aria-label={`Edit ${row.degree}`}
                          onClick={() => openEditEdu(row)}
                        >
                          <Pencil size={14} />
                        </button>
                        <button
                          type="button"
                          className={styles.iconBtnDanger}
                          aria-label={`Delete ${row.degree}`}
                          onClick={() => setDeletingEdu(row)}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>

                    <p style={{ margin: "4px 0 0", fontSize: "13px", color: "#cbd5e1", lineHeight: 1.55 }}>
                      {row.description}
                    </p>
                    {row.focusAreas.length > 0 && (
                      <div className={styles.techList}>
                        {row.focusAreas.map((fa) => (
                          <span key={fa} className={styles.techTag}>
                            {fa}
                          </span>
                        ))}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      ) : (
        <section className={styles.panel}>
          <div className={styles.panelHeader}>
            <div>
              <h2 className={styles.panelTitle}>Work &amp; Internship Experience</h2>
              <p className={styles.panelSub}>
                Work &amp; internship timeline entries remain completely separate from Internship Certificate records in Achievements.
              </p>
            </div>
          </div>

          {orderedExp.length === 0 ? (
            <div className={styles.emptyState}>
              <Briefcase size={24} style={{ margin: "0 auto 8px", opacity: 0.65 }} />
              <p className={styles.emptyTitle}>No Experience Entries Added Yet</p>
              <p style={{ margin: "4px 0 12px", fontSize: "13px", color: "#94a3b8" }}>
                Add verified internships or engineering roles manually when ready. Internship certificates belong in Achievements.
              </p>
              <button type="button" className={styles.btnPrimary} onClick={openNewExp}>
                <Plus size={14} />
                Add First Experience Entry
              </button>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              {orderedExp.map((row, idx) => {
                const status = getCollectionItemLifecycleStatus({
                  isPublished: row.isPublished,
                  deletedInDraft: row.deletedInDraft,
                  isVisibleInDraft: row.isVisibleInDraft,
                  publishedSnapshot: row.publishedSnapshot,
                  draftComparable: {
                    organization: row.organization,
                    role: row.role,
                    employmentType: row.employmentType,
                    startPeriod: row.startPeriod,
                    endPeriod: row.endPeriod,
                    isCurrent: row.isCurrent,
                    location: row.location,
                    description: row.description,
                    highlights: row.highlights,
                    displayOrder: row.displayOrder,
                  },
                });
                return (
                  <article key={row.id} className={styles.diffBox}>
                    <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "10px", alignItems: "flex-start" }}>
                      <div>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                          <strong className={styles.primaryName}>{row.role}</strong>
                          <span className={styles.techTag}>
                            {EMPLOYMENT_TYPE_LABELS[row.employmentType] || row.employmentType}
                          </span>
                          {renderStatusBadge(status.key, status.label)}
                        </div>
                        <div className={styles.secondaryMeta}>
                          {row.organization} · {row.startPeriod} –{" "}
                          {row.isCurrent ? "Present" : row.endPeriod || "Ended"}
                          {row.location ? ` · ${row.location}` : ""}
                        </div>
                      </div>

                      <div className={styles.rowActions}>
                        <button
                          type="button"
                          className={styles.iconBtn}
                          aria-label={`Move ${row.role} up`}
                          disabled={idx === 0 || busy}
                          onClick={() => void moveExp(idx, -1)}
                        >
                          <ArrowUp size={14} />
                        </button>
                        <button
                          type="button"
                          className={styles.iconBtn}
                          aria-label={`Move ${row.role} down`}
                          disabled={idx === orderedExp.length - 1 || busy}
                          onClick={() => void moveExp(idx, 1)}
                        >
                          <ArrowDown size={14} />
                        </button>
                        <button
                          type="button"
                          className={styles.iconBtn}
                          aria-label={`Edit ${row.role}`}
                          onClick={() => openEditExp(row)}
                        >
                          <Pencil size={14} />
                        </button>
                        <button
                          type="button"
                          className={styles.iconBtnDanger}
                          aria-label={`Delete ${row.role}`}
                          onClick={() => setDeletingExp(row)}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>

                    <p style={{ margin: "4px 0 0", fontSize: "13px", color: "#cbd5e1", lineHeight: 1.55 }}>
                      {row.description}
                    </p>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Education Modal */}
      {eduModalOpen && (
        <div className={styles.modalBackdrop} role="dialog" aria-modal="true" aria-labelledby="edu-modal-title">
          <div className={styles.modalCard}>
            <div className={styles.modalHeader}>
              <h3 id="edu-modal-title" className={styles.modalTitle}>
                {editingEdu ? "Edit Education Entry" : "Add Education Entry"}
              </h3>
            </div>
            <form className={styles.formStack} onSubmit={saveEdu}>
              <div className={styles.formGrid2}>
                <div className={styles.field}>
                  <label htmlFor="edu-institution" className={styles.fieldLabel}>Institution</label>
                  <input
                    id="edu-institution"
                    className={styles.input}
                    value={eduForm.institution}
                    required
                    maxLength={140}
                    onChange={(e) => setEduForm({ ...eduForm, institution: e.target.value })}
                  />
                </div>
                <div className={styles.field}>
                  <label htmlFor="edu-degree" className={styles.fieldLabel}>Degree / Program</label>
                  <input
                    id="edu-degree"
                    className={styles.input}
                    value={eduForm.degree}
                    required
                    maxLength={120}
                    onChange={(e) => setEduForm({ ...eduForm, degree: e.target.value })}
                  />
                </div>
              </div>
              <div className={styles.formGrid2}>
                <div className={styles.field}>
                  <label htmlFor="edu-field" className={styles.fieldLabel}>Field of Study (Optional)</label>
                  <input
                    id="edu-field"
                    className={styles.input}
                    value={eduForm.fieldOfStudy}
                    maxLength={120}
                    onChange={(e) => setEduForm({ ...eduForm, fieldOfStudy: e.target.value })}
                  />
                </div>
                <div className={styles.field}>
                  <label htmlFor="edu-period" className={styles.fieldLabel}>Academic Period</label>
                  <input
                    id="edu-period"
                    className={styles.input}
                    value={eduForm.period}
                    placeholder="2023 – Present"
                    required
                    maxLength={60}
                    onChange={(e) => setEduForm({ ...eduForm, period: e.target.value })}
                  />
                </div>
              </div>
              <div className={styles.field}>
                <label htmlFor="edu-desc" className={styles.fieldLabel}>Description</label>
                <textarea
                  id="edu-desc"
                  className={styles.textarea}
                  value={eduForm.description}
                  required
                  minLength={10}
                  maxLength={800}
                  onChange={(e) => setEduForm({ ...eduForm, description: e.target.value })}
                />
              </div>
              <div className={styles.field}>
                <label htmlFor="edu-focus" className={styles.fieldLabel}>Focus Areas (comma-separated, max 6)</label>
                <input
                  id="edu-focus"
                  className={styles.input}
                  value={eduForm.focusAreasText}
                  placeholder="Computer Science, DBMS & SQL, Software Engineering"
                  onChange={(e) => setEduForm({ ...eduForm, focusAreasText: e.target.value })}
                />
              </div>
              <div className={styles.checkboxRow}>
                <label className={styles.checkboxLabel}>
                  <input
                    type="checkbox"
                    checked={eduForm.isCurrent}
                    onChange={(e) => setEduForm({ ...eduForm, isCurrent: e.target.checked })}
                  />
                  <span>Currently Enrolled</span>
                </label>
                <label className={styles.checkboxLabel}>
                  <input
                    type="checkbox"
                    checked={eduForm.isVisibleInDraft}
                    onChange={(e) =>
                      setEduForm({ ...eduForm, isVisibleInDraft: e.target.checked })
                    }
                  />
                  <span>Visible in Draft</span>
                </label>
              </div>
              <div className={styles.modalFooter}>
                <button
                  type="button"
                  className={styles.btnSecondary}
                  onClick={() => setEduModalOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className={styles.btnPrimary} disabled={busy}>
                  {busy ? "Saving..." : "Save Education Draft"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Experience Modal */}
      {expModalOpen && (
        <div className={styles.modalBackdrop} role="dialog" aria-modal="true" aria-labelledby="exp-modal-title">
          <div className={styles.modalCard}>
            <div className={styles.modalHeader}>
              <h3 id="exp-modal-title" className={styles.modalTitle}>
                {editingExp ? "Edit Experience Entry" : "Add Experience Entry"}
              </h3>
            </div>
            <form className={styles.formStack} onSubmit={saveExp}>
              <div className={styles.formGrid2}>
                <div className={styles.field}>
                  <label htmlFor="exp-org" className={styles.fieldLabel}>Organization</label>
                  <input
                    id="exp-org"
                    className={styles.input}
                    value={expForm.organization}
                    required
                    maxLength={140}
                    onChange={(e) => setExpForm({ ...expForm, organization: e.target.value })}
                  />
                </div>
                <div className={styles.field}>
                  <label htmlFor="exp-role" className={styles.fieldLabel}>Professional Role</label>
                  <input
                    id="exp-role"
                    className={styles.input}
                    value={expForm.role}
                    required
                    maxLength={120}
                    onChange={(e) => setExpForm({ ...expForm, role: e.target.value })}
                  />
                </div>
              </div>
              <div className={styles.formGrid3}>
                <div className={styles.field}>
                  <label htmlFor="exp-type" className={styles.fieldLabel}>Employment Type</label>
                  <select
                    id="exp-type"
                    className={styles.select}
                    value={expForm.employmentType}
                    onChange={(e) =>
                      setExpForm({
                        ...expForm,
                        employmentType: e.target.value as CmsEmploymentType,
                      })
                    }
                  >
                    {Object.entries(EMPLOYMENT_TYPE_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className={styles.field}>
                  <label htmlFor="exp-start" className={styles.fieldLabel}>Start Period</label>
                  <input
                    id="exp-start"
                    className={styles.input}
                    value={expForm.startPeriod}
                    placeholder="May 2026"
                    required
                    maxLength={40}
                    onChange={(e) => setExpForm({ ...expForm, startPeriod: e.target.value })}
                  />
                </div>
                <div className={styles.field}>
                  <label htmlFor="exp-end" className={styles.fieldLabel}>End Period</label>
                  <input
                    id="exp-end"
                    className={styles.input}
                    value={expForm.endPeriod}
                    placeholder="Jul 2026"
                    disabled={expForm.isCurrent}
                    maxLength={40}
                    onChange={(e) => setExpForm({ ...expForm, endPeriod: e.target.value })}
                  />
                </div>
              </div>
              <div className={styles.field}>
                <label htmlFor="exp-location" className={styles.fieldLabel}>Location (Optional)</label>
                <input
                  id="exp-location"
                  className={styles.input}
                  value={expForm.location}
                  maxLength={80}
                  onChange={(e) => setExpForm({ ...expForm, location: e.target.value })}
                />
              </div>
              <div className={styles.field}>
                <label htmlFor="exp-desc" className={styles.fieldLabel}>Role Summary</label>
                <textarea
                  id="exp-desc"
                  className={styles.textarea}
                  value={expForm.description}
                  required
                  minLength={10}
                  maxLength={1200}
                  onChange={(e) => setExpForm({ ...expForm, description: e.target.value })}
                />
              </div>
              <div className={styles.field}>
                <label htmlFor="exp-highlights" className={styles.fieldLabel}>
                  Key Highlights (one per line, max 8)
                </label>
                <textarea
                  id="exp-highlights"
                  className={styles.textarea}
                  value={expForm.highlightsText}
                  style={{ minHeight: "86px" }}
                  onChange={(e) => setExpForm({ ...expForm, highlightsText: e.target.value })}
                />
              </div>
              <div className={styles.checkboxRow}>
                <label className={styles.checkboxLabel}>
                  <input
                    type="checkbox"
                    checked={expForm.isCurrent}
                    onChange={(e) => setExpForm({ ...expForm, isCurrent: e.target.checked })}
                  />
                  <span>Current Position</span>
                </label>
                <label className={styles.checkboxLabel}>
                  <input
                    type="checkbox"
                    checked={expForm.isVisibleInDraft}
                    onChange={(e) =>
                      setExpForm({ ...expForm, isVisibleInDraft: e.target.checked })
                    }
                  />
                  <span>Visible in Draft</span>
                </label>
              </div>
              <div className={styles.modalFooter}>
                <button
                  type="button"
                  className={styles.btnSecondary}
                  onClick={() => setExpModalOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className={styles.btnPrimary} disabled={busy}>
                  {busy ? "Saving..." : "Save Experience Draft"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={deletingEdu !== null}
        title="Remove Education Entry?"
        description={
          deletingEdu?.isPublished
            ? `"${deletingEdu.degree}" is published live. Removing marks it Pending Removal in draft until you Publish Collections.`
            : `Delete draft education entry "${deletingEdu?.degree}"?`
        }
        confirmLabel="Remove"
        variant="danger"
        busy={busy}
        onCancel={() => setDeletingEdu(null)}
        onConfirm={() => void confirmDeleteEdu()}
      />

      <ConfirmDialog
        open={deletingExp !== null}
        title="Remove Experience Entry?"
        description={
          deletingExp?.isPublished
            ? `"${deletingExp.role}" is published live. Removing marks it Pending Removal in draft until you Publish Collections.`
            : `Delete draft experience entry "${deletingExp?.role}"?`
        }
        confirmLabel="Remove"
        variant="danger"
        busy={busy}
        onCancel={() => setDeletingExp(null)}
        onConfirm={() => void confirmDeleteExp()}
      />
    </div>
  );
}
