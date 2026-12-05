"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { LockKeyhole, ShieldCheck, ArrowRight } from "lucide-react";

export default function AdminLogin() {
  const router = useRouter();

  const [step, setStep] = useState<"credentials" | "two-factor">("credentials");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const [useRecoveryCode, setUseRecoveryCode] = useState(false);
  const [totpCode, setTotpCode] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");

  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });

      const result = (await response.json().catch(() => null)) as
        | { error?: string; requires2FA?: boolean }
        | null;

      if (!response.ok) {
        throw new Error(result?.error || "Login failed");
      }

      if (result?.requires2FA) {
        setPassword("");
        setStep("two-factor");
        setTotpCode("");
        setRecoveryCode("");
        return;
      }

      router.replace("/admin/dashboard");
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Something went wrong"
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleVerify2FA(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      const response = await fetch("/api/auth/verify-2fa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          useRecoveryCode
            ? { recoveryCode }
            : { code: totpCode }
        ),
      });

      const result = (await response.json().catch(() => null)) as
        | { error?: string }
        | null;

      if (!response.ok) {
        throw new Error(result?.error || "Verification failed");
      }

      router.replace("/admin/dashboard");
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Verification failed"
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="admin-login">
      {step === "credentials" ? (
        <form className="login-card" onSubmit={handleLogin}>
          <div className="login-icon">
            <LockKeyhole size={28} />
          </div>

          <span className="eyebrow">PRIVATE ACCESS / AY</span>

          <h1>Welcome Back.</h1>

          <p>Sign in to manage your portfolio.</p>

          <label htmlFor="email">Admin Email</label>
          <input
            id="email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="admin@example.com"
            autoComplete="username"
            required
          />

          <label htmlFor="password">Password</label>
          <input
            id="password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter your password"
            autoComplete="current-password"
            required
          />

          {error && <p className="login-error">{error}</p>}

          <button type="submit" disabled={loading}>
            {loading ? "Authenticating..." : "Access Dashboard"}
            <ArrowRight size={18} />
          </button>

          <Link href="/" className="login-back">
            Return to portfolio
          </Link>
        </form>
      ) : (
        <form className="login-card" onSubmit={handleVerify2FA}>
          <div className="login-icon">
            <ShieldCheck size={28} />
          </div>

          <span className="eyebrow">TWO-FACTOR CHALLENGE / AY</span>

          <h1>Verify Identity.</h1>

          <p>
            {useRecoveryCode
              ? "Enter one of your unused single-use recovery codes."
              : "Enter the 6-digit code from your authenticator application."}
          </p>

          <label htmlFor="login-second-factor">
            {useRecoveryCode ? "Recovery Code" : "6-Digit Authenticator Code"}
          </label>
          {useRecoveryCode ? (
            <input
              id="login-second-factor"
              type="text"
              value={recoveryCode}
              onChange={(e) => setRecoveryCode(e.target.value)}
              placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
              autoComplete="one-time-code"
              spellCheck={false}
              required
            />
          ) : (
            <input
              id="login-second-factor"
              type="text"
              inputMode="numeric"
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value)}
              placeholder="000000"
              autoComplete="one-time-code"
              maxLength={10}
              required
            />
          )}

          <button
            type="button"
            onClick={() => {
              setUseRecoveryCode((prev) => !prev);
              setTotpCode("");
              setRecoveryCode("");
              setError("");
            }}
            style={{
              background: "transparent",
              border: "none",
              color: "#38bdf8",
              fontSize: "13px",
              padding: "0",
              marginBottom: "14px",
              justifyContent: "flex-start",
              boxShadow: "none",
              cursor: "pointer",
            }}
          >
            {useRecoveryCode
              ? "Use 6-digit authenticator app instead"
              : "Lost device? Use a single-use recovery code"}
          </button>

          {error && <p className="login-error">{error}</p>}

          <button type="submit" disabled={loading}>
            {loading ? "Verifying..." : "Verify & Continue"}
            <ArrowRight size={18} />
          </button>

          <button
            type="button"
            className="login-back"
            onClick={() => {
              setStep("credentials");
              setTotpCode("");
              setRecoveryCode("");
              setError("");
            }}
            style={{
              background: "transparent",
              border: "none",
              cursor: "pointer",
              boxShadow: "none",
            }}
          >
            Start over with password
          </button>
        </form>
      )}
    </main>
  );
}
