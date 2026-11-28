
import { NextRequest, NextResponse } from "next/server";
import { put, del } from "@vercel/blob";
import { promises as fs } from "fs";
import path from "path";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";

const MAX_SIZE = 4 * 1024 * 1024;

function unauthorized(error: unknown) {
  return (
    error instanceof Error &&
    error.message === "UNAUTHORIZED"
  );
}

export async function GET() {
  try {
    await requireAdmin();

    const resume = await db.resume.findFirst({
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json({ resume });
  } catch (error) {
    if (unauthorized(error)) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    console.error("Resume GET error:", error);

    return NextResponse.json(
      { error: "Unable to load resume" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    await requireAdmin();

    const formData = await request.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "Please select a PDF file." },
        { status: 400 }
      );
    }

    if (
      file.size === 0 ||
      file.size > MAX_SIZE ||
      file.type !== "application/pdf" ||
      !file.name.toLowerCase().endsWith(".pdf")
    ) {
      return NextResponse.json(
        { error: "Upload a valid PDF smaller than 4 MB." },
        { status: 400 }
      );
    }

    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);
    const signature = new TextDecoder().decode(bytes.slice(0, 5));

    if (signature !== "%PDF-") {
      return NextResponse.json(
        { error: "The selected file is not a valid PDF." },
        { status: 400 }
      );
    }

    const previousResumes = await db.resume.findMany({
      orderBy: { createdAt: "desc" },
    });

    const safeName = file.name
      .replace(/[^a-zA-Z0-9._-]/g, "-")
      .slice(-100);

    let fileUrl = "";

    // 1. Try Vercel Blob first if token is available
    if (process.env.BLOB_READ_WRITE_TOKEN) {
      try {
        const blob = await put(
          `resumes/${Date.now()}-${safeName}`,
          file,
          {
            access: "public",
            addRandomSuffix: true,
            contentType: "application/pdf",
            cacheControlMaxAge: 60,
          }
        );
        fileUrl = blob.url;
      } catch (blobError) {
        console.warn("Vercel Blob failed, falling back to local public storage:", blobError);
      }
    }

    // 2. Fallback to local /public/uploads/resumes directory
    if (!fileUrl) {
      const uploadsDir = path.join(process.cwd(), "public", "uploads", "resumes");
      await fs.mkdir(uploadsDir, { recursive: true });
      const filename = `${Date.now()}-${safeName}`;
      const filePath = path.join(uploadsDir, filename);
      await fs.writeFile(filePath, buffer);
      fileUrl = `/uploads/resumes/${filename}`;
    }

    const resume = await db.resume.create({
      data: {
        url: fileUrl,
        filename: file.name,
      },
    });

    // Keep only the newest resume record.
    await db.resume.deleteMany({
      where: {
        id: { not: resume.id },
      },
    });

    // Clean up older resumes
    for (const oldResume of previousResumes) {
      if (oldResume.url !== fileUrl) {
        if (oldResume.url.startsWith("http")) {
          try {
            await del(oldResume.url);
          } catch (err) {
            console.error("Old blob cleanup failed:", err);
          }
        } else if (oldResume.url.startsWith("/uploads/")) {
          try {
            const oldPath = path.join(process.cwd(), "public", oldResume.url);
            await fs.unlink(oldPath);
          } catch {
            // Ignore missing local file
          }
        }
      }
    }

    return NextResponse.json(
      {
        success: true,
        message: "Resume uploaded successfully.",
        resume,
      },
      { status: 201 }
    );
  } catch (error) {
    if (unauthorized(error)) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    console.error("Resume upload error:", error);

    const errorMessage =
      error instanceof Error ? error.message : "Unable to upload resume.";

    return NextResponse.json(
      { error: errorMessage },
      { status: 500 }
    );
  }
}
