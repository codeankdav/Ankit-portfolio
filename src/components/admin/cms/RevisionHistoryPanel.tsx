"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Code2, RefreshCw, RotateCcw, X } from "lucide-react";
import ReauthDialog from "@/components/admin/ReauthDialog";
import styles from "@/components/admin/adminStyles";
import type { AdminSection } from "@/components/admin/types";
import { formatAdminDate } from "@/components/admin/types";
import { CmsClientRequestError, cmsFetchJson } from "./cmsClientHelpers";
import type { CmsRevisionRecord } from "./CmsTypes";

interface RevisionHistoryPanelProps {
  mfaEnrolled: boolean;
  onRestored: () => Promise<void>;
  onNavigate: (section: AdminSection) => void;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
  onUnauthorized: () => void;
}

const ENTITY_FILTER_OPTIONS = [
  { value: "ALL", label: "All CMS Entities" },
  { value: "PROFILE", label: "Profile, Hero & Contact" },
  { value: "SETTINGS", label: "Website Settings & SEO" },
  { value: "SKILLS", label: "Technical Arsenal & Skills" },
  { value: "EDUCATION", label: "Education Timeline" },
  { value: "EXPERIENCE", label: "Experience Timeline" },
  { value: "FULL_SNAPSHOT", label: "Full CMS Snapshots" },
];

type CurrentDraftVersions = {
  profileDraftVersion: number;
  settingsDraftVersion: number;
  skillsVersionSum: number;
  educationVersionSum: number;
  experienceVersionSum: number;
  fullSnapshotVersionSum: number;
};

function canRestoreRevision(rev: CmsRevisionRecord): boolean {
  if (
    rev.entityType === "PROFILE" ||
    rev.entityType === "SETTINGS" ||
    rev.entityType === "SKILLS" ||
    rev.entityType === "EDUCATION" ||
    rev.entityType === "EXPERIENCE"
  ) {
    return true;
  }
  if (rev.entityType === "FULL_SNAPSHOT" && rev.snapshotJson && typeof rev.snapshotJson === "object") {
    const snap = rev.snapshotJson as Record<string, unknown>;
    return Boolean(snap.skills || snap.education || snap.experience);
  }
  return false;
}

export default function RevisionHistoryPanel({
  mfaEnrolled,
  onRestored,
  onNavigate,
  onNotice,
  onError,
  onUnauthorized,
}: RevisionHistoryPanelProps) {
  const [entityType, setEntityType] = useState("ALL");
  const [page, setPage] = useState(1);
  const [revisions, setRevisions] = useState<CmsRevisionRecord[]>([]);
  const [draftVersions, setDraftVersions] = useState<CurrentDraftVersions | null>(null);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const [inspecting, setInspecting] = useState<CmsRevisionRecord | null>(null);
  const [restoringTarget, setRestoringTarget] = useState<CmsRevisionRecord | null>(null);
  const [restoring, setRestoring] = useState(false);

  const loadRevisions = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        limit: "15",
      });
      if (entityType !== "ALL") {
        qs.set("entityType", entityType);
      }
      const data = await cmsFetchJson<{
        revisions: CmsRevisionRecord[];
        pagination: { page: number; totalPages: number; total: number };
        currentDraftVersions?: CurrentDraftVersions;
      }>(`/api/admin/cms/revisions?${qs.toString()}`);
      setRevisions(data.revisions);
      setTotalPages(data.pagination.totalPages);
      setTotalCount(data.pagination.total);
      setDraftVersions(data.currentDraftVersions ?? null);
    } catch (err) {
      if (err instanceof CmsClientRequestError && err.details.kind === "unauthorized") {
        onUnauthorized();
        return;
      }
      onError(err instanceof Error ? err.message : "Failed to load revision history.");
    } finally {
      setLoading(false);
    }
  }, [entityType, page, onError, onUnauthorized]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadRevisions();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadRevisions]);

  const handleRestoreGranted = async (stepUpToken: string) => {
    const rev = restoringTarget;
    setRestoringTarget(null);
    if (!rev) return;

    const conflictBody: Record<string, number> = {};
    if (draftVersions) {
      if (rev.entityType === "PROFILE" && draftVersions.profileDraftVersion > 0) {
        conflictBody.expectedDraftVersion = draftVersions.profileDraftVersion;
      } else if (rev.entityType === "SETTINGS" && draftVersions.settingsDraftVersion > 0) {
        conflictBody.expectedDraftVersion = draftVersions.settingsDraftVersion;
      } else if (rev.entityType === "SKILLS") {
        conflictBody.expectedCollectionVersionSum = draftVersions.skillsVersionSum;
      } else if (rev.entityType === "EDUCATION") {
        conflictBody.expectedCollectionVersionSum = draftVersions.educationVersionSum;
      } else if (rev.entityType === "EXPERIENCE") {
        conflictBody.expectedCollectionVersionSum = draftVersions.experienceVersionSum;
      } else if (rev.entityType === "FULL_SNAPSHOT") {
        conflictBody.expectedCollectionVersionSum = draftVersions.fullSnapshotVersionSum;
      }
    }

    setRestoring(true);
    try {
      await cmsFetchJson<{
        success: boolean;
        restoredIntoDraft: boolean;
        publishedUnchanged: boolean;
      }>(`/api/admin/cms/revisions/${rev.id}/restore`, {
        method: "POST",
        stepUpToken,
        body: conflictBody,
      });
      await loadRevisions();
      await onRestored();
      onNotice(
        `Revision #${rev.revisionNumber} (${rev.entityType}) restored into DRAFT only. Live published state remains unchanged until you publish.`
      );
    } catch (err) {
      if (err instanceof CmsClientRequestError && err.details.kind === "unauthorized") {
        onUnauthorized();
        return;
      }
      onError(err instanceof Error ? err.message : "Failed to restore revision.");
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
      <div className={styles.panel}>
        <div className={styles.panelHeader}>
          <div>
            <h2 className={styles.panelTitle}>CMS Content Revision History</h2>
            <p className={styles.panelSub}>
              Immutable content snapshots across CMS drafts & publications ({totalCount} recorded). Restoring Profile, Settings, Skills, Education, or Experience writes into <strong>draft only</strong> — never straight to live production.
            </p>
          </div>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <select
              className={styles.select}
              value={entityType}
              aria-label="Filter revisions by entity type"
              onChange={(e) => {
                setEntityType(e.target.value);
                setPage(1);
              }}
              style={{ width: "auto", minWidth: "180px" }}
            >
              {ENTITY_FILTER_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              className={styles.btnSecondary}
              onClick={() => void loadRevisions()}
              disabled={loading || restoring}
            >
              <RefreshCw size={14} />
              Refresh
            </button>
          </div>
        </div>

        {loading ? (
          <p className={styles.panelSub}>Loading content revisions...</p>
        ) : revisions.length === 0 ? (
          <div className={styles.emptyState}>
            No revision records matched the current filter.
          </div>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Rev #</th>
                  <th>Entity</th>
                  <th>Change</th>
                  <th>Summary</th>
                  <th>Recorded</th>
                  <th style={{ textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {revisions.map((rev) => {
                  const canRestore = canRestoreRevision(rev);
                  return (
                    <tr key={rev.id}>
                      <td>#{rev.revisionNumber}</td>
                      <td>
                        <span className={`${styles.statusBadge} ${styles.statusRead}`}>
                          {rev.entityType}
                        </span>
                      </td>
                      <td>
                        <span
                          className={`${styles.statusBadge} ${
                            rev.changeType === "PUBLISHED"
                              ? styles.statusPublished
                              : rev.changeType === "RESTORED"
                              ? styles.statusFeatured
                              : styles.statusPending
                          }`}
                        >
                          {rev.changeType}
                        </span>
                      </td>
                      <td style={{ maxWidth: "380px" }}>{rev.summary}</td>
                      <td style={{ whiteSpace: "nowrap", fontSize: "12px", color: "#94a3b8" }}>
                        {formatAdminDate(rev.createdAt)}
                      </td>
                      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                        <div style={{ display: "inline-flex", gap: "6px" }}>
                          <button
                            type="button"
                            className={styles.btnSecondary}
                            style={{ padding: "5px 10px", fontSize: "12px" }}
                            onClick={() => setInspecting(rev)}
                          >
                            <Code2 size={13} />
                            Inspect
                          </button>
                          {canRestore && (
                            <button
                              type="button"
                              className={styles.btnSecondary}
                              style={{ padding: "5px 10px", fontSize: "12px" }}
                              disabled={restoring}
                              onClick={() => {
                                if (!mfaEnrolled) {
                                  onError(
                                    "Enroll in Two-Factor Authentication before restoring revisions."
                                  );
                                  onNavigate("security");
                                  return;
                                }
                                setRestoringTarget(rev);
                              }}
                            >
                              <RotateCcw size={13} />
                              Restore to Draft
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginTop: "8px",
          }}
        >
          <span style={{ fontSize: "12px", color: "#94a3b8" }}>
            Page {page} of {totalPages}
          </span>
          <div style={{ display: "flex", gap: "8px" }}>
            <button
              type="button"
              className={styles.btnSecondary}
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              <ChevronLeft size={14} />
              Prev
            </button>
            <button
              type="button"
              className={styles.btnSecondary}
              disabled={page >= totalPages || loading}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Next
              <ChevronRight size={14} />
            </button>
          </div>
        </div>
      </div>

      {inspecting && (
        <div
          className={styles.modalBackdrop}
          role="dialog"
          aria-modal="true"
          aria-label={`Inspect revision #${inspecting.revisionNumber}`}
        >
          <div className={styles.modalCard}>
            <div className={styles.panelHeader}>
              <div>
                <h3 className={styles.modalTitle}>
                  {inspecting.entityType} · Revision #{inspecting.revisionNumber} ({inspecting.changeType})
                </h3>
                <p className={styles.panelSub}>{inspecting.summary}</p>
              </div>
              <button
                type="button"
                className={styles.iconBtn}
                onClick={() => setInspecting(null)}
                aria-label="Close revision snapshot viewer"
              >
                <X size={16} />
              </button>
            </div>
            <pre
              style={{
                background: "#020617",
                border: "1px solid rgba(148, 163, 184, 0.16)",
                borderRadius: "10px",
                padding: "14px",
                fontSize: "12px",
                lineHeight: 1.5,
                color: "#cbd5e1",
                maxHeight: "420px",
                overflow: "auto",
                margin: "8px 0 14px",
              }}
            >
              {JSON.stringify(inspecting.snapshotJson, null, 2)}
            </pre>
            <div className={styles.modalFooter}>
              <button
                type="button"
                className={styles.btnSecondary}
                onClick={() => setInspecting(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      <ReauthDialog
        open={restoringTarget !== null}
        action="CMS_REVISION_RESTORE"
        resourceKey={restoringTarget?.id}
        title={
          restoringTarget
            ? `Restore ${restoringTarget.entityType} Revision #${restoringTarget.revisionNumber} to Draft`
            : "Restore Revision to Draft"
        }
        description="Restoring writes this snapshot strictly into the draft state and leaves published content untouched until explicitly published."
        allowRecoveryCode
        onCancel={() => setRestoringTarget(null)}
        onGranted={(token) => void handleRestoreGranted(token)}
        onUnauthorized={onUnauthorized}
      />
    </div>
  );
}
