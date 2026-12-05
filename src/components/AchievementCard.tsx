"use client";

import { useRef, useState } from "react";
import {
  Briefcase,
  Building2,
  Calendar,
  ExternalLink,
  Eye,
  FileText,
  GraduationCap,
  Hash,
  Maximize2,
  ShieldCheck,
  Sparkles,
  Trophy,
} from "lucide-react";
import { usePointer3DTilt } from "@/components/cinematic/ScrollPrimitives";

export type PublicAchievementCategory =
  | "HACKATHON"
  | "INTERNSHIP"
  | "COURSE"
  | "CERTIFICATION";

export interface PublicAchievement {
  id: string;
  title: string;
  category: PublicAchievementCategory;
  issuingOrganization: string | null;
  issueDate: string | null;
  credentialId: string | null;
  verificationUrl: string | null;
  hasCertificate: boolean;
  certificateFileUrl: string | null;
  certificateMime: string | null;
  description: string | null;
  featured: boolean;
  displayOrder: number;
}

export const CATEGORY_META: Record<
  PublicAchievementCategory,
  { label: string; plural: string }
> = {
  HACKATHON: { label: "Hackathon", plural: "Hackathons" },
  INTERNSHIP: { label: "Internship", plural: "Internships" },
  COURSE: { label: "Course", plural: "Courses" },
  CERTIFICATION: { label: "Certification", plural: "Certifications" },
};

export function AchievementCategoryIcon({
  category,
  size = 15,
}: {
  category: PublicAchievementCategory;
  size?: number;
}) {
  switch (category) {
    case "HACKATHON":
      return <Trophy size={size} aria-hidden="true" />;
    case "INTERNSHIP":
      return <Briefcase size={size} aria-hidden="true" />;
    case "COURSE":
      return <GraduationCap size={size} aria-hidden="true" />;
    case "CERTIFICATION":
    default:
      return <ShieldCheck size={size} aria-hidden="true" />;
  }
}

export function getSafeVerificationUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "#") return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function formatAchievementDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-US", {
    month: "short",
    year: "numeric",
  });
}

function isPdfMimeOrUrl(mime: string | null, url: string | null): boolean {
  if (mime?.toLowerCase() === "application/pdf") return true;
  if (url?.toLowerCase().includes(".pdf")) return true;
  return false;
}

interface AchievementCardProps {
  achievement: PublicAchievement;
  featuredLayout?: boolean;
  onOpenPreview: (achievement: PublicAchievement) => void;
}

export default function AchievementCard({
  achievement,
  featuredLayout = false,
  onOpenPreview,
}: AchievementCardProps) {
  const sensorRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLElement>(null);

  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const [errorSrc, setErrorSrc] = useState<string | null>(null);

  const { onPointerMove, onPointerLeave } = usePointer3DTilt(cardRef, {
    maxTilt: featuredLayout ? 3.2 : 3.8,
    magnetic: 2,
    lift: 2,
    sensorRef,
  });

  const certUrl =
    achievement.hasCertificate && achievement.certificateFileUrl
      ? achievement.certificateFileUrl
      : null;
  const isPdf = isPdfMimeOrUrl(achievement.certificateMime, certUrl);
  const verifyHref = getSafeVerificationUrl(achievement.verificationUrl);
  const formattedDate = formatAchievementDate(achievement.issueDate);
  const categoryInfo = CATEGORY_META[achievement.category];
  const imageLoadFailed = Boolean(certUrl && errorSrc === certUrl);

  return (
    <div
      ref={sensorRef}
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave}
      className="ach-card-sensor"
    >
      <article
        ref={cardRef}
        className={`ach-card ${featuredLayout ? "ach-card-featured" : ""}`}
        style={{ transformStyle: "preserve-3d", willChange: "transform" }}
      >
        <div className="ach-card-spotlight" aria-hidden="true" />

        <div className="ach-media-col">
          <div className="ach-cert-frame">
            {certUrl ? (
              <button
                type="button"
                className="ach-cert-trigger"
                onClick={() => onOpenPreview(achievement)}
                aria-label={`View certificate for ${achievement.title}`}
              >
                {isPdf && !imageLoadFailed ? (
                  <iframe
                    src={`${certUrl}#toolbar=0&navpanes=0&scrollbar=0&view=FitH`}
                    title={`${achievement.title} PDF preview`}
                    className="ach-cert-img"
                    style={{ border: "none", pointerEvents: "none", background: "#0b1120" }}
                    tabIndex={-1}
                    aria-hidden="true"
                  />
                ) : imageLoadFailed ? (
                  <div className="ach-pdf-doc">
                    <div className="ach-pdf-icon-ring">
                      <FileText size={24} aria-hidden="true" />
                    </div>
                    <span className="ach-doc-tag">
                      {isPdf ? "PDF CERTIFICATE" : "CERTIFICATE FILE"}
                    </span>
                    <p className="ach-doc-title">{achievement.title}</p>
                    {achievement.issuingOrganization && (
                      <span className="ach-doc-sub">
                        {achievement.issuingOrganization}
                      </span>
                    )}
                  </div>
                ) : (
                  <>
                    {loadedSrc !== certUrl && (
                      <div className="ach-shimmer" aria-hidden="true" />
                    )}
                    {/* eslint-disable-next-line @next/next/no-img-element -- Direct proxy image preserves no-store private Blob authorization */}
                    <img
                      src={certUrl}
                      alt={`${achievement.title} certificate`}
                      className="ach-cert-img"
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      onLoad={() => setLoadedSrc(certUrl)}
                      onError={() => setErrorSrc(certUrl)}
                    />
                  </>
                )}

                <span className="ach-cert-expand-badge" aria-hidden="true">
                  <Maximize2 size={11} />
                  <span>{isPdf ? "Preview PDF" : "Inspect"}</span>
                </span>
              </button>
            ) : (
              <div className="ach-pdf-doc">
                <div className="ach-pdf-icon-ring">
                  <AchievementCategoryIcon category={achievement.category} size={24} />
                </div>
                <span className="ach-doc-tag">{categoryInfo.label}</span>
                <p className="ach-doc-title">{achievement.title}</p>
                {achievement.issuingOrganization && (
                  <span className="ach-doc-sub">
                    {achievement.issuingOrganization}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="ach-body">
          <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            <div className="ach-meta-top">
              <span className="ach-category-badge">
                <AchievementCategoryIcon category={achievement.category} size={13} />
                <span>{categoryInfo.label}</span>
              </span>

              {achievement.featured && (
                <span className="ach-featured-pill">
                  <Sparkles size={11} aria-hidden="true" />
                  <span>Featured</span>
                </span>
              )}
            </div>

            <h3 className="ach-title">{achievement.title}</h3>

            {(achievement.issuingOrganization ||
              formattedDate ||
              achievement.credentialId) && (
              <div className="ach-meta-list">
                {achievement.issuingOrganization && (
                  <span className="ach-meta-item">
                    <Building2 size={13} aria-hidden="true" />
                    <span>{achievement.issuingOrganization}</span>
                  </span>
                )}

                {formattedDate && (
                  <span className="ach-meta-item">
                    <Calendar size={13} aria-hidden="true" />
                    <span>{formattedDate}</span>
                  </span>
                )}

                {achievement.credentialId && (
                  <span className="ach-meta-item ach-meta-code">
                    <Hash size={12} aria-hidden="true" />
                    <span>{achievement.credentialId}</span>
                  </span>
                )}
              </div>
            )}

            {achievement.description && (
              <p className="ach-desc">{achievement.description}</p>
            )}
          </div>

          {(certUrl || verifyHref) && (
            <div className="ach-actions">
              {certUrl && (
                <button
                  type="button"
                  className="ach-action-btn"
                  onClick={() => onOpenPreview(achievement)}
                >
                  <Eye size={14} aria-hidden="true" />
                  <span>View Certificate</span>
                </button>
              )}

              {verifyHref && (
                <a
                  href={verifyHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ach-action-link"
                >
                  <ExternalLink size={14} aria-hidden="true" />
                  <span>Verify Credential</span>
                </a>
              )}
            </div>
          )}
        </div>
      </article>
    </div>
  );
}
