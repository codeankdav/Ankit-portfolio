import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import * as OTPAuth from "otpauth";
import { PrismaClient } from "@prisma/client";

function runPreflightCheck() {
  const stdout = execFileSync(
    "npx",
    ["tsx", "scripts/verify-test-env.ts", "--require-mutations", "--json"],
    { cwd: process.cwd(), encoding: "utf8" }
  );
  const parsed = JSON.parse(stdout);
  if (!parsed.ok) {
    throw new Error(`Environment isolation preflight failed: ${parsed.errors.join("; ")}`);
  }
  return parsed;
}

function loadTestEnvRuntime() {
  const stdout = execFileSync(
    "npx",
    [
      "tsx",
      "-e",
      'import { evaluateTestEnvironment } from "./scripts/test-env-loader"; const r = evaluateTestEnvironment({ requireMutations: true }); if (!r.ok) { console.error(r.errors.join("; ")); process.exit(1); } console.log(JSON.stringify({ env: r.runtimeEnv, siteUrl: r.sanitizedConfig.siteUrl, port: r.sanitizedConfig.port }));',
    ],
    { cwd: process.cwd(), encoding: "utf8" }
  );
  return JSON.parse(stdout);
}

async function waitForHttpReady(baseUrl, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/projects`);
      if (res.ok || res.status < 500) return;
    } catch {
      // Booting
    }
    await delay(400);
  }
  throw new Error(`Timed out waiting for isolated server at ${baseUrl}`);
}

function getSetCookies(res) {
  return typeof res.headers.getSetCookie === "function"
    ? res.headers.getSetCookie()
    : [res.headers.get("set-cookie")].filter(Boolean);
}

function extractCookies(res) {
  const out = {};
  for (const header of getSetCookies(res)) {
    const first = header.split(";")[0];
    const eq = first.indexOf("=");
    if (eq > 0) {
      out[first.slice(0, eq).trim()] = first.slice(eq + 1).trim();
    }
  }
  return out;
}

function buildAuthFromCookies(cookiesObj) {
  const sess = cookiesObj.ankit_admin_session;
  const csrf = cookiesObj.ankit_admin_csrf;
  if (!sess || !csrf) {
    throw new Error("Expected ankit_admin_session and ankit_admin_csrf cookies");
  }
  return {
    sessionToken: sess,
    csrfToken: csrf,
    cookieHeader: `ankit_admin_session=${sess}; ankit_admin_csrf=${csrf}`,
  };
}

async function req(baseUrl, pathname, opts = {}) {
  const headers = {
    ...(opts.auth ? { Cookie: opts.auth.cookieHeader } : {}),
    ...(opts.cookieHeader ? { Cookie: opts.cookieHeader } : {}),
    ...(!opts.skipCsrf && opts.auth?.csrfToken ? { "X-CSRF-Token": opts.auth.csrfToken } : {}),
    ...(opts.stepUpToken ? { "X-Step-Up-Token": opts.stepUpToken } : {}),
    ...(opts.origin ? { Origin: opts.origin } : {}),
    ...(opts.secFetchSite ? { "Sec-Fetch-Site": opts.secFetchSite } : {}),
  };

  let body;
  if (opts.formData) {
    body = opts.formData;
  } else if (opts.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(opts.body);
  }

  const res = await fetch(`${baseUrl}${pathname}`, {
    method: opts.method || "GET",
    redirect: opts.redirect || "follow",
    headers,
    body,
  });

  const text = await res.text();
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = text;
  }

  return {
    status: res.status,
    headers: res.headers,
    cookies: extractCookies(res),
    body: parsed,
  };
}

function makeTotp(base32Secret, timestampMs) {
  const totp = new OTPAuth.TOTP({
    issuer: "Ankit Yadav Portfolio",
    label: "Admin",
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(base32Secret.replace(/\s+/g, "").toUpperCase()),
  });
  return totp.generate({ timestamp: timestampMs });
}

function stepTimestampMs(stepOffset = 0) {
  const stepMs = 30_000;
  const currentStep = Math.floor(Date.now() / stepMs);
  return (currentStep + stepOffset) * stepMs + 5_000;
}

async function run() {
  const preflight = runPreflightCheck();
  assert.equal(preflight.sanitizedConfig.totpKeyValid32Bytes, true);
  assert.equal(preflight.sanitizedConfig.auditSaltConfigured, true);

  const { env: isolatedEnv, siteUrl, port } = loadTestEnvRuntime();
  const db = new PrismaClient({
    datasources: { db: { url: isolatedEnv.DATABASE_URL } },
  });

  const adminBaseline = await db.admin.findUnique({
    where: { email: isolatedEnv.ADMIN_EMAIL },
    select: {
      id: true,
      email: true,
      passwordHash: true,
      sessionVersion: true,
      totpEnabled: true,
      totpSecretEnc: true,
      totpPendingEnc: true,
      totpPendingExpiresAt: true,
      totpPendingMode: true,
      lastTotpStep: true,
    },
  });
  assert.ok(adminBaseline, "Admin baseline record missing in isolated test DB");

  const results = [];
  const pass = (name, details) => {
    results.push({ name, passed: true, ...(details ? { details } : {}) });
    console.log(`[PASS] ${name}`);
  };

  // Start clean from pre-2FA onboarding state inside test DB
  await db.$transaction([
    db.rateLimitBucket.deleteMany({}),
    db.sensitiveActionGrant.deleteMany({ where: { adminId: adminBaseline.id } }),
    db.authChallenge.deleteMany({ where: { adminId: adminBaseline.id } }),
    db.recoveryCode.deleteMany({ where: { adminId: adminBaseline.id } }),
    db.adminSession.deleteMany({ where: { adminId: adminBaseline.id } }),
    db.admin.update({
      where: { id: adminBaseline.id },
      data: {
        totpEnabled: false,
        totpSecretEnc: null,
        totpPendingEnc: null,
        totpPendingExpiresAt: null,
        totpPendingMode: null,
        lastTotpStep: null,
        failedLoginCount: 0,
        lockedUntil: null,
      },
    }),
  ]);

  // Verify TOTP library fail-closed config & AES-256-GCM outside HTTP too
  const totpCheckOut = execFileSync(
    "npx",
    [
      "tsx",
      "-e",
      `
      import assert from "node:assert/strict";
      import { encryptTotpSecret, decryptTotpSecret, getTotpEncryptionKey, TotpConfigError } from "./src/lib/totp";
      const prev = process.env.TOTP_ENCRYPTION_KEY;
      process.env.TOTP_ENCRYPTION_KEY = "not-64-hex";
      assert.throws(() => getTotpEncryptionKey(), TotpConfigError);
      process.env.TOTP_ENCRYPTION_KEY = prev;
      const sample = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
      const encA = encryptTotpSecret(sample);
      const encB = encryptTotpSecret(sample);
      assert.notEqual(encA, encB, "Expected unique random IV per encryption");
      assert.equal(decryptTotpSecret(encA), sample);
      assert.throws(() => decryptTotpSecret(encA.slice(0, -4) + "ffff"));
      console.log("TOTP_UNIT_OK");
      `,
    ],
    { cwd: process.cwd(), env: isolatedEnv, encoding: "utf8" }
  );
  assert.match(totpCheckOut, /TOTP_UNIT_OK/);
  pass("totp.failClosedKeyAndAesGcmRoundTrip");

  const serverProc = spawn("npx", ["next", "start", "-H", "127.0.0.1", "-p", String(port)], {
    cwd: process.cwd(),
    env: isolatedEnv,
    stdio: ["ignore", "pipe", "pipe"],
  });

  const serverStderr = [];
  serverProc.stderr.on("data", (chunk) => serverStderr.push(String(chunk)));

  let currentPassword = isolatedEnv.ADMIN_PASSWORD;
  const sensitiveArtifacts = [isolatedEnv.ADMIN_PASSWORD];

  try {
    await waitForHttpReady(siteUrl);

    // 1. Restricted onboarding checks when totpEnabled === false
    const loginUnenrolled = await req(siteUrl, "/api/auth/login", {
      method: "POST",
      body: { email: isolatedEnv.ADMIN_EMAIL, password: currentPassword },
    });
    assert.equal(loginUnenrolled.status, 200);
    assert.equal(loginUnenrolled.body.requires2FA, false);
    assert.equal(loginUnenrolled.body.requires2FAEnrollment, true);
    const unenrolledAuth = buildAuthFromCookies(loginUnenrolled.cookies);

    const secStatus1 = await req(siteUrl, "/api/admin/security", { auth: unenrolledAuth });
    assert.equal(secStatus1.status, 200);
    assert.equal(secStatus1.body.account.totpEnabled, false);
    assert.equal(secStatus1.body.account.restrictedOnboarding, true);
    assert.equal(secStatus1.body.configuration.totpKeyConfigured, true);
    assert.equal(secStatus1.body.configuration.auditSaltConfigured, true);

    const restrictedChecks = [
      await req(siteUrl, "/api/auth/reauthenticate", {
        method: "POST",
        auth: unenrolledAuth,
        body: { action: "RESUME_REPLACE", password: currentPassword, code: "123456" },
      }),
      await req(siteUrl, "/api/admin/security/password", {
        method: "POST",
        auth: unenrolledAuth,
        body: { newPassword: "BrandNewStrongPassword#2026" },
      }),
      await req(siteUrl, "/api/admin/security/sessions/revoke-other", {
        method: "POST",
        auth: unenrolledAuth,
      }),
      await req(siteUrl, "/api/admin/security/sessions/revoke-all", {
        method: "POST",
        auth: unenrolledAuth,
      }),
      await req(siteUrl, "/api/admin/resume", {
        method: "POST",
        auth: unenrolledAuth,
      }),
    ];

    for (const r of restrictedChecks) {
      assert.equal(r.status, 403, `Expected 403 MFA_ENROLLMENT_REQUIRED, got ${r.status}`);
      assert.equal(r.body.code, "MFA_ENROLLMENT_REQUIRED");
    }
    pass("onboarding.restrictedWithout2FA");

    // 2. Enrollment security: requires password, rejects expired pending secret & invalid OTP
    const enrollNoPw = await req(siteUrl, "/api/admin/security/2fa/enroll", {
      method: "POST",
      auth: unenrolledAuth,
      body: { password: "" },
    });
    assert.equal(enrollNoPw.status, 400);

    const enrollWrongPw = await req(siteUrl, "/api/admin/security/2fa/enroll", {
      method: "POST",
      auth: unenrolledAuth,
      body: { password: "WrongPassword#123456" },
    });
    assert.equal(enrollWrongPw.status, 401);

    const enrollStart = await req(siteUrl, "/api/admin/security/2fa/enroll", {
      method: "POST",
      auth: unenrolledAuth,
      body: { password: currentPassword },
    });
    assert.equal(enrollStart.status, 200);
    assert.ok(enrollStart.body.qrDataUrl.startsWith("data:image/png;base64,"));
    assert.ok(!enrollStart.body.qrDataUrl.includes("http"));
    assert.ok(enrollStart.body.manualSecret.length >= 20);
    sensitiveArtifacts.push(enrollStart.body.manualSecret.replace(/\s+/g, ""));

    // Expire pending setup artificially and confirm rejection
    await db.admin.update({
      where: { id: adminBaseline.id },
      data: { totpPendingExpiresAt: new Date(Date.now() - 5_000) },
    });
    const verifyExpiredSetup = await req(siteUrl, "/api/admin/security/2fa/verify-enroll", {
      method: "POST",
      auth: unenrolledAuth,
      body: { code: makeTotp(enrollStart.body.manualSecret, stepTimestampMs(0)) },
    });
    assert.equal(verifyExpiredSetup.status, 400);
    assert.equal(verifyExpiredSetup.body.code, "MFA_PENDING_EXPIRED");

    // Restart clean enrollment, test invalid OTP then valid OTP (delta -1 so future step tests stay valid!)
    const enrollStart2 = await req(siteUrl, "/api/admin/security/2fa/enroll", {
      method: "POST",
      auth: unenrolledAuth,
      body: { password: currentPassword },
    });
    assert.equal(enrollStart2.status, 200);
    const activeSecretA = enrollStart2.body.manualSecret.replace(/\s+/g, "");
    sensitiveArtifacts.push(activeSecretA);

    const badEnrollOtp = await req(siteUrl, "/api/admin/security/2fa/verify-enroll", {
      method: "POST",
      auth: unenrolledAuth,
      body: { code: "000000" },
    });
    assert.equal(badEnrollOtp.status, 400);

    // Use stepOffset = -1 first (lastTotpStep = currentStep - 1, still accepted by window: 1!)
    const enrollVerify = await req(siteUrl, "/api/admin/security/2fa/verify-enroll", {
      method: "POST",
      auth: unenrolledAuth,
      body: { code: makeTotp(activeSecretA, stepTimestampMs(-1)) },
    });
    assert.equal(enrollVerify.status, 200);
    assert.equal(enrollVerify.body.requiresRelogin, true);
    assert.equal(enrollVerify.body.recoveryCodes.length, 10);
    const recoveryBatchA = enrollVerify.body.recoveryCodes;
    sensitiveArtifacts.push(...recoveryBatchA);

    // Verify pre-enrollment session was immediately revoked on MFA activation
    const postEnrollOldSess = await req(siteUrl, "/api/admin/security", { auth: unenrolledAuth });
    assert.equal(postEnrollOldSess.status, 401);
    pass("enroll.validationExpiryActivationAndSessionRevoke");

    // 3. Two-step login gating + challenge cookie isolation
    const step1 = await req(siteUrl, "/api/auth/login", {
      method: "POST",
      body: { email: isolatedEnv.ADMIN_EMAIL, password: currentPassword },
    });
    assert.equal(step1.status, 200);
    assert.equal(step1.body.requires2FA, true);
    assert.equal(step1.cookies.ankit_admin_session, undefined, "Must NOT issue session cookie before 2FA");
    assert.ok(step1.cookies.ankit_2fa_challenge, "Must set HTTP-only 2FA challenge cookie");
    const challengeCookieA = `ankit_2fa_challenge=${step1.cookies.ankit_2fa_challenge}`;

    const dashboardChallengeOnly = await req(siteUrl, "/admin/dashboard", {
      cookieHeader: challengeCookieA,
      redirect: "manual",
    });
    assert.ok([302, 303, 307].includes(dashboardChallengeOnly.status));

    const apiChallengeOnly = await req(siteUrl, "/api/admin/projects", {
      cookieHeader: challengeCookieA,
    });
    assert.equal(apiChallengeOnly.status, 401);

    // Verify expired challenge rejected
    const expiredLogin = await req(siteUrl, "/api/auth/login", {
      method: "POST",
      body: { email: isolatedEnv.ADMIN_EMAIL, password: currentPassword },
    });
    const expChallengeId = expiredLogin.cookies.ankit_2fa_challenge.split(".")[0];
    await db.authChallenge.update({
      where: { id: expChallengeId },
      data: { expiresAt: new Date(Date.now() - 5_000) },
    });
    const verifyExpiredChal = await req(siteUrl, "/api/auth/verify-2fa", {
      method: "POST",
      cookieHeader: `ankit_2fa_challenge=${expiredLogin.cookies.ankit_2fa_challenge}`,
      body: { code: makeTotp(activeSecretA, stepTimestampMs(0)) },
    });
    assert.equal(verifyExpiredChal.status, 401);

    // Verify valid OTP completes challenge cleanly (uses stepOffset 0)
    const step0Code = makeTotp(activeSecretA, stepTimestampMs(0));
    sensitiveArtifacts.push(step0Code);
    const verifyOk = await req(siteUrl, "/api/auth/verify-2fa", {
      method: "POST",
      cookieHeader: challengeCookieA,
      body: { code: step0Code },
    });
    assert.equal(verifyOk.status, 200);
    assert.equal(verifyOk.body.method, "totp");
    const authSess1 = buildAuthFromCookies(verifyOk.cookies);

    // Reusing the same consumed challenge cookie fails
    const reuseChallenge = await req(siteUrl, "/api/auth/verify-2fa", {
      method: "POST",
      cookieHeader: challengeCookieA,
      body: { code: step0Code },
    });
    assert.equal(reuseChallenge.status, 401);
    pass("login.twoStepGateAndChallengeLifecycle");

    // Reset OTP rate limit bucket so all 3 concurrent requests hit PostgreSQL row locks cleanly
    await db.rateLimitBucket.deleteMany({
      where: { OR: [{ key: { startsWith: "otp:" } }, { key: { startsWith: "login_" } }] },
    });

    // 4. OTP replay rejection & concurrent Promise.all race protection
    const chalReplay = await req(siteUrl, "/api/auth/login", {
      method: "POST",
      body: { email: isolatedEnv.ADMIN_EMAIL, password: currentPassword },
    });
    const replayAttempt = await req(siteUrl, "/api/auth/verify-2fa", {
      method: "POST",
      cookieHeader: `ankit_2fa_challenge=${chalReplay.cookies.ankit_2fa_challenge}`,
      body: { code: step0Code },
    });
    assert.equal(replayAttempt.status, 401);
    assert.equal(replayAttempt.body.code, "OTP_REPLAY_BLOCKED");

    // Prepare 3 parallel challenges firing the SAME +1 future TOTP step concurrently
    const raceLogins = await Promise.all([
      req(siteUrl, "/api/auth/login", {
        method: "POST",
        body: { email: isolatedEnv.ADMIN_EMAIL, password: currentPassword },
      }),
      req(siteUrl, "/api/auth/login", {
        method: "POST",
        body: { email: isolatedEnv.ADMIN_EMAIL, password: currentPassword },
      }),
      req(siteUrl, "/api/auth/login", {
        method: "POST",
        body: { email: isolatedEnv.ADMIN_EMAIL, password: currentPassword },
      }),
    ]);
    const stepPlus1Code = makeTotp(activeSecretA, stepTimestampMs(1));
    sensitiveArtifacts.push(stepPlus1Code);

    const raceOutcomes = await Promise.all(
      raceLogins.map((r) =>
        req(siteUrl, "/api/auth/verify-2fa", {
          method: "POST",
          cookieHeader: `ankit_2fa_challenge=${r.cookies.ankit_2fa_challenge}`,
          body: { code: stepPlus1Code },
        })
      )
    );
    const raceSuccessCount = raceOutcomes.filter((r) => r.status === 200).length;
    const raceBlockedCount = raceOutcomes.filter((r) => r.status === 401).length;
    assert.equal(raceSuccessCount, 1, `Expected strictly 1 winner in concurrent OTP race, got ${raceSuccessCount}`);
    assert.equal(raceBlockedCount, 2);
    const authSess2 = buildAuthFromCookies(raceOutcomes.find((r) => r.status === 200).cookies);
    pass("otp.replayAndConcurrentRaceBlocked");

    // 5. OTP rate limiting enforcement
    const rateChal = await req(siteUrl, "/api/auth/login", {
      method: "POST",
      body: { email: isolatedEnv.ADMIN_EMAIL, password: currentPassword },
    });
    const rateCookie = `ankit_2fa_challenge=${rateChal.cookies.ankit_2fa_challenge}`;
    let hitOtp429 = false;
    for (let i = 0; i < 8; i++) {
      const r = await req(siteUrl, "/api/auth/verify-2fa", {
        method: "POST",
        cookieHeader: rateCookie,
        body: { code: "000001" },
      });
      if (r.status === 429) {
        assert.ok(Number(r.headers.get("retry-after")) >= 1);
        hitOtp429 = true;
        break;
      }
    }
    assert.ok(hitOtp429, "Expected 429 rate limit on repeated verify-2fa failures");
    // Reset buckets before recovery/step-up/password functional verification sections
    await db.rateLimitBucket.deleteMany({});
    pass("otp.verifyRateLimited");

    // 6. Recovery code login, concurrent replay race, & regeneration invalidation
    const recLogins = await Promise.all([
      req(siteUrl, "/api/auth/login", {
        method: "POST",
        body: { email: isolatedEnv.ADMIN_EMAIL, password: currentPassword },
      }),
      req(siteUrl, "/api/auth/login", {
        method: "POST",
        body: { email: isolatedEnv.ADMIN_EMAIL, password: currentPassword },
      }),
    ]);
    const recCode0 = recoveryBatchA[0];
    const recRace = await Promise.all(
      recLogins.map((r) =>
        req(siteUrl, "/api/auth/verify-2fa", {
          method: "POST",
          cookieHeader: `ankit_2fa_challenge=${r.cookies.ankit_2fa_challenge}`,
          body: { recoveryCode: recCode0 },
        })
      )
    );
    assert.equal(recRace.filter((r) => r.status === 200).length, 1, "Recovery code allowed multiple concurrent uses");
    assert.equal(recRace.filter((r) => r.status === 401).length, 1);

    // Reauthenticate via unused recoveryCode[1] to regenerate all 10 codes
    const reauthRegen = await req(siteUrl, "/api/auth/reauthenticate", {
      method: "POST",
      auth: authSess1,
      body: {
        action: "RECOVERY_REGENERATE",
        password: currentPassword,
        recoveryCode: recoveryBatchA[1],
      },
    });
    assert.equal(reauthRegen.status, 200);
    sensitiveArtifacts.push(reauthRegen.body.grantToken);

    const regenRes = await req(siteUrl, "/api/admin/security/recovery-codes/regenerate", {
      method: "POST",
      auth: authSess1,
      stepUpToken: reauthRegen.body.grantToken,
    });
    assert.equal(regenRes.status, 200);
    assert.equal(regenRes.body.recoveryCodes.length, 10);
    const recoveryBatchB = regenRes.body.recoveryCodes;
    sensitiveArtifacts.push(...recoveryBatchB);

    // Old recovery code [2] must fail now; new code [0] succeeds
    const oldRecLogin = await req(siteUrl, "/api/auth/login", {
      method: "POST",
      body: { email: isolatedEnv.ADMIN_EMAIL, password: currentPassword },
    });
    const oldRecAttempt = await req(siteUrl, "/api/auth/verify-2fa", {
      method: "POST",
      cookieHeader: `ankit_2fa_challenge=${oldRecLogin.cookies.ankit_2fa_challenge}`,
      body: { recoveryCode: recoveryBatchA[2] },
    });
    assert.equal(oldRecAttempt.status, 401);

    const newRecOk = await req(siteUrl, "/api/auth/verify-2fa", {
      method: "POST",
      cookieHeader: `ankit_2fa_challenge=${oldRecLogin.cookies.ankit_2fa_challenge}`,
      body: { recoveryCode: recoveryBatchB[0] },
    });
    assert.equal(newRecOk.status, 200);
    pass("recovery.singleUseRaceAndRegeneration");

    // 7. Scoped single-use Step-Up Grant + Resume guard (without altering protected Blob)
    const noStepUpRevoke = await req(siteUrl, "/api/admin/security/sessions/revoke-other", {
      method: "POST",
      auth: authSess1,
    });
    assert.equal(noStepUpRevoke.status, 428);
    assert.equal(noStepUpRevoke.body.code, "STEPUP_REQUIRED");

    const pwOnlyReauth = await req(siteUrl, "/api/auth/reauthenticate", {
      method: "POST",
      auth: authSess1,
      body: { action: "SESSIONS_REVOKE_OTHER", password: currentPassword },
    });
    assert.equal(pwOnlyReauth.status, 400);

    // Mint grant for PASSWORD_CHANGE on sess1, verify wrong action & cross-session fail
    const reauthPwGrant = await req(siteUrl, "/api/auth/reauthenticate", {
      method: "POST",
      auth: authSess1,
      body: {
        action: "PASSWORD_CHANGE",
        password: currentPassword,
        recoveryCode: recoveryBatchB[1],
      },
    });
    assert.equal(reauthPwGrant.status, 200);
    const pwGrant = reauthPwGrant.body.grantToken;

    const wrongActionRevoke = await req(siteUrl, "/api/admin/security/sessions/revoke-other", {
      method: "POST",
      auth: authSess1,
      stepUpToken: pwGrant,
    });
    assert.equal(wrongActionRevoke.status, 403);
    assert.equal(wrongActionRevoke.body.code, "STEPUP_INVALID");

    const crossSessionPw = await req(siteUrl, "/api/admin/security/password", {
      method: "POST",
      auth: authSess2,
      stepUpToken: pwGrant,
      body: { newPassword: "AnotherValidStrongPass#2026" },
    });
    assert.equal(crossSessionPw.status, 403);
    assert.equal(crossSessionPw.body.code, "STEPUP_INVALID");

    // Resume route requires RESUME_REPLACE grant; non-PDF after grant verifies consumption cleanly without touching Blob
    const resumeNoGrant = await req(siteUrl, "/api/admin/resume", {
      method: "POST",
      auth: authSess1,
    });
    assert.equal(resumeNoGrant.status, 428);

    const resumeWrongGrant = await req(siteUrl, "/api/admin/resume", {
      method: "POST",
      auth: authSess1,
      stepUpToken: pwGrant,
    });
    assert.equal(resumeWrongGrant.status, 403);

    const reauthResume = await req(siteUrl, "/api/auth/reauthenticate", {
      method: "POST",
      auth: authSess1,
      body: {
        action: "RESUME_REPLACE",
        password: currentPassword,
        recoveryCode: recoveryBatchB[2],
      },
    });
    assert.equal(reauthResume.status, 200);
    const fakeForm = new FormData();
    fakeForm.append("file", new Blob(["not a pdf"], { type: "text/plain" }), "probe.txt");
    const resumeConsumed = await req(siteUrl, "/api/admin/resume", {
      method: "POST",
      auth: authSess1,
      stepUpToken: reauthResume.body.grantToken,
      formData: fakeForm,
    });
    assert.equal(resumeConsumed.status, 400, "Grant should pass step-up and reach PDF validator");

    const resumeGrantReplay = await req(siteUrl, "/api/admin/resume", {
      method: "POST",
      auth: authSess1,
      stepUpToken: reauthResume.body.grantToken,
    });
    assert.equal(resumeGrantReplay.status, 403, "Reused step-up grant must fail");
    pass("stepUp.scopedSingleUseAndResumeGuard");

    // 8. Password policy (>72 UTF-8 bytes rejection, short rejection, reuse rejection, session invalidation)
    const tooShortPw = await req(siteUrl, "/api/admin/security/password", {
      method: "POST",
      auth: authSess1,
      stepUpToken: pwGrant,
      body: { newPassword: "Short#12345" },
    });
    assert.equal(tooShortPw.status, 400);

    const tooLong73Bytes = await req(siteUrl, "/api/admin/security/password", {
      method: "POST",
      auth: authSess1,
      stepUpToken: pwGrant,
      body: { newPassword: "Aa1!" + "x".repeat(69) }, // 73 bytes
    });
    assert.equal(tooLong73Bytes.status, 400);

    const reusePw = await req(siteUrl, "/api/admin/security/password", {
      method: "POST",
      auth: authSess1,
      stepUpToken: pwGrant,
      body: { newPassword: currentPassword },
    });
    assert.equal(reusePw.status, 400);
    assert.equal(reusePw.body.code, "PASSWORD_REUSE_BLOCKED");

    const rotatedPassword = "RotatedAdminStrongPass#2026!";
    sensitiveArtifacts.push(rotatedPassword);
    const pwChanged = await req(siteUrl, "/api/admin/security/password", {
      method: "POST",
      auth: authSess1,
      stepUpToken: pwGrant,
      body: { newPassword: rotatedPassword },
    });
    assert.equal(pwChanged.status, 200);
    assert.equal(pwChanged.body.requiresRelogin, true);

    // Prior sessions must fail immediately
    assert.equal((await req(siteUrl, "/api/admin/security", { auth: authSess1 })).status, 401);
    assert.equal((await req(siteUrl, "/api/admin/security", { auth: authSess2 })).status, 401);

    // Old password fails; rotated password + recovery code logs in cleanly
    const oldPwLogin = await req(siteUrl, "/api/auth/login", {
      method: "POST",
      body: { email: isolatedEnv.ADMIN_EMAIL, password: currentPassword },
    });
    assert.equal(oldPwLogin.status, 401);

    currentPassword = rotatedPassword;
    const newPwLogin = await req(siteUrl, "/api/auth/login", {
      method: "POST",
      body: { email: isolatedEnv.ADMIN_EMAIL, password: currentPassword },
    });
    assert.equal(newPwLogin.status, 200);
    const verifyNewPwLogin = await req(siteUrl, "/api/auth/verify-2fa", {
      method: "POST",
      cookieHeader: `ankit_2fa_challenge=${newPwLogin.cookies.ankit_2fa_challenge}`,
      body: { recoveryCode: recoveryBatchB[3] },
    });
    assert.equal(verifyNewPwLogin.status, 200);
    const authSess3 = buildAuthFromCookies(verifyNewPwLogin.cookies);
    pass("password.policyMax72BytesReuseAndSessionRevocation");

    // 9. MFA Replace (disallows recovery code!) & MFA Disable (requires step-up, rejects password-only)
    // Clear prior test buckets so functional replace/disable flow runs deterministically
    await db.rateLimitBucket.deleteMany({});
    const replaceReauthRec = await req(siteUrl, "/api/auth/reauthenticate", {
      method: "POST",
      auth: authSess3,
      body: {
        action: "MFA_REPLACE",
        password: currentPassword,
        recoveryCode: recoveryBatchB[4],
      },
    });
    assert.equal(replaceReauthRec.status, 401, "MFA_REPLACE must disallow recovery codes");

    // Use stepOffset = 0 safely by advancing DB step guard or using valid unused +1 if needed:
    // Here we check live TOTP step by setting lastTotpStep to currentStep - 1 in isolated test DB
    await db.admin.update({
      where: { id: adminBaseline.id },
      data: { lastTotpStep: Math.floor(Date.now() / 30_000) - 2 },
    });

    const replaceReauthOtp = await req(siteUrl, "/api/auth/reauthenticate", {
      method: "POST",
      auth: authSess3,
      body: {
        action: "MFA_REPLACE",
        password: currentPassword,
        code: makeTotp(activeSecretA, stepTimestampMs(0)),
      },
    });
    assert.equal(replaceReauthOtp.status, 200);

    const replaceStart = await req(siteUrl, "/api/admin/security/2fa/replace", {
      method: "POST",
      auth: authSess3,
      stepUpToken: replaceReauthOtp.body.grantToken,
      body: {},
    });
    assert.equal(replaceStart.status, 200);
    const activeSecretB = replaceStart.body.manualSecret.replace(/\s+/g, "");
    assert.notEqual(activeSecretB, activeSecretA);
    sensitiveArtifacts.push(activeSecretB);

    const replaceVerify = await req(siteUrl, "/api/admin/security/2fa/replace/verify", {
      method: "POST",
      auth: authSess3,
      body: { code: makeTotp(activeSecretB, stepTimestampMs(-1)) },
    });
    assert.equal(replaceVerify.status, 200);
    assert.equal(replaceVerify.body.requiresRelogin, true);
    const recoveryBatchC = replaceVerify.body.recoveryCodes;
    sensitiveArtifacts.push(...recoveryBatchC);

    // Log back in with new authenticator secret B
    const loginB = await req(siteUrl, "/api/auth/login", {
      method: "POST",
      body: { email: isolatedEnv.ADMIN_EMAIL, password: currentPassword },
    });
    const verifyB = await req(siteUrl, "/api/auth/verify-2fa", {
      method: "POST",
      cookieHeader: `ankit_2fa_challenge=${loginB.cookies.ankit_2fa_challenge}`,
      body: { code: makeTotp(activeSecretB, stepTimestampMs(0)) },
    });
    assert.equal(verifyB.status, 200);
    const authSess4 = buildAuthFromCookies(verifyB.cookies);

    // Disable without step-up fails with 428
    const disableNoStepUp = await req(siteUrl, "/api/admin/security/2fa/disable", {
      method: "POST",
      auth: authSess4,
      body: { password: currentPassword },
    });
    assert.equal(disableNoStepUp.status, 428);

    const disableReauth = await req(siteUrl, "/api/auth/reauthenticate", {
      method: "POST",
      auth: authSess4,
      body: {
        action: "MFA_DISABLE",
        password: currentPassword,
        recoveryCode: recoveryBatchC[0],
      },
    });
    assert.equal(disableReauth.status, 200);

    const disableOk = await req(siteUrl, "/api/admin/security/2fa/disable", {
      method: "POST",
      auth: authSess4,
      stepUpToken: disableReauth.body.grantToken,
    });
    assert.equal(disableOk.status, 200);
    assert.equal((await req(siteUrl, "/api/admin/security", { auth: authSess4 })).status, 401);
    pass("mfa.replaceAndDisableProtection");

    // 10. CSRF check on all new routes + AuditLog pagination & zero secret leakage check
    const postDisableLogin = await req(siteUrl, "/api/auth/login", {
      method: "POST",
      body: { email: isolatedEnv.ADMIN_EMAIL, password: currentPassword },
    });
    const authFinal = buildAuthFromCookies(postDisableLogin.cookies);

    const csrfChecks = [
      await req(siteUrl, "/api/auth/verify-2fa", {
        method: "POST",
        origin: "https://evil.example",
        body: { code: "123456" },
      }),
      await req(siteUrl, "/api/auth/reauthenticate", {
        method: "POST",
        auth: authFinal,
        skipCsrf: true,
        body: { action: "RESUME_REPLACE", password: currentPassword, code: "123456" },
      }),
      await req(siteUrl, "/api/admin/security/2fa/enroll", {
        method: "POST",
        auth: authFinal,
        skipCsrf: true,
        body: { password: currentPassword },
      }),
      await req(siteUrl, "/api/admin/security/password", {
        method: "POST",
        auth: authFinal,
        skipCsrf: true,
        body: { newPassword: "AnotherStrongPassword#2026" },
      }),
      await req(siteUrl, "/api/admin/security/recovery-codes/regenerate", {
        method: "POST",
        auth: authFinal,
        skipCsrf: true,
      }),
      await req(siteUrl, "/api/admin/security/2fa/disable", {
        method: "POST",
        auth: authFinal,
        skipCsrf: true,
      }),
    ];
    for (const c of csrfChecks) {
      assert.equal(c.status, 403, `Expected 403 CSRF rejection, got ${c.status}`);
    }

    const auditPage1 = await req(
      siteUrl,
      "/api/admin/security/audit?page=1&limit=10&action=MFA_ENROLL_COMPLETED",
      { auth: authFinal }
    );
    assert.equal(auditPage1.status, 200);
    assert.ok(auditPage1.body.logs.length >= 1);
    assert.ok(auditPage1.body.pagination.total >= 1);

    const allAuditRows = await db.auditLog.findMany({
      where: { adminId: adminBaseline.id },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    const serializedAudit = JSON.stringify(allAuditRows);
    for (const secretItem of sensitiveArtifacts) {
      if (secretItem && secretItem.length >= 6) {
        assert.equal(
          serializedAudit.includes(secretItem),
          false,
          `Sensitive artifact leaked inside AuditLog!`
        );
      }
    }
    pass("csrf.andAuditLogSanitizationPagination");

    console.log(JSON.stringify({ ok: true, passedCount: results.length, checks: results }, null, 2));
  } finally {
    serverProc.kill("SIGTERM");
    await delay(300);

    // Restore baseline test Admin record cleanly so subsequent suites & browser start deterministically
    await db.$transaction([
      db.rateLimitBucket.deleteMany({}),
      db.sensitiveActionGrant.deleteMany({ where: { adminId: adminBaseline.id } }),
      db.authChallenge.deleteMany({ where: { adminId: adminBaseline.id } }),
      db.recoveryCode.deleteMany({ where: { adminId: adminBaseline.id } }),
      db.adminSession.deleteMany({ where: { adminId: adminBaseline.id } }),
      db.admin.update({
        where: { id: adminBaseline.id },
        data: {
          passwordHash: adminBaseline.passwordHash,
          sessionVersion: adminBaseline.sessionVersion + 1,
          totpEnabled: adminBaseline.totpEnabled,
          totpSecretEnc: adminBaseline.totpSecretEnc,
          totpPendingEnc: null,
          totpPendingExpiresAt: null,
          totpPendingMode: null,
          lastTotpStep: adminBaseline.lastTotpStep,
          failedLoginCount: 0,
          lockedUntil: null,
        },
      }),
    ]);

    await db.$disconnect();
    if (serverStderr.length > 0) {
      const joined = serverStderr.join("");
      if (joined.trim()) {
        console.error("[server stderr]", joined);
      }
    }
  }
}

run().catch((err) => {
  console.error("Phase 8C.2B security test failed:", err);
  process.exit(1);
});
