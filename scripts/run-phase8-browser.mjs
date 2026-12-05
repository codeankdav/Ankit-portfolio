import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import * as OTPAuth from "otpauth";

// Larger valid binary payloads so uploaded screenshots & certificates render visibly cleanly in UI
const VALID_PNG_64 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAALElEQVR42mNgYGD4z8DAwMiAAxjRBJjQBTDCJYgpwCUIK8AmCCnAJQgpwAUAc9YIAf/0+3IAAAAASUVORK5CYII=",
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

function parseScreenshotDir() {
  const idx = process.argv.indexOf("--screenshot-dir");
  if (idx !== -1 && process.argv[idx + 1]) {
    return path.resolve(process.argv[idx + 1]);
  }
  return path.resolve(os.tmpdir(), "phase8b-screenshots");
}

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
    try {
      const res = await fetch(`${baseUrl}/api/projects`);
      if (res.ok || res.status < 500) return;
    } catch {
      // Server booting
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
  let sessionCookie = "";
  let csrfToken = "";
  for (const header of setCookies) {
    const match = header.match(/ankit_admin_session=([^;]+)/);
    if (match && match[1]) sessionCookie = `ankit_admin_session=${match[1]}`;
    const csrf = header.match(/ankit_admin_csrf=([^;]+)/);
    if (csrf && csrf[1]) csrfToken = csrf[1];
  }
  if (!sessionCookie || !csrfToken) {
    throw new Error("Admin login did not return session and CSRF cookies");
  }
  return { cookie: `${sessionCookie}; ankit_admin_csrf=${csrfToken}`, csrfToken };
}

async function apiJson(baseUrl, pathname, opts = {}) {
  const cookieHeader = typeof opts.cookie === "string" ? opts.cookie : opts.cookie?.cookie;
  const csrfToken = opts.csrfToken || (typeof opts.cookie === "object" ? opts.cookie?.csrfToken : null);

  const res = await fetch(`${baseUrl}${pathname}`, {
    method: opts.method || "GET",
    headers: {
      ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      ...(csrfToken ? { "X-CSRF-Token": csrfToken } : {}),
      ...(opts.body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, body: json };
}

async function createCdpClient(chromePath, debugPort) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "phase8b-chrome-"));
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
  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
      const targets = await res.json();
      const target = targets.find((t) => t.type === "page");
      if (target?.webSocketDebuggerUrl) {
        wsUrl = target.webSocketDebuggerUrl;
        break;
      }
    } catch {
      // Wait for CDP endpoint
    }
    await delay(250);
  }
  if (!wsUrl) {
    chromeProc.kill("SIGTERM");
    fs.rmSync(userDataDir, { recursive: true, force: true });
    throw new Error("Failed to attach Chrome CDP");
  }

  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });

  const consoleErrors = [];
  const pageErrors = [];
  const failed5xx = [];
  const uploadedAssetRefs = [];
  const uploadRequestIds = new Set();
  let msgId = 0;
  const pending = new Map();

  const cdp = (method, params = {}, timeoutMs = 20_000) =>
    new Promise((resolve, reject) => {
      const id = ++msgId;
      const timer = setTimeout(() => {
        if (pending.has(id)) {
          pending.delete(id);
          reject(new Error(`CDP call ${method} timed out after ${timeoutMs}ms`));
        }
      }, timeoutMs);
      pending.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });
      ws.send(JSON.stringify({ id, method, params }));
    });

  ws.addEventListener("message", (ev) => {
    const msg = JSON.parse(String(ev.data));
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    } else if (msg.method === "Runtime.consoleAPICalled" && msg.params?.type === "error") {
      consoleErrors.push(JSON.stringify(msg.params.args || []));
    } else if (msg.method === "Runtime.exceptionThrown") {
      pageErrors.push(msg.params?.exceptionDetails?.text || "Runtime exception");
    } else if (msg.method === "Network.responseReceived") {
      const { requestId, response } = msg.params || {};
      if (response?.status >= 500) {
        failed5xx.push(`${response.status} ${response.url}`);
      }
      if (response?.status === 201 && String(response?.url || "").includes("/api/admin/upload")) {
        uploadRequestIds.add(requestId);
      }
    } else if (msg.method === "Network.loadingFinished" && uploadRequestIds.has(msg.params?.requestId)) {
      const reqId = msg.params.requestId;
      uploadRequestIds.delete(reqId);
      cdp("Network.getResponseBody", { requestId: reqId })
        .then((res) => {
          const payload = JSON.parse(res.body || "{}");
          if (payload?.assetRef) uploadedAssetRefs.push(payload.assetRef);
        })
        .catch(() => { });
    }
  });

  await cdp("Page.enable");
  await cdp("Runtime.enable");
  await cdp("DOM.enable");
  await cdp("Network.enable");

  const evaluate = async (expression) => {
    const res = await cdp("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(`Browser eval error: ${res.exceptionDetails.text} ${JSON.stringify(res.exceptionDetails.exception || {})}`);
    }
    return res.result?.value;
  };

  const setViewport = async (width, height, mobile = false) => {
    await cdp("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: mobile ? 2 : 1,
      mobile,
    });
  };

  const navigate = async (url) => {
    await cdp("Page.navigate", { url });
    await delay(1800);
  };

  const screenshot = async (destPath) => {
    const res = await cdp("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(destPath, Buffer.from(res.data, "base64"));
  };

  const setFileOnInputIndex = async (inputIndex, filePaths) => {
    const doc = await cdp("DOM.getDocument", { depth: -1 });
    const q = await cdp("DOM.querySelectorAll", {
      nodeId: doc.root.nodeId,
      selector: 'input[type="file"]',
    });
    const nodeId = q.nodeIds[inputIndex];
    if (!nodeId) {
      throw new Error(`Missing file input at index ${inputIndex} (total=${q.nodeIds.length})`);
    }
    await cdp("DOM.setFileInputFiles", { nodeId, files: filePaths });
  };

  return {
    cdp,
    evaluate,
    setViewport,
    navigate,
    screenshot,
    setFileOnInputIndex,
    consoleErrors,
    pageErrors,
    failed5xx,
    uploadedAssetRefs,
    close: async () => {
      ws.close();
      chromeProc.kill("SIGTERM");
      await delay(500);
      try {
        fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
      } catch {
        // Ignore macOS Chrome lock teardown race on temp dir
      }
    },
  };
}

async function waitForCondition(evaluate, expr, timeoutMs = 15_000, label = "condition") {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ok = await evaluate(expr);
    if (ok) return true;
    await delay(250);
  }
  const diag = await evaluate(`JSON.stringify({
    path: window.location.pathname,
    dialog: (document.querySelector('[role="dialog"]')?.textContent || "").slice(0, 350),
    rows: Array.from(document.querySelectorAll('table tbody tr')).map((r) => (r.textContent || "").slice(0, 100)),
    submitBtn: document.querySelector('[role="dialog"] form button[type="submit"]')?.textContent || null,
    submitDisabled: document.querySelector('[role="dialog"] form button[type="submit"]')?.disabled ?? null,
    lastProjSubmit: window.__lastProjSubmit || null
  })`).catch(() => "unavailable");
  throw new Error(`Timed out waiting for browser ${label} | diag=${diag}`);
}

async function main() {
  const screenshotDir = parseScreenshotDir();
  fs.mkdirSync(screenshotDir, { recursive: true });

  const preflight = runPreflightCheck();
  const { env: isolatedEnv, siteUrl, port } = await loadTestEnvRuntime();
  const protectedResumeId = preflight.liveProbe?.protectedResumeBaseline?.id || null;
  const protectedResumeHash = preflight.liveProbe?.protectedResumeBaseline?.urlSha256Prefix || null;
  const initialCounts = preflight.liveProbe?.counts || null;

  const chromePath = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  assert.ok(fs.existsSync(chromePath), "Google Chrome binary missing");

  // Prepare temporary fixture files on disk for Chrome DOM.setFileInputFiles
  const fixtureDir = fs.mkdtempSync(path.join(os.tmpdir(), "phase8b-fixtures-"));
  const coverPngPath = path.join(fixtureDir, "ui-cover.png");
  const shotJpgPath = path.join(fixtureDir, "ui-shot-1.jpg");
  const shotWebpPath = path.join(fixtureDir, "ui-shot-2.webp");
  const internPdfPath = path.join(fixtureDir, "ui-internship.pdf");
  const hackPngPath = path.join(fixtureDir, "ui-hackathon.png");

  fs.writeFileSync(coverPngPath, VALID_PNG_64);
  fs.writeFileSync(shotJpgPath, VALID_JPEG_BYTES);
  fs.writeFileSync(shotWebpPath, VALID_WEBP_BYTES);
  fs.writeFileSync(internPdfPath, VALID_PDF_BYTES);
  fs.writeFileSync(hackPngPath, VALID_PNG_64);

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

  const runStartedAt = new Date();
  const runTag = Date.now();
  const uiProjectTitle = `UI E2E Project ${runTag}`;
  const uiProjectEditedTitle = `UI E2E Project Published ${runTag}`;
  const uiPdfAchTitle = `UI Internship PDF ${runTag}`;
  const uiImgAchTitle = `UI Hackathon PNG ${runTag}`;
  const uiContactSubject = `UI Contact Inquiry ${runTag}`;

  const browserChecks = [];
  const screenshots = {};
  let chrome = null;
  const uploadedBlobUrlsToClean = [];

  let adminBaseline = null;
  let totpSecretBase32 = null;

  try {
    await waitForHttpReady(siteUrl);

    // Snapshot admin baseline and ensure MFA is active for Phase 8D browser verification
    const { PrismaClient } = await import("@prisma/client");
    const setupPrisma = new PrismaClient({ datasources: { db: { url: isolatedEnv.DATABASE_URL } } });
    adminBaseline = await setupPrisma.admin.findFirstOrThrow({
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
    await setupPrisma.$disconnect();

    if (adminBaseline.totpEnabled) {
      const resetPrisma = new PrismaClient({ datasources: { db: { url: isolatedEnv.DATABASE_URL } } });
      await resetPrisma.admin.update({
        where: { id: adminBaseline.id },
        data: { totpEnabled: false, totpSecretEnc: null, lastTotpStep: null },
      });
      await resetPrisma.$disconnect();
    }

    {
      const loginRes = await fetch(`${siteUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: isolatedEnv.ADMIN_EMAIL,
          password: isolatedEnv.ADMIN_PASSWORD,
        }),
      });
      assert.equal(loginRes.status, 200, "Initial admin login for temporary MFA setup failed");
      const setCookies = loginRes.headers.getSetCookie();
      const sessionCookie = setCookies.find((c) => c.startsWith("ankit_admin_session="))?.split(";")[0];
      const csrfCookie = setCookies.find((c) => c.startsWith("ankit_admin_csrf="))?.split(";")[0];
      const csrfToken = csrfCookie?.split("=")[1];
      const cookieHeader = `${sessionCookie}; ${csrfCookie}`;

      const setupRes = await fetch(`${siteUrl}/api/admin/security/2fa/enroll`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: cookieHeader,
          "X-CSRF-Token": csrfToken,
          Origin: siteUrl,
        },
        body: JSON.stringify({ password: isolatedEnv.ADMIN_PASSWORD }),
      });
      assert.equal(setupRes.status, 200, "Temporary 2FA setup failed");
      const setupBody = await setupRes.json();
      totpSecretBase32 = setupBody.manualSecret || setupBody.secret;
      const totpCode = new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(totpSecretBase32) }).generate();

      const confirmRes = await fetch(`${siteUrl}/api/admin/security/2fa/verify-enroll`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: cookieHeader,
          "X-CSRF-Token": csrfToken,
          Origin: siteUrl,
        },
        body: JSON.stringify({ code: totpCode }),
      });
      assert.equal(confirmRes.status, 200, "Temporary 2FA confirm failed");

      await fetch(`${siteUrl}/api/auth/logout`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: cookieHeader,
          "X-CSRF-Token": csrfToken,
          Origin: siteUrl,
        },
        body: JSON.stringify({}),
      });
    }

    chrome = await createCdpClient(chromePath, 9339);
    await chrome.setViewport(1440, 900, false);

    // 1. Admin Login via Real UI Form (with MFA challenge)
    await chrome.navigate(`${siteUrl}/admin/login`);
    await chrome.evaluate(`(() => {
      const email = document.querySelector('input[type="email"]');
      const pass = document.querySelector('input[type="password"]');
      const form = document.querySelector('form');
      if (!email || !pass || !form) throw new Error("Login form missing");
      const setVal = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      setVal.call(email, ${JSON.stringify(isolatedEnv.ADMIN_EMAIL)});
      email.dispatchEvent(new Event("input", { bubbles: true }));
      setVal.call(pass, ${JSON.stringify(isolatedEnv.ADMIN_PASSWORD)});
      pass.dispatchEvent(new Event("input", { bubbles: true }));
      form.requestSubmit();
    })()`);

    await waitForCondition(
      chrome.evaluate,
      `window.location.pathname === "/admin/dashboard" || Boolean(document.querySelector('input[autocomplete="one-time-code"]'))`,
      15_000,
      "2FA challenge or dashboard redirect"
    );

    const needs2fa = await chrome.evaluate(`Boolean(document.querySelector('input[autocomplete="one-time-code"]'))`);
    if (needs2fa) {
      assert.ok(totpSecretBase32, "Browser login prompted for 2FA without test TOTP secret");
      const mfaCode = new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(totpSecretBase32) }).generate({
        timestamp: Date.now() + 30_000,
      });
      await chrome.evaluate(`(() => {
        const otpInput = document.querySelector('input[autocomplete="one-time-code"]');
        const form = otpInput?.closest('form') || document.querySelector('form');
        if (!otpInput || !form) throw new Error("2FA form missing");
        const setVal = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
        setVal.call(otpInput, ${JSON.stringify(mfaCode)});
        otpInput.dispatchEvent(new Event("input", { bubbles: true }));
        form.requestSubmit();
      })()`);
      await waitForCondition(chrome.evaluate, `window.location.pathname === "/admin/dashboard"`, 15_000, "dashboard redirect after 2FA");
    }
    browserChecks.push({ name: "admin.login", status: "PASS" });

    // 2. Admin Studio: Navigate to Projects -> Create Draft -> Upload Cover PNG & Gallery JPEG/WebP -> Save -> Edit & Publish
    await waitForCondition(
      chrome.evaluate,
      `document.querySelectorAll('aside[aria-label="Admin dashboard navigation"] nav button').length >= 4`,
      10_000,
      "admin sidebar ready"
    );
    await chrome.evaluate(`(() => {
      const btns = Array.from(document.querySelectorAll('aside[aria-label="Admin dashboard navigation"] nav button'));
      const nav = btns.find((b) => (b.textContent || "").includes("Projects"));
      if (!nav) throw new Error("Projects sidebar button missing");
      nav.click();
    })()`);
    await waitForCondition(chrome.evaluate, `document.body.innerText.includes("Add Project")`, 10_000, "Projects panel");

    await chrome.evaluate(`(() => {
      const btn = Array.from(document.querySelectorAll("button")).find((b) => b.innerText.includes("Add Project"));
      if (!btn) throw new Error("Add Project button missing");
      btn.click();
    })()`);
    await waitForCondition(chrome.evaluate, `document.body.innerText.includes("Create New Project")`, 10_000, "ProjectEditor modal");

    // Fill form fields inside ProjectEditor
    await chrome.evaluate(`(() => {
      const setInput = (selector, value) => {
        const el = document.querySelector(selector);
        if (!el) throw new Error("Missing field " + selector);
        const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      };
      setInput('input[placeholder="e.g. FakeGuard"]', ${JSON.stringify(uiProjectTitle)});
      setInput('input[placeholder="e.g. AI TRUST & SECURITY"]', "AI SYSTEMS");
      setInput('input[placeholder="Next.js, Python, FastAPI"]', "Next.js, TypeScript, Prisma");
      setInput('textarea', "Browser-driven UI integration project with uploaded cover and multi-screenshot gallery.");
      setInput('input[placeholder="https://github.com/..."]', "https://github.com/example/ui-e2e");
      setInput('input[placeholder="https://..."]', "https://demo.example.com/ui-e2e");
    })()`);

    // Upload Cover PNG via real file input #0 & wait for thumbnail preview
    await chrome.setFileOnInputIndex(0, [coverPngPath]);
    await waitForCondition(chrome.evaluate, `Boolean(document.querySelector('img[alt="Cover preview"]'))`, 15_000, "cover upload preview");

    // Upload Gallery JPEG & WebP sequentially via real file input #1 (single-file MediaUploader input)
    await chrome.setFileOnInputIndex(1, [shotJpgPath]);
    await waitForCondition(
      chrome.evaluate,
      `Boolean(document.querySelector('img[alt="Gallery screenshot 1"]'))`,
      15_000,
      "1st uploaded gallery screenshot"
    );
    await chrome.setFileOnInputIndex(1, [shotWebpPath]);
    await waitForCondition(
      chrome.evaluate,
      `Boolean(document.querySelector('img[alt="Gallery screenshot 2"]'))`,
      15_000,
      "2nd uploaded gallery screenshot"
    );

    // Save draft first
    await waitForCondition(
      chrome.evaluate,
      `Boolean(document.querySelector('form button[type="submit"]:not([disabled])'))`,
      10_000,
      "submit button enabled after uploads"
    );
    await chrome.evaluate(`(() => {
      const checkboxes = Array.from(document.querySelectorAll('form input[type="checkbox"]'));
      const pubBox = checkboxes.find((c) => c.closest("label")?.innerText.toLowerCase().includes("publish"));
      if (pubBox && pubBox.checked) pubBox.click();
    })()`);
    await delay(150);
    await chrome.evaluate(`(() => {
      const form = document.querySelector('[role="dialog"] form');
      if (!form) throw new Error("No dialog form found");
      if (!form.reportValidity()) throw new Error("Project form validation failed");
      const btn = form.querySelector('button[type="submit"]');
      if (!btn) throw new Error("No submit button inside dialog form");
      btn.scrollIntoView({ behavior: "instant", block: "center" });
      window.__lastProjSubmit = {
        btnText: btn.textContent,
        disabled: btn.disabled,
        slugVal: form.querySelector('input[placeholder="e.g. fakeguard"]')?.value,
        titleVal: form.querySelector('input[placeholder="e.g. FakeGuard"]')?.value,
      };
      form.requestSubmit(btn);
    })()`);
    await waitForCondition(
      chrome.evaluate,
      `(() => {
        const errEl = document.querySelector('[role="dialog"] [role="alert"]');
        if (errEl) throw new Error("ProjectEditor error banner: " + errEl.textContent);
        return (document.body.textContent || "").includes(${JSON.stringify(uiProjectTitle)}) && !document.querySelector('button[aria-label="Close project editor"]');
      })()`,
      15_000,
      "draft project in table"
    );

    // Edit newly created project in Admin UI -> rename & toggle Published checkbox -> Save
    await chrome.evaluate(`(() => {
      const btn = document.querySelector('button[aria-label="Edit ' + ${JSON.stringify(uiProjectTitle)} + '"]');
      if (!btn) throw new Error("Edit project button missing");
      btn.click();
    })()`);
    await waitForCondition(chrome.evaluate, `Boolean(document.querySelector('button[aria-label="Close project editor"]'))`, 10_000, "Edit Project dialog");

    await chrome.evaluate(`(() => {
      const titleEl = document.querySelector('input[placeholder="e.g. FakeGuard"]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(titleEl, ${JSON.stringify(uiProjectEditedTitle)});
      titleEl.dispatchEvent(new Event("input", { bubbles: true }));
      const checkboxes = Array.from(document.querySelectorAll('form input[type="checkbox"]'));
      const pubBox = checkboxes.find((c) => c.closest("label")?.innerText.toLowerCase().includes("publish"));
      if (pubBox && !pubBox.checked) pubBox.click();
    })()`);
    await delay(150);
    await chrome.evaluate(`(() => {
      const form = document.querySelector('[role="dialog"] form');
      if (!form) throw new Error("No dialog form found for edit");
      if (!form.reportValidity()) throw new Error("Edit project form validation failed");
      const btn = form.querySelector('button[type="submit"]');
      form.requestSubmit(btn);
    })()`);
    await waitForCondition(
      chrome.evaluate,
      `(() => {
        const errEl = document.querySelector('[role="dialog"] [role="alert"]');
        if (errEl) throw new Error("ProjectEditor edit error banner: " + errEl.textContent);
        return (document.body.textContent || "").includes(${JSON.stringify(uiProjectEditedTitle)}) && !document.querySelector('button[aria-label="Close project editor"]');
      })()`,
      15_000,
      "published edited project in table"
    );
    await delay(600);
    screenshots.adminProjectsDesktop = path.join(screenshotDir, "phase8b-admin-projects-desktop.png");
    await chrome.screenshot(screenshots.adminProjectsDesktop);
    browserChecks.push({ name: "admin.projectCreateUploadEditPublish", status: "PASS" });

    // 3. Admin Studio: Achievements -> Add INTERNSHIP (PDF) & HACKATHON (PNG) -> Publish with confirmation dialog
    await chrome.evaluate(`(() => {
      const btns = Array.from(document.querySelectorAll('aside[aria-label="Admin dashboard navigation"] nav button'));
      const nav = btns.find((b) => (b.textContent || "").includes("Achievements"));
      if (!nav) throw new Error("Achievements sidebar button missing");
      nav.click();
    })()`);
    await waitForCondition(chrome.evaluate, `document.body.innerText.includes("Add Achievement")`, 10_000, "Achievements panel");

    const addAchievementViaUi = async ({ title, category, filePath, expectImg }) => {
      await chrome.evaluate(`(() => {
        const btn = Array.from(document.querySelectorAll("button")).find((b) => b.innerText.includes("Add Achievement"));
        if (!btn) throw new Error("Add Achievement button missing");
        btn.click();
      })()`);
      await waitForCondition(chrome.evaluate, `Boolean(document.querySelector('input[placeholder="e.g. AWS Academy Cloud Foundations"]'))`, 10_000, "AchievementEditor modal");

      await chrome.evaluate(`(() => {
        const setInput = (el, val) => {
          const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : el.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
          Object.getOwnPropertyDescriptor(proto, "value").set.call(el, val);
          el.dispatchEvent(new Event("input", { bubbles: true }));
          el.dispatchEvent(new Event("change", { bubbles: true }));
        };
        setInput(document.querySelector('input[placeholder="e.g. AWS Academy Cloud Foundations"]'), ${JSON.stringify(title)});
        setInput(document.querySelector("form select"), ${JSON.stringify(category)});
        setInput(document.querySelector('input[placeholder="e.g. AWS Academy, MLH, Coursera"]'), "Phase 8B Browser Verifier");
        setInput(document.querySelector('input[placeholder="Optional certificate or badge ID"]'), "UI-CRED-" + ${JSON.stringify(category)});
        setInput(document.querySelector('input[placeholder="https://..."]'), "https://verify.example.com/" + ${JSON.stringify(category.toLowerCase())});
      })()`);

      await delay(200);
      await chrome.setFileOnInputIndex(0, [filePath]);
      await waitForCondition(
        chrome.evaluate,
        expectImg
          ? `Boolean(document.querySelector('img[alt="Attached certificate"]'))`
          : `document.body.innerText.includes("PDF Certificate Attached")`,
        15_000,
        `certificate preview for ${title}`
      );

      // Toggle publish & submit -> handle Confirm Publishing Certificate dialog
      await waitForCondition(
        chrome.evaluate,
        `Boolean(document.querySelector('[role="dialog"] form button[type="submit"]:not([disabled])'))`,
        10_000,
        "achievement submit enabled"
      );
      await chrome.evaluate(`(() => {
        const checkboxes = Array.from(document.querySelectorAll('[role="dialog"] form input[type="checkbox"]'));
        const pubBox = checkboxes.find((c) => c.closest("label")?.innerText.toLowerCase().includes("publish"));
        if (pubBox && !pubBox.checked) pubBox.click();
      })()`);
      await delay(150);
      await chrome.evaluate(`(() => {
        const form = document.querySelector('[role="dialog"] form');
        if (!form) throw new Error("Achievement dialog form missing");
        if (!form.reportValidity()) throw new Error("Achievement form validation failed");
        const btn = form.querySelector('button[type="submit"]');
        form.requestSubmit(btn);
      })()`);
      await waitForCondition(
        chrome.evaluate,
        `document.body.innerText.includes("Confirm Publishing Certificate")`,
        10_000,
        "Confirm Publishing modal"
      );
      await chrome.evaluate(`(() => {
        const btn = Array.from(document.querySelectorAll("button")).find((b) => b.innerText.includes("Confirm & Publish"));
        if (!btn) throw new Error("Confirm & Publish button missing");
        btn.click();
      })()`);
      await waitForCondition(
        chrome.evaluate,
        `document.body.innerText.includes(${JSON.stringify(title)}) && !document.body.innerText.includes("Confirm Publishing Certificate")`,
        15_000,
        `published achievement ${title} in table`
      );
    };

    await addAchievementViaUi({
      title: uiPdfAchTitle,
      category: "INTERNSHIP",
      filePath: internPdfPath,
      expectImg: false,
    });
    await addAchievementViaUi({
      title: uiImgAchTitle,
      category: "HACKATHON",
      filePath: hackPngPath,
      expectImg: true,
    });
    await delay(500);
    screenshots.adminAchievementsDesktop = path.join(screenshotDir, "phase8b-admin-achievements-desktop.png");
    await chrome.screenshot(screenshots.adminAchievementsDesktop);
    browserChecks.push({ name: "admin.achievementsCreateUploadPdfAndPngPublish", status: "PASS" });

    // 4. Public Portfolio Desktop (`1440x900`) — Projects, Gallery Modal, Achievements Filters, Modals, Contact Submit
    await chrome.navigate(`${siteUrl}/`);
    await waitForCondition(
      chrome.evaluate,
      `document.body.innerText.includes(${JSON.stringify(uiProjectEditedTitle)})`,
      15_000,
      "UI project on public homepage"
    );

    // Scroll to UI project and verify real media loaded (naturalWidth > 0)
    await chrome.evaluate(`(() => {
      const heading = Array.from(document.querySelectorAll("#projects h3")).find((el) => el.innerText.includes(${JSON.stringify(uiProjectEditedTitle)}));
      if (!heading) throw new Error("UI Project heading not rendered in #projects");
      heading.scrollIntoView({ behavior: "instant", block: "center" });
    })()`);
    await delay(1000);
    const projectImagesLoaded = await chrome.evaluate(`(() => {
      const imgs = Array.from(document.querySelectorAll("#projects img"));
      return imgs.some((img) => img.complete && img.naturalWidth > 0 && img.src.includes("/api/projects/"));
    })()`);
    assert.ok(projectImagesLoaded, "Uploaded project proxy images failed to render in #projects");
    screenshots.publicProjectsDesktop = path.join(screenshotDir, "phase8b-public-projects-desktop.png");
    await chrome.screenshot(screenshots.publicProjectsDesktop);

    // Open Fullscreen Project Gallery Modal & advance slide
    await chrome.evaluate(`(() => {
      const btn = document.querySelector('button[aria-label^="Open fullscreen preview for ' + ${JSON.stringify(uiProjectEditedTitle)} + '"]');
      if (!btn) throw new Error("Fullscreen project gallery trigger missing");
      btn.click();
    })()`);
    await waitForCondition(
      chrome.evaluate,
      `Boolean(document.querySelector('button[aria-label="Close gallery preview"]'))`,
      10_000,
      "ProjectGalleryModal open"
    );
    await chrome.evaluate(`(() => {
      const nextBtn = document.querySelector('button[aria-label="Next screenshot"]');
      if (nextBtn) nextBtn.click();
    })()`);
    await delay(500);
    screenshots.publicGalleryModal = path.join(screenshotDir, "phase8b-public-gallery-modal.png");
    await chrome.screenshot(screenshots.publicGalleryModal);
    await chrome.evaluate(`document.querySelector('button[aria-label="Close gallery preview"]').click()`);
    await delay(300);
    browserChecks.push({ name: "public.projectsAndFullscreenGalleryModal", status: "PASS" });

    // Scroll to Achievements & test Category Filtering + Image/PDF Modals
    await chrome.evaluate(`document.getElementById("achievements").scrollIntoView({ behavior: "instant", block: "start" })`);
    await delay(1000);
    screenshots.publicAchievementsDesktop = path.join(screenshotDir, "phase8b-public-achievements-desktop.png");
    await chrome.screenshot(screenshots.publicAchievementsDesktop);

    // Filter to Hackathons -> inspect PNG certificate modal
    await chrome.evaluate(`(() => {
      const btn = Array.from(document.querySelectorAll("#achievements nav button")).find((b) => b.innerText.includes("Hackathons"));
      if (!btn) throw new Error("Hackathons filter button missing");
      btn.click();
    })()`);
    await delay(400);
    await chrome.evaluate(`(() => {
      const btn = document.querySelector('button[aria-label="View certificate for ' + ${JSON.stringify(uiImgAchTitle)} + '"]');
      if (!btn) throw new Error("View certificate button missing for Hackathon PNG");
      btn.click();
    })()`);
    await waitForCondition(
      chrome.evaluate,
      `Boolean(document.querySelector('button[aria-label="Close certificate viewer"]'))`,
      10_000,
      "PNG certificate modal"
    );
    await delay(600);
    screenshots.publicCertImageModal = path.join(screenshotDir, "phase8b-public-cert-image-modal.png");
    await chrome.screenshot(screenshots.publicCertImageModal);
    await chrome.evaluate(`document.querySelector('button[aria-label="Close certificate viewer"]').click()`);
    await delay(300);

    // Filter to Internships -> inspect PDF certificate modal
    await chrome.evaluate(`(() => {
      const btn = Array.from(document.querySelectorAll("#achievements nav button")).find((b) => b.innerText.includes("Internships"));
      if (!btn) throw new Error("Internships filter button missing");
      btn.click();
    })()`);
    await delay(400);
    await chrome.evaluate(`(() => {
      const btn = document.querySelector('button[aria-label="View certificate for ' + ${JSON.stringify(uiPdfAchTitle)} + '"]');
      if (!btn) throw new Error("View certificate button missing for Internship PDF");
      btn.click();
    })()`);
    await waitForCondition(
      chrome.evaluate,
      `Boolean(document.querySelector('button[aria-label="Close certificate viewer"]'))`,
      10_000,
      "PDF certificate modal"
    );
    await delay(900);
    screenshots.publicCertPdfModal = path.join(screenshotDir, "phase8b-public-cert-pdf-modal.png");
    await chrome.screenshot(screenshots.publicCertPdfModal);
    await chrome.evaluate(`document.querySelector('button[aria-label="Close certificate viewer"]').click()`);
    await delay(300);
    browserChecks.push({ name: "public.achievementsFilterAndImagePdfModals", status: "PASS" });

    // 5. Submit Real Contact Form through Public `#contact` Section
    await chrome.evaluate(`(() => {
      const contact = document.getElementById("contact");
      contact.scrollIntoView({ behavior: "instant", block: "center" });
      const setVal = (selector, value) => {
        const el = document.querySelector(selector);
        if (!el) throw new Error("Missing contact field " + selector);
        const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
        el.dispatchEvent(new Event("input", { bubbles: true }));
      };
      setVal('#contact input[placeholder="Your name"]', "Browser UI Tester");
      setVal('#contact input[placeholder="your.email@domain.com"]', "ui-tester@example.com");
      setVal('#contact input[placeholder="Collaboration or Project Inquiry"]', ${JSON.stringify(uiContactSubject)});
      setVal('#contact textarea', "Testing end-to-end contact submission from Chrome without live Resend email.");
      document.querySelector('#contact form').requestSubmit();
    })()`);
    await waitForCondition(
      chrome.evaluate,
      `document.getElementById("contact").innerText.includes("Your message has been received") || document.getElementById("contact").innerText.includes("Message Sent") || document.getElementById("contact").innerText.includes("received")`,
      15_000,
      "public contact submission confirmation"
    );
    browserChecks.push({ name: "public.contactFormSubmission", status: "PASS" });

    // 6. Admin Messages UI Management (Read / Unread toggle in Inbox)
    await chrome.navigate(`${siteUrl}/admin/dashboard`);
    await waitForCondition(
      chrome.evaluate,
      `document.querySelectorAll('aside[aria-label="Admin dashboard navigation"] nav button').length >= 4`,
      10_000,
      "dashboard loaded"
    );
    await chrome.evaluate(`(() => {
      const btns = Array.from(document.querySelectorAll('aside[aria-label="Admin dashboard navigation"] nav button'));
      const nav = btns.find((b) => (b.textContent || "").includes("Messages"));
      if (!nav) throw new Error("Messages sidebar button missing");
      nav.click();
    })()`);
    await waitForCondition(
      chrome.evaluate,
      `document.body.innerText.includes(${JSON.stringify(uiContactSubject)})`,
      10_000,
      "submitted message visible in Admin Inbox"
    );
    await chrome.evaluate(`(() => {
      const msgBtn = Array.from(document.querySelectorAll('[aria-label="Inbox list"] button')).find((b) => b.innerText.includes(${JSON.stringify(uiContactSubject)}));
      if (!msgBtn) throw new Error("Message row missing in inbox");
      msgBtn.click();
    })()`);
    await waitForCondition(
      chrome.evaluate,
      `document.body.innerText.includes("Mark as Read") || document.body.innerText.includes("Mark as Unread")`,
      10_000,
      "message detail view"
    );
    await chrome.evaluate(`(() => {
      const toggle = Array.from(document.querySelectorAll("button")).find((b) => b.innerText.includes("Mark as Read"));
      if (toggle) toggle.click();
    })()`);
    await waitForCondition(chrome.evaluate, `document.body.innerText.includes("Mark as Unread")`, 10_000, "marked read");
    screenshots.adminMessagesDesktop = path.join(screenshotDir, "phase8b-admin-messages-desktop.png");
    await chrome.screenshot(screenshots.adminMessagesDesktop);
    browserChecks.push({ name: "admin.messagesReadToggle", status: "PASS" });

    // 7. Mobile Layout (`390x844`) Public & Admin Screenshots + Overflow Checks
    await chrome.setViewport(390, 844, true);
    await chrome.navigate(`${siteUrl}/`);
    await waitForCondition(chrome.evaluate, `document.body.innerText.includes(${JSON.stringify(uiProjectEditedTitle)})`, 15_000, "mobile homepage");
    await chrome.evaluate(`document.getElementById("projects").scrollIntoView({ behavior: "instant", block: "start" })`);
    await delay(900);
    const mobileOverflow = await chrome.evaluate(`document.documentElement.scrollWidth > window.innerWidth + 2`);
    assert.equal(mobileOverflow, false, "Horizontal overflow detected on mobile public layout");
    screenshots.publicProjectsMobile = path.join(screenshotDir, "phase8b-public-projects-mobile.png");
    await chrome.screenshot(screenshots.publicProjectsMobile);

    await chrome.evaluate(`document.getElementById("achievements").scrollIntoView({ behavior: "instant", block: "start" })`);
    await delay(800);
    screenshots.publicAchievementsMobile = path.join(screenshotDir, "phase8b-public-achievements-mobile.png");
    await chrome.screenshot(screenshots.publicAchievementsMobile);

    await chrome.navigate(`${siteUrl}/admin/dashboard`);
    await delay(1000);
    screenshots.adminMobile = path.join(screenshotDir, "phase8b-admin-mobile.png");
    await chrome.screenshot(screenshots.adminMobile);
    browserChecks.push({ name: "mobile.publicAndAdminResponsive", status: "PASS" });

    // 8. Reduced Motion (`prefers-reduced-motion: reduce`) Desktop Verification
    await chrome.setViewport(1440, 900, false);
    await chrome.cdp("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value: "reduce" }],
    });
    await chrome.navigate(`${siteUrl}/`);
    await delay(1200);
    const reducedMotionVisible = await chrome.evaluate(`(() => {
      const sections = ["about", "projects", "experience", "achievements", "contact"];
      return sections.every((id) => {
        const el = document.getElementById(id);
        return el && Number.parseFloat(getComputedStyle(el).opacity) > 0.5;
      });
    })()`);
    assert.ok(reducedMotionVisible, "Reduced-motion sections failed visibility check");
    browserChecks.push({ name: "accessibility.reducedMotionRendering", status: "PASS" });

    assert.equal(chrome.consoleErrors.length, 0, `Browser console errors: ${chrome.consoleErrors.join(" | ")}`);
    assert.equal(chrome.pageErrors.length, 0, `Browser runtime errors: ${chrome.pageErrors.join(" | ")}`);
    assert.equal(chrome.failed5xx.length, 0, `HTTP 5xx responses: ${chrome.failed5xx.join(" | ")}`);
    assert.ok(!serverLogs.includes("Email notification failed"), "Resend unexpectedly attempted email send during browser test");
  } finally {
    if (chrome) {
      uploadedBlobUrlsToClean.push(...chrome.uploadedAssetRefs);
      await chrome.close();
    }

    // Controlled Cleanup BEFORE stopping server: fetch exact temporary test records created by UI run, record their Blob URLs, delete DB rows
    try {
      const loginHttpRes = await fetch(`${siteUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: isolatedEnv.ADMIN_EMAIL,
          password: isolatedEnv.ADMIN_PASSWORD,
        }),
      });
      if (loginHttpRes.status === 200) {
        const loginBody = await loginHttpRes.json().catch(() => ({}));
        let cookie;
        if (loginBody?.requires2FA === true && totpSecretBase32) {
          const challengeCookie = loginHttpRes.headers
            .getSetCookie()
            .find((c) => c.startsWith("ankit_2fa_challenge="))
            ?.split(";")[0];
          const cleanupCode = new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(totpSecretBase32) }).generate({
            timestamp: Date.now() + 30_000,
          });
          const verifyHttpRes = await fetch(`${siteUrl}/api/auth/verify-2fa`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...(challengeCookie ? { Cookie: challengeCookie } : {}),
            },
            body: JSON.stringify({ code: cleanupCode }),
          });
          assert.equal(verifyHttpRes.status, 200, "Cleanup 2FA verification failed");
          cookie = extractSessionCookie(verifyHttpRes);
        } else {
          cookie = extractSessionCookie(loginHttpRes);
        }
        const [projList, achList, msgList] = await Promise.all([
          apiJson(siteUrl, "/api/admin/projects", { cookie }),
          apiJson(siteUrl, "/api/admin/achievements", { cookie }),
          apiJson(siteUrl, "/api/admin/messages", { cookie }),
        ]);

        for (const p of projList.body || []) {
          if (p.title === uiProjectTitle || p.title === uiProjectEditedTitle) {
            if (p.image) uploadedBlobUrlsToClean.push(p.image);
            for (const s of p.screenshots || []) uploadedBlobUrlsToClean.push(s);
            await apiJson(siteUrl, `/api/admin/projects/${p.id}`, { method: "DELETE", cookie });
          }
        }
        for (const a of achList.body || []) {
          if (a.title === uiPdfAchTitle || a.title === uiImgAchTitle) {
            if (a.certificateUrl) uploadedBlobUrlsToClean.push(a.certificateUrl);
            await apiJson(siteUrl, `/api/admin/achievements/${a.id}`, { method: "DELETE", cookie });
          }
        }
        const browserMsgs = Array.isArray(msgList.body) ? msgList.body : msgList.body?.messages || [];
        for (const m of browserMsgs) {
          if (m.subject === uiContactSubject) {
            await apiJson(siteUrl, `/api/admin/messages/${m.id}`, { method: "DELETE", cookie });
          }
        }
      }
    } catch (cleanupErr) {
      console.warn("Browser test DB cleanup warning:", cleanupErr);
    }

    serverProc.kill("SIGTERM");
    await delay(500);

    // Delete ONLY the exact Blob objects uploaded during this browser test run
    const uniqueBlobs = Array.from(new Set(uploadedBlobUrlsToClean)).filter((u) =>
      u.includes(".blob.vercel-storage.com")
    );
    if (uniqueBlobs.length > 0 && isolatedEnv.BLOB_READ_WRITE_TOKEN) {
      try {
        const { del } = await import("@vercel/blob");
        await del(uniqueBlobs, { token: isolatedEnv.BLOB_READ_WRITE_TOKEN });
      } catch (err) {
        console.warn("Browser test Blob cleanup warning:", err);
      }
    }

    try {
      const { PrismaClient } = await import("@prisma/client");
      const prisma = new PrismaClient({ datasources: { db: { url: isolatedEnv.DATABASE_URL } } });
      await prisma.adminSession.deleteMany({ where: { createdAt: { gte: runStartedAt } } });
      await prisma.auditLog.deleteMany({ where: { createdAt: { gte: runStartedAt } } });
      await prisma.rateLimitBucket.deleteMany({});
      if (adminBaseline) {
        await prisma.adminRecoveryCode.deleteMany({ where: { createdAt: { gte: runStartedAt } } });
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
      } else {
        await prisma.admin.updateMany({ data: { failedLoginCount: 0, lockedUntil: null } });
      }
      await prisma.$disconnect();
    } catch {
      // Best-effort isolated DB security cleanup
    }

    fs.rmSync(fixtureDir, { recursive: true, force: true });
  }

  // Post-cleanup invariance check
  const postflight = runPreflightCheck();
  assert.equal(postflight.liveProbe?.protectedResumeBaseline?.id || null, protectedResumeId);
  assert.equal(postflight.liveProbe?.protectedResumeBaseline?.urlSha256Prefix || null, protectedResumeHash);
  assert.deepEqual(postflight.liveProbe?.counts, initialCounts, "Database counts mismatch after browser cleanup");
  assert.equal(postflight.liveProbe?.testBlobStoreSampleCount, 0, "Test Blob store not empty after browser cleanup");

  console.log(
    JSON.stringify(
      {
        ok: true,
        summary: {
          passed: browserChecks.length,
          failed: 0,
          skipped: 0,
        },
        browserChecks,
        screenshots,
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
  console.error("Phase 8 browser suite failed:", err);
  process.exit(1);
});
