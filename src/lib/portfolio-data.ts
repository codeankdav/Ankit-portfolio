
function getConfiguredHttpUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "#") return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:"
      ? parsed.toString()
      : null;
  } catch {
    return null;
  }
}

export const portfolio = {
  name: "Ankit Yadav",
  role: "Full Stack Developer",
  location: "India",
  github: "https://github.com/codeankdav",
  linkedin: "",
  email: "",
  introduction:
    "I build modern, scalable and intelligent digital experiences by combining frontend creativity with backend engineering.",
};

/**
 * Single consolidated public contact & social configuration consumed by About and Footer.
 * Optional destinations remain null until explicitly supplied by the site administrator.
 */
export const publicContact = {
  githubUrl: getConfiguredHttpUrl(portfolio.github),
  githubHandle: "@codeankdav",
  linkedinUrl: getConfiguredHttpUrl(portfolio.linkedin),
  email: portfolio.email.trim() || null,
} as const;

export const skills = [
  {
    category: "Frontend",
    icon: "monitor",
    items: ["HTML5", "CSS3", "JavaScript", "React", "Next.js", "Tailwind CSS"],
  },
  {
    category: "Backend",
    icon: "server",
    items: ["Java", "Python", "FastAPI", "Node.js", "REST APIs"],
  },
  {
    category: "Database",
    icon: "database",
    items: ["MySQL", "PostgreSQL", "MongoDB"],
  },
  {
    category: "Tools & Technologies",
    icon: "terminal",
    items: ["Git", "GitHub", "VS Code", "Postman", "AWS"],
  },
];

export const projects = [
  {
    number: "01",
    name: "FakeGuard",
    category: "AI TRUST & SECURITY",
    description:
      "An AI-powered trust and safety platform designed to help identify fake news and misleading digital content.",
    technologies: ["FastAPI", "JavaScript", "AI", "HTML", "CSS"],
    github: "https://github.com/codeankdav/Fakeguard",
    live: "",
    featured: true,
  },
  {
    number: "02",
    name: "AI Farming Assistant",
    category: "ARTIFICIAL INTELLIGENCE",
    description:
      "An AI-powered personal farming assistant concept designed to help Kerala farmers access useful agricultural information.",
    technologies: ["AI", "JavaScript", "Web Development", "Database"],
    github: "",
    live: "",
    featured: true,
  },
  {
    number: "03",
    name: "AI E-Commerce Platform",
    category: "FULL STACK DEVELOPMENT",
    description:
      "An intelligent e-commerce platform concept featuring personalized product recommendations, visual search and dynamic pricing.",
    technologies: ["React", "JavaScript", "AI", "Backend APIs"],
    github: "",
    live: "",
    featured: false,
  },
];

export const education = [
  {
    period: "2023 – Present",
    title: "B.Tech in Computer Science & Engineering",
    organization: "Galgotias College of Engineering and Technology",
    description:
      "Academic foundation in computer science, programming, databases and software development.",
  },
];

export const certifications = [
  "AWS Academy Generative AI Foundations",
  "AWS Academy Cloud Foundations",
  "Introduction to Cybersecurity Awareness — HP LIFE",
];
