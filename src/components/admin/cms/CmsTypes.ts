import type {
  APPROVED_ACCENT_PRESETS,
  APPROVED_ARSENAL_LAYERS,
  APPROVED_CATEGORY_ICONS,
  APPROVED_INTERNAL_DESTINATIONS,
  APPROVED_TECH_ICON_KEYS,
  APPROVED_THEME_PRESETS,
} from "@/lib/cms-identity";

export type CmsThemePreset = (typeof APPROVED_THEME_PRESETS)[number];
export type CmsAccentPreset = (typeof APPROVED_ACCENT_PRESETS)[number];
export type CmsInternalDestination = (typeof APPROVED_INTERNAL_DESTINATIONS)[number];
export type CmsArsenalLayer = (typeof APPROVED_ARSENAL_LAYERS)[number];
export type CmsCategoryIcon = (typeof APPROVED_CATEGORY_ICONS)[number];
export type CmsTechIconKey = (typeof APPROVED_TECH_ICON_KEYS)[number];

export interface CmsProtectedIdentity {
  ownerName: string;
  ownerNameUpper: string;
  brandMark: string;
  brandCode: string;
  creatorCredit: string;
  titleTemplate: string;
  ogSiteName: string;
  ogType: string;
  ogLocale: string;
}

export interface CmsPillar {
  tag: string;
  title: string;
  text: string;
}

export interface CmsExtraSocialLink {
  label: string;
  url: string;
}

export interface CmsProfileContentDto {
  designation: string;
  aboutSubtitle: string;
  manifestoIntro: string;
  biography: string;
  location: string;
  focusArea: string;
  availabilityStatus: string;
  availableForWork: boolean;
  pillars: CmsPillar[];
  profilePhotoRef: string | null;

  heroRoleTag: string;
  heroHeadlineLine1: string;
  heroHeadlineLine2: string;
  heroIntro: string;
  heroCtaLabel: string;
  heroCtaHref: CmsInternalDestination;
  heroBadgeText: string;

  publicEmail: string | null;
  githubUrl: string | null;
  githubHandle: string | null;
  linkedinUrl: string | null;
  extraSocialLinks: CmsExtraSocialLink[];
  contactDescription: string;
}

export interface CmsPublishedProfileDto
  extends Omit<CmsProfileContentDto, "profilePhotoRef"> {
  hasProfilePhoto: boolean;
  profilePhotoUrl: string | null;
}

export interface CmsDraftProfileDto extends CmsProfileContentDto {
  profilePhotoPreviewUrl: string | null;
}

export interface AdminCmsProfileState {
  id: string;
  protectedIdentity: CmsProtectedIdentity;
  draftVersion: number;
  publishedVersion: number;
  isPublished: boolean;
  hasUnpublishedChanges: boolean;
  publishedAt: string | null;
  updatedAt: string;
  draft: CmsDraftProfileDto;
  published: CmsPublishedProfileDto | null;
}

export interface CmsSiteSettingsDto {
  seoTitle: string;
  seoDescription: string;
  ogTitle: string;
  ogDescription: string;
  themePreset: CmsThemePreset;
  accentPreset: CmsAccentPreset;
  showAbout: boolean;
  showSkills: boolean;
  showProjects: boolean;
  showExperience: boolean;
  showAchievements: boolean;
}

export interface AdminCmsSettingsState {
  id: string;
  draftVersion: number;
  publishedVersion: number;
  isPublished: boolean;
  hasUnpublishedChanges: boolean;
  publishedAt: string | null;
  updatedAt: string;
  draft: CmsSiteSettingsDto;
  published: CmsSiteSettingsDto | null;
}

export interface CmsSkillItemRow {
  id: string;
  categoryId: string;
  name: string;
  iconKey: string;
  featured: boolean;
  displayOrder: number;
  isVisibleInDraft: boolean;
  deletedInDraft: boolean;
  isPublished: boolean;
  publishedSnapshot: Record<string, unknown> | null;
  publishedAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface CmsSkillCategoryRow {
  id: string;
  layerKey: CmsArsenalLayer;
  label: string;
  shortLabel: string;
  iconKey: CmsCategoryIcon;
  accentHex: string;
  displayOrder: number;
  isVisibleInDraft: boolean;
  deletedInDraft: boolean;
  isPublished: boolean;
  publishedSnapshot: Record<string, unknown> | null;
  publishedAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  skills: CmsSkillItemRow[];
}

export interface CmsEducationRow {
  id: string;
  institution: string;
  degree: string;
  fieldOfStudy: string | null;
  period: string;
  isCurrent: boolean;
  description: string;
  focusAreas: string[];
  displayOrder: number;
  isVisibleInDraft: boolean;
  deletedInDraft: boolean;
  isPublished: boolean;
  publishedSnapshot: Record<string, unknown> | null;
  publishedAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export type CmsEmploymentType =
  | "FULL_TIME"
  | "INTERNSHIP"
  | "CONTRACT"
  | "PART_TIME"
  | "FREELANCE";

export interface CmsExperienceRow {
  id: string;
  organization: string;
  role: string;
  employmentType: CmsEmploymentType;
  startPeriod: string;
  endPeriod: string | null;
  isCurrent: boolean;
  location: string | null;
  description: string;
  highlights: string[];
  displayOrder: number;
  isVisibleInDraft: boolean;
  deletedInDraft: boolean;
  isPublished: boolean;
  publishedSnapshot: Record<string, unknown> | null;
  publishedAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface CmsRevisionRecord {
  id: string;
  entityType: string;
  entityId: string;
  revisionNumber: number;
  changeType: string;
  summary: string;
  snapshotJson: unknown;
  createdAt: string;
}

export interface CmsUnsupportedControlDoc {
  key: string;
  reason: string;
}

export interface AdminCmsPreviewPayload {
  mode: string;
  protectedIdentity: CmsProtectedIdentity;
  profile: AdminCmsProfileState | null;
  settings: AdminCmsSettingsState | null;
  skills: Array<{
    id: string;
    layerKey: CmsArsenalLayer;
    label: string;
    shortLabel: string;
    iconKey: CmsCategoryIcon;
    accentHex: string;
    displayOrder: number;
    isVisibleInDraft: boolean;
    isPublished: boolean;
    version: number;
    hasUnpublishedChanges: boolean;
    items: Array<{
      id: string;
      categoryId: string;
      name: string;
      iconKey: string;
      featured: boolean;
      displayOrder: number;
      isVisibleInDraft: boolean;
      isPublished: boolean;
      version: number;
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
    isVisibleInDraft: boolean;
    isPublished: boolean;
    version: number;
  }>;
  experience: Array<{
    id: string;
    organization: string;
    role: string;
    employmentType: CmsEmploymentType;
    startPeriod: string;
    endPeriod: string | null;
    isCurrent: boolean;
    location: string | null;
    description: string;
    highlights: string[];
    displayOrder: number;
    isVisibleInDraft: boolean;
    isPublished: boolean;
    version: number;
  }>;
  unsupportedControls: readonly CmsUnsupportedControlDoc[];
}

export const EMPLOYMENT_TYPE_LABELS: Record<CmsEmploymentType, string> = {
  FULL_TIME: "Full-Time",
  INTERNSHIP: "Internship",
  CONTRACT: "Contract",
  PART_TIME: "Part-Time",
  FREELANCE: "Freelance",
};

export const UNSAFE_MARKUP_CLIENT_REGEX =
  /<\s*\/?\s*[a-z!][^>]*>|javascript\s*:|vbscript\s*:|data\s*:\s*text\/html|on(?:load|error|click|mouseover|focus)\s*=/i;

export function countPlainWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}
