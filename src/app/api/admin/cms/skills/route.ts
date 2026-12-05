import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import {
  APPROVED_ARSENAL_LAYERS,
  APPROVED_CATEGORY_ICONS,
  APPROVED_TECH_ICON_KEYS,
} from "@/lib/cms-identity";
import {
  MAX_SKILLS_PER_CATEGORY,
  MAX_TOTAL_SKILLS,
  handleCmsApiError,
} from "@/lib/cms-service";
import { db } from "@/lib/db";

export async function GET() {
  try {
    await requireAdmin();

    const categories = await db.skillCategory.findMany({
      where: { deletedInDraft: false },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: {
        skills: {
          where: { deletedInDraft: false },
          orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
        },
      },
    });

    return NextResponse.json(
      {
        categories,
        constraints: {
          maxSkillsPerCategory: MAX_SKILLS_PER_CATEGORY,
          maxTotalSkills: MAX_TOTAL_SKILLS,
          approvedLayers: APPROVED_ARSENAL_LAYERS,
          approvedCategoryIcons: APPROVED_CATEGORY_ICONS,
          approvedTechIconKeys: APPROVED_TECH_ICON_KEYS,
        },
      },
      {
        status: 200,
        headers: { "Cache-Control": "private, no-store, max-age=0" },
      }
    );
  } catch (error) {
    return handleCmsApiError(error);
  }
}
