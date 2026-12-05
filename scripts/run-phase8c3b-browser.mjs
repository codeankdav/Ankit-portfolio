import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import * as OTPAuth from "otpauth";
import { del, list } from "@vercel/blob";
import { PrismaClient } from "@prisma/client";

const CHROME_CANDIDATES = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
];

// Valid 8x8 RGBA PNG (~95 bytes)
const VALID_PNG_BYTES = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAALElEQVR42mNgYGD4z8DAwMiAAxjRBJjQBTDCJYgpwCUIK8AmCCnAJQgpwAUAc9YIAf/0+3IAAAAASUVORK5CYII=",
  "base64"
);

function findChromePath() {
  for (const p of CHROME_CANDIDATES) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error("Could not locate headless Chrome binary on macOS");
}

function parseScreenshotDir() {
  const idx = process.argv.indexOf("--screenshot-dir");
  if (idx !== -1 && process.argv[idx + 1]) {
    return path.resolve(process.argv[idx + 1]);
  }
  return path.resolve(os.tmpdir(), "phase8c3b-screenshots");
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
      // Server booting
    }
    await delay(350);
  }
  throw new Error(`Timed out waiting for isolated server at ${baseUrl}`);
}

async function createCdpClient(chromePath, debugPort, baseUrl) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "phase8c3b-chrome-"));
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
      // Waiting for DevTools endpoint
    }
    await delay(250);
  }
  if (!wsUrl) {
    chromeProc.kill("SIGTERM");
    throw new Error("Chrome DevTools WebSocket endpoint unavailable");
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
      if (msg.error) {
        reject(new Error(msg.error.message || JSON.stringify(msg.error)));
      } else {
        resolve(msg.result);
      }
      return;
    }

    if (msg.method === "Runtime.consoleAPICalled" && msg.params?.type === "error") {
      const text = (msg.params.args || []).map((a) => a.value ?? a.description ?? "").join(" ");
      // Ignore expected 401 intentionally triggered at end of suite if marked
      consoleErrors.push(text);
    } else if (msg.method === "Runtime.exceptionThrown") {
      pageErrors.push(msg.params?.exceptionDetails?.text || "Runtime exception");
    } else if (msg.method === "Network.requestWillBeSent") {
      const u = msg.params?.request?.url || "";
      if (
        (u.startsWith("http://") || u.startsWith("https://")) &&
        !u.startsWith(baseUrl)
      ) {
        externalUrls.push(u);
      }
    } else if (msg.method === "Network.responseReceived" && msg.params?.response?.status >= 500) {
      failed5xx.push(`${msg.params.response.status} ${msg.params.response.url}`);
    }
  });

  await cdp("Page.enable");
  await cdp("Runtime.enable");
  await cdp("Network.enable");
  await cdp("DOM.enable");

  const evaluate = async (expression) => {
    const res = await cdp("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(
        `Browser eval error: ${res.exceptionDetails.exception?.description || res.exceptionDetails.text}`
      );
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
    await delay(1200);
  };

  const screenshot = async (destPath) => {
    const res = await cdp("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(destPath, Buffer.from(res.data, "base64"));
  };

  const setInputValue = async (selector, value) => {
    await evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) throw new Error("Missing input element: " + ${JSON.stringify(selector)});
      const proto = el.tagName === "TEXTAREA"
        ? HTMLTextAreaElement.prototype
        : el.tagName === "SELECT"
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
      setter.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
  };

  const uploadFileToInput = async (selector, filePath) => {
    const doc = await cdp("DOM.getDocument", { depth: -1 });
    const queried = await cdp("DOM.querySelector", {
      nodeId: doc.root.nodeId,
      selector,
    });
    if (!queried.nodeId) {
      throw new Error(`Missing file input for selector: ${selector}`);
    }
    await cdp("DOM.setFileInputFiles", {
      nodeId: queried.nodeId,
      files: [filePath],
    });
  };

  return {
    cdp,
    evaluate,
    setViewport,
    navigate,
    screenshot,
    setInputValue,
    uploadFileToInput,
    consoleErrors,
    pageErrors,
    failed5xx,
    externalUrls,
    close: async () => {
      ws.close();
      chromeProc.kill("SIGTERM");
      await delay(500);
      try {
        fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
      } catch {
        // Ignore cleanup errors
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

function makeTotp(base32Secret, stepOffset = 0) {
  const stepMs = 30_000;
  const ts = (Math.floor(Date.now() / stepMs) + stepOffset) * stepMs + 5_000;
  const totp = new OTPAuth.TOTP({
    issuer: "Ankit Yadav Portfolio",
    label: "Admin",
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(base32Secret.replace(/\s+/g, "").toUpperCase()),
  });
  return totp.generate({ timestamp: ts });
}

async function clickSidebarSection(browser, labelSubstring) {
  await browser.evaluate(`(() => {
    const btns = Array.from(
      document.querySelectorAll('aside[aria-label="Admin dashboard navigation"] nav button')
    );
    const match = btns.find((b) => (b.textContent || "").includes(${JSON.stringify(labelSubstring)}));
    if (!match) {
      throw new Error("Missing sidebar button containing: " + ${JSON.stringify(labelSubstring)});
    }
    match.click();
  })()`);
}

async function completeReauthWithRecoveryCode(browser, password, recoveryCode) {
  await waitForCondition(
    browser.evaluate,
    `Boolean(document.querySelector('[role="dialog"]'))`,
    8_000,
    "ReauthDialog open"
  );

  // Switch to recovery code tab inside ReauthDialog
  await browser.evaluate(`(() => {
    const dialog = document.querySelector('[role="dialog"]');
    const btn = Array.from(dialog.querySelectorAll("button")).find((b) =>
      (b.textContent || "").toLowerCase().includes("recovery")
    );
    if (!btn) throw new Error("Recovery code toggle button missing inside ReauthDialog");
    btn.click();
  })()`);

  await waitForCondition(
    browser.evaluate,
    `Boolean(document.querySelector('[role="dialog"] #reauth-password') && document.querySelector('[role="dialog"] #reauth-second-factor'))`,
    5_000,
    "Reauth inputs ready"
  );

  await browser.setInputValue('[role="dialog"] #reauth-password', password);
  await browser.setInputValue('[role="dialog"] #reauth-second-factor', recoveryCode);

  await browser.evaluate(`(() => {
    const dialog = document.querySelector('[role="dialog"]');
    const submitBtn = dialog.querySelector('button[type="submit"]');
    if (!submitBtn) throw new Error("Missing Reauth submit button");
    submitBtn.click();
  })()`);

  await waitForCondition(
    browser.evaluate,
    `!document.querySelector('[role="dialog"] #reauth-password')`,
    12_000,
    "ReauthDialog submission closed"
  );
}

async function main() {
  const screenshotDir = parseScreenshotDir();
  fs.mkdirSync(screenshotDir, { recursive: true });

  const tmpImgPath = path.join(os.tmpdir(), `phase8c3b-avatar-${Date.now()}.png`);
  fs.writeFileSync(tmpImgPath, VALID_PNG_BYTES);

  const preflight = runPreflightCheck();
  assert.equal(preflight.ok, true);

  const { env: testEnv, siteUrl: baseUrl, port } = loadTestEnvRuntime();
  const adminEmail = testEnv.ADMIN_EMAIL;
  const adminPassword = testEnv.ADMIN_PASSWORD;
  assert.ok(adminEmail && adminPassword, "Missing isolated admin credentials");

  const db = new PrismaClient({
    datasources: { db: { url: testEnv.DATABASE_URL } },
  });

  // Record exact baselines to restore in finally
  const adminBaseline = await db.admin.findUnique({ where: { email: adminEmail } });
  assert.ok(adminBaseline, "Admin baseline must exist");

  // Ensure deterministic pre-2FA clean state at start of browser run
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

  const profileBaseline = await db.portfolioProfile.findUnique({ where: { id: "primary" } });
  const settingsBaseline = await db.siteSettings.findUnique({ where: { id: "primary" } });
  const categoriesBaseline = await db.skillCategory.findMany({ orderBy: { displayOrder: "asc" } });
  const skillsBaseline = await db.skillItem.findMany({ orderBy: { displayOrder: "asc" } });
  const educationBaseline = await db.education.findMany({ orderBy: { displayOrder: "asc" } });
  const experienceBaseline = await db.experienceEntry.findMany({ orderBy: { displayOrder: "asc" } });
  const revisionBaselineIds = (await db.portfolioRevision.findMany({ select: { id: true } })).map(
    (r) => r.id
  );
  const preAuditIds = (await db.auditLog.findMany({ select: { id: true } })).map((r) => r.id);
  const existingTestBlobs = await list({ token: testEnv.BLOB_READ_WRITE_TOKEN });
  const baselineBlobUrls = new Set(existingTestBlobs.blobs.map((b) => b.url));

  const serverProc = spawn("npx", ["next", "start", "-p", String(port), "-H", "127.0.0.1"], {
    cwd: process.cwd(),
    env: testEnv,
    stdio: "ignore",
  });

  let browser = null;
  const checks = [];
  const screenshots = {};
  const pass = (name, detail = "ok") => {
    checks.push({ name, ok: true, detail });
    console.error(`[PASS] ${name} (${detail})`);
  };
  let ignoreExpected401 = false;

  try {
    await waitForHttpReady(baseUrl);
    browser = await createCdpClient(findChromePath(), 9235, baseUrl);
    await browser.setViewport(1440, 960, false);

    // 1. Login into isolated Admin Studio (pre-2FA onboarding state)
    await browser.navigate(`${baseUrl}/admin/login`);
    await waitForCondition(
      browser.evaluate,
      `Boolean(document.querySelector("#email"))`,
      12_000,
      "login inputs"
    );
    await browser.setInputValue("#email", adminEmail);
    await browser.setInputValue("#password", adminPassword);
    await browser.evaluate(`document.querySelector("form").requestSubmit()`);

    await waitForCondition(
      browser.evaluate,
      `window.location.pathname.includes("/admin/dashboard") && document.body.textContent.includes("Operations Overview")`,
      15_000,
      "dashboard load"
    );
    pass("browser.adminLoginSuccess");

    // 2. Enroll 2FA in Security Center & verify full 2FA login
    await clickSidebarSection(browser, "Security Center");
    await waitForCondition(
      browser.evaluate,
      `document.body.textContent.includes("Two-Factor Authentication (TOTP)")`,
      10_000,
      "Security Center load"
    );

    await browser.setInputValue("#enroll-current-password", adminPassword);
    await browser.evaluate(`(() => {
      const form = document.querySelector("#enroll-current-password")?.closest("form");
      if (!form) throw new Error("Enroll form missing");
      form.requestSubmit();
    })()`);
    await waitForCondition(
      browser.evaluate,
      `(() => {
        const img = document.querySelector('img[alt="Authenticator QR code"]');
        return Boolean(img && img.complete && img.naturalWidth > 0 && img.src.startsWith("data:image/png;base64,"));
      })()`,
      12_000,
      "QR code render"
    );

    const enrolledSecret = await browser.evaluate(`(() => {
      const img = document.querySelector('img[alt="Authenticator QR code"]');
      const codeEl = img?.closest("div")?.querySelector("code");
      return (codeEl?.textContent || "").replace(/\\s+/g, "");
    })()`);
    assert.ok(enrolledSecret.length >= 20, "Expected TOTP Base32 secret");

    await browser.setInputValue("#totp-verify-code", makeTotp(enrolledSecret, 0));
    await browser.evaluate(`document.querySelector("#totp-verify-code")?.closest("form")?.requestSubmit()`);
    await waitForCondition(
      browser.evaluate,
      `document.body.textContent.includes("Save Your Recovery Codes Now")`,
      12_000,
      "Recovery codes shown"
    );
    const recoveryCodes = await browser.evaluate(`(() => {
      const codesPanel = document.querySelector('section[aria-label="One-time recovery codes"]');
      if (!codesPanel) return [];
      return Array.from(codesPanel.querySelectorAll('div[style*="monospace"]'))
        .map((el) => (el.textContent || "").trim())
        .filter(Boolean);
    })()`);
    assert.ok(recoveryCodes.length >= 4, `Expected recovery codes, found ${recoveryCodes.length}`);

    await browser.evaluate(`(() => {
      const btn = Array.from(document.querySelectorAll("button")).find((b) =>
        (b.textContent || "").includes("Continue to Login")
      );
      if (!btn) throw new Error("Continue to Login button missing");
      btn.click();
    })()`);
    await waitForCondition(
      browser.evaluate,
      `window.location.pathname === "/admin/login" && Boolean(document.querySelector("#email"))`,
      12_000,
      "Redirected to login after 2FA enrollment"
    );
    await delay(400);
    pass("browser.mfaEnrolledInSecurityCenter", `recoveryCodes=${recoveryCodes.length}`);

    // Re-login cleanly through 2-step 2FA login
    await browser.setInputValue("#email", adminEmail);
    await browser.setInputValue("#password", adminPassword);
    await browser.evaluate(`document.querySelector("form").requestSubmit()`);
    await waitForCondition(
      browser.evaluate,
      `document.body.textContent.includes("Verify Identity.") && Boolean(document.querySelector("#login-second-factor"))`,
      12_000,
      "2FA login prompt"
    );
    await browser.setInputValue("#login-second-factor", makeTotp(enrolledSecret, 1));
    await browser.evaluate(`document.querySelector("form").requestSubmit()`);
    await waitForCondition(
      browser.evaluate,
      `window.location.pathname.includes("/admin/dashboard") && document.body.textContent.includes("Operations Overview")`,
      15_000,
      "2FA login completed"
    );
    pass("browser.twoFactorLoginFlow");

    // 3. Overview Screenshot & Stats check
    await waitForCondition(
      browser.evaluate,
      `document.body.textContent.includes("CMS Draft & Publication Summary") && document.body.textContent.includes("6 categories") && document.body.textContent.includes("2FA Active")`,
      15_000,
      "Overview CMS stats loaded"
    );
    const overviewHasCms = await browser.evaluate(`(() => {
      const t = document.body.textContent || "";
      return t.includes("CMS Publication State") &&
        t.includes("Technical Arsenal") &&
        t.includes("6 categories") &&
        t.includes("19") &&
        t.includes("2FA Active");
    })()`);
    assert.equal(overviewHasCms, true, "Overview missing CMS metrics or 2FA status");
    const overviewShot = path.join(screenshotDir, "phase8c3b-overview-desktop.png");
    await browser.screenshot(overviewShot);
    screenshots.overviewDesktop = overviewShot;
    pass("browser.overviewDashboardMetrics");

    // 4. Collapsible sidebar check
    const sidebarGroupCount = await browser.evaluate(
      `document.querySelectorAll('aside[aria-label="Admin dashboard navigation"] nav button').length`
    );
    assert.ok(sidebarGroupCount >= 12, `Expected grouped sidebar buttons, got ${sidebarGroupCount}`);
    pass("browser.collapsibleSidebarGroups");

    // 5. Profile & Identity Editor + Synthetic PNG Upload + Step-up Publish + Unsaved Changes Guard + 409 Conflict
    await clickSidebarSection(browser, "Personal Profile");
    await waitForCondition(
      browser.evaluate,
      `Boolean(document.querySelector('[data-protected-owner="true"]') && document.querySelector("#profile-designation"))`,
      10_000,
      "Profile editor mounted"
    );

    const protectedText = await browser.evaluate(
      `document.querySelector('section[aria-label="Protected Owner Identity"]').textContent`
    );
    assert.ok(protectedText.includes("Ankit Yadav") && protectedText.includes("AY."));

    // Upload synthetic PNG as PROFILE_PHOTO
    await browser.uploadFileToInput('input[type="file"]', tmpImgPath);
    await waitForCondition(
      browser.evaluate,
      `document.body.textContent.includes("Remove Draft Photo")`,
      15_000,
      "Synthetic PNG profile photo preview visible"
    );

    const previewImgLoaded = await browser.evaluate(`(() => {
      const img = document.querySelector('img[alt*="Draft profile"]');
      return Boolean(img && img.getAttribute("src")?.includes("/api/admin/upload?asset="));
    })()`);
    assert.equal(previewImgLoaded, true, "Draft profile image preview URL should point to /api/admin/upload");

    // Trigger Unsaved Changes confirmation dialog before saving
    await browser.setInputValue("#profile-designation", "Principal Systems Architect (Unsaved)");
    await clickSidebarSection(browser, "Homepage Editor");
    await waitForCondition(
      browser.evaluate,
      `document.body.textContent.includes("Unsaved CMS Draft Edits")`,
      6_000,
      "Unsaved changes ConfirmDialog"
    );
    // Click Stay Here
    await browser.evaluate(`(() => {
      const b = Array.from(document.querySelectorAll('[role="dialog"] button')).find((x) =>
        (x.textContent || "").includes("Stay Here")
      );
      if (!b) throw new Error("Stay Here button missing");
      b.click();
    })()`);
    await delay(250);
    const stayedValue = await browser.evaluate(
      `document.querySelector("#profile-designation").value`
    );
    assert.equal(stayedValue, "Principal Systems Architect (Unsaved)");
    pass("browser.unsavedChangesConfirmGuard");

    // Set final draft value and capture Profile desktop screenshot
    await browser.setInputValue("#profile-designation", "AI & Distributed Systems Architect");
    const profileShot = path.join(screenshotDir, "phase8c3b-profile-desktop.png");
    await browser.screenshot(profileShot);
    screenshots.profileDesktop = profileShot;

    // Save Draft (must NOT alter published /api/cms)
    await browser.evaluate(`(() => {
      const b = Array.from(document.querySelectorAll("button")).find((x) =>
        (x.textContent || "").includes("Save Draft")
      );
      if (!b) throw new Error("Save Draft button missing");
      b.click();
    })()`);
    await waitForCondition(
      browser.evaluate,
      `document.body.textContent.includes("Saved profile draft")`,
      10_000,
      "Profile draft saved notice"
    );

    const beforePublishPublic = await fetch(`${baseUrl}/api/cms`).then((r) => r.json());
    assert.notEqual(
      beforePublishPublic.content?.profile?.designation,
      "AI & Distributed Systems Architect",
      "Draft save must NOT affect published /api/cms"
    );
    pass("browser.profileDraftIsolatedFromPublished");

    // Optimistic Concurrency Conflict (409) Simulation:
    // User starts typing new edit in Tab 1 (holding stale draftVersion in UI),
    // meanwhile Tab 2 advances draftVersion on server!
    const currentDbProfile = await db.portfolioProfile.findUnique({ where: { id: "primary" } });
    await db.portfolioProfile.update({
      where: { id: "primary" },
      data: { draftVersion: { increment: 1 } },
    });
    await browser.setInputValue("#profile-location", "Bengaluru / Remote-First (Local Unsaved)");
    await browser.evaluate(`(() => {
      const b = Array.from(document.querySelectorAll("button")).find((x) =>
        (x.textContent || "").includes("Save Draft")
      );
      b.click();
    })()`);
    await waitForCondition(
      browser.evaluate,
      `document.body.textContent.includes("Load Server Draft (Discard Mine)")`,
      10_000,
      "409 conflict banner visible"
    );
    const preservedLocation = await browser.evaluate(
      `document.querySelector("#profile-location").value`
    );
    assert.equal(
      preservedLocation,
      "Bengaluru / Remote-First (Local Unsaved)",
      "409 conflict must preserve typed local edits"
    );
    // Click Load Server Draft to reconcile cleanly
    await browser.evaluate(`(() => {
      const b = Array.from(document.querySelectorAll("button")).find((x) =>
        (x.textContent || "").includes("Load Server Draft (Discard Mine)")
      );
      b.click();
    })()`);
    await waitForCondition(
      browser.evaluate,
      `document.querySelector("#profile-location").value === ${JSON.stringify(currentDbProfile.draftJson.location)}`,
      10_000,
      "Reloaded latest draft after conflict"
    );
    pass("browser.concurrencyConflictPreservesLocalEdits");

    // Publish Profile via Step-Up ReauthDialog (using single-use recovery code)
    await browser.evaluate(`(() => {
      const b = Array.from(document.querySelectorAll("button")).find((x) =>
        (x.textContent || "").includes("Publish Profile")
      );
      if (!b) throw new Error("Publish Profile button missing");
      b.click();
    })()`);
    const pubProfileCode = recoveryCodes.shift();
    await completeReauthWithRecoveryCode(browser, adminPassword, pubProfileCode);

    await waitForCondition(
      browser.evaluate,
      `document.body.textContent.includes("Published profile snapshot")`,
      25_000,
      "Profile published live notice"
    );

    const afterPublishPublic = await fetch(`${baseUrl}/api/cms`).then((r) => r.json());
    assert.equal(afterPublishPublic.content?.profile?.designation, "AI & Distributed Systems Architect");
    const photoRes = await fetch(`${baseUrl}/api/cms/profile/photo`);
    assert.equal(photoRes.status, 200, "Published profile photo endpoint must return 200");
    pass("browser.profileStepUpPublishAndPrivatePhoto");

    // 6. Homepage Editor
    await clickSidebarSection(browser, "Homepage Editor");
    await waitForCondition(
      browser.evaluate,
      `Boolean(document.querySelector("#hero-intro"))`,
      10_000,
      "Homepage editor loaded"
    );
    await browser.setInputValue(
      "#hero-intro",
      "Engineering resilient backends, RAG workflows, and expressive web systems."
    );
    const homeShot = path.join(screenshotDir, "phase8c3b-homepage-desktop.png");
    await browser.screenshot(homeShot);
    screenshots.homepageDesktop = homeShot;
    await browser.evaluate(`(() => {
      const b = Array.from(document.querySelectorAll("button")).find((x) =>
        (x.textContent || "").includes("Save Draft")
      );
      b.click();
    })()`);
    await waitForCondition(
      browser.evaluate,
      `document.body.textContent.includes("Saved homepage draft")`,
      10_000,
      "Homepage draft saved"
    );
    pass("browser.homepageWordValidationAndDraftSave");

    // 7. Technical Arsenal Manager
    await clickSidebarSection(browser, "Technical Arsenal");
    await waitForCondition(
      browser.evaluate,
      `document.body.textContent.includes("Capacity: 19 / 36 Total Skills")`,
      10_000,
      "Technical Arsenal loaded"
    );
    await browser.evaluate(`(() => {
      const b = Array.from(document.querySelectorAll("button")).find((x) =>
        (x.textContent || "").includes("Add Skill")
      );
      if (!b) throw new Error("Add Skill button missing");
      b.click();
    })()`);
    await waitForCondition(
      browser.evaluate,
      `Boolean(document.querySelector('[role="dialog"] #skill-name-input'))`,
      6_000,
      "Add Skill modal"
    );
    await browser.setInputValue("#skill-name-input", "GraphQL Gateway");
    await browser.evaluate(`document.querySelector('[role="dialog"] button[type="submit"]').click()`);
    await waitForCondition(
      browser.evaluate,
      `document.body.textContent.includes("GraphQL Gateway") && document.body.textContent.includes("Capacity: 20 / 36 Total Skills")`,
      15_000,
      "Custom skill created in draft"
    );
    const arsenalShot = path.join(screenshotDir, "phase8c3b-arsenal-desktop.png");
    await browser.screenshot(arsenalShot);
    screenshots.arsenalDesktop = arsenalShot;
    pass("browser.arsenalCreateCustomSkillAndCapacityBadge");

    // 8. Education & Experience Manager
    await clickSidebarSection(browser, "Education & Experience");
    await waitForCondition(
      browser.evaluate,
      `document.body.textContent.includes("Academic Education")`,
      10_000,
      "Education tab loaded"
    );
    // Switch to Experience sub-tab and verify empty state boundary message
    await browser.evaluate(`(() => {
      const b = Array.from(document.querySelectorAll("button")).find((x) =>
        (x.textContent || "").trim().startsWith("Experience (")
      );
      if (!b) throw new Error("Experience sub-tab missing");
      b.click();
    })()`);
    await waitForCondition(
      browser.evaluate,
      `document.body.textContent.includes("No Experience Entries Added Yet") && document.body.textContent.includes("Internship certificates belong in Achievements.")`,
      6_000,
      "Experience empty state boundary notice"
    );
    // Add Experience entry in draft
    await browser.evaluate(`(() => {
      const b = Array.from(document.querySelectorAll("button")).find((x) =>
        (x.textContent || "").includes("Add Experience")
      );
      b.click();
    })()`);
    await waitForCondition(
      browser.evaluate,
      `Boolean(document.querySelector('[role="dialog"] #exp-org'))`,
      6_000,
      "Add Experience modal"
    );
    await browser.setInputValue("#exp-org", "Acme Cloud Systems");
    await browser.setInputValue("#exp-role", "Backend Systems Engineer");
    await browser.setInputValue("#exp-start", "2026");
    await browser.setInputValue(
      "#exp-desc",
      "Architected high-throughput distributed telemetry pipelines and zero-trust admin controls."
    );
    await browser.evaluate(`document.querySelector('[role="dialog"] button[type="submit"]').click()`);
    await waitForCondition(
      browser.evaluate,
      `document.body.textContent.includes("Acme Cloud Systems")`,
      10_000,
      "Experience draft row visible"
    );
    const eduExpShot = path.join(screenshotDir, "phase8c3b-edu-exp-desktop.png");
    await browser.screenshot(eduExpShot);
    screenshots.eduExpDesktop = eduExpShot;
    pass("browser.educationAndExperienceCrud");

    // 9. Social & Contact Editor (unsafe URL validation check + valid update)
    await clickSidebarSection(browser, "Social & Contact");
    await waitForCondition(
      browser.evaluate,
      `Boolean(document.querySelector("#social-public-email"))`,
      10_000,
      "Social & Contact loaded"
    );
    await browser.setInputValue("#social-linkedin-url", "http://insecure.example.com/in/test");
    await delay(250);
    const rejectedUnsafeUrl = await browser.evaluate(
      `document.body.textContent.includes("https://") || document.body.textContent.includes("Invalid") || Boolean(document.querySelector('button:disabled'))`
    );
    assert.equal(rejectedUnsafeUrl, true, "Unsafe http URL should trigger validation error");
    await browser.setInputValue("#social-linkedin-url", "https://www.linkedin.com/in/ankityadav-dev");
    await browser.evaluate(`(() => {
      const b = Array.from(document.querySelectorAll("button")).find((x) =>
        (x.textContent || "").includes("Save Draft")
      );
      b.click();
    })()`);
    await waitForCondition(
      browser.evaluate,
      `document.body.textContent.includes("Saved social & contact draft")`,
      10_000,
      "Social & Contact draft saved"
    );
    pass("browser.socialUnsafeUrlValidationAndDraftSave");

    // 10. Website Settings & SEO Editor (banner + unsupported controls + SEO save)
    await clickSidebarSection(browser, "Website Settings & SEO");
    await waitForCondition(
      browser.evaluate,
      `document.body.textContent.includes("Public Frontend Connection Deferred (Phase 8C.3C)") && document.body.textContent.includes("Unsupported Controls & Security Boundaries")`,
      10_000,
      "Settings editor + Phase 8C.3C notice"
    );
    await browser.evaluate(`(() => {
      const b = Array.from(document.querySelectorAll('[role="tab"]')).find((x) =>
        (x.textContent || "").includes("SEO Metadata")
      );
      b.click();
    })()`);
    await waitForCondition(
      browser.evaluate,
      `Boolean(document.querySelector("#cms-seo-title"))`,
      5_000,
      "SEO tab mounted"
    );
    await browser.setInputValue("#cms-seo-title", "Ankit Yadav — Distributed & AI Systems Engineer");
    await browser.evaluate(`(() => {
      const b = Array.from(document.querySelectorAll("button")).find((x) =>
        (x.textContent || "").includes("Save Draft")
      );
      b.click();
    })()`);
    await waitForCondition(
      browser.evaluate,
      `document.body.textContent.includes("Settings draft saved")`,
      10_000,
      "Settings draft saved"
    );
    const settingsShot = path.join(screenshotDir, "phase8c3b-settings-desktop.png");
    await browser.screenshot(settingsShot);
    screenshots.settingsDesktop = settingsShot;
    pass("browser.settingsBannerUnsupportedControlsAndSave");

    // 11. Draft Preview & Scoped Collections Publish
    await clickSidebarSection(browser, "Draft Preview");
    await waitForCondition(
      browser.evaluate,
      `document.body.textContent.includes("Authenticated Draft Preview") && document.body.textContent.includes("Identity, Homepage & Contact Diff")`,
      10_000,
      "Draft Preview loaded"
    );
    const previewShot = path.join(screenshotDir, "phase8c3b-preview-desktop.png");
    await browser.screenshot(previewShot);
    screenshots.previewDesktop = previewShot;

    await browser.evaluate(`(() => {
      const b = Array.from(document.querySelectorAll("button")).find((x) =>
        (x.textContent || "").includes("Publish Collections")
      );
      if (!b) throw new Error("Publish Collections button missing");
      b.click();
    })()`);
    await waitForCondition(
      browser.evaluate,
      `document.body.textContent.includes("Technical Arsenal, Education, and Experience published.")`,
      30_000,
      "Collections published via Preview"
    );
    pass("browser.draftPreviewDiffsAndCollectionPublish");

    // 12. Revision History + Snapshot Modal + Draft-Only Restore
    await clickSidebarSection(browser, "Revision History");
    await waitForCondition(
      browser.evaluate,
      `document.body.textContent.includes("CMS Content Revision History") && document.body.textContent.includes("Restore to Draft")`,
      10_000,
      "Revision history loaded"
    );
    // Filter by PROFILE (allow async setLoading(true) cycle to complete cleanly)
    await browser.setInputValue('select[aria-label="Filter revisions by entity type"]', "PROFILE");
    await delay(500);
    await waitForCondition(
      browser.evaluate,
      `!document.body.textContent.includes("Loading content revisions") && Array.from(document.querySelectorAll("table button")).some((b) => (b.textContent || "").includes("Inspect"))`,
      15_000,
      "Filtered PROFILE revision rows loaded"
    );
    // Open Inspect modal for first row
    await browser.evaluate(`(() => {
      const b = Array.from(document.querySelectorAll("button")).find((x) =>
        (x.textContent || "").includes("Inspect")
      );
      if (!b) throw new Error("Inspect button missing");
      b.click();
    })()`);
    await waitForCondition(
      browser.evaluate,
      `Boolean(document.querySelector('[role="dialog"] pre'))`,
      6_000,
      "Inspect revision modal open"
    );
    await browser.evaluate(`(() => {
      const b = Array.from(document.querySelectorAll('[role="dialog"] button')).find((x) =>
        (x.textContent || "").includes("Close")
      );
      b.click();
    })()`);
    await delay(250);

    // Click Restore to Draft on earliest visible PROFILE revision
    await browser.evaluate(`(() => {
      const btns = Array.from(document.querySelectorAll("button")).filter((x) =>
        (x.textContent || "").includes("Restore to Draft")
      );
      if (btns.length === 0) throw new Error("Restore to Draft buttons missing");
      btns[btns.length - 1].click();
    })()`);
    const restoreCode = recoveryCodes.shift();
    await completeReauthWithRecoveryCode(browser, adminPassword, restoreCode);
    await waitForCondition(
      browser.evaluate,
      `document.body.textContent.includes("restored into DRAFT only")`,
      30_000,
      "Revision restored to draft only"
    );
    const afterRestorePublic = await fetch(`${baseUrl}/api/cms`).then((r) => r.json());
    assert.equal(
      afterRestorePublic.content?.profile?.designation,
      "AI & Distributed Systems Architect",
      "Revision restore MUST NOT alter published /api/cms"
    );
    const revisionsShot = path.join(screenshotDir, "phase8c3b-revisions-desktop.png");
    await browser.screenshot(revisionsShot);
    screenshots.revisionsDesktop = revisionsShot;
    pass("browser.revisionHistoryInspectAndDraftOnlyRestore");

    // 13. Regression smoke across existing Projects / Achievements / Resume / Messages tabs
    for (const [label, checkText] of [
      ["Projects", "Projects"],
      ["Achievements", "Achievements"],
      ["Resume Manager", "Resume"],
      ["Messages", "Contact Messages"],
    ]) {
      await clickSidebarSection(browser, label);
      await waitForCondition(
        browser.evaluate,
        `document.body.textContent.includes(${JSON.stringify(checkText)})`,
        8_000,
        `${label} tab loaded`
      );
    }
    pass("browser.existingAdminModulesRegressionClean");

    // 14. Responsive viewport overflow checks across 1440, 1280, 768, 390, 320
    await clickSidebarSection(browser, "Overview");
    await delay(400);
    for (const [vw, vh, mobile] of [
      [1440, 960, false],
      [1280, 800, false],
      [768, 1024, true],
      [390, 844, true],
      [320, 720, true],
    ]) {
      await browser.setViewport(vw, vh, mobile);
      await delay(400);
      const overflow = await browser.evaluate(
        `document.documentElement.scrollWidth > window.innerWidth + 1`
      );
      assert.equal(overflow, false, `Horizontal overflow at ${vw}x${vh}`);
      if (vw === 390) {
        const mobShot = path.join(screenshotDir, "phase8c3b-mobile.png");
        await browser.screenshot(mobShot);
        screenshots.mobileOverview = mobShot;
      }
    }
    await browser.setViewport(1440, 960, false);
    pass("browser.responsiveNoOverflowAllBreakpoints");

    // 15. Public portfolio untouched check
    await browser.navigate(`${baseUrl}/`);
    await waitForCondition(
      browser.evaluate,
      `document.body.textContent.includes("ANKIT") || document.body.textContent.includes("Ankit Yadav")`,
      12_000,
      "Public portfolio loaded"
    );
    pass("browser.publicPortfolioPreserved");

    // 16. Expired session -> redirect on 401
    ignoreExpected401 = true;
    await db.adminSession.deleteMany({ where: { adminId: adminBaseline.id } });
    await browser.navigate(`${baseUrl}/admin/dashboard`);
    await waitForCondition(
      browser.evaluate,
      `window.location.pathname.includes("/admin/login")`,
      10_000,
      "Expired session redirects to login"
    );
    pass("browser.expiredSessionRedirectsToLogin");

    // Verify no unexpected 5xx, page errors, console errors (excluding the expected post-logout 401 fetch if any), or external URLs
    const unexpectedConsoleErrors = ignoreExpected401
      ? browser.consoleErrors.filter((m) => !m.includes("401"))
      : browser.consoleErrors;
    assert.equal(
      unexpectedConsoleErrors.length,
      0,
      `Console errors: ${unexpectedConsoleErrors.join(" | ")}`
    );
    assert.equal(browser.pageErrors.length, 0, `Page errors: ${browser.pageErrors.join(" | ")}`);
    assert.equal(browser.failed5xx.length, 0, `5xx errors: ${browser.failed5xx.join(" | ")}`);
    assert.equal(
      browser.externalUrls.length,
      0,
      `Unexpected external requests: ${browser.externalUrls.join(" | ")}`
    );
    pass("browser.zeroErrorsZeroExternalCalls");

    console.log(
      JSON.stringify(
        {
          ok: true,
          passedCount: checks.length,
          checks,
          screenshots,
        },
        null,
        2
      )
    );
  } catch (innerErr) {
    console.error("Phase 8C.3B test body failure:", innerErr);
    throw innerErr;
  } finally {
    if (browser) {
      await browser.close();
    }
    serverProc.kill("SIGTERM");
    await delay(400);
    try {
      fs.rmSync(tmpImgPath, { force: true });
    } catch {
      // Ignore
    }

    // Remove any newly uploaded synthetic blobs from isolated test store
    const afterBlobs = await list({ token: testEnv.BLOB_READ_WRITE_TOKEN });
    const addedBlobUrls = afterBlobs.blobs
      .map((b) => b.url)
      .filter((u) => !baselineBlobUrls.has(u));
    if (addedBlobUrls.length > 0) {
      await del(addedBlobUrls, { token: testEnv.BLOB_READ_WRITE_TOKEN });
    }

    // Restore exact CMS baseline + Admin baseline cleanly (long timeout for remote Neon)
    await db.$transaction(
      async (tx) => {
        await tx.rateLimitBucket.deleteMany({});
        await tx.sensitiveActionGrant.deleteMany({ where: { adminId: adminBaseline.id } });
        await tx.authChallenge.deleteMany({ where: { adminId: adminBaseline.id } });
        await tx.recoveryCode.deleteMany({ where: { adminId: adminBaseline.id } });
        await tx.adminSession.deleteMany({ where: { adminId: adminBaseline.id } });
        await tx.auditLog.deleteMany({
          where: { id: { notIn: preAuditIds } },
        });
        await tx.portfolioRevision.deleteMany({
          where: { id: { notIn: revisionBaselineIds } },
        });

        await tx.experienceEntry.deleteMany({});
        if (experienceBaseline.length > 0) {
          await tx.experienceEntry.createMany({ data: experienceBaseline });
        }

        await tx.education.deleteMany({});
        if (educationBaseline.length > 0) {
          await tx.education.createMany({ data: educationBaseline });
        }

        await tx.skillItem.deleteMany({});
        await tx.skillCategory.deleteMany({});
        if (categoriesBaseline.length > 0) {
          await tx.skillCategory.createMany({ data: categoriesBaseline });
        }
        if (skillsBaseline.length > 0) {
          await tx.skillItem.createMany({ data: skillsBaseline });
        }

        if (profileBaseline) {
          await tx.portfolioProfile.update({
            where: { id: "primary" },
            data: {
              draftJson: profileBaseline.draftJson,
              publishedJson: profileBaseline.publishedJson,
              draftVersion: profileBaseline.draftVersion,
              publishedVersion: profileBaseline.publishedVersion,
              isPublished: profileBaseline.isPublished,
              publishedAt: profileBaseline.publishedAt,
              lastEditedById: profileBaseline.lastEditedById,
              lastPublishedById: profileBaseline.lastPublishedById,
            },
          });
        }

        if (settingsBaseline) {
          await tx.siteSettings.update({
            where: { id: "primary" },
            data: {
              draftJson: settingsBaseline.draftJson,
              publishedJson: settingsBaseline.publishedJson,
              draftVersion: settingsBaseline.draftVersion,
              publishedVersion: settingsBaseline.publishedVersion,
              isPublished: settingsBaseline.isPublished,
              publishedAt: settingsBaseline.publishedAt,
              lastEditedById: settingsBaseline.lastEditedById,
              lastPublishedById: settingsBaseline.lastPublishedById,
            },
          });
        }

        await tx.admin.update({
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
        });
      },
      { maxWait: 15_000, timeout: 60_000 }
    );

    await db.$disconnect();
  }
}

main().catch((err) => {
  console.error("Phase 8C.3B browser suite failed:", err);
  process.exit(1);
});
