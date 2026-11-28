
import { ArrowUpRight, GraduationCap, Code2, Rocket } from "lucide-react";
import { portfolio, education } from "@/lib/portfolio-data";

const highlights = [
  {
    icon: Code2,
    title: "Development",
    text: "Building modern frontend and backend applications.",
  },
  {
    icon: Rocket,
    title: "Innovation",
    text: "Exploring AI-powered products and emerging technologies.",
  },
  {
    icon: GraduationCap,
    title: "Learning",
    text: "Continuously improving engineering and problem-solving skills.",
  },
];

export default function About() {
  return (
    <section className="about-section section-space" id="about">
      <div className="section-heading">
        <span className="eyebrow">01 / ABOUT ME</span>
        <h2>
          Beyond Code.
          <br />
          <span>Driven by Curiosity.</span>
        </h2>
        <p>
          A little introduction to the person behind
          the projects.
        </p>
      </div>

      <div className="about-grid">
        <div className="about-main">
          <span className="about-number">AY / 2026</span>

          <h3>
            Hello, I&apos;M <span>{portfolio.name}.</span>
          </h3>

          <p>
            I&apos;m a {portfolio.role} passionate about
            designing and developing meaningful digital
            experiences.
          </p>

          <p>{portfolio.introduction}</p>

          <a
            href={portfolio.github}
            target="_blank"
            rel="noreferrer"
            className="text-link"
          >
            Explore my GitHub
            <ArrowUpRight size={17} />
          </a>
        </div>

        <div className="about-highlights">
          {highlights.map((item) => {
            const Icon = item.icon;

            return (
              <div className="highlight-card" key={item.title}>
                <Icon size={23} />
                <h4>{item.title}</h4>
                <p>{item.text}</p>
              </div>
            );
          })}
        </div>
      </div>

      <div className="education-card">
        <span className="eyebrow">EDUCATION</span>

        {education.map((item) => (
          <div className="education-item" key={item.title}>
            <div className="education-marker" />

            <div>
              <span>{item.period}</span>
              <h3>{item.title}</h3>
              <h4>{item.organization}</h4>
              <p>{item.description}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
