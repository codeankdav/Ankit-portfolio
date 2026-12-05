"use client";

import { AnimatePresence, motion } from "motion/react";
import AchievementCard, {
  AchievementCategoryIcon,
  CATEGORY_META,
  type PublicAchievement,
  type PublicAchievementCategory,
} from "./AchievementCard";

export type AchievementFilter = "ALL" | PublicAchievementCategory;

interface AchievementShowcaseProps {
  achievements: PublicAchievement[];
  activeFilter: AchievementFilter;
  reduceMotion: boolean;
  onOpenPreview: (achievement: PublicAchievement) => void;
}

const TRANSITION_EASE = [0.16, 1, 0.3, 1] as const;

export default function AchievementShowcase({
  achievements,
  activeFilter,
  reduceMotion,
  onOpenPreview,
}: AchievementShowcaseProps) {
  if (achievements.length === 0) {
    const label =
      activeFilter === "ALL"
        ? "Credentials"
        : CATEGORY_META[activeFilter].plural;

    return (
      <div className="ach-state-card" role="status">
        {activeFilter !== "ALL" && (
          <div className="ach-pdf-icon-ring" style={{ width: "44px", height: "44px" }}>
            <AchievementCategoryIcon category={activeFilter} size={20} />
          </div>
        )}
        <span className="ach-state-kicker">
          {activeFilter === "ALL" ? "EXHIBITION EMPTY" : `CATEGORY // ${label.toUpperCase()}`}
        </span>
        <h3 className="ach-state-title">
          {activeFilter === "ALL"
            ? "No Published Achievements Yet"
            : `No Published ${label} Yet`}
        </h3>
        <p className="ach-state-copy">
          {activeFilter === "ALL"
            ? "Verified hackathons, internships, courses, and certifications published from Admin Studio will appear here."
            : `No published entries in ${label} yet.`}
        </p>
      </div>
    );
  }

  const featuredCandidate =
    achievements.find((item) => item.featured) ?? null;
  const remaining = featuredCandidate
    ? achievements.filter((item) => item.id !== featuredCandidate.id)
    : achievements;

  return (
    <AnimatePresence mode="wait">
      <motion.div
        key={activeFilter}
        className="ach-exhibition"
        initial={reduceMotion ? false : { opacity: 0.25, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        exit={reduceMotion ? undefined : { opacity: 0.2, y: -8 }}
        transition={{
          duration: reduceMotion ? 0 : 0.32,
          ease: TRANSITION_EASE,
        }}
      >
        {featuredCandidate && (
          <motion.div
            className="ach-stagger-item"
            initial={reduceMotion ? false : { opacity: 0.4, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{
              duration: reduceMotion ? 0 : 0.42,
              ease: TRANSITION_EASE,
            }}
          >
            <AchievementCard
              achievement={featuredCandidate}
              featuredLayout
              onOpenPreview={onOpenPreview}
            />
          </motion.div>
        )}

        {remaining.length > 0 && (
          <div className="ach-grid">
            {remaining.map((item, idx) => (
              <motion.div
                key={item.id}
                className="ach-stagger-item"
                initial={reduceMotion ? false : { opacity: 0.4, y: 16 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.08 }}
                transition={{
                  duration: reduceMotion ? 0 : 0.4,
                  delay: reduceMotion ? 0 : Math.min(idx, 5) * 0.06,
                  ease: TRANSITION_EASE,
                }}
              >
                <AchievementCard
                  achievement={item}
                  onOpenPreview={onOpenPreview}
                />
              </motion.div>
            ))}
          </div>
        )}
      </motion.div>
    </AnimatePresence>
  );
}
