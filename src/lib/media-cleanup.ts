import { db } from "@/lib/db";
import {
  ACHIEVEMENT_ALLOWED_MIMES,
  ACHIEVEMENT_MEDIA_PREFIXES,
  PROFILE_MEDIA_PREFIXES,
  PROJECT_ALLOWED_MIMES,
  PROJECT_MEDIA_PREFIXES,
  isManagedPrivateBlobRef,
  validateManagedAssetReference,
  verifyManagedAssetForAttachment,
} from "@/lib/storage";
import type { AchievementCategoryValue } from "@/lib/validators";

export interface DeferredMediaCleanupResult {
  deferred: string[];
  skippedReferenced: string[];
  skippedProtected: string[];
}

export function getAchievementPrefixesForCategory(
  category?: AchievementCategoryValue
): readonly string[] {
  if (category === "HACKATHON") return ["achievements/hackathons/"];
  if (category === "INTERNSHIP") return ["achievements/internships/"];
  if (category === "COURSE" || category === "CERTIFICATION") {
    return ["achievements/certifications/"];
  }
  return ACHIEVEMENT_MEDIA_PREFIXES;
}

/**
 * Resolves and validates a project cover or screenshot attachment reference:
 * - Managed private Blob refs / pathnames must exist in Blob, live under projects/*,
 *   and carry an allowed raster image MIME (never PDF, never resumes/*).
 * - External HTTPS non-Blob URLs are kept untouched; foreign *.blob.vercel-storage.com URLs are rejected.
 */
export async function resolveVerifiedProjectMedia(
  ref: string | null | undefined
): Promise<string | null> {
  if (!ref) return null;
  const trimmed = ref.trim();
  if (!trimmed) return null;

  if (isManagedPrivateBlobRef(trimmed)) {
    const verified = await verifyManagedAssetForAttachment(trimmed, {
      allowedPrefixes: PROJECT_MEDIA_PREFIXES,
      allowedMimes: PROJECT_ALLOWED_MIMES,
    });
    return verified.assetRef;
  }

  return trimmed;
}

/**
 * Resolves and validates multiple project gallery screenshots preserving order.
 */
export async function resolveVerifiedProjectGallery(
  refs: readonly string[]
): Promise<string[]> {
  const verified: string[] = [];
  for (const item of refs) {
    const resolved = await resolveVerifiedProjectMedia(item);
    if (resolved) verified.push(resolved);
  }
  return verified;
}

/**
 * Resolves and validates an Achievement certificate attachment reference:
 * must exist in Blob under the category's matching achievements/* prefix
 * and returns canonical URL + verified MIME type.
 */
export async function resolveVerifiedAchievementCertificate(
  ref: string | null | undefined,
  category?: AchievementCategoryValue
): Promise<{ certificateUrl: string | null; certificateMime: string | null }> {
  if (!ref) {
    return { certificateUrl: null, certificateMime: null };
  }
  const trimmed = ref.trim();
  if (!trimmed) {
    return { certificateUrl: null, certificateMime: null };
  }

  const verified = await verifyManagedAssetForAttachment(trimmed, {
    allowedPrefixes: getAchievementPrefixesForCategory(category),
    allowedMimes: ACHIEVEMENT_ALLOWED_MIMES,
  });

  return {
    certificateUrl: verified.assetRef,
    certificateMime: verified.contentType,
  };
}

/**
 * Resolves and validates a CMS profile photograph attachment reference:
 * must exist in Blob under profiles/photos/* and carry PNG, JPEG, or WebP MIME.
 */
export async function resolveVerifiedProfilePhoto(
  ref: string | null | undefined
): Promise<string | null> {
  if (!ref) return null;
  const trimmed = ref.trim();
  if (!trimmed) return null;

  const verified = await verifyManagedAssetForAttachment(trimmed, {
    allowedPrefixes: PROFILE_MEDIA_PREFIXES,
    allowedMimes: PROJECT_ALLOWED_MIMES,
  });
  return verified.assetRef;
}

/**
 * Collects all currently active asset URLs & pathnames across Resume, Project, Achievement,
 * and CMS PortfolioProfile (both draft & published snapshots) so post-mutation cleanup
 * never removes any referenced asset or active resume.
 */
async function collectReferencedAssetKeys(): Promise<Set<string>> {
  const [resumes, projects, achievements, profiles] = await Promise.all([
    db.resume.findMany({ select: { url: true } }),
    db.project.findMany({ select: { image: true, screenshots: true } }),
    db.achievement.findMany({ select: { certificateUrl: true } }),
    db.portfolioProfile.findMany({ select: { draftJson: true, publishedJson: true } }),
  ]);

  const keys = new Set<string>();
  const addRef = (raw: string | null | undefined) => {
    if (!raw) return;
    keys.add(raw);
    try {
      const checked = validateManagedAssetReference(raw, { allowPublicBlobHost: true });
      keys.add(checked.target);
      keys.add(checked.pathname);
    } catch {
      // Ignore non-Blob external URLs / legacy local paths cleanly
    }
  };

  for (const r of resumes) addRef(r.url);
  for (const p of projects) {
    addRef(p.image);
    for (const s of p.screenshots) addRef(s);
  }
  for (const a of achievements) addRef(a.certificateUrl);
  for (const prof of profiles) {
    const extractPhoto = (json: unknown) => {
      if (json && typeof json === "object" && !Array.isArray(json)) {
        const photo = (json as Record<string, unknown>).profilePhotoRef;
        if (typeof photo === "string") addRef(photo);
      }
    };
    extractPhoto(prof.draftJson);
    extractPhoto(prof.publishedJson);
  }

  return keys;
}

/**
 * Identifies unreferenced Blob assets belonging strictly to the caller's allowed scope prefixes
 * and intentionally DEFERS physical Blob deletion out of inline CRUD handlers so concurrent
 * attachment vs deletion requests can never race into deleting an attached asset.
 *
 * Protected prefixes (such as resumes/*), out-of-scope assets, and still-referenced assets
 * are never queued for deletion.
 */
export async function deleteUnusedScopedAssets(
  candidateRefs: readonly (string | null | undefined)[],
  allowedScopePrefixes: readonly string[]
): Promise<DeferredMediaCleanupResult> {
  const result: DeferredMediaCleanupResult = {
    deferred: [],
    skippedReferenced: [],
    skippedProtected: [],
  };

  const uniqueCandidates = Array.from(
    new Set(
      candidateRefs.filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    )
  );
  if (uniqueCandidates.length === 0) return result;

  try {
    const referencedKeys = await collectReferencedAssetKeys();

    for (const candidate of uniqueCandidates) {
      let validated;
      try {
        validated = validateManagedAssetReference(candidate, { allowPublicBlobHost: true });
      } catch {
        continue;
      }

      // Hard defense: never queue resumes/ or assets outside the caller's prefix scope
      if (
        validated.pathname.startsWith("resumes/") ||
        !allowedScopePrefixes.some((p) => validated.pathname.startsWith(p))
      ) {
        result.skippedProtected.push(validated.pathname);
        continue;
      }

      if (
        referencedKeys.has(candidate) ||
        referencedKeys.has(validated.target) ||
        referencedKeys.has(validated.pathname)
      ) {
        result.skippedReferenced.push(validated.pathname);
        continue;
      }

      // Intentionally defer hard deletion rather than calling del() inline against a shared store
      result.deferred.push(validated.pathname);
    }

    if (result.deferred.length > 0) {
      console.info(
        `[media-cleanup] Deferred hard deletion for ${result.deferred.length} detached asset(s).`
      );
    }
  } catch (cleanupError) {
    console.warn("Deferred post-mutation Blob lookup:", cleanupError);
  }

  return result;
}

export async function deleteUnusedProjectAssets(
  candidateRefs: readonly (string | null | undefined)[]
): Promise<DeferredMediaCleanupResult> {
  return deleteUnusedScopedAssets(candidateRefs, PROJECT_MEDIA_PREFIXES);
}

export async function deleteUnusedAchievementAssets(
  candidateRefs: readonly (string | null | undefined)[]
): Promise<DeferredMediaCleanupResult> {
  return deleteUnusedScopedAssets(candidateRefs, ACHIEVEMENT_MEDIA_PREFIXES);
}
