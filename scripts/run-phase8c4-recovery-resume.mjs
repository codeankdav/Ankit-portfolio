import assert from "node:assert/strict";
import crypto from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import * as OTPAuth from "otpauth";
import { del, list, put } from "@vercel/blob";
import { PrismaClient } from "@prisma/client";

const CHROME_CANDIDATES = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
];

function makeSyntheticPdf(markerText) {
  const safe = markerText.replace(/[()\\]/g, "");
  const body = `1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >> endobj\n% ${safe}\n`;
  const pdf = `%PDF-1.4\n${body}xref\n0 4\n0000000000 65535 f \n0000000009 00000 n \n0000000058 00000 n \n0000000115 00000 n \ntrailer << /Size 4 /Root 1 0 R >>\nstartxref\n220\n%%EOF\n`;
  return Buffer.from(pdf, "utf8");
}

function sha256Hex(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function findChromePath() {
  for (const p of CHROME_CANDIDATES) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error("Chrome binary not found on macOS");
}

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
      // Wait for server boot
    }
    await delay(300);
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
    ...(opts.extraHeaders || {}),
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
  } else if (ct.includes("text/")) {
    parsed = await res.text().catch(() => "");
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

async function createCdpClient(chromePath, debugPort, baseUrl) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "phase8c4-chrome-"));
  const chromeProc = spawn(
    chromePath,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      `--remote-debugging-port=${debugPort}`,
      `--user-data-dir=${userDataDir}`,
      "about:blank",
    ],
    { stdio: "ignore" }
  );

  let wsUrl = null;
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
      const targets = await res.json();
      const target = targets.find((t) => t.type === "page");
      if (target?.webSocketDebuggerUrl) {
        wsUrl = target.webSocketDebuggerUrl;
        break;
      }
    } catch {
      // Wait for CDP
    }
    await delay(250);
  }
  if (!wsUrl) {
    chromeProc.kill("SIGTERM");
    throw new Error("Chrome CDP unavailable");
  }

  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });

  let nextId = 1;
  const pending = new Map();
  const consoleErrors = [];
  const pageErrors = [];
  const failed5xx = [];
  const externalUrls = [];

  const cdp = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });

  ws.addEventListener("message", (event) => {
    const msg = JSON.parse(String(event.data));
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
      else resolve(msg.result);
      return;
    }
    if (msg.method === "Runtime.consoleAPICalled" && msg.params?.type === "error") {
      consoleErrors.push(
        (msg.params.args || []).map((a) => a.value ?? a.description ?? "").join(" ")
      );
    } else if (msg.method === "Runtime.exceptionThrown") {
      pageErrors.push(msg.params?.exceptionDetails?.text || "Runtime exception");
    } else if (msg.method === "Network.requestWillBeSent") {
      const u = msg.params?.request?.url || "";
      if ((u.startsWith("http://") || u.startsWith("https://")) && !u.startsWith(baseUrl)) {
        externalUrls.push(u);
      }
    } else if (msg.method === "Network.responseReceived" && msg.params?.response?.status >= 500) {
      failed5xx.push(`${msg.params.response.status} ${msg.params.response.url}`);
    }
  });

  await cdp("Page.enable");
  await cdp("DOM.enable");
  await cdp("Runtime.enable");
  await cdp("Network.enable");

  const evaluate = async (expression) => {
    const res = await cdp("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
    }
    return res.result?.value;
  };

  const setInputValue = async (selector, value) => {
    const ok = await evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return false;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      setter.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    })()`);
    assert.equal(ok, true, `Input not found: ${selector}`);
  };

  const setFileInput = async (selector, filePath) => {
    const doc = await cdp("DOM.getDocument", { depth: -1 });
    const node = await cdp("DOM.querySelector", {
      nodeId: doc.root.nodeId,
      selector,
    });
    assert.ok(node.nodeId > 0, `Missing file input: ${selector}`);
    await cdp("DOM.setFileInputFiles", {
      nodeId: node.nodeId,
      files: [filePath],
    });
  };

  const setViewport = async (width, height, mobile = false) => {
    await cdp("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: mobile ? 2 : 1,
      mobile,
    });
  };

  const navigate = async (url, waitMs = 1200) => {
    await cdp("Page.navigate", { url });
    await delay(waitMs);
  };

  return {
    evaluate,
    setInputValue,
    setFileInput,
    setViewport,
    navigate,
    consoleErrors,
    pageErrors,
    failed5xx,
    externalUrls,
    close: async () => {
      ws.close();
      chromeProc.kill("SIGTERM");
      await delay(350);
      try {
        fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 4 });
      } catch {
        // Ignore
      }
    },
  };
}

async function waitForCondition(evaluate, expr, timeoutMs = 15_000, label = "condition") {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await evaluate(expr)) return;
    await delay(250);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

async function main() {
  const preflight = runPreflightCheck();
  const initialCounts = preflight.liveProbe.counts;
  const protectedResumeInfo = preflight.liveProbe.protectedResumeBaseline;
  assert.equal(preflight.liveProbe.testBlobStoreSampleCount, 0, "Expected empty test Blob store");

  const { env: isolatedEnv, siteUrl, port } = loadTestEnvRuntime();
  const db = new PrismaClient({
    datasources: { db: { url: isolatedEnv.DATABASE_URL } },
  });

  const adminBaseline = await db.admin.findUnique({
    where: { email: isolatedEnv.ADMIN_EMAIL },
  });
  assert.ok(adminBaseline, "Admin baseline missing");

  // Preserve original cloned Resume URL strictly in memory without ever fetching production Blob
  const resumeBaselineRow = await db.resume.findUnique({
    where: { id: protectedResumeInfo.id },
  });
  assert.ok(resumeBaselineRow, "Cloned Resume baseline row missing");
  const resumeVersionBaselineRows = await db.resumeVersion.findMany({
    orderBy: { versionNumber: "asc" },
  });

  // Upload isolated test active fixture PDF (v1 ACTIVE) so tests never touch production Blob
  const baselineTestPdf = makeSyntheticPdf("ISOLATED_BASELINE_ACTIVE_V1");
  const baselineTestBlob = await put(
    `resumes/isolated-baseline-v1-${Date.now()}.pdf`,
    baselineTestPdf,
    {
      access: "private",
      addRandomSuffix: true,
      contentType: "application/pdf",
      token: isolatedEnv.BLOB_READ_WRITE_TOKEN,
    }
  );
  const uploadedTestBlobs = [baselineTestBlob.url];

  // Clean isolated auth, CMS & seed isolated active ResumeVersion v1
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
    db.resumeVersion.deleteMany({}),
  ]);

  const seedV1 = await db.resumeVersion.create({
    data: {
      id: "rv_test_isolated_v1",
      versionNumber: 1,
      url: baselineTestBlob.url,
      filename: "Isolated-Baseline-v1.pdf",
      sizeBytes: baselineTestPdf.byteLength,
      checksumSha256: sha256Hex(baselineTestPdf),
      mimeType: "application/pdf",
      status: "ACTIVE",
      isActive: true,
      publishedAt: new Date(),
    },
  });
  await db.resume.update({
    where: { id: resumeBaselineRow.id },
    data: {
      url: baselineTestBlob.url,
      filename: seedV1.filename,
      activeVersionId: seedV1.id,
    },
  });

  execFileSync("npx", ["tsx", "scripts/migrate-static-cms.ts"], {
    cwd: process.cwd(),
    encoding: "utf8",
  });
  fs.rmSync(path.join(process.cwd(), ".next", "server", "route-cache"), {
    recursive: true,
    force: true,
  });

  const serverProc = spawn("npx", ["next", "start", "-H", "127.0.0.1", "-p", String(port)], {
    cwd: process.cwd(),
    env: isolatedEnv,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const serverLogs = [];
  serverProc.stdout.on("data", (d) => serverLogs.push(`[stdout] ${String(d)}`));
  serverProc.stderr.on("data", (d) => serverLogs.push(`[stderr] ${String(d)}`));

  const chromePath = findChromePath();
  const browser = await createCdpClient(chromePath, 9228, siteUrl);

  const tmpPdfPath = path.join(os.tmpdir(), `phase8c4-ui-${Date.now()}.pdf`);
  const uiDraftPdfBytes = makeSyntheticPdf("BROWSER_UI_DRAFT_PDF");
  fs.writeFileSync(tmpPdfPath, uiDraftPdfBytes);

  const results = [];
  const timings = {};
  const pass = (name) => {
    results.push({ name, passed: true });
    console.log(`[PASS] ${name}`);
  };

  try {
    await waitForHttpReady(siteUrl);

    // 0. Enroll 2FA cleanly & log in
    const loginPre = await req(siteUrl, "/api/auth/login", {
      method: "POST",
      body: { email: isolatedEnv.ADMIN_EMAIL, password: isolatedEnv.ADMIN_PASSWORD },
    });
    const authPre = authFromCookies(loginPre.cookies);
    const enrollStart = await req(siteUrl, "/api/admin/security/2fa/enroll", {
      method: "POST",
      auth: authPre,
      body: { password: isolatedEnv.ADMIN_PASSWORD },
    });
    const totpSecret = enrollStart.body.manualSecret.replace(/\s+/g, "");
    const enrollVerify = await req(siteUrl, "/api/admin/security/2fa/verify-enroll", {
      method: "POST",
      auth: authPre,
      body: { code: makeTotp(totpSecret, 0) },
    });
    let recoveryCodes = enrollVerify.body.recoveryCodes;

    const step1 = await req(siteUrl, "/api/auth/login", {
      method: "POST",
      body: { email: isolatedEnv.ADMIN_EMAIL, password: isolatedEnv.ADMIN_PASSWORD },
    });
    const step2 = await req(siteUrl, "/api/auth/verify-2fa", {
      method: "POST",
      cookieHeader: `ankit_2fa_challenge=${step1.cookies.ankit_2fa_challenge}`,
      body: { recoveryCode: recoveryCodes[0] },
    });
    assert.equal(step2.status, 200);
    const adminAuth = authFromCookies(step2.cookies);

    let recCursor = 1;
    const getStepUpGrant = async (action, resourceKey = null) => {
      if (recCursor >= recoveryCodes.length - 1) {
        // Refresh 10 fresh recovery codes deterministically using final recovery code
        await db.rateLimitBucket.deleteMany({ where: { key: { startsWith: "stepup:" } } });
        const regenGrant = await req(siteUrl, "/api/auth/reauthenticate", {
          method: "POST",
          auth: adminAuth,
          body: {
            action: "RECOVERY_REGENERATE",
            password: isolatedEnv.ADMIN_PASSWORD,
            recoveryCode: recoveryCodes[recCursor],
          },
        });
        assert.equal(regenGrant.status, 200);
        const regen = await req(siteUrl, "/api/admin/security/recovery-codes/regenerate", {
          method: "POST",
          auth: adminAuth,
          stepUpToken: regenGrant.body.grantToken,
          body: {},
        });
        assert.equal(regen.status, 200);
        recoveryCodes = regen.body.recoveryCodes;
        recCursor = 0;
      }

      await db.rateLimitBucket.deleteMany({ where: { key: { startsWith: "stepup:" } } });
      const res = await req(siteUrl, "/api/auth/reauthenticate", {
        method: "POST",
        auth: adminAuth,
        body: {
          action,
          ...(resourceKey ? { resourceKey } : {}),
          password: isolatedEnv.ADMIN_PASSWORD,
          recoveryCode: recoveryCodes[recCursor++],
        },
      });
      assert.equal(
        res.status,
        200,
        `Step-up failed for ${action}: ${res.status} ${JSON.stringify(res.body)}`
      );
      return res.body.grantToken;
    };

    // ------------------------------------------------------------------
    // 1. Draft-only Collection Snapshot Recording, Validation, Conflict & Restore
    // ------------------------------------------------------------------
    const skillsAdmin0 = await req(siteUrl, "/api/admin/cms/skills", { auth: adminAuth });
    const langCat = skillsAdmin0.body.categories.find((c) => c.layerKey === "languages");
    assert.ok(langCat);

    const addedSkill = await req(siteUrl, "/api/admin/cms/skills/items", {
      method: "POST",
      auth: adminAuth,
      body: {
        categoryId: langCat.id,
        name: "Rust",
        iconKey: "GenericCode",
        featured: true,
        displayOrder: 5,
      },
    });
    assert.equal(addedSkill.status, 201);

    const addedEdu = await req(siteUrl, "/api/admin/cms/education", {
      method: "POST",
      auth: adminAuth,
      body: {
        institution: "Phase8C4 Recovery University",
        degree: "B.Tech Honors",
        period: "2023 - 2027",
        isCurrent: true,
        description: "Collection snapshot verification baseline education record.",
        focusAreas: ["Compilers"],
        displayOrder: 2,
      },
    });
    assert.equal(addedEdu.status, 201);

    const addedExp = await req(siteUrl, "/api/admin/cms/experience", {
      method: "POST",
      auth: adminAuth,
      body: {
        organization: "Phase8C4 Recovery Labs",
        role: "Backend Engineering Intern",
        employmentType: "INTERNSHIP",
        startPeriod: "2025",
        endPeriod: null,
        isCurrent: true,
        location: "Remote",
        description: "Baseline published work experience prior to mutation.",
        highlights: ["Engineered transactional backups"],
        displayOrder: 0,
      },
    });
    assert.equal(addedExp.status, 201);

    // Measure optimized Publish All timing cleanly
    const pGrant1 = await getStepUpGrant("CMS_PROFILE_PUBLISH");
    const sGrant1 = await getStepUpGrant("CMS_SETTINGS_PUBLISH");
    const tPub0 = Date.now();
    const pubAllRes = await req(siteUrl, "/api/admin/cms/publish", {
      method: "POST",
      auth: adminAuth,
      stepUpToken: pGrant1,
      extraHeaders: { "x-settings-step-up-token": sGrant1 },
      body: { scope: "all" },
    });
    assert.equal(pubAllRes.status, 200, JSON.stringify(pubAllRes.body));
    timings.publishAllOptimizedMs = Date.now() - tPub0;

    // Mutate all 3 collections IN DRAFT ONLY after publish (unpublished divergence)
    const delSkillDraft = await req(
      siteUrl,
      `/api/admin/cms/skills/items/${addedSkill.body.item.id}`,
      { method: "DELETE", auth: adminAuth }
    );
    assert.equal(delSkillDraft.status, 200);

    const patchEduDraft = await req(
      siteUrl,
      `/api/admin/cms/education/${addedEdu.body.entry.id}`,
      {
        method: "PATCH",
        auth: adminAuth,
        body: { expectedVersion: 1, institution: "MUTATED_DRAFT_UNI" },
      }
    );
    assert.equal(patchEduDraft.status, 200);

    const patchExpDraft = await req(
      siteUrl,
      `/api/admin/cms/experience/${addedExp.body.entry.id}`,
      {
        method: "PATCH",
        auth: adminAuth,
        body: { expectedVersion: 1, organization: "MUTATED_DRAFT_LABS" },
      }
    );
    assert.equal(patchExpDraft.status, 200);

    // Inspect revisions for SKILLS, EDUCATION, EXPERIENCE, and FULL_SNAPSHOT
    const revRes = await req(siteUrl, "/api/admin/cms/revisions?limit=30", { auth: adminAuth });
    assert.equal(revRes.status, 200);
    const fullRev = revRes.body.revisions.find((r) => r.entityType === "FULL_SNAPSHOT" && r.snapshotJson?.skills);
    const skillRev = revRes.body.revisions.filter((r) => r.entityType === "SKILLS")[1];
    const eduRev = revRes.body.revisions.filter((r) => r.entityType === "EDUCATION")[1];
    const expRev = revRes.body.revisions.filter((r) => r.entityType === "EXPERIENCE")[1];
    assert.ok(fullRev && skillRev && eduRev && expRev, "Expected collection revisions + FULL_SNAPSHOT");

    // Unauthenticated & missing step-up & wrong resourceKey & version conflict checks
    const unauthRestore = await req(siteUrl, `/api/admin/cms/revisions/${skillRev.id}/restore`, {
      method: "POST",
      body: {},
    });
    assert.equal(unauthRestore.status, 401);

    const noStepRestore = await req(siteUrl, `/api/admin/cms/revisions/${skillRev.id}/restore`, {
      method: "POST",
      auth: adminAuth,
      body: {},
    });
    assert.equal(noStepRestore.status, 428);

    const wrongScopeGrant = await getStepUpGrant("CMS_REVISION_RESTORE", eduRev.id);
    const wrongScopeRestore = await req(siteUrl, `/api/admin/cms/revisions/${skillRev.id}/restore`, {
      method: "POST",
      auth: adminAuth,
      stepUpToken: wrongScopeGrant,
      body: {},
    });
    assert.equal(wrongScopeRestore.status, 403);

    // Version conflict detection on stale expectedCollectionVersionSum
    const staleConflictGrant = await getStepUpGrant("CMS_REVISION_RESTORE", skillRev.id);
    const staleConflict = await req(siteUrl, `/api/admin/cms/revisions/${skillRev.id}/restore`, {
      method: "POST",
      auth: adminAuth,
      stepUpToken: staleConflictGrant,
      body: { expectedCollectionVersionSum: 999999 },
    });
    assert.equal(staleConflict.status, 409);

    // Malformed / protected-identity tampered revision row rejected by snapshot validation
    const badRev = await db.portfolioRevision.create({
      data: {
        entityType: "EDUCATION",
        entityId: "primary",
        revisionNumber: 999,
        changeType: "DRAFT_SAVED",
        summary: "Corrupt test revision",
        snapshotJson: { entries: [{ ownerName: "Spoof", institution: "<script>bad</script>" }] },
      },
    });
    const badRevGrant = await getStepUpGrant("CMS_REVISION_RESTORE", badRev.id);
    const badRevRestore = await req(siteUrl, `/api/admin/cms/revisions/${badRev.id}/restore`, {
      method: "POST",
      auth: adminAuth,
      stepUpToken: badRevGrant,
      body: {},
    });
    assert.equal(badRevRestore.status, 400);
    await db.portfolioRevision.delete({ where: { id: badRev.id } });

    // Restore SKILLS, EDUCATION, and EXPERIENCE strictly to draft cleanly
    const curVersions = revRes.body.currentDraftVersions;
    const skGrant = await getStepUpGrant("CMS_REVISION_RESTORE", skillRev.id);
    const skRestore = await req(siteUrl, `/api/admin/cms/revisions/${skillRev.id}/restore`, {
      method: "POST",
      auth: adminAuth,
      stepUpToken: skGrant,
      body: { expectedCollectionVersionSum: curVersions.skillsVersionSum },
    });
    assert.equal(skRestore.status, 200, JSON.stringify(skRestore.body));
    assert.equal(skRestore.body.restoredIntoDraft, true);
    assert.equal(skRestore.body.publishedUnchanged, true);

    const edGrant = await getStepUpGrant("CMS_REVISION_RESTORE", eduRev.id);
    const edRestore = await req(siteUrl, `/api/admin/cms/revisions/${eduRev.id}/restore`, {
      method: "POST",
      auth: adminAuth,
      stepUpToken: edGrant,
      body: { expectedCollectionVersionSum: curVersions.educationVersionSum },
    });
    assert.equal(edRestore.status, 200);

    const exGrant = await getStepUpGrant("CMS_REVISION_RESTORE", expRev.id);
    const exRestore = await req(siteUrl, `/api/admin/cms/revisions/${expRev.id}/restore`, {
      method: "POST",
      auth: adminAuth,
      stepUpToken: exGrant,
      body: { expectedCollectionVersionSum: curVersions.experienceVersionSum },
    });
    assert.equal(exRestore.status, 200);

    // Mutate experience draft again and verify FULL_SNAPSHOT restore resets draft without touching public!
    await req(siteUrl, "/api/admin/cms/experience", {
      method: "POST",
      auth: adminAuth,
      body: {
        organization: "TEMP_UNPUBLISHED_ORG",
        role: "Temporary Draft Role",
        employmentType: "CONTRACT",
        startPeriod: "2026",
        description: "Temporary draft experience that must NOT appear on /api/cms.",
        highlights: [],
        displayOrder: 5,
      },
    });
    const revRefreshed = await req(siteUrl, "/api/admin/cms/revisions?limit=5", { auth: adminAuth });
    const fullGrant = await getStepUpGrant("CMS_REVISION_RESTORE", fullRev.id);
    const fullRestore = await req(siteUrl, `/api/admin/cms/revisions/${fullRev.id}/restore`, {
      method: "POST",
      auth: adminAuth,
      stepUpToken: fullGrant,
      body: {
        expectedCollectionVersionSum:
          revRefreshed.body.currentDraftVersions.fullSnapshotVersionSum,
      },
    });
    assert.equal(fullRestore.status, 200);
    assert.equal(fullRestore.body.publishedUnchanged, true);

    // Confirm public /api/cms NEVER exposes MUTATED_DRAFT_UNI / MUTATED_DRAFT_LABS / TEMP_UNPUBLISHED_ORG
    const pubCheckAfterRestore = await req(siteUrl, "/api/cms");
    const pubStr = JSON.stringify(pubCheckAfterRestore.body);
    assert.equal(pubStr.includes("MUTATED_DRAFT_UNI"), false);
    assert.equal(pubStr.includes("MUTATED_DRAFT_LABS"), false);
    assert.equal(pubStr.includes("TEMP_UNPUBLISHED_ORG"), false);
    pass("recovery.collectionSnapshotsDraftOnlyWithConflictAndValidation");

    // ------------------------------------------------------------------
    // 2. Legacy Direct Resume Replacement Path Disabled (POST /api/admin/resume)
    // ------------------------------------------------------------------
    const legNoGrant = await req(siteUrl, "/api/admin/resume", { method: "POST", auth: adminAuth });
    assert.equal(legNoGrant.status, 428);

    const legGrant = await getStepUpGrant("RESUME_REPLACE");
    const legPdfBytes = makeSyntheticPdf("LEGACY_BLOCKED_PDF");
    const legForm = new FormData();
    legForm.append("file", new Blob([legPdfBytes], { type: "application/pdf" }), "legacy.pdf");
    const legRes = await req(siteUrl, "/api/admin/resume", {
      method: "POST",
      auth: adminAuth,
      stepUpToken: legGrant,
      formData: legForm,
    });
    assert.equal(legRes.status, 410, "Legacy direct replacement MUST be disabled (410 Gone)");
    assert.equal(legRes.body.code, "LEGACY_RESUME_REPLACE_DISABLED");
    pass("resume.legacyDirectReplacePathDisabledSafely");

    // ------------------------------------------------------------------
    // 3. Resume Draft Upload, Integrity Metadata, Privacy & Authenticated Preview
    // ------------------------------------------------------------------
    const pdfAlpha = makeSyntheticPdf("RESUME_DRAFT_ALPHA_V2");
    const alphaSha = sha256Hex(pdfAlpha);
    const alphaForm = new FormData();
    alphaForm.append("file", new Blob([pdfAlpha], { type: "application/pdf" }), "Ankit_Resume_v2_Draft.pdf");

    const upAlpha = await req(siteUrl, "/api/admin/resume/versions", {
      method: "POST",
      auth: adminAuth,
      formData: alphaForm,
    });
    assert.equal(upAlpha.status, 201, JSON.stringify(upAlpha.body));
    const vAlpha = upAlpha.body.version;
    assert.equal(vAlpha.status, "DRAFT");
    assert.equal(vAlpha.isActive, false);
    assert.equal(vAlpha.sizeBytes, pdfAlpha.byteLength);
    assert.equal(vAlpha.checksumSha256, alphaSha);

    const rawAlphaRow = await db.resumeVersion.findUnique({ where: { id: vAlpha.id } });
    assert.ok(rawAlphaRow);
    uploadedTestBlobs.push(rawAlphaRow.url);

    // Unauthenticated preview blocked (401); authenticated preview streams PDF Alpha cleanly
    const unauthPreview = await req(siteUrl, `/api/admin/resume/versions/${vAlpha.id}/preview`);
    assert.equal(unauthPreview.status, 401);

    const authPreview = await req(siteUrl, `/api/admin/resume/versions/${vAlpha.id}/preview`, {
      auth: adminAuth,
    });
    assert.equal(authPreview.status, 200);
    assert.ok((authPreview.headers.get("content-type") || "").includes("application/pdf"));
    assert.ok((authPreview.headers.get("cache-control") || "").includes("no-store"));
    assert.equal(Buffer.compare(authPreview.body, pdfAlpha), 0, "Preview must stream exact draft PDF bytes");

    // Public /api/resume still serves isolated v1 baseline (draft remains private!)
    const pubBeforeAlpha = await req(siteUrl, "/api/resume");
    assert.equal(pubBeforeAlpha.status, 200);
    assert.equal(Buffer.compare(pubBeforeAlpha.body, baselineTestPdf), 0);
    pass("resume.draftUploadMetadataPreviewAndPrivacy");

    // ------------------------------------------------------------------
    // 4. Unauthorized Publish Rejection, Concurrent Publication Race & DB Uniqueness
    // ------------------------------------------------------------------
    const unauthPub = await req(siteUrl, `/api/admin/resume/versions/${vAlpha.id}/publish`, {
      method: "POST",
      body: {},
    });
    assert.equal(unauthPub.status, 401);

    const missingGrantPub = await req(siteUrl, `/api/admin/resume/versions/${vAlpha.id}/publish`, {
      method: "POST",
      auth: adminAuth,
      body: {},
    });
    assert.equal(missingGrantPub.status, 428);

    // Wrong resourceKey rejected (403)
    const wrongKeyPubGrant = await getStepUpGrant("RESUME_PUBLISH", seedV1.id);
    const wrongKeyPub = await req(siteUrl, `/api/admin/resume/versions/${vAlpha.id}/publish`, {
      method: "POST",
      auth: adminAuth,
      stepUpToken: wrongKeyPubGrant,
      body: {},
    });
    assert.equal(wrongKeyPub.status, 403);

    // Upload Draft Beta too
    const pdfBeta = makeSyntheticPdf("RESUME_DRAFT_BETA_V3");
    const betaForm = new FormData();
    betaForm.append("file", new Blob([pdfBeta], { type: "application/pdf" }), "Ankit_Resume_v3_Beta.pdf");
    const upBeta = await req(siteUrl, "/api/admin/resume/versions", {
      method: "POST",
      auth: adminAuth,
      formData: betaForm,
    });
    assert.equal(upBeta.status, 201);
    const vBeta = upBeta.body.version;
    const rawBetaRow = await db.resumeVersion.findUnique({ where: { id: vBeta.id } });
    uploadedTestBlobs.push(rawBetaRow.url);

    // Concurrent publication test on TWO distinct calls racing against vAlpha
    const raceGrant1 = await getStepUpGrant("RESUME_PUBLISH", vAlpha.id);
    const raceGrant2 = await getStepUpGrant("RESUME_PUBLISH", vAlpha.id);
    const [race1, race2] = await Promise.all([
      req(siteUrl, `/api/admin/resume/versions/${vAlpha.id}/publish`, {
        method: "POST",
        auth: adminAuth,
        stepUpToken: raceGrant1,
        body: { expectedVersion: vAlpha.version },
      }),
      req(siteUrl, `/api/admin/resume/versions/${vAlpha.id}/publish`, {
        method: "POST",
        auth: adminAuth,
        stepUpToken: raceGrant2,
        body: { expectedVersion: vAlpha.version },
      }),
    ]);
    const raceStatuses = [race1.status, race2.status].sort((a, b) => a - b);
    assert.deepEqual(raceStatuses, [200, 409], `Expected [200, 409] on concurrent publish race, got ${JSON.stringify(raceStatuses)}`);

    // Database-level active resume uniqueness check
    const activeRows = await db.resumeVersion.findMany({ where: { isActive: true } });
    assert.equal(activeRows.length, 1);
    assert.equal(activeRows[0].id, vAlpha.id);

    let uniqueViolationCaught = false;
    try {
      await db.resumeVersion.create({
        data: {
          versionNumber: 9999,
          url: rawBetaRow.url,
          filename: "IllegalSecondActive.pdf",
          status: "ACTIVE",
          isActive: true,
        },
      });
    } catch (e) {
      if (e?.code === "P2002") uniqueViolationCaught = true;
    }
    assert.equal(uniqueViolationCaught, true, "PostgreSQL partial unique index MUST reject second isActive=true row");

    // Public /api/resume delivery (inline + download attachment) now delivers PDF Alpha cleanly
    const pubInline = await req(siteUrl, "/api/resume");
    assert.equal(pubInline.status, 200);
    assert.ok((pubInline.headers.get("content-disposition") || "").startsWith("inline;"));
    assert.equal(Buffer.compare(pubInline.body, pdfAlpha), 0);

    const pubDl = await req(siteUrl, "/api/resume?download=1");
    assert.equal(pubDl.status, 200);
    assert.ok((pubDl.headers.get("content-disposition") || "").startsWith("attachment;"));
    assert.equal(Buffer.compare(pubDl.body, pdfAlpha), 0);

    // Previous active v1 is ARCHIVED and its Blob file is STILL intact & previewable!
    const archivedV1 = await db.resumeVersion.findUnique({ where: { id: seedV1.id } });
    assert.equal(archivedV1.status, "ARCHIVED");
    assert.equal(archivedV1.isActive, false);
    const v1PreviewAfterArchive = await req(siteUrl, `/api/admin/resume/versions/${seedV1.id}/preview`, {
      auth: adminAuth,
    });
    assert.equal(v1PreviewAfterArchive.status, 200);
    assert.equal(Buffer.compare(v1PreviewAfterArchive.body, baselineTestPdf), 0);
    pass("resume.concurrentPublishSafeActiveUniqueAndRetainedHistory");

    // ------------------------------------------------------------------
    // 5. Previous Resume Restoration (Draft-Only) + Subsequent Publish
    // ------------------------------------------------------------------
    const noGrantRestoreRv = await req(siteUrl, `/api/admin/resume/versions/${seedV1.id}/restore`, {
      method: "POST",
      auth: adminAuth,
      body: {},
    });
    assert.equal(noGrantRestoreRv.status, 428);

    const restoreV1Grant = await getStepUpGrant("RESUME_RESTORE", seedV1.id);
    const restoreV1Res = await req(siteUrl, `/api/admin/resume/versions/${seedV1.id}/restore`, {
      method: "POST",
      auth: adminAuth,
      stepUpToken: restoreV1Grant,
      body: { expectedVersion: archivedV1.version },
    });
    assert.equal(restoreV1Res.status, 201, JSON.stringify(restoreV1Res.body));
    assert.equal(restoreV1Res.body.restoredIntoDraft, true);
    assert.equal(restoreV1Res.body.publishedUnchanged, true);
    const restoredDraftRv = restoreV1Res.body.draftVersion;
    assert.equal(restoredDraftRv.status, "DRAFT");
    assert.equal(restoredDraftRv.isActive, false);
    assert.equal(restoredDraftRv.restoredFromId, seedV1.id);

    // Public /api/resume MUST STILL serve Alpha (NOT auto-published on restore!)
    const pubAfterDraftRestore = await req(siteUrl, "/api/resume");
    assert.equal(Buffer.compare(pubAfterDraftRestore.body, pdfAlpha), 0);

    // Publishing the restored draft switches /api/resume back to Baseline V1 cleanly
    const pubRestoredGrant = await getStepUpGrant("RESUME_PUBLISH", restoredDraftRv.id);
    const pubRestoredRes = await req(siteUrl, `/api/admin/resume/versions/${restoredDraftRv.id}/publish`, {
      method: "POST",
      auth: adminAuth,
      stepUpToken: pubRestoredGrant,
      body: { expectedVersion: restoredDraftRv.version },
    });
    assert.equal(pubRestoredRes.status, 200);

    const pubAfterRestoredPublish = await req(siteUrl, "/api/resume");
    assert.equal(Buffer.compare(pubAfterRestoredPublish.body, baselineTestPdf), 0);

    // Active/Archived cannot be deleted; unused Draft Beta CAN be discarded cleanly
    const delActiveBlocked = await req(siteUrl, `/api/admin/resume/versions/${restoredDraftRv.id}`, {
      method: "DELETE",
      auth: adminAuth,
    });
    assert.equal(delActiveBlocked.status, 400);

    const delArchivedBlocked = await req(siteUrl, `/api/admin/resume/versions/${vAlpha.id}`, {
      method: "DELETE",
      auth: adminAuth,
    });
    assert.equal(delArchivedBlocked.status, 400);

    const delBetaDraftOk = await req(siteUrl, `/api/admin/resume/versions/${vBeta.id}`, {
      method: "DELETE",
      auth: adminAuth,
    });
    assert.equal(delBetaDraftOk.status, 200);
    pass("resume.draftOnlyRestorePublishSwitchAndRetentionProtected");

    // ------------------------------------------------------------------
    // 6. Browser UI Verification (RevisionHistoryPanel + ResumeManager)
    // ------------------------------------------------------------------
    await browser.setViewport(1440, 900, false);
    await browser.navigate(`${siteUrl}/admin/login`, 1200);
    await browser.setInputValue('input[type="email"]', isolatedEnv.ADMIN_EMAIL);
    await browser.setInputValue('input[type="password"]', isolatedEnv.ADMIN_PASSWORD);
    await browser.evaluate(`document.querySelector("form").requestSubmit()`);

    await waitForCondition(
      browser.evaluate,
      `Boolean(document.querySelector('input[placeholder*="6-digit"], input[autocomplete="one-time-code"], input#totp-code, button')) && document.body.innerText.toLowerCase().includes("two-factor")`,
      10_000,
      "2FA login prompt"
    );

    // Switch to recovery code login or enter code
    await browser.evaluate(`(() => {
      const btn = Array.from(document.querySelectorAll("button")).find((b) =>
        (b.textContent || "").toLowerCase().includes("recovery")
      );
      if (btn) btn.click();
    })()`);
    await delay(200);
    const uiLoginRecCode = recoveryCodes[recCursor++];
    await browser.setInputValue('input[type="text"]', uiLoginRecCode);
    await browser.evaluate(`document.querySelector("form").requestSubmit()`);
    await waitForCondition(
      browser.evaluate,
      `window.location.pathname === "/admin/dashboard"`,
      12_000,
      "admin dashboard after 2FA login"
    );

    await waitForCondition(
      browser.evaluate,
      `document.querySelectorAll('aside[aria-label="Admin dashboard navigation"] nav button').length >= 10`,
      10_000,
      "dashboard sidebar"
    );

    // Check Revision History Panel UI (SKILLS / EDUCATION / EXPERIENCE filters & Restore button)
    await browser.evaluate(`(() => {
      const btns = Array.from(document.querySelectorAll('aside[aria-label="Admin dashboard navigation"] nav button'));
      btns.find((b) => (b.textContent || "").includes("Revision History"))?.click();
    })()`);
    await waitForCondition(
      browser.evaluate,
      `document.body.innerText.includes("CMS Content Revision History")`,
      8_000,
      "RevisionHistoryPanel"
    );
    const revFilterOptions = await browser.evaluate(`Array.from(document.querySelectorAll('select[aria-label="Filter revisions by entity type"] option')).map((o) => o.value)`);
    assert.ok(revFilterOptions.includes("SKILLS"));
    assert.ok(revFilterOptions.includes("EDUCATION"));
    assert.ok(revFilterOptions.includes("EXPERIENCE"));

    // Navigate to Resume Manager UI & test Upload Draft -> Preview -> Publish -> Restore -> Mobile
    await browser.evaluate(`(() => {
      const btns = Array.from(document.querySelectorAll('aside[aria-label="Admin dashboard navigation"] nav button'));
      btns.find((b) => (b.textContent || "").includes("Resume Manager"))?.click();
    })()`);
    await waitForCondition(
      browser.evaluate,
      `document.body.innerText.includes("Resume Version Management")`,
      8_000,
      "ResumeManager heading"
    );

    await browser.setFileInput("#resume-file", tmpPdfPath);
    await delay(250);
    await browser.evaluate(`(() => {
      const btn = Array.from(document.querySelectorAll("button")).find((b) =>
        (b.textContent || "").includes("Upload as Private Draft")
      );
      if (!btn) throw new Error("Missing Upload as Private Draft button");
      btn.click();
    })()`);
    await waitForCondition(
      browser.evaluate,
      `document.body.innerText.includes("Uploaded private draft")`,
      12_000,
      "UI draft PDF uploaded"
    );

    // Verify new DRAFT appears in table, open Preview modal, close Preview modal
    const uiDraftRowCount = await browser.evaluate(
      `document.querySelectorAll("table tbody tr").length`
    );
    assert.ok(uiDraftRowCount >= 3);

    await browser.evaluate(`(() => {
      const firstPreviewBtn = Array.from(document.querySelectorAll("table tbody tr button")).find((b) =>
        (b.textContent || "").includes("Preview")
      );
      firstPreviewBtn?.click();
    })()`);
    await waitForCondition(
      browser.evaluate,
      `Boolean(document.querySelector('[role="dialog"] iframe'))`,
      6_000,
      "PDF Preview modal"
    );
    await browser.evaluate(`document.querySelector('button[aria-label="Close resume preview"]')?.click()`);
    await delay(250);

    // Click Publish Live on DRAFT row -> complete ReauthDialog -> verify ACTIVE update!
    await browser.evaluate(`(() => {
      const pubBtn = Array.from(document.querySelectorAll("table tbody tr button")).find((b) =>
        (b.textContent || "").includes("Publish Live")
      );
      if (!pubBtn) throw new Error("Missing Publish Live button");
      pubBtn.click();
    })()`);
    await waitForCondition(
      browser.evaluate,
      `Boolean(document.querySelector('[role="dialog"] #reauth-password'))`,
      5_000,
      "ReauthDialog open for Publish Live"
    );
    await browser.evaluate(`(() => {
      const dialog = document.querySelector('[role="dialog"]');
      const btn = Array.from(dialog.querySelectorAll("button")).find((b) =>
        (b.textContent || "").toLowerCase().includes("recovery")
      );
      btn?.click();
    })()`);
    await delay(150);
    await browser.setInputValue('[role="dialog"] #reauth-password', isolatedEnv.ADMIN_PASSWORD);
    await browser.setInputValue('[role="dialog"] #reauth-second-factor', recoveryCodes[recCursor++]);
    await browser.evaluate(`document.querySelector('[role="dialog"] button[type="submit"]')?.click()`);
    await waitForCondition(
      browser.evaluate,
      `document.body.innerText.includes("Previous active version archived")`,
      15_000,
      "UI draft publish success"
    );

    // Mobile 390px overflow check on Resume Manager
    await browser.setViewport(390, 844, true);
    await delay(300);
    const mobOv = await browser.evaluate(`({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth
    })`);
    assert.ok(mobOv.scrollWidth <= mobOv.innerWidth, `Mobile overflow in ResumeManager: ${JSON.stringify(mobOv)}`);

    assert.deepEqual(browser.consoleErrors, [], `Console errors: ${browser.consoleErrors.join("; ")}`);
    assert.deepEqual(browser.pageErrors, [], `Page errors: ${browser.pageErrors.join("; ")}`);
    assert.deepEqual(browser.failed5xx, [], `5xx errors: ${browser.failed5xx.join("; ")}`);
    assert.deepEqual(browser.externalUrls, [], `External URLs: ${browser.externalUrls.join("; ")}`);
    pass("ui.adminRevisionAndResumeVersionControlsZeroErrors");

    console.log(
      JSON.stringify(
        {
          ok: true,
          passedCount: results.length,
          checks: results,
          timings,
        },
        null,
        2
      )
    );
  } catch (err) {
    console.error("Phase 8C.4 error:", err);
    console.error("Server logs:\n" + serverLogs.join(""));
    throw err;
  } finally {
    await browser.close();
    serverProc.kill("SIGTERM");
    await delay(400);

    try {
      fs.unlinkSync(tmpPdfPath);
    } catch {
      // Ignore
    }

    // Delete ONLY test Blob uploads from vghdlz...
    if (uploadedTestBlobs.length > 0 && isolatedEnv.BLOB_READ_WRITE_TOKEN) {
      await del(uploadedTestBlobs, { token: isolatedEnv.BLOB_READ_WRITE_TOKEN }).catch((e) =>
        console.warn("Blob delete warning:", e)
      );
    }
    if (isolatedEnv.BLOB_READ_WRITE_TOKEN) {
      const remaining = await list({ token: isolatedEnv.BLOB_READ_WRITE_TOKEN, limit: 100 });
      if (remaining.blobs.length > 0) {
        await del(
          remaining.blobs.map((b) => b.url),
          { token: isolatedEnv.BLOB_READ_WRITE_TOKEN }
        );
      }
    }

    // Restore original cloned protected Resume + ResumeVersion + clean CMS & admin baseline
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
      db.resumeVersion.deleteMany({}),
      db.resume.update({
        where: { id: resumeBaselineRow.id },
        data: {
          url: resumeBaselineRow.url,
          filename: resumeBaselineRow.filename,
          activeVersionId: null,
        },
      }),
    ]);

    const restoredVersionData = resumeVersionBaselineRows.find((rv) => rv.isActive) ?? {
      id: `rv_${resumeBaselineRow.id}`,
      versionNumber: 1,
      url: resumeBaselineRow.url,
      filename: resumeBaselineRow.filename,
      sizeBytes: null,
      checksumSha256: null,
      mimeType: "application/pdf",
      status: "ACTIVE",
      isActive: true,
      publishedAt: resumeBaselineRow.updatedAt,
      createdAt: resumeBaselineRow.createdAt,
    };

    const recreatedRv = await db.resumeVersion.create({
      data: {
        id: restoredVersionData.id,
        versionNumber: 1,
        url: resumeBaselineRow.url,
        filename: resumeBaselineRow.filename,
        sizeBytes: restoredVersionData.sizeBytes,
        checksumSha256: restoredVersionData.checksumSha256,
        mimeType: "application/pdf",
        status: "ACTIVE",
        isActive: true,
        publishedAt: resumeBaselineRow.updatedAt,
      },
    });
    await db.resume.update({
      where: { id: resumeBaselineRow.id },
      data: { activeVersionId: recreatedRv.id },
    });

    execFileSync("npx", ["tsx", "scripts/migrate-static-cms.ts"], {
      cwd: process.cwd(),
      encoding: "utf8",
    });
    fs.rmSync(path.join(process.cwd(), ".next", "server", "route-cache"), {
      recursive: true,
      force: true,
    });

    const postPreflight = runPreflightCheck();
    assert.equal(postPreflight.liveProbe.protectedResumeBaseline.id, protectedResumeInfo.id);
    assert.equal(
      postPreflight.liveProbe.protectedResumeBaseline.urlSha256Prefix,
      protectedResumeInfo.urlSha256Prefix
    );
    assert.deepEqual(postPreflight.liveProbe.counts, initialCounts);
    assert.equal(postPreflight.liveProbe.testBlobStoreSampleCount, 0);

    await db.$disconnect();
  }
}

main().catch((err) => {
  console.error("Phase 8C.4 test suite failed:", err);
  process.exit(1);
});
