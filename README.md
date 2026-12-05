# Ankit Yadav — Cinematic Portfolio & Protected CMS

**Live Production URL**: https://ankit-portfolio-sage.vercel.app

## Technology Stack
- **Framework**: Next.js 16 (App Router, Turbopack, Cache Components)
- **Language**: TypeScript, React 19
- **Database**: Neon PostgreSQL with Prisma ORM (`prisma/schema.prisma`)
- **Storage**: Private Vercel Blob Storage (authenticated & public proxy delivery)
- **3D & Motion**: Three.js (`@react-three/fiber`, `@react-three/drei`), GSAP, Framer Motion (`motion/react`)
- **Security**: `bcryptjs`, JWT (`jose`), AES-256-GCM TOTP 2FA (`otpauth`), CSRF double-submit + Origin checks, HMAC-SHA256 rate limiting & audit logging

## Architecture & Capabilities
- **Public Portfolio (`/`)**: Cinematic dark theme with 3D interactive hero & skill network, dynamic CMS-driven Profile, Homepage, Technical Arsenal, Projects, Education/Experience, Achievements (image & inline PDF previews), and Contact terminal.
- **Protected Admin Studio (`/admin/login`, `/admin/dashboard`)**:
  - 2FA (TOTP + single-use recovery codes) & scoped step-up reauthentication
  - Draft/Published CMS isolation with live diff preview and revision history
  - Project & Achievement editors with private Blob media uploads
  - Versioned Resume Studio with authenticated PDF preview and atomic active-version switching
  - Security Center (2FA, sessions, password policy, sanitized audit log)

## Local & Isolated Development
- **Local Dev**: `npm run dev` (requires `.env`)
- **Isolated Testing**: `npm run start:isolated` (uses `.env.test.local`, `portfolio-dev-testing` Neon branch, dedicated test Blob store, port `3199`, outgoing email disabled)
- **Typecheck**: `npx tsc --noEmit`

## Production Deployment & Media Conventions
- See [RELEASE_CHECKLIST.md](./RELEASE_CHECKLIST.md) for required environment variables, pending migrations, backup/rollback procedures, and smoke tests.
- **Allowed Private Blob Prefixes**: `projects/covers/`, `projects/gallery/`, `achievements/hackathons/`, `achievements/internships/`, `achievements/certifications/`, `resumes/`.
