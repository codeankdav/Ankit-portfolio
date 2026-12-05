import { NextRequest } from "next/server";
import { handleStartTotpSetup } from "@/lib/mfa-handlers";

export async function POST(request: NextRequest) {
  return handleStartTotpSetup(request, "REPLACE");
}
