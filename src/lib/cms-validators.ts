import { z } from "zod";
import {
  APPROVED_ACCENT_PRESETS,
  APPROVED_ARSENAL_LAYERS,
  APPROVED_CATEGORY_ICONS,
  APPROVED_INTERNAL_DESTINATIONS,
  APPROVED_SOCIAL_HOSTS,
  APPROVED_TECH_ICON_KEYS,
  APPROVED_THEME_PRESETS,
  MAX_SKILLS_PER_CATEGORY,
  MAX_TOTAL_SKILLS,
} from "@/lib/cms-identity";
import { isManagedPrivateBlobRef, validateManagedAssetReference } from "@/lib/storage";

const UNSAFE_MARKUP_PATTERN =
  /<\s*\/?\s*[a-z!][^>]*>|javascript\s*:|vbscript\s*:|data\s*:\s*text\/html|on(?:load|error|click|mouseover|focus)\s*=/i;

function isPlainSafeText(value: string): boolean {
  return !UNSAFE_MARKUP_PATTERN.test(value);
}

function countWords(value: string): number {
  const trimmed = value.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function safePlainString(min: number, max: number, label = "Field") {
  return z
    .string()
    .trim()
    .min(min, `${label} must be at least ${min} character(s).`)
    .max(max, `${label} must not exceed ${max} characters.`)
    .refine(isPlainSafeText, {
      message: `${label} contains disallowed markup or executable content.`,
    });
}

function optionalPlainString(max: number, label = "Field") {
  return z
    .union([
      z
        .string()
        .trim()
        .max(max, `${label} must not exceed ${max} characters.`)
        .refine(isPlainSafeText, {
          message: `${label} contains disallowed markup or executable content.`,
        }),
      z.null(),
    ])
    .optional()
    .transform((v) => {
      if (v === undefined) return undefined;
      if (v === null || v === "") return null;
      return v;
    });
}

export function validateSafePublicHttpUrl(
  rawUrl: string,
  opts?: { requiredHostnames?: readonly string[]; allowlistHosts?: readonly string[] }
): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("URL must be a valid HTTPS web address.");
  }

  if (parsed.protocol !== "https:") {
    throw new Error("Only secure https:// URLs are permitted.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("URLs must not embed credentials.");
  }

  const host = parsed.hostname.toLowerCase();
  if (opts?.requiredHostnames && !opts.requiredHostnames.includes(host)) {
    throw new Error(`URL host "${host}" does not match the expected provider domain.`);
  }
  if (opts?.allowlistHosts && !opts.allowlistHosts.includes(host)) {
    throw new Error(`Social host "${host}" is not on the approved public platform list.`);
  }

  return parsed.toString();
}

function optionalApprovedSocialUrl(requiredHostnames: readonly string[]) {
  return z
    .union([z.string().trim().max(320), z.null()])
    .optional()
    .transform((val, ctx) => {
      if (val === undefined) return undefined;
      if (val === null || val === "") return null;
      try {
        return validateSafePublicHttpUrl(val, { requiredHostnames });
      } catch (err) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: err instanceof Error ? err.message : "Invalid social URL.",
        });
        return z.NEVER;
      }
    });
}

const optionalPublicEmail = z
  .union([
    z.string().trim().email("Enter a valid public email address.").max(120),
    z.literal(""),
    z.null(),
  ])
  .optional()
  .transform((val) => {
    if (val === undefined) return undefined;
    if (val === null || val === "") return null;
    return val.toLowerCase();
  });

const extraSocialLinkSchema = z
  .object({
    label: safePlainString(2, 32, "Social label"),
    url: z
      .string()
      .trim()
      .max(320)
      .transform((val, ctx) => {
        try {
          return validateSafePublicHttpUrl(val, {
            allowlistHosts: APPROVED_SOCIAL_HOSTS,
          });
        } catch (err) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: err instanceof Error ? err.message : "Invalid social profile URL.",
          });
          return z.NEVER;
        }
      }),
  })
  .strict();

const pillarSchema = z
  .object({
    tag: safePlainString(2, 24, "Pillar tag"),
    title: safePlainString(2, 40, "Pillar title"),
    text: safePlainString(4, 180, "Pillar text"),
  })
  .strict();

const optionalProfilePhotoRef = z
  .union([z.string().trim().max(500), z.null()])
  .optional()
  .transform((val, ctx) => {
    if (val === undefined) return undefined;
    if (val === null || val === "") return null;
    if (!isManagedPrivateBlobRef(val)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Profile photograph must reference an uploaded private Blob image.",
      });
      return z.NEVER;
    }
    try {
      const checked = validateManagedAssetReference(val);
      if (!checked.pathname.startsWith("profiles/photos/")) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Profile photograph must use the profiles/photos/ storage prefix.",
        });
        return z.NEVER;
      }
      return checked.pathname;
    } catch (err) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          err instanceof Error
            ? err.message
            : "Invalid profile photograph storage prefix.",
      });
      return z.NEVER;
    }
  });

const heroLine1Schema = safePlainString(3, 48, "Hero headline line 1").refine(
  (v) => {
    const wc = countWords(v);
    return wc >= 2 && wc <= 6;
  },
  { message: "Hero headline line 1 must contain 2 to 6 words for cinematic framing." }
);

const heroLine2Schema = safePlainString(3, 36, "Hero headline line 2").refine(
  (v) => {
    const wc = countWords(v);
    return wc >= 2 && wc <= 4;
  },
  { message: "Hero headline line 2 must contain 2 to 4 words for monumental framing." }
);

export const cmsProfileContentSchema = z
  .object({
    designation: safePlainString(2, 80, "Designation"),
    aboutSubtitle: safePlainString(4, 160, "About subtitle"),
    manifestoIntro: safePlainString(8, 280, "Manifesto intro"),
    biography: safePlainString(10, 1200, "Biography"),
    location: safePlainString(2, 80, "Location"),
    focusArea: safePlainString(2, 80, "Focus area"),
    availabilityStatus: safePlainString(2, 100, "Availability status"),
    availableForWork: z.boolean(),
    pillars: z.array(pillarSchema).min(1).max(3),
    profilePhotoRef: optionalProfilePhotoRef.transform((v) => v ?? null),

    heroRoleTag: safePlainString(2, 80, "Hero role label"),
    heroHeadlineLine1: heroLine1Schema,
    heroHeadlineLine2: heroLine2Schema,
    heroIntro: safePlainString(8, 260, "Hero introduction"),
    heroCtaLabel: safePlainString(2, 40, "Hero CTA label"),
    heroCtaHref: z.enum(APPROVED_INTERNAL_DESTINATIONS),
    heroBadgeText: safePlainString(2, 80, "Hero edition label"),

    publicEmail: optionalPublicEmail.transform((v) => v ?? null),
    githubUrl: optionalApprovedSocialUrl(["github.com", "www.github.com"]).transform(
      (v) => v ?? null
    ),
    githubHandle: optionalPlainString(60, "GitHub handle").transform((v) => v ?? null),
    linkedinUrl: optionalApprovedSocialUrl([
      "linkedin.com",
      "www.linkedin.com",
    ]).transform((v) => v ?? null),
    extraSocialLinks: z.array(extraSocialLinkSchema).max(4).default([]),
    contactDescription: safePlainString(10, 300, "Contact description"),
  })
  .strict();

export type CmsProfileContent = z.infer<typeof cmsProfileContentSchema>;

export const cmsProfilePatchSchema = z
  .object({
    expectedDraftVersion: z.number().int().min(1),
    designation: safePlainString(2, 80, "Designation").optional(),
    aboutSubtitle: safePlainString(4, 160, "About subtitle").optional(),
    manifestoIntro: safePlainString(8, 280, "Manifesto intro").optional(),
    biography: safePlainString(10, 1200, "Biography").optional(),
    location: safePlainString(2, 80, "Location").optional(),
    focusArea: safePlainString(2, 80, "Focus area").optional(),
    availabilityStatus: safePlainString(2, 100, "Availability status").optional(),
    availableForWork: z.boolean().optional(),
    pillars: z.array(pillarSchema).min(1).max(3).optional(),
    profilePhotoRef: optionalProfilePhotoRef,

    heroRoleTag: safePlainString(2, 80, "Hero role label").optional(),
    heroHeadlineLine1: heroLine1Schema.optional(),
    heroHeadlineLine2: heroLine2Schema.optional(),
    heroIntro: safePlainString(8, 260, "Hero introduction").optional(),
    heroCtaLabel: safePlainString(2, 40, "Hero CTA label").optional(),
    heroCtaHref: z.enum(APPROVED_INTERNAL_DESTINATIONS).optional(),
    heroBadgeText: safePlainString(2, 80, "Hero edition label").optional(),

    publicEmail: optionalPublicEmail,
    githubUrl: optionalApprovedSocialUrl(["github.com", "www.github.com"]),
    githubHandle: optionalPlainString(60, "GitHub handle"),
    linkedinUrl: optionalApprovedSocialUrl(["linkedin.com", "www.linkedin.com"]),
    extraSocialLinks: z.array(extraSocialLinkSchema).max(4).optional(),
    contactDescription: safePlainString(10, 300, "Contact description").optional(),
  })
  .strict()
  .refine(
    (d) =>
      Object.keys(d).some((k) => k !== "expectedDraftVersion"),
    { message: "At least one profile field must be provided for update." }
  );

export const cmsHomepagePatchSchema = z
  .object({
    expectedDraftVersion: z.number().int().min(1),
    heroRoleTag: safePlainString(2, 80, "Hero role label").optional(),
    heroHeadlineLine1: heroLine1Schema.optional(),
    heroHeadlineLine2: heroLine2Schema.optional(),
    heroIntro: safePlainString(8, 260, "Hero introduction").optional(),
    heroCtaLabel: safePlainString(2, 40, "Hero CTA label").optional(),
    heroCtaHref: z.enum(APPROVED_INTERNAL_DESTINATIONS).optional(),
    heroBadgeText: safePlainString(2, 80, "Hero edition label").optional(),
  })
  .strict()
  .refine(
    (d) => Object.keys(d).some((k) => k !== "expectedDraftVersion"),
    { message: "At least one homepage field must be provided for update." }
  );

export const cmsSiteSettingsContentSchema = z
  .object({
    seoTitle: safePlainString(4, 90, "SEO title"),
    seoDescription: safePlainString(20, 220, "Meta description"),
    ogTitle: safePlainString(4, 90, "OpenGraph title"),
    ogDescription: safePlainString(20, 220, "OpenGraph description"),
    themePreset: z.enum(APPROVED_THEME_PRESETS),
    accentPreset: z.enum(APPROVED_ACCENT_PRESETS),
    showAbout: z.boolean(),
    showSkills: z.boolean(),
    showProjects: z.boolean(),
    showExperience: z.boolean(),
    showAchievements: z.boolean(),
  })
  .strict();

export type CmsSiteSettingsContent = z.infer<typeof cmsSiteSettingsContentSchema>;

export const cmsSiteSettingsPatchSchema = z
  .object({
    expectedDraftVersion: z.number().int().min(1),
    seoTitle: safePlainString(4, 90, "SEO title").optional(),
    seoDescription: safePlainString(20, 220, "Meta description").optional(),
    ogTitle: safePlainString(4, 90, "OpenGraph title").optional(),
    ogDescription: safePlainString(20, 220, "OpenGraph description").optional(),
    themePreset: z.enum(APPROVED_THEME_PRESETS).optional(),
    accentPreset: z.enum(APPROVED_ACCENT_PRESETS).optional(),
    showAbout: z.boolean().optional(),
    showSkills: z.boolean().optional(),
    showProjects: z.boolean().optional(),
    showExperience: z.boolean().optional(),
    showAchievements: z.boolean().optional(),
  })
  .strict()
  .refine(
    (d) => Object.keys(d).some((k) => k !== "expectedDraftVersion"),
    { message: "At least one settings field must be provided." }
  );

export const skillCategoryCreateSchema = z
  .object({
    layerKey: z.enum(APPROVED_ARSENAL_LAYERS),
    label: safePlainString(2, 48, "Category label"),
    shortLabel: safePlainString(2, 24, "Category short label"),
    iconKey: z.enum(APPROVED_CATEGORY_ICONS),
    accentHex: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Accent color must be #RRGGBB hex."),
    displayOrder: z.number().int().min(0).max(999).default(0),
    isVisibleInDraft: z.boolean().default(true),
  })
  .strict();

export const skillCategoryPatchSchema = z
  .object({
    expectedVersion: z.number().int().min(1),
    label: safePlainString(2, 48, "Category label").optional(),
    shortLabel: safePlainString(2, 24, "Category short label").optional(),
    iconKey: z.enum(APPROVED_CATEGORY_ICONS).optional(),
    accentHex: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/, "Accent color must be #RRGGBB hex.")
      .optional(),
    displayOrder: z.number().int().min(0).max(999).optional(),
    isVisibleInDraft: z.boolean().optional(),
  })
  .strict()
  .refine((d) => Object.keys(d).some((k) => k !== "expectedVersion"), {
    message: "At least one category field must be provided.",
  });

export const skillItemCreateSchema = z
  .object({
    categoryId: z.string().trim().min(8).max(64),
    name: safePlainString(1, 32, "Skill name"),
    iconKey: z.enum(APPROVED_TECH_ICON_KEYS),
    featured: z.boolean().default(false),
    displayOrder: z.number().int().min(0).max(999).default(0),
    isVisibleInDraft: z.boolean().default(true),
  })
  .strict();

export const skillItemPatchSchema = z
  .object({
    expectedVersion: z.number().int().min(1),
    categoryId: z.string().trim().min(8).max(64).optional(),
    name: safePlainString(1, 32, "Skill name").optional(),
    iconKey: z.enum(APPROVED_TECH_ICON_KEYS).optional(),
    featured: z.boolean().optional(),
    displayOrder: z.number().int().min(0).max(999).optional(),
    isVisibleInDraft: z.boolean().optional(),
  })
  .strict()
  .refine((d) => Object.keys(d).some((k) => k !== "expectedVersion"), {
    message: "At least one skill item field must be provided.",
  });

export const educationCreateSchema = z
  .object({
    institution: safePlainString(2, 140, "Institution"),
    degree: safePlainString(2, 120, "Degree"),
    fieldOfStudy: optionalPlainString(120, "Field of study").transform(
      (v) => v ?? null
    ),
    period: safePlainString(2, 60, "Period"),
    isCurrent: z.boolean().default(false),
    description: safePlainString(10, 800, "Description"),
    focusAreas: z.array(safePlainString(2, 40, "Focus area")).max(6).default([]),
    displayOrder: z.number().int().min(0).max(999).default(0),
    isVisibleInDraft: z.boolean().default(true),
  })
  .strict();

export const educationPatchSchema = z
  .object({
    expectedVersion: z.number().int().min(1),
    institution: safePlainString(2, 140, "Institution").optional(),
    degree: safePlainString(2, 120, "Degree").optional(),
    fieldOfStudy: optionalPlainString(120, "Field of study"),
    period: safePlainString(2, 60, "Period").optional(),
    isCurrent: z.boolean().optional(),
    description: safePlainString(10, 800, "Description").optional(),
    focusAreas: z.array(safePlainString(2, 40, "Focus area")).max(6).optional(),
    displayOrder: z.number().int().min(0).max(999).optional(),
    isVisibleInDraft: z.boolean().optional(),
  })
  .strict()
  .refine((d) => Object.keys(d).some((k) => k !== "expectedVersion"), {
    message: "At least one education field must be provided.",
  });

export const EMPLOYMENT_TYPES = [
  "FULL_TIME",
  "INTERNSHIP",
  "CONTRACT",
  "PART_TIME",
  "FREELANCE",
] as const;

export const experienceCreateSchema = z
  .object({
    organization: safePlainString(2, 140, "Organization"),
    role: safePlainString(2, 120, "Role"),
    employmentType: z.enum(EMPLOYMENT_TYPES).default("INTERNSHIP"),
    startPeriod: safePlainString(2, 40, "Start period"),
    endPeriod: optionalPlainString(40, "End period").transform((v) => v ?? null),
    isCurrent: z.boolean().default(false),
    location: optionalPlainString(80, "Location").transform((v) => v ?? null),
    description: safePlainString(10, 1200, "Description"),
    highlights: z.array(safePlainString(3, 180, "Highlight")).max(8).default([]),
    displayOrder: z.number().int().min(0).max(999).default(0),
    isVisibleInDraft: z.boolean().default(true),
  })
  .strict();

export const experiencePatchSchema = z
  .object({
    expectedVersion: z.number().int().min(1),
    organization: safePlainString(2, 140, "Organization").optional(),
    role: safePlainString(2, 120, "Role").optional(),
    employmentType: z.enum(EMPLOYMENT_TYPES).optional(),
    startPeriod: safePlainString(2, 40, "Start period").optional(),
    endPeriod: optionalPlainString(40, "End period"),
    isCurrent: z.boolean().optional(),
    location: optionalPlainString(80, "Location"),
    description: safePlainString(10, 1200, "Description").optional(),
    highlights: z.array(safePlainString(3, 180, "Highlight")).max(8).optional(),
    displayOrder: z.number().int().min(0).max(999).optional(),
    isVisibleInDraft: z.boolean().optional(),
  })
  .strict()
  .refine((d) => Object.keys(d).some((k) => k !== "expectedVersion"), {
    message: "At least one experience field must be provided.",
  });

const skillCategorySnapshotItemSchema = z
  .object({
    id: z.string().trim().min(1).max(64).optional(),
    layerKey: z.enum(APPROVED_ARSENAL_LAYERS),
    label: safePlainString(2, 48, "Category label"),
    shortLabel: safePlainString(2, 24, "Category short label"),
    iconKey: z.enum(APPROVED_CATEGORY_ICONS),
    accentHex: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Accent color must be #RRGGBB hex."),
    displayOrder: z.number().int().min(0).max(999),
    isVisibleInDraft: z.boolean().default(true),
  })
  .strict();

const skillItemSnapshotSchema = z
  .object({
    id: z.string().trim().min(1).max(64).optional(),
    categoryId: z.string().trim().min(1).max(64).optional(),
    categoryLayerKey: z.enum(APPROVED_ARSENAL_LAYERS),
    name: safePlainString(1, 32, "Skill name"),
    iconKey: z.enum(APPROVED_TECH_ICON_KEYS),
    featured: z.boolean().default(false),
    displayOrder: z.number().int().min(0).max(999),
    isVisibleInDraft: z.boolean().default(true),
  })
  .strict();

export const skillsCollectionSnapshotSchema = z
  .object({
    categories: z.array(skillCategorySnapshotItemSchema).max(12),
    items: z.array(skillItemSnapshotSchema).max(MAX_TOTAL_SKILLS),
  })
  .strict()
  .superRefine((snap, ctx) => {
    const layerSet = new Set<string>();
    const countsByLayer = new Map<string, number>();

    for (const cat of snap.categories) {
      if (layerSet.has(cat.layerKey)) {
        ctx.addIssue({
          code: "custom",
          message: `Duplicate layerKey "${cat.layerKey}" in skills snapshot.`,
        });
      }
      layerSet.add(cat.layerKey);
    }

    for (const item of snap.items) {
      if (!layerSet.has(item.categoryLayerKey)) {
        ctx.addIssue({
          code: "custom",
          message: `Skill "${item.name}" references unknown layerKey "${item.categoryLayerKey}".`,
        });
      }
      const nextCount = (countsByLayer.get(item.categoryLayerKey) ?? 0) + 1;
      countsByLayer.set(item.categoryLayerKey, nextCount);
      if (nextCount > MAX_SKILLS_PER_CATEGORY) {
        ctx.addIssue({
          code: "custom",
          message: `Category "${item.categoryLayerKey}" exceeds ${MAX_SKILLS_PER_CATEGORY} items in snapshot.`,
        });
      }
    }
  });

export const educationCollectionSnapshotSchema = z
  .object({
    entries: z
      .array(
        educationCreateSchema
          .extend({
            id: z.string().trim().min(1).max(64).optional(),
          })
          .strict()
      )
      .max(30),
  })
  .strict();

export const experienceCollectionSnapshotSchema = z
  .object({
    entries: z
      .array(
        experienceCreateSchema
          .extend({
            id: z.string().trim().min(1).max(64).optional(),
          })
          .strict()
      )
      .max(50),
  })
  .strict();

export const fullCmsCollectionSnapshotSchema = z
  .object({
    scope: z.enum(["collections", "all"]).optional(),
    publishedCategories: z.number().int().optional(),
    publishedSkills: z.number().int().optional(),
    publishedEducation: z.number().int().optional(),
    publishedExperience: z.number().int().optional(),
    deletedDraftRows: z.number().int().optional(),
    profilePublishedVersion: z.number().int().nullable().optional(),
    settingsPublishedVersion: z.number().int().nullable().optional(),
    skills: skillsCollectionSnapshotSchema.optional(),
    education: educationCollectionSnapshotSchema.optional(),
    experience: experienceCollectionSnapshotSchema.optional(),
  })
  .strict();

export const cmsRevisionRestoreBodySchema = z
  .object({
    expectedDraftVersion: z.number().int().min(1).optional(),
    expectedCollectionVersionSum: z.number().int().min(0).optional(),
  })
  .strict();

export type SkillsCollectionSnapshot = z.infer<typeof skillsCollectionSnapshotSchema>;
export type EducationCollectionSnapshot = z.infer<typeof educationCollectionSnapshotSchema>;
export type ExperienceCollectionSnapshot = z.infer<typeof experienceCollectionSnapshotSchema>;
