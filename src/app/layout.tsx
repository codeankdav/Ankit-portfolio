import type { Metadata } from "next";
import { Space_Grotesk, Plus_Jakarta_Sans, JetBrains_Mono } from "next/font/google";
import { PROTECTED_IDENTITY } from "@/lib/cms-identity";
import { getPublicPortfolioViewModel } from "@/lib/public-cms";
import "./globals.css";

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-display",
  display: "swap",
});

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-mono",
  display: "swap",
});

function getSiteUrl(): URL {
  const raw = process.env.NEXT_PUBLIC_SITE_URL;
  if (raw) {
    try {
      return new URL(raw);
    } catch {
      // Fallback safely when NEXT_PUBLIC_SITE_URL is unset or invalid
    }
  }
  return new URL("http://localhost:3000");
}

export async function generateMetadata(): Promise<Metadata> {
  const cms = await getPublicPortfolioViewModel();
  const siteTitle = cms.seo.title;
  const siteDescription = cms.seo.description;

  return {
    metadataBase: getSiteUrl(),
    title: {
      default: siteTitle,
      template: PROTECTED_IDENTITY.titleTemplate,
    },
    description: siteDescription,
    keywords: [
      PROTECTED_IDENTITY.ownerName,
      "Full Stack Developer",
      "Frontend Developer",
      "Software Engineer",
      "React",
      "Next.js",
      "TypeScript",
      "FastAPI",
    ],
    authors: [{ name: PROTECTED_IDENTITY.ownerName }],
    creator: PROTECTED_IDENTITY.ownerName,
    openGraph: {
      title: cms.seo.ogTitle || siteTitle,
      description: cms.seo.ogDescription || siteDescription,
      type: PROTECTED_IDENTITY.ogType,
      locale: PROTECTED_IDENTITY.ogLocale,
      siteName: PROTECTED_IDENTITY.ogSiteName,
      url: "/",
    },
    twitter: {
      card: "summary_large_image",
      title: cms.seo.ogTitle || siteTitle,
      description: cms.seo.ogDescription || siteDescription,
    },
    robots: {
      index: true,
      follow: true,
    },
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const cms = await getPublicPortfolioViewModel();

  return (
    <html
      lang="en"
      data-theme={cms.theme.themePreset}
      data-accent={cms.theme.accentPreset}
      className={`${spaceGrotesk.variable} ${plusJakartaSans.variable} ${jetbrainsMono.variable}`}
    >
      <body>{children}</body>
    </html>
  );
}
