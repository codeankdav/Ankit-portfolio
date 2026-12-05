"use client";

import { Code2, Cpu, Cloud, Database, Monitor, Server, Terminal } from "lucide-react";
import { TECH_BRAND_SPECS } from "@/components/three/techBrandSpecs";

export function TechCategoryIcon({
  iconKey,
  size = 16,
}: {
  iconKey: string;
  size?: number;
}) {
  switch (iconKey) {
    case "monitor":
      return <Monitor size={size} aria-hidden="true" />;
    case "server":
      return <Server size={size} aria-hidden="true" />;
    case "database":
      return <Database size={size} aria-hidden="true" />;
    case "cpu":
      return <Cpu size={size} aria-hidden="true" />;
    case "cloud":
      return <Cloud size={size} aria-hidden="true" />;
    case "terminal":
    default:
      return <Terminal size={size} aria-hidden="true" />;
  }
}

export function TechItemBrandIcon({
  iconKey,
  size = 18,
}: {
  iconKey: string;
  size?: number;
}) {
  const spec = TECH_BRAND_SPECS[iconKey];
  if (!spec) {
    return <Code2 size={size} style={{ color: "#38bdf8", flexShrink: 0 }} aria-hidden="true" />;
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      style={{ flexShrink: 0 }}
    >
      {spec.svgPaths.map((node, index) => {
        if (node.tag === "path") {
          return <path key={index} {...node.attrs} />;
        }
        if (node.tag === "rect") {
          return <rect key={index} {...node.attrs} />;
        }
        if (node.tag === "circle") {
          return <circle key={index} {...node.attrs} />;
        }
        if (node.tag === "ellipse") {
          return <ellipse key={index} {...node.attrs} />;
        }
        if (node.tag === "polygon") {
          return <polygon key={index} {...node.attrs} />;
        }
        if (node.tag === "text") {
          return (
            <text key={index} {...node.attrs}>
              {node.text}
            </text>
          );
        }
        return null;
      })}
    </svg>
  );
}
