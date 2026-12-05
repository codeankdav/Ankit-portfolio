"use client";

import { useState } from "react";
import { RefreshCw, ShieldCheck, UploadCloud } from "lucide-react";
import ReauthDialog from "@/components/admin/ReauthDialog";
import styles from "@/components/admin/adminStyles";
import type { AdminSection } from "@/components/admin/types";
import { CmsClientRequestError, cmsFetchJson } from "./cmsClientHelpers";
import type { AdminCmsPreviewPayload } from "./CmsTypes";

interface DraftPreviewPanelProps {
  preview: AdminCmsPreviewPayload | null;
  mfaEnrolled: boolean;
  onRefreshAll: () => Promise<void>;
  onNavigate: (section: AdminSection) => void;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
  onUnauthorized: () => void;
}

interface DiffField {
  label: string;
  draftValue: string;
  publishedValue: string;
}

function renderValue(value: string | boolean | null | undefined): string {
  if (typeof value === "boolean") return value ? "Enabled" : "Disabled";
  if (value === null || value === undefined || value === "") return "—";
  return value;
}

export default function DraftPreviewPanel({
  preview,
  mfaEnrolled,
  onRefreshAll,
  onNavigate,
  onNotice,
  onError,
  onUnauthorized,
}: DraftPreviewPanelProps) {
  const [publishingCollections, setPublishingCollections] = useState(false);
  const [reauthAction, setReauthAction] = useState<
    "CMS_PROFILE_PUBLISH" | "CMS_SETTINGS_PUBLISH" | null
  >(null);

  if (!preview) {
    return (
      <div className={styles.panel}>
        <p className={styles.panelSub}>Loading Draft Preview snapshot...</p>
      </div>
    );
  }

  const profile = preview.profile;
  const settings = preview.settings;

  const profileDiffs: DiffField[] = profile
    ? [
        {
          label: "Designation",
          draftValue: profile.draft.designation,
          publishedValue: renderValue(profile.published?.designation),
        },
        {
          label: "Location",
          draftValue: profile.draft.location,
          publishedValue: renderValue(profile.published?.location),
        },
        {
          label: "Focus Area",
          draftValue: profile.draft.focusArea,
          publishedValue: renderValue(profile.published?.focusArea),
        },
        {
          label: "Availability Status",
          draftValue: `${profile.draft.availabilityStatus} (${profile.draft.availableForWork ? "Open" : "Paused"})`,
          publishedValue: profile.published
            ? `${profile.published.availabilityStatus} (${profile.published.availableForWork ? "Open" : "Paused"})`
            : "—",
        },
        {
          label: "Profile Photo",
          draftValue: profile.draft.profilePhotoRef || "None (using geometric mark)",
          publishedValue: profile.published?.hasProfilePhoto
            ? "Private Blob photo active"
            : "None",
        },
        {
          label: "Hero Headline",
          draftValue: `${profile.draft.heroHeadlineLine1} / ${profile.draft.heroHeadlineLine2}`,
          publishedValue: profile.published
            ? `${profile.published.heroHeadlineLine1} / ${profile.published.heroHeadlineLine2}`
            : "—",
        },
        {
          label: "Hero Intro & CTA",
          draftValue: `${profile.draft.heroIntro} -> [${profile.draft.heroCtaLabel} -> ${profile.draft.heroCtaHref}]`,
          publishedValue: profile.published
            ? `${profile.published.heroIntro} -> [${profile.published.heroCtaLabel} -> ${profile.published.heroCtaHref}]`
            : "—",
        },
        {
          label: "Manifesto Intro",
          draftValue: profile.draft.manifestoIntro,
          publishedValue: renderValue(profile.published?.manifestoIntro),
        },
        {
          label: "Public Email & Links",
          draftValue: `${renderValue(profile.draft.publicEmail)} · GitHub: ${renderValue(profile.draft.githubHandle)} · Extra links: ${profile.draft.extraSocialLinks.length}`,
          publishedValue: profile.published
            ? `${renderValue(profile.published.publicEmail)} · GitHub: ${renderValue(profile.published.githubHandle)} · Extra links: ${profile.published.extraSocialLinks.length}`
            : "—",
        },
      ]
    : [];

  const settingsDiffs: DiffField[] = settings
    ? [
        {
          label: "Theme & Accent Presets",
          draftValue: `${settings.draft.themePreset} · ${settings.draft.accentPreset}`,
          publishedValue: settings.published
            ? `${settings.published.themePreset} · ${settings.published.accentPreset}`
            : "—",
        },
        {
          label: "SEO Title",
          draftValue: settings.draft.seoTitle,
          publishedValue: renderValue(settings.published?.seoTitle),
        },
        {
          label: "SEO Description",
          draftValue: settings.draft.seoDescription,
          publishedValue: renderValue(settings.published?.seoDescription),
        },
        {
          label: "Visible Sections",
          draftValue: [
            settings.draft.showAbout ? "About" : null,
            settings.draft.showSkills ? "Skills" : null,
            settings.draft.showProjects ? "Projects" : null,
            settings.draft.showExperience ? "Experience" : null,
            settings.draft.showAchievements ? "Achievements" : null,
          ]
            .filter(Boolean)
            .join(", "),
          publishedValue: settings.published
            ? [
                settings.published.showAbout ? "About" : null,
                settings.published.showSkills ? "Skills" : null,
                settings.published.showProjects ? "Projects" : null,
                settings.published.showExperience ? "Experience" : null,
                settings.published.showAchievements ? "Achievements" : null,
              ]
                .filter(Boolean)
                .join(", ")
            : "—",
        },
      ]
    : [];

  const pendingSkillsCount = preview.skills.filter((c) => c.hasUnpublishedChanges).length;
  const pendingEduCount = preview.education.filter((e) => !e.isPublished).length;
  const pendingExpCount = preview.experience.filter((e) => !e.isPublished).length;

  const handlePublishCollections = async () => {
    setPublishingCollections(true);
    try {
      await cmsFetchJson("/api/admin/cms/publish", {
        method: "POST",
        body: { scope: "collections" },
      });
      await onRefreshAll();
      onNotice("Technical Arsenal, Education, and Experience published.");
    } catch (err) {
      if (err instanceof CmsClientRequestError && err.details.kind === "unauthorized") {
        onUnauthorized();
        return;
      }
      onError(err instanceof Error ? err.message : "Failed to publish collections.");
    } finally {
      setPublishingCollections(false);
    }
  };

  const handleStepUpGranted = async (stepUpToken: string) => {
    const action = reauthAction;
    setReauthAction(null);
    if (!action) return;
    try {
      if (action === "CMS_PROFILE_PUBLISH" && profile) {
        await cmsFetchJson("/api/admin/cms/profile/publish", {
          method: "POST",
          stepUpToken,
          body: { expectedDraftVersion: profile.draftVersion },
        });
        await onRefreshAll();
        onNotice("Profile, Homepage & Social Identity published.");
      } else if (action === "CMS_SETTINGS_PUBLISH" && settings) {
        await cmsFetchJson("/api/admin/cms/settings/publish", {
          method: "POST",
          stepUpToken,
          body: { expectedDraftVersion: settings.draftVersion },
        });
        await onRefreshAll();
        onNotice("Website Settings & SEO published.");
      }
    } catch (err) {
      if (err instanceof CmsClientRequestError && err.details.kind === "unauthorized") {
        onUnauthorized();
        return;
      }
      onError(err instanceof Error ? err.message : "Scoped publication failed.");
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
      <div className={styles.panel}>
        <div className={styles.panelHeader}>
          <div>
            <h2 className={styles.panelTitle}>Authenticated Draft Preview</h2>
            <p className={styles.panelSub}>
              Inspect Draft vs Published state sourced exclusively from{" "}
              <code>/api/admin/cms/preview</code>. Sensitive publish scopes require explicit 2FA reauthentication.
            </p>
          </div>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button
              type="button"
              className={styles.btnSecondary}
              onClick={() => void onRefreshAll()}
            >
              <RefreshCw size={14} />
              Refresh Preview
            </button>
          </div>
        </div>

        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: "10px",
            marginTop: "6px",
          }}
        >
          <button
            type="button"
            className={styles.btnPrimary}
            onClick={() => void handlePublishCollections()}
            disabled={publishingCollections}
          >
            <UploadCloud size={15} />
            {publishingCollections
              ? "Publishing Collections..."
              : "Publish Collections (Arsenal / Edu / Exp)"}
          </button>

          <button
            type="button"
            className={styles.btnSecondary}
            disabled={!profile || !mfaEnrolled}
            title={
              !mfaEnrolled
                ? "Enroll in Two-Factor Authentication first"
                : "Requires step-up reauthentication"
            }
            onClick={() => setReauthAction("CMS_PROFILE_PUBLISH")}
          >
            <ShieldCheck size={15} />
            Publish Profile, Homepage & Social
          </button>

          <button
            type="button"
            className={styles.btnSecondary}
            disabled={!settings || !mfaEnrolled}
            title={
              !mfaEnrolled
                ? "Enroll in Two-Factor Authentication first"
                : "Requires step-up reauthentication"
            }
            onClick={() => setReauthAction("CMS_SETTINGS_PUBLISH")}
          >
            <ShieldCheck size={15} />
            Publish Website Settings & SEO
          </button>
        </div>
      </div>

      <div className={styles.protectedCard} data-protected-owner="true">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "8px",
          }}
        >
          <div>
            <span className={styles.fieldLabel}>
              Protected Identity Anchor (Server Constant)
            </span>
            <div style={{ fontSize: "15px", fontWeight: 700, color: "#f8fafc" }}>
              {preview.protectedIdentity.ownerName} · {preview.protectedIdentity.brandMark} ·{" "}
              {preview.protectedIdentity.creatorCredit}
            </div>
          </div>
          <span className={`${styles.statusBadge} ${styles.statusRead}`}>
            Protected Constant
          </span>
        </div>
      </div>

      <section className={styles.panel}>
        <div className={styles.panelHeader}>
          <div>
            <h3 className={styles.panelTitle}>Identity, Homepage & Contact Diff</h3>
            <p className={styles.panelSub}>
              {profile?.hasUnpublishedChanges
                ? `Draft v${profile.draftVersion} differs from Published v${profile.publishedVersion}.`
                : `Synced with Published v${profile?.publishedVersion ?? 0}.`}
            </p>
          </div>
          <button
            type="button"
            className={styles.btnSecondary}
            onClick={() => onNavigate("profile")}
          >
            Edit Profile
          </button>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          {profileDiffs.map((row) => {
            const changed = row.draftValue !== row.publishedValue;
            return (
              <div key={row.label} className={styles.diffGrid}>
                <div className={styles.diffBox}>
                  <span className={styles.fieldLabel}>{row.label} — Published</span>
                  <div style={{ fontSize: "12.5px", color: "#cbd5e1", whiteSpace: "pre-wrap" }}>
                    {row.publishedValue}
                  </div>
                </div>
                <div
                  className={`${styles.diffBox} ${
                    changed ? styles.diffBoxChanged : ""
                  }`}
                >
                  <span className={styles.fieldLabel}>
                    {row.label} — Draft {changed ? "(Modified)" : "(Unchanged)"}
                  </span>
                  <div style={{ fontSize: "12.5px", color: "#f8fafc", whiteSpace: "pre-wrap" }}>
                    {row.draftValue}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className={styles.panel}>
        <div className={styles.panelHeader}>
          <div>
            <h3 className={styles.panelTitle}>Website Settings & SEO Diff</h3>
            <p className={styles.panelSub}>
              {settings?.hasUnpublishedChanges
                ? `Draft v${settings.draftVersion} has pending edits over Published v${settings.publishedVersion}.`
                : `Synced with Published v${settings?.publishedVersion ?? 0}.`}
            </p>
          </div>
          <button
            type="button"
            className={styles.btnSecondary}
            onClick={() => onNavigate("settings")}
          >
            Edit Settings
          </button>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          {settingsDiffs.map((row) => {
            const changed = row.draftValue !== row.publishedValue;
            return (
              <div key={row.label} className={styles.diffGrid}>
                <div className={styles.diffBox}>
                  <span className={styles.fieldLabel}>{row.label} — Published</span>
                  <div style={{ fontSize: "12.5px", color: "#cbd5e1" }}>
                    {row.publishedValue}
                  </div>
                </div>
                <div
                  className={`${styles.diffBox} ${
                    changed ? styles.diffBoxChanged : ""
                  }`}
                >
                  <span className={styles.fieldLabel}>
                    {row.label} — Draft {changed ? "(Modified)" : "(Unchanged)"}
                  </span>
                  <div style={{ fontSize: "12.5px", color: "#f8fafc" }}>
                    {row.draftValue}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className={styles.panel}>
        <div className={styles.panelHeader}>
          <div>
            <h3 className={styles.panelTitle}>Collections Draft State</h3>
            <p className={styles.panelSub}>
              Skills categories pending changes: {pendingSkillsCount} · Education items pending:{" "}
              {pendingEduCount} · Experience entries pending: {pendingExpCount}
            </p>
          </div>
          <div style={{ display: "flex", gap: "8px" }}>
            <button
              type="button"
              className={styles.btnSecondary}
              onClick={() => onNavigate("skills")}
            >
              Arsenal
            </button>
            <button
              type="button"
              className={styles.btnSecondary}
              onClick={() => onNavigate("education-experience")}
            >
              Education & Experience
            </button>
          </div>
        </div>

        <div className={styles.formGrid3}>
          <div className={styles.diffBox}>
            <span className={styles.fieldLabel}>Technical Arsenal</span>
            <div style={{ fontSize: "13px", color: "#f8fafc", marginTop: "4px" }}>
              {preview.skills.length} layers ·{" "}
              {preview.skills.reduce((sum, c) => sum + c.items.length, 0)} skills in draft
            </div>
          </div>
          <div className={styles.diffBox}>
            <span className={styles.fieldLabel}>Education</span>
            <div style={{ fontSize: "13px", color: "#f8fafc", marginTop: "4px" }}>
              {preview.education.length} draft entries (
              {preview.education.filter((e) => e.isPublished).length} published)
            </div>
          </div>
          <div className={styles.diffBox}>
            <span className={styles.fieldLabel}>Experience</span>
            <div style={{ fontSize: "13px", color: "#f8fafc", marginTop: "4px" }}>
              {preview.experience.length} draft entries (
              {preview.experience.filter((e) => e.isPublished).length} published)
            </div>
          </div>
        </div>
      </section>

      <ReauthDialog
        open={reauthAction !== null}
        action={reauthAction ?? "CMS_PROFILE_PUBLISH"}
        title={
          reauthAction === "CMS_SETTINGS_PUBLISH"
            ? "Authorize Website Settings & SEO Publication"
            : "Authorize Profile, Homepage & Social Publication"
        }
        description="Fresh password + 2FA confirmation ensures protected portfolio snapshots are published intentionally."
        allowRecoveryCode
        onCancel={() => setReauthAction(null)}
        onGranted={(token) => void handleStepUpGranted(token)}
        onUnauthorized={onUnauthorized}
      />
    </div>
  );
}
