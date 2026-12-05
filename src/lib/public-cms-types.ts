import {
  APPROVED_ACCENT_PRESETS,
  APPROVED_INTERNAL_DESTINATIONS,
  APPROVED_SOCIAL_HOSTS,
  APPROVED_THEME_PRESETS,
  PROTECTED_IDENTITY,
} from "@/lib/cms-identity";

export type PublicCmsStatus =
  | "published"
  | "draft_only"
  | "uninitialized"
  | "unavailable";

export type PublicThemePreset = (typeof APPROVED_THEME_PRESETS)[number];
export type PublicAccentPreset = (typeof APPROVED_ACCENT_PRESETS)[number];
export type PublicInternalDestination =
  (typeof APPROVED_INTERNAL_DESTINATIONS)[number];

export interface PublicCmsPillar {
  tag: string;
  title: string;
  text: string;
}

export interface PublicCmsExtraLink {
  label: string;
  url: string;
}

export interface PublicCmsHeroData {
  hasPublishedProfile: boolean;
  roleTag: string;
  headlineLine1: string;
  headlineLine2: string;
  intro: string | null;
  ctaLabel: string;
  ctaHref: PublicInternalDestination;
  badgeText: string;
}

export interface PublicCmsAboutData {
  hasPublishedProfile: boolean;
  designation: string | null;
  aboutSubtitle: string | null;
  manifestoIntro: string | null;
  biography: string | null;
  location: string | null;
  focusArea: string | null;
  availabilityStatus: string | null;
  availableForWork: boolean;
  pillars: PublicCmsPillar[];
  hasProfilePhoto: boolean;
  profilePhotoUrl: string | null;
}

export interface PublicCmsSkillItem {
  id: string;
  name: string;
  iconKey: string;
  featured: boolean;
  displayOrder: number;
}

export interface PublicCmsSkillCategory {
  id: string;
  layerKey: string;
  label: string;
  shortLabel: string;
  iconKey: string;
  accentHex: string;
  displayOrder: number;
  items: PublicCmsSkillItem[];
}

export interface PublicCmsEducation {
  id: string;
  institution: string;
  degree: string;
  fieldOfStudy: string | null;
  period: string;
  isCurrent: boolean;
  description: string;
  focusAreas: string[];
  displayOrder: number;
}

export interface PublicCmsExperience {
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
}

export interface PublicCmsContactData {
  hasPublishedProfile: boolean;
  publicEmail: string | null;
  githubUrl: string | null;
  githubHandle: string | null;
  linkedinUrl: string | null;
  extraSocialLinks: PublicCmsExtraLink[];
  contactDescription: string | null;
  availabilityStatus: string | null;
  availableForWork: boolean;
}

export interface PublicCmsThemeData {
  themePreset: PublicThemePreset;
  accentPreset: PublicAccentPreset;
}

export interface PublicCmsVisibilityData {
  showAbout: boolean;
  showSkills: boolean;
  showProjects: boolean;
  showExperience: boolean;
  showAchievements: boolean;
}

export interface PublicCmsSeoData {
  title: string;
  description: string;
  ogTitle: string;
  ogDescription: string;
}

export interface PublicCmsViewModel {
  status: PublicCmsStatus;
  protectedIdentity: typeof PROTECTED_IDENTITY;
  hero: PublicCmsHeroData;
  about: PublicCmsAboutData;
  skills: PublicCmsSkillCategory[];
  education: PublicCmsEducation[];
  experience: PublicCmsExperience[];
  contact: PublicCmsContactData;
  theme: PublicCmsThemeData;
  visibility: PublicCmsVisibilityData;
  seo: PublicCmsSeoData;
}

export interface PublicCmsRawPayload {
  status: PublicCmsStatus;
  protectedIdentity: typeof PROTECTED_IDENTITY;
  profile: {
    designation: string;
    aboutSubtitle: string;
    manifestoIntro: string;
    biography: string;
    location: string;
    focusArea: string;
    availabilityStatus: string;
    availableForWork: boolean;
    pillars: PublicCmsPillar[];
    heroRoleTag: string;
    heroHeadlineLine1: string;
    heroHeadlineLine2: string;
    heroIntro: string;
    heroCtaLabel: string;
    heroCtaHref: string;
    heroBadgeText: string;
    publicEmail: string | null;
    githubUrl: string | null;
    githubHandle: string | null;
    linkedinUrl: string | null;
    extraSocialLinks: PublicCmsExtraLink[];
    contactDescription: string;
    hasProfilePhoto: boolean;
    profilePhotoUrl: string | null;
  } | null;
  settings: {
    seoTitle: string;
    seoDescription: string;
    ogTitle: string;
    ogDescription: string;
    themePreset: string;
    accentPreset: string;
    showAbout: boolean;
    showSkills: boolean;
    showProjects: boolean;
    showExperience: boolean;
    showAchievements: boolean;
  } | null;
  skills: PublicCmsSkillCategory[];
  education: PublicCmsEducation[];
  experience: PublicCmsExperience[];
}

const APPROVED_DEST_SET = new Set<string>(APPROVED_INTERNAL_DESTINATIONS);
const APPROVED_THEME_SET = new Set<string>(APPROVED_THEME_PRESETS);
const APPROVED_ACCENT_SET = new Set<string>(APPROVED_ACCENT_PRESETS);
const APPROVED_SOCIAL_HOST_SET = new Set<string>(APPROVED_SOCIAL_HOSTS);

export function sanitizePublicSocialHref(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return null;
    if (!APPROVED_SOCIAL_HOST_SET.has(parsed.hostname.toLowerCase())) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function sanitizePublicEmail(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 254) return null;
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(trimmed)) return null;
  return trimmed;
}

export function sanitizeInternalHref(
  raw: string | null | undefined,
  visibility: PublicCmsVisibilityData
): PublicInternalDestination {
  const candidate = raw && APPROVED_DEST_SET.has(raw) ? (raw as PublicInternalDestination) : "#projects";
  if (candidate === "#about" && !visibility.showAbout) return "#contact";
  if (candidate === "#skills" && !visibility.showSkills) return "#contact";
  if (candidate === "#projects" && !visibility.showProjects) return "#contact";
  if (candidate === "#experience" && !visibility.showExperience) return "#contact";
  if (candidate === "#achievements" && !visibility.showAchievements) return "#contact";
  return candidate;
}

const DEFAULT_SEO_TITLE = "Ankit Yadav | Software Engineer & Web Architect";
const DEFAULT_SEO_DESC =
  "Portfolio of Ankit Yadav — interactive software architecture, backend systems, and 3D web engineering.";

export function resolvePublicCmsViewModel(
  payload: PublicCmsRawPayload
): PublicCmsViewModel {
  const settings = payload.status === "published" ? payload.settings : null;
  const profile = payload.status === "published" ? payload.profile : null;

  const theme: PublicCmsThemeData = {
    themePreset:
      settings && APPROVED_THEME_SET.has(settings.themePreset)
        ? (settings.themePreset as PublicThemePreset)
        : "cinematic-dark",
    accentPreset:
      settings && APPROVED_ACCENT_SET.has(settings.accentPreset)
        ? (settings.accentPreset as PublicAccentPreset)
        : "electric-cyan",
  };

  const visibility: PublicCmsVisibilityData = {
    showAbout: settings ? settings.showAbout : true,
    showSkills: settings ? settings.showSkills : true,
    showProjects: settings ? settings.showProjects : true,
    showExperience: settings ? settings.showExperience : true,
    showAchievements: settings ? settings.showAchievements : true,
  };

  const seo: PublicCmsSeoData = {
    title: settings?.seoTitle?.trim() || DEFAULT_SEO_TITLE,
    description: settings?.seoDescription?.trim() || DEFAULT_SEO_DESC,
    ogTitle: settings?.ogTitle?.trim() || settings?.seoTitle?.trim() || DEFAULT_SEO_TITLE,
    ogDescription:
      settings?.ogDescription?.trim() ||
      settings?.seoDescription?.trim() ||
      DEFAULT_SEO_DESC,
  };

  if (profile) {
    const githubUrl = sanitizePublicSocialHref(profile.githubUrl);
    const linkedinUrl = sanitizePublicSocialHref(profile.linkedinUrl);
    const publicEmail = sanitizePublicEmail(profile.publicEmail);
    const extraSocialLinks = (profile.extraSocialLinks ?? [])
      .map((link) => {
        const url = sanitizePublicSocialHref(link.url);
        const label = link.label?.trim();
        return url && label ? { label, url } : null;
      })
      .filter((v): v is PublicCmsExtraLink => v !== null);

    return {
      status: payload.status,
      protectedIdentity: PROTECTED_IDENTITY,
      hero: {
        hasPublishedProfile: true,
        roleTag: profile.heroRoleTag,
        headlineLine1: profile.heroHeadlineLine1,
        headlineLine2: profile.heroHeadlineLine2,
        intro: profile.heroIntro,
        ctaLabel: profile.heroCtaLabel,
        ctaHref: sanitizeInternalHref(profile.heroCtaHref, visibility),
        badgeText: profile.heroBadgeText,
      },
      about: {
        hasPublishedProfile: true,
        designation: profile.designation,
        aboutSubtitle: profile.aboutSubtitle,
        manifestoIntro: profile.manifestoIntro,
        biography: profile.biography,
        location: profile.location,
        focusArea: profile.focusArea,
        availabilityStatus: profile.availabilityStatus,
        availableForWork: profile.availableForWork,
        pillars: profile.pillars.slice(0, 3),
        hasProfilePhoto: profile.hasProfilePhoto,
        profilePhotoUrl: profile.hasProfilePhoto ? profile.profilePhotoUrl : null,
      },
      skills: payload.skills,
      education: payload.education,
      experience: payload.experience,
      contact: {
        hasPublishedProfile: true,
        publicEmail,
        githubUrl,
        githubHandle: githubUrl ? profile.githubHandle || null : null,
        linkedinUrl,
        extraSocialLinks,
        contactDescription: profile.contactDescription,
        availabilityStatus: profile.availabilityStatus,
        availableForWork: profile.availableForWork,
      },
      theme,
      visibility,
      seo,
    };
  }

  // Explicitly unpublished, draft_only, uninitialized, or unavailable state:
  // Never resurrect outdated personal copy or leak draft fields.
  const neutralCtaHref = sanitizeInternalHref("#projects", visibility);
  return {
    status: payload.status,
    protectedIdentity: PROTECTED_IDENTITY,
    hero: {
      hasPublishedProfile: false,
      roleTag:
        payload.status === "uninitialized"
          ? "SOFTWARE ENGINEER"
          : "PORTFOLIO STUDIO",
      headlineLine1: "",
      headlineLine2: "",
      intro: null,
      ctaLabel: visibility.showProjects ? "View Projects" : "Get In Touch",
      ctaHref: neutralCtaHref,
      badgeText: PROTECTED_IDENTITY.brandCode,
    },
    about: {
      hasPublishedProfile: false,
      designation: null,
      aboutSubtitle: null,
      manifestoIntro: null,
      biography: null,
      location: null,
      focusArea: null,
      availabilityStatus: null,
      availableForWork: false,
      pillars: [],
      hasProfilePhoto: false,
      profilePhotoUrl: null,
    },
    skills: payload.status === "published" ? payload.skills : [],
    education: payload.status === "published" ? payload.education : [],
    experience: payload.status === "published" ? payload.experience : [],
    contact: {
      hasPublishedProfile: false,
      publicEmail: null,
      githubUrl: null,
      githubHandle: null,
      linkedinUrl: null,
      extraSocialLinks: [],
      contactDescription: null,
      availabilityStatus: null,
      availableForWork: false,
    },
    theme,
    visibility,
    seo,
  };
}
