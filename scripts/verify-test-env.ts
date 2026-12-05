import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import { list } from "@vercel/blob";
import { PrismaClient } from "@prisma/client";
import { evaluateTestEnvironment } from "./test-env-loader";

interface CliOptions {
  requireMutations: boolean;
  skipLiveProbes: boolean;
  json: boolean;
}

function parseArgs(argv: string[]): CliOptions {
  return {
    requireMutations: argv.includes("--require-mutations"),
    skipLiveProbes: argv.includes("--skip-live-probes"),
    json: argv.includes("--json"),
  };
}

async function runLiveProbes(runtimeEnv: NodeJS.ProcessEnv) {
  const prisma = new PrismaClient({
    datasources: {
      db: {
        url: runtimeEnv.DATABASE_URL,
      },
    },
  });

  try {
    const [migrations, dbInfo, counts, activeResume] = await Promise.all([
      prisma.$queryRaw<Array<{ migration_name: string; finished_at: Date | null }>>`
        SELECT migration_name, finished_at
        FROM "_prisma_migrations"
        ORDER BY finished_at ASC NULLS LAST, migration_name ASC
      `,
      prisma.$queryRaw<Array<{ db_name: string }>>`
        SELECT current_database() AS db_name
      `,
      Promise.all([
        prisma.admin.count(),
        prisma.project.count(),
        prisma.achievement.count(),
        prisma.message.count(),
        prisma.resume.count(),
      ]),
      prisma.resume.findFirst({
        orderBy: { createdAt: "desc" },
        select: { id: true, url: true, filename: true, updatedAt: true },
      }),
    ]);

    // Verify Prisma CLI resolves the exact same isolated DB without touching migrations
    const prismaMigrateStatusOutput = execFileSync(
      "npx",
      ["prisma", "migrate", "status"],
      {
        cwd: process.cwd(),
        env: runtimeEnv,
        encoding: "utf8",
      }
    );

    // Read-only probe against independent private Vercel Blob test store
    const blobListing = await list({
      limit: 10,
      token: runtimeEnv.BLOB_READ_WRITE_TOKEN,
    });

    const resumeUrlHash = activeResume?.url
      ? crypto.createHash("sha256").update(activeResume.url).digest("hex").slice(0, 12)
      : null;

    let resumeBlobHostPrefix: string | null = null;
    if (activeResume?.url && activeResume.url.startsWith("https://")) {
      try {
        resumeBlobHostPrefix = `${new URL(activeResume.url).hostname.split(".")[0].slice(0, 6)}...`;
      } catch {
        resumeBlobHostPrefix = null;
      }
    }

    return {
      databaseName: dbInfo[0]?.db_name || null,
      appliedMigrations: migrations.map((m) => ({
        name: m.migration_name,
        finished: Boolean(m.finished_at),
      })),
      prismaMigrateStatusClean: prismaMigrateStatusOutput.includes("Database schema is up to date"),
      counts: {
        admin: counts[0],
        project: counts[1],
        achievement: counts[2],
        message: counts[3],
        resume: counts[4],
      },
      protectedResumeBaseline: activeResume
        ? {
            id: activeResume.id,
            filename: activeResume.filename,
            urlSha256Prefix: resumeUrlHash,
            blobStorePrefix: resumeBlobHostPrefix,
            updatedAt: activeResume.updatedAt.toISOString(),
          }
        : null,
      testBlobStoreSampleCount: blobListing.blobs.length,
    };
  } finally {
    await prisma.$disconnect();
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const check = evaluateTestEnvironment({
    projectRoot: process.cwd(),
    requireMutations: opts.requireMutations,
  });

  let liveProbe: Awaited<ReturnType<typeof runLiveProbes>> | null = null;
  let probeError: string | null = null;

  if (check.ok && !opts.skipLiveProbes) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        probeError = null;
        liveProbe = await runLiveProbes(check.runtimeEnv);
        break;
      } catch (err) {
        probeError = err instanceof Error ? err.message : String(err);
        if (attempt === 1) {
          await new Promise((r) => setTimeout(r, 1500));
        }
      }
    }
  }

  const finalOk = check.ok && (opts.skipLiveProbes || (!probeError && Boolean(liveProbe?.prismaMigrateStatusClean)));

  const summary = {
    ok: finalOk,
    mode: opts.requireMutations ? "mutation-preflight" : "env-verification",
    envFileExists: check.envFileExists,
    sanitizedConfig: check.sanitizedConfig,
    productionFingerprint: check.productionFingerprint,
    testFingerprint: check.testFingerprint,
    errors: probeError ? [...check.errors, `Live probe failed: ${probeError}`] : check.errors,
    warnings: check.warnings,
    liveProbe,
  };

  if (opts.json) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    console.log("Phase 8 Test Environment Verification");
    console.log("===================================");
    console.log(`Status: ${summary.ok ? "PASS (ISOLATED)" : "BLOCKED"}`);
    console.log(`Env file present: ${summary.envFileExists}`);
    console.log(
      `DB fingerprints -> prod: ${summary.productionFingerprint.db.hostPrefix ?? "n/a"} (${summary.productionFingerprint.db.sha256Prefix ?? "n/a"}) | test: ${summary.testFingerprint.db.hostPrefix ?? "n/a"} (${summary.testFingerprint.db.sha256Prefix ?? "n/a"})`
    );
    console.log(
      `Blob store fingerprints -> prod: ${summary.productionFingerprint.blob.storeIdPrefix ?? "n/a"} (${summary.productionFingerprint.blob.sha256Prefix ?? "n/a"}) | test: ${summary.testFingerprint.blob.storeIdPrefix ?? "n/a"} (${summary.testFingerprint.blob.sha256Prefix ?? "n/a"})`
    );
    console.log(
      `Server target: ${summary.sanitizedConfig.siteUrl} (emailDisabled=${summary.sanitizedConfig.emailDisabled})`
    );
    if (summary.warnings.length > 0) {
      console.log("Warnings:");
      for (const w of summary.warnings) console.log(`  - ${w}`);
    }
    if (summary.errors.length > 0) {
      console.log("Blocking errors:");
      for (const e of summary.errors) console.log(`  - ${e}`);
    }
    if (summary.liveProbe) {
      console.log("Live database & Blob probes:");
      console.log(`  - Migrations applied: ${summary.liveProbe.appliedMigrations.length}`);
      console.log(`  - Schema up to date: ${summary.liveProbe.prismaMigrateStatusClean}`);
      console.log(`  - Table counts: ${JSON.stringify(summary.liveProbe.counts)}`);
      console.log(`  - Protected Resume baseline: ${JSON.stringify(summary.liveProbe.protectedResumeBaseline)}`);
      console.log(`  - Test Blob store sample objects: ${summary.liveProbe.testBlobStoreSampleCount}`);
    }
  }

  if (!finalOk) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("Verification script crashed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
