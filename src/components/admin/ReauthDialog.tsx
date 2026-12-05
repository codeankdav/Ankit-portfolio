"use client";

import { useState, type FormEvent } from "react";
import { KeyRound, ShieldAlert, X } from "lucide-react";
import { withAdminCsrfHeaders } from "@/lib/csrf-client";
import styles from "@/components/admin/adminStyles";
import type { SensitiveActionType } from "@/components/admin/types";

interface ReauthDialogProps {
  open: boolean;
  action: SensitiveActionType;
  resourceKey?: string | null;
  title: string;
  description: string;
  allowRecoveryCode?: boolean;
  onCancel: () => void;
  onGranted: (grantToken: string) => void | Promise<void>;
  onUnauthorized: () => void;
}

export default function ReauthDialog({
  open,
  action,
  resourceKey = null,
  title,
  description,
  allowRecoveryCode = true,
  onCancel,
  onGranted,
  onUnauthorized,
}: ReauthDialogProps) {
  const [password, setPassword] = useState("");
  const [useRecovery, setUseRecovery] = useState(false);
  const [code, setCode] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  function resetSensitiveInputs() {
    setPassword("");
    setCode("");
    setRecoveryCode("");
    setError(null);
  }

  function handleClose() {
    if (submitting) return;
    resetSensitiveInputs();
    setUseRecovery(false);
    onCancel();
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const response = await fetch("/api/auth/reauthenticate", {
        method: "POST",
        headers: withAdminCsrfHeaders({
          "Content-Type": "application/json",
        }),
        body: JSON.stringify({
          action,
          ...(resourceKey ? { resourceKey } : {}),
          password,
          ...(useRecovery ? { recoveryCode } : { code }),
        }),
      });

      if (response.status === 401) {
        const data = (await response.json().catch(() => null)) as
          | { error?: string; code?: string }
          | null;
        if (!data?.code || data.code === "UNAUTHORIZED") {
          resetSensitiveInputs();
          onUnauthorized();
          return;
        }
        throw new Error(data.error || "Verification failed.");
      }

      const data = (await response.json().catch(() => null)) as
        | { grantToken?: string; error?: string }
        | null;

      if (!response.ok || !data?.grantToken) {
        throw new Error(data?.error || "Unable to verify identity.");
      }

      const token = data.grantToken;
      resetSensitiveInputs();
      setUseRecovery(false);
      await onGranted(token);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Confirmation failed.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className={styles.modalBackdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="reauth-dialog-title"
    >
      <div className={styles.modalCardCompact}>
        <div className={styles.modalHeader}>
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <ShieldAlert size={18} style={{ color: "#38bdf8" }} />
            <h3 id="reauth-dialog-title" className={styles.modalTitle}>
              {title}
            </h3>
          </div>
          <button
            type="button"
            className={styles.iconBtn}
            onClick={handleClose}
            aria-label="Close confirmation dialog"
            disabled={submitting}
          >
            <X size={16} />
          </button>
        </div>

        <p
          style={{
            margin: "0 0 16px",
            fontSize: "13px",
            lineHeight: 1.55,
            color: "#94a3b8",
          }}
        >
          {description}
        </p>

        <form className={styles.formStack} onSubmit={handleSubmit}>
          <div className={styles.field}>
            <label htmlFor="reauth-password" className={styles.fieldLabel}>
              Current Password
            </label>
            <input
              id="reauth-password"
              type="password"
              className={styles.input}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              placeholder="Enter current admin password"
              required
              disabled={submitting}
            />
          </div>

          <div className={styles.field}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "8px",
              }}
            >
              <label htmlFor="reauth-second-factor" className={styles.fieldLabel}>
                {useRecovery ? "Single-Use Recovery Code" : "6-Digit Authenticator Code"}
              </label>

              {allowRecoveryCode && (
                <button
                  type="button"
                  onClick={() => {
                    setUseRecovery((prev) => !prev);
                    setCode("");
                    setRecoveryCode("");
                    setError(null);
                  }}
                  style={{
                    background: "none",
                    border: "none",
                    color: "#38bdf8",
                    fontSize: "12px",
                    cursor: "pointer",
                    padding: 0,
                  }}
                  disabled={submitting}
                >
                  {useRecovery ? "Use authenticator app" : "Use a recovery code"}
                </button>
              )}
            </div>

            {useRecovery ? (
              <input
                id="reauth-second-factor"
                type="text"
                className={styles.input}
                value={recoveryCode}
                onChange={(e) => setRecoveryCode(e.target.value)}
                placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
                autoComplete="one-time-code"
                spellCheck={false}
                required
                disabled={submitting}
              />
            ) : (
              <input
                id="reauth-second-factor"
                type="text"
                inputMode="numeric"
                className={styles.input}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="000000"
                autoComplete="one-time-code"
                maxLength={10}
                required
                disabled={submitting}
              />
            )}
          </div>

          {error && (
            <div className={styles.bannerError} role="alert" style={{ marginBottom: 0 }}>
              <span>{error}</span>
            </div>
          )}

          <div className={styles.modalFooter}>
            <button
              type="button"
              className={styles.btnSecondary}
              onClick={handleClose}
              disabled={submitting}
            >
              Cancel
            </button>
            <button
              type="submit"
              className={styles.btnPrimary}
              disabled={submitting}
            >
              <KeyRound size={15} />
              {submitting ? "Confirming..." : "Confirm & Continue"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
