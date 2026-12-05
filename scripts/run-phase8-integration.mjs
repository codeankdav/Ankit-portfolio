import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import * as OTPAuth from "otpauth";

// Minimal valid binary payloads so upload validation passes magic-byte & size inspection
const VALID_PNG_BYTES = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64"
);

const VALID_JPEG_BYTES = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01,
  0x01, 0x00, 0x48, 0x00, 0x48, 0x00, 0x00, 0xff, 0xdb, 0x00, 0x43, 0x00, 0x08,
  0x06, 0x06, 0x07, 0x06, 0x05, 0x08, 0x07, 0x07, 0x07, 0x09, 0x09, 0x08, 0x0a,
  0x0c, 0x14, 0x0d, 0x0c, 0x0b, 0x0b, 0x0c, 0x19, 0x12, 0x13, 0x0f, 0x14, 0x1d,
  0x1a, 0x1f, 0x1e, 0x1d, 0x1a, 0x1c, 0x1c, 0x20, 0x24, 0x2e, 0x27, 0x20, 0x22,
  0x2c, 0x23, 0x1c, 0x1c, 0x28, 0x37, 0x29, 0x2c, 0x30, 0x31, 0x34, 0x34, 0x34,
  0x1f, 0x27, 0x39, 0x3d, 0x38, 0x32, 0x3c, 0x2e, 0x33, 0x34, 0x32, 0xff, 0xc0,
  0x00, 0x0b, 0x08, 0x00, 0x01, 0x00, 0x01, 0x01, 0x01, 0x11, 0x00, 0xff, 0xc4,
  0x00, 0x14, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x09, 0xff, 0xda, 0x00, 0x08, 0x01, 0x01,
  0x00, 0x00, 0x3f, 0x00, 0x7f, 0xff, 0xd9,
]);

const VALID_WEBP_BYTES = Buffer.from(
  "UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=",
  "base64"
);

const VALID_PDF_BYTES = Buffer.from(
  "%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >> endobj\nxref\n0 4\n0000000000 65535 f \n0000000009 00000 n \n0000000058 00000 n \n0000000115 00000 n \ntrailer << /Size 4 /Root 1 0 R >>\nstartxref\n192\n%%EOF\n",
  "utf8"
);

const INVALID_EXE_BYTES = Buffer.from("MZ\x90\x00not-an-image", "utf8");
const OVERSIZED_BYTES = Buffer.alloc(4 * 1024 * 1024 + 512, 0x41);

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

async function loadTestEnvRuntime() {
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
    let adminBaseline = null;
  let totpSecretBase32 = null;
  try {
      const res = await fetch(`${baseUrl}/api/projects`);
      if (res.ok || res.status < 500) return;
    } catch {
      // Server still starting
    }
    await delay(400);
  }
  throw new Error(`Timed out waiting for isolated Next.js server at ${baseUrl}`);
}


function extractSessionCookie(res) {
  const setCookies =
    typeof res.headers.getSetCookie === "function"
      ? res.headers.getSetCookie()
      : [res.headers.get("set-cookie")].filter(Boolean);

  const cookies = {};

  for (const header of setCookies) {
    const pair = header.split(";")[0];
    const separator = pair.indexOf("=");

    if (separator === -1) continue;

    const name = pair.slice(0, separator).trim();
    const value = pair.slice(separator + 1).trim();

    cookies[name] = value;
  }

  const sessionToken = cookies.ankit_admin_session;
  const csrfToken = cookies.ankit_admin_csrf;

  console.log("[AUTH DEBUG]", {
    status: res.status,
    setCookieCount: setCookies.length,
    cookieNames: Object.keys(cookies),
    hasSession: Boolean(sessionToken),
    hasCsrf: Boolean(csrfToken),
    hasChallenge: Boolean(cookies.ankit_2fa_challenge),
  });

  if (!sessionToken || !csrfToken) {
    throw new Error(
      `Authentication cookies missing: session=${Boolean(sessionToken)}, csrf=${Boolean(csrfToken)}`
    );
  }

  return {
    cookie: `ankit_admin_session=${sessionToken}; ankit_admin_csrf=${csrfToken}`,
    csrfToken,
  };
}


async function uploadFixture(baseUrl, auth, { purpose, filename, mimeType, bytes, skipCsrf = false, origin }) {
  const form = new FormData();
  form.set("purpose", purpose);
  form.set("file", new File([bytes], filename, { type: mimeType }));

  const res = await fetch(`${baseUrl}/api/admin/upload`, {
    method: "POST",
    headers: {
      Cookie: auth.cookie,
      ...(!skipCsrf && auth.csrfToken ? { "X-CSRF-Token": auth.csrfToken } : {}),
      ...(origin ? { Origin: origin } : {}),
    },
    body: form,
  });
  const json = await res.json();
  return { status: res.status, body: json };
}

async function createJsonRequest(baseUrl, pathname, opts = {}) {
  const cookieHeader = typeof opts.cookie === "string" ? opts.cookie : opts.cookie?.cookie;
  const csrfToken = opts.skipCsrf
    ? null
    : opts.csrfToken || (typeof opts.cookie === "object" ? opts.cookie?.csrfToken : null);

  const res = await fetch(`${baseUrl}${pathname}`, {
    method: opts.method || "GET",
    headers: {
      ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      ...(csrfToken ? { "X-CSRF-Token": csrfToken } : {}),
      ...(opts.origin ? { Origin: opts.origin } : {}),
      ...(opts.body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let json = null;
  let adminBaseline = null;
  let totpSecretBase32 = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, headers: res.headers, body: json };
}

async function assertPrivateMediaDelivery(baseUrl, pathname, expectedMimePrefix) {
  const res = await fetch(`${baseUrl}${pathname}`);
  assert.equal(res.status, 200, `Expected 200 from ${pathname}, got ${res.status}`);
  const cacheControl = res.headers.get("cache-control") || "";
  const cdnCacheControl = res.headers.get("cdn-cache-control") || "";
  const pragma = res.headers.get("pragma") || "";
  const vary = res.headers.get("vary") || "";
  const nosniff = res.headers.get("x-content-type-options") || "";
  const contentType = res.headers.get("content-type") || "";
  assert.match(cacheControl, /private/i, `Expected private Cache-Control on ${pathname}`);
  assert.match(cacheControl, /no-store/i, `Expected no-store Cache-Control on ${pathname}`);
  assert.match(cdnCacheControl, /no-store/i, `Expected no-store CDN-Cache-Control on ${pathname}`);
  assert.match(pragma, /no-cache/i, `Expected no-cache Pragma on ${pathname}`);
  assert.match(vary, /Cookie/i, `Expected Vary: Cookie on ${pathname}`);
  assert.equal(nosniff.toLowerCase(), "nosniff", `Expected nosniff on ${pathname}`);
  assert.match(contentType, new RegExp(expectedMimePrefix, "i"), `Unexpected MIME on ${pathname}`);
  const buf = Buffer.from(await res.arrayBuffer());
  assert.ok(buf.byteLength > 0, `Empty body returned from ${pathname}`);
}

async function runChromeUiChecks({ baseUrl, adminEmail, adminPassword, totpSecretBase32, createdProjectTitle, createdAchievementTitle }) {
  const chromePath = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  if (!fs.existsSync(chromePath)) {
    throw new Error("Google Chrome binary not found for UI E2E checks.");
  }

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "phase8-chrome-"));
  const debugPort = 9338;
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

  let ws = null;
  const consoleErrors = [];
  const pageErrors = [];
  const failed5xx = [];

  let adminBaseline = null;
  try {
    let wsUrl = null;
    for (let i = 0; i < 25; i++) {
      let adminBaseline = null;
  let totpSecretBase32 = null;
  try {
        const listRes = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
        const targets = await listRes.json();
        const pageTarget = targets.find((t) => t.type === "page");
        if (pageTarget?.webSocketDebuggerUrl) {
          wsUrl = pageTarget.webSocketDebuggerUrl;
          break;
        }
      } catch {
        // Chrome still booting
      }
      await delay(250);
    }
    if (!wsUrl) throw new Error("Timed out connecting to Chrome CDP target.");

    ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener("open", resolve, { once: true });
      ws.addEventListener("error", reject, { once: true });
    });

    let msgId = 0;
    const pending = new Map();
    ws.addEventListener("message", (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method === "Runtime.consoleAPICalled" && msg.params?.type === "error") {
        consoleErrors.push(JSON.stringify(msg.params.args || []));
      } else if (msg.method === "Runtime.exceptionThrown") {
        pageErrors.push(msg.params?.exceptionDetails?.text || "Runtime exception");
      } else if (msg.method === "Network.responseReceived" && msg.params?.response?.status >= 500) {
        failed5xx.push(`${msg.params.response.status} ${msg.params.response.url}`);
      }
    });

    const cdp = (method, params = {}) =>
      new Promise((resolve, reject) => {
        const id = ++msgId;
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
      });

    await cdp("Page.enable");
    await cdp("Runtime.enable");
    await cdp("Network.enable");
    await cdp("Emulation.setDeviceMetricsOverride", {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });

    const evaluate = async (expression) => {
      const res = await cdp("Runtime.evaluate", {
        expression,
        awaitPromise: true,
        returnByValue: true,
      });
      return res.result?.value;
    };

    // 1. Public home page displays dynamic DB project + dynamic achievement
    await cdp("Page.navigate", { url: `${baseUrl}/` });
    let homeCheck = null;
    for (let i = 0; i < 30; i++) {
      await delay(500);
      homeCheck = await evaluate(`(() => {
        const text = document.body ? document.body.textContent || "" : "";
        return {
          hasProject: text.includes(${JSON.stringify(createdProjectTitle)}),
          hasAchievement: text.includes(${JSON.stringify(createdAchievementTitle)}),
          hasHydrationWarning: text.includes("Hydration failed") || text.includes("did not match"),
        };
      })()`);
      if (homeCheck?.hasProject && homeCheck?.hasAchievement) break;
    }

    assert.ok(homeCheck?.hasProject, "Public UI missing live database Project");
    assert.ok(homeCheck?.hasAchievement, "Public UI missing live database Achievement");
    assert.ok(!homeCheck?.hasHydrationWarning, "Hydration warning detected on public page");

    // 2. Admin UI login & dashboard reflects test items
    await cdp("Page.navigate", { url: `${baseUrl}/admin/login` });
    await delay(1200);
    await evaluate(`(async () => {
      const emailInput = document.querySelector('input[type="email"]');
      const passInput = document.querySelector('input[type="password"]');
      const form = document.querySelector('form');
      if (!emailInput || !passInput || !form) throw new Error("Admin login form missing");
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      setter.call(emailInput, ${JSON.stringify(adminEmail)});
      emailInput.dispatchEvent(new Event("input", { bubbles: true }));
      setter.call(passInput, ${JSON.stringify(adminPassword)});
      passInput.dispatchEvent(new Event("input", { bubbles: true }));
      form.requestSubmit();
    })()`);
    let adminUrl = "";
    let needs2fa = false;
    for (let i = 0; i < 25; i++) {
      await delay(400);
      adminUrl = await evaluate(`window.location.pathname`);
      needs2fa = await evaluate(`Boolean(document.querySelector('input[autocomplete="one-time-code"]'))`);
      if (adminUrl === "/admin/dashboard" || needs2fa) break;
    }
    if (needs2fa) {
      assert.ok(totpSecretBase32, "Chrome UI login prompted for 2FA without test TOTP secret");
      const uiMfaCode = new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(totpSecretBase32) }).generate({
        timestamp: Date.now() + 30_000,
      });
      await evaluate(`(() => {
        const otpInput = document.querySelector('input[autocomplete="one-time-code"]');
        const form = otpInput?.closest('form') || document.querySelector('form');
        if (!otpInput || !form) throw new Error("2FA form missing");
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
        setter.call(otpInput, ${JSON.stringify(uiMfaCode)});
        otpInput.dispatchEvent(new Event("input", { bubbles: true }));
        form.requestSubmit();
      })()`);
      for (let i = 0; i < 25; i++) {
        await delay(400);
        adminUrl = await evaluate(`window.location.pathname`);
        if (adminUrl === "/admin/dashboard") break;
      }
    }
    assert.equal(adminUrl, "/admin/dashboard", `Expected redirect to /admin/dashboard, got ${adminUrl}`);

    for (let i = 0; i < 30; i++) {
      const clicked = await evaluate(`(() => {
        const btns = Array.from(document.querySelectorAll('aside[aria-label="Admin dashboard navigation"] nav button'));
        const btn = btns.find((b) => (b.textContent || "").includes("Projects"));
        if (!btn) return false;
        btn.click();
        return true;
      })()`);
      if (clicked) break;
      await delay(300);
    }

    let hasProjectInAdmin = false;
    for (let i = 0; i < 30; i++) {
      await delay(300);
      hasProjectInAdmin = await evaluate(
        `(document.body?.textContent || "").includes(${JSON.stringify(createdProjectTitle)})`
      );
      if (hasProjectInAdmin) break;
    }
    assert.ok(hasProjectInAdmin, "Admin Studio Projects view missing test project");

    assert.equal(consoleErrors.length, 0, `Browser console errors: ${consoleErrors.join(" | ")}`);
    assert.equal(pageErrors.length, 0, `Browser runtime errors: ${pageErrors.join(" | ")}`);
    assert.equal(failed5xx.length, 0, `HTTP 5xx network responses: ${failed5xx.join(" | ")}`);

    return { ok: true, adminUrl, homeCheck };
  } finally {
    if (ws) ws.close();
    chromeProc.kill("SIGTERM");
    await delay(500);
    let adminBaseline = null;
  let totpSecretBase32 = null;
  try {
      fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
    } catch {
      // Ignore macOS Chrome lock teardown race on temp dir
    }
  }
}

async function main() {
  const preflight = runPreflightCheck();
  const { env: isolatedEnv, siteUrl, port } = await loadTestEnvRuntime();
  const protectedResumeId = preflight.liveProbe?.protectedResumeBaseline?.id || null;
  const protectedResumeHash = preflight.liveProbe?.protectedResumeBaseline?.urlSha256Prefix || null;
  const initialCounts = preflight.liveProbe?.counts || null;

  const tokenParts = (isolatedEnv.BLOB_READ_WRITE_TOKEN || "").split("_");
  const testStoreId = tokenParts.length >= 4 ? tokenParts[3].toLowerCase() : "";

  const runStartedAt = new Date();
  const createdProjectIds = [];
  const createdAchievementIds = [];
  const createdMessageIds = [];
  const uploadedBlobUrls = [];
  const checks = [];
  const check = (name) => checks.push({ name, status: "PASS" });

  // Launch Next.js standalone server on isolated port with strict process env overrides
  const serverProc = spawn("npx", ["next", "start", "-H", "127.0.0.1", "-p", String(port)], {
    cwd: process.cwd(),
    env: isolatedEnv,
    stdio: ["ignore", "pipe", "pipe"],
  });

  let serverLogs = "";
  serverProc.stdout.on("data", (d) => {
    serverLogs += d.toString();
  });
  serverProc.stderr.on("data", (d) => {
    serverLogs += d.toString();
  });

  let browserUiSummary = null;

  let adminBaseline = null;
  let totpSecretBase32 = null;
  try {
    await waitForHttpReady(siteUrl);

    // 1. Unauthorized API rejections
    const unauthRoutes = [
      "/api/admin/projects",
      "/api/admin/achievements",
      "/api/admin/messages",
      "/api/admin/resume",
    ];
    for (const route of unauthRoutes) {
      const res = await createJsonRequest(siteUrl, route);
      assert.equal(res.status, 401, `Expected 401 on unauthenticated GET ${route}`);
    }
    const unauthUpload = await fetch(`${siteUrl}/api/admin/upload`, { method: "POST" });
    assert.equal(unauthUpload.status, 401, "Expected 401 on unauthenticated POST /api/admin/upload");
    check("security.unauthorizedAdminEndpointsRejected");

    // 1b. Dashboard server-side redirect gate + global HTTP security headers
    const dashGateRes = await fetch(`${siteUrl}/admin/dashboard`, { redirect: "manual" });
    assert.ok(
      dashGateRes.status === 307 || dashGateRes.status === 302 || dashGateRes.status === 303,
      `Expected server redirect on unauthenticated /admin/dashboard, got ${dashGateRes.status}`
    );
    assert.match(dashGateRes.headers.get("location") || "", /\/admin\/login/);
    check("security.dashboardServerGateRedirect");

    const homeHeadersRes = await fetch(`${siteUrl}/`);
    assert.equal(homeHeadersRes.headers.get("x-content-type-options"), "nosniff");
    assert.equal(homeHeadersRes.headers.get("x-frame-options"), "DENY");
    assert.ok(homeHeadersRes.headers.get("content-security-policy"), "Missing CSP header on /");
    assert.ok(homeHeadersRes.headers.get("referrer-policy"), "Missing Referrer-Policy on /");
    check("security.httpSecurityHeaders");

    // Snapshot admin baseline and ensure deterministic temporary MFA for Phase 8D verification
    const { PrismaClient } = await import("@prisma/client");
    const prisma = new PrismaClient({ datasources: { db: { url: isolatedEnv.DATABASE_URL } } });
    adminBaseline = await prisma.admin.findFirstOrThrow({
      where: { email: isolatedEnv.ADMIN_EMAIL },
      select: {
        id: true,
        totpEnabled: true,
        totpSecretEnc: true,
        totpPendingEnc: true,
        totpPendingExpiresAt: true,
        totpPendingMode: true,
        lastTotpStep: true,
        sessionVersion: true,
      },
    });

    if (adminBaseline.totpEnabled) {
      await prisma.admin.update({
        where: { id: adminBaseline.id },
        data: { totpEnabled: false, totpSecretEnc: null, lastTotpStep: null },
      });
    }

    const setupLoginRes = await createJsonRequest(siteUrl, "/api/auth/login", {
      method: "POST",
      body: {
        email: isolatedEnv.ADMIN_EMAIL,
        password: isolatedEnv.ADMIN_PASSWORD,
      },
    });
    assert.equal(setupLoginRes.status, 200, "Initial admin login for temporary MFA setup failed");
    const setupCookie = extractSessionCookie(setupLoginRes);
    const setupRes = await createJsonRequest(siteUrl, "/api/admin/security/2fa/enroll", {
      method: "POST",
      cookie: setupCookie,
      body: { password: isolatedEnv.ADMIN_PASSWORD },
    });
    assert.equal(setupRes.status, 200, "Temporary 2FA setup failed");
    totpSecretBase32 = setupRes.body.manualSecret || setupRes.body.secret;
    assert.ok(totpSecretBase32, "Missing TOTP secret from 2fa/enroll");
    const totpCode = new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(totpSecretBase32) }).generate();
    const confirmRes = await createJsonRequest(siteUrl, "/api/admin/security/2fa/verify-enroll", {
      method: "POST",
      cookie: setupCookie,
      body: { code: totpCode },
    });
    assert.equal(confirmRes.status, 200, "Temporary 2FA confirm failed");
    await createJsonRequest(siteUrl, "/api/auth/logout", {
      method: "POST",
      cookie: setupCookie,
      body: {},
    });
    await prisma.$disconnect();

    // Authenticate into Admin Studio against isolated test DB with MFA enabled
    const loginRes = await createJsonRequest(siteUrl, "/api/auth/login", {
      method: "POST",
      body: {
        email: isolatedEnv.ADMIN_EMAIL,
        password: isolatedEnv.ADMIN_PASSWORD,
      },
    });
    assert.equal(loginRes.status, 200, "Admin login against isolated test branch failed");
    let cookie;
    if (loginRes.body?.requires2FA === true) {
      const challengeCookie = loginRes.headers
        .getSetCookie()
        .find((c) => c.startsWith("ankit_2fa_challenge="))
        ?.split(";")[0];
      assert.ok(challengeCookie, "Expected ankit_2fa_challenge cookie for MFA login");
      const mfaCode = new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(totpSecretBase32) }).generate({
        timestamp: Date.now() + 30_000,
      });

      const verifyRes = await createJsonRequest(
        siteUrl,
        "/api/auth/verify-2fa",
        {
          method: "POST",
          cookie: { cookie: challengeCookie },
          origin: siteUrl,
          body: { code: mfaCode },
        }
      );

      console.log("[MFA VERIFY DEBUG]", {
        status: verifyRes.status,
        success: verifyRes.body?.success,
        method: verifyRes.body?.method,
      });

      assert.equal(verifyRes.status, 200);
      assert.equal(verifyRes.body?.success, true);
      assert.equal(verifyRes.body?.method, "totp");

      cookie = extractSessionCookie(verifyRes);
    } else {
      cookie = extractSessionCookie(loginRes);
    }
    check("auth.adminLoginIsolatedDb");

    // 1c. CSRF rejection checks (missing X-CSRF-Token & untrusted Origin, including multipart upload)
    const missingCsrfProj = await createJsonRequest(siteUrl, "/api/admin/projects", {
      method: "POST",
      cookie,
      skipCsrf: true,
      body: { title: "CSRF Blocked", slug: "csrf-blocked", category: "Sec", description: "Should be rejected cleanly.", technologies: ["JS"] },
    });
    assert.equal(missingCsrfProj.status, 403, "Expected 403 when X-CSRF-Token is missing");

    const crossOriginProj = await createJsonRequest(siteUrl, "/api/admin/projects", {
      method: "POST",
      cookie,
      origin: "https://evil.example",
      body: { title: "Origin Blocked", slug: "origin-blocked", category: "Sec", description: "Should be rejected cleanly.", technologies: ["JS"] },
    });
    assert.equal(crossOriginProj.status, 403, "Expected 403 when Origin is untrusted");

    const missingCsrfUpload = await uploadFixture(siteUrl, cookie, {
      purpose: "PROJECT_COVER",
      filename: "blocked.png",
      mimeType: "image/png",
      bytes: VALID_PNG_BYTES,
      skipCsrf: true,
    });
    assert.equal(missingCsrfUpload.status, 403, "Expected 403 on multipart upload without X-CSRF-Token");
    check("security.csrfMutationAndUploadBlocked");

    // 2. Security Upload Validation (EXE signature, extension/MIME mismatch, >4MB, valid recovery)
    const badUpload = await uploadFixture(siteUrl, cookie, {
      purpose: "PROJECT_COVER",
      filename: "malware.png",
      mimeType: "image/png",
      bytes: INVALID_EXE_BYTES,
    });
    assert.equal(badUpload.status, 400, "Expected 400 for invalid binary signature");
    check("security.invalidBinarySignatureRejected");

    const mismatchExtUpload = await uploadFixture(siteUrl, cookie, {
      purpose: "PROJECT_COVER",
      filename: "disguised.jpg",
      mimeType: "image/jpeg",
      bytes: VALID_PNG_BYTES,
    });
    assert.equal(mismatchExtUpload.status, 400, "Expected 400 for extension/MIME vs binary content mismatch");
    check("security.invalidExtensionMimeRejected");

    const oversizedUpload = await uploadFixture(siteUrl, cookie, {
      purpose: "PROJECT_COVER",
      filename: "oversized.png",
      mimeType: "image/png",
      bytes: OVERSIZED_BYTES,
    });
    assert.equal(oversizedUpload.status, 413, "Expected 413 for >4MB oversized upload");
    check("security.oversizedUploadRejected");

    const coverUpload = await uploadFixture(siteUrl, cookie, {
      purpose: "PROJECT_COVER",
      filename: "cover-test.png",
      mimeType: "image/png",
      bytes: VALID_PNG_BYTES,
    });
    assert.equal(coverUpload.status, 201, "Cover PNG upload failed after invalid upload recovery");
    uploadedBlobUrls.push(coverUpload.body.assetRef);
    check("projects.coverPngUpload");

    const galleryJpeg = await uploadFixture(siteUrl, cookie, {
      purpose: "PROJECT_GALLERY",
      filename: "shot1.jpg",
      mimeType: "image/jpeg",
      bytes: VALID_JPEG_BYTES,
    });
    assert.equal(galleryJpeg.status, 201, "Gallery JPEG upload failed");
    uploadedBlobUrls.push(galleryJpeg.body.assetRef);

    const galleryWebp = await uploadFixture(siteUrl, cookie, {
      purpose: "PROJECT_GALLERY",
      filename: "shot2.webp",
      mimeType: "image/webp",
      bytes: VALID_WEBP_BYTES,
    });
    assert.equal(galleryWebp.status, 201, "Gallery WebP upload failed");
    uploadedBlobUrls.push(galleryWebp.body.assetRef);
    check("projects.galleryJpegAndWebpUploads");

    const runTag = Date.now();

    // 3. Cross-domain, foreign store, resumes/ prefix, and nonexistent Blob ref attachment rejections
    const foreignStoreAttach = await createJsonRequest(siteUrl, "/api/admin/projects", {
      method: "POST",
      cookie,
      body: {
        title: `Foreign Blob ${runTag}`,
        slug: `foreign-blob-${runTag}`,
        category: "Security",
        description: "Foreign Blob store attachment should be rejected.",
        technologies: ["Next.js"],
        image: "https://foreignstoreid00.private.blob.vercel-storage.com/projects/covers/evil.png",
        published: false,
      },
    });
    assert.ok(
      foreignStoreAttach.status === 400 || foreignStoreAttach.status === 403,
      `Expected 400/403 for foreign Blob URL, got ${foreignStoreAttach.status}`
    );
    check("security.crossDomainBlobRejected");

    const resumesAttach = await createJsonRequest(siteUrl, "/api/admin/projects", {
      method: "POST",
      cookie,
      body: {
        title: `Resume Hijack ${runTag}`,
        slug: `resume-hijack-${runTag}`,
        category: "Security",
        description: "Resumes path attachment to project should be rejected.",
        technologies: ["Next.js"],
        image: `https://${testStoreId}.private.blob.vercel-storage.com/resumes/hijack.pdf`,
        published: false,
      },
    });
    assert.equal(resumesAttach.status, 400, "Expected 400 when attaching resumes/ path to project");
    check("security.resumesPrefixRejected");

    const missingBlobAttach = await createJsonRequest(siteUrl, "/api/admin/projects", {
      method: "POST",
      cookie,
      body: {
        title: `Missing Blob ${runTag}`,
        slug: `missing-blob-${runTag}`,
        category: "Security",
        description: "Nonexistent Blob reference should fail head() check.",
        technologies: ["Next.js"],
        image: `https://${testStoreId}.private.blob.vercel-storage.com/projects/covers/nonexistent-${runTag}.png`,
        published: false,
      },
    });
    assert.equal(missingBlobAttach.status, 400, "Expected 400 for nonexistent private Blob URL");
    check("security.nonexistentBlobRefRejected");

    // 4. Project Draft -> Links -> Publish -> Multi-Gallery Reorder -> Public Proxy -> Ordering -> Unpublish -> Delete
    const projectTitle = `Phase8 Test Project ${runTag}`;
    const githubUrl = `https://github.com/example/phase8-${runTag}`;
    const liveUrl = `https://demo.example.com/phase8-${runTag}`;

    const projCreate = await createJsonRequest(siteUrl, "/api/admin/projects", {
      method: "POST",
      cookie,
      body: {
        title: projectTitle,
        slug: `phase8-test-project-${runTag}`,
        category: "Full Stack",
        description: "Automated Phase 8 integration verification project.",
        technologies: ["Next.js", "Prisma"],
        image: coverUpload.body.assetRef,
        screenshots: [galleryJpeg.body.assetRef, galleryWebp.body.assetRef],
        githubUrl,
        liveUrl,
        featured: true,
        published: false,
        displayOrder: 500,
      },
    });
    assert.equal(projCreate.status, 201, "Draft project creation failed");
    const projectId = projCreate.body.id;
    createdProjectIds.push(projectId);
    check("projects.createDraftWithLinks");

    // Draft privacy check
    const draftPublicList = await createJsonRequest(siteUrl, "/api/projects");
    assert.equal(
      draftPublicList.body.some((p) => p.id === projectId),
      false,
      "Unpublished project leaked into GET /api/projects"
    );
    const draftMediaRes = await fetch(`${siteUrl}/api/projects/${projectId}/media?slot=cover`);
    assert.equal(draftMediaRes.status, 404, "Unpublished project cover media returned non-404");
    check("security.draftProjectMediaBlocked");

    // Reorder gallery + Edit title + Publish project
    const updatedProjectTitle = `${projectTitle} Edited`;
    const projPatch = await createJsonRequest(siteUrl, `/api/admin/projects/${projectId}`, {
      method: "PATCH",
      cookie,
      body: {
        title: updatedProjectTitle,
        published: true,
        screenshots: [galleryWebp.body.assetRef, galleryJpeg.body.assetRef],
      },
    });
    assert.equal(projPatch.status, 200, "Project publish & gallery reorder failed");
    check("projects.editPublishAndReorderGallery");

    const pubProjects = await createJsonRequest(siteUrl, "/api/projects");
    const publishedDto = pubProjects.body.find((p) => p.id === projectId);
    assert.ok(publishedDto, "Published project missing from /api/projects");
    assert.equal(publishedDto.githubUrl, githubUrl, "GitHub URL mismatch in public project DTO");
    assert.equal(publishedDto.liveUrl, liveUrl, "Live URL mismatch in public project DTO");
    assert.equal(publishedDto.featured, true, "Featured status mismatch in public project DTO");
    assert.equal(
      JSON.stringify(pubProjects.body).includes(".blob.vercel-storage.com"),
      false,
      "Raw Blob storage URL leaked in public GET /api/projects"
    );
    check("security.publicProjectsSanitizedUrls");

    await assertPrivateMediaDelivery(siteUrl, `/api/projects/${projectId}/media?slot=cover`, "image/png");
    await assertPrivateMediaDelivery(siteUrl, `/api/projects/${projectId}/media?slot=gallery&index=0`, "image/webp");
    await assertPrivateMediaDelivery(siteUrl, `/api/projects/${projectId}/media?slot=gallery&index=1`, "image/jpeg");
    check("projects.publicMediaAndCacheSecurityHeaders");

    // Ordering check via second project with lower displayOrder (100 vs 500)
    const orderProj = await createJsonRequest(siteUrl, "/api/admin/projects", {
      method: "POST",
      cookie,
      body: {
        title: `Phase8 Ordered First ${runTag}`,
        slug: `phase8-ordered-first-${runTag}`,
        category: "Systems",
        description: "Deterministic displayOrder ordering verification.",
        technologies: ["TypeScript"],
        image: coverUpload.body.assetRef,
        featured: false,
        published: true,
        displayOrder: 100,
      },
    });
    assert.equal(orderProj.status, 201, "Ordered project creation failed");
    createdProjectIds.push(orderProj.body.id);

    const orderedList = await createJsonRequest(siteUrl, "/api/projects");
    const firstIdx = orderedList.body.findIndex((p) => p.id === orderProj.body.id);
    const secondIdx = orderedList.body.findIndex((p) => p.id === projectId);
    assert.ok(firstIdx !== -1 && secondIdx !== -1 && firstIdx < secondIdx, "Project displayOrder ordering failed");
    check("projects.customDisplayOrder");

    // 5. Achievements across ALL 4 categories + metadata + edit + category restriction + file proxy
    const certSpecs = [
      { category: "HACKATHON", purpose: "HACKATHON_CERTIFICATE", file: "hack.png", mime: "image/png", bytes: VALID_PNG_BYTES },
      { category: "INTERNSHIP", purpose: "INTERNSHIP_CERTIFICATE", file: "intern.pdf", mime: "application/pdf", bytes: VALID_PDF_BYTES },
      { category: "COURSE", purpose: "COURSE_CERTIFICATE", file: "course.webp", mime: "image/webp", bytes: VALID_WEBP_BYTES },
      { category: "CERTIFICATION", purpose: "PROFESSIONAL_CERTIFICATE", file: "cert.png", mime: "image/png", bytes: VALID_PNG_BYTES },
    ];

    let uiAchievementTitle = "";
    for (let idx = 0; idx < certSpecs.length; idx++) {
      const spec = certSpecs[idx];
      const up = await uploadFixture(siteUrl, cookie, {
        purpose: spec.purpose,
        filename: spec.file,
        mimeType: spec.mime,
        bytes: spec.bytes,
      });
      assert.equal(up.status, 201, `Achievement upload failed for ${spec.category}`);
      uploadedBlobUrls.push(up.body.assetRef);

      if (spec.category === "HACKATHON") {
        const mismatch = await createJsonRequest(siteUrl, "/api/admin/achievements", {
          method: "POST",
          cookie,
          body: {
            title: `Mismatch ${runTag}`,
            category: "INTERNSHIP",
            certificateUrl: up.body.assetRef,
            published: false,
            featured: false,
            displayOrder: 99,
          },
        });
        assert.equal(mismatch.status, 400, "Expected 400 when attaching HACKATHON asset to INTERNSHIP category");
        check("security.crossCategoryAchievementRejected");
      }

      const achTitle = `Phase8 ${spec.category} ${runTag}`;
      const verificationUrl = `https://verify.example.com/${spec.category.toLowerCase()}-${runTag}`;
      const credentialId = `CRED-${spec.category}-${runTag}`;
      if (idx === 0) uiAchievementTitle = achTitle;

      const achCreate = await createJsonRequest(siteUrl, "/api/admin/achievements", {
        method: "POST",
        cookie,
        body: {
          title: achTitle,
          category: spec.category,
          issuingOrganization: "Phase 8 Verifier",
          issueDate: "2026-10-15T00:00:00.000Z",
          credentialId,
          verificationUrl,
          certificateUrl: up.body.assetRef,
          description: `Verified ${spec.category} credential summary.`,
          published: true,
          featured: idx === 0,
          displayOrder: idx,
        },
      });
      assert.equal(achCreate.status, 201, `Achievement create failed for ${spec.category}`);
      createdAchievementIds.push(achCreate.body.id);

      const catRes = await createJsonRequest(siteUrl, `/api/achievements?category=${spec.category}`);
      const dto = catRes.body.find((a) => a.id === achCreate.body.id);
      assert.ok(dto, `Missing ${spec.category} in /api/achievements`);
      assert.equal(dto.credentialId, credentialId);
      assert.equal(dto.verificationUrl, verificationUrl);
      assert.equal(
        JSON.stringify(catRes.body).includes(".blob.vercel-storage.com"),
        false,
        "Raw Blob storage URL leaked in GET /api/achievements"
      );
      await assertPrivateMediaDelivery(siteUrl, `/api/achievements/${achCreate.body.id}/file`, spec.mime);
    }

    const invalidCatRes = await createJsonRequest(siteUrl, "/api/achievements?category=INVALID");
    assert.equal(invalidCatRes.status, 400, "Expected 400 for invalid achievement category filter");

    // Edit an achievement metadata field
    const achEdit = await createJsonRequest(siteUrl, `/api/admin/achievements/${createdAchievementIds[1]}`, {
      method: "PATCH",
      cookie,
      body: { issuingOrganization: "Phase 8 Verifier Edited" },
    });
    assert.equal(achEdit.status, 200);
    assert.equal(achEdit.body.issuingOrganization, "Phase 8 Verifier Edited");
    check("achievements.crudAllFourCategoriesAndMetadata");

    // 6. Basic CDP Browser Smoke Verification (full interactive UI checks live in run-phase8-browser.mjs)
    browserUiSummary = await runChromeUiChecks({
      baseUrl: siteUrl,
      adminEmail: isolatedEnv.ADMIN_EMAIL,
      adminPassword: isolatedEnv.ADMIN_PASSWORD,
      totpSecretBase32,
      createdProjectTitle: updatedProjectTitle,
      createdAchievementTitle: uiAchievementTitle,
    });
    check("browserSmoke.liveProjectAndAchievementRendered");

    // 7. Unpublish privacy checks (Project + Achievement)
    const unpubProj = await createJsonRequest(siteUrl, `/api/admin/projects/${projectId}`, {
      method: "PATCH",
      cookie,
      body: { published: false },
    });
    assert.equal(unpubProj.status, 200);
    const unpubMedia = await fetch(`${siteUrl}/api/projects/${projectId}/media?slot=cover`);
    assert.equal(unpubMedia.status, 404, "Expected 404 after project unpublish");

    const ach0Id = createdAchievementIds[0];
    const unpubAch = await createJsonRequest(siteUrl, `/api/admin/achievements/${ach0Id}`, {
      method: "PATCH",
      cookie,
      body: { published: false },
    });
    assert.equal(unpubAch.status, 200);
    const unpubAchFile = await fetch(`${siteUrl}/api/achievements/${ach0Id}/file`);
    assert.equal(unpubAchFile.status, 404, "Expected 404 after achievement unpublish");
    check("security.unpublishBlocksPublicMedia");

    // 8. Deferred deletion + Shared asset preservation + Concurrent attach/delete safety
    const { head } = await import("@vercel/blob");

    const singleAttachProj = await createJsonRequest(siteUrl, "/api/admin/projects", {
      method: "POST",
      cookie,
      body: {
        title: `Deferred Delete Probe ${runTag}`,
        slug: `deferred-delete-probe-${runTag}`,
        category: "Systems",
        description: "Tests deferred Blob deletion after row deletion.",
        technologies: ["TypeScript"],
        image: coverUpload.body.assetRef,
        published: true,
        featured: false,
        displayOrder: 49,
      },
    });
    assert.equal(singleAttachProj.status, 201);

    // Delete every project using coverUpload + verify Blob deletion is intentionally DEFERRED (still exists in Blob head)
    for (const idToDel of [projectId, orderProj.body.id, singleAttachProj.body.id]) {
      const dRes = await createJsonRequest(siteUrl, `/api/admin/projects/${idToDel}`, { method: "DELETE", cookie });
      assert.equal(dRes.status, 200);
    }
    const stillExistsHead = await head(coverUpload.body.assetRef, {
      token: isolatedEnv.BLOB_READ_WRITE_TOKEN,
    });
    assert.ok(stillExistsHead?.url, "Expected detached asset to be deferred rather than inline hard-deleted");
    check("security.deferredAssetDeletionNoInlineDeleteRace");

    // Delete one achievement + verify its certificate Blob also remains deferred until sweep
    const delAch0 = await createJsonRequest(siteUrl, `/api/admin/achievements/${ach0Id}`, {
      method: "DELETE",
      cookie,
    });
    assert.equal(delAch0.status, 200);
    const achBlobStillExists = await head(uploadedBlobUrls[3], {
      token: isolatedEnv.BLOB_READ_WRITE_TOKEN,
    });
    assert.ok(achBlobStillExists?.url);
    check("achievements.deleteWithDeferredMediaCleanup");

    // Shared asset + concurrent attachment/deletion race safety
    const sharedCover = await uploadFixture(siteUrl, cookie, {
      purpose: "PROJECT_COVER",
      filename: "shared-cover.png",
      mimeType: "image/png",
      bytes: VALID_PNG_BYTES,
    });
    assert.equal(sharedCover.status, 201);
    uploadedBlobUrls.push(sharedCover.body.assetRef);

    const sharedP1 = await createJsonRequest(siteUrl, "/api/admin/projects", {
      method: "POST",
      cookie,
      body: {
        title: `Shared One ${runTag}`,
        slug: `shared-one-${runTag}`,
        category: "Systems",
        description: "Shared asset protection project 1.",
        technologies: ["Node"],
        image: sharedCover.body.assetRef,
        published: true,
        featured: false,
        displayOrder: 50,
      },
    });
    const sharedP2 = await createJsonRequest(siteUrl, "/api/admin/projects", {
      method: "POST",
      cookie,
      body: {
        title: `Shared Two ${runTag}`,
        slug: `shared-two-${runTag}`,
        category: "Systems",
        description: "Shared asset protection project 2.",
        technologies: ["Node"],
        image: sharedCover.body.assetRef,
        published: true,
        featured: false,
        displayOrder: 51,
      },
    });
    createdProjectIds.push(sharedP1.body.id, sharedP2.body.id);

    const delP1 = await createJsonRequest(siteUrl, `/api/admin/projects/${sharedP1.body.id}`, {
      method: "DELETE",
      cookie,
    });
    assert.equal(delP1.status, 200);
    await assertPrivateMediaDelivery(siteUrl, `/api/projects/${sharedP2.body.id}/media?slot=cover`, "image/png");
    check("security.sharedAssetPreserved");

    const [raceAttach, raceDelete] = await Promise.all([
      createJsonRequest(siteUrl, "/api/admin/projects", {
        method: "POST",
        cookie,
        body: {
          title: `Race Attach ${runTag}`,
          slug: `race-attach-${runTag}`,
          category: "Systems",
          description: "Concurrent attachment probe.",
          technologies: ["Node"],
          image: sharedCover.body.assetRef,
          published: true,
          featured: false,
          displayOrder: 52,
        },
      }),
      createJsonRequest(siteUrl, `/api/admin/projects/${sharedP2.body.id}`, {
        method: "DELETE",
        cookie,
      }),
    ]);
    assert.equal(raceAttach.status, 201);
    assert.equal(raceDelete.status, 200);
    createdProjectIds.push(raceAttach.body.id);
    await assertPrivateMediaDelivery(siteUrl, `/api/projects/${raceAttach.body.id}/media?slot=cover`, "image/png");
    check("security.concurrentAttachVsDeleteSafe");

    // 9. Contact submission -> Inbox retrieval -> Read -> Unread -> Delete (with live email disabled)
    const contactRes = await createJsonRequest(siteUrl, "/api/contact", {
      method: "POST",
      body: {
        name: "Phase 8 Automated Tester",
        email: "tester@example.com",
        subject: `Integration Check ${runTag}`,
        message: "Automated isolated integration test message verifying DB persistence without Resend email.",
      },
    });
    assert.equal(contactRes.status, 201, "Contact submission failed");
    const msgId = contactRes.body.id;
    createdMessageIds.push(msgId);

    const msgList = await createJsonRequest(siteUrl, "/api/admin/messages", { cookie });
    const inboxRows = Array.isArray(msgList.body) ? msgList.body : msgList.body?.messages || [];
    assert.ok(inboxRows.some((m) => m.id === msgId), "Submitted message missing in admin inbox");

    const msgRead = await createJsonRequest(siteUrl, `/api/admin/messages/${msgId}`, {
      method: "PATCH",
      cookie,
      body: { read: true },
    });
    assert.equal(msgRead.status, 200);
    assert.equal(msgRead.body.read, true);

    const msgUnread = await createJsonRequest(siteUrl, `/api/admin/messages/${msgId}`, {
      method: "PATCH",
      cookie,
      body: { read: false },
    });
    assert.equal(msgUnread.status, 200);
    assert.equal(msgUnread.body.read, false);

    const msgDel = await createJsonRequest(siteUrl, `/api/admin/messages/${msgId}`, {
      method: "DELETE",
      cookie,
    });
    assert.equal(msgDel.status, 200);
    const msgListAfter = await createJsonRequest(siteUrl, "/api/admin/messages", { cookie });
    const inboxAfterRows = Array.isArray(msgListAfter.body) ? msgListAfter.body : msgListAfter.body?.messages || [];
    assert.equal(
      inboxAfterRows.some((m) => m.id === msgId),
      false,
      "Deleted message still appeared in admin inbox"
    );

    assert.ok(!serverLogs.includes("Email notification failed"), "Resend unexpectedly attempted email send");
    check("contact.persistReadUnreadDeleteNoEmail");
  } finally {
    // 1. Delete ONLY exact test-owned DB records created in this run via isolated PrismaClient
    try {
      runPreflightCheck();
      const { PrismaClient } = await import("@prisma/client");
      const cleanupPrisma = new PrismaClient({ datasources: { db: { url: isolatedEnv.DATABASE_URL } } });
      if (createdProjectIds.length > 0) {
        const projs = await cleanupPrisma.project.findMany({
          where: { id: { in: createdProjectIds } },
          select: { id: true, image: true, screenshots: true },
        });
        for (const p of projs) {
          if (p.image) uploadedBlobUrls.push(p.image);
          for (const s of p.screenshots || []) uploadedBlobUrls.push(s);
        }
        await cleanupPrisma.project.deleteMany({ where: { id: { in: createdProjectIds } } });
      }
      if (createdAchievementIds.length > 0) {
        const achs = await cleanupPrisma.achievement.findMany({
          where: { id: { in: createdAchievementIds } },
          select: { id: true, certificateUrl: true },
        });
        for (const a of achs) {
          if (a.certificateUrl) uploadedBlobUrls.push(a.certificateUrl);
        }
        await cleanupPrisma.achievement.deleteMany({ where: { id: { in: createdAchievementIds } } });
      }
      if (createdMessageIds.length > 0) {
        await cleanupPrisma.message.deleteMany({ where: { id: { in: createdMessageIds } } });
      }
      await cleanupPrisma.$disconnect();
    } catch (err) {
      console.warn("Isolated DB test-record cleanup warning:", err);
    }

    // 2. Stop isolated server client cleanly BEFORE controlled temporary Blob cleanup
    serverProc.kill("SIGTERM");
    await delay(500);

    // 3. Delete ONLY the exact synthetic Blob URLs uploaded during this test run
    if (uploadedBlobUrls.length > 0 && isolatedEnv.BLOB_READ_WRITE_TOKEN) {
      let adminBaseline = null;
  let totpSecretBase32 = null;
  try {
        const { del } = await import("@vercel/blob");
        await del(uploadedBlobUrls, { token: isolatedEnv.BLOB_READ_WRITE_TOKEN });
      } catch (err) {
        console.warn("Temporary test Blob cleanup warning:", err);
      }
    }

    // 4. Clean synthetic security rows created during this test run on isolated DB
    try {
      const { PrismaClient } = await import("@prisma/client");
      const prisma = new PrismaClient({ datasources: { db: { url: isolatedEnv.DATABASE_URL } } });
      await prisma.adminSession.deleteMany({ where: { createdAt: { gte: runStartedAt } } });
      await prisma.auditLog.deleteMany({ where: { createdAt: { gte: runStartedAt } } });
      await prisma.rateLimitBucket.deleteMany({});
      await prisma.adminRecoveryCode.deleteMany({ where: { createdAt: { gte: runStartedAt } } });
      if (adminBaseline) {
        await prisma.admin.update({
          where: { id: adminBaseline.id },
          data: {
            totpEnabled: adminBaseline.totpEnabled,
            totpSecretEnc: adminBaseline.totpSecretEnc,
            totpPendingEnc: adminBaseline.totpPendingEnc,
            totpPendingExpiresAt: adminBaseline.totpPendingExpiresAt,
            totpPendingMode: adminBaseline.totpPendingMode,
            lastTotpStep: adminBaseline.lastTotpStep,
            sessionVersion: adminBaseline.sessionVersion,
            failedLoginCount: 0,
            lockedUntil: null,
          },
        });
      }
      await prisma.$disconnect();
    } catch {
      // Best-effort isolated DB security cleanup
    }
  }

  // Post-test verification: cloned Resume & DB counts restored, test Blob store empty
  const postflight = runPreflightCheck();
  assert.equal(
    postflight.liveProbe?.protectedResumeBaseline?.id || null,
    protectedResumeId,
    "Protected cloned Resume record ID changed during tests!"
  );
  assert.equal(
    postflight.liveProbe?.protectedResumeBaseline?.urlSha256Prefix || null,
    protectedResumeHash,
    "Protected cloned Resume URL changed during tests!"
  );
  assert.deepEqual(
    postflight.liveProbe?.counts,
    initialCounts,
    "Test database counts did not return to cloned baseline after cleanup!"
  );
  assert.equal(
    postflight.liveProbe?.testBlobStoreSampleCount,
    0,
    "Temporary uploaded Blob objects remain in test Blob store after controlled cleanup!"
  );

  console.log(
    JSON.stringify(
      {
        ok: true,
        preflightBranch: preflight.sanitizedConfig.expectedBranch,
        siteUrl,
        summary: {
          passed: checks.length,
          failed: 0,
          skipped: 0,
        },
        checks,
        browserUiSummary,
        cleanupVerification: {
          countsRestored: postflight.liveProbe.counts,
          testBlobStoreSampleCount: postflight.liveProbe.testBlobStoreSampleCount,
          protectedResumeUntouched: true,
        },
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error("Phase 8 integration suite failed:", err);
  process.exit(1);
});
