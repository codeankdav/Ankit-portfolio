import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  ResumeError,
  deliverResumePdfAsset,
  handleResumeApiError,
} from "@/lib/resume-service";

type Context = {
  params: Promise<{ id: string }>;
};

export async function GET(request: NextRequest, context: Context) {
  try {
    await requireAdmin();
    const { id } = await context.params;

    const rv = await db.resumeVersion.findUnique({
      where: { id },
      select: { id: true, url: true, filename: true },
    });

    if (!rv) {
      throw new ResumeError("Resume version not found.", "NOT_FOUND", 404);
    }

    const rawDownload = request.nextUrl.searchParams.get("download")?.trim().toLowerCase();
    const disposition =
      rawDownload === "1" || rawDownload === "true" ? "attachment" : "inline";

    return await deliverResumePdfAsset(
      { url: rv.url, filename: rv.filename },
      { disposition, noStoreCache: true }
    );
  } catch (error) {
    return handleResumeApiError(error);
  }
}
