import { NextRequest, NextResponse } from "next/server";
import { db, withDbRetry } from "@/lib/db";
import {
  handleAdminSecurityError,
  requireAdmin,
  requireProtectedAdminMutation,
} from "@/lib/auth";
import { recordAuditEvent } from "@/lib/audit";
import { isPrismaError } from "@/lib/prisma-errors";
import { classifyStorageError } from "@/lib/storage";
import { isUnauthorizedError, projectCreateSchema } from "@/lib/validators";
import {
  resolveVerifiedProjectGallery,
  resolveVerifiedProjectMedia,
} from "@/lib/media-cleanup";

export async function GET() {
  try {
    await requireAdmin();

    const projects = await withDbRetry(() =>
      db.project.findMany({
        orderBy: [
          { displayOrder: "asc" },
          { featured: "desc" },
          { createdAt: "desc" },
          { id: "asc" },
        ],
      })
    );

    return NextResponse.json(projects);
  } catch (error) {
    if (isUnauthorizedError(error)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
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
    const session = await requireProtectedAdminMutation(request);

    const body = await request.json();
    const parsed = projectCreateSchema.safeParse(body);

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
    const verifiedCover = await resolveVerifiedProjectMedia(data.image);
    const verifiedGallery = data.screenshots
      ? await resolveVerifiedProjectGallery(data.screenshots)
      : [];

    const project = await db.project.create({
      data: {
        title: data.title,
        slug: data.slug,
        category: data.category,
        description: data.description,
        technologies: data.technologies,
        image: verifiedCover,
        screenshots: verifiedGallery,
        githubUrl: data.githubUrl || null,
        liveUrl: data.liveUrl || null,
        featured: data.featured,
        published: data.published,
        displayOrder: data.displayOrder,
      },
    });

    await recordAuditEvent({
      adminId: session.adminId,
      action: "PROJECT_CREATED",
      resourceType: "Project",
      resourceId: project.id,
      summary: `Created project "${project.title}" (published=${project.published}).`,
      metadata: { slug: project.slug, published: project.published },
      request,
    });

    return NextResponse.json(project, { status: 201 });
  } catch (error) {
    const secError = handleAdminSecurityError(error);
    if (secError) return secError;

    if (isPrismaError(error, "P2002")) {
      return NextResponse.json(
        { error: "This project slug already exists." },
        { status: 409 }
      );
    }

    const storageClassified = classifyStorageError(error);
    if (storageClassified.code !== "STORAGE_INTERNAL_ERROR") {
      return NextResponse.json(
        { error: storageClassified.message, code: storageClassified.code },
        { status: storageClassified.status }
      );
    }

    console.error("Admin projects POST error:", error);

    return NextResponse.json(
      { error: "Unable to create project" },
      { status: 500 }
    );
  }
}
