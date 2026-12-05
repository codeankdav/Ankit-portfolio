import crypto from "node:crypto";

export class CsrfError extends Error {
  readonly status = 403;
  readonly code = "CSRF_VALIDATION_FAILED";

  constructor(message = "Cross-site or forged request blocked.") {
    super(message);
    this.name = "CsrfError";
  }
}

export function isCsrfError(error: unknown): error is CsrfError {
  return error instanceof CsrfError;
}

function getSecurityHmacKey(): string {
  const salt = process.env.AUDIT_LOG_SALT?.trim();
  if (salt && salt.length >= 16) return salt;
  const jwt = process.env.JWT_SECRET?.trim();
  if (jwt && jwt.length >= 32) return jwt;
  return "dev-ephemeral-hmac-fallback-key";
}

/**
 * Extracts a trusted platform-provided client IP when available without relying on
 * arbitrary user-spoofable X-Forwarded-For chains, and returns an HMAC-SHA256 digest.
 */
export function getTrustedClientIpHash(request?: Request | null): string | null {
  if (!request) return null;

  let rawIp = "";
  if (process.env.VERCEL === "1" || process.env.VERCEL_ENV) {
    const vercelForwarded = request.headers.get("x-vercel-forwarded-for");
    const realIp = request.headers.get("x-real-ip");
    rawIp =
      (vercelForwarded?.split(",").pop()?.trim()) ||
      realIp?.trim() ||
      "vercel-unknown";
  } else {
    // Outside managed Vercel proxy, avoid trusting client-supplied X-Forwarded-For headers;
    // accept explicit platform-bound x-real-ip only if configured by reverse proxy, else bind to "local".
    rawIp = request.headers.get("x-real-ip")?.trim() || "local";
  }

  if (!rawIp) rawIp = "unknown";

  return crypto
    .createHmac("sha256", getSecurityHmacKey())
    .update(`portfolio:ip:v1:${rawIp}`)
    .digest("hex")
    .slice(0, 24);
}

export function summarizeUserAgent(request?: Request | null): string | null {
  const ua = request?.headers.get("user-agent")?.trim();
  if (!ua) return null;
  return ua.replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 140) || null;
}

function addLoopbackAliases(origins: Set<string>, originStr: string): void {
  try {
    const parsed = new URL(originStr);
    origins.add(parsed.origin);
    const portSuffix = parsed.port ? `:${parsed.port}` : "";
    if (parsed.hostname === "127.0.0.1") {
      origins.add(`${parsed.protocol}//localhost${portSuffix}`);
    } else if (parsed.hostname === "localhost") {
      origins.add(`${parsed.protocol}//127.0.0.1${portSuffix}`);
    }
  } catch {
    // Skip invalid URL entries
  }
}

/**
 * Returns explicitly configured trusted origins only.
 * Never trusts arbitrary client-supplied Host or X-Forwarded-Host headers.
 */
export function getTrustedSiteOrigins(): Set<string> {
  const origins = new Set<string>();

  const configuredSiteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configuredSiteUrl) {
    addLoopbackAliases(origins, configuredSiteUrl);
  } else {
    const port = process.env.PORT?.trim();
    const localPort = port && /^\d+$/.test(port) ? port : "3000";
    addLoopbackAliases(origins, `http://127.0.0.1:${localPort}`);
  }

  const extraOrigins = process.env.TRUSTED_ORIGINS?.trim();
  if (extraOrigins) {
    for (const candidate of extraOrigins.split(",")) {
      const cleaned = candidate.trim();
      if (cleaned) addLoopbackAliases(origins, cleaned);
    }
  }

  const vercelUrls = [
    process.env.VERCEL_URL,
    process.env.VERCEL_BRANCH_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
  ];
  for (const host of vercelUrls) {
    const trimmed = host?.trim();
    if (trimmed) {
      addLoopbackAliases(origins, `https://${trimmed.replace(/^https?:\/\//i, "")}`);
    }
  }

  return origins;
}

/**
 * Validates Fetch Metadata (Sec-Fetch-Site) and Origin / Referer headers against
 * explicitly configured trusted origins.
 */
export function assertSameOriginRequest(request: Request): void {
  const fetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (fetchSite === "cross-site") {
    throw new CsrfError("Cross-site state-changing requests are rejected.");
  }

  const trustedOrigins = getTrustedSiteOrigins();
  const originHeader = request.headers.get("origin")?.trim();

  if (originHeader) {
    let parsedOrigin: string;
    try {
      parsedOrigin = new URL(originHeader).origin;
    } catch {
      throw new CsrfError("Malformed request Origin header.");
    }

    if (!trustedOrigins.has(parsedOrigin)) {
      throw new CsrfError("Request Origin does not match trusted portfolio origins.");
    }
    return;
  }

  const refererHeader = request.headers.get("referer")?.trim();
  if (refererHeader) {
    let parsedRefererOrigin: string;
    try {
      parsedRefererOrigin = new URL(refererHeader).origin;
    } catch {
      throw new CsrfError("Malformed request Referer header.");
    }

    if (!trustedOrigins.has(parsedRefererOrigin)) {
      throw new CsrfError("Request Referer does not match trusted portfolio origins.");
    }
  }
}
