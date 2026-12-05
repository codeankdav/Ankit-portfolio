"use client";

import { useEffect, useRef, useState } from "react";

type CursorMode = "default" | "interactive" | "magnetic" | "lens";

export default function CustomCursor() {
  const [enabled, setEnabled] = useState(false);

  const spotlightRef = useRef<HTMLDivElement>(null);
  const ringRef = useRef<HTMLDivElement>(null);
  const coreRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const finePointerQuery = window.matchMedia("(hover: hover) and (pointer: fine)");
    const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

    const syncAvailability = () => {
      setEnabled(finePointerQuery.matches && !reducedMotionQuery.matches);
    };

    syncAvailability();
    finePointerQuery.addEventListener("change", syncAvailability);
    reducedMotionQuery.addEventListener("change", syncAvailability);

    return () => {
      finePointerQuery.removeEventListener("change", syncAvailability);
      reducedMotionQuery.removeEventListener("change", syncAvailability);
    };
  }, []);

  useEffect(() => {
    if (!enabled) return;

    let targetX = -200;
    let targetY = -200;

    // Critically damped spring state for ring & glow
    let ringX = -200;
    let ringY = -200;
    let ringVx = 0;
    let ringVy = 0;

    let glowX = -200;
    let glowY = -200;

    let isVisible = false;
    let isPressed = false;
    let mode: CursorMode = "default";
    let activeLabel = "";
    let activeLensEl: HTMLElement | null = null;
    let rafId: number | null = null;
    let lastTime = performance.now();

    const clearLensHost = () => {
      if (activeLensEl) {
        activeLensEl.removeAttribute("data-lens-active");
        activeLensEl.style.removeProperty("--lens-x");
        activeLensEl.style.removeProperty("--lens-y");
        activeLensEl.style.removeProperty("--lens-px");
        activeLensEl.style.removeProperty("--lens-py");
        activeLensEl = null;
      }
    };

    const syncLensHost = (clientX: number, clientY: number) => {
      if (!activeLensEl || mode !== "lens") return;
      const rect = activeLensEl.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const relX = Math.max(0, Math.min(rect.width, clientX - rect.left));
      const relY = Math.max(0, Math.min(rect.height, clientY - rect.top));
      const pctX = (relX / rect.width) * 100;
      const pctY = (relY / rect.height) * 100;

      activeLensEl.style.setProperty("--lens-x", `${pctX.toFixed(2)}%`);
      activeLensEl.style.setProperty("--lens-y", `${pctY.toFixed(2)}%`);
      activeLensEl.style.setProperty("--lens-px", `${relX.toFixed(1)}px`);
      activeLensEl.style.setProperty("--lens-py", `${relY.toFixed(1)}px`);
      activeLensEl.setAttribute("data-lens-active", "true");
    };

    const syncLabel = (nextLabel: string) => {
      if (nextLabel === activeLabel) return;
      activeLabel = nextLabel;
      if (labelRef.current) {
        labelRef.current.textContent = nextLabel;
      }
      if (ringRef.current) {
        ringRef.current.classList.toggle("has-label", Boolean(nextLabel));
      }
    };

    const syncModeClasses = () => {
      if (!ringRef.current || !coreRef.current) return;
      ringRef.current.classList.toggle("is-interactive", mode === "interactive");
      ringRef.current.classList.toggle("is-magnetic", mode === "magnetic");
      ringRef.current.classList.toggle("is-lens", mode === "lens");
      ringRef.current.classList.toggle("is-pressed", isPressed);
      coreRef.current.classList.toggle("is-interactive", mode === "interactive" || mode === "magnetic");
      coreRef.current.classList.toggle("is-lens", mode === "lens");
      coreRef.current.classList.toggle("is-pressed", isPressed);
    };

    const renderFrame = (now: number) => {
      rafId = null;

      const dt = Math.min((now - lastTime) / 1000, 0.05) || 0.016;
      lastTime = now;

      // Smooth spring integration for optical lens ring
      const stiffness = mode === "lens" ? 260 : 320;
      const damping = mode === "lens" ? 26 : 30;
      const ax = (targetX - ringX) * stiffness - ringVx * damping;
      const ay = (targetY - ringY) * stiffness - ringVy * damping;

      ringVx += ax * dt;
      ringVy += ay * dt;
      ringX += ringVx * dt;
      ringY += ringVy * dt;

      // Smooth exponential follow for atmospheric cursor spotlight
      const glowFollow = 1 - Math.exp(-10 * dt);
      glowX += (targetX - glowX) * glowFollow;
      glowY += (targetY - glowY) * glowFollow;

      const settled =
        Math.hypot(targetX - ringX, targetY - ringY) < 0.12 &&
        Math.hypot(ringVx, ringVy) < 1 &&
        Math.hypot(targetX - glowX, targetY - glowY) < 0.2;

      if (settled) {
        ringX = targetX;
        ringY = targetY;
        ringVx = 0;
        ringVy = 0;
        glowX = targetX;
        glowY = targetY;
      }

      const opacity = isVisible ? "1" : "0";
      const glowOpacity = isVisible
        ? mode === "lens"
          ? "0.95"
          : mode !== "default"
            ? "0.85"
            : "0.52"
        : "0";

      if (coreRef.current) {
        coreRef.current.style.transform = `translate3d(${targetX}px, ${targetY}px, 0)`;
        coreRef.current.style.opacity = opacity;
      }

      if (ringRef.current) {
        ringRef.current.style.transform = `translate3d(${ringX}px, ${ringY}px, 0)`;
        ringRef.current.style.opacity = opacity;
      }

      if (spotlightRef.current) {
        spotlightRef.current.style.transform = `translate3d(${glowX}px, ${glowY}px, 0)`;
        spotlightRef.current.style.opacity = glowOpacity;
      }

      if (mode === "lens" && activeLensEl && isVisible) {
        syncLensHost(ringX, ringY);
      }

      if (!settled && isVisible) {
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    const scheduleFrame = () => {
      if (rafId === null) {
        lastTime = performance.now();
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (e.pointerType && e.pointerType !== "mouse" && e.pointerType !== "pen") {
        return;
      }
      targetX = e.clientX;
      targetY = e.clientY;

      if (!isVisible) {
        isVisible = true;
        ringX = targetX;
        ringY = targetY;
        ringVx = 0;
        ringVy = 0;
        glowX = targetX;
        glowY = targetY;
      }

      scheduleFrame();
    };

    const handlePointerLeave = () => {
      isVisible = false;
      isPressed = false;
      mode = "default";
      clearLensHost();
      syncLabel("");
      syncModeClasses();
      scheduleFrame();
    };

    const handlePointerDown = () => {
      isPressed = true;
      syncModeClasses();
    };

    const handlePointerUp = () => {
      isPressed = false;
      syncModeClasses();
    };

    const handlePointerOver = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;

      const lensTarget = target.closest<HTMLElement>('[data-cursor="lens"]');
      if (lensTarget) {
        if (activeLensEl && activeLensEl !== lensTarget) {
          clearLensHost();
        }
        activeLensEl = lensTarget;
        mode = "lens";
        syncLabel(lensTarget.dataset.cursorLabel || "LENS");
        syncLensHost(targetX, targetY);
        syncModeClasses();
        scheduleFrame();
        return;
      }

      if (activeLensEl) {
        clearLensHost();
      }

      const customTarget = target.closest<HTMLElement>("[data-cursor]");
      if (customTarget) {
        mode = "interactive";
        syncLabel(customTarget.dataset.cursor || "");
        syncModeClasses();
        return;
      }

      const magneticTarget = target.closest<HTMLElement>(".magnetic-btn-link");
      if (magneticTarget) {
        mode = "magnetic";
        syncLabel(magneticTarget.getAttribute("target") === "_blank" ? "OPEN" : "");
        syncModeClasses();
        return;
      }

      const projectCard = target.closest<HTMLElement>(".project-interactive-card");
      const interactiveTarget = target.closest<HTMLElement>(
        'a, button, input, textarea, select, [role="button"], .skill-tab, .skill-icon-card'
      );

      if (interactiveTarget) {
        mode = "interactive";
        if (interactiveTarget.matches('button[type="submit"], .contact-submit-btn')) {
          syncLabel("SEND");
        } else if (interactiveTarget.getAttribute("target") === "_blank") {
          syncLabel("OPEN");
        } else {
          syncLabel("");
        }
      } else if (projectCard) {
        mode = "interactive";
        syncLabel("EXPLORE");
      } else {
        mode = "default";
        syncLabel("");
      }

      syncModeClasses();
    };

    window.addEventListener("pointermove", handlePointerMove, { passive: true });
    document.addEventListener("pointerleave", handlePointerLeave);
    window.addEventListener("blur", handlePointerLeave);
    window.addEventListener("pointerdown", handlePointerDown, { passive: true });
    window.addEventListener("pointerup", handlePointerUp, { passive: true });
    document.addEventListener("pointerover", handlePointerOver, { passive: true });

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      clearLensHost();
      window.removeEventListener("pointermove", handlePointerMove);
      document.removeEventListener("pointerleave", handlePointerLeave);
      window.removeEventListener("blur", handlePointerLeave);
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("pointerup", handlePointerUp);
      document.removeEventListener("pointerover", handlePointerOver);
    };
  }, [enabled]);

  if (!enabled) {
    return null;
  }

  return (
    <div className="custom-cursor-container" aria-hidden="true">
      <div ref={spotlightRef} className="cursor-spotlight" />
      <div ref={ringRef} className="cursor-ring">
        <span className="cursor-lens-sheen" />
        <span className="cursor-lens-reticle" />
        <span ref={labelRef} className="cursor-label" />
      </div>
      <div ref={coreRef} className="cursor-core" />
    </div>
  );
}
