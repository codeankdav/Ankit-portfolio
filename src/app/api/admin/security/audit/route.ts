import { unstable_rethrow } from "next/navigation";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { handleAdminSecurityError, requireAdmin } from "@/lib/auth";

export async function GET(request: NextRequest) {
  try {
    await requireAdmin();

    const searchParams = request.nextUrl.searchParams;
    const rawPage = Number.parseInt(searchParams.get("page") || "1", 10);
    const rawLimit = Number.parseInt(searchParams.get("limit") || "25", 10);
    const actionFilter = searchParams.get("action")?.trim() || "";
    const statusFilter = searchParams.get("status")?.trim().toLowerCase() || "";

    const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;
    const limit =
      Number.isFinite(rawLimit) && rawLimit >= 5 && rawLimit <= 100 ? rawLimit : 25;

    const where: {
      action?: string;
      success?: boolean;
    } = {};

    if (actionFilter && actionFilter !== "ALL") {
      where.action = actionFilter;
    }
    if (statusFilter === "success") {
      where.success = true;
    } else if (statusFilter === "failure") {
      where.success = false;
    }

    const [total, logs, distinctActions] = await Promise.all([
      db.auditLog.count({ where }),
      db.auditLog.findMany({
        where,
        orderBy: [{ createdAt: "desc" }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          action: true,
          resourceType: true,
          resourceId: true,
          summary: true,
          metadata: true,
          ipHash: true,
          success: true,
          createdAt: true,
        },
      }),
      db.auditLog.findMany({
        distinct: ["action"],
        orderBy: { action: "asc" },
        select: { action: true },
        take: 60,
      }),
    ]);

    return NextResponse.json(
      {
        logs,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / limit)),
        },
        availableActions: distinctActions.map((item) => item.action),
      },
      {
        status: 200,
        headers: { "Cache-Control": "private, no-store, max-age=0" },
      }
    );
  } catch (error) {
    unstable_rethrow(error);
    const secError = handleAdminSecurityError(error);
    if (secError) return secError;

    console.error("Admin audit logs GET error:", error);
    return NextResponse.json(
      { error: "Unable to load security audit logs." },
      { status: 500 }
    );
  }
}
