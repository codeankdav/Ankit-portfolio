"use client";

import { useState } from "react";
import {
  Award,
  ChevronDown,
  ChevronRight,
  Cpu,
  ExternalLink,
  Eye,
  FileClock,
  FileText,
  FolderKanban,
  Globe,
  GraduationCap,
  History,
  LayoutDashboard,
  LayoutTemplate,
  LogOut,
  Mail,
  Menu,
  Share2,
  ShieldCheck,
  UserCheck,
  X,
} from "lucide-react";
import type { AdminSection } from "./types";
import styles from "./adminStyles";

interface NavItemConfig {
  id: AdminSection;
  label: string;
  icon: React.ReactNode;
  badge?: string | number;
  badgeAlert?: boolean;
}

interface NavGroupConfig {
  id: string;
  title: string;
  items: NavItemConfig[];
}

interface DashboardSidebarProps {
  activeSection: AdminSection;
  onSelectSection: (section: AdminSection) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onToggleMobile: () => void;
  counts: {
    projects: number;
    achievements: number;
    unreadMessages: number;
    hasResume: boolean;
    totpEnabled?: boolean;
    skillsCount?: number;
    eduExpCount?: number;
    pendingCmsDrafts?: number;
  };
  onLogout: () => void;
  loggingOut: boolean;
}

export default function DashboardSidebar({
  activeSection,
  onSelectSection,
  mobileOpen,
  onCloseMobile,
  onToggleMobile,
  counts,
  onLogout,
  loggingOut,
}: DashboardSidebarProps) {
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  const groups: NavGroupConfig[] = [
    {
      id: "workspace",
      title: "Workspace",
      items: [
        {
          id: "overview",
          label: "Overview",
          icon: <LayoutDashboard size={16} />,
          badge:
            counts.pendingCmsDrafts && counts.pendingCmsDrafts > 0
              ? `${counts.pendingCmsDrafts} Draft`
              : undefined,
          badgeAlert: Boolean(counts.pendingCmsDrafts && counts.pendingCmsDrafts > 0),
        },
      ],
    },
    {
      id: "identity",
      title: "Identity & Brand",
      items: [
        {
          id: "profile",
          label: "Personal Profile",
          icon: <UserCheck size={16} />,
        },
        {
          id: "homepage",
          label: "Homepage Editor",
          icon: <LayoutTemplate size={16} />,
        },
        {
          id: "social",
          label: "Social & Contact",
          icon: <Share2 size={16} />,
        },
      ],
    },
    {
      id: "content",
      title: "Portfolio Content",
      items: [
        {
          id: "skills",
          label: "Technical Arsenal",
          icon: <Cpu size={16} />,
          badge: counts.skillsCount,
        },
        {
          id: "education-experience",
          label: "Education & Experience",
          icon: <GraduationCap size={16} />,
          badge: counts.eduExpCount,
        },
        {
          id: "projects",
          label: "Projects",
          icon: <FolderKanban size={16} />,
          badge: counts.projects,
        },
        {
          id: "achievements",
          label: "Achievements",
          icon: <Award size={16} />,
          badge: counts.achievements,
        },
      ],
    },
    {
      id: "documents",
      title: "Documents & Inbox",
      items: [
        {
          id: "resume",
          label: "Resume Manager",
          icon: <FileText size={16} />,
          badge: counts.hasResume ? "Active" : "Empty",
        },
        {
          id: "messages",
          label: "Messages",
          icon: <Mail size={16} />,
          badge: counts.unreadMessages,
          badgeAlert: counts.unreadMessages > 0,
        },
      ],
    },
    {
      id: "system",
      title: "System",
      items: [
        {
          id: "settings",
          label: "Website Settings & SEO",
          icon: <Globe size={16} />,
        },
        {
          id: "preview",
          label: "Draft Preview",
          icon: <Eye size={16} />,
          badge:
            counts.pendingCmsDrafts && counts.pendingCmsDrafts > 0
              ? counts.pendingCmsDrafts
              : undefined,
          badgeAlert: Boolean(counts.pendingCmsDrafts && counts.pendingCmsDrafts > 0),
        },
        {
          id: "revisions",
          label: "Revision History",
          icon: <FileClock size={16} />,
        },
        {
          id: "security",
          label: "Security Center",
          icon: <ShieldCheck size={16} />,
          badge: counts.totpEnabled ? "2FA On" : "Setup 2FA",
          badgeAlert: counts.totpEnabled === false,
        },
        {
          id: "activity",
          label: "Activity History",
          icon: <History size={16} />,
        },
      ],
    },
  ];

  function toggleGroup(groupId: string) {
    setCollapsedGroups((prev) => ({
      ...prev,
      [groupId]: !prev[groupId],
    }));
  }

  return (
    <>
      <div className={styles.mobileTopBar}>
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <div className={styles.brandMark} aria-hidden="true">
            AY<span className={styles.brandDot}>.</span>
          </div>
          <div>
            <span className={styles.brandTitle}>Portfolio Studio</span>
            <span className={styles.brandSub} style={{ display: "block" }}>
              ADMIN CONTROL
            </span>
          </div>
        </div>

        <button
          type="button"
          className={styles.iconBtn}
          onClick={onToggleMobile}
          aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
          aria-expanded={mobileOpen}
        >
          {mobileOpen ? <X size={18} /> : <Menu size={18} />}
        </button>
      </div>

      {mobileOpen && (
        <div
          className={styles.sidebarBackdrop}
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        className={`${styles.sidebar} ${mobileOpen ? styles.sidebarOpen : ""}`}
        aria-label="Admin dashboard navigation"
      >
        <div>
          <div className={styles.brandBlock}>
            <div className={styles.brandMark} aria-hidden="true">
              AY<span className={styles.brandDot}>.</span>
            </div>
            <div className={styles.brandText}>
              <span className={styles.brandTitle}>Portfolio Studio</span>
              <span className={styles.brandSub}>ANKIT YADAV // CMS</span>
            </div>
          </div>

          <nav aria-label="Dashboard sections" className={styles.navList}>
            {groups.map((group) => {
              const containsActive = group.items.some((i) => i.id === activeSection);
              const isCollapsed = Boolean(collapsedGroups[group.id]) && !containsActive;

              return (
                <div key={group.id} className={styles.navGroup}>
                  <button
                    type="button"
                    className={styles.navGroupToggle}
                    aria-expanded={!isCollapsed}
                    onClick={() => toggleGroup(group.id)}
                  >
                    <span>{group.title}</span>
                    {isCollapsed ? (
                      <ChevronRight size={13} aria-hidden="true" />
                    ) : (
                      <ChevronDown size={13} aria-hidden="true" />
                    )}
                  </button>

                  {!isCollapsed && (
                    <div className={styles.navGroupItems}>
                      {group.items.map((item) => {
                        const active = activeSection === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              onSelectSection(item.id);
                              onCloseMobile();
                            }}
                            aria-current={active ? "page" : undefined}
                            className={`${styles.navItem} ${
                              active ? styles.navItemActive : ""
                            }`}
                          >
                            <span className={styles.navItemLeft}>
                              {item.icon}
                              <span>{item.label}</span>
                            </span>

                            {item.badge !== undefined && (
                              <span
                                className={`${styles.navBadge} ${
                                  item.badgeAlert ? styles.navBadgeAlert : ""
                                }`}
                              >
                                {item.badge}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </nav>
        </div>

        <div className={styles.sidebarFooter}>
          <a
            href="/"
            target="_blank"
            rel="noreferrer"
            className={styles.sidebarLink}
          >
            <ExternalLink size={16} />
            <span>View Live Portfolio</span>
          </a>

          <button
            type="button"
            onClick={onLogout}
            disabled={loggingOut}
            className={styles.sidebarLogout}
          >
            <LogOut size={16} />
            <span>{loggingOut ? "Signing Out..." : "Sign Out"}</span>
          </button>
        </div>
      </aside>
    </>
  );
}
