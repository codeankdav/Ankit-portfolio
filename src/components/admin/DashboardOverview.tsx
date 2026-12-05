"use client";

import {
  ArrowRight,
  Award,
  Cpu,
  ExternalLink,
  Eye,
  FileClock,
  FileText,
  FolderKanban,
  GraduationCap,
  Mail,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import type {
  AdminCmsPreviewPayload,
  CmsRevisionRecord,
} from "@/components/admin/cms/CmsTypes";
import {
  formatAdminDate,
  type AdminAchievement,
  type AdminMessage,
  type AdminProject,
  type AdminResumeSummary,
  type AdminSection,
  type AdminSecurityState,
} from "./types";
import styles from "./adminStyles";

interface DashboardOverviewProps {
  projects: AdminProject[];
  achievements: AdminAchievement[];
  messages: AdminMessage[];
  resume: AdminResumeSummary | null;
  cmsPreview: AdminCmsPreviewPayload | null;
  cmsRevisions: CmsRevisionRecord[];
  security: AdminSecurityState | null;
  onNavigate: (section: AdminSection) => void;
}

export default function DashboardOverview({
  projects,
  achievements,
  messages,
  resume,
  cmsPreview,
  cmsRevisions,
  security,
  onNavigate,
}: DashboardOverviewProps) {
  const publishedProjects = projects.filter((p) => p.published).length;
  const draftProjects = projects.length - publishedProjects;
  const featuredProjects = projects.filter((p) => p.featured).length;

  const publishedAchievements = achievements.filter((a) => a.published).length;
  const draftAchievements = achievements.length - publishedAchievements;
  const hackathonCount = achievements.filter((a) => a.category === "HACKATHON").length;
  const internshipCount = achievements.filter((a) => a.category === "INTERNSHIP").length;
  const courseCount = achievements.filter((a) => a.category === "COURSE").length;
  const certificationCount = achievements.filter(
    (a) => a.category === "CERTIFICATION"
  ).length;

  const unreadMessages = messages.filter((m) => !m.read).length;

  const skillCategoryCount = cmsPreview?.skills.length ?? 0;
  const skillItemCount =
    cmsPreview?.skills.reduce((sum, cat) => sum + cat.items.length, 0) ?? 0;
  const publishedSkillItemCount =
    cmsPreview?.skills.reduce(
      (sum, cat) => sum + cat.items.filter((item) => item.isPublished).length,
      0
    ) ?? 0;

  const educationCount = cmsPreview?.education.length ?? 0;
  const experienceCount = cmsPreview?.experience.length ?? 0;

  const profilePending = Boolean(cmsPreview?.profile?.hasUnpublishedChanges);
  const settingsPending = Boolean(cmsPreview?.settings?.hasUnpublishedChanges);
  const pendingSkillsCount =
    cmsPreview?.skills.filter(
      (cat) =>
        cat.hasUnpublishedChanges ||
        cat.items.some((item) => !item.isPublished || !item.isVisibleInDraft)
    ).length ?? 0;
  const pendingEduExpCount =
    (cmsPreview?.education.filter((e) => !e.isPublished || !e.isVisibleInDraft).length ??
      0) +
    (cmsPreview?.experience.filter((x) => !x.isPublished || !x.isVisibleInDraft)
      .length ?? 0);

  const totalPendingChanges =
    (profilePending ? 1 : 0) +
    (settingsPending ? 1 : 0) +
    pendingSkillsCount +
    pendingEduExpCount;

  const latestPublishedTimestamp = [
    cmsPreview?.profile?.publishedAt,
    cmsPreview?.settings?.publishedAt,
  ]
    .filter((v): v is string => Boolean(v))
    .sort()
    .at(-1);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
      <div className={styles.statsGrid}>
        <article className={styles.statCard}>
          <div className={styles.statCardHead}>
            <span>CMS Publication State</span>
            <Eye size={18} className={styles.statIcon} />
          </div>
          <strong className={styles.statValue} style={{ fontSize: "20px" }}>
            {totalPendingChanges > 0
              ? `${totalPendingChanges} Pending`
              : cmsPreview?.profile?.isPublished
              ? "In Sync"
              : "Draft Only"}
          </strong>
          <div className={styles.statMeta}>
            <span>
              {latestPublishedTimestamp
                ? `Published ${formatAdminDate(latestPublishedTimestamp)}`
                : "Not published yet"}
            </span>
          </div>
        </article>

        <article className={styles.statCard}>
          <div className={styles.statCardHead}>
            <span>Technical Arsenal</span>
            <Cpu size={18} className={styles.statIcon} />
          </div>
          <strong className={styles.statValue}>{skillItemCount}</strong>
          <div className={styles.statMeta}>
            <span>{skillCategoryCount} categories</span>
            <span>{publishedSkillItemCount} published</span>
          </div>
        </article>

        <article className={styles.statCard}>
          <div className={styles.statCardHead}>
            <span>Education &amp; Experience</span>
            <GraduationCap size={18} className={styles.statIcon} />
          </div>
          <strong className={styles.statValue}>{educationCount + experienceCount}</strong>
          <div className={styles.statMeta}>
            <span>{educationCount} education</span>
            <span>{experienceCount} experience</span>
          </div>
        </article>

        <article className={styles.statCard}>
          <div className={styles.statCardHead}>
            <span>Account Protection</span>
            {security?.account.totpEnabled ? (
              <ShieldCheck size={18} className={styles.statIcon} />
            ) : (
              <ShieldAlert size={18} style={{ color: "#fbbf24" }} />
            )}
          </div>
          <strong className={styles.statValue} style={{ fontSize: "20px" }}>
            {security?.account.totpEnabled ? "2FA Active" : "Setup Needed"}
          </strong>
          <div className={styles.statMeta}>
            <span>
              {security?.account.totpEnabled
                ? `${security.account.remainingRecoveryCodes} recovery codes`
                : "Enroll 2FA to unlock publish"}
            </span>
          </div>
        </article>

        <article className={styles.statCard}>
          <div className={styles.statCardHead}>
            <span>Projects</span>
            <FolderKanban size={18} className={styles.statIcon} />
          </div>
          <strong className={styles.statValue}>{projects.length}</strong>
          <div className={styles.statMeta}>
            <span>{publishedProjects} published</span>
            <span>{draftProjects} draft</span>
            <span>{featuredProjects} featured</span>
          </div>
        </article>

        <article className={styles.statCard}>
          <div className={styles.statCardHead}>
            <span>Achievements</span>
            <Award size={18} className={styles.statIcon} />
          </div>
          <strong className={styles.statValue}>{achievements.length}</strong>
          <div className={styles.statMeta}>
            <span>{publishedAchievements} published</span>
            <span>{draftAchievements} draft</span>
          </div>
        </article>

        <article className={styles.statCard}>
          <div className={styles.statCardHead}>
            <span>Contact Messages</span>
            <Mail size={18} className={styles.statIcon} />
          </div>
          <strong className={styles.statValue}>{messages.length}</strong>
          <div className={styles.statMeta}>
            <span>{unreadMessages} unread</span>
            <span>{messages.length - unreadMessages} read</span>
          </div>
        </article>

        <article className={styles.statCard}>
          <div className={styles.statCardHead}>
            <span>Active Resume</span>
            <FileText size={18} className={styles.statIcon} />
          </div>
          <strong
            className={styles.statValue}
            style={{ fontSize: "16px", lineHeight: 1.35, wordBreak: "break-word" }}
          >
            {resume ? resume.filename : "Not uploaded"}
          </strong>
          <div className={styles.statMeta}>
            <span>
              {resume ? `Updated ${formatAdminDate(resume.createdAt)}` : "Upload PDF in Resume tab"}
            </span>
          </div>
        </article>
      </div>

      <div className={styles.overviewGrid}>
        <section className={styles.panel}>
          <div className={styles.panelHeader}>
            <div>
              <h2 className={styles.panelTitle}>CMS Draft &amp; Publication Summary</h2>
              <p className={styles.panelSub}>
                Live comparison of published snapshots vs staged CMS drafts.
              </p>
            </div>
            <button
              type="button"
              className={styles.btnSecondary}
              onClick={() => onNavigate("preview")}
            >
              <span>Inspect Draft Diff</span>
              <ArrowRight size={14} />
            </button>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            <div className={styles.diffBox}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: "8px", alignItems: "center" }}>
                <strong style={{ fontSize: "13px" }}>Profile, Hero &amp; Contact</strong>
                <span
                  className={`${styles.statusBadge} ${
                    profilePending ? styles.statusPending : styles.statusPublished
                  }`}
                >
                  {profilePending
                    ? `Draft v${cmsPreview?.profile?.draftVersion ?? 1} ahead`
                    : cmsPreview?.profile?.isPublished
                    ? `Published v${cmsPreview.profile.publishedVersion}`
                    : "Unpublished"}
                </span>
              </div>
              <span style={{ fontSize: "12px", color: "#94a3b8" }}>
                {cmsPreview?.profile?.draft.designation || "Uninitialized"} ·{" "}
                {cmsPreview?.profile?.draft.location || "Location pending"}
              </span>
            </div>

            <div className={styles.diffBox}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: "8px", alignItems: "center" }}>
                <strong style={{ fontSize: "13px" }}>Website Settings &amp; SEO</strong>
                <span
                  className={`${styles.statusBadge} ${
                    settingsPending ? styles.statusPending : styles.statusPublished
                  }`}
                >
                  {settingsPending
                    ? `Draft v${cmsPreview?.settings?.draftVersion ?? 1} ahead`
                    : cmsPreview?.settings?.isPublished
                    ? `Published v${cmsPreview.settings.publishedVersion}`
                    : "Unpublished"}
                </span>
              </div>
              <span style={{ fontSize: "12px", color: "#94a3b8" }}>
                {cmsPreview?.settings?.draft.themePreset ?? "cinematic-dark"} /{" "}
                {cmsPreview?.settings?.draft.accentPreset ?? "electric-cyan"}
              </span>
            </div>
          </div>

          <div className={styles.categoryBreakdown} style={{ marginTop: "6px" }}>
            <div className={styles.categoryStatBox}>
              <span className={styles.categoryStatLabel}>Hackathons</span>
              <strong className={styles.categoryStatValue}>{hackathonCount}</strong>
            </div>
            <div className={styles.categoryStatBox}>
              <span className={styles.categoryStatLabel}>Internships</span>
              <strong className={styles.categoryStatValue}>{internshipCount}</strong>
            </div>
            <div className={styles.categoryStatBox}>
              <span className={styles.categoryStatLabel}>Courses</span>
              <strong className={styles.categoryStatValue}>{courseCount}</strong>
            </div>
            <div className={styles.categoryStatBox}>
              <span className={styles.categoryStatLabel}>Certifications</span>
              <strong className={styles.categoryStatValue}>{certificationCount}</strong>
            </div>
          </div>
        </section>

        <section className={styles.panel}>
          <div className={styles.panelHeader}>
            <div>
              <h2 className={styles.panelTitle}>Recent Content Revisions</h2>
              <p className={styles.panelSub}>
                Latest snapshots stored in Revision History.
              </p>
            </div>
            <button
              type="button"
              className={styles.btnSecondary}
              onClick={() => onNavigate("revisions")}
            >
              <FileClock size={14} />
              <span>Revisions</span>
            </button>
          </div>

          {cmsRevisions.length === 0 ? (
            <div className={styles.emptyState}>No CMS revisions recorded yet.</div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              {cmsRevisions.slice(0, 4).map((rev) => (
                <div key={rev.id} className={styles.diffBox}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: "8px", flexWrap: "wrap" }}>
                    <span className={styles.techTag}>
                      {rev.entityType} · #{rev.revisionNumber} · {rev.changeType}
                    </span>
                    <span style={{ fontSize: "11px", color: "#94a3b8" }}>
                      {formatAdminDate(rev.createdAt)}
                    </span>
                  </div>
                  <span style={{ fontSize: "12.5px", color: "#cbd5e1" }}>{rev.summary}</span>
                </div>
              ))}
            </div>
          )}

          <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", marginTop: "6px" }}>
            <button
              type="button"
              className={styles.btnSecondary}
              style={{ flex: 1, justifyContent: "space-between" }}
              onClick={() => onNavigate("profile")}
            >
              <span>Edit Profile &amp; Photo</span>
              <ArrowRight size={15} />
            </button>
            {resume && (
              <a
                href="/api/resume"
                target="_blank"
                rel="noreferrer"
                className={styles.btnSecondary}
              >
                <span>Preview Resume PDF</span>
                <ExternalLink size={14} />
              </a>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
