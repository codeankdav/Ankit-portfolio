"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowRight } from "lucide-react";
import ReauthDialog from "@/components/admin/ReauthDialog";
import styles from "@/components/admin/adminStyles";
import type { AdminSection } from "@/components/admin/types";
import { APPROVED_INTERNAL_DESTINATIONS } from "@/lib/cms-identity";
import CmsStatusBar from "./CmsStatusBar";
import { CmsClientRequestError, cmsFetchJson } from "./cmsClientHelpers";
import {
  UNSAFE_MARKUP_CLIENT_REGEX,
  countPlainWords,
  type AdminCmsProfileState,
  type CmsInternalDestination,
  type CmsPillar,
} from "./CmsTypes";

interface HomepageEditorProps {
  profile: AdminCmsProfileState | null;
  mfaEnrolled: boolean;
  onProfileUpdated: (next: AdminCmsProfileState) => void;
  onDirtyChange: (dirty: boolean) => void;
  onNavigate: (section: AdminSection) => void;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
  onUnauthorized: () => void;
}

interface HomepageFormState {
  heroRoleTag: string;
  heroHeadlineLine1: string;
  heroHeadlineLine2: string;
  heroIntro: string;
  heroCtaLabel: string;
  heroCtaHref: CmsInternalDestination;
  heroBadgeText: string;
  pillars: CmsPillar[];
}

function toHomepageForm(state: AdminCmsProfileState): HomepageFormState {
  return {
    heroRoleTag: state.draft.heroRoleTag,
    heroHeadlineLine1: state.draft.heroHeadlineLine1,
    heroHeadlineLine2: state.draft.heroHeadlineLine2,
    heroIntro: state.draft.heroIntro,
    heroCtaLabel: state.draft.heroCtaLabel,
    heroCtaHref: state.draft.heroCtaHref,
    heroBadgeText: state.draft.heroBadgeText,
    pillars: state.draft.pillars.map((p) => ({ ...p })),
  };
}

export default function HomepageEditor({
  profile,
  mfaEnrolled,
  onProfileUpdated,
  onDirtyChange,
  onNavigate,
  onNotice,
  onError,
  onUnauthorized,
}: HomepageEditorProps) {
  const [form, setForm] = useState<HomepageFormState | null>(() =>
    profile ? toHomepageForm(profile) : null
  );
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [conflictNotice, setConflictNotice] = useState<string | null>(null);
  const [reauthOpen, setReauthOpen] = useState(false);

  const serverKey = profile ? JSON.stringify(toHomepageForm(profile)) : "";

  const isDirty = useMemo(() => {
    if (!profile || !form) return false;
    return JSON.stringify(form) !== serverKey;
  }, [profile, form, serverKey]);

  useEffect(() => {
    onDirtyChange(isDirty);
    return () => onDirtyChange(false);
  }, [isDirty, onDirtyChange]);

  const validationErrors = useMemo(() => {
    const errs: Record<string, string> = {};
    if (!form) return errs;

    const checkText = (key: string, val: string, min: number, max: number, label: string) => {
      const t = val.trim();
      if (t.length < min) errs[key] = `${label} requires at least ${min} characters.`;
      else if (t.length > max) errs[key] = `${label} cannot exceed ${max} characters.`;
      else if (UNSAFE_MARKUP_CLIENT_REGEX.test(t)) {
        errs[key] = `${label} contains disallowed markup or executable tokens.`;
      }
    };

    checkText("heroRoleTag", form.heroRoleTag, 2, 80, "Hero role label");
    checkText("heroHeadlineLine1", form.heroHeadlineLine1, 3, 48, "Headline line 1");
    const wc1 = countPlainWords(form.heroHeadlineLine1);
    if (!errs.heroHeadlineLine1 && (wc1 < 2 || wc1 > 6)) {
      errs.heroHeadlineLine1 = "Line 1 must contain 2 to 6 words for cinematic framing.";
    }

    checkText("heroHeadlineLine2", form.heroHeadlineLine2, 3, 36, "Headline line 2");
    const wc2 = countPlainWords(form.heroHeadlineLine2);
    if (!errs.heroHeadlineLine2 && (wc2 < 2 || wc2 > 4)) {
      errs.heroHeadlineLine2 = "Line 2 must contain 2 to 4 words for monumental framing.";
    }

    checkText("heroIntro", form.heroIntro, 8, 260, "Hero introduction");
    checkText("heroCtaLabel", form.heroCtaLabel, 2, 40, "CTA label");
    checkText("heroBadgeText", form.heroBadgeText, 2, 80, "Edition badge text");

    form.pillars.forEach((p, idx) => {
      checkText(`pillar_tag_${idx}`, p.tag, 2, 24, `Pillar ${idx + 1} tag`);
      checkText(`pillar_title_${idx}`, p.title, 2, 40, `Pillar ${idx + 1} title`);
      checkText(`pillar_text_${idx}`, p.text, 4, 180, `Pillar ${idx + 1} text`);
    });

    return errs;
  }, [form]);

  if (!profile || !form) {
    return (
      <div className={styles.panel}>
        <p className={styles.panelSub}>CMS homepage record is not initialized.</p>
      </div>
    );
  }

  const hasErrors = Object.keys(validationErrors).length > 0;

  async function handleSaveDraft() {
    if (!profile || !form || saving || publishing) return;
    if (hasErrors) {
      onError("Fix homepage validation errors before saving draft.");
      return;
    }

    setSaving(true);
    setConflictNotice(null);

    try {
      let currentProfile = profile;
      const serverForm = toHomepageForm(profile);

      const heroChanged =
        form.heroRoleTag !== serverForm.heroRoleTag ||
        form.heroHeadlineLine1 !== serverForm.heroHeadlineLine1 ||
        form.heroHeadlineLine2 !== serverForm.heroHeadlineLine2 ||
        form.heroIntro !== serverForm.heroIntro ||
        form.heroCtaLabel !== serverForm.heroCtaLabel ||
        form.heroCtaHref !== serverForm.heroCtaHref ||
        form.heroBadgeText !== serverForm.heroBadgeText;

      if (heroChanged) {
        const res = await cmsFetchJson<{ profile: AdminCmsProfileState }>(
          "/api/admin/cms/homepage",
          {
            method: "PATCH",
            body: {
              expectedDraftVersion: currentProfile.draftVersion,
              heroRoleTag: form.heroRoleTag,
              heroHeadlineLine1: form.heroHeadlineLine1,
              heroHeadlineLine2: form.heroHeadlineLine2,
              heroIntro: form.heroIntro,
              heroCtaLabel: form.heroCtaLabel,
              heroCtaHref: form.heroCtaHref,
              heroBadgeText: form.heroBadgeText,
            },
          }
        );
        currentProfile = res.profile;
      }

      const pillarsChanged =
        JSON.stringify(form.pillars) !== JSON.stringify(serverForm.pillars);
      if (pillarsChanged) {
        const res = await cmsFetchJson<{ profile: AdminCmsProfileState }>(
          "/api/admin/cms/profile",
          {
            method: "PATCH",
            body: {
              expectedDraftVersion: currentProfile.draftVersion,
              pillars: form.pillars,
            },
          }
        );
        currentProfile = res.profile;
      }

      onProfileUpdated(currentProfile);
      onNotice(`Saved homepage draft (draft v${currentProfile.draftVersion}).`);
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
      onError(err instanceof Error ? err.message : "Unable to save homepage draft.");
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
      onNotice(`Published homepage & profile changes (live v${res.profile.publishedVersion}).`);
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
      const data = await cmsFetchJson<{ profile: AdminCmsProfileState | null }>(
        "/api/admin/cms/profile"
      );
      if (data.profile) {
        onProfileUpdated(data.profile);
        if (!keepLocal) setForm(toHomepageForm(data.profile));
        setConflictNotice(null);
      }
    } catch {
      onError("Failed to reload latest homepage version.");
    }
  }

  const line1Words = countPlainWords(form.heroHeadlineLine1);
  const line2Words = countPlainWords(form.heroHeadlineLine2);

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
        publishLabel="Publish Homepage"
        onDiscardLocal={() => {
          setForm(toHomepageForm(profile));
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

      {/* Representative Non-WebGL Typography Preview */}
      <section className={styles.panel} aria-label="Representative Hero Typography Preview">
        <div className={styles.panelHeader}>
          <div>
            <h2 className={styles.panelTitle}>Representative Typography Preview</h2>
            <p className={styles.panelSub}>
              Representative layout framing only (non-WebGL preview; live Three.js triad &amp; GSAP motion choreography remain untouched).
            </p>
          </div>
          <span className={`${styles.statusBadge} ${styles.statusRead}`}>Non-WebGL Preview</span>
        </div>

        <div className={styles.heroPreviewStage}>
          <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "10px", fontSize: "12px", letterSpacing: "0.14em" }}>
            <span style={{ color: "#f8fafc", fontWeight: 700 }}>
              {profile.protectedIdentity.ownerNameUpper}
            </span>
            <span style={{ color: "#475569" }}>•</span>
            <span style={{ color: "#7dd3fc" }}>{form.heroRoleTag || "ROLE LABEL"}</span>
          </div>

          <div>
            <div style={{ fontSize: "clamp(18px, 2.5vw, 28px)", fontWeight: 700, color: "#cbd5e1", letterSpacing: "-0.02em" }}>
              {form.heroHeadlineLine1}
            </div>
            <div style={{ fontSize: "clamp(20px, 2.8vw, 32px)", fontWeight: 800, color: "#38bdf8", letterSpacing: "-0.02em", marginLeft: "clamp(0px, 3vw, 48px)" }}>
              {form.heroHeadlineLine2}
            </div>
          </div>

          <p style={{ margin: 0, fontSize: "13.5px", color: "#94a3b8", maxWidth: "60ch", lineHeight: 1.6 }}>
            I&apos;m {profile.protectedIdentity.ownerName} — {form.heroIntro}
          </p>

          <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "14px" }}>
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                padding: "8px 14px",
                borderRadius: "999px",
                border: "1px solid rgba(56, 189, 248, 0.45)",
                background: "rgba(14, 34, 66, 0.65)",
                fontSize: "12.5px",
                fontWeight: 600,
                color: "#f8fafc",
              }}
            >
              {form.heroCtaLabel} ({form.heroCtaHref})
              <ArrowRight size={13} />
            </span>
            <span style={{ fontSize: "11px", letterSpacing: "0.14em", color: "#64748b" }}>
              {form.heroBadgeText}
            </span>
          </div>
        </div>
      </section>

      <div className={styles.overviewGrid}>
        <section className={styles.panel}>
          <div className={styles.panelHeader}>
            <div>
              <h2 className={styles.panelTitle}>Hero Headlines &amp; Actions</h2>
              <p className={styles.panelSub}>
                Plain-text constraints preserve the two-tier GSAP word animation lines cleanly.
              </p>
            </div>
          </div>

          <div className={styles.formStack}>
            <div className={styles.field}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <label htmlFor="hero-line-1" className={styles.fieldLabel}>
                  Headline Line 1 (2–6 Words)
                </label>
                <span className={styles.charCounter}>
                  {line1Words} words · {form.heroHeadlineLine1.length}/48
                </span>
              </div>
              <input
                id="hero-line-1"
                className={styles.input}
                value={form.heroHeadlineLine1}
                maxLength={48}
                onChange={(e) => setForm({ ...form, heroHeadlineLine1: e.target.value })}
              />
              {validationErrors.heroHeadlineLine1 && (
                <span style={{ color: "#fca5a5", fontSize: "12px" }}>
                  {validationErrors.heroHeadlineLine1}
                </span>
              )}
            </div>

            <div className={styles.field}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <label htmlFor="hero-line-2" className={styles.fieldLabel}>
                  Headline Line 2 (2–4 Words)
                </label>
                <span className={styles.charCounter}>
                  {line2Words} words · {form.heroHeadlineLine2.length}/36
                </span>
              </div>
              <input
                id="hero-line-2"
                className={styles.input}
                value={form.heroHeadlineLine2}
                maxLength={36}
                onChange={(e) => setForm({ ...form, heroHeadlineLine2: e.target.value })}
              />
              {validationErrors.heroHeadlineLine2 && (
                <span style={{ color: "#fca5a5", fontSize: "12px" }}>
                  {validationErrors.heroHeadlineLine2}
                </span>
              )}
            </div>

            <div className={styles.formGrid2}>
              <div className={styles.field}>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <label htmlFor="hero-role-tag" className={styles.fieldLabel}>
                    Identity Bar Role Tag
                  </label>
                  <span className={styles.charCounter}>{form.heroRoleTag.length}/80</span>
                </div>
                <input
                  id="hero-role-tag"
                  className={styles.input}
                  value={form.heroRoleTag}
                  maxLength={80}
                  onChange={(e) => setForm({ ...form, heroRoleTag: e.target.value })}
                />
                {validationErrors.heroRoleTag && (
                  <span style={{ color: "#fca5a5", fontSize: "12px" }}>
                    {validationErrors.heroRoleTag}
                  </span>
                )}
              </div>

              <div className={styles.field}>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <label htmlFor="hero-badge" className={styles.fieldLabel}>
                    Edition Subtitle Note
                  </label>
                  <span className={styles.charCounter}>{form.heroBadgeText.length}/80</span>
                </div>
                <input
                  id="hero-badge"
                  className={styles.input}
                  value={form.heroBadgeText}
                  maxLength={80}
                  onChange={(e) => setForm({ ...form, heroBadgeText: e.target.value })}
                />
                {validationErrors.heroBadgeText && (
                  <span style={{ color: "#fca5a5", fontSize: "12px" }}>
                    {validationErrors.heroBadgeText}
                  </span>
                )}
              </div>
            </div>

            <div className={styles.field}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <label htmlFor="hero-intro" className={styles.fieldLabel}>
                  Supporting Introduction Copy
                </label>
                <span className={styles.charCounter}>{form.heroIntro.length}/260</span>
              </div>
              <textarea
                id="hero-intro"
                className={styles.textarea}
                value={form.heroIntro}
                maxLength={260}
                style={{ minHeight: "88px" }}
                onChange={(e) => setForm({ ...form, heroIntro: e.target.value })}
              />
              {validationErrors.heroIntro && (
                <span style={{ color: "#fca5a5", fontSize: "12px" }}>
                  {validationErrors.heroIntro}
                </span>
              )}
            </div>

            <div className={styles.formGrid2}>
              <div className={styles.field}>
                <label htmlFor="hero-cta-label" className={styles.fieldLabel}>
                  Primary CTA Label
                </label>
                <input
                  id="hero-cta-label"
                  className={styles.input}
                  value={form.heroCtaLabel}
                  maxLength={40}
                  onChange={(e) => setForm({ ...form, heroCtaLabel: e.target.value })}
                />
                {validationErrors.heroCtaLabel && (
                  <span style={{ color: "#fca5a5", fontSize: "12px" }}>
                    {validationErrors.heroCtaLabel}
                  </span>
                )}
              </div>

              <div className={styles.field}>
                <label htmlFor="hero-cta-dest" className={styles.fieldLabel}>
                  Approved CTA Section Target
                </label>
                <select
                  id="hero-cta-dest"
                  className={styles.select}
                  value={form.heroCtaHref}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      heroCtaHref: e.target.value as CmsInternalDestination,
                    })
                  }
                >
                  {APPROVED_INTERNAL_DESTINATIONS.map((dest) => (
                    <option key={dest} value={dest}>
                      {dest}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        </section>

        <section className={styles.panel}>
          <div className={styles.panelHeader}>
            <div>
              <h2 className={styles.panelTitle}>Core Engineering Pillars (About)</h2>
              <p className={styles.panelSub}>
                Three structured capability pillars paired with the About section manifesto.
              </p>
            </div>
          </div>

          <div className={styles.formStack}>
            {form.pillars.map((pillar, idx) => (
              <div key={idx} className={styles.diffBox}>
                <span className={styles.fieldHelp}>Pillar 0{idx + 1}</span>
                <div className={styles.formGrid2}>
                  <div className={styles.field}>
                    <label htmlFor={`pillar-tag-${idx}`} className={styles.fieldLabel}>
                      Tag
                    </label>
                    <input
                      id={`pillar-tag-${idx}`}
                      className={styles.input}
                      value={pillar.tag}
                      maxLength={24}
                      onChange={(e) => {
                        const next = [...form.pillars];
                        next[idx] = { ...next[idx], tag: e.target.value };
                        setForm({ ...form, pillars: next });
                      }}
                    />
                    {validationErrors[`pillar_tag_${idx}`] && (
                      <span style={{ color: "#fca5a5", fontSize: "12px" }}>
                        {validationErrors[`pillar_tag_${idx}`]}
                      </span>
                    )}
                  </div>

                  <div className={styles.field}>
                    <label htmlFor={`pillar-title-${idx}`} className={styles.fieldLabel}>
                      Title
                    </label>
                    <input
                      id={`pillar-title-${idx}`}
                      className={styles.input}
                      value={pillar.title}
                      maxLength={40}
                      onChange={(e) => {
                        const next = [...form.pillars];
                        next[idx] = { ...next[idx], title: e.target.value };
                        setForm({ ...form, pillars: next });
                      }}
                    />
                    {validationErrors[`pillar_title_${idx}`] && (
                      <span style={{ color: "#fca5a5", fontSize: "12px" }}>
                        {validationErrors[`pillar_title_${idx}`]}
                      </span>
                    )}
                  </div>
                </div>

                <div className={styles.field}>
                  <label htmlFor={`pillar-text-${idx}`} className={styles.fieldLabel}>
                    Description
                  </label>
                  <input
                    id={`pillar-text-${idx}`}
                    className={styles.input}
                    value={pillar.text}
                    maxLength={180}
                    onChange={(e) => {
                      const next = [...form.pillars];
                      next[idx] = { ...next[idx], text: e.target.value };
                      setForm({ ...form, pillars: next });
                    }}
                  />
                  {validationErrors[`pillar_text_${idx}`] && (
                    <span style={{ color: "#fca5a5", fontSize: "12px" }}>
                      {validationErrors[`pillar_text_${idx}`]}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      <ReauthDialog
        open={reauthOpen}
        action="CMS_PROFILE_PUBLISH"
        title="Publish Homepage & Pillars"
        description="Confirm your password and 2FA code to publish your updated homepage hero copy and capability pillars."
        onCancel={() => setReauthOpen(false)}
        onGranted={handlePublish}
        onUnauthorized={onUnauthorized}
      />
    </div>
  );
}
