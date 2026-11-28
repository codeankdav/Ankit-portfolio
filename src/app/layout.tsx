
import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Ankit Yadav | Full Stack Developer",
  description:
    "Ankit Yadav is a full-stack developer building interactive, scalable and innovative digital experiences.",
  keywords: [
    "Ankit Yadav",
    "Full Stack Developer",
    "Frontend Developer",
    "React",
    "Next.js",
    "JavaScript",
  ],
  authors: [{ name: "Ankit Yadav" }],
  openGraph: {
    title: "Ankit Yadav | Developer Portfolio",
    description: "Building Digital Experiences That Matter.",
    type: "website",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
