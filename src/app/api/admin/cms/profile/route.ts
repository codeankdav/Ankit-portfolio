import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import {
  CMS_UNSUPPORTED_SETTINGS_DOCUMENTATION,
  PROTECTED_IDENTITY,
} from "@/lib/cms-identity";
import { handleProfileDraftPatch } from "@/lib/cms-route-helpers";
import { buildAdminProfileDto, handleCmsApiError } from "@/lib/cms-service";
import { cmsProfilePatchSchema } from "@/lib/cms-validators";
import { db } from "@/lib/db";

export async function GET() {
  try {
    await requireAdmin();

    const row = await db.portfolioProfile.findUnique({
      where: { id: "primary" },
    });

    if (!row) {
      return NextResponse.json(
        {
          initialized: false,
          protectedIdentity: PROTECTED_IDENTITY,
          profile: null,
          unsupportedControls: CMS_UNSUPPORTED_SETTINGS_DOCUMENTATION,
        },
        {
          status: 200,
          headers: { "Cache-Control": "private, no-store, max-age=0" },
        }
      );
    }

    return NextResponse.json(
      {
        initialized: true,
        protectedIdentity: PROTECTED_IDENTITY,
        profile: buildAdminProfileDto(row),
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
  return handleProfileDraftPatch(request, cmsProfilePatchSchema);
}
