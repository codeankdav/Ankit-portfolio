import { Prisma } from "@prisma/client";
import { unstable_rethrow } from "next/navigation";
import { NextResponse } from "next/server";
import type { z } from "zod";
import { recordAuditEvent } from "@/lib/audit";
import {
  handleAdminSecurityError,
  type AuthenticatedAdminSession,
} from "@/lib/auth";
import {
  MAX_SKILLS_PER_CATEGORY,
  MAX_TOTAL_SKILLS,
  PROTECTED_IDENTITY,
  assertNoProtectedOrReservedFields,
  isProtectedIdentityError,
} from "@/lib/cms-identity";
import {
  cmsProfileContentSchema,
  cmsSiteSettingsContentSchema,
  educationCollectionSnapshotSchema,
  experienceCollectionSnapshotSchema,
  skillsCollectionSnapshotSchema,
  type CmsProfileContent,
  type CmsSiteSettingsContent,
  type EducationCollectionSnapshot,
  type ExperienceCollectionSnapshot,
  type SkillsCollectionSnapshot,
} from "@/lib/cms-validators";
import { db, withDbRetry } from "@/lib/db";
import { StorageConfigError, StorageValidationError } from "@/lib/storage";

export { MAX_SKILLS_PER_CATEGORY, MAX_TOTAL_SKILLS };

export class VersionConflictError extends Error {
  readonly status = 409;
  readonly code = "VERSION_CONFLICT";

  constructor(message = "Content has been modified since you loaded it. Refresh and try again.") {
    super(message);
    this.name = "VersionConflictError";
  }
}

export class CmsValidationError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, code = "CMS_VALIDATION_ERROR", status = 400) {
    super(message);
    this.name = "CmsValidationError";
    this.code = code;
    this.status = status;
  }
}

export const STATIC_PROFILE_DEFAULTS: CmsProfileContent = {
  designation: "Full Stack Developer",
  aboutSubtitle: "A little introduction to the person behind the projects.",
  manifestoIntro:
    "I'm a Full Stack Developer passionate about designing and developing meaningful digital experiences.",
  biography:
    "I build modern, scalable and intelligent digital experiences by combining frontend creativity with backend engineering.",
  location: "India",
  focusArea: "FULL-STACK SYSTEMS",
  availabilityStatus: "OPEN FOR SELECT COLLABORATIONS",
  availableForWork: true,
  pillars: [
    {
      tag: "CAPABILITY",
      title: "Development",
      text: "Building modern frontend and backend applications.",
    },
    {
      tag: "DIRECTION",
      title: "Innovation",
      text: "Exploring AI-powered products and emerging technologies.",
    },
    {
      tag: "DISCIPLINE",
      title: "Learning",
      text: "Continuously improving engineering and problem-solving skills.",
    },
  ],
  profilePhotoRef: null,

  heroRoleTag: "CREATIVE DEVELOPER · DIGITAL BUILDER",
  heroHeadlineLine1: "I DON'T JUST BUILD WEBSITES.",
  heroHeadlineLine2: "I BUILD EXPERIENCES.",
  heroIntro:
    "transforming ideas into interactive digital experiences through code, design and technology.",
  heroCtaLabel: "Explore My Work",
  heroCtaHref: "#projects",
  heroBadgeText: "ARCHITECTURE · INTERACTION · MOTION",

  publicEmail: null,
  githubUrl: "https://github.com/codeankdav",
  githubHandle: "@codeankdav",
  linkedinUrl: null,
  extraSocialLinks: [],
  contactDescription:
    "Architecting high-craft web applications, intelligent systems and expressive 3D interactive experiences.",
};

export const STATIC_SITE_SETTINGS_DEFAULTS: CmsSiteSettingsContent = {
  seoTitle: "Ankit Yadav | Full Stack Developer",
  seoDescription:
    "Ankit Yadav is a Full Stack Developer building interactive, scalable, and modern web applications with React, Next.js, Python, and cloud technologies.",
  ogTitle: "Ankit Yadav | Full Stack Developer",
  ogDescription:
    "Ankit Yadav is a Full Stack Developer building interactive, scalable, and modern web applications with React, Next.js, Python, and cloud technologies.",
  themePreset: "cinematic-dark",
  accentPreset: "electric-cyan",
  showAbout: true,
  showSkills: true,
  showProjects: true,
  showExperience: true,
  showAchievements: true,
};

export const STATIC_ARSENAL_SEED = [
  {
    layerKey: "languages",
    label: "Programming Languages",
    shortLabel: "LANGUAGES",
    iconKey: "cpu",
    accentHex: "#60a5fa",
    displayOrder: 0,
    items: [
      { name: "JavaScript", iconKey: "JavaScript", featured: true, displayOrder: 0 },
      { name: "Python", iconKey: "Python", featured: true, displayOrder: 1 },
      { name: "Java", iconKey: "Java", featured: false, displayOrder: 2 },
    ],
  },
  {
    layerKey: "frontend",
    label: "Frontend",
    shortLabel: "FRONTEND",
    iconKey: "monitor",
    accentHex: "#76d9ff",
    displayOrder: 1,
    items: [
      { name: "HTML5", iconKey: "HTML5", featured: false, displayOrder: 0 },
      { name: "CSS3", iconKey: "CSS3", featured: false, displayOrder: 1 },
      { name: "Tailwind CSS", iconKey: "Tailwind CSS", featured: false, displayOrder: 2 },
      { name: "React", iconKey: "React", featured: true, displayOrder: 3 },
      { name: "Next.js", iconKey: "Next.js", featured: true, displayOrder: 4 },
    ],
  },
  {
    layerKey: "backend",
    label: "Backend",
    shortLabel: "BACKEND",
    iconKey: "server",
    accentHex: "#38bdf8",
    displayOrder: 2,
    items: [
      { name: "FastAPI", iconKey: "FastAPI", featured: true, displayOrder: 0 },
      { name: "Node.js", iconKey: "Node.js", featured: false, displayOrder: 1 },
      { name: "REST APIs", iconKey: "REST APIs", featured: false, displayOrder: 2 },
    ],
  },
  {
    layerKey: "databases",
    label: "Databases",
    shortLabel: "DATABASES",
    iconKey: "database",
    accentHex: "#818cf8",
    displayOrder: 3,
    items: [
      { name: "PostgreSQL", iconKey: "PostgreSQL", featured: true, displayOrder: 0 },
      { name: "MySQL", iconKey: "MySQL", featured: false, displayOrder: 1 },
      { name: "MongoDB", iconKey: "MongoDB", featured: false, displayOrder: 2 },
    ],
  },
  {
    layerKey: "cloud",
    label: "Cloud & DevOps",
    shortLabel: "CLOUD & DEVOPS",
    iconKey: "cloud",
    accentHex: "#93c5fd",
    displayOrder: 4,
    items: [{ name: "AWS", iconKey: "AWS", featured: true, displayOrder: 0 }],
  },
  {
    layerKey: "tools",
    label: "Developer Tools",
    shortLabel: "DEV TOOLS",
    iconKey: "terminal",
    accentHex: "#cbd5e1",
    displayOrder: 5,
    items: [
      { name: "Git", iconKey: "Git", featured: false, displayOrder: 0 },
      { name: "GitHub", iconKey: "GitHub", featured: true, displayOrder: 1 },
      { name: "VS Code", iconKey: "VS Code", featured: false, displayOrder: 2 },
      { name: "Postman", iconKey: "Postman", featured: false, displayOrder: 3 },
    ],
  },
] as const;

export const STATIC_EDUCATION_SEED = [
  {
    institution: "Galgotias College of Engineering and Technology",
    degree: "B.Tech in Computer Science & Engineering",
    fieldOfStudy: "Computer Science & Engineering",
    period: "2023 – Present",
    isCurrent: true,
    description:
      "Academic foundation in computer science, programming, databases and software development.",
    focusAreas: ["Computer Science", "DBMS & SQL", "Software Engineering"],
    displayOrder: 0,
  },
] as const;

export async function parseValidatedCmsBody<T>(
  request: Request,
  schema: z.ZodType<T>,
  ctx: {
    session: AuthenticatedAdminSession;
    allowSkillNameField?: boolean;
    allowExperienceRoleField?: boolean;
  }
): Promise<T> {
  const raw = await request.json().catch(() => {
    throw new CmsValidationError("Invalid JSON request body.", "INVALID_JSON", 400);
  });

  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new CmsValidationError("Request body must be a JSON object.", "INVALID_BODY", 400);
  }

  try {
    assertNoProtectedOrReservedFields(raw, {
      allowSkillNameField: ctx.allowSkillNameField,
      allowExperienceRoleField: ctx.allowExperienceRoleField,
    });
  } catch (err) {
    if (isProtectedIdentityError(err)) {
      await recordAuditEvent({
        adminId: ctx.session.adminId,
        action: "CMS_PROTECTED_FIELD_BLOCKED",
        resourceType: "CmsPayload",
        summary: `Blocked attempt to modify protected or reserved CMS field (${err.rejectedField}).`,
        metadata: { rejectedField: err.rejectedField },
        request,
        success: false,
      });
    }
    throw err;
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const code =
      first?.code === "unrecognized_keys" ? "UNKNOWN_FIELD_REJECTED" : "CMS_VALIDATION_ERROR";
    throw new CmsValidationError(
      first?.message || "CMS validation failed.",
      code,
      400
    );
  }

  return parsed.data;
}

export function handleCmsApiError(error: unknown): NextResponse {
  unstable_rethrow(error);

  const secErr = handleAdminSecurityError(error);
  if (secErr) return secErr;

  if (isProtectedIdentityError(error)) {
    return NextResponse.json(
      { error: error.message, code: error.code, field: error.rejectedField },
      { status: error.status }
    );
  }

  if (error instanceof VersionConflictError) {
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: error.status }
    );
  }

  if (error instanceof CmsValidationError) {
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: error.status }
    );
  }

  if (error instanceof StorageValidationError) {
    return NextResponse.json(
      { error: error.message, code: "STORAGE_VALIDATION_ERROR" },
      { status: error.status }
    );
  }

  if (error instanceof StorageConfigError) {
    return NextResponse.json(
      { error: error.message, code: "STORAGE_UNCONFIGURED" },
      { status: error.status }
    );
  }

  if (error && typeof error === "object" && "code" in error) {
    const pCode = (error as { code?: string }).code;
    if (pCode === "P2002") {
      return NextResponse.json(
        { error: "A record with this unique identifier already exists.", code: "UNIQUE_CONFLICT" },
        { status: 409 }
      );
    }
    if (pCode === "P2025") {
      return NextResponse.json(
        { error: "Requested record was not found.", code: "NOT_FOUND" },
        { status: 404 }
      );
    }
  }

  console.error("CMS API unexpected error:", error);
  return NextResponse.json(
    { error: "Unable to process CMS request." },
    { status: 500 }
  );
}

export async function recordPortfolioRevisionTx(
  tx: Prisma.TransactionClient,
  params: {
    entityType:
      | "PROFILE"
      | "SETTINGS"
      | "SKILLS"
      | "SKILL_CATEGORY"
      | "SKILL_ITEM"
      | "EDUCATION"
      | "EXPERIENCE"
      | "FULL_SNAPSHOT";
    entityId: string;
    changeType: "DRAFT_SAVED" | "PUBLISHED" | "UNPUBLISHED" | "RESTORED" | "MIGRATION";
    summary: string;
    snapshotJson: Prisma.InputJsonValue;
    createdById?: string | null;
  }
) {
  const latest = await tx.portfolioRevision.findFirst({
    where: { entityType: params.entityType, entityId: params.entityId },
    orderBy: { revisionNumber: "desc" },
    select: { revisionNumber: true },
  });

  const nextNum = (latest?.revisionNumber ?? 0) + 1;

  return tx.portfolioRevision.create({
    data: {
      entityType: params.entityType,
      entityId: params.entityId,
      revisionNumber: nextNum,
      changeType: params.changeType,
      summary: params.summary.slice(0, 240),
      snapshotJson: params.snapshotJson,
      createdById: params.createdById ?? null,
    },
    select: {
      id: true,
      entityType: true,
      entityId: true,
      revisionNumber: true,
      changeType: true,
      summary: true,
      createdAt: true,
    },
  });
}

function parseProfileJsonSafe(raw: unknown): CmsProfileContent {
  const res = cmsProfileContentSchema.safeParse(raw);
  return res.success ? res.data : STATIC_PROFILE_DEFAULTS;
}

function parseSettingsJsonSafe(raw: unknown): CmsSiteSettingsContent {
  const res = cmsSiteSettingsContentSchema.safeParse(raw);
  return res.success ? res.data : STATIC_SITE_SETTINGS_DEFAULTS;
}

export function buildPublicProfileDto(
  profile: {
    publishedJson: unknown;
    publishedVersion: number;
    isPublished: boolean;
    publishedAt: Date | null;
  } | null
) {
  if (!profile || !profile.isPublished || !profile.publishedJson) {
    return null;
  }

  const parsed = cmsProfileContentSchema.safeParse(profile.publishedJson);
  if (!parsed.success) return null;

  const { profilePhotoRef, ...safeContent } = parsed.data;
  return {
    protectedIdentity: PROTECTED_IDENTITY,
    publishedVersion: profile.publishedVersion,
    publishedAt: profile.publishedAt?.toISOString() ?? null,
    ...safeContent,
    hasProfilePhoto: Boolean(profilePhotoRef),
    profilePhotoUrl: profilePhotoRef
      ? `/api/cms/profile/photo?v=${profile.publishedVersion}`
      : null,
  };
}

export function buildPublicSettingsDto(
  settings: {
    publishedJson: unknown;
    publishedVersion: number;
    isPublished: boolean;
    publishedAt: Date | null;
  } | null
) {
  if (!settings || !settings.isPublished || !settings.publishedJson) {
    return null;
  }

  const parsed = cmsSiteSettingsContentSchema.safeParse(settings.publishedJson);
  if (!parsed.success) return null;

  return {
    publishedVersion: settings.publishedVersion,
    publishedAt: settings.publishedAt?.toISOString() ?? null,
    ...parsed.data,
  };
}

export function buildAdminProfileDto(profile: {
  id: string;
  draftJson: unknown;
  publishedJson: unknown;
  draftVersion: number;
  publishedVersion: number;
  isPublished: boolean;
  publishedAt: Date | null;
  updatedAt: Date;
}) {
  const draft = parseProfileJsonSafe(profile.draftJson);
  const published = profile.isPublished && profile.publishedJson
    ? parseProfileJsonSafe(profile.publishedJson)
    : null;

  const sanitizedPublished = published
    ? {
        ...(() => {
          const { profilePhotoRef: _omittedPhotoRef, ...rest } = published;
          void _omittedPhotoRef;
          return rest;
        })(),
        hasProfilePhoto: Boolean(published.profilePhotoRef),
        profilePhotoUrl: published.profilePhotoRef
          ? `/api/cms/profile/photo?v=${profile.publishedVersion}`
          : null,
      }
    : null;

  return {
    id: profile.id,
    protectedIdentity: PROTECTED_IDENTITY,
    draftVersion: profile.draftVersion,
    publishedVersion: profile.publishedVersion,
    isPublished: profile.isPublished,
    hasUnpublishedChanges:
      !profile.isPublished || JSON.stringify(draft) !== JSON.stringify(published),
    publishedAt: profile.publishedAt?.toISOString() ?? null,
    updatedAt: profile.updatedAt.toISOString(),
    draft: {
      ...draft,
      profilePhotoPreviewUrl: draft.profilePhotoRef
        ? `/api/admin/upload?asset=${encodeURIComponent(draft.profilePhotoRef)}`
        : null,
    },
    published: sanitizedPublished,
  };
}

export function buildAdminSettingsDto(settings: {
  id: string;
  draftJson: unknown;
  publishedJson: unknown;
  draftVersion: number;
  publishedVersion: number;
  isPublished: boolean;
  publishedAt: Date | null;
  updatedAt: Date;
}) {
  const draft = parseSettingsJsonSafe(settings.draftJson);
  const published = settings.isPublished && settings.publishedJson
    ? parseSettingsJsonSafe(settings.publishedJson)
    : null;

  return {
    id: settings.id,
    draftVersion: settings.draftVersion,
    publishedVersion: settings.publishedVersion,
    isPublished: settings.isPublished,
    hasUnpublishedChanges:
      !settings.isPublished || JSON.stringify(draft) !== JSON.stringify(published),
    publishedAt: settings.publishedAt?.toISOString() ?? null,
    updatedAt: settings.updatedAt.toISOString(),
    draft,
    published,
  };
}

export type PublicCmsReadStatus =
  | "published"
  | "draft_only"
  | "uninitialized"
  | "unavailable";

export interface PublicCmsPayload {
  status: PublicCmsReadStatus;
  protectedIdentity: typeof PROTECTED_IDENTITY;
  profile: ReturnType<typeof buildPublicProfileDto>;
  settings: ReturnType<typeof buildPublicSettingsDto>;
  skills: Array<{
    id: string;
    layerKey: string;
    label: string;
    shortLabel: string;
    iconKey: string;
    accentHex: string;
    displayOrder: number;
    items: Array<{
      id: string;
      name: string;
      iconKey: string;
      featured: boolean;
      displayOrder: number;
    }>;
  }>;
  education: Array<{
    id: string;
    institution: string;
    degree: string;
    fieldOfStudy: string | null;
    period: string;
    isCurrent: boolean;
    description: string;
    focusAreas: string[];
    displayOrder: number;
  }>;
  experience: Array<{
    id: string;
    organization: string;
    role: string;
    employmentType: string;
    startPeriod: string;
    endPeriod: string | null;
    isCurrent: boolean;
    location: string | null;
    description: string;
    highlights: string[];
    displayOrder: number;
  }>;
}

/**
 * Reliable read of strictly published CMS content with idempotent retry handling.
 * Explicitly distinguishes uninitialized, draft-only, published, and unavailable DB states.
 * Never leaks draft content, raw Blob URLs, or silently reintroduces deleted personal data.
 */
export async function getPublicCmsBundle(): Promise<PublicCmsPayload> {
  try {
    const [profileRow, settingsRow, categoryRows, educationRows, experienceRows] =
      await withDbRetry(() =>
        Promise.all([
          db.portfolioProfile.findUnique({ where: { id: "primary" } }),
          db.siteSettings.findUnique({ where: { id: "primary" } }),
          db.skillCategory.findMany({
            where: { isPublished: true },
            orderBy: { displayOrder: "asc" },
            include: {
              skills: {
                where: { isPublished: true },
                orderBy: { displayOrder: "asc" },
              },
            },
          }),
          db.education.findMany({
            where: { isPublished: true },
            orderBy: { displayOrder: "asc" },
          }),
          db.experienceEntry.findMany({
            where: { isPublished: true },
            orderBy: { displayOrder: "asc" },
          }),
        ])
      );

    const anyCmsRowExists = Boolean(profileRow || settingsRow);
    const anyPublishedRow =
      Boolean(profileRow?.isPublished) ||
      Boolean(settingsRow?.isPublished) ||
      categoryRows.length > 0 ||
      educationRows.length > 0 ||
      experienceRows.length > 0;

    if (!anyCmsRowExists && categoryRows.length === 0 && educationRows.length === 0) {
      const [anyCat, anyEdu, anyExp] = await withDbRetry(() =>
        Promise.all([
          db.skillCategory.count(),
          db.education.count(),
          db.experienceEntry.count(),
        ])
      );
      if (anyCat + anyEdu + anyExp === 0) {
        return {
          status: "uninitialized",
          protectedIdentity: PROTECTED_IDENTITY,
          profile: null,
          settings: null,
          skills: [],
          education: [],
          experience: [],
        };
      }
      return {
        status: "draft_only",
        protectedIdentity: PROTECTED_IDENTITY,
        profile: null,
        settings: null,
        skills: [],
        education: [],
        experience: [],
      };
    }

    if (!anyPublishedRow) {
      return {
        status: "draft_only",
        protectedIdentity: PROTECTED_IDENTITY,
        profile: null,
        settings: null,
        skills: [],
        education: [],
        experience: [],
      };
    }

    const publicSkills = categoryRows
      .map((cat) => {
        const snap = (cat.publishedSnapshot ?? {}) as Record<string, unknown>;
        const items = cat.skills
          .map((item) => {
            const itemSnap = (item.publishedSnapshot ?? {}) as Record<string, unknown>;
            return {
              id: item.id,
              name: typeof itemSnap.name === "string" ? itemSnap.name : item.name,
              iconKey: typeof itemSnap.iconKey === "string" ? itemSnap.iconKey : item.iconKey,
              featured:
                typeof itemSnap.featured === "boolean" ? itemSnap.featured : item.featured,
              displayOrder:
                typeof itemSnap.displayOrder === "number"
                  ? itemSnap.displayOrder
                  : item.displayOrder,
            };
          })
          .sort((a, b) => a.displayOrder - b.displayOrder);

        return {
          id: cat.id,
          layerKey: typeof snap.layerKey === "string" ? snap.layerKey : cat.layerKey,
          label: typeof snap.label === "string" ? snap.label : cat.label,
          shortLabel:
            typeof snap.shortLabel === "string" ? snap.shortLabel : cat.shortLabel,
          iconKey: typeof snap.iconKey === "string" ? snap.iconKey : cat.iconKey,
          accentHex: typeof snap.accentHex === "string" ? snap.accentHex : cat.accentHex,
          displayOrder:
            typeof snap.displayOrder === "number" ? snap.displayOrder : cat.displayOrder,
          items,
        };
      })
      .sort((a, b) => a.displayOrder - b.displayOrder);

    const publicEducation = educationRows
      .map((edu) => {
        const snap = (edu.publishedSnapshot ?? {}) as Record<string, unknown>;
        return {
          id: edu.id,
          institution:
            typeof snap.institution === "string" ? snap.institution : edu.institution,
          degree: typeof snap.degree === "string" ? snap.degree : edu.degree,
          fieldOfStudy:
            typeof snap.fieldOfStudy === "string" || snap.fieldOfStudy === null
              ? (snap.fieldOfStudy as string | null)
              : edu.fieldOfStudy,
          period: typeof snap.period === "string" ? snap.period : edu.period,
          isCurrent:
            typeof snap.isCurrent === "boolean" ? snap.isCurrent : edu.isCurrent,
          description:
            typeof snap.description === "string" ? snap.description : edu.description,
          focusAreas: Array.isArray(snap.focusAreas)
            ? snap.focusAreas.filter((v): v is string => typeof v === "string")
            : edu.focusAreas,
          displayOrder:
            typeof snap.displayOrder === "number" ? snap.displayOrder : edu.displayOrder,
        };
      })
      .sort((a, b) => a.displayOrder - b.displayOrder);

    const publicExperience = experienceRows
      .map((exp) => {
        const snap = (exp.publishedSnapshot ?? {}) as Record<string, unknown>;
        return {
          id: exp.id,
          organization:
            typeof snap.organization === "string"
              ? snap.organization
              : exp.organization,
          role: typeof snap.role === "string" ? snap.role : exp.role,
          employmentType:
            typeof snap.employmentType === "string"
              ? snap.employmentType
              : exp.employmentType,
          startPeriod:
            typeof snap.startPeriod === "string" ? snap.startPeriod : exp.startPeriod,
          endPeriod:
            typeof snap.endPeriod === "string" || snap.endPeriod === null
              ? (snap.endPeriod as string | null)
              : exp.endPeriod,
          isCurrent:
            typeof snap.isCurrent === "boolean" ? snap.isCurrent : exp.isCurrent,
          location:
            typeof snap.location === "string" || snap.location === null
              ? (snap.location as string | null)
              : exp.location,
          description:
            typeof snap.description === "string" ? snap.description : exp.description,
          highlights: Array.isArray(snap.highlights)
            ? snap.highlights.filter((v): v is string => typeof v === "string")
            : exp.highlights,
          displayOrder:
            typeof snap.displayOrder === "number" ? snap.displayOrder : exp.displayOrder,
        };
      })
      .sort((a, b) => a.displayOrder - b.displayOrder);

    return {
      status: "published",
      protectedIdentity: PROTECTED_IDENTITY,
      profile: buildPublicProfileDto(profileRow),
      settings: buildPublicSettingsDto(settingsRow),
      skills: publicSkills,
      education: publicEducation,
      experience: publicExperience,
    };
  } catch (error) {
    console.warn("[cms] Temporary database unavailability reading public CMS:", error);
    return {
      status: "unavailable",
      protectedIdentity: PROTECTED_IDENTITY,
      profile: null,
      settings: null,
      skills: [],
      education: [],
      experience: [],
    };
  }
}

type PublishBatchRow = {
  id: string;
  isPublished: boolean;
  publishedAt: Date | null;
  publishedSnapshot: Prisma.InputJsonValue | null;
};

type AllowedCollectionTable =
  | "SkillCategory"
  | "SkillItem"
  | "Education"
  | "ExperienceEntry";

function stableJsonEqual(a: unknown, b: unknown): boolean {
  if (a === null || a === undefined) {
    return b === null || b === undefined;
  }
  return JSON.stringify(a) === JSON.stringify(b);
}

async function batchUpdateCollectionPublishStateTx(
  tx: Prisma.TransactionClient,
  table: AllowedCollectionTable,
  rows: PublishBatchRow[]
): Promise<void> {
  if (rows.length === 0) return;

  const tuples = Prisma.join(
    rows.map(
      (row) =>
        Prisma.sql`(${row.id}::text, ${row.isPublished}::boolean, ${row.publishedAt}::timestamp(3), ${row.publishedSnapshot ? JSON.stringify(row.publishedSnapshot) : null}::jsonb)`
    )
  );

  // Explicit table identifiers prevent SQL injection while eliminating N+1 network round-trips.
  const tableSql =
    table === "SkillCategory"
      ? Prisma.raw('"SkillCategory"')
      : table === "SkillItem"
      ? Prisma.raw('"SkillItem"')
      : table === "Education"
      ? Prisma.raw('"Education"')
      : Prisma.raw('"ExperienceEntry"');

  await tx.$executeRaw`
    UPDATE ${tableSql} AS t
    SET
      "isPublished" = v.is_pub,
      "publishedAt" = COALESCE(v.pub_at, t."publishedAt"),
      "publishedSnapshot" = v.pub_snap
    FROM (VALUES ${tuples}) AS v(id, is_pub, pub_at, pub_snap)
    WHERE t."id" = v.id
  `;
}

export async function buildCurrentCollectionSnapshotsTx(
  tx: Prisma.TransactionClient
): Promise<{
  skills: SkillsCollectionSnapshot;
  education: EducationCollectionSnapshot;
  experience: ExperienceCollectionSnapshot;
}> {
  const [categories, items, educations, experiences] = await Promise.all([
    tx.skillCategory.findMany({
      where: { deletedInDraft: false },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
    }),
    tx.skillItem.findMany({
      where: { deletedInDraft: false },
      include: { category: { select: { layerKey: true } } },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
    }),
    tx.education.findMany({
      where: { deletedInDraft: false },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
    }),
    tx.experienceEntry.findMany({
      where: { deletedInDraft: false },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
    }),
  ]);

  return {
    skills: {
      categories: categories.map((cat) => ({
        id: cat.id,
        layerKey: cat.layerKey as SkillsCollectionSnapshot["categories"][number]["layerKey"],
        label: cat.label,
        shortLabel: cat.shortLabel,
        iconKey: cat.iconKey as SkillsCollectionSnapshot["categories"][number]["iconKey"],
        accentHex: cat.accentHex,
        displayOrder: cat.displayOrder,
        isVisibleInDraft: cat.isVisibleInDraft,
      })),
      items: items.map((item) => ({
        id: item.id,
        categoryId: item.categoryId,
        categoryLayerKey: item.category.layerKey as SkillsCollectionSnapshot["items"][number]["categoryLayerKey"],
        name: item.name,
        iconKey: item.iconKey as SkillsCollectionSnapshot["items"][number]["iconKey"],
        featured: item.featured,
        displayOrder: item.displayOrder,
        isVisibleInDraft: item.isVisibleInDraft,
      })),
    },
    education: {
      entries: educations.map((edu) => ({
        id: edu.id,
        institution: edu.institution,
        degree: edu.degree,
        fieldOfStudy: edu.fieldOfStudy,
        period: edu.period,
        isCurrent: edu.isCurrent,
        description: edu.description,
        focusAreas: edu.focusAreas,
        displayOrder: edu.displayOrder,
        isVisibleInDraft: edu.isVisibleInDraft,
      })),
    },
    experience: {
      entries: experiences.map((exp) => ({
        id: exp.id,
        organization: exp.organization,
        role: exp.role,
        employmentType: exp.employmentType as ExperienceCollectionSnapshot["entries"][number]["employmentType"],
        startPeriod: exp.startPeriod,
        endPeriod: exp.endPeriod,
        isCurrent: exp.isCurrent,
        location: exp.location,
        description: exp.description,
        highlights: exp.highlights,
        displayOrder: exp.displayOrder,
        isVisibleInDraft: exp.isVisibleInDraft,
      })),
    },
  };
}

export async function captureCollectionDraftSnapshotTx(
  tx: Prisma.TransactionClient,
  params: {
    entityType: "SKILLS" | "EDUCATION" | "EXPERIENCE";
    changeType: "DRAFT_SAVED" | "PUBLISHED" | "UNPUBLISHED" | "RESTORED" | "MIGRATION";
    summary: string;
    createdById?: string | null;
  }
) {
  if (params.entityType === "SKILLS") {
    const [categories, items] = await Promise.all([
      tx.skillCategory.findMany({
        where: { deletedInDraft: false },
        orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      }),
      tx.skillItem.findMany({
        where: { deletedInDraft: false },
        include: { category: { select: { layerKey: true } } },
        orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      }),
    ]);

    const snapshot: SkillsCollectionSnapshot = {
      categories: categories.map((cat) => ({
        id: cat.id,
        layerKey: cat.layerKey as SkillsCollectionSnapshot["categories"][number]["layerKey"],
        label: cat.label,
        shortLabel: cat.shortLabel,
        iconKey: cat.iconKey as SkillsCollectionSnapshot["categories"][number]["iconKey"],
        accentHex: cat.accentHex,
        displayOrder: cat.displayOrder,
        isVisibleInDraft: cat.isVisibleInDraft,
      })),
      items: items.map((item) => ({
        id: item.id,
        categoryId: item.categoryId,
        categoryLayerKey: item.category.layerKey as SkillsCollectionSnapshot["items"][number]["categoryLayerKey"],
        name: item.name,
        iconKey: item.iconKey as SkillsCollectionSnapshot["items"][number]["iconKey"],
        featured: item.featured,
        displayOrder: item.displayOrder,
        isVisibleInDraft: item.isVisibleInDraft,
      })),
    };

    return recordPortfolioRevisionTx(tx, {
      entityType: "SKILLS",
      entityId: "primary",
      changeType: params.changeType,
      summary: params.summary,
      snapshotJson: snapshot as unknown as Prisma.InputJsonValue,
      createdById: params.createdById,
    });
  }

  if (params.entityType === "EDUCATION") {
    const educations = await tx.education.findMany({
      where: { deletedInDraft: false },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
    });

    const snapshot: EducationCollectionSnapshot = {
      entries: educations.map((edu) => ({
        id: edu.id,
        institution: edu.institution,
        degree: edu.degree,
        fieldOfStudy: edu.fieldOfStudy,
        period: edu.period,
        isCurrent: edu.isCurrent,
        description: edu.description,
        focusAreas: edu.focusAreas,
        displayOrder: edu.displayOrder,
        isVisibleInDraft: edu.isVisibleInDraft,
      })),
    };

    return recordPortfolioRevisionTx(tx, {
      entityType: "EDUCATION",
      entityId: "primary",
      changeType: params.changeType,
      summary: params.summary,
      snapshotJson: snapshot as unknown as Prisma.InputJsonValue,
      createdById: params.createdById,
    });
  }

  const experiences = await tx.experienceEntry.findMany({
    where: { deletedInDraft: false },
    orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
  });

  const snapshot: ExperienceCollectionSnapshot = {
    entries: experiences.map((exp) => ({
      id: exp.id,
      organization: exp.organization,
      role: exp.role,
      employmentType: exp.employmentType as ExperienceCollectionSnapshot["entries"][number]["employmentType"],
      startPeriod: exp.startPeriod,
      endPeriod: exp.endPeriod,
      isCurrent: exp.isCurrent,
      location: exp.location,
      description: exp.description,
      highlights: exp.highlights,
      displayOrder: exp.displayOrder,
      isVisibleInDraft: exp.isVisibleInDraft,
    })),
  };

  return recordPortfolioRevisionTx(tx, {
    entityType: "EXPERIENCE",
    entityId: "primary",
    changeType: params.changeType,
    summary: params.summary,
    snapshotJson: snapshot as unknown as Prisma.InputJsonValue,
    createdById: params.createdById,
  });
}

export async function getCollectionVersionSumsTx(tx: Prisma.TransactionClient | typeof db): Promise<{
  skillsVersionSum: number;
  educationVersionSum: number;
  experienceVersionSum: number;
}> {
  const [catAgg, itemAgg, eduAgg, expAgg] = await Promise.all([
    tx.skillCategory.aggregate({ _sum: { version: true } }),
    tx.skillItem.aggregate({ _sum: { version: true } }),
    tx.education.aggregate({ _sum: { version: true } }),
    tx.experienceEntry.aggregate({ _sum: { version: true } }),
  ]);

  return {
    skillsVersionSum: (catAgg._sum.version ?? 0) + (itemAgg._sum.version ?? 0),
    educationVersionSum: eduAgg._sum.version ?? 0,
    experienceVersionSum: expAgg._sum.version ?? 0,
  };
}

export async function restoreSkillsCollectionToDraftTx(
  tx: Prisma.TransactionClient,
  rawSnapshot: unknown
): Promise<{ restoredCategories: number; restoredItems: number }> {
  assertNoProtectedOrReservedFields(rawSnapshot, { allowSkillNameField: true });
  const parsed = skillsCollectionSnapshotSchema.parse(rawSnapshot);

  const [existingCategories, existingItems] = await Promise.all([
    tx.skillCategory.findMany(),
    tx.skillItem.findMany(),
  ]);

  const catByLayer = new Map(existingCategories.map((c) => [c.layerKey, c]));
  const keptCategoryIds = new Set<string>();
  const resolvedLayerToCategoryId = new Map<string, string>();

  for (const catSnap of parsed.categories) {
    const existing = catByLayer.get(catSnap.layerKey);
    if (existing) {
      await tx.skillCategory.update({
        where: { id: existing.id },
        data: {
          label: catSnap.label,
          shortLabel: catSnap.shortLabel,
          iconKey: catSnap.iconKey,
          accentHex: catSnap.accentHex,
          displayOrder: catSnap.displayOrder,
          isVisibleInDraft: catSnap.isVisibleInDraft,
          deletedInDraft: false,
          version: { increment: 1 },
        },
      });
      keptCategoryIds.add(existing.id);
      resolvedLayerToCategoryId.set(catSnap.layerKey, existing.id);
    } else {
      const created = await tx.skillCategory.create({
        data: {
          ...(catSnap.id && !existingCategories.some((c) => c.id === catSnap.id)
            ? { id: catSnap.id }
            : {}),
          layerKey: catSnap.layerKey,
          label: catSnap.label,
          shortLabel: catSnap.shortLabel,
          iconKey: catSnap.iconKey,
          accentHex: catSnap.accentHex,
          displayOrder: catSnap.displayOrder,
          isVisibleInDraft: catSnap.isVisibleInDraft,
          deletedInDraft: false,
          isPublished: false,
        },
      });
      keptCategoryIds.add(created.id);
      resolvedLayerToCategoryId.set(catSnap.layerKey, created.id);
    }
  }

  const itemById = new Map(existingItems.map((it) => [it.id, it]));
  const keptItemIds = new Set<string>();

  for (const itemSnap of parsed.items) {
    const targetCategoryId = resolvedLayerToCategoryId.get(itemSnap.categoryLayerKey);
    if (!targetCategoryId) continue;

    const existing = itemSnap.id ? itemById.get(itemSnap.id) : undefined;
    if (existing) {
      await tx.skillItem.update({
        where: { id: existing.id },
        data: {
          categoryId: targetCategoryId,
          name: itemSnap.name,
          iconKey: itemSnap.iconKey,
          featured: itemSnap.featured,
          displayOrder: itemSnap.displayOrder,
          isVisibleInDraft: itemSnap.isVisibleInDraft,
          deletedInDraft: false,
          version: { increment: 1 },
        },
      });
      keptItemIds.add(existing.id);
    } else {
      const created = await tx.skillItem.create({
        data: {
          ...(itemSnap.id && !itemById.has(itemSnap.id) ? { id: itemSnap.id } : {}),
          categoryId: targetCategoryId,
          name: itemSnap.name,
          iconKey: itemSnap.iconKey,
          featured: itemSnap.featured,
          displayOrder: itemSnap.displayOrder,
          isVisibleInDraft: itemSnap.isVisibleInDraft,
          deletedInDraft: false,
          isPublished: false,
        },
      });
      keptItemIds.add(created.id);
    }
  }

  // Defer removal of published items omitted from snapshot; delete unpublished leftovers.
  const omittedItems = existingItems.filter((it) => !keptItemIds.has(it.id));
  const unpublishedItemIds = omittedItems.filter((it) => !it.isPublished).map((it) => it.id);
  const publishedItemIds = omittedItems.filter((it) => it.isPublished && !it.deletedInDraft).map((it) => it.id);

  if (unpublishedItemIds.length > 0) {
    await tx.skillItem.deleteMany({ where: { id: { in: unpublishedItemIds } } });
  }
  if (publishedItemIds.length > 0) {
    await tx.skillItem.updateMany({
      where: { id: { in: publishedItemIds } },
      data: { deletedInDraft: true, isVisibleInDraft: false, version: { increment: 1 } },
    });
  }

  const omittedCats = existingCategories.filter((c) => !keptCategoryIds.has(c.id));
  const unpublishedCatIds = omittedCats.filter((c) => !c.isPublished).map((c) => c.id);
  const publishedCatIds = omittedCats.filter((c) => c.isPublished && !c.deletedInDraft).map((c) => c.id);

  if (unpublishedCatIds.length > 0) {
    await tx.skillCategory.deleteMany({ where: { id: { in: unpublishedCatIds } } });
  }
  if (publishedCatIds.length > 0) {
    await tx.skillCategory.updateMany({
      where: { id: { in: publishedCatIds } },
      data: { deletedInDraft: true, isVisibleInDraft: false, version: { increment: 1 } },
    });
  }

  return {
    restoredCategories: parsed.categories.length,
    restoredItems: parsed.items.length,
  };
}

export async function restoreEducationCollectionToDraftTx(
  tx: Prisma.TransactionClient,
  rawSnapshot: unknown
): Promise<{ restoredEntries: number }> {
  assertNoProtectedOrReservedFields(rawSnapshot);
  const parsed = educationCollectionSnapshotSchema.parse(rawSnapshot);

  const existing = await tx.education.findMany();
  const byId = new Map(existing.map((e) => [e.id, e]));
  const keptIds = new Set<string>();

  for (const snap of parsed.entries) {
    const match = snap.id ? byId.get(snap.id) : undefined;
    if (match) {
      await tx.education.update({
        where: { id: match.id },
        data: {
          institution: snap.institution,
          degree: snap.degree,
          fieldOfStudy: snap.fieldOfStudy ?? null,
          period: snap.period,
          isCurrent: snap.isCurrent,
          description: snap.description,
          focusAreas: snap.focusAreas,
          displayOrder: snap.displayOrder,
          isVisibleInDraft: snap.isVisibleInDraft,
          deletedInDraft: false,
          version: { increment: 1 },
        },
      });
      keptIds.add(match.id);
    } else {
      const created = await tx.education.create({
        data: {
          ...(snap.id && !byId.has(snap.id) ? { id: snap.id } : {}),
          institution: snap.institution,
          degree: snap.degree,
          fieldOfStudy: snap.fieldOfStudy ?? null,
          period: snap.period,
          isCurrent: snap.isCurrent,
          description: snap.description,
          focusAreas: snap.focusAreas,
          displayOrder: snap.displayOrder,
          isVisibleInDraft: snap.isVisibleInDraft,
          deletedInDraft: false,
          isPublished: false,
        },
      });
      keptIds.add(created.id);
    }
  }

  const omitted = existing.filter((e) => !keptIds.has(e.id));
  const unpubIds = omitted.filter((e) => !e.isPublished).map((e) => e.id);
  const pubIds = omitted.filter((e) => e.isPublished && !e.deletedInDraft).map((e) => e.id);

  if (unpubIds.length > 0) {
    await tx.education.deleteMany({ where: { id: { in: unpubIds } } });
  }
  if (pubIds.length > 0) {
    await tx.education.updateMany({
      where: { id: { in: pubIds } },
      data: { deletedInDraft: true, isVisibleInDraft: false, version: { increment: 1 } },
    });
  }

  return { restoredEntries: parsed.entries.length };
}

export async function restoreExperienceCollectionToDraftTx(
  tx: Prisma.TransactionClient,
  rawSnapshot: unknown
): Promise<{ restoredEntries: number }> {
  assertNoProtectedOrReservedFields(rawSnapshot, { allowExperienceRoleField: true });
  const parsed = experienceCollectionSnapshotSchema.parse(rawSnapshot);

  const existing = await tx.experienceEntry.findMany();
  const byId = new Map(existing.map((e) => [e.id, e]));
  const keptIds = new Set<string>();

  for (const snap of parsed.entries) {
    const match = snap.id ? byId.get(snap.id) : undefined;
    if (match) {
      await tx.experienceEntry.update({
        where: { id: match.id },
        data: {
          organization: snap.organization,
          role: snap.role,
          employmentType: snap.employmentType,
          startPeriod: snap.startPeriod,
          endPeriod: snap.endPeriod ?? null,
          isCurrent: snap.isCurrent,
          location: snap.location ?? null,
          description: snap.description,
          highlights: snap.highlights,
          displayOrder: snap.displayOrder,
          isVisibleInDraft: snap.isVisibleInDraft,
          deletedInDraft: false,
          version: { increment: 1 },
        },
      });
      keptIds.add(match.id);
    } else {
      const created = await tx.experienceEntry.create({
        data: {
          ...(snap.id && !byId.has(snap.id) ? { id: snap.id } : {}),
          organization: snap.organization,
          role: snap.role,
          employmentType: snap.employmentType,
          startPeriod: snap.startPeriod,
          endPeriod: snap.endPeriod ?? null,
          isCurrent: snap.isCurrent,
          location: snap.location ?? null,
          description: snap.description,
          highlights: snap.highlights,
          displayOrder: snap.displayOrder,
          isVisibleInDraft: snap.isVisibleInDraft,
          deletedInDraft: false,
          isPublished: false,
        },
      });
      keptIds.add(created.id);
    }
  }

  const omitted = existing.filter((e) => !keptIds.has(e.id));
  const unpubIds = omitted.filter((e) => !e.isPublished).map((e) => e.id);
  const pubIds = omitted.filter((e) => e.isPublished && !e.deletedInDraft).map((e) => e.id);

  if (unpubIds.length > 0) {
    await tx.experienceEntry.deleteMany({ where: { id: { in: unpubIds } } });
  }
  if (pubIds.length > 0) {
    await tx.experienceEntry.updateMany({
      where: { id: { in: pubIds } },
      data: { deletedInDraft: true, isVisibleInDraft: false, version: { increment: 1 } },
    });
  }

  return { restoredEntries: parsed.entries.length };
}

export async function publishCollectionEntitySetTx(
  tx: Prisma.TransactionClient,
  now: Date
): Promise<{
  publishedCategories: number;
  publishedSkills: number;
  publishedEducation: number;
  publishedExperience: number;
  deletedDraftRows: number;
  snapshots: {
    skills: SkillsCollectionSnapshot;
    education: EducationCollectionSnapshot;
    experience: ExperienceCollectionSnapshot;
  };
}> {
  const [allCategories, allSkillItems, allEducations, allExperiences] = await Promise.all([
    tx.skillCategory.findMany({ orderBy: { displayOrder: "asc" } }),
    tx.skillItem.findMany({
      include: { category: { select: { layerKey: true, isVisibleInDraft: true } } },
      orderBy: { displayOrder: "asc" },
    }),
    tx.education.findMany({ orderBy: { displayOrder: "asc" } }),
    tx.experienceEntry.findMany({ orderBy: { displayOrder: "asc" } }),
  ]);

  const delSkillIds = allSkillItems.filter((r) => r.deletedInDraft).map((r) => r.id);
  const delCatIds = allCategories.filter((r) => r.deletedInDraft).map((r) => r.id);
  const delEduIds = allEducations.filter((r) => r.deletedInDraft).map((r) => r.id);
  const delExpIds = allExperiences.filter((r) => r.deletedInDraft).map((r) => r.id);

  let deletedDraftRows = 0;
  if (
    delSkillIds.length > 0 ||
    delCatIds.length > 0 ||
    delEduIds.length > 0 ||
    delExpIds.length > 0
  ) {
    const [delSkills, delCats, delEdu, delExp] = await Promise.all([
      delSkillIds.length > 0
        ? tx.skillItem.deleteMany({ where: { id: { in: delSkillIds } } })
        : Promise.resolve({ count: 0 }),
      delCatIds.length > 0
        ? tx.skillCategory.deleteMany({ where: { id: { in: delCatIds } } })
        : Promise.resolve({ count: 0 }),
      delEduIds.length > 0
        ? tx.education.deleteMany({ where: { id: { in: delEduIds } } })
        : Promise.resolve({ count: 0 }),
      delExpIds.length > 0
        ? tx.experienceEntry.deleteMany({ where: { id: { in: delExpIds } } })
        : Promise.resolve({ count: 0 }),
    ]);
    deletedDraftRows = delSkills.count + delCats.count + delEdu.count + delExp.count;
  }

  const categories = allCategories.filter((c) => !c.deletedInDraft);
  const skillItems = allSkillItems.filter((i) => !i.deletedInDraft);
  const educations = allEducations.filter((e) => !e.deletedInDraft);
  const experiences = allExperiences.filter((e) => !e.deletedInDraft);

  let publishedCategories = 0;
  let publishedSkills = 0;
  let publishedEducation = 0;
  let publishedExperience = 0;

  const dirtyCats: PublishBatchRow[] = [];
  for (const cat of categories) {
    const visible = cat.isVisibleInDraft;
    if (visible) publishedCategories += 1;
    const nextSnap = visible
      ? {
          layerKey: cat.layerKey,
          label: cat.label,
          shortLabel: cat.shortLabel,
          iconKey: cat.iconKey,
          accentHex: cat.accentHex,
          displayOrder: cat.displayOrder,
        }
      : null;

    if (cat.isPublished !== visible || !stableJsonEqual(cat.publishedSnapshot, nextSnap)) {
      dirtyCats.push({
        id: cat.id,
        isPublished: visible,
        publishedAt: visible ? now : null,
        publishedSnapshot: nextSnap,
      });
    }
  }

  const dirtySkills: PublishBatchRow[] = [];
  for (const item of skillItems) {
    const visible = item.isVisibleInDraft && item.category.isVisibleInDraft;
    if (visible) publishedSkills += 1;
    const nextSnap = visible
      ? {
          categoryId: item.categoryId,
          categoryLayerKey: item.category.layerKey,
          name: item.name,
          iconKey: item.iconKey,
          featured: item.featured,
          displayOrder: item.displayOrder,
        }
      : null;

    if (item.isPublished !== visible || !stableJsonEqual(item.publishedSnapshot, nextSnap)) {
      dirtySkills.push({
        id: item.id,
        isPublished: visible,
        publishedAt: visible ? now : null,
        publishedSnapshot: nextSnap,
      });
    }
  }

  const dirtyEdu: PublishBatchRow[] = [];
  for (const edu of educations) {
    const visible = edu.isVisibleInDraft;
    if (visible) publishedEducation += 1;
    const nextSnap = visible
      ? {
          institution: edu.institution,
          degree: edu.degree,
          fieldOfStudy: edu.fieldOfStudy,
          period: edu.period,
          isCurrent: edu.isCurrent,
          description: edu.description,
          focusAreas: edu.focusAreas,
          displayOrder: edu.displayOrder,
        }
      : null;

    if (edu.isPublished !== visible || !stableJsonEqual(edu.publishedSnapshot, nextSnap)) {
      dirtyEdu.push({
        id: edu.id,
        isPublished: visible,
        publishedAt: visible ? now : null,
        publishedSnapshot: nextSnap,
      });
    }
  }

  const dirtyExp: PublishBatchRow[] = [];
  for (const exp of experiences) {
    const visible = exp.isVisibleInDraft;
    if (visible) publishedExperience += 1;
    const nextSnap = visible
      ? {
          organization: exp.organization,
          role: exp.role,
          employmentType: exp.employmentType,
          startPeriod: exp.startPeriod,
          endPeriod: exp.endPeriod,
          isCurrent: exp.isCurrent,
          location: exp.location,
          description: exp.description,
          highlights: exp.highlights,
          displayOrder: exp.displayOrder,
        }
      : null;

    if (exp.isPublished !== visible || !stableJsonEqual(exp.publishedSnapshot, nextSnap)) {
      dirtyExp.push({
        id: exp.id,
        isPublished: visible,
        publishedAt: visible ? now : null,
        publishedSnapshot: nextSnap,
      });
    }
  }

  await batchUpdateCollectionPublishStateTx(tx, "SkillCategory", dirtyCats);
  await batchUpdateCollectionPublishStateTx(tx, "SkillItem", dirtySkills);
  await batchUpdateCollectionPublishStateTx(tx, "Education", dirtyEdu);
  await batchUpdateCollectionPublishStateTx(tx, "ExperienceEntry", dirtyExp);

  return {
    publishedCategories,
    publishedSkills,
    publishedEducation,
    publishedExperience,
    deletedDraftRows,
    snapshots: {
      skills: {
        categories: categories.map((cat) => ({
          id: cat.id,
          layerKey: cat.layerKey as SkillsCollectionSnapshot["categories"][number]["layerKey"],
          label: cat.label,
          shortLabel: cat.shortLabel,
          iconKey: cat.iconKey as SkillsCollectionSnapshot["categories"][number]["iconKey"],
          accentHex: cat.accentHex,
          displayOrder: cat.displayOrder,
          isVisibleInDraft: cat.isVisibleInDraft,
        })),
        items: skillItems.map((item) => ({
          id: item.id,
          categoryId: item.categoryId,
          categoryLayerKey: item.category.layerKey as SkillsCollectionSnapshot["items"][number]["categoryLayerKey"],
          name: item.name,
          iconKey: item.iconKey as SkillsCollectionSnapshot["items"][number]["iconKey"],
          featured: item.featured,
          displayOrder: item.displayOrder,
          isVisibleInDraft: item.isVisibleInDraft,
        })),
      },
      education: {
        entries: educations.map((edu) => ({
          id: edu.id,
          institution: edu.institution,
          degree: edu.degree,
          fieldOfStudy: edu.fieldOfStudy,
          period: edu.period,
          isCurrent: edu.isCurrent,
          description: edu.description,
          focusAreas: edu.focusAreas,
          displayOrder: edu.displayOrder,
          isVisibleInDraft: edu.isVisibleInDraft,
        })),
      },
      experience: {
        entries: experiences.map((exp) => ({
          id: exp.id,
          organization: exp.organization,
          role: exp.role,
          employmentType: exp.employmentType as ExperienceCollectionSnapshot["entries"][number]["employmentType"],
          startPeriod: exp.startPeriod,
          endPeriod: exp.endPeriod,
          isCurrent: exp.isCurrent,
          location: exp.location,
          description: exp.description,
          highlights: exp.highlights,
          displayOrder: exp.displayOrder,
          isVisibleInDraft: exp.isVisibleInDraft,
        })),
      },
    },
  };
}
