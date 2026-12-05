"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  FileText,
  History,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import ReauthDialog from "@/components/admin/ReauthDialog";
import styles from "@/components/admin/adminStyles";
import { formatAdminDate } from "@/components/admin/types";
import { withAdminCsrfHeaders } from "@/lib/csrf-client";

type ResumeSummary = {
  id: string;
  filename: string;
  activeVersionId: string | null;
  createdAt: string;
  updatedAt: string;
};

type ResumeVersion = {
  id: string;
  versionNumber: number;
  filename: string;
  sizeBytes: number | null;
  checksumSha256: string | null;
  mimeType: string;
  status: "DRAFT" | "ACTIVE" | "ARCHIVED";
  isActive: boolean;
  version: number;
  restoredFromId: string | null;
  publishedAt: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  previewUrl: string;
  downloadPreviewUrl: string;
  isLegacyExternalUrl: boolean;
};

type StepUpPromptState =
  | {
      kind: "publish";
      rv: ResumeVersion;
    }
  | {
      kind: "restore";
      rv: ResumeVersion;
    }
  | null;

function formatBytes(sizeBytes: number | null): string {
  if (sizeBytes === null || sizeBytes === undefined) return "Protected external/legacy asset";
  if (sizeBytes < 1024) return `${sizeBytes} B`;
  if (sizeBytes < 1024 * 1024) return `${(sizeBytes / 1024).toFixed(1)} KB`;
  return `${(sizeBytes / 1024 / 1024).toFixed(2)} MB`;
}

export default function ResumeManager({
  onResumeChange,
  mfaEnrolled = false,
  onNavigateSecurity,
}: {
  onResumeChange?: (resume: ResumeSummary | null) => void;
  mfaEnrolled?: boolean;
  onNavigateSecurity?: () => void;
} = {}) {
  const onResumeChangeRef = useRef(onResumeChange);

  useEffect(() => {
    onResumeChangeRef.current = onResumeChange;
  }, [onResumeChange]);

  const [resume, setResume] = useState<ResumeSummary | null>(null);
  const [activeVersion, setActiveVersion] = useState<ResumeVersion | null>(null);
  const [versions, setVersions] = useState<ResumeVersion[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [stepUpPrompt, setStepUpPrompt] = useState<StepUpPromptState>(null);
  const [previewVersion, setPreviewVersion] = useState<ResumeVersion | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const applyOverview = useCallback((data: {
    resume?: ResumeSummary | null;
    activeVersion?: ResumeVersion | null;
    versions?: ResumeVersion[];
  }) => {
    const nextResume = data.resume ?? null;
    setResume(nextResume);
    setActiveVersion(data.activeVersion ?? null);
    setVersions(Array.isArray(data.versions) ? data.versions : []);
    onResumeChangeRef.current?.(nextResume);
  }, []);

  const loadResume = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/admin/resume", { cache: "no-store" });
      if (response.status === 401) {
        window.location.replace("/admin/login");
        return;
      }
      if (!response.ok) {
        throw new Error("Unable to load resume versions.");
      }
      const data = await response.json();
      applyOverview(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Loading failed.");
    } finally {
      setLoading(false);
    }
  }, [applyOverview]);

  useEffect(() => {
    let ignore = false;
    async function init() {
      try {
        const response = await fetch("/api/admin/resume", { cache: "no-store" });
        if (ignore) return;
        if (response.status === 401) {
          window.location.replace("/admin/login");
          return;
        }
        if (!response.ok) throw new Error("Unable to load resume versions.");
        const data = await response.json();
        if (ignore) return;
        applyOverview(data);
      } catch (err) {
        if (!ignore) setError(err instanceof Error ? err.message : "Loading failed.");
      } finally {
        if (!ignore) setLoading(false);
      }
    }
    void init();
    return () => {
      ignore = true;
    };
  }, [applyOverview]);

  async function uploadDraftPdf(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!file) {
      setError("Please select a PDF file.");
      return;
    }

    setUploading(true);
    setError("");
    setSuccess("");
    try {
      const formData = new FormData();
      formData.append("file", file);

      const response = await fetch("/api/admin/resume/versions", {
        method: "POST",
        headers: withAdminCsrfHeaders(),
        body: formData,
      });

      if (response.status === 401) {
        window.location.replace("/admin/login");
        return;
      }

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || "Draft upload failed.");
      }

      setFile(null);
      const input = document.getElementById("resume-file") as HTMLInputElement | null;
      if (input) input.value = "";
      await loadResume();
      setSuccess(
        `Uploaded private draft v${data.version?.versionNumber ?? ""} (${data.version?.filename ?? "PDF"}). Public /api/resume remains unchanged until you publish it.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Draft upload failed.");
    } finally {
      setUploading(false);
    }
  }

  async function handleStepUpGranted(grantToken: string) {
    const prompt = stepUpPrompt;
    setStepUpPrompt(null);
    if (!prompt) return;

    const { kind, rv } = prompt;
    setBusyId(rv.id);
    setError("");
    setSuccess("");

    try {
      const endpoint =
        kind === "publish"
          ? `/api/admin/resume/versions/${rv.id}/publish`
          : `/api/admin/resume/versions/${rv.id}/restore`;

      const response = await fetch(endpoint, {
        method: "POST",
        headers: withAdminCsrfHeaders({
          "Content-Type": "application/json",
          "X-Step-Up-Token": grantToken,
        }),
        body: JSON.stringify({ expectedVersion: rv.version }),
      });

      if (response.status === 401) {
        window.location.replace("/admin/login");
        return;
      }

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || `Resume ${kind} failed.`);
      }

      applyOverview(data);
      if (kind === "publish") {
        setSuccess(
          `Published resume v${rv.versionNumber} (${rv.filename}) cleanly. Previous active version archived & preserved.`
        );
      } else {
        setSuccess(
          `Restored archived v${rv.versionNumber} into new private draft v${data.draftVersion?.versionNumber ?? ""}. Active public resume remains unchanged until published.`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : `Resume ${kind} failed.`);
    } finally {
      setBusyId(null);
    }
  }

  async function discardDraft(rv: ResumeVersion) {
    setBusyId(rv.id);
    setError("");
    setSuccess("");
    try {
      const response = await fetch(`/api/admin/resume/versions/${rv.id}`, {
        method: "DELETE",
        headers: withAdminCsrfHeaders(),
      });
      if (response.status === 401) {
        window.location.replace("/admin/login");
        return;
      }
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || "Unable to discard draft resume.");
      }
      await loadResume();
      setSuccess(`Discarded unpublished draft v${rv.versionNumber} (${rv.filename}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to discard draft.");
    } finally {
      setBusyId(null);
    }
  }

  function requestStepUp(kind: "publish" | "restore", rv: ResumeVersion) {
    if (!mfaEnrolled) {
      setError(
        "Enroll Two-Factor Authentication in Security Center before publishing or restoring resume versions."
      );
      onNavigateSecurity?.();
      return;
    }
    setError("");
    setSuccess("");
    setStepUpPrompt({ kind, rv });
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "18px", width: "100%" }}>
      <div className={styles.panel}>
        <div className={styles.panelHeader}>
          <div>
            <h2 className={styles.panelTitle}>Resume Version Management</h2>
            <p className={styles.panelSub}>
              Upload new PDFs as private drafts, preview safely before going live, and publish or restore versions with step-up confirmation. Previous resume versions are retained permanently.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void loadResume()}
            aria-label="Refresh resume versions"
            className={styles.btnSecondary}
            disabled={loading}
          >
            <RefreshCw size={15} />
            Refresh
          </button>
        </div>

        {loading ? (
          <p className={styles.panelSub}>Loading active resume and version history...</p>
        ) : activeVersion || resume ? (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "16px",
              flexWrap: "wrap",
              padding: "16px 18px",
              borderRadius: "12px",
              background: "rgba(34, 197, 94, 0.08)",
              border: "1px solid rgba(34, 197, 94, 0.28)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "14px", minWidth: 0 }}>
              <div
                style={{
                  width: "44px",
                  height: "44px",
                  borderRadius: "10px",
                  background: "rgba(34, 197, 94, 0.16)",
                  display: "grid",
                  placeItems: "center",
                  color: "#4ade80",
                  flexShrink: 0,
                }}
              >
                <FileText size={21} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                  <strong style={{ fontSize: "15px", color: "#f8fafc" }}>
                    {activeVersion?.filename ?? resume?.filename}
                  </strong>
                  <span className={`${styles.statusBadge} ${styles.statusPublished}`}>
                    ACTIVE {activeVersion ? `v${activeVersion.versionNumber}` : ""}
                  </span>
                </div>
                <p style={{ fontSize: "12px", color: "#cbd5e1", margin: "4px 0 0 0" }}>
                  Size: {formatBytes(activeVersion?.sizeBytes ?? null)}
                  {activeVersion?.checksumSha256
                    ? ` · SHA-256: ${activeVersion.checksumSha256.slice(0, 12)}…`
                    : ""}
                  {activeVersion?.publishedAt
                    ? ` · Published: ${formatAdminDate(activeVersion.publishedAt)}`
                    : ""}
                </p>
              </div>
            </div>

            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              <a
                href="/api/resume"
                target="_blank"
                rel="noreferrer"
                className={styles.btnSecondary}
                style={{ textDecoration: "none" }}
              >
                <ExternalLink size={14} />
                View Live PDF
              </a>
              <a
                href="/api/resume?download=1"
                className={styles.btnSecondary}
                style={{ textDecoration: "none" }}
              >
                <Download size={14} />
                Download
              </a>
            </div>
          </div>
        ) : (
          <div className={styles.emptyState}>
            No active public resume published yet. Upload a private PDF draft below to begin.
          </div>
        )}
      </div>

      {/* Private Draft PDF Upload */}
      <form onSubmit={uploadDraftPdf} className={styles.panel}>
        <div className={styles.panelHeader}>
          <div>
            <h3 className={styles.panelTitle}>Upload Private Draft Resume</h3>
            <p className={styles.panelSub}>
              Uploading stores a private draft PDF (max 4 MB) with SHA-256 integrity verification and leaves the public `/api/resume` untouched until published.
            </p>
          </div>
        </div>

        <label htmlFor="resume-file" className={styles.fieldLabel}>
          Select PDF Document (Max 4 MB)
        </label>
        <input
          id="resume-file"
          type="file"
          accept=".pdf,application/pdf"
          className={styles.input}
          onChange={(e) => {
            setFile(e.target.files?.[0] || null);
            setError("");
            setSuccess("");
          }}
        />

        {file && (
          <p className={styles.panelSub} style={{ margin: 0, color: "#86efac" }}>
            Ready to upload as private draft: <strong>{file.name}</strong> (
            {(file.size / 1024 / 1024).toFixed(2)} MB)
          </p>
        )}

        <div>
          <button
            type="submit"
            disabled={!file || uploading}
            className={styles.btnPrimary}
          >
            <Upload size={15} />
            {uploading ? "Uploading Draft PDF..." : "Upload as Private Draft"}
          </button>
        </div>
      </form>

      {!mfaEnrolled && (
        <div className={styles.bannerWarning} role="status">
          <span style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
            <ShieldAlert size={16} />
            Enable Two-Factor Authentication in Security Center to publish drafts or restore archived resume versions.
          </span>
          {onNavigateSecurity && (
            <button
              type="button"
              className={styles.btnSecondary}
              onClick={onNavigateSecurity}
            >
              Enroll 2FA
            </button>
          )}
        </div>
      )}

      {error && (
        <div className={styles.bannerError} role="alert">
          {error}
        </div>
      )}

      {success && (
        <div className={styles.bannerSuccess} role="status">
          {success}
        </div>
      )}

      {/* Version History & Lifecycle Controls */}
      <div className={styles.panel}>
        <div className={styles.panelHeader}>
          <div>
            <h3 className={styles.panelTitle} style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
              <History size={16} />
              Resume Version History ({versions.length})
            </h3>
            <p className={styles.panelSub}>
              Drafts remain private for inspection. Archived versions and stored PDFs are preserved permanently and can be restored cleanly into new drafts.
            </p>
          </div>
        </div>

        {versions.length === 0 ? (
          <div className={styles.emptyState}>No resume versions recorded yet.</div>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Version</th>
                  <th>Status</th>
                  <th>Filename & Integrity</th>
                  <th>Timestamps</th>
                  <th style={{ textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {versions.map((rv) => {
                  const isBusy = busyId === rv.id;
                  return (
                    <tr key={rv.id}>
                      <td>
                        <strong>v{rv.versionNumber}</strong>
                        {rv.restoredFromId && (
                          <div style={{ fontSize: "11px", color: "#94a3b8" }}>
                            Restored copy
                          </div>
                        )}
                      </td>
                      <td>
                        <span
                          className={`${styles.statusBadge} ${
                            rv.status === "ACTIVE"
                              ? styles.statusPublished
                              : rv.status === "DRAFT"
                                ? styles.statusPending
                                : styles.statusRead
                          }`}
                        >
                          {rv.status}
                        </span>
                      </td>
                      <td>
                        <div style={{ fontWeight: 600, color: "#f8fafc" }}>{rv.filename}</div>
                        <div style={{ fontSize: "12px", color: "#94a3b8" }}>
                          {formatBytes(rv.sizeBytes)}
                          {rv.checksumSha256 ? ` · sha256:${rv.checksumSha256.slice(0, 12)}` : ""}
                        </div>
                      </td>
                      <td style={{ fontSize: "12px", color: "#94a3b8", whiteSpace: "nowrap" }}>
                        <div>Uploaded: {formatAdminDate(rv.createdAt)}</div>
                        {rv.publishedAt && <div>Published: {formatAdminDate(rv.publishedAt)}</div>}
                        {rv.archivedAt && <div>Archived: {formatAdminDate(rv.archivedAt)}</div>}
                      </td>
                      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                        <div style={{ display: "inline-flex", gap: "6px", flexWrap: "wrap", justifyContent: "flex-end" }}>
                          <button
                            type="button"
                            className={styles.btnSecondary}
                            style={{ padding: "5px 10px", fontSize: "12px" }}
                            onClick={() => setPreviewVersion(rv)}
                          >
                            <Eye size={13} />
                            Preview
                          </button>

                          {rv.status === "DRAFT" && (
                            <>
                              <button
                                type="button"
                                className={styles.btnPrimary}
                                style={{ padding: "5px 10px", fontSize: "12px" }}
                                disabled={isBusy}
                                onClick={() => requestStepUp("publish", rv)}
                              >
                                <CheckCircle2 size={13} />
                                Publish Live
                              </button>
                              <button
                                type="button"
                                className={styles.btnSecondary}
                                style={{ padding: "5px 10px", fontSize: "12px" }}
                                disabled={isBusy}
                                onClick={() => void discardDraft(rv)}
                              >
                                <Trash2 size={13} />
                                Discard
                              </button>
                            </>
                          )}

                          {rv.status === "ARCHIVED" && (
                            <button
                              type="button"
                              className={styles.btnSecondary}
                              style={{ padding: "5px 10px", fontSize: "12px" }}
                              disabled={isBusy}
                              onClick={() => requestStepUp("restore", rv)}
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
      </div>

      {/* Authenticated PDF Preview Modal */}
      {previewVersion && (
        <div
          className={styles.modalBackdrop}
          role="dialog"
          aria-modal="true"
          aria-label={`Preview resume v${previewVersion.versionNumber}`}
        >
          <div className={styles.modalCard} style={{ maxWidth: "880px", width: "95vw" }}>
            <div className={styles.panelHeader}>
              <div>
                <h3 className={styles.modalTitle}>
                  Resume v{previewVersion.versionNumber} ({previewVersion.status}) — {previewVersion.filename}
                </h3>
                <p className={styles.panelSub}>
                  Authenticated preview only. Draft versions remain invisible on public `/api/resume` until published.
                </p>
              </div>
              <button
                type="button"
                className={styles.iconBtn}
                onClick={() => setPreviewVersion(null)}
                aria-label="Close resume preview"
              >
                <X size={16} />
              </button>
            </div>

            <div
              style={{
                borderRadius: "10px",
                overflow: "hidden",
                border: "1px solid rgba(148, 163, 184, 0.2)",
                background: "#020617",
                height: "480px",
                marginBottom: "14px",
              }}
            >
              <iframe
                src={previewVersion.previewUrl}
                title={`Resume v${previewVersion.versionNumber} Preview`}
                style={{ width: "100%", height: "100%", border: "none" }}
              />
            </div>

            <div className={styles.modalFooter}>
              <a
                href={previewVersion.previewUrl}
                target="_blank"
                rel="noreferrer"
                className={styles.btnSecondary}
                style={{ textDecoration: "none" }}
              >
                <ExternalLink size={14} />
                Open Tab
              </a>
              <a
                href={previewVersion.downloadPreviewUrl}
                className={styles.btnSecondary}
                style={{ textDecoration: "none" }}
              >
                <Download size={14} />
                Download Copy
              </a>
              <button
                type="button"
                className={styles.btnSecondary}
                onClick={() => setPreviewVersion(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      <ReauthDialog
        open={stepUpPrompt !== null}
        action={stepUpPrompt?.kind === "restore" ? "RESUME_RESTORE" : "RESUME_PUBLISH"}
        resourceKey={stepUpPrompt?.rv.id}
        allowRecoveryCode
        title={
          stepUpPrompt?.kind === "restore"
            ? `Restore Archived Resume v${stepUpPrompt.rv.versionNumber} to Draft`
            : `Publish Draft Resume v${stepUpPrompt?.rv.versionNumber ?? ""} Live`
        }
        description={
          stepUpPrompt?.kind === "restore"
            ? "Restoring creates a new private draft version and leaves the currently active public resume unchanged until explicitly published."
            : "Publishing promotes this draft to the single active public resume (/api/resume) and preserves the previous version in archive."
        }
        onCancel={() => setStepUpPrompt(null)}
        onGranted={(token) => void handleStepUpGranted(token)}
        onUnauthorized={() => window.location.replace("/admin/login")}
      />
    </div>
  );
}
