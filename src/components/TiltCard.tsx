"use client";

import React, { useRef, useState } from "react";
import { motion, useMotionValue, useSpring, useTransform } from "motion/react";

interface TiltCardProps {
  children: React.ReactNode;
  className?: string;
  featured?: boolean;
}

export default function TiltCard({ children, className = "", featured = false }: TiltCardProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [isHovered, setIsHovered] = useState(false);

  // Normalized cursor coordinates (-0.5 to 0.5)
  const x = useMotionValue(0);
  const y = useMotionValue(0);

  // Mouse position in pixels relative to card for dynamic radial highlight
  const mouseX = useMotionValue(0);
  const mouseY = useMotionValue(0);

  // Smooth, punchy spring physics for visible 3D tilt rotation
  const springConfig = { damping: 15, stiffness: 260, mass: 0.4 };
  const rotateX = useSpring(useTransform(y, [-0.5, 0.5], [18, -18]), springConfig);
  const rotateY = useSpring(useTransform(x, [-0.5, 0.5], [-18, 18]), springConfig);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!cardRef.current) return;

    const rect = cardRef.current.getBoundingClientRect();
    const width = rect.width;
    const height = rect.height;

    const clientX = e.clientX - rect.left;
    const clientY = e.clientY - rect.top;

    mouseX.set(clientX);
    mouseY.set(clientY);

    x.set(clientX / width - 0.5);
    y.set(clientY / height - 0.5);
  };

  const handleMouseEnter = () => {
    setIsHovered(true);
  };

  const handleMouseLeave = () => {
    setIsHovered(false);
    x.set(0);
    y.set(0);
  };

  return (
    <div
      style={{
        perspective: 1000,
      }}
      className="tilt-perspective-wrapper"
    >
      <motion.div
        ref={cardRef}
        onMouseMove={handleMouseMove}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        className={`tilt-card-container ${featured ? "featured" : ""} ${className}`}
        style={{
          transformStyle: "preserve-3d",
          rotateX,
          rotateY,
        }}
        whileHover={{
          y: -10,
          scale: 1.025,
          transition: { duration: 0.25, ease: "easeOut" },
        }}
      >
        <div className="tilt-card-inner">
          {/* Dynamic mouse-following spotlight glow */}
          {isHovered && (
            <motion.div
              className="tilt-card-spotlight"
              style={{
                x: mouseX,
                y: mouseY,
              }}
            />
          )}

          {/* Diagonal light sheen reflection sweep */}
          <div className={`tilt-card-sheen ${isHovered ? "active" : ""}`} />

          {/* Dynamic illuminated gradient border */}
          <div className={`tilt-card-border ${isHovered ? "active" : ""}`} />

          {/* Card Content with 3D Depth */}
          <div className="tilt-card-content">{children}</div>
        </div>
      </motion.div>
    </div>
  );
}
