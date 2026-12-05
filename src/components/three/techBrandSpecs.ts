export interface TechBrandSpec {
  id: string;
  accentHex: string;
  ringHex: string;
  glowRgba: string;
  rotateBacking?: boolean;
  /** Draws the recognizable brand symbol inside a normalized 24x24 coordinate box. */
  drawCanvas: (ctx: CanvasRenderingContext2D) => void;
  /** Inline SVG JSX path descriptors (24x24 viewBox) for accessible HUD & non-WebGL fallback. */
  svgPaths: readonly {
    tag: "path" | "rect" | "circle" | "ellipse" | "polygon" | "text";
    attrs: Record<string, string | number>;
    text?: string;
  }[];
}

function fillPath(
  ctx: CanvasRenderingContext2D,
  d: string,
  color: string,
  fillRule: CanvasFillRule = "nonzero"
) {
  ctx.fillStyle = color;
  ctx.fill(new Path2D(d), fillRule);
}

function strokePath(
  ctx: CanvasRenderingContext2D,
  d: string,
  color: string,
  width = 1.6
) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke(new Path2D(d));
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill?: string,
  stroke?: string,
  lw = 1.2
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
}

export const TECH_BRAND_SPECS: Record<string, TechBrandSpec> = {
  JavaScript: {
    id: "JavaScript",
    accentHex: "#f7df1e",
    ringHex: "#fde047",
    glowRgba: "rgba(247, 223, 30, 0.28)",
    drawCanvas: (ctx) => {
      drawRoundedRect(ctx, 3, 3, 18, 18, 3.2, "#f7df1e");
      ctx.fillStyle = "#0b0f19";
      ctx.font = "900 10.2px system-ui, -apple-system, sans-serif";
      ctx.textAlign = "right";
      ctx.textBaseline = "alphabetic";
      ctx.fillText("JS", 19.6, 19.2);
    },
    svgPaths: [
      { tag: "rect", attrs: { x: 3, y: 3, width: 18, height: 18, rx: 3.2, fill: "#f7df1e" } },
      {
        tag: "text",
        attrs: {
          x: 19.4,
          y: 19,
          textAnchor: "end",
          fill: "#0b0f19",
          fontSize: 9.8,
          fontWeight: 900,
          fontFamily: "system-ui, sans-serif",
        },
        text: "JS",
      },
    ],
  },

  Python: {
    id: "Python",
    accentHex: "#38bdf8",
    ringHex: "#60a5fa",
    glowRgba: "rgba(55, 118, 171, 0.36)",
    drawCanvas: (ctx) => {
      // Blue upper snake
      fillPath(
        ctx,
        "M11.9 2.6c-4.6 0-4.3 2-4.3 2v2.1h4.4v.8H5.8S3 7.2 3 11.4s2.5 4 2.5 4h1.7v-2.1s-.1-2.5 2.4-2.5h4.2s2.3 0 2.3-2.2V4.9S16.5 2.6 11.9 2.6Zm-2.3 1.4a.82.82 0 1 1 0 1.64.82.82 0 0 1 0-1.64Z",
        "#3b82f6"
      );
      // Yellow lower snake
      fillPath(
        ctx,
        "M12.1 21.4c4.6 0 4.3-2 4.3-2v-2.1H12v-.8h6.2s2.8.3 2.8-3.9-2.5-4-2.5-4h-1.7v2.1s.1 2.5-2.4 2.5h-4.2s-2.3 0-2.3 2.2v3.7s-.4 2.3 4.2 2.3Zm2.3-1.4a.82.82 0 1 1 0-1.64.82.82 0 0 1 0 1.64Z",
        "#ffd43b"
      );
    },
    svgPaths: [
      {
        tag: "path",
        attrs: {
          fill: "#3b82f6",
          d: "M11.9 2.6c-4.6 0-4.3 2-4.3 2v2.1h4.4v.8H5.8S3 7.2 3 11.4s2.5 4 2.5 4h1.7v-2.1s-.1-2.5 2.4-2.5h4.2s2.3 0 2.3-2.2V4.9S16.5 2.6 11.9 2.6Zm-2.3 1.4a.82.82 0 1 1 0 1.64.82.82 0 0 1 0-1.64Z",
        },
      },
      {
        tag: "path",
        attrs: {
          fill: "#ffd43b",
          d: "M12.1 21.4c4.6 0 4.3-2 4.3-2v-2.1H12v-.8h6.2s2.8.3 2.8-3.9-2.5-4-2.5-4h-1.7v2.1s.1 2.5-2.4 2.5h-4.2s-2.3 0-2.3 2.2v3.7s-.4 2.3 4.2 2.3Zm2.3-1.4a.82.82 0 1 1 0-1.64.82.82 0 0 1 0 1.64Z",
        },
      },
    ],
  },

  Java: {
    id: "Java",
    accentHex: "#f89820",
    ringHex: "#60a5fa",
    glowRgba: "rgba(248, 152, 32, 0.28)",
    drawCanvas: (ctx) => {
      // Cup body & handle
      fillPath(
        ctx,
        "M7.2 11.5h9.2v2.6c0 2.3-2 4-4.6 4s-4.6-1.7-4.6-4v-2.6Z",
        "#60a5fa"
      );
      strokePath(
        ctx,
        "M16.4 12.2h1.5a1.55 1.55 0 0 1 0 3.1h-1.5",
        "#93c5fd",
        1.5
      );
      // Saucer swooshes
      strokePath(ctx, "M5.4 19.3c4.2 1.1 9.2 1.1 13.4 0", "#60a5fa", 1.45);
      strokePath(ctx, "M7 21c3.2.7 6.8.7 10 0", "#3b82f6", 1.25);
      // Rising orange steam waves
      strokePath(ctx, "M10.4 9.6c-1.4-1.5 1.6-2.5-.2-4.6", "#fb923c", 1.45);
      strokePath(ctx, "M13.5 9.6c-1.2-1.3 1.4-2.2-.1-3.9", "#f97316", 1.4);
    },
    svgPaths: [
      {
        tag: "path",
        attrs: {
          fill: "#60a5fa",
          d: "M7.2 11.5h9.2v2.6c0 2.3-2 4-4.6 4s-4.6-1.7-4.6-4v-2.6Z",
        },
      },
      {
        tag: "path",
        attrs: {
          fill: "none",
          stroke: "#93c5fd",
          strokeWidth: 1.5,
          strokeLinecap: "round",
          d: "M16.4 12.2h1.5a1.55 1.55 0 0 1 0 3.1h-1.5",
        },
      },
      {
        tag: "path",
        attrs: {
          fill: "none",
          stroke: "#60a5fa",
          strokeWidth: 1.45,
          strokeLinecap: "round",
          d: "M5.4 19.3c4.2 1.1 9.2 1.1 13.4 0",
        },
      },
      {
        tag: "path",
        attrs: {
          fill: "none",
          stroke: "#fb923c",
          strokeWidth: 1.45,
          strokeLinecap: "round",
          d: "M10.4 9.6c-1.4-1.5 1.6-2.5-.2-4.6M13.5 9.6c-1.2-1.3 1.4-2.2-.1-3.9",
        },
      },
    ],
  },

  HTML5: {
    id: "HTML5",
    accentHex: "#e34f26",
    ringHex: "#fb923c",
    glowRgba: "rgba(227, 79, 38, 0.34)",
    drawCanvas: (ctx) => {
      fillPath(ctx, "M4 3h16l-1.5 16.2L12 21l-6.5-1.8L4 3Z", "#e34f26");
      fillPath(ctx, "M12 4.3v15.3l5.3-1.5 1.2-13.8H12Z", "#ef652a");
      fillPath(
        ctx,
        "M7.3 7.2h9.4l-.22 2.2H9.6l.22 2.2h6.46l-.64 6.2-3.64 1-3.64-1-.24-2.6h2.2l.13 1.2 1.55.44 1.55-.44.22-2.6H7.82L7.3 7.2Z",
        "#ffffff"
      );
    },
    svgPaths: [
      { tag: "path", attrs: { fill: "#e34f26", d: "M4 3h16l-1.5 16.2L12 21l-6.5-1.8L4 3Z" } },
      { tag: "path", attrs: { fill: "#ef652a", d: "M12 4.3v15.3l5.3-1.5 1.2-13.8H12Z" } },
      {
        tag: "path",
        attrs: {
          fill: "#ffffff",
          d: "M7.3 7.2h9.4l-.22 2.2H9.6l.22 2.2h6.46l-.64 6.2-3.64 1-3.64-1-.24-2.6h2.2l.13 1.2 1.55.44 1.55-.44.22-2.6H7.82L7.3 7.2Z",
        },
      },
    ],
  },

  CSS3: {
    id: "CSS3",
    accentHex: "#264de4",
    ringHex: "#38bdf8",
    glowRgba: "rgba(38, 77, 228, 0.36)",
    drawCanvas: (ctx) => {
      fillPath(ctx, "M4 3h16l-1.5 16.2L12 21l-6.5-1.8L4 3Z", "#1572b6");
      fillPath(ctx, "M12 4.3v15.3l5.3-1.5 1.2-13.8H12Z", "#33a9dc");
      fillPath(
        ctx,
        "M7.4 7.2h9.2l-.2 2.1H9.7l.2 2h6.3l-.55 5.9-3.65 1-3.65-1-.24-2.6h2.2l.13 1.2 1.56.44 1.56-.44.2-2.4H7.9l-.2-2h6.6l.18-1.9H7.6L7.4 7.2Z",
        "#ffffff"
      );
    },
    svgPaths: [
      { tag: "path", attrs: { fill: "#1572b6", d: "M4 3h16l-1.5 16.2L12 21l-6.5-1.8L4 3Z" } },
      { tag: "path", attrs: { fill: "#33a9dc", d: "M12 4.3v15.3l5.3-1.5 1.2-13.8H12Z" } },
      {
        tag: "path",
        attrs: {
          fill: "#ffffff",
          d: "M7.4 7.2h9.2l-.2 2.1H9.7l.2 2h6.3l-.55 5.9-3.65 1-3.65-1-.24-2.6h2.2l.13 1.2 1.56.44 1.56-.44.2-2.4H7.9l-.2-2h6.6l.18-1.9H7.6L7.4 7.2Z",
        },
      },
    ],
  },

  "Tailwind CSS": {
    id: "Tailwind CSS",
    accentHex: "#38bdf8",
    ringHex: "#38bdf8",
    glowRgba: "rgba(56, 189, 248, 0.34)",
    drawCanvas: (ctx) => {
      fillPath(
        ctx,
        "M12 5.4c-3.1 0-5 1.55-5.75 4.65 1.15-1.55 2.5-2.13 4.02-1.74.88.22 1.5.85 2.19 1.55C13.6 11.02 14.9 12.35 17.75 12.35c3.1 0 5-1.55 5.75-4.65-1.15 1.55-2.5 2.13-4.02 1.74-.88-.22-1.5-.85-2.19-1.55C16.15 6.73 14.85 5.4 12 5.4ZM6.25 12.35c-3.1 0-5 1.55-5.75 4.65 1.15-1.55 2.5-2.13 4.02-1.74.88.22 1.5.85 2.19 1.55C7.85 17.97 9.15 19.3 12 19.3c3.1 0 5-1.55 5.75-4.65-1.15 1.55-2.5 2.13-4.02 1.74-.88-.22-1.5-.85-2.19-1.55-1.14-1.16-2.44-2.49-5.29-2.49Z",
        "#38bdf8"
      );
    },
    svgPaths: [
      {
        tag: "path",
        attrs: {
          fill: "#38bdf8",
          d: "M12 5.4c-3.1 0-5 1.55-5.75 4.65 1.15-1.55 2.5-2.13 4.02-1.74.88.22 1.5.85 2.19 1.55C13.6 11.02 14.9 12.35 17.75 12.35c3.1 0 5-1.55 5.75-4.65-1.15 1.55-2.5 2.13-4.02 1.74-.88-.22-1.5-.85-2.19-1.55C16.15 6.73 14.85 5.4 12 5.4ZM6.25 12.35c-3.1 0-5 1.55-5.75 4.65 1.15-1.55 2.5-2.13 4.02-1.74.88.22 1.5.85 2.19 1.55C7.85 17.97 9.15 19.3 12 19.3c3.1 0 5-1.55 5.75-4.65-1.15 1.55-2.5 2.13-4.02 1.74-.88-.22-1.5-.85-2.19-1.55-1.14-1.16-2.44-2.49-5.29-2.49Z",
        },
      },
    ],
  },

  React: {
    id: "React",
    accentHex: "#61dafb",
    ringHex: "#61dafb",
    glowRgba: "rgba(97, 218, 251, 0.36)",
    rotateBacking: true,
    drawCanvas: (ctx) => {
      fillPath(ctx, "M12 9.85a2.15 2.15 0 1 0 0 4.3 2.15 2.15 0 1 0 0-4.3", "#61dafb");
      const drawOrbit = (deg: number) => {
        ctx.save();
        ctx.translate(12, 12);
        ctx.rotate((deg * Math.PI) / 180);
        ctx.beginPath();
        ctx.ellipse(0, 0, 10.2, 4.0, 0, 0, Math.PI * 2);
        ctx.strokeStyle = "#61dafb";
        ctx.lineWidth = 1.45;
        ctx.stroke();
        ctx.restore();
      };
      drawOrbit(0);
      drawOrbit(60);
      drawOrbit(120);
    },
    svgPaths: [
      { tag: "circle", attrs: { cx: 12, cy: 12, r: 2.1, fill: "#61dafb" } },
      { tag: "ellipse", attrs: { cx: 12, cy: 12, rx: 10.2, ry: 4, fill: "none", stroke: "#61dafb", strokeWidth: 1.45 } },
      {
        tag: "ellipse",
        attrs: {
          cx: 12,
          cy: 12,
          rx: 10.2,
          ry: 4,
          fill: "none",
          stroke: "#61dafb",
          strokeWidth: 1.45,
          transform: "rotate(60 12 12)",
        },
      },
      {
        tag: "ellipse",
        attrs: {
          cx: 12,
          cy: 12,
          rx: 10.2,
          ry: 4,
          fill: "none",
          stroke: "#61dafb",
          strokeWidth: 1.45,
          transform: "rotate(120 12 12)",
        },
      },
    ],
  },

  "Next.js": {
    id: "Next.js",
    accentHex: "#f8fafc",
    ringHex: "#93c5fd",
    glowRgba: "rgba(248, 250, 252, 0.24)",
    drawCanvas: (ctx) => {
      // High-contrast crisp Next.js disc + white N mark
      ctx.beginPath();
      ctx.arc(12, 12, 9.6, 0, Math.PI * 2);
      ctx.fillStyle = "#080d1a";
      ctx.fill();
      ctx.strokeStyle = "#f8fafc";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Left vertical pillar + fading diagonal stroke
      fillPath(ctx, "M8.3 16.5V7.7h1.6v8.8H8.3Z", "#f8fafc");
      const diagGrad = ctx.createLinearGradient(8.5, 7.8, 18.2, 19.6);
      diagGrad.addColorStop(0, "#ffffff");
      diagGrad.addColorStop(0.7, "#e2e8f0");
      diagGrad.addColorStop(1, "rgba(226, 232, 240, 0.12)");
      ctx.fillStyle = diagGrad;
      ctx.fill(new Path2D("M8.4 7.7h1.75l7.95 11.45-1.38.95L8.4 7.7Z"));

      // Right vertical bar gradient
      const rightGrad = ctx.createLinearGradient(15, 7.7, 15, 14.2);
      rightGrad.addColorStop(0, "#ffffff");
      rightGrad.addColorStop(1, "rgba(255, 255, 255, 0.12)");
      ctx.fillStyle = rightGrad;
      ctx.fill(new Path2D("M14.3 7.7h1.5v6.4h-1.5V7.7Z"));
    },
    svgPaths: [
      { tag: "circle", attrs: { cx: 12, cy: 12, r: 9.6, fill: "#080d1a", stroke: "#f8fafc", strokeWidth: 1.5 } },
      { tag: "path", attrs: { fill: "#ffffff", d: "M8.3 16.5V7.7h1.6l7.5 10.8-1.3.9-6.2-8.9v6H8.3Z" } },
      { tag: "rect", attrs: { x: 14.3, y: 7.7, width: 1.5, height: 6.1, fill: "#cbd5e1" } },
    ],
  },

  FastAPI: {
    id: "FastAPI",
    accentHex: "#05998b",
    ringHex: "#2dd4bf",
    glowRgba: "rgba(5, 153, 139, 0.36)",
    drawCanvas: (ctx) => {
      ctx.beginPath();
      ctx.arc(12, 12, 9.6, 0, Math.PI * 2);
      ctx.fillStyle = "#05998b";
      ctx.fill();
      fillPath(ctx, "M12.95 5.4 7.7 13.1h4.1l-.95 5.5 5.45-7.7h-4.1l.75-5.5Z", "#ffffff");
    },
    svgPaths: [
      { tag: "circle", attrs: { cx: 12, cy: 12, r: 9.6, fill: "#05998b" } },
      { tag: "path", attrs: { fill: "#ffffff", d: "M12.95 5.4 7.7 13.1h4.1l-.95 5.5 5.45-7.7h-4.1l.75-5.5Z" } },
    ],
  },

  "Node.js": {
    id: "Node.js",
    accentHex: "#68a063",
    ringHex: "#4ade80",
    glowRgba: "rgba(104, 160, 99, 0.34)",
    drawCanvas: (ctx) => {
      fillPath(ctx, "M12 2.4 20.3 7.2v9.6L12 21.6l-8.3-4.8V7.2L12 2.4Z", "#3c873a");
      strokePath(ctx, "M12 3.2 19.6 7.6v8.8L12 20.8l-7.6-4.4V7.6L12 3.2Z", "#83cd29", 1.0);
      ctx.fillStyle = "#ffffff";
      ctx.font = "800 8.5px system-ui, -apple-system, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("JS", 12, 12.6);
    },
    svgPaths: [
      { tag: "path", attrs: { fill: "#3c873a", stroke: "#83cd29", strokeWidth: 1, d: "M12 2.4 20.3 7.2v9.6L12 21.6l-8.3-4.8V7.2L12 2.4Z" } },
      {
        tag: "text",
        attrs: {
          x: 12,
          y: 14.8,
          textAnchor: "middle",
          fill: "#ffffff",
          fontSize: 8.2,
          fontWeight: 800,
          fontFamily: "system-ui, sans-serif",
        },
        text: "JS",
      },
    ],
  },

  "REST APIs": {
    id: "REST APIs",
    accentHex: "#38bdf8",
    ringHex: "#76d9ff",
    glowRgba: "rgba(56, 189, 248, 0.34)",
    drawCanvas: (ctx) => {
      strokePath(
        ctx,
        "M7 6.2c-1.8 0-1.8 1.6-1.8 3.6 0 1.2-1.2 2.2-1.2 2.2s1.2 1 1.2 2.2c0 2 0 3.6 1.8 3.6",
        "#e2e8f0",
        1.7
      );
      strokePath(
        ctx,
        "M17 6.2c1.8 0 1.8 1.6 1.8 3.6 0 1.2 1.2 2.2 1.2 2.2s-1.2 1-1.2 2.2c0 2 0 3.6-1.8 3.6",
        "#e2e8f0",
        1.7
      );
      strokePath(ctx, "M8.8 12h6.4", "#38bdf8", 1.6);
      fillPath(ctx, "M9.3 10.6a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 1 0 0-2.8", "#38bdf8");
      fillPath(ctx, "M14.7 10.6a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 1 0 0-2.8", "#76d9ff");
    },
    svgPaths: [
      {
        tag: "path",
        attrs: {
          fill: "none",
          stroke: "#e2e8f0",
          strokeWidth: 1.7,
          strokeLinecap: "round",
          d: "M7 6.2c-1.8 0-1.8 1.6-1.8 3.6 0 1.2-1.2 2.2-1.2 2.2s1.2 1 1.2 2.2c0 2 0 3.6 1.8 3.6M17 6.2c1.8 0 1.8 1.6 1.8 3.6 0 1.2 1.2 2.2 1.2 2.2s-1.2 1-1.2 2.2c0 2 0 3.6-1.8 3.6",
        },
      },
      { tag: "path", attrs: { fill: "none", stroke: "#38bdf8", strokeWidth: 1.6, d: "M8.8 12h6.4" } },
      { tag: "circle", attrs: { cx: 9.3, cy: 12, r: 1.4, fill: "#38bdf8" } },
      { tag: "circle", attrs: { cx: 14.7, cy: 12, r: 1.4, fill: "#76d9ff" } },
    ],
  },

  PostgreSQL: {
    id: "PostgreSQL",
    accentHex: "#699eca",
    ringHex: "#818cf8",
    glowRgba: "rgba(51, 103, 145, 0.36)",
    drawCanvas: (ctx) => {
      // Classic Slonik elephant silhouette in PostgreSQL steel-blue & crisp tusk contours
      fillPath(
        ctx,
        "M16.2 4.3c-1.5 0-2.7.75-3.45 1.8-.8-.25-1.7-.25-2.55 0C9.45 5.05 8.25 4.3 6.8 4.3c-2.3 0-3.8 2.25-3.8 5.25 0 2.55 1.2 4.55 2.9 5.3.25 1.8 1.15 3.15 2.4 3.45v2.05c0 .75.6 1.35 1.35 1.35h.55c.75 0 1.35-.6 1.35-1.35v-1.7c.25.04.5.05.75.05.3 0 .58-.02.85-.06v1.7c0 .75.6 1.35 1.35 1.35h.55c.75 0 1.35-.6 1.35-1.35V18.3c1.2-.35 2.05-1.65 2.3-3.45 1.7-.75 2.9-2.75 2.9-5.3 0-3-1.5-5.25-3.8-5.25Z",
        "#336791"
      );
      strokePath(
        ctx,
        "M16.2 4.3c-1.5 0-2.7.75-3.45 1.8-.8-.25-1.7-.25-2.55 0C9.45 5.05 8.25 4.3 6.8 4.3c-2.3 0-3.8 2.25-3.8 5.25 0 2.55 1.2 4.55 2.9 5.3.25 1.8 1.15 3.15 2.4 3.45v2.05c0 .75.6 1.35 1.35 1.35h.55c.75 0 1.35-.6 1.35-1.35v-1.7c.25.04.5.05.75.05.3 0 .58-.02.85-.06v1.7c0 .75.6 1.35 1.35 1.35h.55c.75 0 1.35-.6 1.35-1.35V18.3c1.2-.35 2.05-1.65 2.3-3.45 1.7-.75 2.9-2.75 2.9-5.3 0-3-1.5-5.25-3.8-5.25Z",
        "#93c5fd",
        1.1
      );
      // Trunk + tusks + eyes
      strokePath(ctx, "M11.6 12.2v5.1c0 1.4.8 2.4 1.8 2.4", "#e2e8f0", 1.35);
      fillPath(ctx, "M8.8 8.8a.85.85 0 1 0 0 1.7.85.85 0 1 0 0-1.7", "#ffffff");
      fillPath(ctx, "M14.3 8.8a.85.85 0 1 0 0 1.7.85.85 0 1 0 0-1.7", "#ffffff");
    },
    svgPaths: [
      {
        tag: "path",
        attrs: {
          fill: "#336791",
          stroke: "#93c5fd",
          strokeWidth: 1.1,
          d: "M16.2 4.3c-1.5 0-2.7.75-3.45 1.8-.8-.25-1.7-.25-2.55 0C9.45 5.05 8.25 4.3 6.8 4.3c-2.3 0-3.8 2.25-3.8 5.25 0 2.55 1.2 4.55 2.9 5.3.25 1.8 1.15 3.15 2.4 3.45v2.05c0 .75.6 1.35 1.35 1.35h.55c.75 0 1.35-.6 1.35-1.35v-1.7c.25.04.5.05.75.05.3 0 .58-.02.85-.06v1.7c0 .75.6 1.35 1.35 1.35h.55c.75 0 1.35-.6 1.35-1.35V18.3c1.2-.35 2.05-1.65 2.3-3.45 1.7-.75 2.9-2.75 2.9-5.3 0-3-1.5-5.25-3.8-5.25Z",
        },
      },
      { tag: "path", attrs: { fill: "none", stroke: "#e2e8f0", strokeWidth: 1.35, strokeLinecap: "round", d: "M11.6 12.2v5.1c0 1.4.8 2.4 1.8 2.4" } },
      { tag: "circle", attrs: { cx: 8.8, cy: 9.65, r: 0.85, fill: "#ffffff" } },
      { tag: "circle", attrs: { cx: 14.3, cy: 9.65, r: 0.85, fill: "#ffffff" } },
    ],
  },

  MySQL: {
    id: "MySQL",
    accentHex: "#0096c7",
    ringHex: "#f59e0b",
    glowRgba: "rgba(0, 117, 143, 0.34)",
    drawCanvas: (ctx) => {
      // Dolphin silhouette arc + warm amber fin accent
      fillPath(
        ctx,
        "M4.2 15.8c.9-5.7 5-9.7 10.6-10.1 2.7-.2 4.7 1.2 4.7 3.2 0 1.6-1.4 2.5-2.8 2.8-1.6.4-2.8 1.5-2.5 3.9l-1.9-.6c-.1-2.1 1-3.8 2.8-4.4 1.1-.4 2-.9 2-1.7 0-.9-.9-1.5-2.2-1.4-4 .3-7.1 3.3-8 7.8l-2.7.5Z",
        "#0ea5e9"
      );
      fillPath(ctx, "M13.3 5.7 15.5 3.6l.5 2.3-2.7-.2Z", "#f59e0b");
      fillPath(ctx, "M16.1 7.3a.75.75 0 1 0 0 1.5.75.75 0 1 0 0-1.5", "#ffffff");
      strokePath(ctx, "M5 18.7h14", "#f59e0b", 1.6);
    },
    svgPaths: [
      {
        tag: "path",
        attrs: {
          fill: "#0ea5e9",
          d: "M4.2 15.8c.9-5.7 5-9.7 10.6-10.1 2.7-.2 4.7 1.2 4.7 3.2 0 1.6-1.4 2.5-2.8 2.8-1.6.4-2.8 1.5-2.5 3.9l-1.9-.6c-.1-2.1 1-3.8 2.8-4.4 1.1-.4 2-.9 2-1.7 0-.9-.9-1.5-2.2-1.4-4 .3-7.1 3.3-8 7.8l-2.7.5Z",
        },
      },
      { tag: "path", attrs: { fill: "#f59e0b", d: "M13.3 5.7 15.5 3.6l.5 2.3-2.7-.2Z" } },
      { tag: "circle", attrs: { cx: 16.1, cy: 8.05, r: 0.75, fill: "#ffffff" } },
      { tag: "path", attrs: { fill: "none", stroke: "#f59e0b", strokeWidth: 1.6, strokeLinecap: "round", d: "M5 18.7h14" } },
    ],
  },

  MongoDB: {
    id: "MongoDB",
    accentHex: "#47a248",
    ringHex: "#4ade80",
    glowRgba: "rgba(71, 162, 72, 0.36)",
    drawCanvas: (ctx) => {
      // Split two-tone emerald leaf + light stem
      fillPath(ctx, "M12 2.5S6.7 7.7 6.7 13.1c0 3.7 2.4 6.2 5.3 7.1V2.5Z", "#589636");
      fillPath(ctx, "M12 2.5s5.3 5.2 5.3 10.6c0 3.7-2.4 6.2-5.3 7.1V2.5Z", "#47a248");
      strokePath(ctx, "M12 6.8v15.2", "#d9f99d", 1.3);
    },
    svgPaths: [
      { tag: "path", attrs: { fill: "#589636", d: "M12 2.5S6.7 7.7 6.7 13.1c0 3.7 2.4 6.2 5.3 7.1V2.5Z" } },
      { tag: "path", attrs: { fill: "#47a248", d: "M12 2.5s5.3 5.2 5.3 10.6c0 3.7-2.4 6.2-5.3 7.1V2.5Z" } },
      { tag: "path", attrs: { fill: "none", stroke: "#d9f99d", strokeWidth: 1.3, strokeLinecap: "round", d: "M12 6.8v15.2" } },
    ],
  },

  AWS: {
    id: "AWS",
    accentHex: "#ff9900",
    ringHex: "#fbbf24",
    glowRgba: "rgba(255, 153, 0, 0.34)",
    rotateBacking: true,
    drawCanvas: (ctx) => {
      ctx.fillStyle = "#ffffff";
      ctx.font = "800 8.8px system-ui, -apple-system, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("aws", 12, 9.6);
      strokePath(ctx, "M5.2 14.8c4.1 3.1 9.5 3.1 13.6 0", "#ff9900", 1.9);
      fillPath(ctx, "M17.2 13.7 20 14.1l-1 2.9-.8-1.4-1-.4Z", "#ff9900");
    },
    svgPaths: [
      {
        tag: "text",
        attrs: {
          x: 12,
          y: 12,
          textAnchor: "middle",
          fill: "#ffffff",
          fontSize: 8.6,
          fontWeight: 800,
          fontFamily: "system-ui, sans-serif",
        },
        text: "aws",
      },
      { tag: "path", attrs: { fill: "none", stroke: "#ff9900", strokeWidth: 1.9, strokeLinecap: "round", d: "M5.2 14.8c4.1 3.1 9.5 3.1 13.6 0" } },
      { tag: "path", attrs: { fill: "#ff9900", d: "M17.2 13.7 20 14.1l-1 2.9-.8-1.4-1-.4Z" } },
    ],
  },

  Git: {
    id: "Git",
    accentHex: "#f05032",
    ringHex: "#fb7185",
    glowRgba: "rgba(240, 80, 50, 0.34)",
    drawCanvas: (ctx) => {
      ctx.save();
      ctx.translate(12, 12);
      ctx.rotate(Math.PI / 4);
      drawRoundedRect(ctx, -7.2, -7.2, 14.4, 14.4, 2.2, "#f05032");
      ctx.restore();
      strokePath(ctx, "M12 7.2v9.6M12 10.6l3.4 3.4", "#ffffff", 1.45);
      fillPath(ctx, "M12 5.7a1.55 1.55 0 1 0 0 3.1 1.55 1.55 0 1 0 0-3.1", "#ffffff");
      fillPath(ctx, "M12 15.2a1.55 1.55 0 1 0 0 3.1 1.55 1.55 0 1 0 0-3.1", "#ffffff");
      fillPath(ctx, "M15.4 12.4a1.55 1.55 0 1 0 0 3.1 1.55 1.55 0 1 0 0-3.1", "#ffffff");
    },
    svgPaths: [
      { tag: "rect", attrs: { x: 4.8, y: 4.8, width: 14.4, height: 14.4, rx: 2.2, fill: "#f05032", transform: "rotate(45 12 12)" } },
      { tag: "path", attrs: { fill: "none", stroke: "#ffffff", strokeWidth: 1.45, d: "M12 7.2v9.6M12 10.6l3.4 3.4" } },
      { tag: "circle", attrs: { cx: 12, cy: 7.25, r: 1.55, fill: "#ffffff" } },
      { tag: "circle", attrs: { cx: 12, cy: 16.75, r: 1.55, fill: "#ffffff" } },
      { tag: "circle", attrs: { cx: 15.4, cy: 13.95, r: 1.55, fill: "#ffffff" } },
    ],
  },

  GitHub: {
    id: "GitHub",
    accentHex: "#f8fafc",
    ringHex: "#cbd5e1",
    glowRgba: "rgba(248, 250, 252, 0.28)",
    drawCanvas: (ctx) => {
      fillPath(
        ctx,
        "M12 2.4C6.7 2.4 2.4 6.7 2.4 12c0 4.24 2.75 7.84 6.56 9.11.48.09.66-.21.66-.46v-1.6c-2.67.58-3.23-1.29-3.23-1.29-.44-1.11-1.07-1.4-1.07-1.4-.87-.6.07-.59.07-.59.96.07 1.47.99 1.47.99.86 1.47 2.25 1.05 2.8.8.09-.62.34-1.05.61-1.29-2.13-.24-4.37-1.07-4.37-4.74 0-1.05.37-1.9.99-2.57-.1-.24-.43-1.22.09-2.54 0 0 .81-.26 2.64.98a9.2 9.2 0 0 1 4.8 0c1.83-1.24 2.64-.98 2.64-.98.52 1.32.19 2.3.09 2.54.62.67.99 1.52.99 2.57 0 3.68-2.25 4.49-4.39 4.73.35.3.66.89.66 1.79v2.66c0 .26.18.56.67.46C18.85 19.84 21.6 16.24 21.6 12c0-5.3-4.3-9.6-9.6-9.6Z",
        "#f8fafc"
      );
    },
    svgPaths: [
      {
        tag: "path",
        attrs: {
          fill: "#f8fafc",
          d: "M12 2.4C6.7 2.4 2.4 6.7 2.4 12c0 4.24 2.75 7.84 6.56 9.11.48.09.66-.21.66-.46v-1.6c-2.67.58-3.23-1.29-3.23-1.29-.44-1.11-1.07-1.4-1.07-1.4-.87-.6.07-.59.07-.59.96.07 1.47.99 1.47.99.86 1.47 2.25 1.05 2.8.8.09-.62.34-1.05.61-1.29-2.13-.24-4.37-1.07-4.37-4.74 0-1.05.37-1.9.99-2.57-.1-.24-.43-1.22.09-2.54 0 0 .81-.26 2.64.98a9.2 9.2 0 0 1 4.8 0c1.83-1.24 2.64-.98 2.64-.98.52 1.32.19 2.3.09 2.54.62.67.99 1.52.99 2.57 0 3.68-2.25 4.49-4.39 4.73.35.3.66.89.66 1.79v2.66c0 .26.18.56.67.46C18.85 19.84 21.6 16.24 21.6 12c0-5.3-4.3-9.6-9.6-9.6Z",
        },
      },
    ],
  },

  "VS Code": {
    id: "VS Code",
    accentHex: "#007acc",
    ringHex: "#38bdf8",
    glowRgba: "rgba(0, 122, 204, 0.36)",
    drawCanvas: (ctx) => {
      fillPath(ctx, "M16.2 3.1 20.4 5v14l-4.2 1.9V3.1Z", "#0284c7");
      fillPath(ctx, "M16.2 3.1 4.2 14.3 6 16.1l10.2-8.2V3.1Z", "#38bdf8");
      fillPath(ctx, "M16.2 20.9 4.2 9.7 6 7.9l10.2 8.2v4.8Z", "#007acc");
    },
    svgPaths: [
      { tag: "path", attrs: { fill: "#0284c7", d: "M16.2 3.1 20.4 5v14l-4.2 1.9V3.1Z" } },
      { tag: "path", attrs: { fill: "#38bdf8", d: "M16.2 3.1 4.2 14.3 6 16.1l10.2-8.2V3.1Z" } },
      { tag: "path", attrs: { fill: "#007acc", d: "M16.2 20.9 4.2 9.7 6 7.9l10.2 8.2v4.8Z" } },
    ],
  },

  Postman: {
    id: "Postman",
    accentHex: "#ff6c37",
    ringHex: "#fb923c",
    glowRgba: "rgba(255, 108, 55, 0.36)",
    drawCanvas: (ctx) => {
      ctx.beginPath();
      ctx.arc(12, 12, 9.6, 0, Math.PI * 2);
      ctx.fillStyle = "#ff6c37";
      ctx.fill();
      strokePath(ctx, "M7.6 15.2 16.8 6.8M8.8 11.4l3.8 3.8", "#ffffff", 1.5);
      fillPath(ctx, "M13.5 9.2l4.1-3.3-1.4 5.1-2.7-1.8Z", "#ffffff");
      fillPath(ctx, "M7.8 14.1a2 2 0 1 0 0 4 2 2 0 1 0 0-4", "#ffffff");
    },
    svgPaths: [
      { tag: "circle", attrs: { cx: 12, cy: 12, r: 9.6, fill: "#ff6c37" } },
      { tag: "path", attrs: { fill: "none", stroke: "#ffffff", strokeWidth: 1.5, strokeLinecap: "round", d: "M7.6 15.2 16.8 6.8M8.8 11.4l3.8 3.8" } },
      { tag: "path", attrs: { fill: "#ffffff", d: "M13.5 9.2l4.1-3.3-1.4 5.1-2.7-1.8Z" } },
      { tag: "circle", attrs: { cx: 7.8, cy: 16.1, r: 1.9, fill: "#ffffff" } },
    ],
  },
};

export function getTechBrandSpec(name: string, iconKey?: string): TechBrandSpec {
  if (iconKey && iconKey !== "GenericCode" && TECH_BRAND_SPECS[iconKey]) {
    return TECH_BRAND_SPECS[iconKey];
  }
  if (iconKey !== "GenericCode") {
    if (TECH_BRAND_SPECS[name]) return TECH_BRAND_SPECS[name];
    const lower = name.toLowerCase();
    const match = Object.values(TECH_BRAND_SPECS).find((spec) =>
      lower.includes(spec.id.toLowerCase())
    );
    if (match) return match;
  }

  return {
    id: name,
    accentHex: "#38bdf8",
    ringHex: "#93c5fd",
    glowRgba: "rgba(56, 189, 248, 0.34)",
    drawCanvas: (ctx) => {
      strokePath(ctx, "M8.8 7.5 4.2 12l4.6 4.5M15.2 7.5 19.8 12l-4.6 4.5M13.4 6l-2.8 12", "#7dd3fc", 1.8);
    },
    svgPaths: [
      {
        tag: "path",
        attrs: {
          fill: "none",
          stroke: "#7dd3fc",
          strokeWidth: 1.8,
          strokeLinecap: "round",
          strokeLinejoin: "round",
          d: "M8.8 7.5 4.2 12l4.6 4.5M15.2 7.5 19.8 12l-4.6 4.5M13.4 6l-2.8 12",
        },
      },
    ],
  };
}
