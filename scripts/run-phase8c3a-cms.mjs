import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import * as OTPAuth from "otpauth";
import { PrismaClient } from "@prisma/client";

const VALID_PNG_BYTES = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAALElEQVR42mNgYGD4z8DAwMiAAxjRBJjQBTDCJYgpwCUIK8AmCCnAJQgpwAUAc9YIAf/0+3IAAAAASUVORK5CYII=",
  "base64"
);

function runPreflightCheck() {
  const stdout = execFileSync(
    "npx",
    ["tsx", "scripts/verify-test-env.ts", "--require-mutations", "--json"],
    { cwd: process.cwd(), encoding: "utf8" }
  );
  const parsed = JSON.parse(stdout);
  if (!parsed.ok) {
    throw new Error(`Isolation preflight failed: ${parsed.errors.join("; ")}`);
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
      // Wait for boot
    }
    await delay(350);
  }
  throw new Error(`Timed out waiting for isolated server at ${baseUrl}`);
}

function extractCookies(res) {
  const headers =
    typeof res.headers.getSetCookie === "function"
      ? res.headers.getSetCookie()
      : [res.headers.get("set-cookie")].filter(Boolean);
  const out = {};
  for (const h of headers) {
    const pair = h.split(";")[0];
    const idx = pair.indexOf("=");
    if (idx > 0) out[pair.slice(0, idx).trim()] = pair.slice(idx + 1).trim();
  }
  return out;
}

function authFromCookies(c) {
  assert.ok(c.ankit_admin_session && c.ankit_admin_csrf, "Expected session + CSRF cookies");
  return {
    cookieHeader: `ankit_admin_session=${c.ankit_admin_session}; ankit_admin_csrf=${c.ankit_admin_csrf}`,
    csrfToken: c.ankit_admin_csrf,
  };
}

async function req(baseUrl, pathname, opts = {}) {
  const headers = {
    Connection: "close",
    ...(opts.auth ? { Cookie: opts.auth.cookieHeader } : {}),
    ...(opts.cookieHeader ? { Cookie: opts.cookieHeader } : {}),
    ...(!opts.skipCsrf && opts.auth?.csrfToken ? { "X-CSRF-Token": opts.auth.csrfToken } : {}),
    ...(opts.stepUpToken ? { "X-Step-Up-Token": opts.stepUpToken } : {}),
    ...(opts.origin ? { Origin: opts.origin } : {}),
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
    headers,
    body,
  });

  const ct = res.headers.get("content-type") || "";
  let parsed = null;
  if (ct.includes("application/json")) {
    parsed = await res.json().catch(() => null);
  } else {
    const ab = await res.arrayBuffer();
    parsed = Buffer.from(ab);
  }

  return {
    status: res.status,
    headers: res.headers,
    cookies: extractCookies(res),
    body: parsed,
  };
}

function makeTotp(base32Secret, stepOffset = 0) {
  const stepMs = 30_000;
  const ts = (Math.floor(Date.now() / stepMs) + stepOffset) * stepMs + 5_000;
  return new OTPAuth.TOTP({
    issuer: "Ankit Yadav Portfolio",
    label: "Admin",
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(base32Secret.replace(/\s+/g, "").toUpperCase()),
  }).generate({ timestamp: ts });
}

async function main() {
  const preflight = runPreflightCheck();
  const initialCounts = preflight.liveProbe.counts;
  const { env: isolatedEnv, siteUrl, port } = loadTestEnvRuntime();

  const db = new PrismaClient({
    datasources: { db: { url: isolatedEnv.DATABASE_URL } },
  });

  const adminBaseline = await db.admin.findUnique({
    where: { email: isolatedEnv.ADMIN_EMAIL },
  });
  assert.ok(adminBaseline, "Admin baseline missing");

  // Reset CMS state & rate limits cleanly before running test suite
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
    db.skillItem.deleteMany({}),
    db.skillCategory.deleteMany({}),
    db.education.deleteMany({}),
    db.experienceEntry.deleteMany({}),
    db.portfolioRevision.deleteMany({}),
    db.portfolioProfile.deleteMany({}),
    db.siteSettings.deleteMany({}),
  ]);

  const uploadedTestBlobs = [];
  const results = [];
  const pass = (name) => {
    results.push({ name, passed: true });
    console.log(`[PASS] ${name}`);
  };

  const serverProc = spawn("npx", ["next", "start", "-H", "127.0.0.1", "-p", String(port)], {
    cwd: process.cwd(),
    env: isolatedEnv,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const serverLogs = [];
  serverProc.stdout.on("data", (d) => serverLogs.push(`[stdout] ${String(d)}`));
  serverProc.stderr.on("data", (d) => serverLogs.push(`[stderr] ${String(d)}`));
  serverProc.on("exit", (code, sig) => serverLogs.push(`[exit] code=${code} sig=${sig}`));

  try {
    await waitForHttpReady(siteUrl);

    // 1. Uninitialized CMS returns clean status without fabricating data
    const uninitPub = await req(siteUrl, "/api/cms");
    assert.equal(uninitPub.status, 200);
    assert.equal(uninitPub.body.status, "uninitialized");
    assert.equal(uninitPub.body.content, null);
    pass("public.uninitializedState");

    // 2. Run idempotent static migration and confirm parity + re-run non-destructive check
    execFileSync("npx", ["tsx", "scripts/migrate-static-cms.ts"], {
      cwd: process.cwd(),
      encoding: "utf8",
    });

    const pubInitial = await req(siteUrl, "/api/cms");
    assert.equal(pubInitial.status, 200);
    assert.equal(pubInitial.body.status, "published");
    assert.equal(pubInitial.body.protectedIdentity.ownerName, "Ankit Yadav");
    assert.equal(pubInitial.body.protectedIdentity.brandMark, "AY.");
    assert.equal(pubInitial.body.content.profile.designation, "Full Stack Developer");
    assert.equal(pubInitial.body.content.skills.length, 6);
    assert.equal(pubInitial.body.content.education.length, 1);
    assert.equal(pubInitial.body.content.experience.length, 0);
    pass("migration.initialParityMatchesStatic");

    // 3. Unauthenticated admin CMS endpoints return 401
    for (const p of [
      ["GET", "/api/admin/cms/profile"],
      ["PATCH", "/api/admin/cms/profile"],
      ["PATCH", "/api/admin/cms/homepage"],
      ["GET", "/api/admin/cms/settings"],
      ["PATCH", "/api/admin/cms/settings"],
      ["GET", "/api/admin/cms/preview"],
      ["GET", "/api/admin/cms/skills"],
      ["GET", "/api/admin/cms/education"],
      ["GET", "/api/admin/cms/experience"],
      ["GET", "/api/admin/cms/revisions"],
      ["POST", "/api/admin/cms/publish"],
    ]) {
      const r = await req(siteUrl, p[1], { method: p[0], body: p[0] === "GET" ? undefined : {} });
      assert.equal(r.status, 401, `Expected 401 on ${p[0]} ${p[1]}, got ${r.status}`);
    }
    pass("auth.unauthenticatedCmsRejected");

    // 4. Sign in pre-2FA -> restricted onboarding blocks sensitive CMS publishing/unpublishing/restore
    const login1 = await req(siteUrl, "/api/auth/login", {
      method: "POST",
      body: { email: isolatedEnv.ADMIN_EMAIL, password: isolatedEnv.ADMIN_PASSWORD },
    });
    const authPreMfa = authFromCookies(login1.cookies);

    for (const p of [
      ["/api/admin/cms/profile/publish", {}],
      ["/api/admin/cms/settings/publish", {}],
      ["/api/admin/cms/unpublish", { target: "profile" }],
      ["/api/admin/cms/publish", { scope: "all" }],
    ]) {
      const r = await req(siteUrl, p[0], { method: "POST", auth: authPreMfa, body: p[1] });
      assert.equal(r.status, 403, `Expected 403 MFA_ENROLLMENT_REQUIRED on ${p[0]}`);
      assert.equal(r.body.code, "MFA_ENROLLMENT_REQUIRED");
    }
    pass("security.restrictedOnboardingBlocksCmsPublish");

    // 5. CSRF checks on CMS mutations
    const noCsrf = await req(siteUrl, "/api/admin/cms/profile", {
      method: "PATCH",
      auth: authPreMfa,
      skipCsrf: true,
      body: { expectedDraftVersion: 1, location: "Bengaluru" },
    });
    assert.equal(noCsrf.status, 403);

    const crossOrigin = await req(siteUrl, "/api/admin/cms/skills/items", {
      method: "POST",
      auth: authPreMfa,
      origin: "https://attacker.example",
      body: {},
    });
    assert.equal(crossOrigin.status, 403);
    pass("security.csrfRejectedOnCmsRoutes");

    // 6. Enroll 2FA cleanly so we can obtain scoped step-up grants for CMS publish/restore
    const enrollStart = await req(siteUrl, "/api/admin/security/2fa/enroll", {
      method: "POST",
      auth: authPreMfa,
      body: { password: isolatedEnv.ADMIN_PASSWORD },
    });
    const totpSecret = enrollStart.body.manualSecret.replace(/\s+/g, "");
    const enrollVerify = await req(siteUrl, "/api/admin/security/2fa/verify-enroll", {
      method: "POST",
      auth: authPreMfa,
      body: { code: makeTotp(totpSecret, 0) },
    });
    const recoveryCodes = enrollVerify.body.recoveryCodes;

    const step1A = await req(siteUrl, "/api/auth/login", {
      method: "POST",
      body: { email: isolatedEnv.ADMIN_EMAIL, password: isolatedEnv.ADMIN_PASSWORD },
    });
    const step2A = await req(siteUrl, "/api/auth/verify-2fa", {
      method: "POST",
      cookieHeader: `ankit_2fa_challenge=${step1A.cookies.ankit_2fa_challenge}`,
      body: { recoveryCode: recoveryCodes[0] },
    });
    const authSess1 = authFromCookies(step2A.cookies);

    const step1B = await req(siteUrl, "/api/auth/login", {
      method: "POST",
      body: { email: isolatedEnv.ADMIN_EMAIL, password: isolatedEnv.ADMIN_PASSWORD },
    });
    const step2B = await req(siteUrl, "/api/auth/verify-2fa", {
      method: "POST",
      cookieHeader: `ankit_2fa_challenge=${step1B.cookies.ankit_2fa_challenge}`,
      body: { recoveryCode: recoveryCodes[1] },
    });
    const authSess2 = authFromCookies(step2B.cookies);

    let recCursor = 2;
    const getStepUpGrant = async (auth, action, resourceKey = null) => {
      await db.rateLimitBucket.deleteMany({ where: { key: { startsWith: "stepup:" } } });
      const res = await req(siteUrl, "/api/auth/reauthenticate", {
        method: "POST",
        auth,
        body: {
          action,
          ...(resourceKey ? { resourceKey } : {}),
          password: isolatedEnv.ADMIN_PASSWORD,
          recoveryCode: recoveryCodes[recCursor++],
        },
      });
      assert.equal(res.status, 200, `Expected grant for ${action}, got ${res.status}`);
      return res.body.grantToken;
    };

    // 7. Protected identity + unknown fields + unsafe URLs + executable markup rejection
    for (const reservedPayload of [
      { expectedDraftVersion: 1, ownerName: "Fake Name" },
      { expectedDraftVersion: 1, name: "Hacked" },
      { expectedDraftVersion: 1, ayMonogram: "XX." },
      { expectedDraftVersion: 1, adminEmail: "hacker@example.com" },
      { expectedDraftVersion: 1, jwtSecret: "abc" },
      { expectedDraftVersion: 1, customHtml: "<div>bad</div>" },
    ]) {
      const r = await req(siteUrl, "/api/admin/cms/profile", {
        method: "PATCH",
        auth: authSess1,
        body: reservedPayload,
      });
      assert.equal(r.status, 400);
      assert.equal(r.body.code, "PROTECTED_IDENTITY_FIELD");
    }

    const unknownField = await req(siteUrl, "/api/admin/cms/profile", {
      method: "PATCH",
      auth: authSess1,
      body: { expectedDraftVersion: 1, unknownExtraProp: "nope" },
    });
    assert.equal(unknownField.status, 400);
    assert.equal(unknownField.body.code, "UNKNOWN_FIELD_REJECTED");

    const scriptHero = await req(siteUrl, "/api/admin/cms/homepage", {
      method: "PATCH",
      auth: authSess1,
      body: { expectedDraftVersion: 1, heroHeadlineLine1: "<script>alert(1)</script> TEST" },
    });
    assert.equal(scriptHero.status, 400);

    const tooManyWordsHero = await req(siteUrl, "/api/admin/cms/homepage", {
      method: "PATCH",
      auth: authSess1,
      body: {
        expectedDraftVersion: 1,
        heroHeadlineLine2: "ONE TWO THREE FOUR FIVE SIX",
      },
    });
    assert.equal(tooManyWordsHero.status, 400);

    for (const badSocial of [
      { expectedDraftVersion: 1, githubUrl: "javascript:alert(1)" },
      { expectedDraftVersion: 1, linkedinUrl: "data:text/html,hi" },
      {
        expectedDraftVersion: 1,
        extraSocialLinks: [{ label: "Bad", url: "file:///etc/passwd" }],
      },
      {
        expectedDraftVersion: 1,
        extraSocialLinks: [{ label: "Untrusted", url: "https://untrusted-site.example/u" }],
      },
    ]) {
      const r = await req(siteUrl, "/api/admin/cms/profile", {
        method: "PATCH",
        auth: authSess1,
        body: badSocial,
      });
      assert.equal(r.status, 400);
    }
    pass("security.protectedIdentityUnknownAndUnsafeInputsRejected");

    // 8. Draft editing preserves published state + optimistic concurrency conflict + publish + preview
    const draftEdit = await req(siteUrl, "/api/admin/cms/profile", {
      method: "PATCH",
      auth: authSess1,
      body: {
        expectedDraftVersion: 1,
        designation: "Systems & Full Stack Architect",
        location: "New Delhi, India",
        publicEmail: "public.contact@example.com",
      },
    });
    assert.equal(draftEdit.status, 200);
    assert.equal(draftEdit.body.profile.draftVersion, 2);
    assert.equal(draftEdit.body.profile.hasUnpublishedChanges, true);

    // Public read MUST remain completely unchanged while only draft is updated!
    const pubWhileDraft = await req(siteUrl, "/api/cms");
    assert.equal(pubWhileDraft.body.content.profile.designation, "Full Stack Developer");
    assert.equal(pubWhileDraft.body.content.profile.location, "India");
    assert.equal(pubWhileDraft.body.content.profile.publicEmail, null);

    // Private draft preview reflects draft & forbids caching
    const previewRes = await req(siteUrl, "/api/admin/cms/preview", { auth: authSess1 });
    assert.equal(previewRes.status, 200);
    assert.match(previewRes.headers.get("cache-control") || "", /no-store/);
    assert.equal(
      previewRes.body.profile.draft.designation,
      "Systems & Full Stack Architect"
    );

    // Optimistic concurrency conflict with stale version 1
    const stalePatch = await req(siteUrl, "/api/admin/cms/profile", {
      method: "PATCH",
      auth: authSess1,
      body: { expectedDraftVersion: 1, location: "Mumbai" },
    });
    assert.equal(stalePatch.status, 409);
    assert.equal(stalePatch.body.code, "VERSION_CONFLICT");

    // Step-up cross-action & missing grant rejection on profile publish
    const pubNoGrant = await req(siteUrl, "/api/admin/cms/profile/publish", {
      method: "POST",
      auth: authSess1,
      body: {},
    });
    assert.equal(pubNoGrant.status, 428);

    const wrongActionGrant = await getStepUpGrant(authSess1, "CMS_SETTINGS_PUBLISH");
    const pubWrongGrant = await req(siteUrl, "/api/admin/cms/profile/publish", {
      method: "POST",
      auth: authSess1,
      stepUpToken: wrongActionGrant,
      body: {},
    });
    assert.equal(pubWrongGrant.status, 403);
    assert.equal(pubWrongGrant.body.code, "STEPUP_INVALID");

    // Publish with valid CMS_PROFILE_PUBLISH grant -> cross-session blocked, own session succeeds
    const validProfileGrant = await getStepUpGrant(authSess1, "CMS_PROFILE_PUBLISH");
    const crossSessPub = await req(siteUrl, "/api/admin/cms/profile/publish", {
      method: "POST",
      auth: authSess2,
      stepUpToken: validProfileGrant,
      body: {},
    });
    assert.equal(crossSessPub.status, 403);

    // Publish All with ONLY profile grant must fail (cannot bypass settings-specific CMS_SETTINGS_PUBLISH!)
    const publishAllBypassAttempt = await req(siteUrl, "/api/admin/cms/publish", {
      method: "POST",
      auth: authSess1,
      stepUpToken: validProfileGrant,
      body: { scope: "all" },
    });
    assert.equal(publishAllBypassAttempt.status, 428);
    assert.equal(publishAllBypassAttempt.body.code, "STEPUP_REQUIRED");

    const pubOk = await req(siteUrl, "/api/admin/cms/profile/publish", {
      method: "POST",
      auth: authSess1,
      stepUpToken: validProfileGrant,
      body: { expectedDraftVersion: 2 },
    });
    assert.equal(pubOk.status, 200);
    assert.equal(pubOk.body.profile.publishedVersion, 2);

    // Grant cannot be reused
    const pubReplay = await req(siteUrl, "/api/admin/cms/profile/publish", {
      method: "POST",
      auth: authSess1,
      stepUpToken: validProfileGrant,
      body: {},
    });
    assert.equal(pubReplay.status, 403);

    const pubAfter = await req(siteUrl, "/api/cms");
    assert.equal(pubAfter.body.content.profile.designation, "Systems & Full Stack Architect");
    assert.equal(pubAfter.body.content.profile.location, "New Delhi, India");
    pass("workflow.draftPrivacyConcurrencyAndScopedPublish");

    // 9. Profile Photograph upload (private draft vs published-only proxy + cross-prefix block)
    const uploadForm = new FormData();
    uploadForm.append("purpose", "PROFILE_PHOTO");
    uploadForm.append(
      "file",
      new Blob([VALID_PNG_BYTES], { type: "image/png" }),
      "profile-test.png"
    );
    const upRes = await req(siteUrl, "/api/admin/upload", {
      method: "POST",
      auth: authSess1,
      formData: uploadForm,
    });
    assert.equal(upRes.status, 201);
    assert.ok(upRes.body.pathname.startsWith("profiles/photos/"));
    uploadedTestBlobs.push(upRes.body.assetRef);

    // Cross-prefix attachment (project cover image used as profilePhotoRef) rejected
    const coverUploadForm = new FormData();
    coverUploadForm.append("purpose", "PROJECT_COVER");
    coverUploadForm.append(
      "file",
      new Blob([VALID_PNG_BYTES], { type: "image/png" }),
      "cover.png"
    );
    const coverUp = await req(siteUrl, "/api/admin/upload", {
      method: "POST",
      auth: authSess1,
      formData: coverUploadForm,
    });
    assert.equal(coverUp.status, 201);
    uploadedTestBlobs.push(coverUp.body.assetRef);

    const crossPrefixAttach = await req(siteUrl, "/api/admin/cms/profile", {
      method: "PATCH",
      auth: authSess1,
      body: { expectedDraftVersion: 2, profilePhotoRef: coverUp.body.pathname },
    });
    assert.equal(crossPrefixAttach.status, 400);

    // Attach valid draft photo -> private draft preview works, public /api/cms/profile/photo MUST still be 404!
    const attachDraftPhoto = await req(siteUrl, "/api/admin/cms/profile", {
      method: "PATCH",
      auth: authSess1,
      body: { expectedDraftVersion: 2, profilePhotoRef: upRes.body.pathname },
    });
    assert.equal(attachDraftPhoto.status, 200);

    const draftPrivRes = await req(siteUrl, upRes.body.previewUrl, { auth: authSess1 });
    assert.equal(draftPrivRes.status, 200);
    const draftUnauthRes = await req(siteUrl, upRes.body.previewUrl);
    assert.equal(draftUnauthRes.status, 401);

    const pubPhotoPrePublish = await req(siteUrl, "/api/cms/profile/photo");
    assert.equal(pubPhotoPrePublish.status, 404);

    // Publish profile -> public /api/cms/profile/photo streams 200 & public DTO omits raw Blob URL!
    const photoPubGrant = await getStepUpGrant(authSess1, "CMS_PROFILE_PUBLISH");
    await req(siteUrl, "/api/admin/cms/profile/publish", {
      method: "POST",
      auth: authSess1,
      stepUpToken: photoPubGrant,
      body: { expectedDraftVersion: 3 },
    });

    const pubWithPhoto = await req(siteUrl, "/api/cms");
    assert.equal(pubWithPhoto.body.content.profile.hasProfilePhoto, true);
    assert.match(pubWithPhoto.body.content.profile.profilePhotoUrl, /^\/api\/cms\/profile\/photo/);
    assert.equal(
      JSON.stringify(pubWithPhoto.body).includes("blob.vercel-storage.com"),
      false,
      "Raw Blob URL leaked in public CMS DTO!"
    );

    const pubPhotoLive = await req(siteUrl, "/api/cms/profile/photo");
    assert.equal(pubPhotoLive.status, 200);
    assert.equal(pubPhotoLive.headers.get("content-type"), "image/png");
    pass("media.profilePhotoDraftPreviewAndPublishedOnlyProxy");

    // 10. Revisions & Scoped Restore into Draft Only (resourceKey-bound grant + unpublish check)
    const revList = await req(siteUrl, "/api/admin/cms/revisions?entityType=PROFILE&limit=10", {
      auth: authSess1,
    });
    assert.equal(revList.status, 200);
    assert.ok(revList.body.revisions.length >= 3);
    const rev1 = revList.body.revisions.find((r) => r.revisionNumber === 1);
    const revLatest = revList.body.revisions[0];

    // Resource-scoped step-up rejection: grant minted for revLatest cannot restore rev1
    const mismatchedRevGrant = await getStepUpGrant(
      authSess1,
      "CMS_REVISION_RESTORE",
      revLatest.id
    );
    const wrongRevAttempt = await req(siteUrl, `/api/admin/cms/revisions/${rev1.id}/restore`, {
      method: "POST",
      auth: authSess1,
      stepUpToken: mismatchedRevGrant,
    });
    assert.equal(wrongRevAttempt.status, 403);
    assert.equal(wrongRevAttempt.body.code, "STEPUP_INVALID");

    const rev1Grant = await getStepUpGrant(authSess1, "CMS_REVISION_RESTORE", rev1.id);
    const restoreRes = await req(siteUrl, `/api/admin/cms/revisions/${rev1.id}/restore`, {
      method: "POST",
      auth: authSess1,
      stepUpToken: rev1Grant,
    });
    assert.equal(restoreRes.status, 200);
    assert.equal(restoreRes.body.restoredIntoDraft, true);
    assert.equal(restoreRes.body.profile.draft.designation, "Full Stack Developer");

    // Live public content remains untouched until restored draft is published!
    const liveStillV3 = await req(siteUrl, "/api/cms");
    assert.equal(liveStillV3.body.content.profile.designation, "Systems & Full Stack Architect");

    // Test Unpublish (preserving draft, clearing live)
    const unpubGrant = await getStepUpGrant(authSess1, "CMS_UNPUBLISH", "profile");
    const unpubRes = await req(siteUrl, "/api/admin/cms/unpublish", {
      method: "POST",
      auth: authSess1,
      stepUpToken: unpubGrant,
      body: { target: "profile" },
    });
    assert.equal(unpubRes.status, 200);
    const afterUnpub = await req(siteUrl, "/api/cms");
    assert.equal(afterUnpub.body.content.profile, null);
    assert.equal((await req(siteUrl, "/api/cms/profile/photo")).status, 404);
    pass("revisions.historyScopedRestoreAndUnpublish");

    // 11. Settings draft, publish + Skills CRUD/icon/ordering + Education/Experience CRUD
    const setsDraft = await req(siteUrl, "/api/admin/cms/settings", {
      method: "PATCH",
      auth: authSess1,
      body: { expectedDraftVersion: 1, accentPreset: "royal-indigo", showExperience: false },
    });
    assert.equal(setsDraft.status, 200);
    assert.equal((await req(siteUrl, "/api/cms")).body.content.settings.accentPreset, "electric-cyan");

    // Replenish recovery codes cleanly for final publish/cleanup operations
    const regenGrant = await getStepUpGrant(authSess1, "RECOVERY_REGENERATE");
    const regenRes = await req(siteUrl, "/api/admin/security/recovery-codes/regenerate", {
      method: "POST",
      auth: authSess1,
      stepUpToken: regenGrant,
    });
    const freshCodes = regenRes.body.recoveryCodes;
    let freshIdx = 0;
    const getStepUpFresh = async (action, resourceKey = null) => {
      await db.rateLimitBucket.deleteMany({ where: { key: { startsWith: "stepup:" } } });
      const res = await req(siteUrl, "/api/auth/reauthenticate", {
        method: "POST",
        auth: authSess1,
        body: {
          action,
          ...(resourceKey ? { resourceKey } : {}),
          password: isolatedEnv.ADMIN_PASSWORD,
          recoveryCode: freshCodes[freshIdx++],
        },
      });
      assert.equal(res.status, 200);
      return res.body.grantToken;
    };

    const setsPubGrant = await getStepUpFresh("CMS_SETTINGS_PUBLISH");
    const setsPub = await req(siteUrl, "/api/admin/cms/settings/publish", {
      method: "POST",
      auth: authSess1,
      stepUpToken: setsPubGrant,
      body: {},
    });
    assert.equal(setsPub.status, 200);
    assert.equal((await req(siteUrl, "/api/cms")).body.content.settings.accentPreset, "royal-indigo");

    // Skills CRUD + Invalid SVG Icon Rejection + Capacity Enforcement + GenericCode Fallback
    const skillsList = await req(siteUrl, "/api/admin/cms/skills", { auth: authSess1 });
    const cloudCat = skillsList.body.categories.find((c) => c.layerKey === "cloud");
    assert.ok(cloudCat);

    const badSkillIcon = await req(siteUrl, "/api/admin/cms/skills/items", {
      method: "POST",
      auth: authSess1,
      body: {
        categoryId: cloudCat.id,
        name: "Docker",
        iconKey: "<svg><script/></svg>",
      },
    });
    assert.equal(badSkillIcon.status, 400);

    const addCustomSkill = await req(siteUrl, "/api/admin/cms/skills/items", {
      method: "POST",
      auth: authSess1,
      body: {
        categoryId: cloudCat.id,
        name: "Docker",
        iconKey: "GenericCode",
        featured: false,
        displayOrder: 1,
      },
    });
    assert.equal(addCustomSkill.status, 201);

    // Education + Experience CRUD
    const addEdu = await req(siteUrl, "/api/admin/cms/education", {
      method: "POST",
      auth: authSess1,
      body: {
        institution: "Test Institute",
        degree: "Synthetic Diploma",
        period: "2024 - 2025",
        description: "Temporary synthetic education entry for CMS verification.",
        focusAreas: ["Testing"],
      },
    });
    assert.equal(addEdu.status, 201);

    const addExp = await req(siteUrl, "/api/admin/cms/experience", {
      method: "POST",
      auth: authSess1,
      body: {
        organization: "Synthetic Lab",
        role: "Software Engineering Intern",
        employmentType: "INTERNSHIP",
        startPeriod: "May 2025",
        endPeriod: "Jul 2025",
        description: "Synthetic experience entry verifying Experience CRUD independence from Achievements.",
        highlights: ["Built APIs"],
      },
    });
    assert.equal(addExp.status, 201);

    // Before collection publish, public skills/experience still omit Docker & Synthetic Intern!
    const pubBeforeColl = await req(siteUrl, "/api/cms");
    assert.equal(pubBeforeColl.body.content.experience.length, 0);

    // Publish collections -> appears cleanly in public GET /api/cms
    const pubColl = await req(siteUrl, "/api/admin/cms/publish", {
      method: "POST",
      auth: authSess1,
      body: { scope: "collections" },
    });
    assert.equal(pubColl.status, 200);
    const pubAfterColl = await req(siteUrl, "/api/cms");
    assert.equal(pubAfterColl.body.content.experience.length, 1);

    // Delete published experience marks deletedInDraft without altering live until publish
    const delExp = await req(siteUrl, `/api/admin/cms/experience/${addExp.body.entry.id}`, {
      method: "DELETE",
      auth: authSess1,
    });
    assert.equal(delExp.status, 200);
    assert.equal(delExp.body.deferredUntilPublish, true);
    assert.equal((await req(siteUrl, "/api/cms")).body.content.experience.length, 1);

    await req(siteUrl, `/api/admin/cms/skills/items/${addCustomSkill.body.item.id}`, {
      method: "DELETE",
      auth: authSess1,
    });
    await req(siteUrl, `/api/admin/cms/education/${addEdu.body.entry.id}`, {
      method: "DELETE",
      auth: authSess1,
    });
    await req(siteUrl, "/api/admin/cms/publish", {
      method: "POST",
      auth: authSess1,
      body: { scope: "collections" },
    });
    assert.equal((await req(siteUrl, "/api/cms")).body.content.experience.length, 0);
    pass("collections.settingsSkillsEducationAndExperienceCrud");

    // 12. Idempotent re-run must not overwrite custom admin state; AuditLog must not leak bio/secrets
    const customPatchBeforeRerun = await req(siteUrl, "/api/admin/cms/profile", {
      method: "PATCH",
      auth: authSess1,
      body: { expectedDraftVersion: 4, location: "Noida Preserved" },
    });
    assert.equal(customPatchBeforeRerun.status, 200);

    execFileSync("npx", ["tsx", "scripts/migrate-static-cms.ts"], {
      cwd: process.cwd(),
      encoding: "utf8",
    });
    const afterRerun = await req(siteUrl, "/api/admin/cms/profile", { auth: authSess1 });
    assert.equal(afterRerun.body.profile.draft.location, "Noida Preserved");

    const auditRows = await db.auditLog.findMany({
      where: { adminId: adminBaseline.id },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    const serialized = JSON.stringify(auditRows);
    assert.equal(serialized.includes(totpSecret), false);
    assert.equal(
      serialized.includes("combining frontend creativity with backend engineering"),
      false,
      "Full biography leaked in AuditLog!"
    );
    pass("migration.idempotencyAndAuditPrivacy");

    console.log(
      JSON.stringify(
        {
          ok: true,
          passedCount: results.length,
          checks: results,
        },
        null,
        2
      )
    );
  } catch (err) {
    console.error("Server logs:\n" + serverLogs.join(""));
    throw err;
  } finally {
    serverProc.kill("SIGTERM");
    await delay(400);

    // Clean uploaded test Blob images
    if (uploadedTestBlobs.length > 0 && isolatedEnv.BLOB_READ_WRITE_TOKEN) {
      try {
        const { del } = await import("@vercel/blob");
        await del(uploadedTestBlobs, { token: isolatedEnv.BLOB_READ_WRITE_TOKEN });
      } catch (err) {
        console.warn("CMS Blob cleanup warning:", err);
      }
    }

    // Restore clean baseline test CMS records (ready for Phase 8C.3B) & clean admin baseline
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
      db.skillItem.deleteMany({}),
      db.skillCategory.deleteMany({}),
      db.education.deleteMany({}),
      db.experienceEntry.deleteMany({}),
      db.portfolioRevision.deleteMany({}),
      db.portfolioProfile.deleteMany({}),
      db.siteSettings.deleteMany({}),
    ]);

    // Re-seed clean initial migrated CMS baseline for next phase (8C.3B)
    execFileSync("npx", ["tsx", "scripts/migrate-static-cms.ts"], {
      cwd: process.cwd(),
      encoding: "utf8",
    });

    const postPreflight = runPreflightCheck();
    assert.deepEqual(postPreflight.liveProbe.counts, initialCounts);
    assert.equal(postPreflight.liveProbe.testBlobStoreSampleCount, 0);

    await db.$disconnect();
  }
}

main().catch((err) => {
  console.error("Phase 8C.3A CMS test suite failed:", err);
  process.exit(1);
});
