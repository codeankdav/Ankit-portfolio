import { NextRequest, NextResponse } from "next/server";
import { db, withDbRetry } from "@/lib/db";
import { deliverResumePdfAsset } from "@/lib/resume-service";
import { classifyStorageError } from "@/lib/storage";

export async function GET(request: NextRequest) {
  const rawDownload = request.nextUrl.searchParams.get("download")?.trim().toLowerCase();
  const disposition =
    rawDownload === "1" || rawDownload === "true" ? "attachment" : "inline";

  try {
    const [activeVersion, legacyResume] = await withDbRetry(() =>
      Promise.all([
        db.resumeVersion.findFirst({
          where: { isActive: true, status: "ACTIVE" },
          orderBy: { versionNumber: "desc" },
        }),
        db.resume.findFirst({
          orderBy: { createdAt: "desc" },
        }),
      ])
    );

    const active = activeVersion
      ? { url: activeVersion.url, filename: activeVersion.filename }
      : legacyResume
        ? { url: legacyResume.url, filename: legacyResume.filename }
        : null;

    if (!active) {
      return NextResponse.json(
        { error: "Resume not available yet." },
        { status: 404 }
      );
    }

    return await deliverResumePdfAsset(active, { disposition });
  } catch (error) {
    const classified = classifyStorageError(error);
    if (classified.status >= 500) {
      console.error("Public resume error:", error);
    }

    return NextResponse.json(
      { error: classified.message },
      { status: classified.status }
    );
  }
}
