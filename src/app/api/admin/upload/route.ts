import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import {
  handleAdminSecurityError,
  requireAdmin,
  requireProtectedAdminMutation,
} from "@/lib/auth";
import { recordAuditEvent } from "@/lib/audit";
import {
  buildAssetDeliveryHeaders,
  classifyStorageError,
  getPrivateBlobAsset,
  isValidUploadPurpose,
  uploadPrivateBlobAsset,
  validateManagedAssetReference,
  validateUploadFile,
  type UploadPurpose,
} from "@/lib/storage";

const ALLOWED_UPLOAD_PURPOSES = new Set<UploadPurpose>([
  "PROJECT_COVER",
  "PROJECT_GALLERY",
  "HACKATHON_CERTIFICATE",
  "INTERNSHIP_CERTIFICATE",
  "COURSE_CERTIFICATE",
  "PROFESSIONAL_CERTIFICATE",
  "PROFILE_PHOTO",
]);

function isUnauthorized(error: unknown): boolean {
  return error instanceof Error && error.message === "UNAUTHORIZED";
}

export async function POST(request: NextRequest) {
  try {
    const session = await requireProtectedAdminMutation(request);

    const formData = await request.formData();
    const purposeRaw = formData.get("purpose");
    const file = formData.get("file");

    if (!isValidUploadPurpose(purposeRaw) || !ALLOWED_UPLOAD_PURPOSES.has(purposeRaw)) {
      return NextResponse.json(
        { error: "Invalid upload purpose." },
        { status: 400 }
      );
    }

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "Please select a valid file to upload." },
        { status: 400 }
      );
    }

    const validated = await validateUploadFile(file, purposeRaw);
    const uploaded = await uploadPrivateBlobAsset(validated, purposeRaw);

    await recordAuditEvent({
      adminId: session.adminId,
      action: "MEDIA_UPLOADED",
      resourceType: "PrivateBlob",
      summary: `Uploaded ${validated.mimeType} (${validated.size} bytes) for ${purposeRaw}.`,
      metadata: { purpose: purposeRaw, mimeType: validated.mimeType, size: validated.size },
      request,
    });

    return NextResponse.json(
      {
        assetRef: uploaded.assetRef,
        pathname: uploaded.pathname,
        filename: uploaded.sanitizedFilename,
        mimeType: uploaded.mimeType,
        size: uploaded.size,
        purpose: purposeRaw,
        previewUrl: `/api/admin/upload?asset=${encodeURIComponent(uploaded.pathname)}`,
      },
      { status: 201 }
    );
  } catch (error) {
    const secError = handleAdminSecurityError(error);
    if (secError) return secError;

    const classified = classifyStorageError(error);
    if (classified.status >= 500) {
      console.error("Admin media upload error:", error);
    }

    return NextResponse.json(
      { error: classified.message, code: classified.code },
      { status: classified.status }
    );
  }
}

export async function GET(request: NextRequest) {
  try {
    await requireAdmin();

    const assetParam =
      request.nextUrl.searchParams.get("asset") ||
      request.nextUrl.searchParams.get("pathname") ||
      "";

    const validatedRef = validateManagedAssetReference(assetParam);
    const asset = await getPrivateBlobAsset(validatedRef.target);

    if (!asset) {
      return NextResponse.json({ error: "Asset not found." }, { status: 404 });
    }

    const filename = path.posix.basename(asset.pathname) || "preview";

    return new NextResponse(asset.stream, {
      status: 200,
      headers: buildAssetDeliveryHeaders({
        contentType: asset.contentType,
        filename,
        size: asset.size,
      }),
    });
  } catch (error) {
    if (isUnauthorized(error)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const classified = classifyStorageError(error);
    if (classified.status >= 500) {
      console.error("Admin asset preview error:", error);
    }

    return NextResponse.json(
      { error: classified.message, code: classified.code },
      { status: classified.status }
    );
  }
}
