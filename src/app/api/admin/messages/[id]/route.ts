import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { handleAdminSecurityError, requireProtectedAdminMutation } from "@/lib/auth";
import { recordAuditEvent } from "@/lib/audit";
import { isPrismaError } from "@/lib/prisma-errors";
import { messageUpdateSchema } from "@/lib/validators";

type Context = {
  params: Promise<{ id: string }>;
};

export async function PATCH(request: NextRequest, context: Context) {
  try {
    const session = await requireProtectedAdminMutation(request);

    const { id } = await context.params;
    const body = await request.json();
    const parsed = messageUpdateSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid message update data" },
        { status: 400 }
      );
    }

    const message = await db.message.update({
      where: { id },
      data: { read: parsed.data.read },
    });

    await recordAuditEvent({
      adminId: session.adminId,
      action: "MESSAGE_UPDATED",
      resourceType: "Message",
      resourceId: message.id,
      summary: `Marked contact message as ${message.read ? "read" : "unread"}.`,
      metadata: { read: message.read },
      request,
    });

    return NextResponse.json(message);
  } catch (error) {
    const secError = handleAdminSecurityError(error);
    if (secError) return secError;

    if (isPrismaError(error, "P2025")) {
      return NextResponse.json(
        { error: "Message not found" },
        { status: 404 }
      );
    }

    console.error("Admin message PATCH error:", error);

    return NextResponse.json(
      { error: "Unable to update message" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest, context: Context) {
  try {
    const session = await requireProtectedAdminMutation(request);

    const { id } = await context.params;

    await db.message.delete({
      where: { id },
    });

    await recordAuditEvent({
      adminId: session.adminId,
      action: "MESSAGE_DELETED",
      resourceType: "Message",
      resourceId: id,
      summary: "Deleted contact message from inbox.",
      request,
    });

    return NextResponse.json({
      success: true,
      message: "Message deleted successfully",
    });
  } catch (error) {
    const secError = handleAdminSecurityError(error);
    if (secError) return secError;

    if (isPrismaError(error, "P2025")) {
      return NextResponse.json(
        { error: "Message not found" },
        { status: 404 }
      );
    }

    console.error("Admin message DELETE error:", error);

    return NextResponse.json(
      { error: "Unable to delete message" },
      { status: 500 }
    );
  }
}
