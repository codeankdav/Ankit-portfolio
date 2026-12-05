import crypto from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import {
  BlobAccessError,
  BlobNotFoundError,
  BlobServiceNotAvailable,
  BlobServiceRateLimited,
  BlobStoreNotFoundError,
  BlobStoreSuspendedError,
  del,
  get,
  head,
  put,
} from "@vercel/blob";

export const MAX_UPLOAD_SIZE_BYTES = 4 * 1024 * 1024;

export type AllowedMediaKind = "png" | "jpeg" | "webp" | "pdf";

export const UPLOAD_PURPOSE_CONFIG = {
  PROJECT_COVER: {
    prefix: "projects/covers/",
    allowedKinds: ["png", "jpeg", "webp"] as readonly AllowedMediaKind[],
  },
  PROJECT_GALLERY: {
    prefix: "projects/gallery/",
    allowedKinds: ["png", "jpeg", "webp"] as readonly AllowedMediaKind[],
  },
  HACKATHON_CERTIFICATE: {
    prefix: "achievements/hackathons/",
    allowedKinds: ["png", "jpeg", "webp", "pdf"] as readonly AllowedMediaKind[],
  },
  INTERNSHIP_CERTIFICATE: {
    prefix: "achievements/internships/",
    allowedKinds: ["png", "jpeg", "webp", "pdf"] as readonly AllowedMediaKind[],
  },
  COURSE_CERTIFICATE: {
    prefix: "achievements/certifications/",
    allowedKinds: ["png", "jpeg", "webp", "pdf"] as readonly AllowedMediaKind[],
  },
  PROFESSIONAL_CERTIFICATE: {
    prefix: "achievements/certifications/",
    allowedKinds: ["png", "jpeg", "webp", "pdf"] as readonly AllowedMediaKind[],
  },
  PROFILE_PHOTO: {
    prefix: "profiles/photos/",
    allowedKinds: ["png", "jpeg", "webp"] as readonly AllowedMediaKind[],
  },
  RESUME: {
    prefix: "resumes/",
    allowedKinds: ["pdf"] as readonly AllowedMediaKind[],
  },
} as const;

export type UploadPurpose = keyof typeof UPLOAD_PURPOSE_CONFIG;

export const ALLOWED_STORAGE_PREFIXES = [
  "projects/covers/",
  "projects/gallery/",
  "achievements/hackathons/",
  "achievements/internships/",
  "achievements/certifications/",
  "profiles/photos/",
  "resumes/",
] as const;

export const PROFILE_MEDIA_PREFIXES = ["profiles/photos/"] as const;

export const PROJECT_MEDIA_PREFIXES = [
  "projects/covers/",
  "projects/gallery/",
] as const;

export const ACHIEVEMENT_MEDIA_PREFIXES = [
  "achievements/hackathons/",
  "achievements/internships/",
  "achievements/certifications/",
] as const;

export const PROJECT_ALLOWED_MIMES = [
  "image/png",
  "image/jpeg",
  "image/webp",
] as const;

export const ACHIEVEMENT_ALLOWED_MIMES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "application/pdf",
] as const;

interface KindSpec {
  mimeType: string;
  extensions: readonly string[];
  defaultExtension: string;
}

const MEDIA_KIND_SPECS: Record<AllowedMediaKind, KindSpec> = {
  png: {
    mimeType: "image/png",
    extensions: [".png"],
    defaultExtension: ".png",
  },
  jpeg: {
    mimeType: "image/jpeg",
    extensions: [".jpg", ".jpeg"],
    defaultExtension: ".jpg",
  },
  webp: {
    mimeType: "image/webp",
    extensions: [".webp"],
    defaultExtension: ".webp",
  },
  pdf: {
    mimeType: "application/pdf",
    extensions: [".pdf"],
    defaultExtension: ".pdf",
  },
};

export class StorageValidationError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "StorageValidationError";
    this.status = status;
  }
}

export class StorageConfigError extends Error {
  readonly status = 503;

  constructor(message = "Persistent media storage is not configured.") {
    super(message);
    this.name = "StorageConfigError";
  }
}

export interface ValidatedUploadFile {
  kind: AllowedMediaKind;
  mimeType: string;
  originalFilename: string;
  sanitizedFilename: string;
  size: number;
  buffer: Buffer;
}

export interface UploadedBlobAsset {
  assetRef: string;
  pathname: string;
  originalFilename: string;
  sanitizedFilename: string;
  mimeType: string;
  size: number;
}

export interface RetrievedBlobAsset {
  stream: ReadableStream<Uint8Array>;
  contentType: string;
  size: number | null;
  pathname: string;
}

/**
 * Inspects binary magic headers rather than trusting client-supplied MIME types or extensions.
 */
export function detectBinaryMediaKind(buffer: Buffer): AllowedMediaKind | null {
  if (buffer.byteLength >= 8) {
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    ) {
      return "png";
    }
  }

  if (buffer.byteLength >= 3) {
    // JPEG: FF D8 FF
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
      return "jpeg";
    }
  }

  if (buffer.byteLength >= 12) {
    // WebP: RIFF....WEBP
    if (
      buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
      buffer.subarray(8, 12).toString("ascii") === "WEBP"
    ) {
      return "webp";
    }
  }

  if (buffer.byteLength >= 5) {
    // PDF: %PDF-
    if (buffer.subarray(0, 5).toString("ascii") === "%PDF-") {
      return "pdf";
    }
  }

  return null;
}

/**
 * Strips path segments, control characters, quotes, and unsafe symbols from filenames.
 */
export function sanitizeFilename(rawName: string | null | undefined): string {
  const baseName = path.posix.basename((rawName || "").replace(/\\/g, "/")).trim();
  const normalized = baseName
    .replace(/[\u0000-\u001f\u007f"';<>|`$]/g, "")
    .replace(/[^a-zA-Z0-9._-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^\.+/, "");

  const clipped = normalized.slice(-100).replace(/^-+|-+$/g, "");
  return clipped || "asset";
}

/**
 * Generates a collision-resistant pathname restricted strictly to the purpose's server prefix.
 */
export function generateStoragePathname(
  purpose: UploadPurpose,
  sanitizedName: string,
  kind: AllowedMediaKind
): string {
  const config = UPLOAD_PURPOSE_CONFIG[purpose];
  const ext = path.posix.extname(sanitizedName).toLowerCase();
  const allowedExts = MEDIA_KIND_SPECS[kind].extensions;
  const finalExt = allowedExts.includes(ext) ? ext : MEDIA_KIND_SPECS[kind].defaultExtension;
  const rawBase = ext ? sanitizedName.slice(0, -ext.length) : sanitizedName;
  const cleanBase = rawBase.replace(/[^a-zA-Z0-9_-]/g, "-").replace(/-+/g, "-").slice(0, 48) || "file";
  const entropy = crypto.randomBytes(12).toString("hex");
  return `${config.prefix}${Date.now()}-${entropy}-${cleanBase}${finalExt}`;
}

export function isValidUploadPurpose(value: unknown): value is UploadPurpose {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(UPLOAD_PURPOSE_CONFIG, value);
}

/**
 * Validates size, extension, declared MIME type, and binary header against upload purpose rules.
 */
export async function validateUploadFile(
  file: File,
  purpose: UploadPurpose
): Promise<ValidatedUploadFile> {
  if (!(file instanceof File)) {
    throw new StorageValidationError("Please provide a valid file upload.", 400);
  }

  if (file.size <= 0) {
    throw new StorageValidationError("Uploaded file is empty.", 400);
  }

  if (file.size > MAX_UPLOAD_SIZE_BYTES) {
    throw new StorageValidationError("File exceeds the 4 MB maximum upload limit.", 413);
  }

  const config = UPLOAD_PURPOSE_CONFIG[purpose];
  const sanitized = sanitizeFilename(file.name);
  const ext = path.posix.extname(sanitized).toLowerCase();

  if (!ext) {
    throw new StorageValidationError("Uploaded file must include a valid file extension.", 400);
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  if (buffer.byteLength === 0) {
    throw new StorageValidationError("Uploaded file contains no bytes.", 400);
  }

  const detectedKind = detectBinaryMediaKind(buffer);
  if (!detectedKind || !config.allowedKinds.includes(detectedKind)) {
    throw new StorageValidationError(
      `Unsupported or invalid file content. Allowed formats: ${config.allowedKinds.join(", ").toUpperCase()}.`,
      400
    );
  }

  const expectedSpec = MEDIA_KIND_SPECS[detectedKind];
  if (!expectedSpec.extensions.includes(ext)) {
    throw new StorageValidationError(
      "File extension does not match the actual file content.",
      400
    );
  }

  const rawMime = (file.type || "").trim().toLowerCase();
  const declaredMime = rawMime === "image/jpg" ? "image/jpeg" : rawMime;
  if (declaredMime && declaredMime !== expectedSpec.mimeType) {
    throw new StorageValidationError(
      "Declared MIME type does not match the actual file content.",
      400
    );
  }

  return {
    kind: detectedKind,
    mimeType: expectedSpec.mimeType,
    originalFilename: path.posix.basename((file.name || sanitized).replace(/\\/g, "/")) || sanitized,
    sanitizedFilename: sanitized,
    size: buffer.byteLength,
    buffer,
  };
}

/**
 * Validates a local buffer (used for offline/admin migrations) without requiring browser File metadata.
 */
export function validateLocalPdfBuffer(buffer: Buffer, rawFilename: string): ValidatedUploadFile {
  if (buffer.byteLength <= 0) {
    throw new StorageValidationError("PDF file is empty.", 400);
  }
  if (buffer.byteLength > MAX_UPLOAD_SIZE_BYTES) {
    throw new StorageValidationError("PDF file exceeds the 4 MB maximum size.", 413);
  }
  const detectedKind = detectBinaryMediaKind(buffer);
  if (detectedKind !== "pdf") {
    throw new StorageValidationError("File is not a valid PDF document.", 400);
  }
  const sanitized = sanitizeFilename(rawFilename);
  return {
    kind: "pdf",
    mimeType: "application/pdf",
    originalFilename: rawFilename,
    sanitizedFilename: sanitized.toLowerCase().endsWith(".pdf") ? sanitized : `${sanitized}.pdf`,
    size: buffer.byteLength,
    buffer,
  };
}

/**
 * Extracts the Vercel Blob store ID from BLOB_READ_WRITE_TOKEN without exposing any secret.
 */
function getConfiguredBlobStoreId(): string | null {
  const token = process.env.BLOB_READ_WRITE_TOKEN?.trim();
  if (!token) return null;
  const parts = token.split("_");
  // Format: vercel_blob_rw_<storeId>_<secret>
  if (parts.length >= 5 && parts[0] === "vercel" && parts[1] === "blob") {
    return parts[3].toLowerCase();
  }
  return null;
}

export function requireBlobToken(): string {
  const token = process.env.BLOB_READ_WRITE_TOKEN?.trim();
  if (!token) {
    throw new StorageConfigError("Vercel Blob storage is not configured (BLOB_READ_WRITE_TOKEN missing).");
  }
  return token;
}

function hasAllowedStoragePrefix(pathname: string): boolean {
  const normalized = pathname.replace(/^\/+/, "");
  if (
    !normalized ||
    normalized.includes("..") ||
    normalized.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(normalized)
  ) {
    return false;
  }
  return ALLOWED_STORAGE_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

export interface ValidatedManagedAsset {
  target: string;
  pathname: string;
  access: "private" | "public";
  isUrl: boolean;
}

/**
 * Ensures an asset reference points exclusively to the configured Vercel Blob store
 * and stays inside one of the portfolio's server-controlled prefixes.
 */
export function validateManagedAssetReference(
  assetRef: string,
  opts?: { allowPublicBlobHost?: boolean }
): ValidatedManagedAsset {
  const trimmed = (assetRef || "").trim();
  if (!trimmed) {
    throw new StorageValidationError("Asset reference is required.", 400);
  }

  if (/^https?:\/\//i.test(trimmed)) {
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new StorageValidationError("Invalid asset URL.", 400);
    }

    if (parsed.protocol !== "https:") {
      throw new StorageValidationError("Asset URL must use HTTPS.", 400);
    }

    const host = parsed.hostname.toLowerCase();
    const storeId = getConfiguredBlobStoreId();
    const isPrivateHost = host.endsWith(".private.blob.vercel-storage.com");
    const isPublicHost = host.endsWith(".public.blob.vercel-storage.com");

    if (!isPrivateHost && !(opts?.allowPublicBlobHost && isPublicHost)) {
      throw new StorageValidationError("Asset does not belong to the configured private Blob store.", 400);
    }

    if (storeId && !host.startsWith(`${storeId}.`)) {
      throw new StorageValidationError("Asset store identifier does not match configured Blob store.", 403);
    }

    const pathname = decodeURIComponent(parsed.pathname).replace(/^\/+/, "");
    if (!hasAllowedStoragePrefix(pathname)) {
      throw new StorageValidationError("Asset resides outside allowed portfolio storage paths.", 400);
    }

    return {
      target: parsed.toString(),
      pathname,
      access: isPrivateHost ? "private" : "public",
      isUrl: true,
    };
  }

  // Relative storage pathname (e.g. "projects/covers/...")
  const pathname = trimmed.replace(/^\/+/, "");
  if (!hasAllowedStoragePrefix(pathname)) {
    throw new StorageValidationError("Asset pathname is invalid or outside allowed directories.", 400);
  }

  return {
    target: pathname,
    pathname,
    access: "private",
    isUrl: false,
  };
}

/**
 * Returns true if the stored string references a Vercel Blob URL or managed storage pathname.
 */
export function isManagedPrivateBlobRef(value: string | null | undefined): boolean {
  if (!value) return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const host = new URL(trimmed).hostname.toLowerCase();
      return host.endsWith(".blob.vercel-storage.com");
    } catch {
      return false;
    }
  }
  return hasAllowedStoragePrefix(trimmed.replace(/^\/+/, ""));
}

export interface VerifiedAttachmentAsset {
  assetRef: string;
  pathname: string;
  contentType: string;
  size: number;
}

/**
 * Verifies an uploaded Blob reference exists, belongs to an allowed storage purpose prefix
 * (never allowing resumes/ or cross-domain leaks), and has an allowed actual MIME type via head().
 */
export async function verifyManagedAssetForAttachment(
  assetRef: string,
  opts: {
    allowedPrefixes: readonly string[];
    allowedMimes: readonly string[];
  }
): Promise<VerifiedAttachmentAsset> {
  requireBlobToken();
  const validated = validateManagedAssetReference(assetRef);

  const prefixAllowed = opts.allowedPrefixes.some((prefix) =>
    validated.pathname.startsWith(prefix)
  );
  if (!prefixAllowed) {
    throw new StorageValidationError(
      "Referenced media asset does not match the required storage category.",
      400
    );
  }

  let metadata;
  try {
    metadata = await head(validated.target);
  } catch (err) {
    if (err instanceof BlobNotFoundError) {
      throw new StorageValidationError(
        "Referenced media asset does not exist in private storage.",
        400
      );
    }
    throw err;
  }

  const normalizedMime = (metadata.contentType || "").trim().toLowerCase();
  if (!opts.allowedMimes.includes(normalizedMime)) {
    throw new StorageValidationError(
      `Referenced asset content type (${normalizedMime || "unknown"}) is not allowed for this field.`,
      400
    );
  }

  return {
    assetRef: metadata.url,
    pathname: metadata.pathname,
    contentType: normalizedMime,
    size: metadata.size,
  };
}

/**
 * Uploads validated bytes strictly using private Vercel Blob access and verifies persistence via head().
 */
export async function uploadPrivateBlobAsset(
  validated: ValidatedUploadFile,
  purpose: UploadPurpose
): Promise<UploadedBlobAsset> {
  requireBlobToken();

  const pathname = generateStoragePathname(purpose, validated.sanitizedFilename, validated.kind);
  const blob = await put(pathname, validated.buffer, {
    access: "private",
    contentType: validated.mimeType,
    addRandomSuffix: false,
    allowOverwrite: false,
    cacheControlMaxAge: 60,
  });

  // Verify the blob is readable in the store; clean up orphan if verification fails.
  try {
    const metadata = await head(blob.url);
    if (metadata.size !== validated.size) {
      await del(blob.url).catch(() => {});
      throw new Error("Uploaded Blob size mismatch detected during verification.");
    }
  } catch (verifyError) {
    await del(blob.url).catch(() => {});
    throw verifyError;
  }

  return {
    assetRef: blob.url,
    pathname: blob.pathname,
    originalFilename: validated.originalFilename,
    sanitizedFilename: validated.sanitizedFilename,
    mimeType: validated.mimeType,
    size: validated.size,
  };
}

/**
 * Retrieves and streams a managed private Blob asset using @vercel/blob get().
 */
export async function getPrivateBlobAsset(
  assetRef: string,
  opts?: { allowPublicBlobHost?: boolean }
): Promise<RetrievedBlobAsset | null> {
  requireBlobToken();
  const validated = validateManagedAssetReference(assetRef, opts);

  try {
    const result = await get(validated.target, {
      access: validated.access,
      useCache: false,
    });

    if (!result || !result.stream || result.statusCode !== 200) {
      return null;
    }

    return {
      stream: result.stream,
      contentType: result.blob.contentType || "application/octet-stream",
      size: result.blob.size ?? null,
      pathname: result.blob.pathname,
    };
  } catch (error) {
    if (error instanceof BlobNotFoundError) {
      return null;
    }
    throw error;
  }
}

/**
 * Safely deletes a single managed Blob asset or list of managed Blob assets.
 * Rejects non-managed external URLs; treats already-missing blobs as clean no-ops.
 */
export async function deleteManagedBlobAssets(assetRefs: string | string[]): Promise<void> {
  const list = Array.isArray(assetRefs) ? assetRefs : [assetRefs];
  const validTargets: string[] = [];

  for (const ref of list) {
    if (!ref || typeof ref !== "string") continue;
    try {
      const checked = validateManagedAssetReference(ref, { allowPublicBlobHost: true });
      validTargets.push(checked.target);
    } catch {
      // Skip legacy local paths or unrelated external URLs safely without throwing
    }
  }

  if (validTargets.length === 0) return;
  requireBlobToken();

  try {
    await del(validTargets);
  } catch (error) {
    if (error instanceof BlobNotFoundError) return;
    throw error;
  }
}

/**
 * Builds strict inline delivery headers preventing content sniffing & shared caching.
 */
export function buildAssetDeliveryHeaders({
  contentType,
  filename,
  size,
  disposition = "inline",
}: {
  contentType: string;
  filename: string;
  size?: number | null;
  disposition?: "inline" | "attachment";
}): HeadersInit {
  const cleanName = sanitizeFilename(filename) || "asset";
  const headers: Record<string, string> = {
    "Content-Type": contentType,
    "Content-Disposition": `${disposition}; filename="${cleanName}"`,
    "Cache-Control": "private, no-store, max-age=0",
    "CDN-Cache-Control": "no-store",
    "Pragma": "no-cache",
    "Vary": "Cookie",
    "X-Content-Type-Options": "nosniff",
  };
  if (typeof size === "number" && Number.isFinite(size) && size >= 0) {
    headers["Content-Length"] = String(size);
  }
  return headers;
}

/**
 * Safely resolves legacy files saved in /public/uploads/... with strict traversal prevention.
 */
export async function readLegacyLocalUpload(
  relativeUrl: string
): Promise<{ buffer: Buffer; filename: string } | null> {
  if (!relativeUrl.startsWith("/uploads/") || relativeUrl.includes("..")) {
    throw new StorageValidationError("Invalid local upload path.", 400);
  }

  const uploadsRoot = path.resolve(process.cwd(), "public", "uploads");
  const normalizedRel = relativeUrl.replace(/^\/+uploads\/+/, "");
  const resolvedPath = path.resolve(uploadsRoot, normalizedRel);

  if (!resolvedPath.startsWith(uploadsRoot + path.sep)) {
    throw new StorageValidationError("Invalid local asset location.", 400);
  }

  try {
    const buffer = await fs.readFile(resolvedPath);
    return {
      buffer,
      filename: path.basename(resolvedPath),
    };
  } catch (fsError) {
    if (
      fsError instanceof Error &&
      "code" in fsError &&
      (fsError as NodeJS.ErrnoException).code === "ENOENT"
    ) {
      return null;
    }
    throw fsError;
  }
}

/**
 * Streams a validated published asset for upcoming public project & achievement delivery routes.
 * Callers MUST first verify database publication state before invoking this helper.
 */
export async function deliverPublishedManagedAsset({
  assetRef,
  fallbackMime,
  fallbackFilename,
}: {
  assetRef: string;
  fallbackMime?: string | null;
  fallbackFilename: string;
}): Promise<{
  body: ReadableStream<Uint8Array> | Uint8Array<ArrayBuffer>;
  headers: HeadersInit;
} | null> {
  if (assetRef.startsWith("/uploads/")) {
    const local = await readLegacyLocalUpload(assetRef);
    if (!local) return null;
    const detected = detectBinaryMediaKind(local.buffer);
    const mimeType = detected
      ? MEDIA_KIND_SPECS[detected].mimeType
      : fallbackMime || "application/octet-stream";
    return {
      body: new Uint8Array(local.buffer),
      headers: buildAssetDeliveryHeaders({
        contentType: mimeType,
        filename: fallbackFilename,
        size: local.buffer.byteLength,
      }),
    };
  }

  const blobAsset = await getPrivateBlobAsset(assetRef, { allowPublicBlobHost: true });
  if (!blobAsset) return null;
  return {
    body: blobAsset.stream,
    headers: buildAssetDeliveryHeaders({
      contentType: fallbackMime || blobAsset.contentType,
      filename: fallbackFilename,
      size: blobAsset.size,
    }),
  };
}

/**
 * Maps validation, configuration, and Vercel Blob SDK errors to safe client HTTP responses.
 */
export function classifyStorageError(error: unknown): {
  status: number;
  message: string;
  code: string;
} {
  if (error instanceof StorageValidationError) {
    return {
      status: error.status,
      message: error.message,
      code: "STORAGE_VALIDATION_ERROR",
    };
  }
  if (error instanceof StorageConfigError) {
    return {
      status: 503,
      message: error.message,
      code: "STORAGE_NOT_CONFIGURED",
    };
  }
  if (error instanceof BlobNotFoundError) {
    return {
      status: 404,
      message: "Requested file was not found.",
      code: "BLOB_NOT_FOUND",
    };
  }
  if (error instanceof BlobAccessError) {
    return {
      status: 500,
      message: "Storage access permission mismatch.",
      code: "BLOB_ACCESS_ERROR",
    };
  }
  if (error instanceof BlobStoreNotFoundError || error instanceof BlobStoreSuspendedError) {
    return {
      status: 503,
      message: "Configured media storage store is unavailable.",
      code: "BLOB_STORE_UNAVAILABLE",
    };
  }
  if (error instanceof BlobServiceRateLimited) {
    return {
      status: 429,
      message: "Media storage rate limit reached. Please retry shortly.",
      code: "BLOB_RATE_LIMITED",
    };
  }
  if (error instanceof BlobServiceNotAvailable) {
    return {
      status: 503,
      message: "Media storage service is temporarily unavailable.",
      code: "BLOB_SERVICE_UNAVAILABLE",
    };
  }

  return {
    status: 500,
    message: "Unable to process media storage request.",
    code: "STORAGE_INTERNAL_ERROR",
  };
}
