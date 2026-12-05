import { NextRequest, NextResponse } from "next/server";
import { db, withDbRetry } from "@/lib/db";
import {
  ACHIEVEMENT_CATEGORIES,
  toPublicAchievementDto,
  type AchievementCategoryValue,
} from "@/lib/validators";

export async function GET(request: NextRequest) {
  const rawCategory = request.nextUrl.searchParams
    .get("category")
    ?.trim()
    .toUpperCase();

  try {
    let categoryFilter: AchievementCategoryValue | undefined;

    if (rawCategory && rawCategory !== "ALL") {
      if (!ACHIEVEMENT_CATEGORIES.includes(rawCategory as AchievementCategoryValue)) {
        return NextResponse.json(
          { error: "Invalid achievement category filter." },
          { status: 400 }
        );
      }
      categoryFilter = rawCategory as AchievementCategoryValue;
    }

    const achievements = await withDbRetry(() =>
      db.achievement.findMany({
        where: {
          published: true,
          ...(categoryFilter ? { category: categoryFilter } : {}),
        },
        orderBy: [
          { displayOrder: "asc" },
          { featured: "desc" },
          { issueDate: "desc" },
          { createdAt: "desc" },
          { id: "asc" },
        ],
      })
    );

    return NextResponse.json(achievements.map(toPublicAchievementDto), {
      status: 200,
      headers: {
        "Cache-Control": "private, no-store, max-age=0",
      },
    });
  } catch (error) {
    console.error("GET /api/achievements failed:", error);

    return NextResponse.json(
      { error: "Unable to load achievements" },
      { status: 500 }
    );
  }
}
