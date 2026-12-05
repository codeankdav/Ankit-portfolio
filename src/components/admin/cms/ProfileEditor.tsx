"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, LockKeyhole, ShieldCheck, Trash2 } from "lucide-react";
import MediaUploader from "@/components/admin/MediaUploader";
import ReauthDialog from "@/components/admin/ReauthDialog";
import styles from "@/components/admin/adminStyles";
import type { AdminSection } from "@/components/admin/types";
import CmsStatusBar from "./CmsStatusBar";
import { CmsClientRequestError, cmsFetchJson } from "./cmsClientHelpers";
import {
  UNSAFE_MARKUP_CLIENT_REGEX,
  type AdminCmsProfileState,
} from "./CmsTypes";

interface ProfileEditorProps {
  profile: AdminCmsProfileState | null;
  mfaEnrolled: boolean;
  onProfileUpdated: (next: AdminCmsProfileState) => void;
  onDirtyChange: (dirty: boolean) => void;
  onNavigate: (section: AdminSection) => void;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
  onUnauthorized: () => void;
}

interface ProfileFormValues {
  designation: string;
  aboutSubtitle: string;
  manifestoIntro: string;
  biography: string;
  location: string;
  focusArea: string;
  availabilityStatus: string;
  availableForWork: boolean;
  profilePhotoRef: string | null;
}

function toFormValues(state: AdminCmsProfileState): ProfileFormValues {
  return {
    designation: state.draft.designation,
    aboutSubtitle: state.draft.aboutSubtitle,
    manifestoIntro: state.draft.manifestoIntro,
    biography: state.draft.biography,
    location: state.draft.location,
    focusArea: state.draft.focusArea,
    availabilityStatus: state.draft.availabilityStatus,
    availableForWork: state.draft.availableForWork,
    profilePhotoRef: state.draft.profilePhotoRef,
  };
}

export default function ProfileEditor({
  profile,
  mfaEnrolled,
  onProfileUpdated,
  onDirtyChange,
  onNavigate,
  onNotice,
  onError,
  onUnauthorized,
}: ProfileEditorProps) {
  const [form, setForm] = useState<ProfileFormValues | null>(() =>
    profile ? toFormValues(profile) : null
  );
  const [draftPhotoPreviewUrl, setDraftPhotoPreviewUrl] = useState<string | null>(
    profile?.draft.profilePhotoPreviewUrl ?? null
  );
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [conflictNotice, setConflictNotice] = useState<string | null>(null);
  const [reauthAction, setReauthAction] = useState<
    "CMS_PROFILE_PUBLISH" | "CMS_UNPUBLISH" | null
  >(null);

  const serverSnapshotKey = profile
    ? JSON.stringify(toFormValues(profile))
    : "";

  const isDirty = useMemo(() => {
    if (!profile || !form) return false;
    return JSON.stringify(form) !== serverSnapshotKey;
  }, [profile, form, serverSnapshotKey]);

  useEffect(() => {
    onDirtyChange(isDirty);
    return () => onDirtyChange(false);
  }, [isDirty, onDirtyChange]);

  const fieldErrors = useMemo(() => {
    const errs: Record<string, string> = {};
    if (!form) return errs;

    const checkPlain = (key: string, val: string, min: number, max: number, label: string) => {
      const t = val.trim();
      if (t.length < min) errs[key] = `${label} requires at least ${min} characters.`;
      else if (t.length > max) errs[key] = `${label} exceeds ${max} characters.`;
      else if (UNSAFE_MARKUP_CLIENT_REGEX.test(t)) {
        errs[key] = `${label} contains disallowed HTML or script content.`;
      }
    };

    checkPlain("designation", form.designation, 2, 80, "Professional title");
    checkPlain("aboutSubtitle", form.aboutSubtitle, 4, 160, "About subtitle");
    checkPlain("manifestoIntro", form.manifestoIntro, 8, 280, "Manifesto intro");
    checkPlain("biography", form.biography, 10, 1200, "Biography");
    checkPlain("location", form.location, 2, 80, "Location");
    checkPlain("focusArea", form.focusArea, 2, 80, "Professional focus");
    checkPlain("availabilityStatus", form.availabilityStatus, 2, 100, "Availability status");

    return errs;
  }, [form]);

  if (!profile || !form) {
    return (
      <div className={styles.panel}>
        <p className={styles.panelSub}>
          CMS profile record is not initialized yet. Run the static backfill script on this isolated database.
        </p>
      </div>
    );
  }

  const hasValidationErrors = Object.keys(fieldErrors).length > 0;

  async function handleSaveDraft() {
    if (!profile || !form || saving || publishing) return;
    if (hasValidationErrors) {
      onError("Resolve inline validation errors before saving draft.");
      return;
    }

    setSaving(true);
    setConflictNotice(null);

    try {
      const payload = await cmsFetchJson<{ profile: AdminCmsProfileState }>(
        "/api/admin/cms/profile",
        {
          method: "PATCH",
          body: {
            expectedDraftVersion: profile.draftVersion,
            ...form,
          },
        }
      );

      onProfileUpdated(payload.profile);
      setDraftPhotoPreviewUrl(payload.profile.draft.profilePhotoPreviewUrl);
      onNotice(`Saved profile draft (draft v${payload.profile.draftVersion}). Live site unchanged until published.`);
    } catch (err) {
      if (err instanceof CmsClientRequestError) {
        if (err.details.kind === "unauthorized") {
          onUnauthorized();
          return;
        }
        if (err.details.kind === "conflict") {
          setConflictNotice(err.details.message);
          return;
        }
        onError(err.details.message);
        return;
      }
      onError(err instanceof Error ? err.message : "Failed to save draft.");
    } finally {
      setSaving(false);
    }
  }

  async function reloadLatestFromServer(keepLocalEdits = false) {
    try {
      const data = await cmsFetchJson<{ profile: AdminCmsProfileState | null }>(
        "/api/admin/cms/profile"
      );
      if (data.profile) {
        onProfileUpdated(data.profile);
        if (!keepLocalEdits) {
          setForm(toFormValues(data.profile));
          setDraftPhotoPreviewUrl(data.profile.draft.profilePhotoPreviewUrl);
        }
        setConflictNotice(null);
        onNotice("Reloaded latest server draft state.");
      }
    } catch (err) {
      if (err instanceof CmsClientRequestError && err.details.kind === "unauthorized") {
        onUnauthorized();
        return;
      }
      onError("Unable to reload latest server draft.");
    }
  }

  async function handleGrantedAction(grantToken: string) {
    if (!profile || !reauthAction) return;
    const action = reauthAction;
    setReauthAction(null);
    setPublishing(true);
    setConflictNotice(null);

    try {
      if (action === "CMS_PROFILE_PUBLISH") {
        const res = await cmsFetchJson<{ profile: AdminCmsProfileState }>(
          "/api/admin/cms/profile/publish",
          {
            method: "POST",
            stepUpToken: grantToken,
            body: { expectedDraftVersion: profile.draftVersion },
          }
        );
        onProfileUpdated(res.profile);
        onNotice(`Published profile snapshot (live v${res.profile.publishedVersion}).`);
      } else {
        await cmsFetchJson<{ success: boolean }>("/api/admin/cms/unpublish", {
          method: "POST",
          stepUpToken: grantToken,
          body: { target: "profile" },
        });
        await reloadLatestFromServer(true);
        onNotice("Unpublished public profile cleanly while preserving active draft.");
      }
    } catch (err) {
      if (err instanceof CmsClientRequestError) {
        if (err.details.kind === "unauthorized") {
          onUnauthorized();
          return;
        }
        if (err.details.kind === "conflict") {
          setConflictNotice(err.details.message);
          return;
        }
        onError(err.details.message);
        return;
      }
      onError(err instanceof Error ? err.message : "Publication failed.");
    } finally {
      setPublishing(false);
    }
  }

  function renderPublishedReference(label: string, value: string | boolean | null | undefined) {
    const display =
      typeof value === "boolean"
        ? value
          ? "Available"
          : "Unavailable"
        : value || "—";
    return (
      <span className={styles.fieldHelp}>
        Published ({label}): <strong style={{ color: "#cbd5e1" }}>{display}</strong>
      </span>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
      <CmsStatusBar
        draftVersion={profile.draftVersion}
        publishedVersion={profile.publishedVersion}
        isPublished={profile.isPublished}
        hasUnpublishedChanges={profile.hasUnpublishedChanges}
        hasLocalDirty={isDirty}
        publishedAt={profile.publishedAt}
        saving={saving}
        publishing={publishing}
        mfaEnrolled={mfaEnrolled}
        publishLabel="Publish Profile"
        onDiscardLocal={() => {
          setForm(toFormValues(profile));
          setDraftPhotoPreviewUrl(profile.draft.profilePhotoPreviewUrl);
          setConflictNotice(null);
        }}
        onSaveDraft={() => void handleSaveDraft()}
        onPreviewDraft={() => onNavigate("preview")}
        onPublish={() => setReauthAction("CMS_PROFILE_PUBLISH")}
        onUnpublish={() => setReauthAction("CMS_UNPUBLISH")}
      />

      {conflictNotice && (
        <div className={styles.bannerWarning} role="alert">
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <AlertTriangle size={16} />
            <span>{conflictNotice}</span>
          </div>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button
              type="button"
              className={styles.btnSecondary}
              onClick={() => void reloadLatestFromServer(true)}
            >
              Rebase Version (Keep My Edits)
            </button>
            <button
              type="button"
              className={styles.btnSecondary}
              onClick={() => void reloadLatestFromServer(false)}
            >
              Load Server Draft (Discard Mine)
            </button>
          </div>
        </div>
      )}

      {/* Read-Only Server-Protected Identity */}
      <section className={styles.protectedCard} aria-label="Protected Owner Identity">
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <LockKeyhole size={16} style={{ color: "#38bdf8" }} aria-hidden="true" />
            <strong style={{ fontSize: "14px", color: "#f8fafc" }}>
              Protected Owner Identity (Server-Controlled Read-Only)
            </strong>
          </div>
          <span className={`${styles.statusBadge} ${styles.statusFeatured}`}>
            Immutable via UI &amp; API
          </span>
        </div>

        <div className={styles.formGrid3}>
          <div className={styles.diffBox}>
            <span className={styles.fieldHelp}>Portfolio Owner Full Name</span>
            <strong data-protected-owner="true" style={{ fontSize: "14px", color: "#f8fafc" }}>
              {profile.protectedIdentity.ownerName}
            </strong>
          </div>
          <div className={styles.diffBox}>
            <span className={styles.fieldHelp}>Protected Brand Monogram</span>
            <strong style={{ fontSize: "14px", color: "#38bdf8" }}>
              {profile.protectedIdentity.brandMark} ({profile.protectedIdentity.brandCode})
            </strong>
          </div>
          <div className={styles.diffBox}>
            <span className={styles.fieldHelp}>Attribution &amp; Auth Identity</span>
            <span style={{ fontSize: "12.5px", color: "#cbd5e1" }}>
              {profile.protectedIdentity.creatorCredit}
            </span>
          </div>
        </div>
      </section>

      <div className={styles.overviewGrid}>
        {/* Profile Details Form */}
        <section className={styles.panel}>
          <div className={styles.panelHeader}>
            <div>
              <h2 className={styles.panelTitle}>Identity Copy &amp; Biography</h2>
              <p className={styles.panelSub}>
                Draft changes update the staged draft only. Publish with 2FA step-up to go live.
              </p>
            </div>
          </div>

          <div className={styles.formStack}>
            <div className={styles.formGrid2}>
              <div className={styles.field}>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <label htmlFor="profile-designation" className={styles.fieldLabel}>
                    Professional Title
                  </label>
                  <span className={styles.charCounter}>{form.designation.length}/80</span>
                </div>
                <input
                  id="profile-designation"
                  className={styles.input}
                  value={form.designation}
                  maxLength={80}
                  onChange={(e) => setForm({ ...form, designation: e.target.value })}
                />
                {fieldErrors.designation && (
                  <span style={{ color: "#fca5a5", fontSize: "12px" }}>{fieldErrors.designation}</span>
                )}
                {renderPublishedReference("Title", profile.published?.designation)}
              </div>

              <div className={styles.field}>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <label htmlFor="profile-location" className={styles.fieldLabel}>
                    Location
                  </label>
                  <span className={styles.charCounter}>{form.location.length}/80</span>
                </div>
                <input
                  id="profile-location"
                  className={styles.input}
                  value={form.location}
                  maxLength={80}
                  onChange={(e) => setForm({ ...form, location: e.target.value })}
                />
                {fieldErrors.location && (
                  <span style={{ color: "#fca5a5", fontSize: "12px" }}>{fieldErrors.location}</span>
                )}
                {renderPublishedReference("Location", profile.published?.location)}
              </div>
            </div>

            <div className={styles.formGrid2}>
              <div className={styles.field}>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <label htmlFor="profile-focus" className={styles.fieldLabel}>
                    Professional Focus
                  </label>
                  <span className={styles.charCounter}>{form.focusArea.length}/80</span>
                </div>
                <input
                  id="profile-focus"
                  className={styles.input}
                  value={form.focusArea}
                  maxLength={80}
                  onChange={(e) => setForm({ ...form, focusArea: e.target.value })}
                />
                {fieldErrors.focusArea && (
                  <span style={{ color: "#fca5a5", fontSize: "12px" }}>{fieldErrors.focusArea}</span>
                )}
                {renderPublishedReference("Focus", profile.published?.focusArea)}
              </div>

              <div className={styles.field}>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <label htmlFor="profile-availability" className={styles.fieldLabel}>
                    Availability Badge Text
                  </label>
                  <span className={styles.charCounter}>
                    {form.availabilityStatus.length}/100
                  </span>
                </div>
                <input
                  id="profile-availability"
                  className={styles.input}
                  value={form.availabilityStatus}
                  maxLength={100}
                  onChange={(e) =>
                    setForm({ ...form, availabilityStatus: e.target.value })
                  }
                />
                {fieldErrors.availabilityStatus && (
                  <span style={{ color: "#fca5a5", fontSize: "12px" }}>
                    {fieldErrors.availabilityStatus}
                  </span>
                )}
                {renderPublishedReference("Badge", profile.published?.availabilityStatus)}
              </div>
            </div>

            <div className={styles.checkboxRow}>
              <label className={styles.checkboxLabel}>
                <input
                  type="checkbox"
                  checked={form.availableForWork}
                  onChange={(e) =>
                    setForm({ ...form, availableForWork: e.target.checked })
                  }
                />
                <span>Open for Collaborations / Opportunities</span>
              </label>
            </div>

            <div className={styles.field}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <label htmlFor="profile-about-subtitle" className={styles.fieldLabel}>
                  About Section Subtitle
                </label>
                <span className={styles.charCounter}>{form.aboutSubtitle.length}/160</span>
              </div>
              <input
                id="profile-about-subtitle"
                className={styles.input}
                value={form.aboutSubtitle}
                maxLength={160}
                onChange={(e) => setForm({ ...form, aboutSubtitle: e.target.value })}
              />
              {fieldErrors.aboutSubtitle && (
                <span style={{ color: "#fca5a5", fontSize: "12px" }}>
                  {fieldErrors.aboutSubtitle}
                </span>
              )}
              {renderPublishedReference("Subtitle", profile.published?.aboutSubtitle)}
            </div>

            <div className={styles.field}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <label htmlFor="profile-manifesto" className={styles.fieldLabel}>
                  Manifesto Intro Statement
                </label>
                <span className={styles.charCounter}>{form.manifestoIntro.length}/280</span>
              </div>
              <textarea
                id="profile-manifesto"
                className={styles.textarea}
                value={form.manifestoIntro}
                maxLength={280}
                onChange={(e) => setForm({ ...form, manifestoIntro: e.target.value })}
                style={{ minHeight: "82px" }}
              />
              {fieldErrors.manifestoIntro && (
                <span style={{ color: "#fca5a5", fontSize: "12px" }}>
                  {fieldErrors.manifestoIntro}
                </span>
              )}
            </div>

            <div className={styles.field}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <label htmlFor="profile-bio" className={styles.fieldLabel}>
                  Primary Introduction / Biography
                </label>
                <span className={styles.charCounter}>{form.biography.length}/1200</span>
              </div>
              <textarea
                id="profile-bio"
                className={styles.textarea}
                value={form.biography}
                maxLength={1200}
                onChange={(e) => setForm({ ...form, biography: e.target.value })}
              />
              {fieldErrors.biography && (
                <span style={{ color: "#fca5a5", fontSize: "12px" }}>{fieldErrors.biography}</span>
              )}
              {renderPublishedReference("Biography", profile.published?.biography)}
            </div>
          </div>
        </section>

        {/* Private Profile Photograph Management */}
        <section className={styles.panel}>
          <div className={styles.panelHeader}>
            <div>
              <h2 className={styles.panelTitle}>Profile Photograph (Optional)</h2>
              <p className={styles.panelSub}>
                Stored in private Blob storage under <code>profiles/photos/</code>. Draft uploads never alter public output until published.
              </p>
            </div>
          </div>

          <div className={styles.diffGrid}>
            <div className={styles.diffBox}>
              <span className={styles.fieldLabel}>Draft Photo Preview</span>
              {form.profilePhotoRef && draftPhotoPreviewUrl ? (
                <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={draftPhotoPreviewUrl}
                    alt="Draft profile photograph preview"
                    style={{
                      width: "100%",
                      maxHeight: "200px",
                      objectFit: "contain",
                      borderRadius: "10px",
                      background: "#050811",
                      border: "1px solid rgba(148, 163, 184, 0.18)",
                    }}
                  />
                  <span style={{ fontSize: "11.5px", color: "#94a3b8", wordBreak: "break-all" }}>
                    {form.profilePhotoRef}
                  </span>
                  <button
                    type="button"
                    className={styles.btnSecondary}
                    onClick={() => {
                      setForm({ ...form, profilePhotoRef: null });
                      setDraftPhotoPreviewUrl(null);
                    }}
                    disabled={uploadingPhoto}
                  >
                    <Trash2 size={14} />
                    Remove Draft Photo
                  </button>
                </div>
              ) : (
                <div className={styles.emptyState} style={{ padding: "22px 12px" }}>
                  No photo selected in draft.
                </div>
              )}
            </div>

            <div className={styles.diffBox}>
              <span className={styles.fieldLabel}>Currently Published Photo</span>
              {profile.published?.hasProfilePhoto && profile.published.profilePhotoUrl ? (
                <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={profile.published.profilePhotoUrl}
                    alt="Published profile photograph"
                    style={{
                      width: "100%",
                      maxHeight: "200px",
                      objectFit: "contain",
                      borderRadius: "10px",
                      background: "#050811",
                      border: "1px solid rgba(56, 189, 248, 0.28)",
                    }}
                  />
                  <span style={{ fontSize: "11.5px", color: "#34d399" }}>
                    Publicly active via proxy (v{profile.publishedVersion})
                  </span>
                </div>
              ) : (
                <div className={styles.emptyState} style={{ padding: "22px 12px" }}>
                  No photograph currently published publicly.
                </div>
              )}
            </div>
          </div>

          <div style={{ marginTop: "6px" }}>
            <MediaUploader
              purpose="PROFILE_PHOTO"
              accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
              label={
                form.profilePhotoRef
                  ? "Upload Replacement Profile Photo to Draft"
                  : "Upload Profile Photo (PNG, JPEG, WebP)"
              }
              helperText="Maximum 4 MB. Binary header & MIME validated. Previous Blobs are preserved cleanly until retention cleanup."
              disabled={saving || publishing}
              onUnauthorized={onUnauthorized}
              onUploadingChange={setUploadingPhoto}
              onUploaded={(asset) => {
                setForm((prev) =>
                  prev ? { ...prev, profilePhotoRef: asset.pathname } : prev
                );
                setDraftPhotoPreviewUrl(asset.previewUrl);
                onNotice("Photo uploaded to private Blob storage. Click 'Save Draft' to attach it.");
              }}
            />
          </div>

          <div className={styles.bannerSuccess} style={{ marginTop: "8px", fontSize: "12.5px" }}>
            <ShieldCheck size={16} style={{ flexShrink: 0 }} />
            <span>
              Raw private Vercel Blob URLs are never returned by public endpoints. Public requests stream strictly from <code>/api/cms/profile/photo</code> after publication.
            </span>
          </div>
        </section>
      </div>

      <ReauthDialog
        open={reauthAction !== null}
        action={reauthAction ?? "CMS_PROFILE_PUBLISH"}
        resourceKey={reauthAction === "CMS_UNPUBLISH" ? "profile" : null}
        title={
          reauthAction === "CMS_UNPUBLISH"
            ? "Unpublish Public Profile"
            : "Publish Profile Changes"
        }
        description={
          reauthAction === "CMS_UNPUBLISH"
            ? "This removes your profile section from public API responses while keeping your saved draft intact."
            : "Publishing personal profile changes updates live public CMS endpoints immediately. Confirm your password and 2FA."
        }
        onCancel={() => setReauthAction(null)}
        onGranted={handleGrantedAction}
        onUnauthorized={onUnauthorized}
      />
    </div>
  );
}
