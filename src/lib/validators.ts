import { z } from "zod";
import { isManagedPrivateBlobRef } from "@/lib/storage";

export const ACHIEVEMENT_CATEGORIES = [
  "HACKATHON",
  "INTERNSHIP",
  "COURSE",
  "CERTIFICATION",
] as const;

export type AchievementCategoryValue = (typeof ACHIEVEMENT_CATEGORIES)[number];

export function isUnauthorizedError(error: unknown): boolean {
  return error instanceof Error && error.message === "UNAUTHORIZED";
}

const optionalExternalUrl = z
  .union([
    z
      .string()
      .trim()
      .url()
      .max(600)
      .refine((val) => /^https?:\/\//i.test(val), {
        message: "URL must use http:// or https://",
      }),
    z.literal(""),
  ])
  .nullable()
  .optional();

const optionalMediaRef = z
  .union([
    z
      .string()
      .trim()
      .max(600)
      .refine(
        (val) =>
          val === "" ||
          isManagedPrivateBlobRef(val) ||
          /^https:\/\//i.test(val),
        {
          message: "Media reference must be a valid uploaded asset or HTTPS URL.",
        }
      ),
    z.literal(""),
  ])
  .nullable()
  .optional();

const galleryArraySchema = z
  .array(
    z
      .string()
      .trim()
      .min(1)
      .max(600)
      .refine(
        (val) => isManagedPrivateBlobRef(val) || /^https:\/\//i.test(val),
        { message: "Screenshot reference must be a valid uploaded asset or HTTPS URL." }
      )
  )
  .max(20);

export const projectCreateSchema = z.object({
  title: z.string().trim().min(2).max(100),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(120)
    .regex(/^[a-z0-9-]+$/),
  category: z.string().trim().min(2).max(80),
  description: z.string().trim().min(10).max(3000),
  technologies: z.array(z.string().trim().min(1).max(40)).max(15),
  image: optionalMediaRef,
  screenshots: galleryArraySchema.optional(),
  githubUrl: optionalExternalUrl,
  liveUrl: optionalExternalUrl,
  featured: z.boolean().default(false),
  published: z.boolean().default(true),
  displayOrder: z.number().int().min(0).max(9999).default(0),
});

export const projectUpdateSchema = z
  .object({
    title: z.string().trim().min(2).max(100).optional(),
    slug: z
      .string()
      .trim()
      .min(2)
      .max(120)
      .regex(/^[a-z0-9-]+$/)
      .optional(),
    category: z.string().trim().min(2).max(80).optional(),
    description: z.string().trim().min(10).max(3000).optional(),
    technologies: z.array(z.string().trim().min(1).max(40)).max(15).optional(),
    image: optionalMediaRef,
    screenshots: galleryArraySchema.optional(),
    githubUrl: optionalExternalUrl,
    liveUrl: optionalExternalUrl,
    featured: z.boolean().optional(),
    published: z.boolean().optional(),
    displayOrder: z.number().int().min(0).max(9999).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field is required",
  });

const optionalDateInput = z
  .union([z.string().trim().datetime({ offset: true }), z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/), z.date(), z.literal("")])
  .nullable()
  .optional();

export const achievementCreateSchema = z.object({
  title: z.string().trim().min(2).max(160),
  category: z.enum(ACHIEVEMENT_CATEGORIES).default("CERTIFICATION"),
  issuingOrganization: z.string().trim().max(140).nullable().optional(),
  issueDate: optionalDateInput,
  credentialId: z.string().trim().max(120).nullable().optional(),
  verificationUrl: optionalExternalUrl,
  certificateUrl: optionalMediaRef,
  description: z.string().trim().max(3000).nullable().optional(),
  featured: z.boolean().default(false),
  published: z.boolean().default(false),
  displayOrder: z.number().int().min(0).max(9999).default(0),
});

export const achievementUpdateSchema = z
  .object({
    title: z.string().trim().min(2).max(160).optional(),
    category: z.enum(ACHIEVEMENT_CATEGORIES).optional(),
    issuingOrganization: z.string().trim().max(140).nullable().optional(),
    issueDate: optionalDateInput,
    credentialId: z.string().trim().max(120).nullable().optional(),
    verificationUrl: optionalExternalUrl,
    certificateUrl: optionalMediaRef,
    description: z.string().trim().max(3000).nullable().optional(),
    featured: z.boolean().optional(),
    published: z.boolean().optional(),
    displayOrder: z.number().int().min(0).max(9999).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field is required",
  });

export const messageUpdateSchema = z.object({
  read: z.boolean(),
});

export function normalizeNullableDate(
  value: string | Date | null | undefined
): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function normalizeOptionalString(
  value: string | null | undefined
): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = value.trim();
  return trimmed || null;
}

function shouldProxyThroughPublicRoute(ref: string): boolean {
  return isManagedPrivateBlobRef(ref) || ref.startsWith("/uploads/");
}

export interface PublicProjectDTO {
  id: string;
  title: string;
  slug: string;
  category: string;
  description: string;
  technologies: string[];
  image: string | null;
  screenshots: string[];
  githubUrl: string | null;
  liveUrl: string | null;
  featured: boolean;
  published: boolean;
  displayOrder: number;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Strips raw private Vercel Blob URLs before serializing published projects to public callers.
 */
export function toPublicProjectDto(project: {
  id: string;
  title: string;
  slug: string;
  category: string;
  description: string;
  technologies: string[];
  image: string | null;
  screenshots: string[];
  githubUrl: string | null;
  liveUrl: string | null;
  featured: boolean;
  published: boolean;
  displayOrder: number;
  createdAt: Date;
  updatedAt: Date;
}): PublicProjectDTO {
  const publicImage = project.image
    ? shouldProxyThroughPublicRoute(project.image)
      ? `/api/projects/${project.id}/media?slot=cover`
      : project.image
    : null;

  const publicScreenshots = (project.screenshots || []).map((item, idx) =>
    shouldProxyThroughPublicRoute(item)
      ? `/api/projects/${project.id}/media?slot=gallery&index=${idx}`
      : item
  );

  return {
    id: project.id,
    title: project.title,
    slug: project.slug,
    category: project.category,
    description: project.description,
    technologies: project.technologies,
    image: publicImage,
    screenshots: publicScreenshots,
    githubUrl: project.githubUrl,
    liveUrl: project.liveUrl,
    featured: project.featured,
    published: project.published,
    displayOrder: project.displayOrder,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
  };
}

export interface PublicAchievementDTO {
  id: string;
  title: string;
  category: AchievementCategoryValue;
  issuingOrganization: string | null;
  issueDate: Date | null;
  credentialId: string | null;
  verificationUrl: string | null;
  hasCertificate: boolean;
  certificateFileUrl: string | null;
  certificateMime: string | null;
  description: string | null;
  featured: boolean;
  displayOrder: number;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Strips raw private certificate Blob URLs before serializing published achievements publicly.
 */
export function toPublicAchievementDto(achievement: {
  id: string;
  title: string;
  category: AchievementCategoryValue;
  issuingOrganization: string | null;
  issueDate: Date | null;
  credentialId: string | null;
  verificationUrl: string | null;
  certificateUrl: string | null;
  certificateMime: string | null;
  description: string | null;
  featured: boolean;
  displayOrder: number;
  createdAt: Date;
  updatedAt: Date;
}): PublicAchievementDTO {
  return {
    id: achievement.id,
    title: achievement.title,
    category: achievement.category,
    issuingOrganization: achievement.issuingOrganization,
    issueDate: achievement.issueDate,
    credentialId: achievement.credentialId,
    verificationUrl: achievement.verificationUrl,
    hasCertificate: Boolean(achievement.certificateUrl),
    certificateFileUrl: achievement.certificateUrl
      ? `/api/achievements/${achievement.id}/file`
      : null,
    certificateMime: achievement.certificateMime,
    description: achievement.description,
    featured: achievement.featured,
    displayOrder: achievement.displayOrder,
    createdAt: achievement.createdAt,
    updatedAt: achievement.updatedAt,
  };
}
