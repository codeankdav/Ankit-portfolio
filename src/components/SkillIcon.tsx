"use client";

import React from "react";
import { getTechBrandSpec } from "@/components/three/techBrandSpecs";

export default function SkillIcon({
  name,
  iconKey,
  size = 16,
}: {
  name: string;
  iconKey?: string;
  size?: number;
}) {
  const spec = getTechBrandSpec(name, iconKey);

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      style={{ display: "block", flexShrink: 0 }}
    >
      {spec.svgPaths.map((node, index) => {
        if (node.tag === "path") {
          return <path key={index} {...(node.attrs as React.SVGProps<SVGPathElement>)} />;
        }
        if (node.tag === "rect") {
          return <rect key={index} {...(node.attrs as React.SVGProps<SVGRectElement>)} />;
        }
        if (node.tag === "circle") {
          return <circle key={index} {...(node.attrs as React.SVGProps<SVGCircleElement>)} />;
        }
        if (node.tag === "ellipse") {
          return <ellipse key={index} {...(node.attrs as React.SVGProps<SVGEllipseElement>)} />;
        }
        if (node.tag === "polygon") {
          return <polygon key={index} {...(node.attrs as React.SVGProps<SVGPolygonElement>)} />;
        }
        return (
          <text key={index} {...(node.attrs as React.SVGProps<SVGTextElement>)}>
            {node.text}
          </text>
        );
      })}
    </svg>
  );
}
