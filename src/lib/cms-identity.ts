export const PROTECTED_IDENTITY = {
  ownerName: "Ankit Yadav",
  ownerNameUpper: "ANKIT YADAV",
  brandMark: "AY.",
  brandCode: "AY // 2026",
  creatorCredit: "Designed & Built by Ankit Yadav © 2026",
  titleTemplate: "%s | Ankit Yadav",
  ogSiteName: "Ankit Yadav",
  ogType: "website",
  ogLocale: "en_US",
} as const;

export class ProtectedIdentityError extends Error {
  readonly code = "PROTECTED_IDENTITY_FIELD";
  readonly status = 400;
  readonly rejectedField: string;

  constructor(rejectedField: string) {
    super(
      `Field "${rejectedField}" is protected by server policy and cannot be modified.`
    );
    this.name = "ProtectedIdentityError";
    this.rejectedField = rejectedField;
  }
}

const RESERVED_KEYS_NORMALIZED = new Set([
  "fullname",
  "ownername",
  "displayname",
  "authorname",
  "creator",
  "creatorcredit",
  "brand",
  "brandmark",
  "monogram",
  "aymonogram",
  "adminemail",
  "emailidentity",
  "password",
  "passwordhash",
  "secret",
  "jwtsecret",
  "totpsecret",
  "totpsecretenc",
  "totppendingenc",
  "totpenabled",
  "encryptionkey",
  "totpencryptionkey",
  "auditlogsalt",
  "databaseurl",
  "blobtoken",
  "blobreadwritetoken",
  "resendapikey",
  "contactemail",
  "productiondomain",
  "siteurl",
  "nextpublicsiteurl",
  "sessionversion",
  "customhtml",
  "customcss",
  "customjs",
  "customscript",
  "rawhtml",
  "rawsvg",
  "script",
  "publishedjson",
  "publishedsnapshot",
  "publishedversion",
  "publishedat",
  "createdat",
  "updatedat",
  "ogtype",
  "oglocale",
  "ogsitename",
  "titletemplate",
]);

function normalizeKey(key: string): string {
  return key.replace(/[-_]/g, "").toLowerCase();
}

/**
 * Recursively inspects client JSON payloads for any protected identity, system,
 * credential, infrastructure, or arbitrary executable-content property names.
 */
export function assertNoProtectedOrReservedFields(
  value: unknown,
  opts?: { allowSkillNameField?: boolean; allowExperienceRoleField?: boolean },
  depth = 0
): void {
  if (depth > 8 || value === null || typeof value !== "object") {
    return;
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      assertNoProtectedOrReservedFields(item, opts, depth + 1);
    }
    return;
  }

  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    const normalized = normalizeKey(key);
    if (
      RESERVED_KEYS_NORMALIZED.has(normalized) ||
      (normalized === "name" && !opts?.allowSkillNameField) ||
      (normalized === "role" && !opts?.allowExperienceRoleField)
    ) {
      throw new ProtectedIdentityError(key);
    }
    assertNoProtectedOrReservedFields(nested, opts, depth + 1);
  }
}

export function isProtectedIdentityError(
  error: unknown
): error is ProtectedIdentityError {
  return error instanceof ProtectedIdentityError;
}

export const APPROVED_INTERNAL_DESTINATIONS = [
  "#home",
  "#about",
  "#skills",
  "#projects",
  "#experience",
  "#achievements",
  "#contact",
] as const;

export const APPROVED_THEME_PRESETS = [
  "cinematic-dark",
  "obsidian-contrast",
] as const;

export const APPROVED_ACCENT_PRESETS = [
  "electric-cyan",
  "royal-indigo",
  "violet-prism",
] as const;

export const APPROVED_ARSENAL_LAYERS = [
  "languages",
  "frontend",
  "backend",
  "databases",
  "cloud",
  "tools",
] as const;

export type ApprovedArsenalLayer = (typeof APPROVED_ARSENAL_LAYERS)[number];

export const APPROVED_CATEGORY_ICONS = [
  "monitor",
  "server",
  "database",
  "terminal",
  "cpu",
  "cloud",
] as const;

export const APPROVED_TECH_ICON_KEYS = [
  "JavaScript",
  "Python",
  "Java",
  "HTML5",
  "CSS3",
  "Tailwind CSS",
  "React",
  "Next.js",
  "FastAPI",
  "Node.js",
  "REST APIs",
  "PostgreSQL",
  "MySQL",
  "MongoDB",
  "AWS",
  "Git",
  "GitHub",
  "VS Code",
  "Postman",
  "GenericCode",
] as const;

export const APPROVED_SOCIAL_HOSTS = [
  "github.com",
  "www.github.com",
  "linkedin.com",
  "www.linkedin.com",
  "x.com",
  "www.x.com",
  "twitter.com",
  "www.twitter.com",
  "youtube.com",
  "www.youtube.com",
  "leetcode.com",
  "www.leetcode.com",
  "kaggle.com",
  "www.kaggle.com",
  "medium.com",
  "dev.to",
  "codepen.io",
  "dribbble.com",
  "behance.net",
  "www.behance.net",
  "stackoverflow.com",
] as const;

export const CMS_UNSUPPORTED_SETTINGS_DOCUMENTATION = [
  {
    key: "ownerIdentity",
    reason:
      "Portfolio owner name, AY brand monogram, and copyright credits are protected server constants.",
  },
  {
    key: "sectionOrder",
    reason:
      "Scroll choreography, GSAP ScrollTriggers, and narrative section order remain developer-controlled.",
  },
  {
    key: "threeJsAndMotionConfig",
    reason:
      "Hero/Arsenal WebGL geometry, shaders, lighting, and GSAP timelines cannot be edited via CMS.",
  },
  {
    key: "customCode",
    reason:
      "Arbitrary HTML, CSS, JavaScript, and custom SVG markup are strictly disallowed.",
  },
] as const;

export const MAX_SKILLS_PER_CATEGORY = 8;
export const MAX_TOTAL_SKILLS = 36;
