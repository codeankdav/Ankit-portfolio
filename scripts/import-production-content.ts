import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { put } from "@vercel/blob";
import { PrismaClient } from "@prisma/client";

const args = new Set(process.argv.slice(2));
const apply = args.has("--apply") && args.has("--confirm-production");

function sha256Hex(buf: Buffer): string {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

async function main() {
  const exportPath = path.join(process.cwd(), ".tmp-content-export", "portfolio-export.json");
  if (!fs.existsSync(exportPath)) {
    throw new Error("Missing .tmp-content-export/portfolio-export.json");
  }
  const data = JSON.parse(fs.readFileSync(exportPath, "utf8"));
  const dbUrl = process.env.DATABASE_URL;
  const blobToken = process.env.BLOB_READ_WRITE_TOKEN;
  if (!dbUrl || !blobToken) {
    throw new Error("Missing production DATABASE_URL or BLOB_READ_WRITE_TOKEN.");
  }
  if (dbUrl.includes("ep-long-forest")) {
    throw new Error("Refusing to run against isolated ep-long-forest endpoint.");
  }

  const assetsDir = path.join(process.cwd(), ".tmp-content-export", "assets");
  const assetFiles = fs.existsSync(assetsDir) ? fs.readdirSync(assetsDir) : [];
  const urlMap = new Map<string, string>();
  const uploadedAssets: Array<{ file: string; sha256Prefix: string; destPrefix: string }> = [];

  if (apply) {
    for (let i = 0; i < (data.assetManifest || []).length; i++) {
      const item = data.assetManifest[i];
      const matchFile = assetFiles.find((f) => f.startsWith(`asset-${i}-`));
      if (!matchFile) {
        throw new Error(`Missing local backup file for asset index ${i}`);
      }
      const buf = fs.readFileSync(path.join(assetsDir, matchFile));
      const hash = sha256Hex(buf);
      const isPdf = matchFile.endsWith(".pdf");
      const contentType = isPdf ? "application/pdf" : "image/png";
      const pathname = `imported/${hash.slice(0, 16)}.${isPdf ? "pdf" : "png"}`;
      const uploaded = await put(pathname, buf, {
        access: "private",
        addRandomSuffix: false,
        allowOverwrite: true,
        contentType,
        token: blobToken,
      });
      urlMap.set(item.sourceUrl, uploaded.url);
      uploadedAssets.push({
        file: matchFile,
        sha256Prefix: hash.slice(0, 12),
        destPrefix: uploaded.url.slice(0, 40),
      });
    }
  }

  const remap = (u: string | null | undefined): string | null => {
    if (!u) return null;
    return urlMap.get(u) ?? u;
  };

  const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
  try {
    if (!apply) {
      const existingProjects = await prisma.project.findMany({ select: { slug: true } });
      const existingSlugs = new Set(existingProjects.map((p) => p.slug));
      console.log(
        JSON.stringify(
          {
            mode: "DRY_RUN",
            projectsToCreate: (data.projects || []).filter((p: { slug: string }) => !existingSlugs.has(p.slug)).length,
            projectsExisting: (data.projects || []).filter((p: { slug: string }) => existingSlugs.has(p.slug)).length,
            achievementsTotal: (data.achievements || []).length,
            assetsToUpload: (data.assetManifest || []).length,
          },
          null,
          2
        )
      );
      return;
    }

    await prisma.$transaction(async (tx) => {
      if (data.profile) {
        await tx.portfolioProfile.upsert({
          where: { id: "primary" },
          create: {
            id: "primary",
            draftJson: data.profile.draftJson,
            publishedJson: data.profile.publishedJson,
            draftVersion: data.profile.draftVersion ?? 1,
            publishedVersion: data.profile.publishedVersion ?? 1,
            isPublished: Boolean(data.profile.isPublished),
            publishedAt: data.profile.publishedAt ? new Date(data.profile.publishedAt) : new Date(),
          },
          update: {
            draftJson: data.profile.draftJson,
            publishedJson: data.profile.publishedJson,
            draftVersion: data.profile.draftVersion ?? 1,
            publishedVersion: data.profile.publishedVersion ?? 1,
            isPublished: Boolean(data.profile.isPublished),
            publishedAt: data.profile.publishedAt ? new Date(data.profile.publishedAt) : new Date(),
          },
        });
      }

      if (data.settings) {
        await tx.siteSettings.upsert({
          where: { id: "primary" },
          create: {
            id: "primary",
            draftJson: data.settings.draftJson,
            publishedJson: data.settings.publishedJson,
            draftVersion: data.settings.draftVersion ?? 1,
            publishedVersion: data.settings.publishedVersion ?? 1,
            isPublished: Boolean(data.settings.isPublished),
            publishedAt: data.settings.publishedAt ? new Date(data.settings.publishedAt) : new Date(),
          },
          update: {
            draftJson: data.settings.draftJson,
            publishedJson: data.settings.publishedJson,
            draftVersion: data.settings.draftVersion ?? 1,
            publishedVersion: data.settings.publishedVersion ?? 1,
            isPublished: Boolean(data.settings.isPublished),
            publishedAt: data.settings.publishedAt ? new Date(data.settings.publishedAt) : new Date(),
          },
        });
      }

      for (const p of data.projects || []) {
        await tx.project.upsert({
          where: { slug: p.slug },
          create: {
            title: p.title,
            slug: p.slug,
            category: p.category,
            description: p.description,
            technologies: p.technologies || [],
            image: remap(p.image),
            screenshots: (p.screenshots || []).map((s: string) => remap(s) || s),
            githubUrl: p.githubUrl,
            liveUrl: p.liveUrl,
            featured: Boolean(p.featured),
            published: Boolean(p.published),
            displayOrder: p.displayOrder ?? 0,
          },
          update: {
            title: p.title,
            category: p.category,
            description: p.description,
            technologies: p.technologies || [],
            image: remap(p.image),
            screenshots: (p.screenshots || []).map((s: string) => remap(s) || s),
            githubUrl: p.githubUrl,
            liveUrl: p.liveUrl,
            featured: Boolean(p.featured),
            published: Boolean(p.published),
            displayOrder: p.displayOrder ?? 0,
          },
        });
      }

      for (const a of data.achievements || []) {
        const existing = await tx.achievement.findFirst({ where: { title: a.title } });
        if (!existing) {
          await tx.achievement.create({
            data: {
              title: a.title,
              category: a.category,
              issuingOrganization: a.issuingOrganization,
              issueDate: a.issueDate,
              description: a.description,
              credentialId: a.credentialId ?? null,
              certificateUrl: remap(a.certificateUrl),
              certificateMime: a.certificateMime,
              featured: Boolean(a.featured),
              published: Boolean(a.published),
              displayOrder: a.displayOrder ?? 0,
            },
          });
        }
      }
    }, { maxWait: 15_000, timeout: 30_000 });

    console.log(
      JSON.stringify(
        {
          ok: true,
          mode: "APPLY",
          uploadedAssetsCount: uploadedAssets.length,
          uploadedAssets,
        },
        null,
        2
      )
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("Production import failed:", err);
  process.exit(1);
});
