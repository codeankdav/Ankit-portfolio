
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { Resend } from "resend";
import { db } from "@/lib/db";

const schema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(254),
  subject: z.string().trim().min(3).max(120),
  message: z.string().trim().min(10).max(3000),
});

export async function POST(request: NextRequest) {
  try {
    const data = schema.safeParse(await request.json());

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
