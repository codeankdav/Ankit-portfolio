
import { NextResponse } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { db, withDbRetry } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";

export async function GET() {
  try {
    await requireAdmin();

    const messages = await withDbRetry(() =>
      db.message.findMany({
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      })
    );

    return NextResponse.json(messages);
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof Error && error.message === "UNAUTHORIZED") {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    console.error("Admin messages GET error:", error);

    return NextResponse.json(
      { error: "Unable to load messages" },
      { status: 500 }
    );
  }
}
