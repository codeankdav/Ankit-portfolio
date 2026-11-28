
"use client";

import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  ExternalLink,
  Layers,
} from "lucide-react";

function GithubIcon({ size = 16 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4" />
      <path d="M9 18c-4.51 2-5-2-7-2" />
    </svg>
  );
}

type Project = {
  id: string;
  title: string;
  slug: string;
  category: string;
  description: string;
  technologies: string[];
  image: string | null;
  githubUrl: string | null;
  liveUrl: string | null;
  featured: boolean;
};

export default function Projects() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    async function loadProjects() {
      try {
        setLoading(true);
        setError("");

        const response = await fetch("/api/projects", {
          method: "GET",
          cache: "no-store",
          signal: controller.signal,
        });

        if (!response.ok) {
          throw new Error("Unable to load projects.");
        }

        const data: Project[] = await response.json();

        setProjects(data);
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") {
          return;
        }

        console.error("Projects loading error:", err);
        setError("Projects could not be loaded. Please try again later.");
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    loadProjects();

    return () => controller.abort();
  }, []);

  return (
    <section className="projects-section section-space" id="projects">
      <div className="section-heading">
        <span className="eyebrow">03 / SELECTED WORK</span>

        <h2>
          Ideas Into
          <br />
          <span>Reality.</span>
        </h2>

        <p>
          A selection of projects, experiments and
          engineering explorations.
        </p>
      </div>

      {loading ? (
        <div className="projects-grid">
          <p>Loading projects...</p>
        </div>
      ) : error ? (
        <div className="projects-grid">
          <p role="alert">{error}</p>
        </div>
      ) : projects.length === 0 ? (
        <div className="projects-grid">
          <p>No published projects available yet.</p>
        </div>
      ) : (
        <div className="projects-grid">
          {projects.map((project, index) => (
            <article
              className={`project-card ${project.featured ? "featured" : ""
                }`}
              key={project.id}
            >
              <div className="project-visual">
                <div className="project-visual-grid" />

                <div className="project-symbol">
                  <Layers size={55} strokeWidth={1} />
                </div>

                <span className="project-index">
                  {String(index + 1).padStart(2, "0")} / PROJECT
                </span>

                <span className="project-category">
                  {project.category}
                </span>
              </div>

              <div className="project-content">
                <div className="project-title-row">
                  <h3>{project.title}</h3>
                  <ArrowUpRight size={21} />
                </div>

                <p>{project.description}</p>

                <div className="project-tags">
                  {project.technologies.map((tech) => (
                    <span key={tech}>{tech}</span>
                  ))}
                </div>

                <div className="project-links">
                  {project.githubUrl ? (
                    <a
                      href={project.githubUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <GithubIcon size={16} />
                      Source Code
                    </a>
                  ) : (
                    <span className="project-private">
                      <GithubIcon size={16} />
                      Repository pending
                    </span>
                  )}

                  {project.liveUrl ? (
                    <a
                      href={project.liveUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <ExternalLink size={16} />
                      Live Demo
                    </a>
                  ) : (
                    <span className="project-private">
                      <ExternalLink size={16} />
                      Demo pending
                    </span>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
