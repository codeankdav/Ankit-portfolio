export type AdminSection =
  | "overview"
  | "profile"
  | "homepage"
  | "social"
  | "skills"
  | "education-experience"
  | "projects"
  | "achievements"
  | "resume"
  | "messages"
  | "settings"
  | "preview"
  | "revisions"
  | "security"
  | "activity";

export type SensitiveActionType =
  | "MFA_REPLACE"
  | "MFA_DISABLE"
  | "RECOVERY_REGENERATE"
  | "PASSWORD_CHANGE"
  | "SESSIONS_REVOKE_OTHER"
  | "SESSIONS_REVOKE_ALL"
  | "RESUME_REPLACE"
  | "RESUME_PUBLISH"
  | "RESUME_RESTORE"
  | "CMS_PROFILE_PUBLISH"
  | "CMS_SETTINGS_PUBLISH"
  | "CMS_UNPUBLISH"
  | "CMS_REVISION_RESTORE";

export interface AdminSessionInfo {
  id: string;
  isCurrent: boolean;
  ipHash: string | null;
  userAgentSummary: string | null;
  lastSeenAt: string;
  expiresAt: string;
  createdAt: string;
}

export interface AdminSecurityState {
  account: {
    id: string;
    email: string;
    totpEnabled: boolean;
    updatedAt: string;
    pendingSetupMode: string | null;
    pendingSetupExpiresAt: string | null;
    remainingRecoveryCodes: number;
    restrictedOnboarding: boolean;
  };
  configuration: {
    totpKeyConfigured: boolean;
    auditSaltConfigured: boolean;
  };
  sessions: AdminSessionInfo[];
}

export interface AdminAuditLogEntry {
  id: string;
  action: string;
  resourceType: string | null;
  resourceId: string | null;
  summary: string;
  metadata: Record<string, unknown> | null;
  ipHash: string | null;
  success: boolean;
  createdAt: string;
}

export type AchievementCategory =
  | "HACKATHON"
  | "INTERNSHIP"
  | "COURSE"
  | "CERTIFICATION";

export type UploadPurpose =
  | "PROJECT_COVER"
  | "PROJECT_GALLERY"
  | "HACKATHON_CERTIFICATE"
  | "INTERNSHIP_CERTIFICATE"
  | "COURSE_CERTIFICATE"
  | "PROFESSIONAL_CERTIFICATE"
  | "PROFILE_PHOTO";

export interface AdminProject {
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
  createdAt: string;
  updatedAt: string;
}

export interface AdminAchievement {
  id: string;
  title: string;
  category: AchievementCategory;
  issuingOrganization: string | null;
  issueDate: string | null;
  credentialId: string | null;
  verificationUrl: string | null;
  certificateUrl: string | null;
  certificateMime: string | null;
  description: string | null;
  featured: boolean;
  published: boolean;
  displayOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminMessage {
  id: string;
  name: string;
  email: string;
  subject: string;
  message: string;
  read: boolean;
  createdAt: string;
}

export interface AdminResumeSummary {
  id: string;
  filename: string;
  createdAt: string;
  updatedAt?: string;
}

export interface UploadedAssetMetadata {
  assetRef: string;
  pathname: string;
  filename: string;
  mimeType: string;
  size: number;
  purpose: UploadPurpose;
  previewUrl: string;
}

export const ACHIEVEMENT_CATEGORY_LABELS: Record<AchievementCategory, string> = {
  HACKATHON: "Hackathon",
  INTERNSHIP: "Internship",
  COURSE: "Course",
  CERTIFICATION: "Certification",
};

export function getUploadPurposeForAchievementCategory(
  category: AchievementCategory
): UploadPurpose {
  switch (category) {
    case "HACKATHON":
      return "HACKATHON_CERTIFICATE";
    case "INTERNSHIP":
      return "INTERNSHIP_CERTIFICATE";
    case "COURSE":
      return "COURSE_CERTIFICATE";
    case "CERTIFICATION":
    default:
      return "PROFESSIONAL_CERTIFICATE";
  }
}

export function extractStoragePathname(ref: string | null | undefined): string | null {
  if (!ref) return null;
  const trimmed = ref.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.hostname.toLowerCase().endsWith(".blob.vercel-storage.com")) {
        return decodeURIComponent(parsed.pathname).replace(/^\/+/, "");
      }
      return null;
    } catch {
      return null;
    }
  }
  const clean = trimmed.replace(/^\/+/, "");
  if (
    clean.startsWith("projects/") ||
    clean.startsWith("achievements/") ||
    clean.startsWith("profiles/") ||
    clean.startsWith("resumes/")
  ) {
    return clean;
  }
  return null;
}

export function isManagedBlobAssetRef(ref: string | null | undefined): boolean {
  return extractStoragePathname(ref) !== null;
}

/**
 * Resolves a safe admin preview URL:
 * - Private Vercel Blob URLs & managed pathnames stream through authenticated /api/admin/upload?asset=...
 * - Plain non-Blob HTTPS external URLs render directly without touching private Blob credentials
 */
export function resolveAdminAssetPreviewSrc(ref: string | null | undefined): string | null {
  if (!ref) return null;
  const trimmed = ref.trim();
  if (!trimmed) return null;

  const pathname = extractStoragePathname(trimmed);
  if (pathname) {
    return `/api/admin/upload?asset=${encodeURIComponent(pathname)}`;
  }

  if (/^https:\/\//i.test(trimmed)) {
    return trimmed;
  }

  return null;
}

/**
 * Checks whether an attached certificate Blob pathname matches the selected AchievementCategory prefix.
 */
export function isCertificateCompatibleWithCategory(
  certificateRef: string | null | undefined,
  category: AchievementCategory
): boolean {
  if (!certificateRef || !certificateRef.trim()) return true;
  const pathname = extractStoragePathname(certificateRef);
  if (!pathname) return false;
  if (category === "HACKATHON") return pathname.startsWith("achievements/hackathons/");
  if (category === "INTERNSHIP") return pathname.startsWith("achievements/internships/");
  return pathname.startsWith("achievements/certifications/");
}

export function slugifyProjectTitle(title: string): string {
  return title
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function formatAdminDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function toDateInputValue(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toISOString().slice(0, 10);
}
