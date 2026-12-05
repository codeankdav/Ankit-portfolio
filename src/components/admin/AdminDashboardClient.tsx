"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RefreshCw, X } from "lucide-react";
import AchievementManager from "@/components/admin/AchievementManager";
import ActivityHistory from "@/components/admin/ActivityHistory";
import ConfirmDialog from "@/components/admin/ConfirmDialog";
import DashboardOverview from "@/components/admin/DashboardOverview";
import DashboardSidebar from "@/components/admin/DashboardSidebar";
import MessageManager from "@/components/admin/MessageManager";
import ProjectManager from "@/components/admin/ProjectManager";
import ResumeManager from "@/components/admin/ResumeManager";
import SecurityCenter from "@/components/admin/SecurityCenter";
import ArsenalManager from "@/components/admin/cms/ArsenalManager";
import type {
  AdminCmsPreviewPayload,
  AdminCmsProfileState,
  AdminCmsSettingsState,
  CmsEducationRow,
  CmsExperienceRow,
  CmsRevisionRecord,
  CmsSkillCategoryRow,
} from "@/components/admin/cms/CmsTypes";
import DraftPreviewPanel from "@/components/admin/cms/DraftPreviewPanel";
import EducationExperienceManager from "@/components/admin/cms/EducationExperienceManager";
import HomepageEditor from "@/components/admin/cms/HomepageEditor";
import ProfileEditor from "@/components/admin/cms/ProfileEditor";
import RevisionHistoryPanel from "@/components/admin/cms/RevisionHistoryPanel";
import SiteSettingsEditor from "@/components/admin/cms/SiteSettingsEditor";
import SocialContactEditor from "@/components/admin/cms/SocialContactEditor";
import { withAdminCsrfHeaders } from "@/lib/csrf-client";
import styles from "@/components/admin/adminStyles";
import type {
  AdminAchievement,
  AdminMessage,
  AdminProject,
  AdminResumeSummary,
  AdminSection,
  AdminSecurityState,
} from "@/components/admin/types";

const SECTION_META: Record<
  AdminSection,
  { eyebrow: string; title: string; subtitle: string }
> = {
  overview: {
    eyebrow: "Portfolio Studio",
    title: "Operations Overview",
    subtitle:
      "Live database inventory, CMS publishing state, resume state, and security readiness.",
  },
  profile: {
    eyebrow: "Identity & Brand",
    title: "Profile & Identity",
    subtitle:
      "Manage designation, manifesto, biography, location, focus area, and private profile photograph.",
  },
  homepage: {
    eyebrow: "Identity & Brand",
    title: "Homepage Content",
    subtitle:
      "Refine Hero role tag, headline copy, CTA destination, and the three About manifesto pillars.",
  },
  social: {
    eyebrow: "Identity & Brand",
    title: "Social & Contact",
    subtitle:
      "Configure public contact links, GitHub/LinkedIn anchors, and availability status safely.",
  },
  skills: {
    eyebrow: "Portfolio Content",
    title: "Technical Arsenal",
    subtitle:
      "Organize the six engineering layers, reorder skill items, and assign approved technical symbols.",
  },
  "education-experience": {
    eyebrow: "Portfolio Content",
    title: "Education & Experience",
    subtitle:
      "Manage academic credentials alongside structured industry work experience in draft and live modes.",
  },
  projects: {
    eyebrow: "Portfolio Content",
    title: "Projects",
    subtitle:
      "Manage cover artwork, screenshot galleries, technical stacks, ordering, and publication visibility.",
  },
  achievements: {
    eyebrow: "Portfolio Content",
    title: "Achievements & Certifications",
    subtitle:
      "Curate hackathon awards, internships, courses, and certifications with private verified certificates.",
  },
  resume: {
    eyebrow: "Documents & Inbox",
    title: "Resume Management",
    subtitle:
      "Inspect and replace the active private-storage PDF served cleanly at /api/resume.",
  },
  messages: {
    eyebrow: "Documents & Inbox",
    title: "Contact Messages",
    subtitle:
      "Review incoming contact inquiries, track read status, and reply directly.",
  },
  settings: {
    eyebrow: "System",
    title: "Website Settings & SEO",
    subtitle:
      "Configure curated appearance presets, section visibility flags, and search/Open Graph metadata.",
  },
  preview: {
    eyebrow: "Portfolio Studio",
    title: "Draft Preview",
    subtitle:
      "Compare unpublished CMS drafts side-by-side against live content and publish authorized scopes.",
  },
  revisions: {
    eyebrow: "System",
    title: "Revision History",
    subtitle:
      "Inspect immutable CMS content snapshots and restore historical Profile or Settings snapshots into draft.",
  },
  security: {
    eyebrow: "System",
    title: "Security Center",
    subtitle:
      "Manage two-factor authentication, single-use recovery codes, password rotation, and active sessions.",
  },
  activity: {
    eyebrow: "System",
    title: "Activity History",
    subtitle:
      "Inspect sanitized security, authentication, and portfolio mutation records.",
  },
};

export default function AdminDashboardClient() {
  const [activeSection, setActiveSection] = useState<AdminSection>("overview");
  const [mobileOpen, setMobileOpen] = useState(false);

  const [projects, setProjects] = useState<AdminProject[]>([]);
  const [achievements, setAchievements] = useState<AdminAchievement[]>([]);
  const [messages, setMessages] = useState<AdminMessage[]>([]);
  const [resume, setResume] = useState<AdminResumeSummary | null>(null);
  const [security, setSecurity] = useState<AdminSecurityState | null>(null);

  const [cmsProfile, setCmsProfile] = useState<AdminCmsProfileState | null>(null);
  const [cmsSettings, setCmsSettings] = useState<AdminCmsSettingsState | null>(null);
  const [cmsSkills, setCmsSkills] = useState<CmsSkillCategoryRow[]>([]);
  const [cmsEducation, setCmsEducation] = useState<CmsEducationRow[]>([]);
  const [cmsExperience, setCmsExperience] = useState<CmsExperienceRow[]>([]);
  const [cmsPreview, setCmsPreview] = useState<AdminCmsPreviewPayload | null>(null);
  const [cmsRevisions, setCmsRevisions] = useState<CmsRevisionRecord[]>([]);

  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [pendingSection, setPendingSection] = useState<AdminSection | null>(null);

  const [initialLoading, setInitialLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleUnauthorized = useCallback(() => {
    window.location.replace("/admin/login");
  }, []);

  const showNotice = useCallback((text: string) => {
    setNotice(text);
    if (noticeTimerRef.current) {
      clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = setTimeout(() => {
      setNotice(null);
    }, 5000);
  }, []);

  const loadDashboardData = useCallback(
    async (options?: { silent?: boolean; skipSpinner?: boolean }) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      if (options?.silent) {
        setRefreshing(true);
      } else if (!options?.skipSpinner) {
        setInitialLoading(true);
      }

      try {
        const corePromise = Promise.all([
          fetch("/api/admin/projects", {
            cache: "no-store",
            signal: controller.signal,
          }),
          fetch("/api/admin/achievements", {
            cache: "no-store",
            signal: controller.signal,
          }),
          fetch("/api/admin/messages", {
            cache: "no-store",
            signal: controller.signal,
          }),
          fetch("/api/admin/resume", {
            cache: "no-store",
            signal: controller.signal,
          }),
          fetch("/api/admin/security", {
            cache: "no-store",
            signal: controller.signal,
          }),
        ]);

        const cmsPromise = Promise.all([
          fetch("/api/admin/cms/profile", {
            cache: "no-store",
            signal: controller.signal,
          }),
          fetch("/api/admin/cms/settings", {
            cache: "no-store",
            signal: controller.signal,
          }),
          fetch("/api/admin/cms/skills", {
            cache: "no-store",
            signal: controller.signal,
          }),
          fetch("/api/admin/cms/education", {
            cache: "no-store",
            signal: controller.signal,
          }),
          fetch("/api/admin/cms/experience", {
            cache: "no-store",
            signal: controller.signal,
          }),
          fetch("/api/admin/cms/preview", {
            cache: "no-store",
            signal: controller.signal,
          }),
          fetch("/api/admin/cms/revisions?limit=10", {
            cache: "no-store",
            signal: controller.signal,
          }),
        ]);

        const [projRes, achRes, msgRes, resumeRes, secRes] = await corePromise;

        if (
          [projRes, achRes, msgRes, resumeRes, secRes].some(
            (r) => r.status === 401
          )
        ) {
          handleUnauthorized();
          return;
        }

        const failures: string[] = [];

        if (projRes.ok) {
          const data = (await projRes.json()) as AdminProject[];
          setProjects(Array.isArray(data) ? data : []);
        } else {
          const body = (await projRes.json().catch(() => null)) as
            | { error?: string }
            | null;
          failures.push(
            body?.error ?? `Projects failed (${projRes.status})`
          );
        }

        if (achRes.ok) {
          const data = (await achRes.json()) as AdminAchievement[];
          setAchievements(Array.isArray(data) ? data : []);
        } else {
          const body = (await achRes.json().catch(() => null)) as
            | { error?: string }
            | null;
          failures.push(
            body?.error ?? `Achievements failed (${achRes.status})`
          );
        }

        if (msgRes.ok) {
          const data = (await msgRes.json()) as AdminMessage[];
          setMessages(Array.isArray(data) ? data : []);
        } else {
          const body = (await msgRes.json().catch(() => null)) as
            | { error?: string }
            | null;
          failures.push(
            body?.error ?? `Messages failed (${msgRes.status})`
          );
        }

        if (resumeRes.ok) {
          const data = (await resumeRes.json()) as {
            resume?: AdminResumeSummary | null;
          };
          setResume(data?.resume ?? null);
        } else {
          const body = (await resumeRes.json().catch(() => null)) as
            | { error?: string }
            | null;
          failures.push(
            body?.error ?? `Resume failed (${resumeRes.status})`
          );
        }

        if (secRes.ok) {
          const secData = (await secRes.json()) as AdminSecurityState;
          setSecurity(secData);
        } else {
          const body = (await secRes.json().catch(() => null)) as
            | { error?: string }
            | null;
          failures.push(
            body?.error ?? `Security failed (${secRes.status})`
          );
        }

        // Unblock Core Studio UI (Projects, Achievements, Resume, Messages, Security)
        // immediately before awaiting the 7 CMS endpoints.
        setInitialLoading(false);

        const [
          profileRes,
          settingsRes,
          skillsRes,
          eduRes,
          expRes,
          previewRes,
          revsRes,
        ] = await cmsPromise;

        if (
          [
            profileRes,
            settingsRes,
            skillsRes,
            eduRes,
            expRes,
            previewRes,
            revsRes,
          ].some((r) => r.status === 401)
        ) {
          handleUnauthorized();
          return;
        }

        if (profileRes.ok) {
          const pData = (await profileRes.json()) as {
            profile: AdminCmsProfileState;
          };
          setCmsProfile(pData.profile ?? null);
        } else {
          const body = (await profileRes.json().catch(() => null)) as
            | { error?: string }
            | null;
          failures.push(
            body?.error ?? `CMS Profile failed (${profileRes.status})`
          );
        }

        if (settingsRes.ok) {
          const sData = (await settingsRes.json()) as {
            settings: AdminCmsSettingsState;
          };
          setCmsSettings(sData.settings ?? null);
        } else {
          const body = (await settingsRes.json().catch(() => null)) as
            | { error?: string }
            | null;
          failures.push(
            body?.error ?? `CMS Settings failed (${settingsRes.status})`
          );
        }

        if (skillsRes.ok) {
          const kData = (await skillsRes.json()) as {
            categories: CmsSkillCategoryRow[];
          };
          setCmsSkills(Array.isArray(kData.categories) ? kData.categories : []);
        } else {
          const body = (await skillsRes.json().catch(() => null)) as
            | { error?: string }
            | null;
          failures.push(
            body?.error ?? `CMS Arsenal failed (${skillsRes.status})`
          );
        }

        if (eduRes.ok) {
          const eData = (await eduRes.json()) as {
            education: CmsEducationRow[];
          };
          setCmsEducation(Array.isArray(eData.education) ? eData.education : []);
        } else {
          const body = (await eduRes.json().catch(() => null)) as
            | { error?: string }
            | null;
          failures.push(
            body?.error ?? `CMS Education failed (${eduRes.status})`
          );
        }

        if (expRes.ok) {
          const xData = (await expRes.json()) as {
            experience: CmsExperienceRow[];
          };
          setCmsExperience(Array.isArray(xData.experience) ? xData.experience : []);
        } else {
          const body = (await expRes.json().catch(() => null)) as
            | { error?: string }
            | null;
          failures.push(
            body?.error ?? `CMS Experience failed (${expRes.status})`
          );
        }

        if (previewRes.ok) {
          const prevData = (await previewRes.json()) as AdminCmsPreviewPayload;
          setCmsPreview(prevData);
        } else {
          const body = (await previewRes.json().catch(() => null)) as
            | { error?: string }
            | null;
          failures.push(
            body?.error ?? `CMS Preview failed (${previewRes.status})`
          );
        }

        if (revsRes.ok) {
          const revData = (await revsRes.json()) as {
            revisions: CmsRevisionRecord[];
          };
          setCmsRevisions(Array.isArray(revData.revisions) ? revData.revisions : []);
        }

        if (failures.length > 0) {
          setError(failures.join(" · "));
        } else {
          setError(null);
        }
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") {
          return;
        }
        setError("Unable to load dashboard studio data. Please retry.");
      } finally {
        setInitialLoading(false);
        setRefreshing(false);
      }
    },
    [handleUnauthorized]
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadDashboardData({ skipSpinner: true });
    }, 0);
    return () => {
      window.clearTimeout(timer);
      abortRef.current?.abort();
      if (noticeTimerRef.current) {
        clearTimeout(noticeTimerRef.current);
      }
    };
  }, [loadDashboardData]);

  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [hasUnsavedChanges]);

  const requestSectionChange = useCallback(
    (next: AdminSection) => {
      if (next === activeSection) {
        setMobileOpen(false);
        return;
      }
      if (hasUnsavedChanges) {
        setPendingSection(next);
        setMobileOpen(false);
        return;
      }
      setActiveSection(next);
      setMobileOpen(false);
    },
    [activeSection, hasUnsavedChanges]
  );

  const handleDataChanged = useCallback(
    async (successText: string) => {
      setError(null);
      showNotice(successText);
      await loadDashboardData({ silent: true });
    },
    [loadDashboardData, showNotice]
  );

  const handleError = useCallback((message: string) => {
    setError(message);
  }, []);

  const handleLogout = useCallback(async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        headers: withAdminCsrfHeaders(),
      });
    } finally {
      window.location.replace("/admin/login");
    }
  }, [loggingOut]);

  const unreadMessages = messages.filter((m) => !m.read).length;
  const skillsCount = useMemo(
    () =>
      cmsSkills.reduce(
        (sum, cat) =>
          sum + cat.skills.filter((item) => !item.deletedInDraft).length,
        0
      ),
    [cmsSkills]
  );
  const eduExpCount = useMemo(
    () =>
      cmsEducation.filter((item) => !item.deletedInDraft).length +
      cmsExperience.filter((item) => !item.deletedInDraft).length,
    [cmsEducation, cmsExperience]
  );
  const pendingCmsDrafts = useMemo(() => {
    let pending = 0;
    if (cmsProfile?.hasUnpublishedChanges) pending += 1;
    if (cmsSettings?.hasUnpublishedChanges) pending += 1;
    pending += cmsSkills.filter(
      (cat) => !cat.isPublished || cat.skills.some((item) => !item.isPublished)
    ).length;
    pending += cmsEducation.filter((e) => !e.isPublished).length;
    pending += cmsExperience.filter((e) => !e.isPublished).length;
    return pending;
  }, [cmsEducation, cmsExperience, cmsProfile, cmsSettings, cmsSkills]);

  const mfaEnrolled = security?.account.totpEnabled ?? false;
  const meta = SECTION_META[activeSection];

  return (
    <div className={styles.studioRoot}>
      <DashboardSidebar
        activeSection={activeSection}
        onSelectSection={requestSectionChange}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
        onToggleMobile={() => setMobileOpen((prev) => !prev)}
        counts={{
          projects: projects.length,
          achievements: achievements.length,
          unreadMessages,
          hasResume: Boolean(resume),
          totpEnabled: security?.account.totpEnabled,
          skillsCount,
          eduExpCount,
          pendingCmsDrafts,
        }}
        onLogout={() => {
          void handleLogout();
        }}
        loggingOut={loggingOut}
      />

      <main className={styles.mainArea}>
        <header className={styles.pageHeader}>
          <div>
            <span className={styles.eyebrow}>{meta.eyebrow}</span>
            <h1 className={styles.pageTitle}>{meta.title}</h1>
            <p className={styles.pageSubtitle}>{meta.subtitle}</p>
          </div>
          <div className={styles.headerActions}>
            <button
              type="button"
              className={styles.btnSecondary}
              onClick={() => void loadDashboardData({ silent: true })}
              disabled={refreshing || initialLoading}
            >
              <RefreshCw
                size={14}
                style={
                  refreshing
                    ? { animation: "spin 1s linear infinite" }
                    : undefined
                }
              />
              {refreshing ? "Refreshing..." : "Refresh"}
            </button>
          </div>
        </header>

        {security?.account.restrictedOnboarding && activeSection !== "security" && (
          <div className={styles.bannerWarning} role="status">
            <span>
              Two-factor authentication is not enrolled yet. Sensitive actions (CMS profile/settings publish, revision restore, resume replacement, password rotation, bulk session revocation) remain restricted.
            </span>
            <button
              type="button"
              className={styles.btnSecondary}
              onClick={() => requestSectionChange("security")}
              style={{ padding: "5px 12px", fontSize: "12px" }}
            >
              Open Security Center
            </button>
          </div>
        )}

        {error && (
          <div className={styles.bannerError} role="alert">
            <span>{error}</span>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <button
                type="button"
                className={styles.btnSecondary}
                onClick={() => void loadDashboardData({ silent: true })}
                style={{ padding: "5px 10px", fontSize: "12px" }}
              >
                Retry
              </button>
              <button
                type="button"
                className={styles.iconBtn}
                onClick={() => setError(null)}
                aria-label="Dismiss error"
              >
                <X size={14} />
              </button>
            </div>
          </div>
        )}

        {notice && (
          <div className={styles.bannerSuccess} role="status">
            <span>{notice}</span>
            <button
              type="button"
              className={styles.iconBtn}
              onClick={() => setNotice(null)}
              aria-label="Dismiss notification"
            >
              <X size={14} />
            </button>
          </div>
        )}

        {initialLoading ? (
          <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
            <div className={styles.statsGrid} aria-busy="true">
              {[0, 1, 2, 3].map((slot) => (
                <div
                  key={slot}
                  className={styles.statCard}
                  style={{ minHeight: "108px", opacity: 0.7 }}
                >
                  <div
                    style={{
                      height: "12px",
                      width: "45%",
                      borderRadius: "6px",
                      background: "rgba(148, 163, 184, 0.14)",
                    }}
                  />
                  <div
                    style={{
                      height: "28px",
                      width: "30%",
                      borderRadius: "6px",
                      background: "rgba(56, 189, 248, 0.14)",
                    }}
                  />
                  <div
                    style={{
                      height: "12px",
                      width: "75%",
                      borderRadius: "6px",
                      background: "rgba(148, 163, 184, 0.1)",
                    }}
                  />
                </div>
              ))}
            </div>
            <div
              className={styles.panel}
              style={{ minHeight: "220px", opacity: 0.7 }}
            >
              <div
                style={{
                  height: "16px",
                  width: "32%",
                  borderRadius: "6px",
                  background: "rgba(148, 163, 184, 0.16)",
                }}
              />
              <div
                style={{
                  height: "120px",
                  width: "100%",
                  borderRadius: "10px",
                  background: "rgba(15, 23, 42, 0.7)",
                }}
              />
            </div>
          </div>
        ) : (
          <>
            {activeSection === "overview" && (
              <DashboardOverview
                projects={projects}
                achievements={achievements}
                messages={messages}
                resume={resume}
                cmsPreview={cmsPreview}
                cmsRevisions={cmsRevisions}
                security={security}
                onNavigate={requestSectionChange}
              />
            )}

            {activeSection === "profile" && (
              <ProfileEditor
                key={`profile-${cmsProfile?.draftVersion ?? 0}-${cmsProfile?.publishedVersion ?? 0}`}
                profile={cmsProfile}
                mfaEnrolled={mfaEnrolled}
                onProfileUpdated={(next) => {
                  setCmsProfile(next);
                  void loadDashboardData({ silent: true });
                }}
                onDirtyChange={setHasUnsavedChanges}
                onNavigate={requestSectionChange}
                onNotice={showNotice}
                onError={handleError}
                onUnauthorized={handleUnauthorized}
              />
            )}

            {activeSection === "homepage" && (
              <HomepageEditor
                key={`homepage-${cmsProfile?.draftVersion ?? 0}-${cmsProfile?.publishedVersion ?? 0}`}
                profile={cmsProfile}
                mfaEnrolled={mfaEnrolled}
                onProfileUpdated={(next) => {
                  setCmsProfile(next);
                  void loadDashboardData({ silent: true });
                }}
                onDirtyChange={setHasUnsavedChanges}
                onNavigate={requestSectionChange}
                onNotice={showNotice}
                onError={handleError}
                onUnauthorized={handleUnauthorized}
              />
            )}

            {activeSection === "social" && (
              <SocialContactEditor
                key={`social-${cmsProfile?.draftVersion ?? 0}-${cmsProfile?.publishedVersion ?? 0}`}
                profile={cmsProfile}
                mfaEnrolled={mfaEnrolled}
                onProfileUpdated={(next) => {
                  setCmsProfile(next);
                  void loadDashboardData({ silent: true });
                }}
                onDirtyChange={setHasUnsavedChanges}
                onNavigate={requestSectionChange}
                onNotice={showNotice}
                onError={handleError}
                onUnauthorized={handleUnauthorized}
              />
            )}

            {activeSection === "skills" && (
              <ArsenalManager
                categories={cmsSkills}
                onRefresh={() => loadDashboardData({ silent: true })}
                onNotice={showNotice}
                onError={handleError}
                onUnauthorized={handleUnauthorized}
              />
            )}

            {activeSection === "education-experience" && (
              <EducationExperienceManager
                education={cmsEducation}
                experience={cmsExperience}
                onRefresh={() => loadDashboardData({ silent: true })}
                onNotice={showNotice}
                onError={handleError}
                onUnauthorized={handleUnauthorized}
              />
            )}

            {activeSection === "settings" && (
              <SiteSettingsEditor
                key={`settings-${cmsSettings?.draftVersion ?? 0}-${cmsSettings?.publishedVersion ?? 0}`}
                settings={cmsSettings}
                protectedIdentity={
                  cmsPreview?.protectedIdentity ?? cmsProfile?.protectedIdentity ?? null
                }
                unsupportedControls={cmsPreview?.unsupportedControls ?? []}
                mfaEnrolled={mfaEnrolled}
                onSettingsUpdated={(next) => {
                  setCmsSettings(next);
                  void loadDashboardData({ silent: true });
                }}
                onDirtyChange={setHasUnsavedChanges}
                onNavigate={requestSectionChange}
                onNotice={showNotice}
                onError={handleError}
                onUnauthorized={handleUnauthorized}
              />
            )}

            {activeSection === "preview" && (
              <DraftPreviewPanel
                preview={cmsPreview}
                mfaEnrolled={mfaEnrolled}
                onRefreshAll={() => loadDashboardData({ silent: true })}
                onNavigate={requestSectionChange}
                onNotice={showNotice}
                onError={handleError}
                onUnauthorized={handleUnauthorized}
              />
            )}

            {activeSection === "revisions" && (
              <RevisionHistoryPanel
                mfaEnrolled={mfaEnrolled}
                onRestored={() => loadDashboardData({ silent: true })}
                onNavigate={requestSectionChange}
                onNotice={showNotice}
                onError={handleError}
                onUnauthorized={handleUnauthorized}
              />
            )}

            {activeSection === "projects" && (
              <ProjectManager
                projects={projects}
                onChanged={(text) => {
                  void handleDataChanged(text);
                }}
                onUnauthorized={handleUnauthorized}
                onError={handleError}
              />
            )}

            {activeSection === "achievements" && (
              <AchievementManager
                achievements={achievements}
                onChanged={(text) => {
                  void handleDataChanged(text);
                }}
                onUnauthorized={handleUnauthorized}
                onError={handleError}
              />
            )}

            {activeSection === "resume" && (
              <ResumeManager
                onResumeChange={setResume}
                mfaEnrolled={mfaEnrolled}
                onNavigateSecurity={() => requestSectionChange("security")}
              />
            )}

            {activeSection === "messages" && (
              <MessageManager
                messages={messages}
                onChanged={(text) => {
                  void handleDataChanged(text);
                }}
                onUnauthorized={handleUnauthorized}
                onError={handleError}
              />
            )}

            {activeSection === "security" && (
              <SecurityCenter
                security={security}
                onRefresh={() => loadDashboardData({ silent: true })}
                onNotice={showNotice}
                onError={handleError}
                onUnauthorized={handleUnauthorized}
              />
            )}

            {activeSection === "activity" && (
              <ActivityHistory
                onUnauthorized={handleUnauthorized}
                onError={handleError}
              />
            )}
          </>
        )}
      </main>

      <ConfirmDialog
        open={pendingSection !== null}
        title="Unsaved CMS Draft Edits"
        description="You have unsaved edits in the current editor. Leaving this section now will discard those local changes."
        note="Save your draft first if you want to keep these edits."
        confirmLabel="Discard Edits & Switch"
        cancelLabel="Stay Here"
        variant="danger"
        onConfirm={() => {
          if (pendingSection) {
            setHasUnsavedChanges(false);
            setActiveSection(pendingSection);
          }
          setPendingSection(null);
        }}
        onCancel={() => setPendingSection(null)}
      />
    </div>
  );
}
