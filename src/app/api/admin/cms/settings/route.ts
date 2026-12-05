import { NextRequest, NextResponse } from "next/server";
import { recordAuditEvent } from "@/lib/audit";
import { requireAdmin, requireProtectedAdminMutation } from "@/lib/auth";
import { CMS_UNSUPPORTED_SETTINGS_DOCUMENTATION } from "@/lib/cms-identity";
import {
  CmsValidationError,
  VersionConflictError,
  buildAdminSettingsDto,
  handleCmsApiError,
  parseValidatedCmsBody,
  recordPortfolioRevisionTx,
} from "@/lib/cms-service";
import {
  cmsSiteSettingsContentSchema,
  cmsSiteSettingsPatchSchema,
} from "@/lib/cms-validators";
import { db } from "@/lib/db";

export async function GET() {
  try {
    await requireAdmin();

    const row = await db.siteSettings.findUnique({
      where: { id: "primary" },
    });

    return NextResponse.json(
      {
        initialized: Boolean(row),
        settings: row ? buildAdminSettingsDto(row) : null,
        unsupportedControls: CMS_UNSUPPORTED_SETTINGS_DOCUMENTATION,
      },
      {
        status: 200,
        headers: { "Cache-Control": "private, no-store, max-age=0" },
      }
    );
  } catch (error) {
    return handleCmsApiError(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const session = await requireProtectedAdminMutation(request);
    const body = await parseValidatedCmsBody(request, cmsSiteSettingsPatchSchema, {
      session,
    });
    const { expectedDraftVersion, ...updates } = body;

    const result = await db.$transaction(async (tx) => {
      const existing = await tx.siteSettings.findUnique({
        where: { id: "primary" },
      });

      if (!existing) {
        throw new CmsValidationError(
          "Site settings are not initialized. Run initial migration first.",
          "CMS_UNINITIALIZED",
          404
        );
      }

      if (existing.draftVersion !== expectedDraftVersion) {
        throw new VersionConflictError();
      }

      const currentDraft = cmsSiteSettingsContentSchema.parse(existing.draftJson);
      const nextDraft = cmsSiteSettingsContentSchema.parse({
        ...currentDraft,
        ...updates,
      });

      const updatedCount = await tx.siteSettings.updateMany({
        where: {
          id: "primary",
          draftVersion: expectedDraftVersion,
        },
        data: {
          draftJson: nextDraft,
          draftVersion: { increment: 1 },
          lastEditedById: session.adminId,
        },
      });

      if (updatedCount.count !== 1) {
        throw new VersionConflictError();
      }

      const updated = await tx.siteSettings.findUniqueOrThrow({
        where: { id: "primary" },
      });

      const changedKeys = Object.keys(updates);
      await recordPortfolioRevisionTx(tx, {
        entityType: "SETTINGS",
        entityId: "primary",
        changeType: "DRAFT_SAVED",
        summary: `Saved draft site settings (${changedKeys.join(", ")}) -> v${updated.draftVersion}.`,
        snapshotJson: nextDraft,
        createdById: session.adminId,
      });

      await recordAuditEvent(
        {
          adminId: session.adminId,
          action: "CMS_SETTINGS_UPDATED",
          resourceType: "SiteSettings",
          resourceId: "primary",
          summary: `Updated CMS site settings draft (${changedKeys.join(", ")}) to draftVersion ${updated.draftVersion}.`,
          metadata: {
            fieldsUpdated: changedKeys,
            draftVersion: updated.draftVersion,
          },
          request,
          success: true,
        },
        { tx, throwOnError: true }
      );

      return updated;
    },
    { maxWait: 10000, timeout: 25000 }
    );

    return NextResponse.json(
      {
        settings: buildAdminSettingsDto(result),
        unsupportedControls: CMS_UNSUPPORTED_SETTINGS_DOCUMENTATION,
      },
      {
        status: 200,
        headers: { "Cache-Control": "private, no-store, max-age=0" },
      }
    );
  } catch (error) {
    return handleCmsApiError(error);
  }
}
