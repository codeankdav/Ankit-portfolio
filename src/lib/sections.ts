export type PortfolioSectionId =
  | "home"
  | "about"
  | "skills"
  | "projects"
  | "experience"
  | "achievements"
  | "contact";

export interface PortfolioSectionConfig {
  id: PortfolioSectionId;
  href: `#${PortfolioSectionId}`;
  number: string;
  navLabel: string;
  heading: string;
  chapterLabel: string;
  eyebrow: string;
}

export const PORTFOLIO_SECTIONS: Record<PortfolioSectionId, PortfolioSectionConfig> = {
  home: {
    id: "home",
    href: "#home",
    number: "01",
    navLabel: "Home",
    heading: "Home",
    chapterLabel: "CHAPTER 01 // HOME",
    eyebrow: "01 / HOME",
  },
  about: {
    id: "about",
    href: "#about",
    number: "02",
    navLabel: "About",
    heading: "About Me",
    chapterLabel: "CHAPTER 02 // ABOUT",
    eyebrow: "02 / ABOUT — ABOUT ME",
  },
  skills: {
    id: "skills",
    href: "#skills",
    number: "03",
    navLabel: "Skills",
    heading: "Technical Arsenal",
    chapterLabel: "CHAPTER 03 // SKILLS",
    eyebrow: "03 / SKILLS — TECHNICAL ARSENAL",
  },
  projects: {
    id: "projects",
    href: "#projects",
    number: "04",
    navLabel: "Projects",
    heading: "Selected Work",
    chapterLabel: "CHAPTER 04 // PROJECTS",
    eyebrow: "04 / PROJECTS — SELECTED WORK",
  },
  experience: {
    id: "experience",
    href: "#experience",
    number: "05",
    navLabel: "Experience",
    heading: "Professional Journey",
    chapterLabel: "CHAPTER 05 // EXPERIENCE",
    eyebrow: "05 / EXPERIENCE — PROFESSIONAL JOURNEY",
  },
  achievements: {
    id: "achievements",
    href: "#achievements",
    number: "06",
    navLabel: "Achievements",
    heading: "Milestones & Recognition",
    chapterLabel: "CHAPTER 06 // ACHIEVEMENTS",
    eyebrow: "06 / ACHIEVEMENTS — MILESTONES & RECOGNITION",
  },
  contact: {
    id: "contact",
    href: "#contact",
    number: "07",
    navLabel: "Contact",
    heading: "Let's Connect",
    chapterLabel: "CHAPTER 07 // CONTACT",
    eyebrow: "07 / CONTACT — LET'S CONNECT",
  },
};

export const PORTFOLIO_SECTION_LIST: PortfolioSectionConfig[] = [
  PORTFOLIO_SECTIONS.home,
  PORTFOLIO_SECTIONS.about,
  PORTFOLIO_SECTIONS.skills,
  PORTFOLIO_SECTIONS.projects,
  PORTFOLIO_SECTIONS.experience,
  PORTFOLIO_SECTIONS.achievements,
  PORTFOLIO_SECTIONS.contact,
];
