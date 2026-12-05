import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import {
  CMS_UNSUPPORTED_SETTINGS_DOCUMENTATION,
  PROTECTED_IDENTITY,
} from "@/lib/cms-identity";
import {
  buildAdminProfileDto,
  buildAdminSettingsDto,
  handleCmsApiError,
} from "@/lib/cms-service";
import { db } from "@/lib/db";

export async function GET() {
  try {
    await requireAdmin();

    const [profileRow, settingsRow, categoryRows, educationRows, experienceRows] =
      await Promise.all([
        db.portfolioProfile.findUnique({ where: { id: "primary" } }),
        db.siteSettings.findUnique({ where: { id: "primary" } }),
        db.skillCategory.findMany({
          where: { deletedInDraft: false },
          orderBy: { displayOrder: "asc" },
          include: {
            skills: {
              where: { deletedInDraft: false },
              orderBy: { displayOrder: "asc" },
            },
          },
        }),
        db.education.findMany({
          where: { deletedInDraft: false },
          orderBy: { displayOrder: "asc" },
        }),
        db.experienceEntry.findMany({
          where: { deletedInDraft: false },
          orderBy: { displayOrder: "asc" },
        }),
      ]);

    return NextResponse.json(
      {
        mode: "admin_draft_preview",
        protectedIdentity: PROTECTED_IDENTITY,
        profile: profileRow ? buildAdminProfileDto(profileRow) : null,
        settings: settingsRow ? buildAdminSettingsDto(settingsRow) : null,
        skills: categoryRows.map((cat) => ({
          id: cat.id,
          layerKey: cat.layerKey,
          label: cat.label,
          shortLabel: cat.shortLabel,
          iconKey: cat.iconKey,
          accentHex: cat.accentHex,
          displayOrder: cat.displayOrder,
          isVisibleInDraft: cat.isVisibleInDraft,
          isPublished: cat.isPublished,
          version: cat.version,
          hasUnpublishedChanges:
            !cat.isPublished ||
            !cat.isVisibleInDraft ||
            JSON.stringify({
              layerKey: cat.layerKey,
              label: cat.label,
              shortLabel: cat.shortLabel,
              iconKey: cat.iconKey,
              accentHex: cat.accentHex,
              displayOrder: cat.displayOrder,
            }) !== JSON.stringify(cat.publishedSnapshot),
          items: cat.skills.map((item) => ({
            id: item.id,
            categoryId: item.categoryId,
            name: item.name,
            iconKey: item.iconKey,
            featured: item.featured,
            displayOrder: item.displayOrder,
            isVisibleInDraft: item.isVisibleInDraft,
            isPublished: item.isPublished,
            version: item.version,
          })),
        })),
        education: educationRows.map((edu) => ({
          id: edu.id,
          institution: edu.institution,
          degree: edu.degree,
          fieldOfStudy: edu.fieldOfStudy,
          period: edu.period,
          isCurrent: edu.isCurrent,
          description: edu.description,
          focusAreas: edu.focusAreas,
          displayOrder: edu.displayOrder,
          isVisibleInDraft: edu.isVisibleInDraft,
          isPublished: edu.isPublished,
          version: edu.version,
        })),
        experience: experienceRows.map((exp) => ({
          id: exp.id,
          organization: exp.organization,
          role: exp.role,
          employmentType: exp.employmentType,
          startPeriod: exp.startPeriod,
          endPeriod: exp.endPeriod,
          isCurrent: exp.isCurrent,
          location: exp.location,
          description: exp.description,
          highlights: exp.highlights,
          displayOrder: exp.displayOrder,
          isVisibleInDraft: exp.isVisibleInDraft,
          isPublished: exp.isPublished,
          version: exp.version,
        })),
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
