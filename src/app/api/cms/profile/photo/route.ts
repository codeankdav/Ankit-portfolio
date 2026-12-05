import path from "node:path";
import { NextResponse } from "next/server";
import { db, withDbRetry } from "@/lib/db";
import { cmsProfileContentSchema } from "@/lib/cms-validators";
import {
  buildAssetDeliveryHeaders,
  classifyStorageError,
  getPrivateBlobAsset,
  validateManagedAssetReference,
} from "@/lib/storage";

export async function GET() {
  try {
    const profile = await withDbRetry(() =>
      db.portfolioProfile.findUnique({
        where: { id: "primary" },
        select: {
          isPublished: true,
          publishedJson: true,
        },
      })
    );

    if (!profile || !profile.isPublished || !profile.publishedJson) {
      return NextResponse.json(
        { error: "Published profile photograph not found." },
        { status: 404, headers: { "Cache-Control": "no-store, max-age=0" } }
      );
    }

    const parsed = cmsProfileContentSchema.safeParse(profile.publishedJson);
    if (!parsed.success || !parsed.data.profilePhotoRef) {
      return NextResponse.json(
        { error: "Published profile photograph not found." },
        { status: 404, headers: { "Cache-Control": "no-store, max-age=0" } }
      );
    }

    const validated = validateManagedAssetReference(parsed.data.profilePhotoRef);
    if (!validated.pathname.startsWith("profiles/photos/")) {
      return NextResponse.json(
        { error: "Published profile photograph prefix invalid." },
        { status: 404, headers: { "Cache-Control": "no-store, max-age=0" } }
      );
    }

    const asset = await getPrivateBlobAsset(validated.pathname);
    if (!asset) {
      return NextResponse.json(
        { error: "Profile photograph file not found in storage." },
        { status: 404, headers: { "Cache-Control": "no-store, max-age=0" } }
      );
    }

    const headers = new Headers(
      buildAssetDeliveryHeaders({
        contentType: asset.contentType,
        size: asset.size,
        filename: path.basename(asset.pathname),
        disposition: "inline",
      })
    );
    headers.set("Cache-Control", "no-store, max-age=0");

    return new NextResponse(asset.stream, {
      status: 200,
      headers,
    });
  } catch (error) {
    const classified = classifyStorageError(error);
    if (classified.status >= 500) {
      console.error("Public CMS profile photo proxy error:", error);
    }
    return NextResponse.json(
      { error: classified.message, code: classified.code },
      { status: classified.status }
    );
  }
}
