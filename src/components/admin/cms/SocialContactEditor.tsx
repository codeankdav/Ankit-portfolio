"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ExternalLink, Lock, Plus, Trash2 } from "lucide-react";
import ReauthDialog from "@/components/admin/ReauthDialog";
import styles from "@/components/admin/adminStyles";
import type { AdminSection } from "@/components/admin/types";
import { APPROVED_SOCIAL_HOSTS } from "@/lib/cms-identity";
import CmsStatusBar from "./CmsStatusBar";
import { CmsClientRequestError, cmsFetchJson } from "./cmsClientHelpers";
import {
  UNSAFE_MARKUP_CLIENT_REGEX,
  type AdminCmsProfileState,
  type CmsExtraSocialLink,
} from "./CmsTypes";

interface SocialContactEditorProps {
  profile: AdminCmsProfileState | null;
  mfaEnrolled: boolean;
  onProfileUpdated: (next: AdminCmsProfileState) => void;
  onDirtyChange: (dirty: boolean) => void;
  onNavigate: (section: AdminSection) => void;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
  onUnauthorized: () => void;
}

interface SocialFormState {
  publicEmail: string;
  githubUrl: string;
  githubHandle: string;
  linkedinUrl: string;
  availabilityStatus: string;
  contactDescription: string;
  extraSocialLinks: CmsExtraSocialLink[];
}

function toSocialForm(state: AdminCmsProfileState): SocialFormState {
  return {
    publicEmail: state.draft.publicEmail ?? "",
    githubUrl: state.draft.githubUrl ?? "",
    githubHandle: state.draft.githubHandle ?? "",
    linkedinUrl: state.draft.linkedinUrl ?? "",
    availabilityStatus: state.draft.availabilityStatus,
    contactDescription: state.draft.contactDescription,
    extraSocialLinks: state.draft.extraSocialLinks.map((l) => ({ ...l })),
  };
}

function isValidHttpsDomainUrl(
  raw: string,
  requiredHosts?: readonly string[]
): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return "Must be a valid https:// web URL.";
  }
  if (parsed.protocol !== "https:") {
    return "Only secure https:// URLs are allowed.";
  }
  if (parsed.username || parsed.password) {
    return "URLs must not embed credentials.";
  }
  const host = parsed.hostname.toLowerCase();
  if (requiredHosts && !requiredHosts.includes(host)) {
    return `Host "${host}" is not allowed here (${requiredHosts.join(", ")}).`;
  }
  return null;
}

function getSafePreviewHref(raw: string, hosts?: readonly string[]): string | null {
  if (!raw.trim()) return null;
  if (isValidHttpsDomainUrl(raw, hosts)) return null;
  return raw.trim();
}

export default function SocialContactEditor({
  profile,
  mfaEnrolled,
  onProfileUpdated,
  onDirtyChange,
  onNavigate,
  onNotice,
  onError,
  onUnauthorized,
}: SocialContactEditorProps) {
  const [form, setForm] = useState<SocialFormState | null>(() =>
    profile ? toSocialForm(profile) : null
  );
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [conflictNotice, setConflictNotice] = useState<string | null>(null);
  const [reauthOpen, setReauthOpen] = useState(false);

  const serverKey = profile ? JSON.stringify(toSocialForm(profile)) : "";

  const isDirty = useMemo(() => {
    if (!profile || !form) return false;
    return JSON.stringify(form) !== serverKey;
  }, [profile, form, serverKey]);

  useEffect(() => {
    onDirtyChange(isDirty);
    return () => onDirtyChange(false);
  }, [isDirty, onDirtyChange]);

  const errors = useMemo(() => {
    const out: Record<string, string> = {};
    if (!form) return out;

    const email = form.publicEmail.trim();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      out.publicEmail = "Enter a valid public email address or leave empty.";
    }

    const ghErr = isValidHttpsDomainUrl(form.githubUrl, ["github.com", "www.github.com"]);
    if (ghErr) out.githubUrl = ghErr;

    const liErr = isValidHttpsDomainUrl(form.linkedinUrl, [
      "linkedin.com",
      "www.linkedin.com",
    ]);
    if (liErr) out.linkedinUrl = liErr;

    if (form.availabilityStatus.trim().length < 2) {
      out.availabilityStatus = "Availability badge text requires at least 2 characters.";
    } else if (UNSAFE_MARKUP_CLIENT_REGEX.test(form.availabilityStatus)) {
      out.availabilityStatus = "Contains disallowed markup.";
    }

    if (form.contactDescription.trim().length < 10) {
      out.contactDescription = "Contact description requires at least 10 characters.";
    } else if (UNSAFE_MARKUP_CLIENT_REGEX.test(form.contactDescription)) {
      out.contactDescription = "Contains disallowed markup.";
    }

    form.extraSocialLinks.forEach((link, idx) => {
      if (link.label.trim().length < 2 || link.label.trim().length > 32) {
        out[`extra_label_${idx}`] = "Label must be 2–32 characters.";
      } else if (UNSAFE_MARKUP_CLIENT_REGEX.test(link.label)) {
        out[`extra_label_${idx}`] = "Contains disallowed markup.";
      }
      const urlErr = isValidHttpsDomainUrl(link.url, APPROVED_SOCIAL_HOSTS);
      if (!link.url.trim()) {
        out[`extra_url_${idx}`] = "Enter an approved https:// social link.";
      } else if (urlErr) {
        out[`extra_url_${idx}`] = urlErr;
      }
    });

    return out;
  }, [form]);

  if (!profile || !form) {
    return (
      <div className={styles.panel}>
        <p className={styles.panelSub}>CMS social profile record is not initialized.</p>
      </div>
    );
  }

  const hasErrors = Object.keys(errors).length > 0;

  async function handleSaveDraft() {
    if (!profile || !form || saving || publishing) return;
    if (hasErrors) {
      onError("Resolve URL or email validation errors before saving.");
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
            publicEmail: form.publicEmail.trim() || null,
            githubUrl: form.githubUrl.trim() || null,
            githubHandle: form.githubHandle.trim() || null,
            linkedinUrl: form.linkedinUrl.trim() || null,
            availabilityStatus: form.availabilityStatus.trim(),
            contactDescription: form.contactDescription.trim(),
            extraSocialLinks: form.extraSocialLinks.map((l) => ({
              label: l.label.trim(),
              url: l.url.trim(),
            })),
          },
        }
      );

      onProfileUpdated(payload.profile);
      onNotice(
        `Saved social & contact draft (draft v${payload.profile.draftVersion}). Confirm with 2FA step-up to publish.`
      );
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
      onError(err instanceof Error ? err.message : "Failed to save contact draft.");
    } finally {
      setSaving(false);
    }
  }

  async function handlePublish(grantToken: string) {
    if (!profile) return;
    setReauthOpen(false);
    setPublishing(true);

    try {
      const res = await cmsFetchJson<{ profile: AdminCmsProfileState }>(
        "/api/admin/cms/profile/publish",
        {
          method: "POST",
          stepUpToken: grantToken,
          body: { expectedDraftVersion: profile.draftVersion },
        }
      );
      onProfileUpdated(res.profile);
      onNotice(`Published social & contact settings (live v${res.profile.publishedVersion}).`);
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

  async function reloadLatest(keepLocal: boolean) {
    try {
      const res = await cmsFetchJson<{ profile: AdminCmsProfileState | null }>(
        "/api/admin/cms/profile"
      );
      if (res.profile) {
        onProfileUpdated(res.profile);
        if (!keepLocal) setForm(toSocialForm(res.profile));
        setConflictNotice(null);
      }
    } catch {
      onError("Unable to reload latest contact draft.");
    }
  }

  const safeGithubPreview = getSafePreviewHref(form.githubUrl, [
    "github.com",
    "www.github.com",
  ]);
  const safeLinkedinPreview = getSafePreviewHref(form.linkedinUrl, [
    "linkedin.com",
    "www.linkedin.com",
  ]);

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
        publishLabel="Publish Contact Links"
        onDiscardLocal={() => {
          setForm(toSocialForm(profile));
          setConflictNotice(null);
        }}
        onSaveDraft={() => void handleSaveDraft()}
        onPreviewDraft={() => onNavigate("preview")}
        onPublish={() => setReauthOpen(true)}
      />

      {conflictNotice && (
        <div className={styles.bannerWarning} role="alert">
          <span style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
            <AlertTriangle size={16} />
            {conflictNotice}
          </span>
          <div style={{ display: "flex", gap: "8px" }}>
            <button
              type="button"
              className={styles.btnSecondary}
              onClick={() => void reloadLatest(true)}
            >
              Rebase Version
            </button>
            <button
              type="button"
              className={styles.btnSecondary}
              onClick={() => void reloadLatest(false)}
            >
              Reload Server Draft
            </button>
          </div>
        </div>
      )}

      <section className={styles.protectedCard}>
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <Lock size={15} style={{ color: "#38bdf8" }} />
          <strong style={{ fontSize: "13.5px" }}>
            Private Delivery &amp; Credentials Boundary
          </strong>
        </div>
        <p style={{ margin: 0, fontSize: "12.5px", color: "#94a3b8", lineHeight: 1.55 }}>
          Only public contact channels are managed here. <code>ADMIN_EMAIL</code>, <code>ADMIN_PASSWORD</code>, <code>CONTACT_EMAIL</code> notification recipients, <code>RESEND_API_KEY</code>, and storage/database credentials are never exposed or editable in CMS APIs or UI.
        </p>
      </section>

      <div className={styles.overviewGrid}>
        <section className={styles.panel}>
          <div className={styles.panelHeader}>
            <div>
              <h2 className={styles.panelTitle}>Public Channels &amp; Availability Copy</h2>
              <p className={styles.panelSub}>
                HTTPS-only validation rejects <code>javascript:</code>, <code>data:</code>, <code>file:</code>, and untrusted hosts.
              </p>
            </div>
          </div>

          <div className={styles.formStack}>
            <div className={styles.field}>
              <label htmlFor="social-public-email" className={styles.fieldLabel}>
                Public Contact Email (Optional)
              </label>
              <input
                id="social-public-email"
                type="email"
                className={styles.input}
                value={form.publicEmail}
                placeholder="Leave blank to route CTAs cleanly to Contact form"
                maxLength={120}
                onChange={(e) => setForm({ ...form, publicEmail: e.target.value })}
              />
              {errors.publicEmail && (
                <span style={{ color: "#fca5a5", fontSize: "12px" }}>{errors.publicEmail}</span>
              )}
            </div>

            <div className={styles.formGrid2}>
              <div className={styles.field}>
                <label htmlFor="social-github-url" className={styles.fieldLabel}>
                  GitHub Profile URL
                </label>
                <input
                  id="social-github-url"
                  className={styles.input}
                  value={form.githubUrl}
                  placeholder="https://github.com/username"
                  maxLength={320}
                  onChange={(e) => setForm({ ...form, githubUrl: e.target.value })}
                />
                {errors.githubUrl && (
                  <span style={{ color: "#fca5a5", fontSize: "12px" }}>{errors.githubUrl}</span>
                )}
                {safeGithubPreview && (
                  <a
                    href={safeGithubPreview}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "5px",
                      color: "#38bdf8",
                      fontSize: "12px",
                      textDecoration: "none",
                    }}
                  >
                    <ExternalLink size={12} />
                    Verify GitHub Link
                  </a>
                )}
              </div>

              <div className={styles.field}>
                <label htmlFor="social-github-handle" className={styles.fieldLabel}>
                  GitHub Handle Label
                </label>
                <input
                  id="social-github-handle"
                  className={styles.input}
                  value={form.githubHandle}
                  placeholder="@handle"
                  maxLength={60}
                  onChange={(e) => setForm({ ...form, githubHandle: e.target.value })}
                />
              </div>
            </div>

            <div className={styles.field}>
              <label htmlFor="social-linkedin-url" className={styles.fieldLabel}>
                LinkedIn Profile URL (Optional)
              </label>
              <input
                id="social-linkedin-url"
                className={styles.input}
                value={form.linkedinUrl}
                placeholder="https://www.linkedin.com/in/..."
                maxLength={320}
                onChange={(e) => setForm({ ...form, linkedinUrl: e.target.value })}
              />
              {errors.linkedinUrl && (
                <span style={{ color: "#fca5a5", fontSize: "12px" }}>{errors.linkedinUrl}</span>
              )}
              {safeLinkedinPreview && (
                <a
                  href={safeLinkedinPreview}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "5px",
                    color: "#38bdf8",
                    fontSize: "12px",
                    textDecoration: "none",
                  }}
                >
                  <ExternalLink size={12} />
                  Verify LinkedIn Link
                </a>
              )}
            </div>

            <div className={styles.field}>
              <label htmlFor="social-availability-text" className={styles.fieldLabel}>
                Contact Availability Signal Text
              </label>
              <input
                id="social-availability-text"
                className={styles.input}
                value={form.availabilityStatus}
                maxLength={100}
                onChange={(e) => setForm({ ...form, availabilityStatus: e.target.value })}
              />
              {errors.availabilityStatus && (
                <span style={{ color: "#fca5a5", fontSize: "12px" }}>
                  {errors.availabilityStatus}
                </span>
              )}
            </div>

            <div className={styles.field}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <label htmlFor="social-contact-desc" className={styles.fieldLabel}>
                  Contact Section Editorial Note
                </label>
                <span className={styles.charCounter}>{form.contactDescription.length}/300</span>
              </div>
              <textarea
                id="social-contact-desc"
                className={styles.textarea}
                value={form.contactDescription}
                maxLength={300}
                style={{ minHeight: "88px" }}
                onChange={(e) => setForm({ ...form, contactDescription: e.target.value })}
              />
              {errors.contactDescription && (
                <span style={{ color: "#fca5a5", fontSize: "12px" }}>
                  {errors.contactDescription}
                </span>
              )}
            </div>
          </div>
        </section>

        <section className={styles.panel}>
          <div className={styles.panelHeader}>
            <div>
              <h2 className={styles.panelTitle}>Approved Additional Social Profiles</h2>
              <p className={styles.panelSub}>
                Maximum 4 profiles ({form.extraSocialLinks.length}/4). Only approved developer &amp; social HTTPS hosts accepted.
              </p>
            </div>
            <button
              type="button"
              className={styles.btnSecondary}
              disabled={form.extraSocialLinks.length >= 4}
              onClick={() =>
                setForm({
                  ...form,
                  extraSocialLinks: [
                    ...form.extraSocialLinks,
                    { label: "LeetCode", url: "" },
                  ],
                })
              }
            >
              <Plus size={14} />
              Add Profile
            </button>
          </div>

          {form.extraSocialLinks.length === 0 ? (
            <div className={styles.emptyState}>
              No additional social profiles configured. Approved domains include {APPROVED_SOCIAL_HOSTS.slice(0, 6).join(", ")}, and others.
            </div>
          ) : (
            <div className={styles.formStack}>
              {form.extraSocialLinks.map((link, idx) => {
                const safeHref = getSafePreviewHref(link.url, APPROVED_SOCIAL_HOSTS);
                return (
                  <div key={idx} className={styles.diffBox}>
                    <div className={styles.formGrid2}>
                      <div className={styles.field}>
                        <label htmlFor={`extra-label-${idx}`} className={styles.fieldLabel}>
                          Platform Label
                        </label>
                        <input
                          id={`extra-label-${idx}`}
                          className={styles.input}
                          value={link.label}
                          maxLength={32}
                          onChange={(e) => {
                            const next = [...form.extraSocialLinks];
                            next[idx] = { ...next[idx], label: e.target.value };
                            setForm({ ...form, extraSocialLinks: next });
                          }}
                        />
                        {errors[`extra_label_${idx}`] && (
                          <span style={{ color: "#fca5a5", fontSize: "12px" }}>
                            {errors[`extra_label_${idx}`]}
                          </span>
                        )}
                      </div>

                      <div className={styles.field}>
                        <label htmlFor={`extra-url-${idx}`} className={styles.fieldLabel}>
                          HTTPS URL
                        </label>
                        <input
                          id={`extra-url-${idx}`}
                          className={styles.input}
                          value={link.url}
                          placeholder="https://leetcode.com/..."
                          maxLength={320}
                          onChange={(e) => {
                            const next = [...form.extraSocialLinks];
                            next[idx] = { ...next[idx], url: e.target.value };
                            setForm({ ...form, extraSocialLinks: next });
                          }}
                        />
                        {errors[`extra_url_${idx}`] && (
                          <span style={{ color: "#fca5a5", fontSize: "12px" }}>
                            {errors[`extra_url_${idx}`]}
                          </span>
                        )}
                      </div>
                    </div>

                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
                      {safeHref ? (
                        <a
                          href={safeHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{ display: "inline-flex", alignItems: "center", gap: "5px", color: "#38bdf8", fontSize: "12px", textDecoration: "none" }}
                        >
                          <ExternalLink size={12} />
                          Preview Link
                        </a>
                      ) : (
                        <span className={styles.fieldHelp}>Enter approved HTTPS URL to enable preview</span>
                      )}

                      <button
                        type="button"
                        className={styles.iconBtnDanger}
                        aria-label={`Remove social link ${link.label || idx + 1}`}
                        onClick={() =>
                          setForm({
                            ...form,
                            extraSocialLinks: form.extraSocialLinks.filter((_, i) => i !== idx),
                          })
                        }
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      <ReauthDialog
        open={reauthOpen}
        action="CMS_PROFILE_PUBLISH"
        title="Publish Social & Contact Changes"
        description="Publishing changes to public email or social profile links requires fresh password and 2FA confirmation."
        onCancel={() => setReauthOpen(false)}
        onGranted={handlePublish}
        onUnauthorized={onUnauthorized}
      />
    </div>
  );
}
