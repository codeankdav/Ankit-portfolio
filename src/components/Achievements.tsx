"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Briefcase,
  GraduationCap,
  Layers,
  RefreshCw,
  ShieldCheck,
  Trophy,
} from "lucide-react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useReducedMotion } from "motion/react";
import {
  ensureScrollTrigger,
  IlluminatedHeading,
  ProgressiveParagraph,
  SectionAtmosphere,
  SectionConduit,
  SplitWordReveal,
  useScrollChoreography,
} from "@/components/cinematic/ScrollPrimitives";
import AchievementPreviewModal from "./AchievementPreviewModal";
import AchievementShowcase, { type AchievementFilter } from "./AchievementShowcase";
import {
  CATEGORY_META,
  type PublicAchievement,
  type PublicAchievementCategory,
} from "./AchievementCard";
import "./achievements.css";

const VALID_CATEGORIES = new Set<PublicAchievementCategory>([
  "HACKATHON",
  "INTERNSHIP",
  "COURSE",
  "CERTIFICATION",
]);

function normalizeAchievementDto(raw: unknown): PublicAchievement | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  if (
    typeof item.id !== "string" ||
    typeof item.title !== "string" ||
    typeof item.category !== "string" ||
    !VALID_CATEGORIES.has(item.category as PublicAchievementCategory)
  ) {
    return null;
  }

  return {
    id: item.id,
    title: item.title,
    category: item.category as PublicAchievementCategory,
    issuingOrganization:
      typeof item.issuingOrganization === "string" && item.issuingOrganization.trim()
        ? item.issuingOrganization.trim()
        : null,
    issueDate:
      typeof item.issueDate === "string" && item.issueDate.trim()
        ? item.issueDate.trim()
        : null,
    credentialId:
      typeof item.credentialId === "string" && item.credentialId.trim()
        ? item.credentialId.trim()
        : null,
    verificationUrl:
      typeof item.verificationUrl === "string" && item.verificationUrl.trim()
        ? item.verificationUrl.trim()
        : null,
    hasCertificate: Boolean(item.hasCertificate),
    certificateFileUrl:
      typeof item.certificateFileUrl === "string" && item.certificateFileUrl.trim()
        ? item.certificateFileUrl.trim()
        : null,
    certificateMime:
      typeof item.certificateMime === "string" && item.certificateMime.trim()
        ? item.certificateMime.trim()
        : null,
    description:
      typeof item.description === "string" && item.description.trim()
        ? item.description.trim()
        : null,
    featured: Boolean(item.featured),
    displayOrder: typeof item.displayOrder === "number" ? item.displayOrder : 0,
  };
}

const FILTER_TABS: Array<{
  id: AchievementFilter;
  label: string;
  icon: React.ReactNode;
}> = [
  { id: "ALL", label: "All", icon: <Layers size={14} aria-hidden="true" /> },
  { id: "HACKATHON", label: "Hackathons", icon: <Trophy size={14} aria-hidden="true" /> },
  { id: "INTERNSHIP", label: "Internships", icon: <Briefcase size={14} aria-hidden="true" /> },
  { id: "COURSE", label: "Courses", icon: <GraduationCap size={14} aria-hidden="true" /> },
  {
    id: "CERTIFICATION",
    label: "Certifications",
    icon: <ShieldCheck size={14} aria-hidden="true" />,
  },
];

export default function Achievements() {
  const sectionRef = useRef<HTMLElement>(null);
  const shouldReduceMotion = Boolean(useReducedMotion());

  const [achievements, setAchievements] = useState<PublicAchievement[]>([]);
  const [activeFilter, setActiveFilter] = useState<AchievementFilter>("ALL");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadNonce, setReloadNonce] = useState(0);
  const [previewItem, setPreviewItem] = useState<PublicAchievement | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    async function loadAchievements() {
      try {
        const res = await fetch("/api/achievements", {
          method: "GET",
          cache: "no-store",
          signal: controller.signal,
        });

        if (!res.ok) {
          throw new Error(`Unable to load achievements (HTTP ${res.status}).`);
        }

        const payload = await res.json();
        if (!Array.isArray(payload)) {
          throw new Error("Received an unexpected achievements response.");
        }

        const normalized = payload
          .map(normalizeAchievementDto)
          .filter((entry): entry is PublicAchievement => entry !== null);

        if (!controller.signal.aborted) {
          setAchievements(normalized);
          setError("");
        }
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") {
          return;
        }
        if (!controller.signal.aborted) {
          setAchievements([]);
          setError(
            err instanceof Error
              ? err.message
              : "Unable to connect to credentials archive. Please retry."
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    void loadAchievements();
    return () => controller.abort();
  }, [reloadNonce]);

  const counts = useMemo(() => {
    const map: Record<AchievementFilter, number> = {
      ALL: achievements.length,
      HACKATHON: 0,
      INTERNSHIP: 0,
      COURSE: 0,
      CERTIFICATION: 0,
    };
    for (const item of achievements) {
      map[item.category] += 1;
    }
    return map;
  }, [achievements]);

  const visibleAchievements = useMemo(() => {
    if (activeFilter === "ALL") return achievements;
    return achievements.filter((item) => item.category === activeFilter);
  }, [achievements, activeFilter]);

  const scrollSignature = useMemo(
    () =>
      `${loading ? "loading" : error ? "err" : "ok"}:${activeFilter}:${visibleAchievements
        .map((a) => a.id)
        .join(",")}`,
    [loading, error, activeFilter, visibleAchievements]
  );

  useScrollChoreography(
    sectionRef,
    ({ isDesktop, enable3D, root }) => {
      ensureScrollTrigger();
      const headLine1 = root.querySelector<HTMLElement>(".ach-heading-line-1");
      const headLine2 = root.querySelector<HTMLElement>(".ach-heading-line-2");
      const rule = root.querySelector<HTMLElement>(".ach-header-rule");

      if (headLine1 || headLine2 || rule) {
        const tl = gsap.timeline({
          scrollTrigger: {
            trigger: root,
            start: "top 86%",
            end: "top 26%",
            scrub: 0.65,
            invalidateOnRefresh: true,
          },
        });
        if (headLine1) {
          tl.fromTo(
            headLine1,
            {
              x: isDesktop ? -28 : -8,
              z: enable3D ? -70 : 0,
              rotateX: enable3D ? 14 : 0,
            },
            { x: 0, z: 0, rotateX: 0, ease: "none" },
            0
          );
        }
        if (headLine2) {
          tl.fromTo(
            headLine2,
            {
              x: isDesktop ? 32 : 10,
              z: enable3D ? 60 : 0,
              rotateY: enable3D ? -12 : 0,
            },
            { x: 0, z: 0, rotateY: 0, ease: "none" },
            0
          );
        }
        if (rule) {
          tl.fromTo(
            rule,
            { scaleX: 0.16, transformOrigin: "left center", opacity: 0.3 },
            { scaleX: 1, opacity: 1, ease: "none" },
            0.1
          );
        }
      }

      ScrollTrigger.refresh();
    },
    [scrollSignature]
  );

  const handleRetry = () => {
    setError("");
    setLoading(true);
    setReloadNonce((n) => n + 1);
  };

  return (
    <section
      ref={sectionRef}
      id="achievements"
      className="ach-section section-space theme-projects"
    >
      <SectionAtmosphere variant="experience" />
      <SectionConduit position="top" tone="cyan" label="CHAPTER 06 // ACHIEVEMENTS" />

      <div className="ach-container">
        <header className="ach-header stage-3d-perspective">
          <div>
            <ProgressiveParagraph>
              <div className="ach-kicker-row">
                <span className="eyebrow eyebrow-electric">06 / ACHIEVEMENTS — MILESTONES & RECOGNITION</span>
                <span className="ach-count-pill">
                  {loading
                    ? "SYNCING ARCHIVE"
                    : `${String(achievements.length).padStart(2, "0")} PUBLISHED RECORDS`}
                </span>
              </div>
            </ProgressiveParagraph>

            <IlluminatedHeading tone="cyan">
              <h2 className="ach-heading">
                <span className="section-heading-line block ach-heading-line-1">
                  <SplitWordReveal text="BEYOND THE" scrubScroll letterSpacingSettle />
                </span>
                <span className="section-heading-line block ach-heading-line-2">
                  <SplitWordReveal
                    text="CODE."
                    wordClassName="ach-heading-accent"
                    scrubScroll
                    letterSpacingSettle
                    sweepOnView
                  />
                </span>
              </h2>
            </IlluminatedHeading>
          </div>

          <ProgressiveParagraph delay={0.12} className="ach-header-aside">
            <p className="ach-lead">
              Achievements, experiences and milestones that define my journey.
            </p>
          </ProgressiveParagraph>

          <div className="ach-header-rule" aria-hidden="true" />
        </header>

        <nav className="ach-filter-bar" aria-label="Filter achievements by category">
          {FILTER_TABS.map((tab) => {
            const active = activeFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-pressed={active}
                onClick={() => setActiveFilter(tab.id)}
                className={`ach-filter-btn ${active ? "is-active" : ""}`}
              >
                {tab.icon}
                <span>{tab.label}</span>
                <span className="ach-filter-count">{counts[tab.id]}</span>
              </button>
            );
          })}
        </nav>

        {loading ? (
          <div
            className="ach-skeleton-grid"
            aria-busy="true"
            aria-label="Loading achievements"
          >
            {[0, 1].map((slot) => (
              <div key={slot} className="ach-skeleton-card">
                <div className="ach-skeleton-bar" style={{ height: "180px", width: "100%" }} />
                <div className="ach-skeleton-bar" style={{ height: "14px", width: "36%" }} />
                <div className="ach-skeleton-bar" style={{ height: "24px", width: "74%" }} />
                <div className="ach-skeleton-bar" style={{ height: "42px", width: "100%" }} />
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="ach-state-card ach-state-error" role="alert">
            <span className="ach-state-kicker">CREDENTIALS ARCHIVE ERROR</span>
            <h3 className="ach-state-title">Unable to Load Achievements</h3>
            <p className="ach-state-copy">{error}</p>
            <button type="button" className="ach-action-btn" onClick={handleRetry}>
              <RefreshCw size={14} aria-hidden="true" />
              <span>Retry Loading</span>
            </button>
          </div>
        ) : (
          <AchievementShowcase
            achievements={visibleAchievements}
            activeFilter={activeFilter}
            reduceMotion={shouldReduceMotion}
            onOpenPreview={setPreviewItem}
          />
        )}
      </div>

      <AchievementPreviewModal
        key={previewItem?.id ?? "closed"}
        open={Boolean(previewItem?.certificateFileUrl)}
        title={previewItem?.title || ""}
        subtitle={
          previewItem
            ? `${CATEGORY_META[previewItem.category].label}${
                previewItem.issuingOrganization
                  ? ` · ${previewItem.issuingOrganization}`
                  : ""
              }`
            : null
        }
        fileUrl={previewItem?.certificateFileUrl ?? null}
        mimeType={previewItem?.certificateMime ?? null}
        onClose={() => setPreviewItem(null)}
      />

      <SectionConduit
        position="bottom"
        tone="cyan"
        label="FINALE // COLLABORATION"
      />
    </section>
  );
}
