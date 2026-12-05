# Production Release Checklist

## 1. Security Risk Register
- **Client IP Provenance (`src/lib/request-security.ts`)**: `getTrustedClientIpHash` trusts only `x-vercel-forwarded-for` and `x-real-ip` when `VERCEL === "1" || VERCEL_ENV` (fallback `"vercel-unknown"`), ignoring spoofable `X-Forwarded-For` and `cf-connecting-ip`.
- **Content Security Policy (`next.config.ts`)**: `APP_CSP` uses `script-src 'self' 'unsafe-inline'` for Next.js 16 static/Cache Components compatibility, paired with `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, and `frame-ancestors 'none'`. `grep` across `src/` confirmed zero `dangerouslySetInnerHTML`, `innerHTML`, `eval(`, or `new Function` XSS sinks.
- **Residual `unsafe-inline` Risk**: Weakens XSS defense-in-depth if an injection sink were introduced; nonce-based CSP requires dynamic per-request middleware incompatible with current static prerendering.

## 2. Remaining Dependency Advisory Assessments (`npm audit --omit=dev`)
- **0 critical**, **8 high** (3 unique advisories across 8 tree entries):
  - **GHSA-ggr8-5vv4-36mx** (`deepmerge-ts <8.0.0` via `prisma@6.19.3 -> @prisma/config`): CLI/migration tooling only; not in `.next/server` runtime. Upgrade path: `prisma@7.10.1` (breaking).
  - **GHSA-7589-6fvf-x4pw** (`effect <=3.22.0` via `prisma@6.19.3 -> @prisma/config`): CLI/migration tooling only; not in `.next/server` runtime. Upgrade path: `prisma@7.10.1` (breaking).
  - **GHSA-mrhx-c7xc-m3w5** (`zod <4.6.6` via `@vercel/blob@2.9.0 -> @vercel/oidc -> @vercel/cli-config`): OIDC CLI config helper only (app runtime uses `zod@4.6.7`). Upgrade path: `@vercel/blob@2.4.0` (breaking downgrade).

## 3. Production Environment Requirements
- `DATABASE_URL` (Neon production branch)
- `BLOB_READ_WRITE_TOKEN` (private Vercel Blob store)
- `JWT_SECRET` (32+ bytes)
- `TOTP_ENCRYPTION_KEY` (64-char hex / 32 bytes)
- `AUDIT_LOG_SALT` (16+ bytes)
- `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `NEXT_PUBLIC_SITE_URL`

## 4. Pending Database Migrations (4)
1. `20261204010000_add_auth_security_foundation`
2. `20261204023000_add_2fa_and_stepup_grants`
3. `20261204033000_add_protected_portfolio_cms`
4. `20261204050000_add_resume_versions`

## 5. Backup & Rollback Strategy
- Create a fresh Neon production branch snapshot immediately before `prisma migrate deploy`.
- **Rollback**: Restore the pre-deploy Neon branch snapshot and redeploy the previous Vercel build. Note: any post-backup production writes (e.g. contact messages) would be lost on full branch restore; export `Message` rows if needed before rollback.

## 6. Deployment & Initialization
1. Run `npx prisma migrate deploy` against production.
2. Run `npx tsx scripts/migrate-static-cms.ts` (idempotent CMS baseline seed).
3. Deploy application to Vercel.
4. Sign in at `/admin/login`, enroll 2FA in Security Center, and store recovery codes offline.

## 7. Post-Deployment Smoke Tests
- Verify `/`, `/api/cms`, `/api/resume` (active PDF unchanged), `/admin/dashboard` (MFA-gated), and `/api/contact`.
