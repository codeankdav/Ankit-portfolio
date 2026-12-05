"use client";

import React, { useRef } from "react";
import Link from "next/link";
import { motion, useMotionValue, useReducedMotion, useSpring } from "motion/react";

interface MagneticButtonProps {
  href: string;
  className?: string;
  children: React.ReactNode;
  target?: string;
  rel?: string;
  ariaLabel?: string;
  strength?: number;
}

export default function MagneticButton({
  href,
  className,
  children,
  target,
  rel,
  ariaLabel,
  strength = 0.32,
}: MagneticButtonProps) {
  const ref = useRef<HTMLAnchorElement>(null);
  const shouldReduceMotion = useReducedMotion();

  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const rotX = useMotionValue(0);
  const rotY = useMotionValue(0);

  const springX = useSpring(x, { stiffness: 200, damping: 16 });
  const springY = useSpring(y, { stiffness: 200, damping: 16 });
  const springRotX = useSpring(rotX, { stiffness: 200, damping: 18 });
  const springRotY = useSpring(rotY, { stiffness: 200, damping: 18 });

  const handleMouseMove = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (shouldReduceMotion || !ref.current) return;
    if (
      typeof window !== "undefined" &&
      !window.matchMedia("(hover: hover) and (pointer: fine)").matches
    ) {
      return;
    }
    const rect = ref.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const dx = e.clientX - (rect.left + rect.width / 2);
    const dy = e.clientY - (rect.top + rect.height / 2);

    x.set(dx * strength);
    y.set(dy * strength);
    rotY.set((dx / rect.width) * 14);
    rotX.set((-dy / rect.height) * 14);
  };

  const handleMouseLeave = () => {
    x.set(0);
    y.set(0);
    rotX.set(0);
    rotY.set(0);
  };

  return (
    <motion.div
      style={{
        perspective: 600,
        display: "inline-block",
      }}
      whileTap={shouldReduceMotion ? undefined : { scale: 0.95 }}
    >
      <motion.div
        style={{
          x: shouldReduceMotion ? 0 : springX,
          y: shouldReduceMotion ? 0 : springY,
          rotateX: shouldReduceMotion ? 0 : springRotX,
          rotateY: shouldReduceMotion ? 0 : springRotY,
          transformStyle: "preserve-3d",
          display: "inline-block",
        }}
      >
        <Link
          ref={ref}
          href={href}
          target={target}
          rel={rel}
          aria-label={ariaLabel}
          className={`magnetic-btn-link ${className || ""}`}
          onMouseMove={handleMouseMove}
          onMouseLeave={handleMouseLeave}
        >
          <span className="magnetic-btn-inner">{children}</span>
        </Link>
      </motion.div>
    </motion.div>
  );
}
