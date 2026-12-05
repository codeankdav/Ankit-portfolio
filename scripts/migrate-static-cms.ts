import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { evaluateTestEnvironment } from "./test-env-loader";
import {
  STATIC_ARSENAL_SEED,
  STATIC_EDUCATION_SEED,
  STATIC_PROFILE_DEFAULTS,
  STATIC_SITE_SETTINGS_DEFAULTS,
} from "../src/lib/cms-service";
import { education as staticEducation, portfolio as staticPortfolio } from "../src/lib/portfolio-data";

async function runMigration() {
  const isProdMode = process.argv.includes("--production");
  let dbUrl: string;
  if (isProdMode) {
    const explicitUrl = process.env.DATABASE_URL?.trim();
    if (!explicitUrl) {
      throw new Error("Missing explicit DATABASE_URL for --production mode.");
    }
    if (explicitUrl.includes("ep-long-forest")) {
      throw new Error("Refusing --production mode against isolated ep-long-forest endpoint.");
    }
    dbUrl = explicitUrl;
  } else {
    const envCheck = evaluateTestEnvironment({ requireMutations: true });
    if (!envCheck.ok) {
      throw new Error(
        `Refusing CMS backfill without verified isolation: ${envCheck.errors.join("; ")}`
      );
    }
    dbUrl = envCheck.runtimeEnv.DATABASE_URL ?? "";
  }

  const db = new PrismaClient({
    datasources: { db: { url: dbUrl } },
  });

  try {
    const now = new Date();
    const summary = {
      profileCreated: false,
      settingsCreated: false,
      categoriesCreated: 0,
      skillsCreated: 0,
      educationCreated: 0,
      skippedExisting: [] as string[],
    };

    await db.$transaction(async (tx) => {
      const existingProfile = await tx.portfolioProfile.findUnique({
        where: { id: "primary" },
        select: { id: true },
      });

      if (!existingProfile) {
        await tx.portfolioProfile.create({
          data: {
            id: "primary",
            draftJson: STATIC_PROFILE_DEFAULTS,
            publishedJson: STATIC_PROFILE_DEFAULTS,
            draftVersion: 1,
            publishedVersion: 1,
            isPublished: true,
            publishedAt: now,
          },
        });
        await tx.portfolioRevision.create({
          data: {
            entityType: "PROFILE",
            entityId: "primary",
            revisionNumber: 1,
            changeType: "MIGRATION",
            summary: "Initial static portfolio profile, hero, and contact backfill.",
            snapshotJson: STATIC_PROFILE_DEFAULTS,
          },
        });
        summary.profileCreated = true;
      } else {
        summary.skippedExisting.push("PortfolioProfile(primary)");
      }

      const existingSettings = await tx.siteSettings.findUnique({
        where: { id: "primary" },
        select: { id: true },
      });

      if (!existingSettings) {
        await tx.siteSettings.create({
          data: {
            id: "primary",
            draftJson: STATIC_SITE_SETTINGS_DEFAULTS,
            publishedJson: STATIC_SITE_SETTINGS_DEFAULTS,
            draftVersion: 1,
            publishedVersion: 1,
            isPublished: true,
            publishedAt: now,
          },
        });
        await tx.portfolioRevision.create({
          data: {
            entityType: "SETTINGS",
            entityId: "primary",
            revisionNumber: 1,
            changeType: "MIGRATION",
            summary: "Initial static SEO and visual preset backfill.",
            snapshotJson: STATIC_SITE_SETTINGS_DEFAULTS,
          },
        });
        summary.settingsCreated = true;
      } else {
        summary.skippedExisting.push("SiteSettings(primary)");
      }

      for (const catSpec of STATIC_ARSENAL_SEED) {
        const existingCat = await tx.skillCategory.findUnique({
          where: { layerKey: catSpec.layerKey },
          select: { id: true },
        });

        if (existingCat) {
          summary.skippedExisting.push(`SkillCategory(${catSpec.layerKey})`);
          continue;
        }

        const createdCat = await tx.skillCategory.create({
          data: {
            layerKey: catSpec.layerKey,
            label: catSpec.label,
            shortLabel: catSpec.shortLabel,
            iconKey: catSpec.iconKey,
            accentHex: catSpec.accentHex,
            displayOrder: catSpec.displayOrder,
            isVisibleInDraft: true,
            deletedInDraft: false,
            isPublished: true,
            publishedAt: now,
            publishedSnapshot: {
              layerKey: catSpec.layerKey,
              label: catSpec.label,
              shortLabel: catSpec.shortLabel,
              iconKey: catSpec.iconKey,
              accentHex: catSpec.accentHex,
              displayOrder: catSpec.displayOrder,
            },
          },
        });
        summary.categoriesCreated += 1;

        await tx.skillItem.createMany({
          data: catSpec.items.map((skill) => ({
            categoryId: createdCat.id,
            name: skill.name,
            iconKey: skill.iconKey,
            featured: skill.featured,
            displayOrder: skill.displayOrder,
            isVisibleInDraft: true,
            deletedInDraft: false,
            isPublished: true,
            publishedAt: now,
            publishedSnapshot: {
              categoryId: createdCat.id,
              categoryLayerKey: createdCat.layerKey,
              name: skill.name,
              iconKey: skill.iconKey,
              featured: skill.featured,
              displayOrder: skill.displayOrder,
            },
          })),
        });
        summary.skillsCreated += catSpec.items.length;
      }

      const eduCount = await tx.education.count();
      if (eduCount === 0) {
        for (const edu of STATIC_EDUCATION_SEED) {
          await tx.education.create({
            data: {
              institution: edu.institution,
              degree: edu.degree,
              fieldOfStudy: edu.fieldOfStudy,
              period: edu.period,
              isCurrent: edu.isCurrent,
              description: edu.description,
              focusAreas: [...edu.focusAreas],
              displayOrder: edu.displayOrder,
              isVisibleInDraft: true,
              deletedInDraft: false,
              isPublished: true,
              publishedAt: now,
              publishedSnapshot: {
                institution: edu.institution,
                degree: edu.degree,
                fieldOfStudy: edu.fieldOfStudy,
                period: edu.period,
                isCurrent: edu.isCurrent,
                description: edu.description,
                focusAreas: [...edu.focusAreas],
                displayOrder: edu.displayOrder,
              },
            },
          });
          summary.educationCreated += 1;
        }
      } else {
        summary.skippedExisting.push(`Education(existingCount=${eduCount})`);
      }

      if (
        summary.profileCreated ||
        summary.settingsCreated ||
        summary.categoriesCreated > 0 ||
        summary.educationCreated > 0
      ) {
        await tx.auditLog.create({
          data: {
            action: "CMS_INITIAL_MIGRATION",
            resourceType: "PortfolioCms",
            resourceId: "primary",
            summary: `Backfilled static CMS records on isolated DB (${summary.categoriesCreated} categories, ${summary.skillsCreated} skills, ${summary.educationCreated} education).`,
            metadata: {
              categoriesCreated: summary.categoriesCreated,
              skillsCreated: summary.skillsCreated,
              educationCreated: summary.educationCreated,
            },
            success: true,
          },
        });
      }
    },
      { maxWait: 15000, timeout: 60000 }
    );

    // Source-vs-DB Parity Check
    const [migratedProfile, migratedSettings, migratedCats, migratedEdu, expCount] =
      await Promise.all([
        db.portfolioProfile.findUnique({ where: { id: "primary" } }),
        db.siteSettings.findUnique({ where: { id: "primary" } }),
        db.skillCategory.findMany({
          orderBy: { displayOrder: "asc" },
          include: { skills: { orderBy: { displayOrder: "asc" } } },
        }),
        db.education.findMany({ orderBy: { displayOrder: "asc" } }),
        db.experienceEntry.count(),
      ]);

    const mismatches: string[] = [];
    if (summary.profileCreated) {
      const pubProf = (migratedProfile?.publishedJson ?? {}) as Record<string, unknown>;
      if (pubProf.designation !== staticPortfolio.role) {
        mismatches.push(`designation mismatch: ${String(pubProf.designation)}`);
      }
      if (pubProf.location !== staticPortfolio.location) {
        mismatches.push(`location mismatch: ${String(pubProf.location)}`);
      }
      if (pubProf.githubUrl !== new URL(staticPortfolio.github).toString()) {
        mismatches.push(`githubUrl mismatch: ${String(pubProf.githubUrl)}`);
      }
      if (pubProf.biography !== staticPortfolio.introduction) {
        mismatches.push(`biography mismatch`);
      }
    }

    const totalMigratedSkills = migratedCats.reduce((acc, c) => acc + c.skills.length, 0);
    if (summary.categoriesCreated > 0) {
      if (migratedCats.length !== 6) {
        mismatches.push(`expected 6 skill categories, found ${migratedCats.length}`);
      }
      if (totalMigratedSkills !== 19) {
        mismatches.push(`expected 19 arsenal skills, found ${totalMigratedSkills}`);
      }
    }
    if (summary.educationCreated > 0) {
      if (
        migratedEdu.length < 1 ||
        migratedEdu[0].institution !== staticEducation[0].organization ||
        migratedEdu[0].degree !== staticEducation[0].title ||
        migratedEdu[0].period !== staticEducation[0].period
      ) {
        mismatches.push("education source parity mismatch");
      }
    }

    assert.equal(mismatches.length, 0, `CMS parity mismatches: ${mismatches.join("; ")}`);

    console.log(
      JSON.stringify(
        {
          ok: true,
          branch: isProdMode ? "production" : "portfolio-dev-testing",
          summary,
          parityCheck: {
            profileMatchesStatic: Boolean(migratedProfile?.isPublished),
            settingsPublished: Boolean(migratedSettings?.isPublished),
            categoriesCount: migratedCats.length,
            skillsCount: totalMigratedSkills,
            educationCount: migratedEdu.length,
            experienceCount: expCount,
            mismatches,
          },
        },
        null,
        2
      )
    );
  } finally {
    await db.$disconnect();
  }
}

runMigration().catch((err) => {
  console.error("Static CMS migration failed:", err);
  process.exit(1);
});
