import { NextResponse } from "next/server";
import { getPublicCmsBundle } from "@/lib/cms-service";

export async function GET() {
  const payload = await getPublicCmsBundle();

  if (payload.status === "unavailable") {
    return NextResponse.json(
      {
        status: payload.status,
        error: "Portfolio content service is temporarily unavailable.",
        content: null,
      },
      {
        status: 503,
        headers: { "Cache-Control": "no-store, max-age=0" },
      }
    );
  }

  if (payload.status !== "published") {
    return NextResponse.json(
      {
        status: payload.status,
        protectedIdentity: payload.protectedIdentity,
        content: null,
      },
      {
        status: 200,
        headers: { "Cache-Control": "no-store, max-age=0" },
      }
    );
  }

  return NextResponse.json(
    {
      status: payload.status,
      protectedIdentity: payload.protectedIdentity,
      content: {
        profile: payload.profile,
        settings: payload.settings,
        skills: payload.skills,
        education: payload.education,
        experience: payload.experience,
      },
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    }
  );
}
