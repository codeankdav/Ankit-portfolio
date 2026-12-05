"use client";

import React, { Component, ErrorInfo, ReactNode } from "react";

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
}

export function ArchitecturalWebGLFallback() {
  return (
    <div className="scene-webgl-fallback" aria-hidden="true">
      <div className="fallback-gimbal fallback-gimbal-outer" />
      <div className="fallback-gimbal fallback-gimbal-mid" />
      <div className="fallback-gimbal fallback-gimbal-inner" />
      <svg
        className="fallback-prism-svg"
        viewBox="0 0 220 220"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <linearGradient id="prismChrome" x1="20" y1="20" x2="200" y2="200" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#e8ecf8" stopOpacity="0.88" />
            <stop offset="48%" stopColor="#9b70ff" stopOpacity="0.65" />
            <stop offset="100%" stopColor="#64dfff" stopOpacity="0.85" />
          </linearGradient>
        </defs>
        <polygon
          points="110,18 194,110 110,202 26,110"
          stroke="url(#prismChrome)"
          strokeWidth="1.5"
          fill="rgba(22, 22, 38, 0.45)"
        />
        <polygon
          points="110,48 164,110 110,172 56,110"
          stroke="rgba(100, 223, 255, 0.55)"
          strokeWidth="1.2"
          fill="rgba(155, 112, 255, 0.12)"
        />
        <line x1="110" y1="18" x2="110" y2="202" stroke="rgba(255,255,255,0.22)" strokeWidth="1" />
        <line x1="26" y1="110" x2="194" y2="110" stroke="rgba(100,223,255,0.28)" strokeWidth="1" />
      </svg>
    </div>
  );
}

export default class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
  };

  public static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("Three.js Scene Error:", error, errorInfo);
  }

  public render() {
    if (this.state.hasError) {
      return this.props.fallback || <ArchitecturalWebGLFallback />;
    }

    return this.props.children;
  }
}
