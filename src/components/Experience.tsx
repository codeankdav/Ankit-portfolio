
import { Award, GraduationCap, ArrowUpRight } from "lucide-react";
import { education, certifications } from "@/lib/portfolio-data";

export default function Experience() {
  return (
    <section className="experience-section section-space" id="experience">
      <div className="section-heading">
        <span className="eyebrow">04 / MY JOURNEY</span>
        <h2>
          Learning.
          <br />
          <span>Building. Growing.</span>
        </h2>
        <p>
          My academic journey and professional development.
        </p>
      </div>

      <div className="journey-grid">
        <div className="journey-column">
          <h3 className="journey-title">
            <GraduationCap size={21} />
            Education
          </h3>

          {education.map((item) => (
            <article className="journey-card" key={item.title}>
              <span>{item.period}</span>
              <h4>{item.title}</h4>
              <p>{item.organization}</p>
              <p>{item.description}</p>
            </article>
          ))}
        </div>

        <div className="journey-column">
          <h3 className="journey-title">
            <Award size={21} />
            Certifications
          </h3>

          {certifications.map((item, index) => (
            <article className="certification-card" key={item}>
              <div className="certification-icon">
                <Award size={21} />
              </div>

              <div>
                <span>ACHIEVEMENT 0{index + 1}</span>
                <h4>{item}</h4>
              </div>

              <ArrowUpRight size={18} />
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
