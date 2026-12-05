import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { SignJWT } from "jose";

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
      // Booting
    }
    await delay(400);
  }
  throw new Error(`Timed out waiting for isolated server at ${baseUrl}`);
}

function extractAuth(res) {
  const setCookies =
    typeof res.headers.getSetCookie === "function"
      ? res.headers.getSetCookie()
      : [res.headers.get("set-cookie")].filter(Boolean);
  let sessionCookie = "";
  let sessionToken = "";
  let csrfToken = "";
  for (const header of setCookies) {
    const sess = header.match(/ankit_admin_session=([^;]+)/);
    if (sess && sess[1]) {
      sessionToken = sess[1];
      sessionCookie = `ankit_admin_session=${sess[1]}`;
    }
    const csrf = header.match(/ankit_admin_csrf=([^;]+)/);
    if (csrf && csrf[1]) csrfToken = csrf[1];
  }
  if (!sessionCookie || !csrfToken) {
    throw new Error("Expected both ankit_admin_session and ankit_admin_csrf cookies");
  }
  return {
    sessionToken,
    csrfToken,
    cookieHeader: `${sessionCookie}; ankit_admin_csrf=${csrfToken}`,
  };
}

async function jsonReq(baseUrl, pathname, opts = {}) {
  const res = await fetch(`${baseUrl}${pathname}`, {
    method: opts.method || "GET",
    redirect: opts.redirect || "follow",
    headers: {
      ...(opts.auth ? { Cookie: opts.auth.cookieHeader } : {}),
      ...(opts.cookieOnly ? { Cookie: opts.cookieOnly } : {}),
      ...(!opts.skipCsrf && opts.auth?.csrfToken ? { "X-CSRF-Token": opts.auth.csrfToken } : {}),
      ...(opts.origin ? { Origin: opts.origin } : {}),
      ...(opts.secFetchSite ? { "Sec-Fetch-Site": opts.secFetchSite } : {}),
      ...(opts.body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  return { status: res.status, headers: res.headers, body };
}

async function loginSession(siteUrl, email, password) {
  const res = await jsonReq(siteUrl, "/api/auth/login", {
    method: "POST",
    body: { email, password },
  });
  assert.equal(res.status, 200, `Login expected 200, got ${res.status}`);
  assert.equal(JSON.stringify(res.body).includes("eyJ"), false, "JWT leaked in login JSON response");
  return extractAuth(res);
}

async function main() {
  const preflight = runPreflightCheck();
  const { env: isolatedEnv, siteUrl, port } = await loadTestEnvRuntime();
  const { PrismaClient } = await import("@prisma/client");
  const prisma = new PrismaClient({ datasources: { db: { url: isolatedEnv.DATABASE_URL } } });

  const runStartedAt = new Date();
  const checks = [];
  const pass = (name) => checks.push({ name, status: "PASS" });
  const createdMsgIds = [];

  const serverProc = spawn("npx", ["next", "start", "-H", "127.0.0.1", "-p", String(port)], {
    cwd: process.cwd(),
    env: isolatedEnv,
    stdio: ["ignore", "pipe", "pipe"],
  });

  try {
    await waitForHttpReady(siteUrl);

    const admin = await prisma.admin.findFirst({
      where: { email: { equals: isolatedEnv.ADMIN_EMAIL, mode: "insensitive" } },
      select: { id: true, sessionVersion: true },
    });
    assert.ok(admin, "Isolated test Admin account missing");
    const secretBytes = new TextEncoder().encode(isolatedEnv.JWT_SECRET);

    // 1. Legacy stateless JWT (without sid / AdminSession) MUST be rejected
    const statelessJwt = await new SignJWT({ sub: admin.id, role: "admin" })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt()
      .setExpirationTime("2h")
      .sign(secretBytes);
    const statelessRes = await jsonReq(siteUrl, "/api/admin/projects", {
      cookieOnly: `ankit_admin_session=${statelessJwt}`,
    });
    assert.equal(statelessRes.status, 401, "Stateless legacy JWT without DB session was not rejected");
    pass("session.statelessJwtRejected");

    // 2. Nonexistent sid JWT MUST be rejected
    const fakeSidJwt = await new SignJWT({
      sub: admin.id,
      sid: "nonexistent-sid-9999",
      ver: admin.sessionVersion,
      role: "admin",
    })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt()
      .setExpirationTime("2h")
      .sign(secretBytes);
    const fakeSidRes = await jsonReq(siteUrl, "/api/admin/projects", {
      cookieOnly: `ankit_admin_session=${fakeSidJwt}`,
    });
    assert.equal(fakeSidRes.status, 401, "Nonexistent session ID token was not rejected");
    pass("session.nonexistentSessionIdRejected");

    // 3. Expired DB AdminSession MUST be rejected even with unexpired JWT signature
    const expiredSess = await prisma.adminSession.create({
      data: {
        id: `expired-test-${Date.now()}`,
        adminId: admin.id,
        sessionVersion: admin.sessionVersion,
        csrfTokenHash: "dummy",
        expiresAt: new Date(Date.now() - 60_000),
      },
    });
    const unexpiredJwtForExpiredDb = await new SignJWT({
      sub: admin.id,
      sid: expiredSess.id,
      ver: admin.sessionVersion,
      role: "admin",
    })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt()
      .setExpirationTime("2h")
      .sign(secretBytes);
    const expiredDbRes = await jsonReq(siteUrl, "/api/admin/projects", {
      cookieOnly: `ankit_admin_session=${unexpiredJwtForExpiredDb}`,
    });
    assert.equal(expiredDbRes.status, 401, "Expired DB AdminSession was not rejected");
    pass("session.expiredDbSessionRejected");

    // 4. Logout revokes DB session and immediately blocks token replay
    const auth1 = await loginSession(siteUrl, isolatedEnv.ADMIN_EMAIL, isolatedEnv.ADMIN_PASSWORD);
    const beforeLogoutGet = await jsonReq(siteUrl, "/api/admin/projects", { auth: auth1 });
    assert.equal(beforeLogoutGet.status, 200);

    const logoutRes = await jsonReq(siteUrl, "/api/auth/logout", {
      method: "POST",
      auth: auth1,
    });
    assert.equal(logoutRes.status, 200);

    const replayApiAfterLogout = await jsonReq(siteUrl, "/api/admin/projects", { auth: auth1 });
    assert.equal(replayApiAfterLogout.status, 401, "Replayed JWT after logout was not rejected with 401");
    const replayDashAfterLogout = await jsonReq(siteUrl, "/admin/dashboard", {
      auth: auth1,
      redirect: "manual",
    });
    const dashBody = String(replayDashAfterLogout.body || "");
    const redirectedHttp = replayDashAfterLogout.status === 307 || replayDashAfterLogout.status === 302;
    const redirectedPprStream =
      replayDashAfterLogout.status === 200 &&
      dashBody.includes("NEXT_REDIRECT") &&
      dashBody.includes("/admin/login") &&
      !dashBody.includes("Operations Overview");
    assert.ok(
      redirectedHttp || redirectedPprStream,
      `Replayed JWT on /admin/dashboard did not block access or redirect (status=${replayDashAfterLogout.status})`
    );
    pass("session.logoutRevocationAndReplayRejected");

    // 5. List sessions + single session revocation + revoke-other + revoke-all
    const sessA = await loginSession(siteUrl, isolatedEnv.ADMIN_EMAIL, isolatedEnv.ADMIN_PASSWORD);
    const sessB = await loginSession(siteUrl, isolatedEnv.ADMIN_EMAIL, isolatedEnv.ADMIN_PASSWORD);
    const sessC = await loginSession(siteUrl, isolatedEnv.ADMIN_EMAIL, isolatedEnv.ADMIN_PASSWORD);

    const listRes = await jsonReq(siteUrl, "/api/admin/security/sessions", { auth: sessB });
    assert.equal(listRes.status, 200);
    assert.ok(listRes.body.sessions.length >= 3, "Expected >= 3 active listed sessions");
    assert.equal(
      JSON.stringify(listRes.body).includes("csrfTokenHash"),
      false,
      "Sensitive csrfTokenHash leaked in sessions API"
    );
    const nonCurrent = listRes.body.sessions.find((s) => !s.isCurrent);
    assert.ok(nonCurrent, "Expected non-current session entry");

    // Verify rotating unpredictable session IDs across sessions
    assert.notEqual(sessA.sessionToken, sessB.sessionToken);
    assert.ok(nonCurrent.id.length >= 24);
    pass("session.listingAndUnpredictableIds");

    // Single session revoke
    const revSingle = await jsonReq(
      siteUrl,
      `/api/admin/security/sessions/${nonCurrent.id}/revoke`,
      { method: "POST", auth: sessB }
    );
    assert.equal(revSingle.status, 200);

    // Confirm sessB still works while one session is revoked
    const stillValidB = await jsonReq(siteUrl, "/api/admin/security/sessions", { auth: sessB });
    assert.equal(stillValidB.status, 200);
    assert.equal(stillValidB.body.sessions.some((s) => s.id === nonCurrent.id), false);
    pass("session.revokeSingle");

    // Revoke other sessions from sessB -> remaining other session fails
    const revOther = await jsonReq(siteUrl, "/api/admin/security/sessions/revoke-other", {
      method: "POST",
      auth: sessB,
    });
    assert.equal(revOther.status, 200);
    const postOtherA = await jsonReq(siteUrl, "/api/admin/projects", { auth: sessA });
    const postOtherC = await jsonReq(siteUrl, "/api/admin/projects", { auth: sessC });
    assert.equal(postOtherA.status, 401);
    assert.equal(postOtherC.status, 401);
    pass("session.revokeOthers");

    // Revoke ALL sessions -> bumps sessionVersion and invalidates sessB itself
    const revAll = await jsonReq(siteUrl, "/api/admin/security/sessions/revoke-all", {
      method: "POST",
      auth: sessB,
    });
    assert.equal(revAll.status, 200);
    const postRevokeAllB = await jsonReq(siteUrl, "/api/admin/projects", { auth: sessB });
    assert.equal(postRevokeAllB.status, 401, "Session B survived revoke-all");
    pass("session.revokeAllVersionBump");

    // 6. Login CSRF rejection
    const crossOriginLogin = await jsonReq(siteUrl, "/api/auth/login", {
      method: "POST",
      origin: "https://evil.example",
      body: { email: isolatedEnv.ADMIN_EMAIL, password: isolatedEnv.ADMIN_PASSWORD },
    });
    assert.equal(crossOriginLogin.status, 403, "Expected 403 on cross-origin login attempt");
    pass("csrf.loginCrossOriginRejected");

    // 7. Login invalid password generic response, nonexistent email consistency, and temporary lockout (429 + Retry-After)
    const unknownEmailRes = await jsonReq(siteUrl, "/api/auth/login", {
      method: "POST",
      body: { email: "nobody-here@example.com", password: "wrong-password-123" },
    });
    assert.equal(unknownEmailRes.status, 401);

    let hitLockout = false;
    for (let i = 0; i < 7; i++) {
      const failRes = await jsonReq(siteUrl, "/api/auth/login", {
        method: "POST",
        body: { email: isolatedEnv.ADMIN_EMAIL, password: `wrong-password-${i}` },
      });
      if (i < 4) {
        assert.equal(failRes.status, 401);
        assert.equal(failRes.body?.error, unknownEmailRes.body?.error, "Error message leaked account existence");
      }
      if (failRes.status === 429) {
        assert.ok(Number(failRes.headers.get("retry-after")) >= 1, "Missing Retry-After on 429");
        hitLockout = true;
        break;
      }
    }
    assert.ok(hitLockout, "Expected login temporary lockout/rate-limit (429) after repeated failures");
    pass("rateLimit.loginThrottlingAndTempLockout");

    // Reset lockout directly in isolated test DB so we can test contact rate limit + read AuditLog cleanly
    await prisma.rateLimitBucket.deleteMany({});
    await prisma.admin.update({
      where: { id: admin.id },
      data: { failedLoginCount: 0, lockedUntil: null },
    });

    // 8. Contact rate limiting (5 allowed -> 6th returns 429 + Retry-After)
    let hitContactLimit = false;
    for (let i = 0; i < 6; i++) {
      const cRes = await jsonReq(siteUrl, "/api/contact", {
        method: "POST",
        body: {
          name: "Rate Limit Tester",
          email: "rl@example.com",
          subject: `RL Probe ${Date.now()} #${i}`,
          message: "Verifying serverless Postgres rate-limit enforcement cleanly.",
        },
      });
      if (cRes.status === 201) {
        createdMsgIds.push(cRes.body.id);
      } else if (cRes.status === 429) {
        assert.ok(Number(cRes.headers.get("retry-after")) >= 1, "Missing Retry-After on contact 429");
        hitContactLimit = true;
      }
    }
    assert.ok(hitContactLimit, "Expected contact submission rate limit (429) after 5 rapid requests");
    pass("rateLimit.contactSubmissionThrottled");

    // 9. AuditLog verification & sanitization + immutability (no PATCH/DELETE endpoints)
    const auditAuth = await loginSession(siteUrl, isolatedEnv.ADMIN_EMAIL, isolatedEnv.ADMIN_PASSWORD);
    const auditRes = await jsonReq(siteUrl, "/api/admin/security/audit", { auth: auditAuth });
    assert.equal(auditRes.status, 200);
    const actions = new Set((auditRes.body.logs || []).map((l) => l.action));
    for (const expectedAction of [
      "AUTH_LOGIN_SUCCESS",
      "AUTH_LOGIN_FAILURE",
      "AUTH_RATE_LIMITED",
      "AUTH_CSRF_BLOCKED",
      "AUTH_LOGOUT",
      "SESSION_REVOKE",
      "SESSION_REVOKE_ALL",
    ]) {
      assert.ok(actions.has(expectedAction), `Expected audit event ${expectedAction}`);
    }
    const serializedAudit = JSON.stringify(auditRes.body);
    assert.equal(serializedAudit.includes(isolatedEnv.ADMIN_PASSWORD), false, "Plaintext password in AuditLog!");
    assert.equal(serializedAudit.includes(isolatedEnv.JWT_SECRET), false, "JWT_SECRET in AuditLog!");
    assert.equal(serializedAudit.includes(auditAuth.sessionToken), false, "JWT leaked in AuditLog!");
    assert.equal(serializedAudit.includes(auditAuth.csrfToken), false, "CSRF token leaked in AuditLog!");

    const delAuditRes = await jsonReq(siteUrl, "/api/admin/security/audit", {
      method: "DELETE",
      auth: auditAuth,
    });
    assert.equal(delAuditRes.status, 405, "Expected 405 immutable protection on AuditLog");
    pass("audit.sanitizedEventsAndImmutableRoute");
  } finally {
    serverProc.kill("SIGTERM");
    await delay(500);

    try {
      if (createdMsgIds.length > 0) {
        await prisma.message.deleteMany({ where: { id: { in: createdMsgIds } } });
      }
      await prisma.adminSession.deleteMany({ where: { createdAt: { gte: runStartedAt } } });
      await prisma.auditLog.deleteMany({ where: { createdAt: { gte: runStartedAt } } });
      await prisma.rateLimitBucket.deleteMany({});
      await prisma.admin.updateMany({
        data: { failedLoginCount: 0, lockedUntil: null, sessionVersion: 1 },
      });
    } finally {
      await prisma.$disconnect();
    }
  }

  const postflight = runPreflightCheck();
  assert.deepEqual(postflight.liveProbe.counts, preflight.liveProbe.counts, "Test DB counts drifted");

  console.log(
    JSON.stringify(
      {
        ok: true,
        summary: {
          passed: checks.length,
          failed: 0,
          skipped: 0,
        },
        checks,
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error("Phase 8C.2A security suite failed:", err);
  process.exit(1);
});
