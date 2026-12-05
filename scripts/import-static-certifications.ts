import { PrismaClient } from "@prisma/client";
import { certifications } from "../src/lib/portfolio-data";

/**
 * Idempotent migration helper to seed the existing static certification titles
 * from src/lib/portfolio-data.ts into PostgreSQL as draft CERTIFICATION rows.
 *
 * Intentionally creates entries with published = false and leaves optional metadata
 * (issuer, date, credentialId, certificate file) blank so the admin can attach verified
 * certificates and publish explicitly in Admin Studio before removing static rows in Experience.tsx.
 *
 * Usage (explicit operator invocation only):
 *   npx tsx scripts/import-static-certifications.ts
 */
async function main() {
  const prisma = new PrismaClient();

  try {
    const existing = await prisma.achievement.findMany({
      select: { id: true, title: true, category: true },
    });

    const existingTitles = new Set(
      existing.map((item) => item.title.trim().toLowerCase())
    );

    let created = 0;
    let skipped = 0;

    for (let index = 0; index < certifications.length; index += 1) {
      const title = certifications[index]?.trim();
      if (!title) continue;

      if (existingTitles.has(title.toLowerCase())) {
        skipped += 1;
        continue;
      }

      await prisma.achievement.create({
        data: {
          title,
          category: "CERTIFICATION",
          featured: false,
          published: false,
          displayOrder: index,
        },
      });

      existingTitles.add(title.toLowerCase());
      created += 1;
    }

    console.log(
      `Static certification import finished: created=${created}, skipped=${skipped}, totalSource=${certifications.length}`
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("Static certification import failed:", err);
  process.exit(1);
});
