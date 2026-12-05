import { cacheLife, cacheTag, revalidatePath, revalidateTag } from "next/cache";
import { getPublicCmsBundle, type PublicCmsPayload } from "@/lib/cms-service";
import {
  resolvePublicCmsViewModel,
  type PublicCmsViewModel,
} from "@/lib/public-cms-types";

export const PUBLIC_CMS_CACHE_TAG = "cms-public";

/**
 * Deduplicated, tag-revalidatable published CMS fetch compatible with Next.js Cache Components.
 * Never caches transient DB errors for long windows and never leaks draft state.
 */
export async function getCachedPublicCmsPayload(): Promise<PublicCmsPayload> {
  "use cache";
  cacheTag(PUBLIC_CMS_CACHE_TAG);
  cacheLife("minutes");

  return getPublicCmsBundle();
}

export async function getPublicPortfolioViewModel(): Promise<PublicCmsViewModel> {
  const payload = await getCachedPublicCmsPayload();
  return resolvePublicCmsViewModel(payload);
}

/**
 * Purges cached published CMS views & metadata immediately upon publish/unpublish.
 */
export function invalidatePublicCmsCache(): void {
  try {
    revalidateTag(PUBLIC_CMS_CACHE_TAG, { expire: 0 });
    revalidatePath("/", "layout");
  } catch (error) {
    console.warn("[cms] Cache revalidation skipped outside request lifecycle:", error);
  }
}
