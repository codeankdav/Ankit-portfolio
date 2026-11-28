
import { NextResponse } from "next/server";
import { db } from "@/lib/db";

export async function GET() {
  try {
    const resume = await db.resume.findFirst({
      orderBy: { createdAt: "desc" },
    });

    if (!resume) {
      return NextResponse.json(
        { error: "Resume not available yet." },
        { status: 404 }
      );
    }

    return NextResponse.redirect(resume.url);
  } catch (error) {
    console.error("Public resume error:", error);

    return NextResponse.json(
      { error: "Unable to retrieve resume." },
      { status: 500 }
    );
  }
}
