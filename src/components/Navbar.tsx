"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Menu, X, ArrowUpRight } from "lucide-react";
import {
  AnimatePresence,
  motion,
  useMotionValueEvent,
  useReducedMotion,
  useScroll,
} from "motion/react";
import MagneticButton from "@/components/MagneticButton";
import { usePublicCms } from "@/components/PublicCmsProvider";

const NAV_LINKS = [
  { id: "home", num: "01", name: "Home", href: "#home" },
  { id: "about", num: "02", name: "About", href: "#about" },
  { id: "skills", num: "03", name: "Skills", href: "#skills" },
  { id: "projects", num: "04", name: "Projects", href: "#projects" },
  { id: "experience", num: "05", name: "Experience", href: "#experience" },
  { id: "achievements", num: "06", name: "Achievements", href: "#achievements" },
  { id: "contact", num: "07", name: "Contact", href: "#contact" },
] as const;

export default function Navbar() {
  const { visibility, protectedIdentity } = usePublicCms();
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [activeId, setActiveId] = useState<string>("home");
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const shouldReduceMotion = useReducedMotion();

  const visibleLinks = useMemo(() => {
    const filtered = NAV_LINKS.filter((link) => {
      if (link.id === "about") return visibility.showAbout;
      if (link.id === "skills") return visibility.showSkills;
      if (link.id === "projects") return visibility.showProjects;
      if (link.id === "experience") return visibility.showExperience;
      if (link.id === "achievements") return visibility.showAchievements;
      return true;
    });
    return filtered.map((link, idx) => ({
      ...link,
      num: String(idx + 1).padStart(2, "0"),
    }));
  }, [
    visibility.showAbout,
    visibility.showSkills,
    visibility.showProjects,
    visibility.showExperience,
    visibility.showAchievements,
  ]);

  const visibleLinksRef = useRef(visibleLinks);

  const { scrollY } = useScroll();

  const syncScrollAndActiveSection = (latestY: number) => {
    const nextScrolled = latestY > 28;
    setScrolled((prev) => (prev === nextScrolled ? prev : nextScrolled));

    if (typeof window === "undefined") return;
    const vh = window.innerHeight || 900;
    const doc = document.documentElement;
    const links = visibleLinksRef.current;

    // Bottom of document highlights the final Contact section cleanly
    if (latestY + vh >= doc.scrollHeight - 36) {
      setActiveId("contact");
      return;
    }

    // Focal trigger line at ~34% down the viewport (just beneath navbar)
    const focalY = vh * 0.34;
    let currentId: string = links[0]?.id ?? "home";

    for (const link of links) {
      const el = document.getElementById(link.id);
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (rect.top <= focalY) {
        currentId = link.id;
      }
    }

    setActiveId((prev) => (prev === currentId ? prev : currentId));
  };

  useMotionValueEvent(scrollY, "change", (latest) => {
    syncScrollAndActiveSection(latest);
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    visibleLinksRef.current = visibleLinks;

    const handleSync = () => syncScrollAndActiveSection(window.scrollY);
    handleSync();

    // Re-evaluate after hydration, font load, or dynamic DB content shifts
    const settleTimer = window.setTimeout(handleSync, 300);

    window.addEventListener("resize", handleSync, { passive: true });
    window.addEventListener("hashchange", handleSync);

    return () => {
      window.clearTimeout(settleTimer);
      window.removeEventListener("resize", handleSync);
      window.removeEventListener("hashchange", handleSync);
    };
  }, [visibleLinks]);

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open]);

  const highlightedId = hoveredId ?? activeId;
  const monogramBase = protectedIdentity.brandMark.replace(/\.$/, "");

  return (
    <header className={`navbar ${scrolled ? "is-scrolled" : ""}`}>
      <div className="nav-shell">
        <div className="nav-container">
          <Link
            href="#home"
            className="logo nav-brand"
            aria-label={`${protectedIdentity.ownerName} — Back to top`}
            onClick={() => setOpen(false)}
          >
            <span className="nav-brand-mark">
              {monogramBase}
              <span>.</span>
            </span>
            <span className="nav-brand-meta" aria-hidden="true">
              {protectedIdentity.ownerNameUpper}
            </span>
          </Link>

          <nav
            id="primary-navigation"
            aria-label="Primary navigation"
            className={`nav-links ${open ? "active" : ""}`}
          >
            {visibleLinks.map((link) => {
              const isActive = activeId === link.id;
              const isHighlighted = highlightedId === link.id;

              return (
                <div
                  key={link.id}
                  className="nav-link-wrapper"
                  onMouseEnter={() => setHoveredId(link.id)}
                  onMouseLeave={() => setHoveredId(null)}
                >
                  <Link
                    href={link.href}
                    onClick={() => setOpen(false)}
                    onFocus={() => setHoveredId(link.id)}
                    onBlur={() => setHoveredId(null)}
                    aria-current={isActive ? "page" : undefined}
                    className={`nav-link-item ${isActive ? "is-active" : ""}`}
                  >
                    <span className="nav-link-num" aria-hidden="true">
                      {link.num}
                    </span>
                    <span>{link.name}</span>
                  </Link>

                  <AnimatePresence>
                    {isHighlighted && (
                      <motion.span
                        layoutId={shouldReduceMotion ? undefined : "nav-active-pill"}
                        className="nav-link-underline"
                        initial={shouldReduceMotion ? false : { opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={shouldReduceMotion ? undefined : { opacity: 0 }}
                        transition={{
                          duration: shouldReduceMotion ? 0 : 0.22,
                          ease: [0.16, 1, 0.3, 1],
                        }}
                      />
                    )}
                  </AnimatePresence>
                </div>
              );
            })}

            <Link
              href="#contact"
              onClick={() => setOpen(false)}
              className="nav-mobile-cta"
            >
              Let&apos;s Talk <ArrowUpRight size={15} aria-hidden="true" />
            </Link>
          </nav>

          <div className="nav-action-wrapper">
            <MagneticButton href="#contact" className="nav-contact">
              Let&apos;s Talk <ArrowUpRight size={15} aria-hidden="true" />
            </MagneticButton>
          </div>

          <button
            type="button"
            className="menu-toggle"
            onClick={() => setOpen((prev) => !prev)}
            aria-label={open ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={open}
            aria-controls="primary-navigation"
          >
            {open ? <X size={22} aria-hidden="true" /> : <Menu size={22} aria-hidden="true" />}
          </button>
        </div>
      </div>
    </header>
  );
}
