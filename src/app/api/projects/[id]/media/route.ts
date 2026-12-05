import { NextRequest, NextResponse } from "next/server";
import { db, withDbRetry } from "@/lib/db";
import {
  PROJECT_MEDIA_PREFIXES,
  classifyStorageError,
  deliverPublishedManagedAsset,
  isManagedPrivateBlobRef,
  validateManagedAssetReference,
} from "@/lib/storage";

type Context = {
  params: Promise<{ id: string }>;
};

export async function GET(request: NextRequest, context: Context) {
  try {
    const { id } = await context.params;
    const slot = (request.nextUrl.searchParams.get("slot") || "cover").toLowerCase();
    const indexRaw = request.nextUrl.searchParams.get("index");

    const project = await withDbRetry(() =>
      db.project.findFirst({
        where: {
          id,
          published: true,
        },
        select: {
          id: true,
          slug: true,
          image: true,
          screenshots: true,
        },
      })
    );

    if (!project) {
      return NextResponse.json({ error: "Project media not found." }, { status: 404 });
    }

    let assetRef: string | null = null;
    let fallbackName = `${project.slug}-media`;

    if (slot === "cover") {
      assetRef = project.image;
      fallbackName = `${project.slug}-cover`;
    } else if (slot === "gallery") {
      const idx = indexRaw !== null ? Number(indexRaw) : NaN;
      if (!Number.isInteger(idx) || idx < 0 || idx >= project.screenshots.length) {
        return NextResponse.json({ error: "Screenshot not found." }, { status: 404 });
      }
      assetRef = project.screenshots[idx];
      fallbackName = `${project.slug}-screenshot-${idx + 1}`;
    } else {
      return NextResponse.json({ error: "Invalid media slot." }, { status: 400 });
    }

    if (!assetRef) {
      return NextResponse.json({ error: "Project media not found." }, { status: 404 });
    }

    if (isManagedPrivateBlobRef(assetRef)) {
      const checked = validateManagedAssetReference(assetRef);
      const allowedPrefix = PROJECT_MEDIA_PREFIXES.some((prefix) =>
        checked.pathname.startsWith(prefix)
      );
      if (!allowedPrefix) {
        return NextResponse.json({ error: "Project media not found." }, { status: 404 });
      }
    } else if (!assetRef.startsWith("/uploads/")) {
      let parsed: URL;
      try {
        parsed = new URL(assetRef);
      } catch {
        return NextResponse.json({ error: "Project media not found." }, { status: 404 });
      }
      if (parsed.protocol !== "https:") {
        return NextResponse.json({ error: "Project media not found." }, { status: 404 });
      }
      return NextResponse.redirect(parsed);
    }

    const delivered = await deliverPublishedManagedAsset({
      assetRef,
      fallbackFilename: fallbackName,
    });

    if (!delivered) {
      return NextResponse.json({ error: "Project media not found." }, { status: 404 });
    }

    return new NextResponse(delivered.body, {
      status: 200,
      headers: delivered.headers,
    });
  } catch (error) {
    const classified = classifyStorageError(error);
    if (classified.status >= 500) {
      console.error("GET /api/projects/[id]/media error:", error);
    }
    return NextResponse.json(
      { error: classified.message },
      { status: classified.status }
    );
  }
}
