import crypto from "node:crypto";
import { Prisma, type ResumeVersion, type ResumeVersionStatus } from "@prisma/client";
import { NextResponse } from "next/server";
import { handleAdminSecurityError } from "@/lib/auth";
import { db, withDbRetry } from "@/lib/db";
import {
  buildAssetDeliveryHeaders,
  classifyStorageError,
  getPrivateBlobAsset,
  readLegacyLocalUpload,
} from "@/lib/storage";

export class ResumeError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, code = "RESUME_ERROR", status = 400) {
    super(message);
    this.name = "ResumeError";
    this.code = code;
    this.status = status;
  }
}

export interface ResumeVersionDto {
  id: string;
  versionNumber: number;
  filename: string;
  sizeBytes: number | null;
  checksumSha256: string | null;
  mimeType: string;
  status: ResumeVersionStatus;
  isActive: boolean;
  version: number;
  restoredFromId: string | null;
  publishedAt: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  previewUrl: string;
  downloadPreviewUrl: string;
  isLegacyExternalUrl: boolean;
}

export interface LegacyResumeSummaryDto {
  id: string;
  filename: string;
  activeVersionId: string | null;
  createdAt: string;
  updatedAt: string;
}

export function computeSha256Hex(buffer: Buffer): string {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

export function serializeResumeVersionDto(rv: ResumeVersion): ResumeVersionDto {
  const isLegacyExternalUrl =
    rv.url.startsWith("https://") &&
    !rv.url.toLowerCase().includes(".blob.vercel-storage.com");

  return {
    id: rv.id,
    versionNumber: rv.versionNumber,
    filename: rv.filename,
    sizeBytes: rv.sizeBytes ?? null,
    checksumSha256: rv.checksumSha256 ?? null,
    mimeType: rv.mimeType,
    status: rv.status,
    isActive: rv.isActive,
    version: rv.version,
    restoredFromId: rv.restoredFromId ?? null,
    publishedAt: rv.publishedAt ? rv.publishedAt.toISOString() : null,
    archivedAt: rv.archivedAt ? rv.archivedAt.toISOString() : null,
    createdAt: rv.createdAt.toISOString(),
    updatedAt: rv.updatedAt.toISOString(),
    previewUrl: `/api/admin/resume/versions/${rv.id}/preview`,
    downloadPreviewUrl: `/api/admin/resume/versions/${rv.id}/preview?download=1`,
    isLegacyExternalUrl,
  };
}

export async function getAdminResumeOverview() {
  const [resumeRow, versionRows] = await withDbRetry(() =>
    Promise.all([
      db.resume.findFirst({ orderBy: { createdAt: "desc" } }),
      db.resumeVersion.findMany({ orderBy: [{ versionNumber: "desc" }] }),
    ])
  );

  const versions = versionRows.map(serializeResumeVersionDto);
  const activeVersion = versions.find((v) => v.isActive) ?? null;
  const draftVersions = versions.filter((v) => v.status === "DRAFT");
  const archivedVersions = versions.filter((v) => v.status === "ARCHIVED");

  const resume: LegacyResumeSummaryDto | null = resumeRow
    ? {
        id: resumeRow.id,
        filename: activeVersion?.filename ?? resumeRow.filename,
        activeVersionId: activeVersion?.id ?? resumeRow.activeVersionId ?? null,
        createdAt: resumeRow.createdAt.toISOString(),
        updatedAt: (activeVersion?.publishedAt
          ? new Date(activeVersion.publishedAt)
          : resumeRow.updatedAt
        ).toISOString(),
      }
    : null;

  return {
    resume,
    activeVersion,
    draftVersions,
    archivedVersions,
    versions,
  };
}

export function handleResumeApiError(error: unknown): NextResponse {
  const secErr = handleAdminSecurityError(error);
  if (secErr) return secErr;

  if (error instanceof ResumeError) {
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: error.status }
    );
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2034" || error.code === "P2002") {
      return NextResponse.json(
        {
          error:
            "Concurrent resume operation detected. Refresh resume versions and try again.",
          code: "VERSION_CONFLICT",
        },
        { status: 409 }
      );
    }
  }

  const classified = classifyStorageError(error);
  if (classified.status < 500) {
    return NextResponse.json(
      { error: classified.message, code: classified.code },
      { status: classified.status }
    );
  }

  console.error("Resume API error:", error);
  return NextResponse.json(
    { error: "Unable to process resume request." },
    { status: 500 }
  );
}

/**
 * Shared safe PDF delivery for both public active resume downloads and
 * authenticated admin version previews (never discloses private Blob URLs).
 */
export async function deliverResumePdfAsset(
  record: { url: string; filename: string },
  opts: {
    disposition: "inline" | "attachment";
    noStoreCache?: boolean;
  }
): Promise<NextResponse> {
  const displayFilename = record.filename || "resume.pdf";
  const applyHeaders = (raw: HeadersInit): Headers => {
    const headers = new Headers(raw);
    if (opts.noStoreCache) {
      headers.set("Cache-Control", "private, no-store, max-age=0");
    }
    return headers;
  };

  if (record.url.startsWith("/") && !record.url.startsWith("//")) {
    const local = await readLegacyLocalUpload(record.url);
    if (!local) {
      return NextResponse.json(
        { error: "Resume file not found." },
        { status: 404 }
      );
    }

    return new NextResponse(new Uint8Array(local.buffer), {
      status: 200,
      headers: applyHeaders(
        buildAssetDeliveryHeaders({
          contentType: "application/pdf",
          filename: displayFilename,
          size: local.buffer.byteLength,
          disposition: opts.disposition,
        })
      ),
    });
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(record.url);
  } catch {
    return NextResponse.json(
      { error: "Invalid resume location." },
      { status: 400 }
    );
  }

  if (parsedUrl.protocol !== "https:") {
    return NextResponse.json(
      { error: "Invalid resume URL protocol." },
      { status: 400 }
    );
  }

  if (parsedUrl.hostname.toLowerCase().endsWith(".blob.vercel-storage.com")) {
    const blobAsset = await getPrivateBlobAsset(record.url, {
      allowPublicBlobHost: true,
    });

    if (!blobAsset) {
      return NextResponse.json(
        { error: "Resume file not found." },
        { status: 404 }
      );
    }

    return new NextResponse(blobAsset.stream, {
      status: 200,
      headers: applyHeaders(
        buildAssetDeliveryHeaders({
          contentType: blobAsset.contentType || "application/pdf",
          filename: displayFilename,
          size: blobAsset.size,
          disposition: opts.disposition,
        })
      ),
    });
  }

  return NextResponse.redirect(parsedUrl);
}
