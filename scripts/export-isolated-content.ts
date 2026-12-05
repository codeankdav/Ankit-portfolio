import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { evaluateTestEnvironment } from "./test-env-loader";

async function main() {
  const envCheck = evaluateTestEnvironment({ requireMutations: false });
  if (!envCheck.ok || envCheck.sanitizedConfig.expectedBranch !== "portfolio-dev-testing") {
    throw new Error(`Isolation check failed: ${envCheck.errors.join("; ")}`);
  }

  const outDir = path.join(process.cwd(), ".tmp-content-export");
  fs.mkdirSync(outDir, { recursive: true });

  const prisma = new PrismaClient({
    datasources: { db: { url: envCheck.runtimeEnv.DATABASE_URL } },
  });

  try {
    const [
      profile,
      settings,
      skillCategories,
      education,
      experience,
      projects,
      achievements,
      resume,
      resumeVersions,
    ] = await Promise.all([
      prisma.portfolioProfile.findFirst(),
      prisma.siteSettings.findFirst(),
      prisma.skillCategory.findMany({ include: { skills: true }, orderBy: { displayOrder: "asc" } }),
      prisma.education.findMany({ orderBy: { displayOrder: "asc" } }),
      prisma.experienceEntry.findMany({ orderBy: { displayOrder: "asc" } }),
      prisma.project.findMany({ orderBy: { displayOrder: "asc" } }),
      prisma.achievement.findMany({ orderBy: { displayOrder: "asc" } }),
      prisma.resume.findFirst(),
      prisma.resumeVersion.findMany({ orderBy: { versionNumber: "desc" } }),
    ]);

    const blobRefs = new Set<string>();
    for (const p of projects) {
      if (p.image) blobRefs.add(p.image);
      for (const s of p.screenshots || []) blobRefs.add(s);
    }
    for (const a of achievements) {
      if (a.certificateUrl) blobRefs.add(a.certificateUrl);
    }
    if (resume?.url) blobRefs.add(resume.url);
    for (const rv of resumeVersions) {
      if (rv.url) blobRefs.add(rv.url);
    }

    const payload = {
      exportedAt: new Date().toISOString(),
      sourceBranch: envCheck.sanitizedConfig.expectedBranch,
      profile,
      settings,
      skillCategories,
      education,
      experience,
      projects,
      achievements,
      resume,
      resumeVersions,
      assetManifest: Array.from(blobRefs).map((url) => ({
        sourceUrl: url,
        sha256: crypto.createHash("sha256").update(url).digest("hex").slice(0, 16),
      })),
    };

    const outPath = path.join(outDir, "portfolio-export.json");
    fs.writeFileSync(outPath, JSON.stringify(payload, null, 2), "utf8");
    console.log(
      JSON.stringify(
        {
          ok: true,
          outPath: ".tmp-content-export/portfolio-export.json",
          counts: {
            profile: profile ? 1 : 0,
            settings: settings ? 1 : 0,
            skillCategories: skillCategories.length,
            education: education.length,
            experience: experience.length,
            projects: projects.length,
            achievements: achievements.length,
            resume: resume ? 1 : 0,
            resumeVersions: resumeVersions.length,
            assets: blobRefs.size,
          },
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
  console.error("Export failed:", err);
  process.exit(1);
});
