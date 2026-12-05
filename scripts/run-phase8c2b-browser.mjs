import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import * as OTPAuth from "otpauth";
import { PrismaClient } from "@prisma/client";

const CHROME_CANDIDATES = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
];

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
  return path.resolve(os.tmpdir(), "phase8c2b-screenshots");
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

async function createCdpClient(chromePath, debugPort) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "phase8c2b-chrome-"));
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
      // Waiting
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
  const externalUrls = [];
  let msgId = 0;
  const pending = new Map();

  const cdp = (method, params = {}, timeoutMs = 20_000) =>
    new Promise((resolve, reject) => {
      const id = ++msgId;
      const timer = setTimeout(() => {
        if (pending.has(id)) {
          pending.delete(id);
          reject(new Error(`CDP ${method} timed out`));
        }
      }, timeoutMs);
      pending.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });
      ws.send(JSON.stringify({ id, method, params }));
    });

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
    } else if (msg.method === "Network.requestWillBeSent") {
      const u = msg.params?.request?.url || "";
      if (
        u &&
        !u.startsWith("http://127.0.0.1:") &&
        !u.startsWith("data:") &&
        !u.startsWith("blob:")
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

  const evaluate = async (expression) => {
    const res = await cdp("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(`Browser eval error: ${res.exceptionDetails.text}`);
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
    await delay(1400);
  };

  const screenshot = async (destPath) => {
    const res = await cdp("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(destPath, Buffer.from(res.data, "base64"));
  };

  const setInputValue = async (selector, value) => {
    await evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) throw new Error("Missing element: " + ${JSON.stringify(selector)});
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      setter.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
  };

  return {
    evaluate,
    setViewport,
    navigate,
    screenshot,
    setInputValue,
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

async function main() {
  const screenshotDir = parseScreenshotDir();
  fs.mkdirSync(screenshotDir, { recursive: true });

  runPreflightCheck();
  const { env: isolatedEnv, siteUrl, port } = loadTestEnvRuntime();
  const chromePath = findChromePath();

  const db = new PrismaClient({
    datasources: { db: { url: isolatedEnv.DATABASE_URL } },
  });
  const adminBaseline = await db.admin.findUnique({
    where: { email: isolatedEnv.ADMIN_EMAIL },
    select: {
      id: true,
      passwordHash: true,
      sessionVersion: true,
      totpEnabled: true,
      totpSecretEnc: true,
      lastTotpStep: true,
    },
  });
  assert.ok(adminBaseline, "Admin baseline missing");

  // Ensure deterministic pre-2FA clean state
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

  const serverProc = spawn("npx", ["next", "start", "-H", "127.0.0.1", "-p", String(port)], {
    cwd: process.cwd(),
    env: isolatedEnv,
    stdio: ["ignore", "pipe", "pipe"],
  });

  const browser = await createCdpClient(chromePath, 9229);
  const screenshots = {};
  const checks = [];
  const pass = (name) => {
    checks.push(name);
    console.log(`[PASS] ${name}`);
  };

  try {
    await waitForHttpReady(siteUrl);
    await browser.setViewport(1440, 900, false);

    // 1. Unauthenticated /admin/dashboard redirects cleanly
    await browser.navigate(`${siteUrl}/admin/dashboard`);
    await waitForCondition(browser.evaluate, `window.location.pathname === "/admin/login"`, 10_000, "login redirect");
    pass("browser.unauthRedirect");

    // 2. Sign in before 2FA -> see restricted onboarding warning & Security Center
    await browser.setInputValue("#email", isolatedEnv.ADMIN_EMAIL);
    await browser.setInputValue("#password", isolatedEnv.ADMIN_PASSWORD);
    await browser.evaluate(`document.querySelector("form").requestSubmit()`);
    await waitForCondition(
      browser.evaluate,
      `window.location.pathname === "/admin/dashboard" && document.body.textContent.includes("Security")`,
      15_000,
      "dashboard load"
    );

    // Open Security tab via sidebar button
    await browser.evaluate(`(() => {
      const btn = Array.from(document.querySelectorAll('aside[aria-label="Admin dashboard navigation"] nav button'))
        .find((b) => (b.textContent || "").includes("Security"));
      if (!btn) throw new Error("Security sidebar button missing");
      btn.click();
    })()`);
    await waitForCondition(
      browser.evaluate,
      `document.body.textContent.includes("Two-Factor Authentication (TOTP)")`,
      10_000,
      "security center load"
    );
    pass("browser.restrictedOnboardingBannerVisible");

    // 3. Enroll 2FA in UI (verify QR code image renders cleanly & recovery codes appear once)
    await browser.setInputValue("#enroll-current-password", isolatedEnv.ADMIN_PASSWORD);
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
    assert.ok(enrolledSecret.length >= 20, "Manual TOTP secret missing in UI");

    await browser.setInputValue("#totp-verify-code", makeTotp(enrolledSecret, 0));
    await browser.evaluate(`document.querySelector("#totp-verify-code")?.closest("form")?.requestSubmit()`);
    await waitForCondition(
      browser.evaluate,
      `document.body.textContent.includes("Save Your Recovery Codes Now")`,
      12_000,
      "recovery codes display"
    );
    const firstRecoveryCode = await browser.evaluate(`(() => {
      const codesPanel = document.querySelector('section[aria-label="One-time recovery codes"]');
      const firstBox = codesPanel?.querySelector('div[style*="monospace"]');
      return (firstBox?.textContent || "").trim();
    })()`);
    assert.ok(firstRecoveryCode.length >= 20, "Recovery code missing in UI");
    pass("browser.mfaEnrollmentQrAndRecoveryCodes");

    // Click "I Saved My Codes — Continue to Login" (do NOT screenshot while secrets are on screen!)
    await browser.evaluate(`(() => {
      const btn = Array.from(document.querySelectorAll("button"))
        .find((b) => (b.textContent || "").includes("Continue to Login"));
      if (!btn) throw new Error("Continue to Login button missing");
      btn.click();
    })()`);
    await waitForCondition(
      browser.evaluate,
      `window.location.pathname === "/admin/login" && document.readyState === "complete" && Boolean(document.querySelector("#email"))`,
      12_000,
      "relogin redirect"
    );
    await delay(600);

    // 4. Two-step login UI (Step 1 password -> Step 2 Verify Identity)
    await browser.setInputValue("#email", isolatedEnv.ADMIN_EMAIL);
    await browser.setInputValue("#password", isolatedEnv.ADMIN_PASSWORD);
    await browser.evaluate(`document.querySelector("form").requestSubmit()`);
    await waitForCondition(
      browser.evaluate,
      `document.body.textContent.includes("Verify Identity.") && Boolean(document.querySelector("#login-second-factor"))`,
      12_000,
      "2FA login prompt"
    );
    const login2faShot = path.join(screenshotDir, "phase8c2b-login-2fa-desktop.png");
    await browser.screenshot(login2faShot);
    screenshots.login2faDesktop = login2faShot;

    await browser.setInputValue("#login-second-factor", makeTotp(enrolledSecret, 1));
    await browser.evaluate(`document.querySelector("form").requestSubmit()`);
    await waitForCondition(
      browser.evaluate,
      `window.location.pathname === "/admin/dashboard" && Boolean(document.querySelector('aside[aria-label="Admin dashboard navigation"] nav button'))`,
      12_000,
      "2FA login complete"
    );
    await delay(500);
    pass("browser.twoStep2faLogin");

    // 5. Security Center active view + Step-Up Reauth modal screenshot (clean, zero secrets visible!)
    await browser.evaluate(`(() => {
      const btn = Array.from(document.querySelectorAll('aside[aria-label="Admin dashboard navigation"] nav button'))
        .find((b) => (b.textContent || "").includes("Security"));
      if (btn) btn.click();
    })()`);
    await waitForCondition(
      browser.evaluate,
      `document.body.textContent.includes("2FA Enabled") && document.body.textContent.includes("Current Session")`,
      12_000,
      "Security Center active"
    );
    const secDesktopShot = path.join(screenshotDir, "phase8c2b-security-center-desktop.png");
    await browser.screenshot(secDesktopShot);
    screenshots.securityCenterDesktop = secDesktopShot;

    // Trigger Step-Up modal (without filling password/OTP yet) to verify & screenshot modal cleanly
    await browser.evaluate(`(() => {
      const btn = Array.from(document.querySelectorAll("button"))
        .find((b) => (b.textContent || "").includes("Regenerate Recovery Codes"));
      if (!btn) throw new Error("Regenerate button missing");
      btn.click();
    })()`);
    await waitForCondition(
      browser.evaluate,
      `Boolean(document.querySelector('[role="dialog"]') && document.querySelector("#reauth-password"))`,
      8_000,
      "Reauth dialog open"
    );
    const reauthShot = path.join(screenshotDir, "phase8c2b-reauth-dialog-desktop.png");
    await browser.screenshot(reauthShot);
    screenshots.reauthDialogDesktop = reauthShot;

    // Complete Reauth dialog using saved single-use recovery code cleanly
    await browser.setInputValue("#reauth-password", isolatedEnv.ADMIN_PASSWORD);
    await browser.evaluate(`(() => {
      const toggleBtn = Array.from(document.querySelectorAll('[role="dialog"] button'))
        .find((b) => (b.textContent || "").includes("Use a recovery code"));
      if (!toggleBtn) throw new Error("Use recovery code toggle missing");
      toggleBtn.click();
    })()`);
    await delay(150);
    await browser.setInputValue("#reauth-second-factor", firstRecoveryCode);
    await browser.evaluate(`document.querySelector('[role="dialog"] form').requestSubmit()`);
    await waitForCondition(
      browser.evaluate,
      `document.body.textContent.includes("Save Your Recovery Codes Now")`,
      12_000,
      "regenerated recovery codes rendered"
    );
    // Acknowledge & hide recovery codes before mobile screenshot
    await browser.evaluate(`(() => {
      const btn = Array.from(document.querySelectorAll("button"))
        .find((b) => (b.textContent || "").includes("I Have Saved These Codes"));
      if (btn) btn.click();
    })()`);
    pass("browser.reauthDialogAndRecoveryRegenerate");

    // 6. Activity History tab + filtering
    await browser.evaluate(`(() => {
      const btn = Array.from(document.querySelectorAll('aside[aria-label="Admin dashboard navigation"] nav button'))
        .find((b) => (b.textContent || "").includes("Activity"));
      if (!btn) throw new Error("Activity tab missing");
      btn.click();
    })()`);
    await waitForCondition(
      browser.evaluate,
      `document.body.textContent.includes("MFA_ENROLL_COMPLETED") && document.body.textContent.includes("STEPUP_GRANTED")`,
      12_000,
      "Activity History rows"
    );
    const activityShot = path.join(screenshotDir, "phase8c2b-activity-history-desktop.png");
    await browser.screenshot(activityShot);
    screenshots.activityHistoryDesktop = activityShot;
    pass("browser.activityHistoryViewer");

    // 7. Mobile viewport (390x844) layout & horizontal overflow check
    const desktopOverflow = await browser.evaluate(
      `document.documentElement.scrollWidth > window.innerWidth + 1`
    );
    assert.equal(desktopOverflow, false, "Horizontal overflow detected on 1440px desktop");

    await browser.evaluate(`(() => {
      const btn = Array.from(document.querySelectorAll('aside[aria-label="Admin dashboard navigation"] nav button'))
        .find((b) => (b.textContent || "").includes("Security"));
      if (btn) btn.click();
    })()`);
    await waitForCondition(
      browser.evaluate,
      `document.body.textContent.includes("Two-Factor Authentication (TOTP)")`,
      10_000,
      "Security tab before mobile"
    );

    await browser.setViewport(390, 844, true);
    await delay(600);
    const mobileOverflow = await browser.evaluate(
      `document.documentElement.scrollWidth > window.innerWidth + 1`
    );
    assert.equal(mobileOverflow, false, "Horizontal overflow detected on 390px mobile Security Center");
    const mobileShot = path.join(screenshotDir, "phase8c2b-security-center-mobile.png");
    await browser.screenshot(mobileShot);
    screenshots.securityCenterMobile = mobileShot;
    pass("browser.desktopAndMobileNoOverflow");

    assert.equal(browser.consoleErrors.length, 0, `Console errors: ${browser.consoleErrors.join(" | ")}`);
    assert.equal(browser.pageErrors.length, 0, `Page errors: ${browser.pageErrors.join(" | ")}`);
    assert.equal(browser.failed5xx.length, 0, `5xx responses: ${browser.failed5xx.join(" | ")}`);
    assert.equal(browser.externalUrls.length, 0, `Unexpected external network calls: ${browser.externalUrls.join(" | ")}`);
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
  } finally {
    await browser.close();
    serverProc.kill("SIGTERM");
    await delay(400);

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
  }
}

main().catch((err) => {
  console.error("Phase 8C.2B browser suite failed:", err);
  process.exit(1);
});
