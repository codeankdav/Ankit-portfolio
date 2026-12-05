import { NextRequest } from "next/server";
import { handleVerifyTotpSetup } from "@/lib/mfa-handlers";

export async function POST(request: NextRequest) {
  return handleVerifyTotpSetup(request, "REPLACE");
}
