import { NextRequest, NextResponse } from "next/server";
import { db, withDbRetry } from "@/lib/db";
import {
  ACHIEVEMENT_MEDIA_PREFIXES,
  classifyStorageError,
  deliverPublishedManagedAsset,
  validateManagedAssetReference,
} from "@/lib/storage";

type Context = {
  params: Promise<{ id: string }>;
};

export async function GET(_request: NextRequest, context: Context) {
  try {
    const { id } = await context.params;

    const achievement = await withDbRetry(() =>
      db.achievement.findFirst({
        where: {
          id,
          published: true,
        },
        select: {
          id: true,
          title: true,
          certificateUrl: true,
          certificateMime: true,
        },
      })
    );

    if (!achievement || !achievement.certificateUrl) {
      return NextResponse.json({ error: "Certificate file not found." }, { status: 404 });
    }

    if (!achievement.certificateUrl.startsWith("/uploads/")) {
      const checked = validateManagedAssetReference(achievement.certificateUrl);
      const allowedPrefix = ACHIEVEMENT_MEDIA_PREFIXES.some((prefix) =>
        checked.pathname.startsWith(prefix)
      );
      if (!allowedPrefix) {
        return NextResponse.json({ error: "Certificate file not found." }, { status: 404 });
      }
    }

    const delivered = await deliverPublishedManagedAsset({
      assetRef: achievement.certificateUrl,
      fallbackMime: achievement.certificateMime,
      fallbackFilename: achievement.title || "certificate",
    });

    if (!delivered) {
      return NextResponse.json({ error: "Certificate file not found." }, { status: 404 });
    }

    return new NextResponse(delivered.body, {
      status: 200,
      headers: delivered.headers,
    });
  } catch (error) {
    const classified = classifyStorageError(error);
    if (classified.status >= 500) {
      console.error("GET /api/achievements/[id]/file error:", error);
    }
    return NextResponse.json(
      { error: classified.message },
      { status: classified.status }
    );
  }
}
