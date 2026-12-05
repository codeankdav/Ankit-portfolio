import "dotenv/config";
import crypto from "node:crypto";
import { head } from "@vercel/blob";
import { PrismaClient } from "@prisma/client";
import {
  deleteManagedBlobAssets,
  getPrivateBlobAsset,
  readLegacyLocalUpload,
  uploadPrivateBlobAsset,
  validateLocalPdfBuffer,
  validateManagedAssetReference,
} from "../src/lib/storage";

const db = new PrismaClient();

async function main() {
  const activeResume = await db.resume.findFirst({
    orderBy: { createdAt: "desc" },
  });

  if (!activeResume) {
    console.log("No active Resume record found in database. Nothing to migrate.");
    return;
  }

  // Idempotent guard: already migrated to configured private Vercel Blob and readable
  if (activeResume.url.startsWith("https://")) {
    try {
      const checked = validateManagedAssetReference(activeResume.url);
      if (checked.access === "private") {
        await head(checked.target);
        console.log("Active resume is already migrated to private Vercel Blob. No changes needed.");
        return;
      }
    } catch {
      console.warn("Existing remote resume reference could not be verified as private Blob.");
    }
  }

  if (!activeResume.url.startsWith("/uploads/")) {
    throw new Error(
      `Unsupported resume location for local migration (${activeResume.url}). Aborting without modifying records.`
    );
  }

  const localFile = await readLegacyLocalUpload(activeResume.url);
  if (!localFile) {
    throw new Error(`Local resume file missing at ${activeResume.url}`);
  }

  const validated = validateLocalPdfBuffer(localFile.buffer, activeResume.filename || localFile.filename);
  const originalSha256 = crypto.createHash("sha256").update(validated.buffer).digest("hex");
  const uploaded = await uploadPrivateBlobAsset(validated, "RESUME");

  try {
    const retrieved = await getPrivateBlobAsset(uploaded.assetRef);
    if (!retrieved || retrieved.size !== validated.size) {
      throw new Error("Uploaded private Blob verification read failed.");
    }

    const downloadedBytes = Buffer.from(await new Response(retrieved.stream).arrayBuffer());
    const uploadedSha256 = crypto.createHash("sha256").update(downloadedBytes).digest("hex");
    if (uploadedSha256 !== originalSha256) {
      throw new Error("Uploaded private Blob SHA-256 checksum mismatch.");
    }

    const updated = await db.resume.updateMany({
      where: {
        id: activeResume.id,
        url: activeResume.url,
        updatedAt: activeResume.updatedAt,
      },
      data: { url: uploaded.assetRef },
    });

    if (updated.count !== 1) {
      throw new Error(
        "Active Resume record changed concurrently during migration; preserving latest DB state."
      );
    }

    console.log(`Verified SHA-256 checksum match: ${uploadedSha256}`);
  } catch (err) {
    await deleteManagedBlobAssets(uploaded.assetRef).catch((cleanupErr) => {
      console.error("Failed to clean up orphan migrated resume blob:", cleanupErr);
    });
    throw err;
  }

  console.log("Successfully migrated active resume to private Vercel Blob.");
  console.log(`Preserved local recovery copy at: public${activeResume.url}`);
}

main()
  .catch((error) => {
    console.error("Resume migration failed:", error);
    process.exit(1);
  })
  .finally(async () => {
    await db.$disconnect();
  });
