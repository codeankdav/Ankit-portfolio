
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { isPrismaError } from "@/lib/prisma-errors";

const updateSchema = z.object({
  title: z.string().trim().min(2).max(100).optional(),
  slug: z.string().trim().min(2).max(120)
    .regex(/^[a-z0-9-]+$/).optional(),
  category: z.string().trim().min(2).max(80).optional(),
  description: z.string().trim().min(10).max(3000).optional(),
  technologies: z.array(
    z.string().trim().min(1).max(40)
  ).max(15).optional(),
  image: z.union([z.string().url(), z.literal("")])
    .nullable().optional(),
  githubUrl: z.union([z.string().url(), z.literal("")])
    .nullable().optional(),
  liveUrl: z.union([z.string().url(), z.literal("")])
    .nullable().optional(),
  featured: z.boolean().optional(),
  published: z.boolean().optional(),
}).refine(
  (data) => Object.keys(data).length > 0,
  { message: "At least one field is required" }
);

type Context = {
  params: Promise<{ id: string }>;
};

function isUnauthorized(error: unknown) {
  return error instanceof Error && error.message === "UNAUTHORIZED";
}

function isMissingRecord(error: unknown) {
  return isPrismaError(error, "P2025");
}

function isDuplicateSlug(error: unknown) {
  return isPrismaError(error, "P2002");
}

export async function PATCH(
  request: NextRequest,
  context: Context
) {
  try {
    await requireAdmin();

    const { id } = await context.params;
    const body = await request.json();
    const parsed = updateSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid project data" },
        { status: 400 }
      );
    }

    const data = parsed.data;

    const project = await db.project.update({
      where: { id },
      data: {
        ...data,
        ...(data.image !== undefined && {
          image: data.image || null,
        }),
        ...(data.githubUrl !== undefined && {
          githubUrl: data.githubUrl || null,
        }),
        ...(data.liveUrl !== undefined && {
          liveUrl: data.liveUrl || null,
        }),
      },
    });

    return NextResponse.json(project);
  } catch (error) {
    if (isUnauthorized(error)) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    if (isMissingRecord(error)) {
      return NextResponse.json(
        { error: "Project not found" },
        { status: 404 }
      );
    }

    if (isDuplicateSlug(error)) {
      return NextResponse.json(
        { error: "This project slug already exists." },
        { status: 409 }
      );
    }

    console.error("Project PATCH error:", error);

    return NextResponse.json(
      { error: "Unable to update project" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: NextRequest,
  context: Context
) {
  try {
    await requireAdmin();

    const { id } = await context.params;

    await db.project.delete({
      where: { id },
    });

    return NextResponse.json({
      success: true,
      message: "Project deleted successfully",
    });
  } catch (error) {
    if (isUnauthorized(error)) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    if (isMissingRecord(error)) {
      return NextResponse.json(
        { error: "Project not found" },
        { status: 404 }
      );
    }

    console.error("Project DELETE error:", error);

    return NextResponse.json(
      { error: "Unable to delete project" },
      { status: 500 }
    );
  }
}
