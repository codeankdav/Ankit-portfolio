"use client";

import { useState, type FormEvent } from "react";
import {
  Check,
  Copy,
  Download,
  KeyRound,
  LockKeyhole,
  Monitor,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
} from "lucide-react";
import ReauthDialog from "@/components/admin/ReauthDialog";
import { withAdminCsrfHeaders } from "@/lib/csrf-client";
import styles from "@/components/admin/adminStyles";
import type {
  AdminSecurityState,
  SensitiveActionType,
} from "@/components/admin/types";

interface SecurityCenterProps {
  security: AdminSecurityState | null;
  onRefresh: () => Promise<void>;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
  onUnauthorized: () => void;
}

interface PendingSetupMaterial {
  mode: "ENROLL" | "REPLACE";
  qrDataUrl: string;
  manualSecret: string;
  expiresAt: string;
}

interface PendingReauthContext {
  action: SensitiveActionType;
  title: string;
  description: string;
  allowRecoveryCode?: boolean;
  pendingNewPassword?: string;
}

export default function SecurityCenter({
  security,
  onRefresh,
  onNotice,
  onError,
  onUnauthorized,
}: SecurityCenterProps) {
  const [enrollPassword, setEnrollPassword] = useState("");
  const [setupMaterial, setSetupMaterial] = useState<PendingSetupMaterial | null>(null);
  const [verifyCode, setVerifyCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [recoveryRequiresRelogin, setRecoveryRequiresRelogin] = useState(false);
  const [copiedRecovery, setCopiedRecovery] = useState(false);

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [reauthContext, setReauthContext] = useState<PendingReauthContext | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  if (!security) {
    return (
      <div className={styles.panel}>
        <p className={styles.panelSub}>Loading security configuration...</p>
      </div>
    );
  }

  const { account, configuration, sessions } = security;
  const totpEnabled = account.totpEnabled;

  async function handleStartInitialEnroll(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusyAction("enroll-start");
    try {
      const response = await fetch("/api/admin/security/2fa/enroll", {
        method: "POST",
        headers: withAdminCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ password: enrollPassword }),
      });

      if (response.status === 401) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        if (!body?.error || body.error === "Unauthorized") {
          onUnauthorized();
          return;
        }
        throw new Error(body.error);
      }

      const data = (await response.json().catch(() => null)) as
        | {
            qrDataUrl?: string;
            manualSecret?: string;
            expiresAt?: string;
            error?: string;
          }
        | null;

      if (!response.ok || !data?.qrDataUrl || !data.manualSecret || !data.expiresAt) {
        throw new Error(data?.error || "Unable to initiate 2FA enrollment.");
      }

      setEnrollPassword("");
      setSetupMaterial({
        mode: "ENROLL",
        qrDataUrl: data.qrDataUrl,
        manualSecret: data.manualSecret,
        expiresAt: data.expiresAt,
      });
      setVerifyCode("");
      onNotice("Scan the authenticator QR code and confirm with a 6-digit code.");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to start 2FA setup.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleVerifySetup(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!setupMaterial) return;
    setBusyAction("enroll-verify");

    const endpoint =
      setupMaterial.mode === "REPLACE"
        ? "/api/admin/security/2fa/replace/verify"
        : "/api/admin/security/2fa/verify-enroll";

    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: withAdminCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ code: verifyCode }),
      });

      if (response.status === 401) {
        onUnauthorized();
        return;
      }

      const data = (await response.json().catch(() => null)) as
        | {
            recoveryCodes?: string[];
            requiresRelogin?: boolean;
            error?: string;
          }
        | null;

      if (!response.ok || !Array.isArray(data?.recoveryCodes)) {
        throw new Error(data?.error || "Verification code failed.");
      }

      setSetupMaterial(null);
      setVerifyCode("");
      setRecoveryCodes(data.recoveryCodes);
      setRecoveryRequiresRelogin(Boolean(data.requiresRelogin));
      setCopiedRecovery(false);
      onNotice(
        "Two-factor authentication activated. Save your recovery codes before signing back in."
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : "Unable to verify 2FA setup.");
    } finally {
      setBusyAction(null);
    }
  }

  async function executeGrantedAction(grantToken: string) {
    if (!reauthContext) return;
    const ctx = reauthContext;
    setReauthContext(null);
    setBusyAction(ctx.action);

    try {
      if (ctx.action === "MFA_REPLACE") {
        const res = await fetch("/api/admin/security/2fa/replace", {
          method: "POST",
          headers: withAdminCsrfHeaders({
            "Content-Type": "application/json",
            "X-Step-Up-Token": grantToken,
          }),
          body: JSON.stringify({}),
        });
        if (res.status === 401) {
          onUnauthorized();
          return;
        }
        const data = (await res.json().catch(() => null)) as
          | { qrDataUrl?: string; manualSecret?: string; expiresAt?: string; error?: string }
          | null;
        if (!res.ok || !data?.qrDataUrl || !data.manualSecret || !data.expiresAt) {
          throw new Error(data?.error || "Unable to initiate authenticator replacement.");
        }
        setSetupMaterial({
          mode: "REPLACE",
          qrDataUrl: data.qrDataUrl,
          manualSecret: data.manualSecret,
          expiresAt: data.expiresAt,
        });
        setVerifyCode("");
        onNotice("Scan your new authenticator device and verify a live code to complete rotation.");
      } else if (ctx.action === "MFA_DISABLE") {
        const res = await fetch("/api/admin/security/2fa/disable", {
          method: "POST",
          headers: withAdminCsrfHeaders({
            "X-Step-Up-Token": grantToken,
          }),
        });
        if (res.status === 401) {
          onUnauthorized();
          return;
        }
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        if (!res.ok) {
          throw new Error(data?.error || "Unable to disable 2FA.");
        }
        onUnauthorized();
      } else if (ctx.action === "RECOVERY_REGENERATE") {
        const res = await fetch("/api/admin/security/recovery-codes/regenerate", {
          method: "POST",
          headers: withAdminCsrfHeaders({
            "X-Step-Up-Token": grantToken,
          }),
        });
        if (res.status === 401) {
          onUnauthorized();
          return;
        }
        const data = (await res.json().catch(() => null)) as
          | { recoveryCodes?: string[]; error?: string }
          | null;
        if (!res.ok || !Array.isArray(data?.recoveryCodes)) {
          throw new Error(data?.error || "Unable to regenerate recovery codes.");
        }
        setRecoveryCodes(data.recoveryCodes);
        setRecoveryRequiresRelogin(false);
        setCopiedRecovery(false);
        await onRefresh();
        onNotice("Generated 10 new single-use recovery codes. Store them safely now.");
      } else if (ctx.action === "PASSWORD_CHANGE") {
        const res = await fetch("/api/admin/security/password", {
          method: "POST",
          headers: withAdminCsrfHeaders({
            "Content-Type": "application/json",
            "X-Step-Up-Token": grantToken,
          }),
          body: JSON.stringify({
            newPassword: ctx.pendingNewPassword ?? "",
          }),
        });
        if (res.status === 401) {
          onUnauthorized();
          return;
        }
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        if (!res.ok) {
          throw new Error(data?.error || "Unable to update password.");
        }
        setNewPassword("");
        setConfirmPassword("");
        onUnauthorized();
      } else if (ctx.action === "SESSIONS_REVOKE_OTHER") {
        const res = await fetch("/api/admin/security/sessions/revoke-other", {
          method: "POST",
          headers: withAdminCsrfHeaders({
            "X-Step-Up-Token": grantToken,
          }),
        });
        if (res.status === 401) {
          onUnauthorized();
          return;
        }
        const data = (await res.json().catch(() => null)) as
          | { revokedCount?: number; error?: string }
          | null;
        if (!res.ok) {
          throw new Error(data?.error || "Unable to revoke other sessions.");
        }
        await onRefresh();
        onNotice(`Revoked ${data?.revokedCount ?? 0} other active session(s).`);
      } else if (ctx.action === "SESSIONS_REVOKE_ALL") {
        const res = await fetch("/api/admin/security/sessions/revoke-all", {
          method: "POST",
          headers: withAdminCsrfHeaders({
            "X-Step-Up-Token": grantToken,
          }),
        });
        if (res.status === 401) {
          onUnauthorized();
          return;
        }
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        if (!res.ok) {
          throw new Error(data?.error || "Unable to revoke all sessions.");
        }
        onUnauthorized();
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : "Security operation failed.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRevokeSingleSession(sessionId: string) {
    setBusyAction(`revoke-${sessionId}`);
    try {
      const res = await fetch(`/api/admin/security/sessions/${sessionId}/revoke`, {
        method: "POST",
        headers: withAdminCsrfHeaders(),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json().catch(() => null)) as
        | { revokedCurrent?: boolean; error?: string }
        | null;
      if (!res.ok) {
        throw new Error(data?.error || "Unable to revoke session.");
      }
      if (data?.revokedCurrent) {
        onUnauthorized();
        return;
      }
      await onRefresh();
      onNotice("Session revoked.");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Session revocation failed.");
    } finally {
      setBusyAction(null);
    }
  }

  function handlePasswordSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!totpEnabled) {
      onError("Enable two-factor authentication before changing your password.");
      return;
    }
    if (newPassword !== confirmPassword) {
      onError("New password and confirmation do not match.");
      return;
    }
    if (newPassword.length < 15) {
      onError("New password must be at least 15 characters long.");
      return;
    }
    const byteLength = new TextEncoder().encode(newPassword).length;
    if (byteLength > 72) {
      onError("New password must not exceed 72 UTF-8 bytes.");
      return;
    }

    setReauthContext({
      action: "PASSWORD_CHANGE",
      title: "Confirm Password Rotation",
      description:
        "Verify your current password and 2FA code before rotating your administrator password. All active sessions will be signed out.",
      pendingNewPassword: newPassword,
    });
  }

  async function handleCopyRecoveryCodes() {
    if (!recoveryCodes) return;
    await navigator.clipboard.writeText(recoveryCodes.join("\n"));
    setCopiedRecovery(true);
  }

  function handleDownloadRecoveryCodes() {
    if (!recoveryCodes) return;
    const content = [
      "Ankit Yadav Portfolio — Admin Recovery Codes",
      `Account: ${account.email}`,
      `Generated: ${new Date().toISOString()}`,
      "Each code can be used once if your authenticator app is unavailable.",
      "",
      ...recoveryCodes,
      "",
    ].join("\n");

    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "portfolio-admin-recovery-codes.txt";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
      {account.restrictedOnboarding && (
        <div className={styles.bannerWarning} role="status">
          <div style={{ display: "flex", alignItems: "flex-start", gap: "10px" }}>
            <ShieldAlert size={18} style={{ flexShrink: 0, marginTop: "2px" }} />
            <div>
              <strong>Restricted Onboarding Mode:</strong> Two-factor authentication is not yet enabled on{" "}
              <code>{account.email}</code>. Sensitive mutations (resume replacement, password rotation, and bulk session revocation) remain blocked until you enroll an authenticator app below.
            </div>
          </div>
        </div>
      )}

      {recoveryCodes && (
        <section className={styles.panel} aria-label="One-time recovery codes">
          <div className={styles.panelHeader}>
            <div>
              <h2 className={styles.panelTitle}>Save Your Recovery Codes Now</h2>
              <p className={styles.panelSub}>
                These 10 single-use backup codes will only be displayed once. Store them in a password manager before continuing.
              </p>
            </div>
            <span className={`${styles.statusBadge} ${styles.statusFeatured}`}>
              One-Time Display
            </span>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
              gap: "10px",
              marginBottom: "16px",
            }}
          >
            {recoveryCodes.map((code) => (
              <div
                key={code}
                style={{
                  padding: "10px 12px",
                  borderRadius: "8px",
                  background: "rgba(15, 23, 42, 0.85)",
                  border: "1px solid rgba(56, 189, 248, 0.22)",
                  fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
                  fontSize: "12.5px",
                  color: "#e2e8f0",
                  letterSpacing: "0.03em",
                }}
              >
                {code}
              </div>
            ))}
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: "10px" }}>
            <button
              type="button"
              className={styles.btnSecondary}
              onClick={() => void handleCopyRecoveryCodes()}
            >
              {copiedRecovery ? <Check size={15} /> : <Copy size={15} />}
              {copiedRecovery ? "Copied Codes" : "Copy All Codes"}
            </button>

            <button
              type="button"
              className={styles.btnSecondary}
              onClick={handleDownloadRecoveryCodes}
            >
              <Download size={15} />
              Download .txt
            </button>

            {recoveryRequiresRelogin ? (
              <button
                type="button"
                className={styles.btnPrimary}
                onClick={onUnauthorized}
              >
                I Saved My Codes — Continue to Login
              </button>
            ) : (
              <button
                type="button"
                className={styles.btnPrimary}
                onClick={() => setRecoveryCodes(null)}
              >
                I Have Saved These Codes
              </button>
            )}
          </div>
        </section>
      )}

      <div className={styles.statsGrid}>
        <div className={styles.statCard}>
          <div className={styles.statCardHead}>
            <span>Account Identity</span>
            <span className={styles.statIcon}>
              <LockKeyhole size={15} />
            </span>
          </div>
          <div style={{ fontSize: "15px", fontWeight: 600, color: "#f8fafc", wordBreak: "break-all" }}>
            {account.email}
          </div>
          <div className={styles.statMeta}>Protected single administrator</div>
        </div>

        <div className={styles.statCard}>
          <div className={styles.statCardHead}>
            <span>Two-Factor Auth</span>
            <span className={styles.statIcon}>
              {totpEnabled ? <ShieldCheck size={15} /> : <ShieldAlert size={15} />}
            </span>
          </div>
          <div className={styles.statValue} style={{ fontSize: "22px" }}>
            {totpEnabled ? "Active" : "Pending"}
          </div>
          <div className={styles.statMeta}>
            {totpEnabled
              ? `Protected · Updated ${new Date(account.updatedAt).toLocaleDateString()}`
              : "Enroll TOTP authenticator"}
          </div>
        </div>

        <div className={styles.statCard}>
          <div className={styles.statCardHead}>
            <span>Recovery Codes</span>
            <span className={styles.statIcon}>
              <KeyRound size={15} />
            </span>
          </div>
          <div className={styles.statValue}>{account.remainingRecoveryCodes}</div>
          <div className={styles.statMeta}>Unused single-use backup codes</div>
        </div>

        <div className={styles.statCard}>
          <div className={styles.statCardHead}>
            <span>Server Protection</span>
            <span className={styles.statIcon}>
              <ShieldCheck size={15} />
            </span>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: "6px", marginTop: "4px" }}>
            <span
              className={`${styles.statusBadge} ${
                configuration.totpKeyConfigured ? styles.statusPublished : styles.statusDraft
              }`}
            >
              Encryption Key: {configuration.totpKeyConfigured ? "32-Byte Ready" : "Missing"}
            </span>
            <span
              className={`${styles.statusBadge} ${
                configuration.auditSaltConfigured ? styles.statusPublished : styles.statusDraft
              }`}
            >
              Audit Hash Salt: {configuration.auditSaltConfigured ? "Configured" : "Missing"}
            </span>
          </div>
        </div>
      </div>

      {/* Two-Factor Authentication Panel */}
      <section className={styles.panel} aria-label="Two-factor authentication management">
        <div className={styles.panelHeader}>
          <div>
            <h2 className={styles.panelTitle}>Two-Factor Authentication (TOTP)</h2>
            <p className={styles.panelSub}>
              Protect administrator logins and sensitive operations with a time-based authenticator app.
            </p>
          </div>
          <span
            className={`${styles.statusBadge} ${
              totpEnabled ? styles.statusPublished : styles.statusDraft
            }`}
          >
            {totpEnabled ? "2FA Enabled" : "Not Enrolled"}
          </span>
        </div>

        {setupMaterial ? (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
              gap: "20px",
              alignItems: "start",
            }}
          >
            <div
              style={{
                padding: "16px",
                borderRadius: "12px",
                background: "rgba(15, 23, 42, 0.72)",
                border: "1px solid rgba(148, 163, 184, 0.16)",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: "12px",
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={setupMaterial.qrDataUrl}
                alt="Authenticator QR code"
                width={200}
                height={200}
                style={{ borderRadius: "10px", background: "#fff", padding: "6px" }}
              />
              <div style={{ width: "100%", textAlign: "center" }}>
                <div style={{ fontSize: "12px", color: "#94a3b8", marginBottom: "6px" }}>
                  Manual Setup Key
                </div>
                <code
                  style={{
                    display: "block",
                    padding: "8px 10px",
                    borderRadius: "8px",
                    background: "rgba(2, 6, 23, 0.75)",
                    color: "#38bdf8",
                    fontSize: "12px",
                    wordBreak: "break-all",
                  }}
                >
                  {setupMaterial.manualSecret}
                </code>
              </div>
            </div>

            <form className={styles.formStack} onSubmit={handleVerifySetup}>
              <div className={styles.field}>
                <label htmlFor="totp-verify-code" className={styles.fieldLabel}>
                  Enter 6-Digit Verification Code
                </label>
                <input
                  id="totp-verify-code"
                  type="text"
                  inputMode="numeric"
                  className={styles.input}
                  value={verifyCode}
                  onChange={(e) => setVerifyCode(e.target.value)}
                  placeholder="000000"
                  maxLength={10}
                  required
                  disabled={busyAction === "enroll-verify"}
                />
                <span className={styles.fieldHelp}>
                  Expires at {new Date(setupMaterial.expiresAt).toLocaleTimeString()}. Activating 2FA invalidates older sessions and displays 10 recovery codes once.
                </span>
              </div>

              <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                <button
                  type="submit"
                  className={styles.btnPrimary}
                  disabled={busyAction === "enroll-verify"}
                >
                  <ShieldCheck size={15} />
                  {busyAction === "enroll-verify"
                    ? "Verifying..."
                    : setupMaterial.mode === "REPLACE"
                    ? "Verify & Replace Authenticator"
                    : "Verify & Activate 2FA"}
                </button>
                <button
                  type="button"
                  className={styles.btnSecondary}
                  onClick={() => {
                    setSetupMaterial(null);
                    setVerifyCode("");
                  }}
                  disabled={busyAction === "enroll-verify"}
                >
                  Cancel Setup
                </button>
              </div>
            </form>
          </div>
        ) : !totpEnabled ? (
          <form
            className={styles.formStack}
            onSubmit={handleStartInitialEnroll}
            style={{ maxWidth: "460px" }}
          >
            <div className={styles.field}>
              <label htmlFor="enroll-current-password" className={styles.fieldLabel}>
                Confirm Current Password to Begin Enrollment
              </label>
              <input
                id="enroll-current-password"
                type="password"
                className={styles.input}
                value={enrollPassword}
                onChange={(e) => setEnrollPassword(e.target.value)}
                autoComplete="current-password"
                placeholder="Enter current admin password"
                required
                disabled={busyAction === "enroll-start"}
              />
            </div>

            <div>
              <button
                type="submit"
                className={styles.btnPrimary}
                disabled={busyAction === "enroll-start" || !configuration.totpKeyConfigured}
              >
                <ShieldCheck size={15} />
                {busyAction === "enroll-start"
                  ? "Generating Secret..."
                  : "Set Up Authenticator App"}
              </button>
            </div>
          </form>
        ) : (
          <div style={{ display: "flex", flexWrap: "wrap", gap: "10px" }}>
            <button
              type="button"
              className={styles.btnSecondary}
              disabled={busyAction !== null}
              onClick={() =>
                setReauthContext({
                  action: "RECOVERY_REGENERATE",
                  title: "Regenerate Recovery Codes",
                  description:
                    "Confirm your password and authenticator to generate 10 new single-use codes. Previous unused codes will stop working immediately.",
                })
              }
            >
              <RefreshCw size={15} />
              Regenerate Recovery Codes
            </button>

            <button
              type="button"
              className={styles.btnSecondary}
              disabled={busyAction !== null}
              onClick={() =>
                setReauthContext({
                  action: "MFA_REPLACE",
                  title: "Replace Authenticator Device",
                  description:
                    "Enter your password and current authenticator app code (recovery codes are disallowed here) to generate a new secret.",
                  allowRecoveryCode: false,
                })
              }
            >
              <KeyRound size={15} />
              Replace Authenticator App
            </button>

            <button
              type="button"
              className={styles.btnDanger}
              disabled={busyAction !== null}
              onClick={() =>
                setReauthContext({
                  action: "MFA_DISABLE",
                  title: "Disable Two-Factor Authentication",
                  description:
                    "Password alone cannot disable 2FA. Confirm your password and 2FA code to disable MFA and revoke all active sessions.",
                })
              }
            >
              <ShieldOff size={15} />
              Disable 2FA
            </button>
          </div>
        )}
      </section>

      {/* Password Rotation Panel */}
      <section className={styles.panel} aria-label="Administrator password change">
        <div className={styles.panelHeader}>
          <div>
            <h2 className={styles.panelTitle}>Change Administrator Password</h2>
            <p className={styles.panelSub}>
              Requires 15–72 UTF-8 bytes with mixed character classes and fresh 2FA step-up confirmation.
            </p>
          </div>
        </div>

        <form
          className={styles.formStack}
          onSubmit={handlePasswordSubmit}
          style={{ maxWidth: "520px" }}
        >
          <div className={styles.formGrid2}>
            <div className={styles.field}>
              <label htmlFor="security-new-password" className={styles.fieldLabel}>
                New Password
              </label>
              <input
                id="security-new-password"
                type="password"
                className={styles.input}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                autoComplete="new-password"
                placeholder="Min 15 chars, max 72 bytes"
                disabled={!totpEnabled || busyAction !== null}
                required
              />
            </div>

            <div className={styles.field}>
              <label htmlFor="security-confirm-password" className={styles.fieldLabel}>
                Confirm New Password
              </label>
              <input
                id="security-confirm-password"
                type="password"
                className={styles.input}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                placeholder="Re-enter new password"
                disabled={!totpEnabled || busyAction !== null}
                required
              />
            </div>
          </div>

          <div>
            <button
              type="submit"
              className={styles.btnPrimary}
              disabled={!totpEnabled || busyAction !== null}
            >
              <LockKeyhole size={15} />
              Update Password (Step-Up Required)
            </button>
          </div>
        </form>
      </section>

      {/* Active Sessions Panel */}
      <section className={styles.panel} aria-label="Active sessions">
        <div className={styles.panelHeader}>
          <div>
            <h2 className={styles.panelTitle}>Active Sessions</h2>
            <p className={styles.panelSub}>
              Every dashboard sign-in is backed by a revocable PostgreSQL session record.
            </p>
          </div>

          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button
              type="button"
              className={styles.btnSecondary}
              disabled={!totpEnabled || sessions.length <= 1 || busyAction !== null}
              onClick={() =>
                setReauthContext({
                  action: "SESSIONS_REVOKE_OTHER",
                  title: "Sign Out Other Devices",
                  description:
                    "Confirm your identity to revoke all sessions except this current browser session.",
                })
              }
            >
              Sign Out Others
            </button>
            <button
              type="button"
              className={styles.btnDanger}
              disabled={!totpEnabled || busyAction !== null}
              onClick={() =>
                setReauthContext({
                  action: "SESSIONS_REVOKE_ALL",
                  title: "Sign Out All Sessions",
                  description:
                    "Confirm your identity to invalidate all active sessions including this browser.",
                })
              }
            >
              Revoke All Sessions
            </button>
          </div>
        </div>

        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Device / Agent</th>
                <th>Session Status</th>
                <th>Last Seen</th>
                <th>Expires</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((item) => (
                <tr key={item.id}>
                  <td>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <Monitor size={15} style={{ color: "#94a3b8", flexShrink: 0 }} />
                      <div>
                        <div className={styles.primaryName}>
                          {item.userAgentSummary || "Browser Session"}
                        </div>
                        <div className={styles.secondaryMeta}>
                          Session {item.id.slice(0, 8)}...
                          {item.ipHash ? ` · IP ${item.ipHash.slice(0, 10)}` : ""}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <span
                      className={`${styles.statusBadge} ${
                        item.isCurrent ? styles.statusPublished : styles.statusRead
                      }`}
                    >
                      {item.isCurrent ? "Current Session" : "Active"}
                    </span>
                  </td>
                  <td>{new Date(item.lastSeenAt).toLocaleString()}</td>
                  <td>{new Date(item.expiresAt).toLocaleString()}</td>
                  <td>
                    <button
                      type="button"
                      className={styles.btnSecondary}
                      onClick={() => void handleRevokeSingleSession(item.id)}
                      disabled={busyAction !== null}
                      style={{ padding: "5px 10px", fontSize: "12px" }}
                    >
                      {item.isCurrent ? "Sign Out" : "Revoke"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <ReauthDialog
        open={reauthContext !== null}
        action={reauthContext?.action ?? "RESUME_REPLACE"}
        title={reauthContext?.title ?? "Confirm Identity"}
        description={reauthContext?.description ?? ""}
        allowRecoveryCode={reauthContext?.allowRecoveryCode ?? true}
        onCancel={() => setReauthContext(null)}
        onGranted={executeGrantedAction}
        onUnauthorized={onUnauthorized}
      />
    </div>
  );
}
