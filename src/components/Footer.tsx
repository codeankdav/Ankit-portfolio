"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, CheckCircle2, AlertCircle, Loader2, Mail } from "lucide-react";
import gsap from "gsap";
import {
  motion,
  useMotionValue,
  useSpring,
} from "motion/react";
import { usePublicCms } from "@/components/PublicCmsProvider";
import MagneticButton from "@/components/MagneticButton";
import {
  AlternatingEntrance,
  IlluminatedHeading,
  SectionAtmosphere,
  SectionConduit,
  useHydratedReducedMotion,
  useScrollChoreography,
} from "@/components/cinematic/ScrollPrimitives";

const REVEAL_EASE = [0.16, 1, 0.3, 1] as const;

const formStaggerContainer = {
  hidden: { opacity: 1 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.09, delayChildren: 0.04 },
  },
};

const formStaggerItem = {
  hidden: { opacity: 0.15, y: 18 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.56, ease: REVEAL_EASE },
  },
};

const footerBottomContainer = {
  hidden: { opacity: 1 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.08, delayChildren: 0.04 },
  },
};

const footerBottomItem = {
  hidden: { opacity: 0.2, y: 12 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.5, ease: REVEAL_EASE },
  },
};

function GithubIcon({ size = 18 }: { size?: number }) {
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
      aria-hidden="true"
    >
      <path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4" />
      <path d="M9 18c-4.51 2-5-2-7-2" />
    </svg>
  );
}

function LinkedinIcon({ size = 18 }: { size?: number }) {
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
      aria-hidden="true"
    >
      <path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7h-4v-7a6 6 0 0 1 6-6z" />
      <rect width="4" height="12" x="2" y="9" />
      <circle cx="4" cy="4" r="2" />
    </svg>
  );
}

export default function Footer() {
  const { contact, visibility, protectedIdentity } = usePublicCms();
  const footerRef = useRef<HTMLElement>(null);
  const submitBtnRef = useRef<HTMLButtonElement>(null);
  const shouldReduceMotion = useHydratedReducedMotion();

  const rawSubmitX = useMotionValue(0);
  const rawSubmitY = useMotionValue(0);
  const submitX = useSpring(rawSubmitX, { stiffness: 220, damping: 18, mass: 0.45 });
  const submitY = useSpring(rawSubmitY, { stiffness: 220, damping: 18, mass: 0.45 });

  useScrollChoreography(
    footerRef,
    ({ isDesktop, enable3D, root }) => {
      const w0 = root.querySelector<HTMLElement>(".footer-word-0");
      const w1 = root.querySelector<HTMLElement>(".footer-word-1");
      const w2 = root.querySelector<HTMLElement>(".footer-word-2");
      const w3 = root.querySelector<HTMLElement>(".footer-word-3");
      const pathwayTrace = root.querySelector<SVGPathElement>(".footer-pathway-trace");
      const pathwaySubTrace = root.querySelector<SVGPathElement>(".footer-pathway-subtrace");
      const bottomRule = root.querySelector<HTMLElement>(".footer-bottom-divider");

      const tl = gsap.timeline({
        scrollTrigger: {
          trigger: root,
          start: "top 86%",
          end: "top 20%",
          scrub: 0.72,
          invalidateOnRefresh: true,
        },
      });

      if (w0) {
        tl.fromTo(
          w0,
          {
            x: isDesktop ? -48 : -14,
            y: -12,
            z: enable3D ? -95 : 0,
            rotateY: enable3D ? 16 : 0,
            opacity: 0.45,
          },
          { x: 0, y: 0, z: 0, rotateY: 0, opacity: 1, ease: "power2.out" },
          0
        );
      }
      if (w1) {
        tl.fromTo(
          w1,
          {
            x: isDesktop ? 38 : 12,
            y: 8,
            z: enable3D ? 80 : 0,
            rotateX: enable3D ? -14 : 0,
            opacity: 0.48,
          },
          { x: 0, y: 0, z: 0, rotateX: 0, opacity: 1, ease: "power2.out" },
          0.07
        );
      }
      if (w2) {
        tl.fromTo(
          w2,
          {
            x: isDesktop ? -32 : -10,
            y: 12,
            z: enable3D ? -70 : 0,
            rotateX: enable3D ? 14 : 0,
            opacity: 0.5,
          },
          { x: 0, y: 0, z: 0, rotateX: 0, opacity: 1, ease: "power2.out" },
          0.14
        );
      }
      if (w3) {
        tl.fromTo(
          w3,
          {
            x: isDesktop ? 56 : 14,
            z: enable3D ? 120 : 0,
            rotateY: enable3D ? -14 : 0,
            scale: isDesktop ? 1.08 : 1.03,
            filter: "drop-shadow(0 0 10px rgba(56, 189, 248, 0.16))",
          },
          {
            x: 0,
            z: 0,
            rotateY: 0,
            scale: 1,
            filter: "drop-shadow(0 0 32px rgba(103, 232, 249, 0.38))",
            ease: "power2.out",
          },
          0.2
        );
      }

      if (pathwayTrace) {
        gsap.fromTo(
          pathwayTrace,
          { strokeDashoffset: 560, opacity: 0.2 },
          {
            strokeDashoffset: 0,
            opacity: 1,
            ease: "none",
            scrollTrigger: {
              trigger: root,
              start: "top 72%",
              end: "center 44%",
              scrub: 0.85,
              invalidateOnRefresh: true,
            },
          }
        );
      }

      if (pathwaySubTrace) {
        gsap.fromTo(
          pathwaySubTrace,
          { strokeDashoffset: 480, opacity: 0.15 },
          {
            strokeDashoffset: 0,
            opacity: 0.72,
            ease: "none",
            scrollTrigger: {
              trigger: root,
              start: "top 68%",
              end: "center 42%",
              scrub: 0.9,
              invalidateOnRefresh: true,
            },
          }
        );
      }

      if (bottomRule) {
        gsap.fromTo(
          bottomRule,
          { scaleX: 0.2, opacity: 0.2 },
          {
            scaleX: 1,
            opacity: 1,
            ease: "none",
            scrollTrigger: {
              trigger: bottomRule,
              start: "top 95%",
              end: "top 70%",
              scrub: 0.7,
              invalidateOnRefresh: true,
            },
          }
        );
      }
    },
    []
  );

  const [formData, setFormData] = useState({
    name: "",
    email: "",
    subject: "",
    message: "",
  });
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSubmitMagneticMove = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (shouldReduceMotion || loading || !submitBtnRef.current) return;
    if (
      typeof window !== "undefined" &&
      !window.matchMedia("(hover: hover) and (pointer: fine)").matches
    ) {
      return;
    }
    const rect = submitBtnRef.current.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    submitX.set((e.clientX - centerX) * 0.28);
    submitY.set((e.clientY - centerY) * 0.28);
  };

  const handleSubmitMagneticLeave = () => {
    submitX.set(0);
    submitY.set(0);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;

    const trimmed = {
      name: formData.name.trim(),
      email: formData.email.trim(),
      subject: formData.subject.trim(),
      message: formData.message.trim(),
    };

    if (trimmed.name.length < 2 || trimmed.name.length > 80) {
      setSuccess(null);
      setError("Please enter your name (2–80 characters).");
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed.email) || trimmed.email.length > 254) {
      setSuccess(null);
      setError("Please enter a valid email address.");
      return;
    }

    if (trimmed.subject.length < 3 || trimmed.subject.length > 120) {
      setSuccess(null);
      setError("Please enter a subject (3–120 characters).");
      return;
    }

    if (trimmed.message.length < 10 || trimmed.message.length > 3000) {
      setSuccess(null);
      setError("Please enter a message of at least 10 characters.");
      return;
    }

    setLoading(true);
    setSuccess(null);
    setError(null);

    try {
      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(trimmed),
      });

      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || "Unable to send message.");
      }

      setSuccess("Your message has been received! I'll get back to you soon.");
      setFormData({ name: "", email: "", subject: "", message: "" });
    } catch (err: unknown) {
      if (err instanceof Error) {
        setError(err.message);
      } else {
        setError("Unable to send your message. Please try again later.");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <footer ref={footerRef} className="footer theme-footer" id="contact">
      <SectionAtmosphere variant="contact" />
      <SectionConduit position="top" tone="cyan" label="CHAPTER 07 // CONTACT" />

      {/* MONUMENTAL FULL-CANVAS CLOSING STATEMENT */}
      <div className="footer-monument-header stage-3d-perspective">
        <div className="footer-monument-kicker-bar">
          <motion.p
            className="eyebrow eyebrow-electric"
            initial={shouldReduceMotion ? false : { opacity: 0.2, y: 12 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.12 }}
            transition={{ duration: shouldReduceMotion ? 0 : 0.55, ease: REVEAL_EASE }}
          >
            07 / CONTACT — LET&apos;S CONNECT
          </motion.p>

          {(contact.availabilityStatus || !contact.hasPublishedProfile) && (
            <div className="footer-signal-badge">
              {contact.availableForWork && (
                <span className="footer-signal-dot" aria-hidden="true" />
              )}
              <span>
                {(
                  contact.availabilityStatus || "INQUIRY CONSOLE"
                ).toUpperCase()}
              </span>
            </div>
          )}
        </div>

        <IlluminatedHeading tone="cyan">
          <h2 className="footer-expressive-heading footer-monument-title">
            <span className="sr-only">LET&apos;S CREATE SOMETHING EXTRAORDINARY.</span>
            <span aria-hidden="true" className="footer-closing-stage">
              <span className="footer-closing-row">
                <span className="footer-closing-word footer-word-0 type-3d-extrude">
                  LET&apos;S
                </span>{" "}
                <span className="footer-closing-word footer-word-1 type-3d-extrude">
                  CREATE
                </span>
              </span>
              <span className="footer-closing-row footer-line-mid">
                <span className="footer-closing-word footer-word-2 type-3d-extrude">
                  SOMETHING
                </span>
              </span>
              <span className="footer-closing-row footer-line-offset">
                <span className="footer-closing-word footer-word-3 has-light-sweep">
                  <span className="footer-metallic-blue-accent">
                    EXTRAORDINARY.
                  </span>
                  {!shouldReduceMotion && (
                    <motion.span
                      className="text-light-sweep"
                      aria-hidden="true"
                      initial={{ x: "-120%", opacity: 0 }}
                      whileInView={{ x: "145%", opacity: [0, 0.9, 0] }}
                      viewport={{ once: true, amount: 0.2 }}
                      transition={{ duration: 1.45, delay: 0.22, ease: REVEAL_EASE }}
                    />
                  )}
                </span>
              </span>
            </span>
          </h2>
        </IlluminatedHeading>
      </div>

      {/* LUMINOUS ASYMMETRIC TRANSITION PATHWAY GUIDING TO CONTACT ACTION */}
      <div className="footer-pathway-bridge" aria-hidden="true">
        <svg viewBox="0 0 1120 88" className="footer-bridge-svg" fill="none" preserveAspectRatio="none">
          <defs>
            <linearGradient id="finaleBeamGrad" x1="0" y1="0" x2="1120" y2="88" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#93C5FD" stopOpacity="0.16" />
              <stop offset="45%" stopColor="#38BDF8" stopOpacity="0.88" />
              <stop offset="100%" stopColor="#E0F2FE" stopOpacity="0.95" />
            </linearGradient>
          </defs>
          <path
            d="M42 12 H368 C428 12 448 64 508 64 H1080"
            stroke="rgba(125, 211, 252, 0.16)"
            strokeWidth="1.2"
          />
          <path
            className="footer-pathway-trace"
            d="M42 12 H368 C428 12 448 64 508 64 H1080"
            stroke="url(#finaleBeamGrad)"
            strokeWidth="2"
            strokeDasharray="560"
            strokeDashoffset="0"
          />
          <path
            className="footer-pathway-subtrace"
            d="M140 76 H310 C360 76 376 32 426 32 H690"
            stroke="rgba(56, 189, 248, 0.42)"
            strokeWidth="1.2"
            strokeDasharray="480"
            strokeDashoffset="0"
          />
          <circle cx="42" cy="12" r="4" fill="#7DD3FC" />
          <circle cx="368" cy="12" r="3" fill="#BAE6FD" />
          <circle cx="508" cy="64" r="4.5" fill="#38BDF8" className="footer-pathway-pulse-dot" />
        </svg>
      </div>

      {/* ASYMMETRIC CLOSING DECK: LEFT CONTACT MONUMENT | RIGHT ARCHITECTURAL CONSOLE */}
      <div className="footer-finale-deck">
        <AlternatingEntrance direction="left" delay={0.08} className="footer-action-monument">
          {contact.contactDescription && (
            <p className="footer-aside-note">{contact.contactDescription}</p>
          )}

          <div className="footer-cta-stage">
            <span className="footer-aside-label">PRIMARY CONTACT ACTION</span>
            <MagneticButton
              href={contact.publicEmail ? `mailto:${contact.publicEmail}` : "#contact-terminal"}
              className="footer-contact footer-cta-illuminated footer-cta-monument"
              ariaLabel={
                contact.publicEmail
                  ? `Email ${contact.publicEmail}`
                  : "Get In Touch — jump to contact inquiry form"
              }
            >
              <span>Get In Touch</span>
              <ArrowUpRight size={20} className="footer-cta-arrow" />
            </MagneticButton>
          </div>

          <div className="footer-channel-matrix">
            {contact.publicEmail && (
              <a href={`mailto:${contact.publicEmail}`} className="footer-channel-row">
                <Mail size={15} className="footer-channel-icon" aria-hidden="true" />
                <span className="footer-channel-label">DIRECT EMAIL</span>
                <span className="footer-channel-value">{contact.publicEmail}</span>
                <ArrowUpRight size={14} className="footer-channel-arrow" aria-hidden="true" />
              </a>
            )}

            {contact.githubUrl && (
              <a
                href={contact.githubUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="footer-channel-row"
              >
                <GithubIcon size={15} />
                <span className="footer-channel-label">GITHUB</span>
                <span className="footer-channel-value">
                  {contact.githubHandle || "GitHub Profile"}
                </span>
                <ArrowUpRight size={14} className="footer-channel-arrow" aria-hidden="true" />
              </a>
            )}

            {contact.linkedinUrl && (
              <a
                href={contact.linkedinUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="footer-channel-row"
              >
                <LinkedinIcon size={15} />
                <span className="footer-channel-label">LINKEDIN</span>
                <span className="footer-channel-value">Connect on LinkedIn</span>
                <ArrowUpRight size={14} className="footer-channel-arrow" aria-hidden="true" />
              </a>
            )}

            {contact.extraSocialLinks.map((extra) => (
              <a
                key={`${extra.label}-${extra.url}`}
                href={extra.url}
                target="_blank"
                rel="noopener noreferrer"
                className="footer-channel-row"
              >
                <ArrowUpRight size={15} className="footer-channel-icon" aria-hidden="true" />
                <span className="footer-channel-label">{extra.label.toUpperCase()}</span>
                <span className="footer-channel-value">
                  {extra.url.replace(/^https?:\/\//, "")}
                </span>
                <ArrowUpRight size={14} className="footer-channel-arrow" aria-hidden="true" />
              </a>
            ))}
          </div>
        </AlternatingEntrance>

        <div id="contact-terminal" className="footer-form-container footer-console-col">
          <div className="footer-console-topbar" aria-hidden="true">
            <span>PROJECT INQUIRY TERMINAL</span>
            <span>RESPONSE &lt; 24H</span>
          </div>

          <motion.form
            onSubmit={handleSubmit}
            className="contact-interactive-form contact-architectural-console"
            variants={shouldReduceMotion ? undefined : formStaggerContainer}
            initial={shouldReduceMotion ? false : "hidden"}
            whileInView={shouldReduceMotion ? undefined : "visible"}
            viewport={{ once: true, amount: 0.12 }}
          >
            <motion.div className="form-grid" variants={shouldReduceMotion ? undefined : formStaggerItem}>
              <div className="form-group">
                <label htmlFor="name" className="form-label">Your Name</label>
                <input
                  id="name"
                  name="name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  placeholder="Your name"
                  className="contact-input console-input"
                />
              </div>

              <div className="form-group">
                <label htmlFor="email" className="form-label">Email Address</label>
                <input
                  id="email"
                  name="email"
                  type="email"
                  required
                  maxLength={254}
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  placeholder="your.email@domain.com"
                  className="contact-input console-input"
                />
              </div>
            </motion.div>

            <motion.div className="form-group" variants={shouldReduceMotion ? undefined : formStaggerItem}>
              <label htmlFor="subject" className="form-label">Subject</label>
              <input
                id="subject"
                name="subject"
                type="text"
                required
                minLength={3}
                maxLength={120}
                value={formData.subject}
                onChange={(e) => setFormData({ ...formData, subject: e.target.value })}
                placeholder="Collaboration or Project Inquiry"
                className="contact-input console-input"
              />
            </motion.div>

            <motion.div className="form-group" variants={shouldReduceMotion ? undefined : formStaggerItem}>
              <label htmlFor="message" className="form-label">Message</label>
              <textarea
                id="message"
                name="message"
                required
                minLength={10}
                maxLength={3000}
                rows={4}
                value={formData.message}
                onChange={(e) => setFormData({ ...formData, message: e.target.value })}
                placeholder="Tell me about your idea or project..."
                className="contact-input contact-textarea console-input"
              />
            </motion.div>

            <motion.div className="form-submit-row" variants={shouldReduceMotion ? undefined : formStaggerItem}>
              <motion.button
                ref={submitBtnRef}
                type="submit"
                disabled={loading}
                onMouseMove={handleSubmitMagneticMove}
                onMouseLeave={handleSubmitMagneticLeave}
                style={{ x: submitX, y: submitY }}
                whileTap={shouldReduceMotion || loading ? undefined : { scale: 0.97 }}
                className="contact-submit-btn contact-submit-architectural"
              >
                {loading ? (
                  <>
                    <Loader2 size={18} className="spin-icon" />
                    Sending...
                  </>
                ) : (
                  <>
                    Send Message
                    <ArrowUpRight size={18} className="footer-cta-arrow" />
                  </>
                )}
              </motion.button>

              {success && (
                <div className="form-feedback form-feedback-success" role="status">
                  <CheckCircle2 size={18} />
                  <span>{success}</span>
                </div>
              )}

              {error && (
                <div className="form-feedback form-feedback-error" role="alert">
                  <AlertCircle size={18} />
                  <span>{error}</span>
                </div>
              )}
            </motion.div>
          </motion.form>
        </div>
      </div>

      <div className="footer-bottom-divider" aria-hidden="true" />

      <motion.div
        className="footer-bottom"
        variants={shouldReduceMotion ? undefined : footerBottomContainer}
        initial={shouldReduceMotion ? false : "hidden"}
        whileInView={shouldReduceMotion ? undefined : "visible"}
        viewport={{ once: true, amount: 0.15 }}
      >
        <motion.div variants={shouldReduceMotion ? undefined : footerBottomItem}>
          <Link href="#home" className="logo footer-logo-link">
            AY<span className="period-electric">.</span>
          </Link>
        </motion.div>

        <motion.nav
          aria-label="Section quick links"
          className="ach-footer-nav"
          variants={shouldReduceMotion ? undefined : footerBottomItem}
        >
          {visibility.showProjects && (
            <Link href="#projects" className="ach-footer-nav-link">
              Projects
            </Link>
          )}
          {visibility.showExperience && (
            <Link href="#experience" className="ach-footer-nav-link">
              Experience
            </Link>
          )}
          {visibility.showAchievements && (
            <Link href="#achievements" className="ach-footer-nav-link">
              Achievements
            </Link>
          )}
          <Link href="#contact" className="ach-footer-nav-link">
            Contact
          </Link>
        </motion.nav>

        <motion.p variants={shouldReduceMotion ? undefined : footerBottomItem}>
          {protectedIdentity.creatorCredit}
        </motion.p>

        <motion.div
          className="footer-socials"
          variants={shouldReduceMotion ? undefined : footerBottomItem}
        >
          {contact.githubUrl && (
            <MagneticButton
              href={contact.githubUrl}
              target="_blank"
              rel="noopener noreferrer"
              ariaLabel="GitHub"
              className="footer-social-card"
              strength={0.4}
            >
              <GithubIcon size={18} />
            </MagneticButton>
          )}
          {contact.linkedinUrl && (
            <MagneticButton
              href={contact.linkedinUrl}
              target="_blank"
              rel="noopener noreferrer"
              ariaLabel="LinkedIn"
              className="footer-social-card"
              strength={0.4}
            >
              <LinkedinIcon size={18} />
            </MagneticButton>
          )}
        </motion.div>
      </motion.div>
    </footer>
  );
}
