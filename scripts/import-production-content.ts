import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";

const args = new Set(process.argv.slice(2));
const apply = args.has("--apply") && args.has("--confirm-production");

async function main() {
  const exportPath = path.join(process.cwd(), ".tmp-content-export", "portfolio-export.json");
  if (!fs.existsSync(exportPath)) {
    throw new Error("Missing .tmp-content-export/portfolio-export.json. Run export-isolated-content.ts first.");
  }

  const data = JSON.parse(fs.readFileSync(exportPath, "utf8"));
  const dbUrl = process.env.DATABASE_URL;
  const blobToken = process.env.BLOB_READ_WRITE_TOKEN;
  if (!dbUrl || !blobToken) {
    throw new Error("Missing production DATABASE_URL or BLOB_READ_WRITE_TOKEN.");
  }

  const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
  try {
    const existingProjects = await prisma.project.findMany({ select: { slug: true } });
    const existingSlugs = new Set(existingProjects.map((p) => p.slug));

    const projectsToCreate = (data.projects || []).filter((p: { slug: string }) => !existingSlugs.has(p.slug));
    const projectsSkipped = (data.projects || []).filter((p: { slug: string }) => existingSlugs.has(p.slug));

    console.log(
      JSON.stringify(
        {
          mode: apply ? "APPLY" : "DRY_RUN",
          sourceBranch: data.sourceBranch,
          summary: {
            projectsTotal: (data.projects || []).length,
            projectsToCreate: projectsToCreate.length,
            projectsExistingSkipped: projectsSkipped.length,
            achievementsTotal: (data.achievements || []).length,
            assetsToRemap: (data.assetManifest || []).length,
          },
          note: apply
            ? "Apply mode requires explicit Blob copy & per-model upsert."
            : "Dry-run complete. No production writes performed.",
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
  console.error("Production import check failed:", err);
  process.exit(1);
});
