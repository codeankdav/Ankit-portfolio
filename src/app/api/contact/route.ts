import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { Resend } from "resend";
import { db } from "@/lib/db";
import { recordAuditEvent } from "@/lib/audit";
import {
  RATE_LIMIT_POLICIES,
  buildRateLimitResponse,
  buildScopedRateLimitKey,
  consumeRateLimitBucket,
} from "@/lib/rate-limit";
import {
  assertSameOriginRequest,
  getTrustedClientIpHash,
  isCsrfError,
} from "@/lib/request-security";

const schema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(254),
  subject: z.string().trim().min(3).max(120),
  message: z.string().trim().min(10).max(3000),
});

export async function POST(request: NextRequest) {
  try {
    try {
      assertSameOriginRequest(request);
    } catch (csrfErr) {
      if (isCsrfError(csrfErr)) {
        return NextResponse.json(
          { error: csrfErr.message, code: csrfErr.code },
          { status: 403 }
        );
      }
      throw csrfErr;
    }

    const ipIdentifier = getTrustedClientIpHash(request) || "local";
    const rateCheck = await consumeRateLimitBucket(
      buildScopedRateLimitKey(RATE_LIMIT_POLICIES.CONTACT_IP.prefix, ipIdentifier),
      RATE_LIMIT_POLICIES.CONTACT_IP.max,
      RATE_LIMIT_POLICIES.CONTACT_IP.windowSec
    );
    if (!rateCheck.allowed) {
      await recordAuditEvent({
        action: "AUTH_RATE_LIMITED",
        resourceType: "ContactForm",
        summary: "Public contact submission rate-limited.",
        metadata: { retryAfterSeconds: rateCheck.retryAfterSeconds },
        request,
        success: false,
      });
      return buildRateLimitResponse(
        rateCheck.retryAfterSeconds,
        "Too many messages submitted. Please wait before trying again."
      );
    }

    const data = schema.safeParse(await request.json().catch(() => null));

    if (!data.success) {
      return NextResponse.json(
        { error: "Please check your form details." },
        { status: 400 }
      );
    }

    const message = await db.message.create({
      data: data.data,
    });

    if (
      process.env.RESEND_API_KEY &&
      process.env.CONTACT_EMAIL
    ) {
      try {
        const resend = new Resend(process.env.RESEND_API_KEY);

        await resend.emails.send({
          from: "Portfolio <onboarding@resend.dev>",
          to: process.env.CONTACT_EMAIL,
          subject: `Portfolio enquiry: ${data.data.subject}`,
          text: [
            `Name: ${data.data.name}`,
            `Email: ${data.data.email}`,
            `Subject: ${data.data.subject}`,
            "",
            data.data.message,
          ].join("\n"),
        });
      } catch (emailError) {
        console.error("Email notification failed:", emailError);
      }
    }

    return NextResponse.json(
      {
        success: true,
        message: "Your message has been received.",
        id: message.id,
      },
      { status: 201 }
    );
  } catch {
    return NextResponse.json(
      { error: "Unable to send your message." },
      { status: 500 }
    );
  }
}
