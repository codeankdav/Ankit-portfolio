
"use client";

import { useState } from "react";
import {
  Monitor,
  Server,
  Database,
  Terminal,
  ArrowUpRight,
} from "lucide-react";
import { skills } from "@/lib/portfolio-data";

const icons = [Monitor, Server, Database, Terminal];

export default function Skills() {
  const [active, setActive] = useState(0);

  return (
    <section className="skills-section section-space" id="skills">
      <div className="section-heading">
        <span className="eyebrow">02 / MY EXPERTISE</span>

        <h2>
          My Technical
          <br />
          <span>Arsenal.</span>
        </h2>

        <p>
          The technologies and tools I use to bring
          ideas to life.
        </p>
      </div>

      <div className="skills-layout">
        <div className="skill-tabs">
          {skills.map((skill, index) => {
            const Icon = icons[index];

            return (
              <button
                key={skill.category}
                onClick={() => setActive(index)}
                className={`skill-tab ${active === index ? "active" : ""
                  }`}
              >
                <Icon size={19} />
                <span>{skill.category}</span>
                <ArrowUpRight size={16} />
              </button>
            );
          })}
        </div>

        <div className="skill-display" key={active}>
          <div className="skill-display-heading">
            <span>TECHNOLOGY STACK / 0{active + 1}</span>
            <span>EXPLORE</span>
          </div>

          <h3>{skills[active].category}</h3>

          <div className="skill-chips">
            {skills[active].items.map((item, index) => (
              <div
                className="skill-chip"
                key={item}
                style={{
                  animationDelay: `${index * 80}ms`,
                }}
              >
                <span className="skill-chip-dot" />
                {item}
              </div>
            ))}
          </div>

          <p>
            Continuously learning, experimenting and
            improving through practical development.
          </p>
        </div>
      </div>
    </section>
  );
}
