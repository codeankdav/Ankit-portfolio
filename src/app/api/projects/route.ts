import { NextResponse } from "next/server";
import { db, withDbRetry } from "@/lib/db";
import { toPublicProjectDto } from "@/lib/validators";

export async function GET() {
  try {
    const projects = await withDbRetry(() =>
      db.project.findMany({
        where: {
          published: true,
        },
        orderBy: [
          { displayOrder: "asc" },
          { featured: "desc" },
          { createdAt: "desc" },
          { id: "asc" },
        ],
      })
    );

    return NextResponse.json(projects.map(toPublicProjectDto), {
      status: 200,
      headers: {
        "Cache-Control": "private, no-store, max-age=0",
      },
    });
  } catch (error) {
    console.error("GET /api/projects failed:", error);

    return NextResponse.json(
      { error: "Unable to load projects" },
      { status: 500 }
    );
  }
}
