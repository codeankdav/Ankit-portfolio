import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";

export interface MaskedFingerprint {
  present: boolean;
  sha256Prefix: string | null;
  hostPrefix: string | null;
  hostSuffix: string | null;
  databaseName: string | null;
  storeIdPrefix: string | null;
}

export interface TestIsolationCheckResult {
  ok: boolean;
  envFilePath: string;
  envFileExists: boolean;
  errors: string[];
  warnings: string[];
  productionFingerprint: {
    db: MaskedFingerprint;
    blob: MaskedFingerprint;
  };
  testFingerprint: {
    db: MaskedFingerprint;
    blob: MaskedFingerprint;
  };
  sanitizedConfig: {
    port: number;
    siteUrl: string;
    testMode: string;
    expectedBranch: string;
    emailDisabled: boolean;
    mutationsAllowed: boolean;
    totpKeyValid32Bytes: boolean;
    auditSaltConfigured: boolean;
  };
  runtimeEnv: NodeJS.ProcessEnv;
}

const DEFAULT_TEST_ENV_FILE = ".env.test.local";
const DEFAULT_TEST_PORT = 3199;

function sha256Prefix(value: string | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  return crypto.createHash("sha256").update(trimmed).digest("hex").slice(0, 12);
}

function parseBlobStoreId(token: string | undefined): string | null {
  const trimmed = token?.trim();
  if (!trimmed) return null;
  const parts = trimmed.split("_");
  if (parts.length >= 5 && parts[0] === "vercel" && parts[1] === "blob") {
    return parts[3].toLowerCase();
  }
  return null;
}

function fingerprintDatabaseUrl(urlRaw: string | undefined): MaskedFingerprint {
  const trimmed = urlRaw?.trim();
  if (!trimmed) {
    return {
      present: false,
      sha256Prefix: null,
      hostPrefix: null,
      hostSuffix: null,
      databaseName: null,
      storeIdPrefix: null,
    };
  }

  let hostPrefix: string | null = null;
  let hostSuffix: string | null = null;
  let databaseName: string | null = null;
  try {
    const parsed = new URL(trimmed);
    const segments = parsed.hostname.split(".");
    hostPrefix = segments[0] ? `${segments[0].slice(0, 8)}...` : null;
    hostSuffix = segments.length > 1 ? segments.slice(1).join(".") : null;
    databaseName = parsed.pathname.replace(/^\/+/, "") || null;
  } catch {
    // Keep masked host fields null when URL is malformed
  }

  return {
    present: true,
    sha256Prefix: sha256Prefix(trimmed),
    hostPrefix,
    hostSuffix,
    databaseName,
    storeIdPrefix: null,
  };
}

function fingerprintBlobToken(tokenRaw: string | undefined): MaskedFingerprint {
  const trimmed = tokenRaw?.trim();
  if (!trimmed) {
    return {
      present: false,
      sha256Prefix: null,
      hostPrefix: null,
      hostSuffix: null,
      databaseName: null,
      storeIdPrefix: null,
    };
  }

  const storeId = parseBlobStoreId(trimmed);
  return {
    present: true,
    sha256Prefix: sha256Prefix(trimmed),
    hostPrefix: null,
    hostSuffix: null,
    databaseName: null,
    storeIdPrefix: storeId ? `${storeId.slice(0, 6)}...` : null,
  };
}

function readEnvFileSafe(filePath: string): Record<string, string> {
  if (!fs.existsSync(filePath)) return {};
  return dotenv.parse(fs.readFileSync(filePath, "utf8"));
}

function isPlaceholderValue(value: string | undefined): boolean {
  if (!value) return true;
  const lower = value.trim().toLowerCase();
  return (
    !lower ||
    lower.includes("replace-with-") ||
    lower.includes("ep-test-branch-host") ||
    lower.includes("teststoreid_secret")
  );
}

/**
 * Loads `.env.test.local` (without falling back to `.env` for DB/Blob/Resend secrets)
 * and enforces hard fail-closed isolation checks against production `.env`.
 */
export function evaluateTestEnvironment(opts?: {
  projectRoot?: string;
  requireMutations?: boolean;
}): TestIsolationCheckResult {
  const projectRoot = opts?.projectRoot || process.cwd();
  const requireMutations = Boolean(opts?.requireMutations);

  const requestedEnvRel = process.env.PORTFOLIO_TEST_ENV_FILE || DEFAULT_TEST_ENV_FILE;
  const envFilePath = path.resolve(projectRoot, requestedEnvRel);
  const envFileExists = fs.existsSync(envFilePath);

  const prodEnvPath = path.resolve(projectRoot, ".env");
  const prodEnv = readEnvFileSafe(prodEnvPath);
  const fileTestEnv = readEnvFileSafe(envFilePath);

  // Explicit env vars starting with PORTFOLIO_ or TEST_ can override for CI/subprocess runs,
  // while DATABASE_URL / BLOB_READ_WRITE_TOKEN come strictly from fileTestEnv (not `.env` fallback).
  const candidateDbUrl =
    process.env.TEST_DATABASE_URL?.trim() || fileTestEnv.DATABASE_URL?.trim() || "";
  const candidateBlobToken =
    process.env.TEST_BLOB_READ_WRITE_TOKEN?.trim() ||
    fileTestEnv.BLOB_READ_WRITE_TOKEN?.trim() ||
    "";

  const portRaw = process.env.TEST_PORT || fileTestEnv.PORT || String(DEFAULT_TEST_PORT);
  const port = Number(portRaw);
  const siteUrl =
    process.env.TEST_NEXT_PUBLIC_SITE_URL?.trim() ||
    fileTestEnv.NEXT_PUBLIC_SITE_URL?.trim() ||
    `http://127.0.0.1:${Number.isFinite(port) ? port : DEFAULT_TEST_PORT}`;

  const testMode = (fileTestEnv.PORTFOLIO_TEST_MODE || "").trim();
  const expectedBranch = (
    fileTestEnv.PORTFOLIO_EXPECTED_NEON_BRANCH || "portfolio-dev-testing"
  ).trim();
  const mutationsAllowed =
    (fileTestEnv.PORTFOLIO_ALLOW_TEST_MUTATIONS || "").trim() === "1";

  const allowLiveEmail = process.env.PORTFOLIO_ALLOW_LIVE_EMAIL === "1";
  const effectiveResendKey = allowLiveEmail ? fileTestEnv.RESEND_API_KEY || "" : "";
  const effectiveContactEmail = allowLiveEmail ? fileTestEnv.CONTACT_EMAIL || "" : "";

  const errors: string[] = [];
  const warnings: string[] = [];

  if (!envFileExists && !process.env.TEST_DATABASE_URL) {
    errors.push(
      `Missing isolated test env file at ${requestedEnvRel}. Copy .env.test.example to ${DEFAULT_TEST_ENV_FILE} and populate isolated credentials.`
    );
  }

  if (testMode !== "isolated") {
    errors.push(
      `PORTFOLIO_TEST_MODE must be set to "isolated" inside ${requestedEnvRel}.`
    );
  }

  if (!Number.isInteger(port) || port < 1024 || port > 65535 || port === 3000) {
    errors.push(
      `Test server PORT (${portRaw}) must be a valid non-3000 port (recommended: 3199).`
    );
  }

  // Database URL isolation verification
  const prodDbUrl = (prodEnv.DATABASE_URL || "").trim();
  if (!candidateDbUrl || isPlaceholderValue(candidateDbUrl)) {
    errors.push("Test DATABASE_URL is missing or still contains template placeholder text.");
  } else {
    let parsedTestDb: URL | null = null;
    try {
      parsedTestDb = new URL(candidateDbUrl);
      if (parsedTestDb.protocol !== "postgresql:" && parsedTestDb.protocol !== "postgres:") {
        errors.push("Test DATABASE_URL must use postgresql:// or postgres:// protocol.");
      }
    } catch {
      errors.push("Test DATABASE_URL is not a valid connection URL.");
    }

    if (prodDbUrl) {
      let parsedProdDb: URL | null = null;
      try {
        parsedProdDb = new URL(prodDbUrl);
      } catch {
        parsedProdDb = null;
      }

      if (candidateDbUrl === prodDbUrl) {
        errors.push("SAFETY BLOCK: Test DATABASE_URL is identical to production .env DATABASE_URL.");
      } else if (
        parsedTestDb &&
        parsedProdDb &&
        parsedTestDb.hostname.toLowerCase() === parsedProdDb.hostname.toLowerCase()
      ) {
        errors.push(
          "SAFETY BLOCK: Test DATABASE_URL uses the same database endpoint hostname as production .env."
        );
      }
    }
  }

  // Blob token isolation verification
  const prodBlobToken = (prodEnv.BLOB_READ_WRITE_TOKEN || "").trim();
  const testStoreId = parseBlobStoreId(candidateBlobToken);
  const prodStoreId = parseBlobStoreId(prodBlobToken);

  if (!candidateBlobToken || isPlaceholderValue(candidateBlobToken)) {
    errors.push(
      "Test BLOB_READ_WRITE_TOKEN is missing or still contains template placeholder text (an independent private test Blob store is required)."
    );
  } else if (!testStoreId) {
    errors.push(
      "Test BLOB_READ_WRITE_TOKEN does not match the expected vercel_blob_rw_<storeId>_... format."
    );
  } else if (
    (prodBlobToken && candidateBlobToken === prodBlobToken) ||
    (prodStoreId && testStoreId === prodStoreId)
  ) {
    errors.push(
      "SAFETY BLOCK: Test BLOB_READ_WRITE_TOKEN points to the same Vercel Blob store as production .env."
    );
  }

  // Auth & security key sanity checks
  const adminEmail = (fileTestEnv.ADMIN_EMAIL || "").trim();
  const adminPassword = fileTestEnv.ADMIN_PASSWORD || "";
  const jwtSecret = (fileTestEnv.JWT_SECRET || "").trim();
  const totpKey = (
    process.env.TEST_TOTP_ENCRYPTION_KEY?.trim() ||
    fileTestEnv.TOTP_ENCRYPTION_KEY?.trim() ||
    ""
  );
  const auditSalt = (
    process.env.TEST_AUDIT_LOG_SALT?.trim() ||
    fileTestEnv.AUDIT_LOG_SALT?.trim() ||
    ""
  );

  if (!adminEmail || !adminPassword || isPlaceholderValue(adminPassword)) {
    errors.push("ADMIN_EMAIL and a non-placeholder ADMIN_PASSWORD are required in test env.");
  }
  if (!jwtSecret || isPlaceholderValue(jwtSecret) || jwtSecret.length < 32) {
    errors.push("JWT_SECRET in test env must be at least 32 characters and non-placeholder.");
  }
  if (prodEnv.JWT_SECRET && jwtSecret && jwtSecret === prodEnv.JWT_SECRET.trim()) {
    warnings.push("Test JWT_SECRET matches production .env; recommend setting a distinct test JWT_SECRET.");
  }

  const isHex64 = /^[0-9a-fA-F]{64}$/.test(totpKey);
  const totpDecodedBytes = isHex64 ? Buffer.from(totpKey, "hex").byteLength === 32 : false;
  if (!totpKey || !isHex64 || !totpDecodedBytes) {
    errors.push(
      "TOTP_ENCRYPTION_KEY in test env must be a 64-character hex string decoding to exactly 32 bytes."
    );
  } else if (
    prodEnv.TOTP_ENCRYPTION_KEY &&
    totpKey.toLowerCase() === prodEnv.TOTP_ENCRYPTION_KEY.trim().toLowerCase()
  ) {
    errors.push("SAFETY BLOCK: Test TOTP_ENCRYPTION_KEY matches production .env.");
  }

  if (!auditSalt || isPlaceholderValue(auditSalt) || auditSalt.length < 16) {
    errors.push("AUDIT_LOG_SALT in test env must be at least 16 characters and non-placeholder.");
  } else if (prodEnv.AUDIT_LOG_SALT && auditSalt === prodEnv.AUDIT_LOG_SALT.trim()) {
    errors.push("SAFETY BLOCK: Test AUDIT_LOG_SALT matches production .env.");
  }

  if (requireMutations && !mutationsAllowed) {
    errors.push(
      "PORTFOLIO_ALLOW_TEST_MUTATIONS=\"1\" is required before executing live integration mutations."
    );
  }

  if (!allowLiveEmail && (fileTestEnv.RESEND_API_KEY || fileTestEnv.CONTACT_EMAIL)) {
    warnings.push(
      "RESEND_API_KEY / CONTACT_EMAIL set in test file are overridden to empty strings while PORTFOLIO_ALLOW_LIVE_EMAIL != 1."
    );
  }

  // Build explicit process env overrides so neither Prisma nor Next.js falls back to `.env`.
  const sanitizedEnv: NodeJS.ProcessEnv = {
    NODE_ENV: "production",
  };
  for (const [k, v] of Object.entries(process.env)) {
    if (
      typeof v === "string" &&
      k !== "NODE_ENV" &&
      k !== "DATABASE_URL" &&
      k !== "BLOB_READ_WRITE_TOKEN" &&
      k !== "RESEND_API_KEY" &&
      k !== "CONTACT_EMAIL" &&
      k !== "TOTP_ENCRYPTION_KEY" &&
      k !== "AUDIT_LOG_SALT"
    ) {
      sanitizedEnv[k] = v;
    }
  }

  Object.assign(sanitizedEnv, {
    DATABASE_URL: candidateDbUrl,
    BLOB_READ_WRITE_TOKEN: candidateBlobToken,
    ADMIN_EMAIL: adminEmail,
    ADMIN_PASSWORD: adminPassword,
    JWT_SECRET: jwtSecret,
    TOTP_ENCRYPTION_KEY: totpKey,
    AUDIT_LOG_SALT: auditSalt,
    RESEND_API_KEY: effectiveResendKey,
    CONTACT_EMAIL: effectiveContactEmail,
    PORT: String(Number.isFinite(port) ? port : DEFAULT_TEST_PORT),
    NEXT_PUBLIC_SITE_URL: siteUrl,
    PORTFOLIO_TEST_MODE: "isolated",
    PORTFOLIO_EXPECTED_NEON_BRANCH: expectedBranch,
    PORTFOLIO_DISABLE_EMAIL: allowLiveEmail ? "0" : "1",
  });

  return {
    ok: errors.length === 0,
    envFilePath,
    envFileExists,
    errors,
    warnings,
    productionFingerprint: {
      db: fingerprintDatabaseUrl(prodDbUrl),
      blob: fingerprintBlobToken(prodBlobToken),
    },
    testFingerprint: {
      db: fingerprintDatabaseUrl(candidateDbUrl),
      blob: fingerprintBlobToken(candidateBlobToken),
    },
    sanitizedConfig: {
      port: Number.isFinite(port) ? port : DEFAULT_TEST_PORT,
      siteUrl,
      testMode,
      expectedBranch,
      emailDisabled: !effectiveResendKey && !effectiveContactEmail,
      mutationsAllowed,
      totpKeyValid32Bytes: totpDecodedBytes,
      auditSaltConfigured: Boolean(auditSalt && auditSalt.length >= 16),
    },
    runtimeEnv: sanitizedEnv,
  };
}
