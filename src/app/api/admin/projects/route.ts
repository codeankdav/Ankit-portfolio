
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { isPrismaError } from "@/lib/prisma-errors";

const projectSchema = z.object({
  title: z.string().trim().min(2).max(100),
  slug: z.string().trim().min(2).max(120)
    .regex(/^[a-z0-9-]+$/),
  category: z.string().trim().min(2).max(80),
  description: z.string().trim().min(10).max(3000),
  technologies: z.array(
    z.string().trim().min(1).max(40)
  ).max(15),
  image: z.union([z.string().url(), z.literal("")]).optional(),
  githubUrl: z.union([z.string().url(), z.literal("")]).optional(),
  liveUrl: z.union([z.string().url(), z.literal("")]).optional(),
  featured: z.boolean().default(false),
  published: z.boolean().default(true),
});

function isUnauthorized(error: unknown) {
  return error instanceof Error && error.message === "UNAUTHORIZED";
}

export async function GET() {
  try {
    await requireAdmin();

    const projects = await db.project.findMany({
      orderBy: [
        { featured: "desc" },
        { createdAt: "desc" },
      ],
    });

    return NextResponse.json(projects);
  } catch (error) {
    if (isUnauthorized(error)) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    console.error("Admin projects GET error:", error);

    return NextResponse.json(
      { error: "Unable to load projects" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    await requireAdmin();

    const body = await request.json();
    const parsed = projectSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid project details",
          details: parsed.error.flatten(),
        },
        { status: 400 }
      );
    }

    const data = parsed.data;

    const project = await db.project.create({
      data: {
        ...data,
        image: data.image || null,
        githubUrl: data.githubUrl || null,
        liveUrl: data.liveUrl || null,
      },
    });

    return NextResponse.json(project, { status: 201 });
  } catch (error) {
    if (isUnauthorized(error)) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    if (isPrismaError(error, "P2002")) {
      return NextResponse.json(
        { error: "This project slug already exists." },
        { status: 409 }
      );
    }

    console.error("Admin projects POST error:", error);

    return NextResponse.json(
      { error: "Unable to create project" },
      { status: 500 }
    );
  }
}
