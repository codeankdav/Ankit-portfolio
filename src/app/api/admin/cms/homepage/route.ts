import { NextRequest } from "next/server";
import { handleProfileDraftPatch } from "@/lib/cms-route-helpers";
import { cmsHomepagePatchSchema } from "@/lib/cms-validators";

export async function PATCH(request: NextRequest) {
  return handleProfileDraftPatch(request, cmsHomepagePatchSchema);
}
