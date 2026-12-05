"use client";

/**
 * Localized atmospheric backlight and skylight balance for the Hero opening.
 * Provides crisp edge separation behind the headline and acts as a lightweight
 * atmospheric fallback when WebGL is disabled.
 */
export default function HeroAmbientBackground() {
  return (
    <div className="hero-ambient-container" aria-hidden="true">
      <div className="hero-headline-backlight" />
      <div className="hero-skylight-softener" />
    </div>
  );
}
