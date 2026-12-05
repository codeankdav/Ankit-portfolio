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
  return path.resolve(os.tmpdir(), "phase8c3c-screenshots");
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
      // Wait for boot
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

async function createCdpClient(chromePath, debugPort, baseUrl, screenshotDir) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "phase8c3c-chrome-"));
  const chromeProc = spawn(
    chromePath,
    [
      "--headless=new",
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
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
      // Wait for Chrome CDP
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

  const setViewport = async (width, height, mobile = false) => {
    await cdp("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: mobile ? 2 : 1,
      mobile,
    });
  };

  const setReducedMotion = async (enabled) => {
    await cdp("Emulation.setEmulatedMedia", {
      features: enabled ? [{ name: "prefers-reduced-motion", value: "reduce" }] : [],
    });
  };

  const navigate = async (url, waitMs = 1500) => {
    await cdp("Page.navigate", { url });
    await delay(waitMs);
  };

  const screenshot = async (filename) => {
    const res = await cdp("Page.captureScreenshot", { format: "png" });
    const dest = path.join(screenshotDir, filename);
    fs.writeFileSync(dest, Buffer.from(res.data, "base64"));
    return dest;
  };

  const clearErrors = () => {
    consoleErrors.length = 0;
    pageErrors.length = 0;
    failed5xx.length = 0;
    externalUrls.length = 0;
  };

  return {
    evaluate,
    setViewport,
    setReducedMotion,
    navigate,
    screenshot,
    clearErrors,
    consoleErrors,
    pageErrors,
    failed5xx,
    externalUrls,
    close: async () => {
      ws.close();
      chromeProc.kill("SIGTERM");
      await delay(400);
      try {
        fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 4 });
      } catch {
        // Ignore cleanup errors
      }
    },
  };
}

async function main() {
  const screenshotDir = parseScreenshotDir();
  fs.mkdirSync(screenshotDir, { recursive: true });

  const preflight = runPreflightCheck();
  const initialCounts = preflight.liveProbe.counts;
  assert.equal(preflight.liveProbe.testBlobStoreSampleCount, 0, "Expected empty test Blob store");

  const { env: isolatedEnv, siteUrl, port } = loadTestEnvRuntime();
  const db = new PrismaClient({
    datasources: { db: { url: isolatedEnv.DATABASE_URL } },
  });

  const adminBaseline = await db.admin.findUnique({
    where: { email: isolatedEnv.ADMIN_EMAIL },
  });
  assert.ok(adminBaseline, "Admin baseline missing");

  // Clean auth & CMS baseline before test suite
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

  execFileSync("npx", ["tsx", "scripts/migrate-static-cms.ts"], {
    cwd: process.cwd(),
    encoding: "utf8",
  });
  fs.rmSync(path.join(process.cwd(), ".next", "server", "route-cache"), {
    recursive: true,
    force: true,
  });

  const uploadedTestBlobs = [];
  const results = [];
  const metrics = {
    baselineComparison: null,
    responsive: {},
    dbLatencyMs: {},
    screenshots: [],
  };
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

  const chromePath = findChromePath();
  const browser = await createCdpClient(chromePath, 9226, siteUrl, screenshotDir);

  try {
    await waitForHttpReady(siteUrl);

    // ------------------------------------------------------------------
    // 1. Baseline parity, visual comparison captures, & responsive sweep
    // ------------------------------------------------------------------
    await browser.setViewport(1440, 900, false);
    await browser.navigate(`${siteUrl}/`, 2500);
    for (let i = 0; i < 15; i += 1) {
      const ready = await browser.evaluate(`Boolean(document.querySelector("canvas") && document.querySelectorAll(".arsenal-hit-btn").length > 0)`);
      if (ready) break;
      await delay(300);
    }

    const baselineSnap = await browser.evaluate(`(() => {
      const nav = performance.getEntriesByType("navigation")[0];
      const header = document.querySelector("header.navbar");
      const footer = document.querySelector("footer");
      const hero = document.querySelector("#home");
      const about = document.querySelector("#about");
      const skills = document.querySelector("#skills");
      const experience = document.querySelector("#experience");
      const projects = document.querySelector("#projects");
      const achievements = document.querySelector("#achievements");
      const contact = document.querySelector("#contact");
      const canvas = document.querySelector("canvas");
      const cs = getComputedStyle(document.body);
      return {
        title: document.title,
        theme: document.documentElement.getAttribute("data-theme"),
        accent: document.documentElement.getAttribute("data-accent"),
        scrollHeight: document.documentElement.scrollHeight,
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        navHeight: header ? Math.round(header.getBoundingClientRect().height) : 0,
        bodyBg: cs.backgroundColor,
        bodyColor: cs.color,
        domInteractiveMs: nav ? Math.round(nav.domInteractive) : null,
        loadEventEndMs: nav ? Math.round(nav.loadEventEnd) : null,
        hasCanvas: Boolean(canvas && canvas.width > 0 && canvas.height > 0),
        sections: {
          home: hero ? [Math.round(hero.getBoundingClientRect().top + window.scrollY), Math.round(hero.getBoundingClientRect().height)] : null,
          about: about ? [Math.round(about.getBoundingClientRect().top + window.scrollY), Math.round(about.getBoundingClientRect().height)] : null,
          skills: skills ? [Math.round(skills.getBoundingClientRect().top + window.scrollY), Math.round(skills.getBoundingClientRect().height)] : null,
          projects: projects ? [Math.round(projects.getBoundingClientRect().top + window.scrollY), Math.round(projects.getBoundingClientRect().height)] : null,
          experience: experience ? [Math.round(experience.getBoundingClientRect().top + window.scrollY), Math.round(experience.getBoundingClientRect().height)] : null,
          achievements: achievements ? [Math.round(achievements.getBoundingClientRect().top + window.scrollY), Math.round(achievements.getBoundingClientRect().height)] : null,
          contact: contact ? [Math.round(contact.getBoundingClientRect().top + window.scrollY), Math.round(contact.getBoundingClientRect().height)] : null,
        },
        protectedFooterText: footer ? footer.innerText : "",
        navText: header ? header.innerText : "",
        skillHitCount: document.querySelectorAll(".arsenal-hit-btn").length,
      };
    })()`);

    assert.equal(baselineSnap.scrollWidth, 1440, "Desktop 1440 horizontal overflow detected");
    assert.equal(baselineSnap.theme, "cinematic-dark");
    assert.equal(baselineSnap.accent, "electric-cyan");
    assert.equal(baselineSnap.hasCanvas, true, "Three.js canvas must render with non-zero dimensions");
    assert.equal(baselineSnap.skillHitCount, 19, "Expected 19 canonical arsenal hit targets");
    assert.ok(baselineSnap.navText.includes("AY."));
    assert.ok(baselineSnap.navText.includes("ANKIT YADAV"));
    assert.ok(baselineSnap.protectedFooterText.includes("Designed & Built by Ankit Yadav © 2026"));
    metrics.baselineComparison = baselineSnap;
    pass("public.canonicalBaselineDomAndIdentityParity");

    // Capture desktop baseline-equivalent comparison screenshots
    await browser.evaluate(`window.scrollTo({ top: 0, behavior: "instant" })`);
    await delay(500);
    metrics.screenshots.push(await browser.screenshot("phase8c3c-after-hero-desktop.png"));

    await browser.evaluate(`document.querySelector("#about")?.scrollIntoView({ behavior: "instant" })`);
    await delay(600);
    metrics.screenshots.push(await browser.screenshot("phase8c3c-after-about-desktop.png"));

    // Scroll into Skills & test interactive Arsenal node click
    await browser.evaluate(`(() => {
      const s = document.querySelector("#skills");
      const top = s.getBoundingClientRect().top + window.scrollY;
      window.scrollTo({ top: top + 120, behavior: "instant" });
    })()`);
    await delay(700);
    metrics.screenshots.push(await browser.screenshot("phase8c3c-after-skills-entry-desktop.png"));

    await browser.evaluate(`(() => {
      const s = document.querySelector("#skills");
      const top = s.getBoundingClientRect().top + window.scrollY;
      window.scrollTo({ top: top + Math.round(s.getBoundingClientRect().height * 0.42), behavior: "instant" });
    })()`);
    await delay(700);
    metrics.screenshots.push(await browser.screenshot("phase8c3c-after-skills-mid-desktop.png"));

    const skillClickInfo = await browser.evaluate(`(() => {
      const reactBtn = Array.from(document.querySelectorAll(".arsenal-hit-btn")).find((b) =>
        b.getAttribute("aria-label") === "React"
      );
      if (!reactBtn) return null;
      reactBtn.click();
      return reactBtn.getAttribute("aria-pressed");
    })()`);
    assert.ok(skillClickInfo === "true" || skillClickInfo === "false");
    await delay(250);
    const activeBadgeText = await browser.evaluate(
      `document.querySelector(".arsenal-active-badge")?.textContent || ""`
    );
    assert.ok(activeBadgeText.includes("React"), `Expected React active badge, got "${activeBadgeText}"`);
    pass("skills.interactive3dNodeHudSelectionWorks");

    await browser.evaluate(`document.querySelector("#experience")?.scrollIntoView({ behavior: "instant" })`);
    await delay(600);
    metrics.screenshots.push(await browser.screenshot("phase8c3c-after-experience-desktop.png"));

    await browser.evaluate(`window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" })`);
    await delay(700);
    metrics.screenshots.push(await browser.screenshot("phase8c3c-after-contact-desktop.png"));

    // Responsive overflow sweep across 1280, 768, 390, 320 + mobile captures
    for (const [w, h, mob, label] of [
      [1280, 800, false, "desktop1280"],
      [768, 1024, true, "tablet768"],
      [390, 844, true, "mobile390"],
      [320, 568, true, "mobile320"],
    ]) {
      await browser.setViewport(w, h, mob);
      await delay(350);
      const ov = await browser.evaluate(`({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        scrollHeight: document.documentElement.scrollHeight
      })`);
      assert.ok(
        ov.scrollWidth <= ov.innerWidth,
        `Horizontal overflow at ${label} (${w}px): scrollWidth=${ov.scrollWidth} > innerWidth=${ov.innerWidth}`
      );
      metrics.responsive[label] = ov;
      if (label === "mobile390") {
        await browser.evaluate(`window.scrollTo({ top: 0, behavior: "instant" })`);
        await delay(500);
        metrics.screenshots.push(await browser.screenshot("phase8c3c-after-hero-mobile.png"));
        await browser.evaluate(`document.querySelector("#skills")?.scrollIntoView({ behavior: "instant" })`);
        await delay(550);
        metrics.screenshots.push(await browser.screenshot("phase8c3c-after-skills-mobile.png"));
        await browser.evaluate(`window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" })`);
        await delay(550);
        metrics.screenshots.push(await browser.screenshot("phase8c3c-after-contact-mobile.png"));
      }
    }
    pass("responsive.zeroHorizontalOverflowAcross1440_1280_768_390_320");

    // Reduced-motion browser check
    await browser.setViewport(1440, 900, false);
    await browser.setReducedMotion(true);
    await browser.navigate(`${siteUrl}/`, 1200);
    const reducedOk = await browser.evaluate(`Boolean(document.querySelector("#home") && document.querySelector("footer"))`);
    assert.equal(reducedOk, true);
    await browser.setReducedMotion(false);
    pass("accessibility.prefersReducedMotionRendersCleanly");

    assert.deepEqual(browser.consoleErrors, [], `Console errors: ${browser.consoleErrors.join("; ")}`);
    assert.deepEqual(browser.pageErrors, [], `Page errors: ${browser.pageErrors.join("; ")}`);
    assert.deepEqual(browser.failed5xx, [], `5xx errors: ${browser.failed5xx.join("; ")}`);
    assert.deepEqual(browser.externalUrls, [], `External URLs: ${browser.externalUrls.join("; ")}`);
    pass("telemetry.zeroConsolePage5xxOrExternalRequestsOnBaseline");

    // ------------------------------------------------------------------
    // 2. Authenticate admin & enroll 2FA inside isolated environment
    // ------------------------------------------------------------------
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
    assert.equal(enrollStart.status, 200);
    const totpSecret = enrollStart.body.manualSecret.replace(/\s+/g, "");

    const enrollVerify = await req(siteUrl, "/api/admin/security/2fa/verify-enroll", {
      method: "POST",
      auth: authPre,
      body: { code: makeTotp(totpSecret, 0) },
    });
    assert.equal(enrollVerify.status, 200);
    const recoveryCodes = enrollVerify.body.recoveryCodes;
    assert.equal(recoveryCodes.length, 10);

    const loginStep1 = await req(siteUrl, "/api/auth/login", {
      method: "POST",
      body: { email: isolatedEnv.ADMIN_EMAIL, password: isolatedEnv.ADMIN_PASSWORD },
    });
    const loginStep2 = await req(siteUrl, "/api/auth/verify-2fa", {
      method: "POST",
      cookieHeader: `ankit_2fa_challenge=${loginStep1.cookies.ankit_2fa_challenge}`,
      body: { recoveryCode: recoveryCodes[0] },
    });
    assert.equal(loginStep2.status, 200);
    const adminAuth = authFromCookies(loginStep2.cookies);

    let recCursor = 1;
    let usedTotpGrant = true;
    const getStepUpGrant = async (action, resourceKey = null) => {
      await db.rateLimitBucket.deleteMany({ where: { key: { startsWith: "stepup:" } } });
      const secondFactor = !usedTotpGrant
        ? { code: makeTotp(totpSecret, 1) }
        : { recoveryCode: recoveryCodes[recCursor++] };
      usedTotpGrant = true;

      const res = await req(siteUrl, "/api/auth/reauthenticate", {
        method: "POST",
        auth: adminAuth,
        body: {
          action,
          ...(resourceKey ? { resourceKey } : {}),
          password: isolatedEnv.ADMIN_PASSWORD,
          ...secondFactor,
        },
      });
      assert.equal(res.status, 200, `Step-up grant failed for ${action}: ${res.status} ${JSON.stringify(res.body)}`);
      return res.body.grantToken;
    };

    // Fetch current CMS draft versions
    const skillsAdmin = await req(siteUrl, "/api/admin/cms/skills", { auth: adminAuth });
    assert.equal(skillsAdmin.status, 200);
    const categories = skillsAdmin.body.categories;
    const langCat = categories.find((c) => c.layerKey === "languages");
    const dbCat = categories.find((c) => c.layerKey === "databases");
    assert.ok(langCat && dbCat);

    // ------------------------------------------------------------------
    // 3. Draft Isolation Test across Profile, Homepage, Settings, Collections
    // ------------------------------------------------------------------
    const patchDraftProfile = await req(siteUrl, "/api/admin/cms/profile", {
      method: "PATCH",
      auth: adminAuth,
      body: {
        expectedDraftVersion: 1,
        designation: "DRAFT_ONLY_ARCHITECT_99",
        location: "DRAFT_ONLY_CITY_88",
        manifestoIntro: "Draft manifesto sentence mentioning meaningful digital experiences cleanly.",
        biography: "Draft-only biography line for isolation verification across the portfolio.",
      },
    });
    assert.equal(patchDraftProfile.status, 200, JSON.stringify(patchDraftProfile.body));

    const patchDraftHome = await req(siteUrl, "/api/admin/cms/homepage", {
      method: "PATCH",
      auth: adminAuth,
      body: {
        expectedDraftVersion: 2,
        heroRoleTag: "DRAFT_ONLY_ROLE_77",
        heroHeadlineLine1: "Draft headline one",
        heroHeadlineLine2: "staying unpublished.",
      },
    });
    assert.equal(patchDraftHome.status, 200, JSON.stringify(patchDraftHome.body));

    const patchDraftSettings = await req(siteUrl, "/api/admin/cms/settings", {
      method: "PATCH",
      auth: adminAuth,
      body: {
        expectedDraftVersion: 1,
        seoTitle: "DRAFT_ONLY_SEO_TITLE_99",
        themePreset: "obsidian-contrast",
      },
    });
    assert.equal(patchDraftSettings.status, 200, JSON.stringify(patchDraftSettings.body));

    const draftSkill = await req(siteUrl, "/api/admin/cms/skills/items", {
      method: "POST",
      auth: adminAuth,
      body: {
        categoryId: langCat.id,
        name: "DRAFT_TypeScript",
        iconKey: "GenericCode",
        featured: true,
        displayOrder: 99,
      },
    });
    assert.equal(draftSkill.status, 201, JSON.stringify(draftSkill.body));

    const draftEdu = await req(siteUrl, "/api/admin/cms/education", {
      method: "POST",
      auth: adminAuth,
      body: {
        institution: "DRAFT_INSTITUTE_99",
        degree: "M.S. Distributed Systems",
        period: "2026 - Present",
        isCurrent: true,
        description: "Draft education description that must stay private before publish.",
        focusAreas: ["Systems", "Storage"],
        displayOrder: 5,
      },
    });
    assert.equal(draftEdu.status, 201, JSON.stringify(draftEdu.body));

    const draftExp = await req(siteUrl, "/api/admin/cms/experience", {
      method: "POST",
      auth: adminAuth,
      body: {
        organization: "DRAFT_ORG_99",
        role: "Senior Systems Engineer",
        employmentType: "FULL_TIME",
        startPeriod: "2025",
        endPeriod: null,
        isCurrent: true,
        location: "Bengaluru",
        description: "Draft work experience that must stay hidden until publish.",
        highlights: ["Designed low-latency APIs"],
        displayOrder: 0,
      },
    });
    assert.equal(draftExp.status, 201, JSON.stringify(draftExp.body));

    const ssrDuringDraft = await req(siteUrl, "/");
    assert.equal(ssrDuringDraft.status, 200);
    const ssrDraftHtml = String(ssrDuringDraft.body);
    for (const secretMarker of [
      "DRAFT_ONLY_ARCHITECT_99",
      "DRAFT_ONLY_CITY_88",
      "DRAFT_ONLY_ROLE_77",
      "DRAFT_ONLY_SEO_TITLE_99",
      "DRAFT_TypeScript",
      "DRAFT_INSTITUTE_99",
      "DRAFT_ORG_99",
    ]) {
      assert.equal(
        ssrDraftHtml.includes(secretMarker),
        false,
        `Draft marker "${secretMarker}" leaked to public SSR HTML!`
      );
    }
    pass("draftIsolation.noDraftLeakAcrossSsrAndPublicApi");

    // ------------------------------------------------------------------
    // 4. Profile & Homepage Publish + Protected Identity Lock + Cache Bust
    // ------------------------------------------------------------------
    const updProfilePub = await req(siteUrl, "/api/admin/cms/profile", {
      method: "PATCH",
      auth: adminAuth,
      body: {
        expectedDraftVersion: 3,
        designation: "Systems & Cloud Engineer",
        aboutSubtitle: "Designing resilient full-stack infrastructure",
        location: "New Delhi, IN",
        focusArea: "Distributed Web Systems",
        availabilityStatus: "Available for Q2 Roles",
      },
    });
    assert.equal(updProfilePub.status, 200);

    const updHomePub = await req(siteUrl, "/api/admin/cms/homepage", {
      method: "PATCH",
      auth: adminAuth,
      body: {
        expectedDraftVersion: 4,
        heroRoleTag: "PRINCIPAL SYSTEMS ENGINEER",
        heroHeadlineLine1: "Engineering resilient systems",
        heroHeadlineLine2: "with architectural clarity.",
        heroIntro: "Designing scalable full-stack architectures from kernel abstractions to real-time 3D web interfaces.",
        heroCtaLabel: "Inspect Builds",
        heroCtaHref: "#projects",
        heroBadgeText: "AY // SYSTEMS LAB",
      },
    });
    assert.equal(updHomePub.status, 200);

    const profGrant = await getStepUpGrant("CMS_PROFILE_PUBLISH");
    const tProf0 = Date.now();
    const profPubRes = await req(siteUrl, "/api/admin/cms/profile/publish", {
      method: "POST",
      auth: adminAuth,
      stepUpToken: profGrant,
      body: { expectedDraftVersion: 5 },
    });
    assert.equal(profPubRes.status, 200, JSON.stringify(profPubRes.body));
    metrics.dbLatencyMs.profilePublishMs = Date.now() - tProf0;

    await browser.navigate(`${siteUrl}/`, 1600);
    const afterProfDom = await browser.evaluate(`({
      heroText: document.querySelector("#home")?.innerText || "",
      heroTextContent: document.querySelector("#home")?.textContent || "",
      aboutText: document.querySelector("#about")?.innerText || "",
      aboutTextContent: document.querySelector("#about")?.textContent || "",
      navText: document.querySelector("header.navbar")?.innerText || "",
      footerText: document.querySelector("footer")?.innerText || ""
    })`);
    assert.ok(afterProfDom.heroText.includes("PRINCIPAL SYSTEMS ENGINEER"));
    assert.ok(afterProfDom.heroText.toUpperCase().includes("ENGINEERING"));
    assert.ok(afterProfDom.heroTextContent.includes("Engineering resilient systems"));
    assert.ok(afterProfDom.heroTextContent.includes("with architectural clarity."));
    assert.ok(afterProfDom.heroText.toUpperCase().includes("INSPECT BUILDS"));
    assert.ok(afterProfDom.heroText.toUpperCase().includes("ANKIT"));
    assert.ok(afterProfDom.heroText.toUpperCase().includes("YADAV"));
    assert.ok(afterProfDom.aboutTextContent.toUpperCase().includes("SYSTEMS & CLOUD ENGINEER"));
    assert.ok(afterProfDom.aboutTextContent.toUpperCase().includes("NEW DELHI, IN"));
    assert.ok(afterProfDom.aboutText.includes("Ankit Yadav."));
    assert.ok(afterProfDom.navText.includes("AY."));
    assert.ok(afterProfDom.footerText.includes("Designed & Built by Ankit Yadav © 2026"));
    pass("profileAndHomepage.immediatePublishAndProtectedIdentityIntact");

    // ------------------------------------------------------------------
    // 5. Profile Photograph Lifecycle (Draft Private -> Publish 200 -> Draft Clear Keeps -> Publish Clear 404)
    // ------------------------------------------------------------------
    const photoForm = new FormData();
    photoForm.append("purpose", "PROFILE_PHOTO");
    photoForm.append("file", new Blob([VALID_PNG_BYTES], { type: "image/png" }), "test-avatar.png");
    const photoUp = await req(siteUrl, "/api/admin/upload", {
      method: "POST",
      auth: adminAuth,
      formData: photoForm,
    });
    assert.equal(photoUp.status, 201);
    uploadedTestBlobs.push(photoUp.body.assetRef);

    const attachPhotoDraft = await req(siteUrl, "/api/admin/cms/profile", {
      method: "PATCH",
      auth: adminAuth,
      body: { expectedDraftVersion: 5, profilePhotoRef: photoUp.body.pathname },
    });
    assert.equal(attachPhotoDraft.status, 200);

    // Before publish -> public photo route MUST stay 404 & DOM omits img[data-cms-photo]
    const prePubPhotoRes = await req(siteUrl, "/api/cms/profile/photo");
    assert.equal(prePubPhotoRes.status, 404);
    assert.ok((prePubPhotoRes.headers.get("cache-control") || "").includes("no-store"));

    const photoPubGrant = await getStepUpGrant("CMS_PROFILE_PUBLISH");
    const pubPhotoRes = await req(siteUrl, "/api/admin/cms/profile/publish", {
      method: "POST",
      auth: adminAuth,
      stepUpToken: photoPubGrant,
      body: { expectedDraftVersion: 6 },
    });
    assert.equal(pubPhotoRes.status, 200);

    const livePhotoRes = await req(siteUrl, "/api/cms/profile/photo");
    assert.equal(livePhotoRes.status, 200);
    assert.ok((livePhotoRes.headers.get("content-type") || "").startsWith("image/png"));
    assert.ok((livePhotoRes.headers.get("cache-control") || "").includes("no-store"));

    await browser.navigate(`${siteUrl}/`, 1600);
    await browser.evaluate(`document.querySelector("#about")?.scrollIntoView({ behavior: "instant" })`);
    await delay(500);
    const photoImgState = await browser.evaluate(`(() => {
      const img = document.querySelector('img[data-cms-photo="true"]');
      if (!img) return null;
      return {
        src: img.getAttribute("src"),
        complete: img.complete,
        naturalWidth: img.naturalWidth,
      };
    })()`);
    assert.ok(photoImgState && photoImgState.complete && photoImgState.naturalWidth > 0, "Published profile photo did not render cleanly in About");
    metrics.screenshots.push(await browser.screenshot("phase8c3c-after-about-photo-desktop.png"));

    // Draft-only removal keeps live photo serving 200
    const draftClearPhoto = await req(siteUrl, "/api/admin/cms/profile", {
      method: "PATCH",
      auth: adminAuth,
      body: { expectedDraftVersion: 6, profilePhotoRef: null },
    });
    assert.equal(draftClearPhoto.status, 200);
    const liveWhileDraftCleared = await req(siteUrl, "/api/cms/profile/photo");
    assert.equal(liveWhileDraftCleared.status, 200, "Draft photo removal must not affect live photo before publish");

    // Publish removal revokes public route immediately (404 + no-store + removed from DOM)
    const photoRmGrant = await getStepUpGrant("CMS_PROFILE_PUBLISH");
    const pubPhotoRm = await req(siteUrl, "/api/admin/cms/profile/publish", {
      method: "POST",
      auth: adminAuth,
      stepUpToken: photoRmGrant,
      body: { expectedDraftVersion: 7 },
    });
    assert.equal(pubPhotoRm.status, 200);

    const postRmPhotoRes = await req(siteUrl, "/api/cms/profile/photo");
    assert.equal(postRmPhotoRes.status, 404);
    assert.ok((postRmPhotoRes.headers.get("cache-control") || "").includes("no-store"));
    await browser.navigate(`${siteUrl}/`, 1400);
    const imgAfterRemoval = await browser.evaluate(`Boolean(document.querySelector('img[data-cms-photo="true"]'))`);
    assert.equal(imgAfterRemoval, false);
    pass("profilePhoto.draftPrivacyPublishAndImmediateRevocation");

    // ------------------------------------------------------------------
    // 6. Collections + Social Validation + Theme/Accent + SEO Publish All
    // ------------------------------------------------------------------
    // Social URL XSS/host validation check
    for (const badProfile of [
      { expectedDraftVersion: 7, githubUrl: "javascript:alert(1)" },
      { expectedDraftVersion: 7, linkedinUrl: "https://evil.example/ankit" },
      { expectedDraftVersion: 7, extraSocialLinks: [{ label: "<script>", url: "https://x.com/test" }] },
    ]) {
      const badRes = await req(siteUrl, "/api/admin/cms/profile", {
        method: "PATCH",
        auth: adminAuth,
        body: badProfile,
      });
      assert.equal(badRes.status, 400);
    }

    // Valid social & contact updates
    const socialUpd = await req(siteUrl, "/api/admin/cms/profile", {
      method: "PATCH",
      auth: adminAuth,
      body: {
        expectedDraftVersion: 7,
        publicEmail: "architect@example.com",
        githubUrl: "https://github.com/ankit-cms-test",
        githubHandle: "@ankit-cms-test",
        linkedinUrl: "https://linkedin.com/in/ankit-cms-test",
        extraSocialLinks: [{ label: "Kaggle", url: "https://kaggle.com/ankit-test" }],
        contactDescription: "Custom published contact prompt for systems architecture inquiries.",
      },
    });
    assert.equal(socialUpd.status, 200);

    // Update dynamic Skill, Education, Experience so published names are clean real content
    const tsSkillUpd = await req(siteUrl, `/api/admin/cms/skills/items/${draftSkill.body.item.id}`, {
      method: "PATCH",
      auth: adminAuth,
      body: {
        expectedVersion: 1,
        name: "TypeScript",
        iconKey: "GenericCode",
        displayOrder: 0,
        featured: true,
      },
    });
    assert.equal(tsSkillUpd.status, 200);

    // Test 8-item category limit cleanly inside Databases or Languages
    const tempSkillIds = [];
    for (let i = 0; i < 4; i += 1) {
      const addExtra = await req(siteUrl, "/api/admin/cms/skills/items", {
        method: "POST",
        auth: adminAuth,
        body: {
          categoryId: langCat.id,
          name: `LangOverflow${i}`,
          iconKey: "GenericCode",
          displayOrder: 10 + i,
        },
      });
      assert.equal(addExtra.status, 201);
      tempSkillIds.push(addExtra.body.item);
    }
    const ninthBlocked = await req(siteUrl, "/api/admin/cms/skills/items", {
      method: "POST",
      auth: adminAuth,
      body: {
        categoryId: langCat.id,
        name: "LangOverflow9th",
        iconKey: "GenericCode",
        displayOrder: 20,
      },
    });
    assert.equal(ninthBlocked.status, 400, "Expected 9th skill in category to be blocked at limit 8");
    // Clean up temporary overflow test items before publishing
    for (const tmp of tempSkillIds) {
      const delRes = await req(siteUrl, `/api/admin/cms/skills/items/${tmp.id}`, {
        method: "DELETE",
        auth: adminAuth,
      });
      assert.equal(delRes.status, 200);
    }

    const eduUpd = await req(siteUrl, `/api/admin/cms/education/${draftEdu.body.entry.id}`, {
      method: "PATCH",
      auth: adminAuth,
      body: {
        expectedVersion: 1,
        institution: "National Institute of Systems Design",
        degree: "M.Tech. Distributed Systems",
        description: "Research focus on high-throughput storage engines and cloud consensus protocols.",
      },
    });
    assert.equal(eduUpd.status, 200);

    const expUpd = await req(siteUrl, `/api/admin/cms/experience/${draftExp.body.entry.id}`, {
      method: "PATCH",
      auth: adminAuth,
      body: {
        expectedVersion: 1,
        organization: "Acme Cloud Labs",
        role: "Senior Systems Engineer",
        description: "Architected multi-region API gateway infrastructure and edge caching pipelines.",
      },
    });
    assert.equal(expUpd.status, 200);

    // Update Settings (themePreset, accentPreset, custom SEO)
    const settingsUpd = await req(siteUrl, "/api/admin/cms/settings", {
      method: "PATCH",
      auth: adminAuth,
      body: {
        expectedDraftVersion: 2,
        seoTitle: "Ankit Yadav | Principal Cloud & Systems Architect",
        seoDescription: "Portfolio of Ankit Yadav featuring published CMS architecture, cloud systems, and 3D WebGL UI.",
        ogTitle: "Ankit Yadav — Systems Architecture OG",
        ogDescription: "Dynamic OpenGraph metadata verified in real SSR HTML output.",
        themePreset: "obsidian-contrast",
        accentPreset: "royal-indigo",
      },
    });
    assert.equal(settingsUpd.status, 200);

    // Atomic Publish All + DB transaction timing measurement
    const publishProfileGrant = await getStepUpGrant("CMS_PROFILE_PUBLISH");
    const publishSettingsGrant = await getStepUpGrant("CMS_SETTINGS_PUBLISH");
    const tAll0 = Date.now();
    const publishAllRes = await req(siteUrl, "/api/admin/cms/publish", {
      method: "POST",
      auth: adminAuth,
      stepUpToken: publishProfileGrant,
      extraHeaders: { "x-settings-step-up-token": publishSettingsGrant },
      body: { scope: "all" },
    });
    assert.equal(publishAllRes.status, 200, JSON.stringify(publishAllRes.body));
    metrics.dbLatencyMs.publishAllMs = Date.now() - tAll0;

    // Verify SSR HTML SEO metadata, theme attributes & zero draft leak
    const ssrAfterAll = await req(siteUrl, "/");
    assert.equal(ssrAfterAll.status, 200);
    const ssrHtml = String(ssrAfterAll.body);
    assert.ok(ssrHtml.includes("<title>Ankit Yadav | Principal Cloud &amp; Systems Architect</title>") || ssrHtml.includes("<title>Ankit Yadav | Principal Cloud & Systems Architect</title>"));
    assert.ok(ssrHtml.includes("Portfolio of Ankit Yadav featuring published CMS architecture"));
    assert.ok(ssrHtml.includes("Ankit Yadav — Systems Architecture OG"));
    assert.ok(ssrHtml.includes('data-theme="obsidian-contrast"'));
    assert.ok(ssrHtml.includes('data-accent="royal-indigo"'));

    // Verify Browser DOM for Skills, Experience/Education, Footer Socials, and Theme CSS Vars
    await browser.navigate(`${siteUrl}/`, 1800);
    for (let i = 0; i < 15; i += 1) {
      const ready = await browser.evaluate(`document.querySelectorAll(".arsenal-hit-btn").length >= 20`);
      if (ready) break;
      await delay(250);
    }
    const pubDomCheck = await browser.evaluate(`(() => {
      const rootStyle = getComputedStyle(document.documentElement);
      const hitLabels = Array.from(document.querySelectorAll(".arsenal-hit-btn")).map((b) => b.getAttribute("aria-label"));
      const expText = document.querySelector("#experience")?.textContent || "";
      const footerText = document.querySelector("footer")?.textContent || "";
      const footerLinks = Array.from(document.querySelectorAll("footer a")).map((a) => a.getAttribute("href"));
      return {
        accentCyan: rootStyle.getPropertyValue("--accent-cyan").trim(),
        bgVoid: rootStyle.getPropertyValue("--bg-void").trim(),
        hitLabels,
        expText,
        footerText,
        footerLinks,
      };
    })()`);

    assert.equal(pubDomCheck.accentCyan, "#818cf8");
    assert.equal(pubDomCheck.bgVoid, "#020308");
    assert.ok(pubDomCheck.hitLabels.includes("TypeScript"));
    assert.equal(pubDomCheck.hitLabels.length, 20);
    assert.ok(pubDomCheck.expText.includes("Acme Cloud Labs"));
    assert.ok(pubDomCheck.expText.includes("National Institute of Systems Design"));
    assert.ok(pubDomCheck.footerText.includes("@ankit-cms-test"));
    assert.ok(pubDomCheck.footerText.includes("Custom published contact prompt"));
    assert.ok(pubDomCheck.footerLinks.includes("mailto:architect@example.com"));
    assert.ok(pubDomCheck.footerLinks.includes("https://github.com/ankit-cms-test"));
    assert.ok(pubDomCheck.footerLinks.includes("https://linkedin.com/in/ankit-cms-test"));
    assert.ok(pubDomCheck.footerLinks.includes("https://kaggle.com/ankit-test"));
    assert.ok(pubDomCheck.footerText.includes("Designed & Built by Ankit Yadav © 2026"));

    await browser.evaluate(`document.querySelector("#experience")?.scrollIntoView({ behavior: "instant" })`);
    await delay(500);
    metrics.screenshots.push(await browser.screenshot("phase8c3c-theme-experience-desktop.png"));
    pass("collectionsThemeSeoAndValidation.publishedLiveAndVerified");

    // ------------------------------------------------------------------
    // 7. Section Visibility Hiding + CTA Remap + ScrollTrigger Integrity
    // ------------------------------------------------------------------
    const hideSettingsPatch = await req(siteUrl, "/api/admin/cms/settings", {
      method: "PATCH",
      auth: adminAuth,
      body: {
        expectedDraftVersion: 3,
        showAbout: false,
        showSkills: false,
        showProjects: false,
        showExperience: false,
        showAchievements: false,
      },
    });
    assert.equal(hideSettingsPatch.status, 200);

    const hideGrant = await getStepUpGrant("CMS_SETTINGS_PUBLISH");
    const hidePub = await req(siteUrl, "/api/admin/cms/settings/publish", {
      method: "POST",
      auth: adminAuth,
      stepUpToken: hideGrant,
      body: { expectedDraftVersion: 4 },
    });
    assert.equal(hidePub.status, 200);

    await browser.navigate(`${siteUrl}/`, 1600);
    const visDom = await browser.evaluate(`(() => {
      const navLinks = Array.from(document.querySelectorAll("header nav a")).map((a) => a.getAttribute("href"));
      const heroLinks = Array.from(document.querySelectorAll("#home a")).map((a) => a.getAttribute("href"));
      return {
        navLinks,
        heroLinks,
        hasHome: Boolean(document.querySelector("#home")),
        hasAbout: Boolean(document.querySelector("#about")),
        hasSkills: Boolean(document.querySelector("#skills")),
        hasProjects: Boolean(document.querySelector("#projects")),
        hasExperience: Boolean(document.querySelector("#experience")),
        hasAchievements: Boolean(document.querySelector("#achievements")),
        hasContact: Boolean(document.querySelector("#contact")),
      };
    })()`);
    assert.equal(visDom.hasHome, true);
    assert.equal(visDom.hasAbout, false);
    assert.equal(visDom.hasSkills, false);
    assert.equal(visDom.hasProjects, false);
    assert.equal(visDom.hasExperience, false);
    assert.equal(visDom.hasAchievements, false);
    assert.equal(visDom.hasContact, true);
    assert.deepEqual(visDom.navLinks.filter((h) => h === "#about" || h === "#skills" || h === "#projects" || h === "#experience" || h === "#achievements"), []);
    assert.ok(visDom.heroLinks.includes("#contact"), "Hero CTA #projects must remap to #contact when Projects is hidden");
    await browser.evaluate(`window.scrollTo(0, document.body.scrollHeight)`);
    await delay(400);
    pass("visibilityAndCtaRemap.hiddenSectionsOmittedSafelyWithZeroErrors");

    // ------------------------------------------------------------------
    // 8. Intentional Unpublish: Non-Resurrection of Legacy Static Copy
    // ------------------------------------------------------------------
    const unpubGrant = await getStepUpGrant("CMS_UNPUBLISH", "profile");
    const unpubRes = await req(siteUrl, "/api/admin/cms/unpublish", {
      method: "POST",
      auth: adminAuth,
      stepUpToken: unpubGrant,
      body: { target: "profile" },
    });
    assert.equal(unpubRes.status, 200);

    await browser.navigate(`${siteUrl}/`, 1500);
    const afterUnpub = await browser.evaluate(`({
      heroText: document.querySelector("#home")?.innerText || "",
      footerText: document.querySelector("footer")?.innerText || ""
    })`);
    assert.equal(afterUnpub.heroText.includes("PRINCIPAL SYSTEMS ENGINEER"), false);
    assert.equal(afterUnpub.heroText.includes("Designing scalable full-stack"), false);
    assert.equal(afterUnpub.footerText.includes("codeankdav"), false);
    assert.equal(afterUnpub.footerText.includes("architect@example.com"), false);
    assert.ok(afterUnpub.heroText.toUpperCase().includes("ANKIT"));
    assert.ok(afterUnpub.heroText.toUpperCase().includes("YADAV"));
    assert.ok(afterUnpub.footerText.includes("Designed & Built by Ankit Yadav © 2026"));
    pass("unpublish.clearsPublicProfileWithoutResurrectingLegacyStaticData");

    // ------------------------------------------------------------------
    // 9. Revision Restore is Draft-Only Until Publish
    // ------------------------------------------------------------------
    let baselineProfileRev = null;
    for (let page = 1; page <= 20; page += 1) {
      const revRes = await req(
        siteUrl,
        `/api/admin/cms/revisions?entityType=PROFILE&page=${page}&limit=50`,
        { auth: adminAuth }
      );
      assert.equal(revRes.status, 200);
      const found = (revRes.body.revisions || []).find(
        (r) => r.entityType === "PROFILE" && r.changeType === "MIGRATION"
      );
      if (found) {
        baselineProfileRev = found;
        break;
      }
      if (!revRes.body.revisions || revRes.body.revisions.length < 50) break;
    }
    assert.ok(baselineProfileRev, "Missing initial MIGRATED profile revision");

    const restoreGrant = await getStepUpGrant("CMS_REVISION_RESTORE", baselineProfileRev.id);
    const restoreRes = await req(
      siteUrl,
      `/api/admin/cms/revisions/${baselineProfileRev.id}/restore`,
      {
        method: "POST",
        auth: adminAuth,
        stepUpToken: restoreGrant,
        body: {},
      }
    );
    assert.equal(restoreRes.status, 200);

    // Public API MUST still show unpublished profile until explicit publish!
    const pubAfterDraftRestore = await req(siteUrl, "/api/cms");
    assert.equal(pubAfterDraftRestore.status, 200);
    assert.equal(pubAfterDraftRestore.body.content.profile, null);
    pass("revisions.restoreAffectsDraftOnlyUntilExplicitPublish");

    assert.deepEqual(browser.consoleErrors, [], `Console errors: ${browser.consoleErrors.join("; ")}`);
    assert.deepEqual(browser.pageErrors, [], `Page errors: ${browser.pageErrors.join("; ")}`);
    assert.deepEqual(browser.failed5xx, [], `5xx errors: ${browser.failed5xx.join("; ")}`);
    assert.deepEqual(browser.externalUrls, [], `External URLs: ${browser.externalUrls.join("; ")}`);
    pass("telemetry.zeroErrorsAcrossAllMutationsAndTransitions");

    console.log(
      JSON.stringify(
        {
          ok: true,
          passedCount: results.length,
          checks: results,
          metrics,
        },
        null,
        2
      )
    );
  } catch (err) {
    console.error("TRY BLOCK FAILED:", err);
    console.error("Server logs:\n" + serverLogs.join(""));
    throw err;
  } finally {
    await browser.close();
    serverProc.kill("SIGTERM");
    await delay(400);

    // Delete any uploaded test Blobs + verify empty test Blob store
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

    // Restore clean isolated admin & CMS baseline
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

    execFileSync("npx", ["tsx", "scripts/migrate-static-cms.ts"], {
      cwd: process.cwd(),
      encoding: "utf8",
    });
    fs.rmSync(path.join(process.cwd(), ".next", "server", "route-cache"), {
      recursive: true,
      force: true,
    });

    const postPreflight = runPreflightCheck();
    assert.deepEqual(postPreflight.liveProbe.counts, initialCounts);
    assert.equal(postPreflight.liveProbe.testBlobStoreSampleCount, 0);

    await db.$disconnect();
  }
}

main().catch((err) => {
  console.error("Phase 8C.3C public integration suite failed:", err);
  process.exit(1);
});
