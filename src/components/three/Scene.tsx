"use client";

import React, { useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useReducedMotion } from "motion/react";
import * as THREE from "three";
import HeroDimensionalStage from "./HeroDimensionalStage";
import AySignatureMonogram from "./AySignatureMonogram";
import TechArsenalNetwork from "./TechArsenalNetwork";
import type { PublicCmsSkillCategory } from "@/lib/public-cms-types";
import {
  arsenalRuntime,
  buildDynamicArsenalGraph,
  evaluateArsenalCamera,
} from "./arsenalNetworkData";

export interface FlowSceneState {
  progress: number; // Master normalized scroll progress 0.0 -> 1.0
  chapter: number; // Continuous section index 0.0 -> 5.0
  revision: number; // Monotonic counter bumped by ScrollTrigger
  pointerX: number; // Normalized viewport X (0..1)
  pointerY: number; // Normalized viewport Y (0..1)
  pointerActive: boolean; // True only on desktop fine-pointer hover
}

export function createInitialFlowState(): FlowSceneState {
  return {
    progress: 0,
    chapter: 0,
    revision: 0,
    pointerX: 0.5,
    pointerY: 0.4,
    pointerActive: false,
  };
}

export interface AtmosphereProfile {
  chapter: number;
  weights: {
    hero: number;
    about: number;
    skills: number;
    projects: number;
    experience: number;
    footer: number;
  };
  auroraIntensity: number; // Layer A volumetric flowing aurora presence
  networkIntensity: number; // Layer B interconnected constellation density
  pathwayIntensity: number; // Layer C/D technical grid subdivisions & data pulses
  depthLayering: number; // Projects layered trails & twin lateral atmospheric rim
  verticalMeridian: number; // Experience vertical illuminated spine & progressive nodes
  gridIntensity: number; // Layer C perspective digital grid visibility & tilt
  trailSpeed: number; // Layer D trail propagation speed (tapers smoothly in Footer)
  footerSettle: number; // Smooth quiet settle into minimal Footer glow
  activityLevel: number; // Overall system kinetic intensity
  pastHero: number; // Smooth 0 -> 1 ramp once leaving Hero so lower grid flares ease behind text
  readCorridor: {
    x: number;
    y: number;
    rx: number;
    ry: number;
    strength: number;
  };
}

function clamp(v: number, min: number, max: number): number {
  return v <= min ? min : v >= max ? max : v;
}

function clamp01(v: number): number {
  return clamp(v, 0, 1);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 === edge0) return x >= edge1 ? 1 : 0;
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function chapterBell(chapter: number, center: number, radius: number): number {
  const dist = Math.abs(chapter - center);
  if (dist >= radius) return 0;
  const u = 1 - dist / radius;
  return u * u * (3 - 2 * u);
}

/**
 * Computes continuous, smooth overlapping visual weights across all 6 portfolio chapters:
 *   0.0 Hero -> 1.0 About -> 2.0 Skills -> 3.0 Projects -> 4.0 Experience -> 5.0 Footer
 */
export function evaluateAtmosphereProfile(rawChapter: number): AtmosphereProfile {
  const c = clamp(rawChapter, 0, 5);

  const hero = c <= 0 ? 1 : chapterBell(c, 0, 1.18);
  const about = chapterBell(c, 1, 1.18);
  const skills = chapterBell(c, 2, 1.18);
  const projects = chapterBell(c, 3, 1.18);
  const experience = chapterBell(c, 4, 1.18);
  const footer = c >= 5 ? 1 : chapterBell(c, 5, 1.12);

  const auroraIntensity = clamp01(
    hero * 0.86 +
    about * 0.44 +
    skills * 0.24 +
    projects * 0.44 +
    experience * 0.36 +
    footer * 0.3
  );

  const networkIntensity = clamp01(
    hero * 0.28 +
    about * 0.4 +
    skills * 0.24 +
    projects * 0.28 +
    experience * 0.24 +
    footer * 0.1
  );

  const pathwayIntensity = clamp01(
    hero * 0.14 +
    about * 0.26 +
    skills * 0.22 +
    projects * 0.3 +
    experience * 0.22 +
    footer * 0.06
  );

  const depthLayering = clamp01(
    hero * 0.22 +
    about * 0.24 +
    skills * 0.24 +
    projects * 0.58 +
    experience * 0.28 +
    footer * 0.14
  );

  const verticalMeridian = clamp01(
    chapterBell(c, 4.0, 0.68) * 1.0
  );

  const gridIntensity = clamp01(
    hero * 0.48 +
    about * 0.24 +
    skills * 0.20 +
    projects * 0.26 +
    experience * 0.22 +
    footer * 0.15
  );

  const footerSettle = smoothstep(4.2, 5.0, c);
  const pastHero = smoothstep(0.25, 0.95, c);

  const trailSpeed = clamp01(
    hero * 0.56 +
    about * 0.62 +
    skills * 0.52 +
    projects * 0.72 +
    experience * 0.62 +
    footer * 0.18
  );

  const activityLevel = clamp01(
    hero * 0.62 +
    about * 0.48 +
    skills * 0.36 +
    projects * 0.5 +
    experience * 0.44 +
    footer * 0.22
  );

  const wSum = Math.max(0.001, hero + about + skills + projects + experience + footer);
  const readCorridor = {
    x: (hero * -0.44 + about * 0.0 + skills * 0.0 + projects * -0.04 + experience * 0.0 + footer * -0.06) / wSum,
    y: (hero * 0.04 + about * 0.02 + skills * 0.04 + projects * -0.05 + experience * 0.0 + footer * -0.04) / wSum,
    rx: (hero * 0.5 + about * 0.74 + skills * 0.88 + projects * 0.74 + experience * 0.74 + footer * 0.68) / wSum,
    ry: (hero * 0.56 + about * 0.68 + skills * 0.78 + projects * 0.68 + experience * 0.68 + footer * 0.66) / wSum,
    strength: (hero * 0.64 + about * 0.76 + skills * 0.84 + projects * 0.72 + experience * 0.74 + footer * 0.7) / wSum,
  };

  return {
    chapter: c,
    weights: {
      hero,
      about,
      skills,
      projects,
      experience,
      footer,
    },
    auroraIntensity,
    networkIntensity,
    pathwayIntensity,
    depthLayering,
    verticalMeridian,
    gridIntensity,
    trailSpeed,
    footerSettle,
    activityLevel,
    pastHero,
    readCorridor,
  };
}

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

interface SmoothedRuntime {
  chapter: number;
  progress: number;
  pointerX: number; // -1 .. +1
  pointerY: number; // -1 .. +1
  pointerGlow: number; // 0 .. 1
  simTime: number;
  trailClock: number;
  profile: AtmosphereProfile;
}

/* =========================================================
   LAYER A — ANIMATED VOLUMETRIC AURORA SHADER CURTAINS
   ========================================================= */

const AURORA_VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float uScroll;
  uniform float uSpeed;
  varying vec2 vUv;
  varying float vElevation;

  void main() {
    vUv = uv;
    vec3 pos = position;
    float wave1 = sin(pos.x * 0.22 + uTime * 0.34 * uSpeed + uScroll * 2.4) * 0.65;
    float wave2 = cos(pos.y * 0.28 - uTime * 0.24 * uSpeed + pos.x * 0.12) * 0.45;
    pos.z += wave1 + wave2;
    pos.y += sin(pos.x * 0.14 + uTime * 0.21 * uSpeed) * 0.35;
    vElevation = wave1 + wave2;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

const AURORA_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uScroll;
  uniform float uIntensity;
  uniform float uSpeed;
  uniform float uFooterSettle;
  uniform float uLayerOffset;
  uniform vec2 uPointer;
  varying vec2 vUv;
  varying float vElevation;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float amp = 0.5;
    mat2 rot = mat2(0.82, -0.57, 0.57, 0.82);
    for (int i = 0; i < 4; i++) {
      v += amp * noise(p);
      p = rot * p * 2.02 + vec2(1.7, 9.2);
      amp *= 0.5;
    }
    return v;
  }

  void main() {
    float t = uTime * 0.14 * uSpeed + uLayerOffset;
    vec2 uv = vUv;

    // Domain-warped volumetric curtain coordinates
    vec2 p = vec2(uv.x * 3.1 - uScroll * 0.55, uv.y * 2.1 + uLayerOffset * 0.4);
    float warpA = fbm(p + vec2(t * 0.7, -t * 0.35));
    float warpB = fbm(p * 1.45 + vec2(warpA * 1.35 - t * 0.45, t * 0.55));
    float ribbon = smoothstep(0.32, 0.84, warpB);

    // Striated curtain rays sweeping upward and diagonally
    float rays = 0.55 + 0.45 * sin(uv.x * 16.0 + warpA * 5.2 - t * 2.0);
    float curtainMask = smoothstep(0.06, 0.48, uv.y) * (1.0 - smoothstep(0.32, 0.98, uv.y));

    // Preserve a controlled center typography zone while blooming gently toward flanks/top
    float dx = (uv.x - 0.5) * 1.35;
    float dy = (uv.y - 0.52) * 1.15;
    float centerDist = length(vec2(dx, dy));
    float centerSoften = mix(0.32, 1.0, smoothstep(0.08, 0.62, centerDist));

    // Edge vignette fade so mesh edges are invisible
    float edgeFade =
      smoothstep(0.0, 0.18, uv.x) *
      (1.0 - smoothstep(0.82, 1.0, uv.x)) *
      smoothstep(0.0, 0.18, uv.y) *
      (1.0 - smoothstep(0.82, 1.0, uv.y));

    vec3 deepIndigo = vec3(0.24, 0.18, 0.64);
    vec3 electricBlue = vec3(0.14, 0.48, 0.98);
    vec3 pureCyan = vec3(0.28, 0.86, 1.0);

    vec3 col = mix(deepIndigo, electricBlue, smoothstep(0.25, 0.72, warpA));
    col = mix(col, pureCyan, smoothstep(0.56, 0.92, ribbon * rays));

    // Subtle cursor warmth bias
    vec2 cursorUv = uPointer * 0.5 + 0.5;
    float cDist = distance(uv, cursorUv);
    col += pureCyan * (0.14 * (1.0 - smoothstep(0.0, 0.38, cDist)));

    float elevateBoost = clamp(0.85 + vElevation * 0.18, 0.65, 1.15);
    float alpha = ribbon * rays * curtainMask * edgeFade * centerSoften * elevateBoost;
    alpha *= uIntensity * mix(0.42, 0.19, uFooterSettle);

    gl_FragColor = vec4(col * (0.9 + 0.35 * ribbon), clamp(alpha, 0.0, 0.55));
  }
`;

function AuroraField({
  runtimeRef,
}: {
  runtimeRef: React.MutableRefObject<SmoothedRuntime>;
}) {
  const matFarRef = useRef<THREE.ShaderMaterial>(null);
  const matNearRef = useRef<THREE.ShaderMaterial>(null);

  const farUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uScroll: { value: 0 },
      uIntensity: { value: 0.9 },
      uSpeed: { value: 0.85 },
      uFooterSettle: { value: 0 },
      uLayerOffset: { value: 0.0 },
      uPointer: { value: new THREE.Vector2(0, 0) },
    }),
    []
  );

  const nearUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uScroll: { value: 0 },
      uIntensity: { value: 0.75 },
      uSpeed: { value: 1.28 },
      uFooterSettle: { value: 0 },
      uLayerOffset: { value: 4.7 },
      uPointer: { value: new THREE.Vector2(0, 0) },
    }),
    []
  );

  useFrame(() => {
    const rt = runtimeRef.current;
    const prof = rt.profile;

    if (matFarRef.current) {
      matFarRef.current.uniforms.uTime.value = rt.simTime;
      matFarRef.current.uniforms.uScroll.value = rt.progress;
      matFarRef.current.uniforms.uIntensity.value = prof.auroraIntensity;
      matFarRef.current.uniforms.uFooterSettle.value = prof.footerSettle;
      matFarRef.current.uniforms.uPointer.value.set(rt.pointerX, rt.pointerY);
    }
    if (matNearRef.current) {
      matNearRef.current.uniforms.uTime.value = rt.simTime;
      matNearRef.current.uniforms.uScroll.value = rt.progress;
      matNearRef.current.uniforms.uIntensity.value =
        prof.auroraIntensity * (0.72 + prof.depthLayering * 0.28);
      matNearRef.current.uniforms.uFooterSettle.value = prof.footerSettle;
      matNearRef.current.uniforms.uPointer.value.set(rt.pointerX, rt.pointerY);
    }
  });

  return (
    <group>
      <mesh position={[0, 1.4, -14.5]} rotation={[-0.08, 0, -0.06]}>
        <planeGeometry args={[40, 22, 64, 32]} />
        <shaderMaterial
          ref={matFarRef}
          vertexShader={AURORA_VERTEX}
          fragmentShader={AURORA_FRAGMENT}
          uniforms={farUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
      <mesh position={[0.4, 0.5, -10.2]} rotation={[0.06, 0, 0.08]}>
        <planeGeometry args={[36, 18, 56, 28]} />
        <shaderMaterial
          ref={matNearRef}
          vertexShader={AURORA_VERTEX}
          fragmentShader={AURORA_FRAGMENT}
          uniforms={nearUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
    </group>
  );
}

/* =========================================================
   LAYER B — MULTI-DEPTH PARTICLE UNIVERSE & CONSTELLATION
   ========================================================= */

const PARTICLE_VERTEX = /* glsl */ `
  attribute float aSize;
  attribute float aDepth;
  attribute float aSeed;
  attribute float aTone;
  attribute vec3 aTarget;

  uniform float uTime;
  uniform float uScroll;
  uniform float uPixelRatio;
  uniform float uStructure;
  uniform float uActivity;
  uniform vec2 uPointerWorld;
  uniform float uPointerStrength;
  uniform vec4 uReadCorridor;
  uniform float uReadStrength;

  varying float vTone;
  varying float vAlpha;
  varying float vBoost;

  void main() {
    // Smooth structural interpolation (Hero free cloud -> About/Skills structured coordinates)
    vec3 basePos = mix(position, aTarget, uStructure * 0.58);

    // Multi-depth organic orbital drift
    float speed = 0.24 + aDepth * 0.52;
    float ph = aSeed * 6.28318;
    basePos.x += sin(uTime * speed + ph) * (0.28 * (1.0 - uStructure * 0.45));
    basePos.y += cos(uTime * speed * 0.85 + ph * 1.3) * (0.24 * (1.0 - uStructure * 0.45));
    basePos.z += sin(uTime * speed * 0.6 + ph * 0.7) * 0.22;

    // Gentle vertical scroll parallax per depth
    basePos.y += (uScroll - 0.5) * (1.6 + aDepth * 2.2);

    // Smooth cursor proximity response (gentle orbital swirl + subtle halo flare)
    vec2 toCursor = basePos.xy - uPointerWorld;
    float dist = length(toCursor);
    float influence = (1.0 - smoothstep(0.0, 2.6, dist)) * uPointerStrength;
    if (dist > 0.001) {
      vec2 radial = toCursor / dist;
      vec2 tangent = vec2(-radial.y, radial.x);
      basePos.xy += (radial * 0.24 + tangent * 0.16) * influence;
    }

    vec4 mvPosition = modelViewMatrix * vec4(basePos, 1.0);
    vec4 clipPos = projectionMatrix * mvPosition;
    gl_Position = clipPos;

    float sizeScale = aSize * (1.0 + influence * 0.75) * (18.0 / max(2.2, -mvPosition.z));
    gl_PointSize = clamp(sizeScale * uPixelRatio, 1.5, 19.0);

    // Reading-corridor attenuation in normalized screen space so text stays crisp
    vec2 ndc = clipPos.xy / max(0.001, clipPos.w);
    vec2 corrDelta = (ndc - uReadCorridor.xy) / max(vec2(0.08), uReadCorridor.zw);
    float corridorDist = length(corrDelta);
    float centerCalm = mix(1.0 - uReadStrength * 0.84, 1.0, smoothstep(0.26, 1.15, corridorDist));

    vTone = aTone;
    vBoost = influence;
    vAlpha = clamp((0.2 + 0.44 * aDepth) * uActivity * centerCalm + influence * 0.22, 0.04, 0.68);
  }
`;

const PARTICLE_FRAGMENT = /* glsl */ `
  varying float vTone;
  varying float vAlpha;
  varying float vBoost;

  void main() {
    vec2 c = gl_PointCoord - vec2(0.5);
    float d = length(c);
    if (d > 0.5) discard;

    float core = 1.0 - smoothstep(0.0, 0.24, d);
    float halo = pow(clamp(1.0 - d * 2.0, 0.0, 1.0), 2.4);

    vec3 cyan = vec3(0.42, 0.90, 1.0);
    vec3 blue = vec3(0.28, 0.56, 1.0);
    vec3 indigo = vec3(0.52, 0.42, 0.96);

    vec3 baseCol = vTone < 0.34 ? cyan : (vTone < 0.72 ? blue : indigo);
    vec3 finalCol = mix(baseCol, vec3(0.86, 0.96, 1.0), core * 0.45 + vBoost * 0.35);
    finalCol *= (1.0 + core * 0.18 + vBoost * 0.24);

    float alpha = (core * 0.82 + halo * 0.44) * vAlpha;
    gl_FragColor = vec4(finalCol, alpha);
  }
`;

const NETWORK_LINE_VERTEX = /* glsl */ `
  attribute float aEdgeAlpha;
  attribute float aEdgePulse;
  uniform float uTime;
  uniform float uPathway;
  varying float vAlpha;
  varying float vPulse;
  varying vec4 vClipPos;

  void main() {
    vAlpha = aEdgeAlpha;
    // Travelling signal pulse along active edges (strongest in Skills)
    vPulse = sin(aEdgePulse * 12.0 - uTime * 4.2) * 0.5 + 0.5;
    vPulse = pow(vPulse, 4.0) * uPathway;
    vClipPos = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = vClipPos;
  }
`;

const NETWORK_LINE_FRAGMENT = /* glsl */ `
  uniform float uNetwork;
  uniform float uFooterSettle;
  uniform vec4 uReadCorridor;
  uniform float uReadStrength;
  varying float vAlpha;
  varying float vPulse;
  varying vec4 vClipPos;

  void main() {
    vec2 ndc = vClipPos.xy / max(0.001, vClipPos.w);
    float cDist = length((ndc - uReadCorridor.xy) / max(vec2(0.08), uReadCorridor.zw));
    float corridorCalm = mix(1.0 - uReadStrength * 0.74, 1.0, smoothstep(0.28, 1.18, cDist));

    vec3 baseCol = vec3(0.22, 0.58, 0.96);
    vec3 pulseCol = vec3(0.60, 0.92, 1.0) * 1.15;
    vec3 col = mix(baseCol, pulseCol, vPulse * 0.72);
    float alpha = vAlpha * (0.09 + uNetwork * 0.28) * (1.0 - uFooterSettle * 0.78) * corridorCalm;
    gl_FragColor = vec4(col, clamp(alpha + vPulse * 0.07 * corridorCalm, 0.0, 0.24));
  }
`;

const MAX_NETWORK_EDGES = 360;

function ParticleUniverse({
  isMobile,
  runtimeRef,
}: {
  isMobile: boolean;
  runtimeRef: React.MutableRefObject<SmoothedRuntime>;
}) {
  const { gl } = useThree();
  const pointsMatRef = useRef<THREE.ShaderMaterial>(null);
  const lineMatRef = useRef<THREE.ShaderMaterial>(null);
  const lineGeomRef = useRef<THREE.BufferGeometry>(null);

  const particleCount = isMobile ? 280 : 640;
  const nodeCount = isMobile ? 64 : 132;

  const {
    pointGeo,
    nodeSeed,
    nodeBaseX,
    nodeBaseY,
    nodeBaseZ,
    nodeLatX,
    nodeLatY,
    nodeLatZ,
    curX,
    curY,
    curZ,
    linePositions,
    lineAlpha,
    linePulse,
  } = useMemo(() => {
    const rand = seededRandom(773109);
    const positions = new Float32Array(particleCount * 3);
    const targets = new Float32Array(particleCount * 3);
    const sizes = new Float32Array(particleCount);
    const depths = new Float32Array(particleCount);
    const seeds = new Float32Array(particleCount);
    const tones = new Float32Array(particleCount);

    for (let i = 0; i < particleCount; i += 1) {
      const layerRoll = rand();
      const depth =
        layerRoll < 0.45
          ? 0.2 + rand() * 0.28 // Far dust
          : layerRoll < 0.85
            ? 0.48 + rand() * 0.34 // Mid universe
            : 0.82 + rand() * 0.18; // Near crisp motes

      // Bias radial layout gently away from narrow dead-center heading strip
      let x = (rand() - 0.5) * (isMobile ? 11.5 : 19.5);
      let y = (rand() - 0.5) * 11.0;
      if (Math.abs(x) < 2.1 && Math.abs(y) < 1.2 && rand() < 0.62) {
        x += (x >= 0 ? 1 : -1) * (2.2 + rand() * 3.4);
      }
      const z = -11.5 + depth * 14.2;

      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;

      // Structured coordinate snap target for About / Skills chapters
      const gx = Math.round(x * 1.15) / 1.15;
      const gy = Math.round(y * 1.15) / 1.15;
      targets[i * 3] = gx;
      targets[i * 3 + 1] = gy;
      targets[i * 3 + 2] = z * 0.85 - 0.4;

      sizes[i] = 0.8 + depth * 2.1 + rand() * 0.8;
      depths[i] = depth;
      seeds[i] = rand();
      tones[i] = rand();
    }

    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    pGeo.setAttribute("aTarget", new THREE.BufferAttribute(targets, 3));
    pGeo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
    pGeo.setAttribute("aDepth", new THREE.BufferAttribute(depths, 1));
    pGeo.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 1));
    pGeo.setAttribute("aTone", new THREE.BufferAttribute(tones, 1));

    // Constellation nodes in mid/foreground space
    const nSeed = new Float32Array(nodeCount);
    const nBX = new Float32Array(nodeCount);
    const nBY = new Float32Array(nodeCount);
    const nBZ = new Float32Array(nodeCount);
    const nLX = new Float32Array(nodeCount);
    const nLY = new Float32Array(nodeCount);
    const nLZ = new Float32Array(nodeCount);

    for (let i = 0; i < nodeCount; i += 1) {
      let x = (rand() - 0.5) * (isMobile ? 9.5 : 15.8);
      const y = (rand() - 0.5) * 9.2;
      if (Math.abs(x) < 1.8 && Math.abs(y) < 1.3 && rand() < 0.55) {
        x += (x >= 0 ? 1 : -1) * (2.0 + rand() * 2.5);
      }
      const z = -6.2 + rand() * 7.6;

      nSeed[i] = rand() * Math.PI * 2;
      nBX[i] = x;
      nBY[i] = y;
      nBZ[i] = z;
      nLX[i] = Math.round(x * 0.9) / 0.9;
      nLY[i] = Math.round(y * 0.9) / 0.9;
      nLZ[i] = z * 0.82 - 0.3;
    }

    const lPos = new Float32Array(MAX_NETWORK_EDGES * 2 * 3);
    const lAlpha = new Float32Array(MAX_NETWORK_EDGES * 2);
    const lPulse = new Float32Array(MAX_NETWORK_EDGES * 2);

    return {
      pointGeo: pGeo,
      nodeSeed: nSeed,
      nodeBaseX: nBX,
      nodeBaseY: nBY,
      nodeBaseZ: nBZ,
      nodeLatX: nLX,
      nodeLatY: nLY,
      nodeLatZ: nLZ,
      curX: new Float32Array(nodeCount),
      curY: new Float32Array(nodeCount),
      curZ: new Float32Array(nodeCount),
      linePositions: lPos,
      lineAlpha: lAlpha,
      linePulse: lPulse,
    };
  }, [isMobile, nodeCount, particleCount]);

  useEffect(() => {
    const g = lineGeomRef.current;
    if (!g) return;
    g.setAttribute("position", new THREE.BufferAttribute(linePositions, 3));
    g.setAttribute("aEdgeAlpha", new THREE.BufferAttribute(lineAlpha, 1));
    g.setAttribute("aEdgePulse", new THREE.BufferAttribute(linePulse, 1));
    g.setDrawRange(0, 0);

    return () => {
      pointGeo.dispose();
      g.dispose();
    };
  }, [lineAlpha, linePositions, linePulse, pointGeo]);

  const pointUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uScroll: { value: 0 },
      uPixelRatio: { value: 1 },
      uStructure: { value: 0 },
      uActivity: { value: 0.72 },
      uPointerWorld: { value: new THREE.Vector2(0, 0) },
      uPointerStrength: { value: 0 },
      uReadCorridor: { value: new THREE.Vector4(-0.44, 0.04, 0.5, 0.56) },
      uReadStrength: { value: 0.64 },
    }),
    []
  );

  const lineUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uNetwork: { value: 0.35 },
      uPathway: { value: 0.2 },
      uFooterSettle: { value: 0 },
      uReadCorridor: { value: new THREE.Vector4(-0.44, 0.04, 0.5, 0.56) },
      uReadStrength: { value: 0.64 },
    }),
    []
  );

  useFrame(() => {
    const rt = runtimeRef.current;
    const prof = rt.profile;
    const structure = clamp01(
      prof.weights.about * 0.45 + prof.weights.skills * 0.95 + prof.weights.projects * 0.3
    );

    const worldPointerX = rt.pointerX * (isMobile ? 4.5 : 7.5);
    const worldPointerY = rt.pointerY * 4.2;

    if (pointsMatRef.current) {
      pointsMatRef.current.uniforms.uTime.value = rt.simTime;
      pointsMatRef.current.uniforms.uScroll.value = rt.progress;
      pointsMatRef.current.uniforms.uPixelRatio.value = Math.min(gl.getPixelRatio(), 2);
      pointsMatRef.current.uniforms.uStructure.value = structure;
      pointsMatRef.current.uniforms.uActivity.value = prof.activityLevel;
      pointsMatRef.current.uniforms.uPointerWorld.value.set(worldPointerX, worldPointerY);
      pointsMatRef.current.uniforms.uPointerStrength.value = rt.pointerGlow;
      pointsMatRef.current.uniforms.uReadCorridor.value.set(
        isMobile ? 0 : prof.readCorridor.x,
        prof.readCorridor.y,
        isMobile ? 0.84 : prof.readCorridor.rx,
        prof.readCorridor.ry
      );
      pointsMatRef.current.uniforms.uReadStrength.value = prof.readCorridor.strength;
    }

    if (lineMatRef.current) {
      lineMatRef.current.uniforms.uTime.value = rt.simTime;
      lineMatRef.current.uniforms.uNetwork.value = prof.networkIntensity;
      lineMatRef.current.uniforms.uPathway.value = prof.pathwayIntensity;
      lineMatRef.current.uniforms.uFooterSettle.value = prof.footerSettle;
      lineMatRef.current.uniforms.uReadCorridor.value.set(
        isMobile ? 0 : prof.readCorridor.x,
        prof.readCorridor.y,
        isMobile ? 0.84 : prof.readCorridor.rx,
        prof.readCorridor.ry
      );
      lineMatRef.current.uniforms.uReadStrength.value = prof.readCorridor.strength;
    }

    // Update constellation node positions & edges without allocating
    const t = rt.simTime;
    for (let i = 0; i < nodeCount; i += 1) {
      const ph = nodeSeed[i];
      const bx = nodeBaseX[i] + (nodeLatX[i] - nodeBaseX[i]) * (structure * 0.65);
      const by = nodeBaseY[i] + (nodeLatY[i] - nodeBaseY[i]) * (structure * 0.65);
      const bz = nodeBaseZ[i] + (nodeLatZ[i] - nodeBaseZ[i]) * (structure * 0.65);

      let x = bx + Math.sin(t * 0.38 + ph) * 0.34;
      let y = by + Math.cos(t * 0.31 + ph * 1.4) * 0.28 + (rt.progress - 0.5) * 1.8;
      const z = bz + Math.sin(t * 0.26 + ph * 0.9) * 0.25;

      if (rt.pointerGlow > 0.01) {
        const dx = x - worldPointerX;
        const dy = y - worldPointerY;
        const dSq = dx * dx + dy * dy;
        if (dSq < 6.25 && dSq > 0.001) {
          const d = Math.sqrt(dSq);
          const pull = (1 - d / 2.5) * 0.22 * rt.pointerGlow;
          x += (dx / d) * pull;
          y += (dy / d) * pull;
        }
      }

      curX[i] = x;
      curY[i] = y;
      curZ[i] = z;
    }

    const connectRadius = (isMobile ? 1.55 : 1.72) + prof.networkIntensity * 0.45;
    const connectRadiusSq = connectRadius * connectRadius;
    let edgeIdx = 0;

    for (let i = 0; i < nodeCount && edgeIdx < MAX_NETWORK_EDGES; i += 1) {
      const ax = curX[i];
      const ay = curY[i];
      const az = curZ[i];
      let perNodeEdges = 0;

      for (let j = i + 1; j < nodeCount && edgeIdx < MAX_NETWORK_EDGES && perNodeEdges < 3; j += 1) {
        const dx = curX[j] - ax;
        const dy = curY[j] - ay;
        const dz = curZ[j] - az;
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq > connectRadiusSq) continue;

        const mx = (ax + curX[j]) * 0.5;
        const my = (ay + curY[j]) * 0.5;
        // Soften edges inside central typography reading corridor so text always reads crisply
        const inTextBand = Math.abs(mx + 0.6) < 3.6 && Math.abs(my - 0.4) < 1.8;
        const corridorScale = inTextBand ? 0.36 : 1.0;

        const d = Math.sqrt(dSq);
        let alpha = (1 - d / connectRadius) * (0.2 + prof.networkIntensity * 0.42) * corridorScale;

        if (rt.pointerGlow > 0.02) {
          const pdx = mx - worldPointerX;
          const pdy = my - worldPointerY;
          const mSq = pdx * pdx + pdy * pdy;
          if (mSq < 6.25) {
            alpha += (1 - Math.sqrt(mSq) / 2.5) * 0.4 * rt.pointerGlow;
          }
        }

        const base = edgeIdx * 6;
        linePositions[base] = ax;
        linePositions[base + 1] = ay;
        linePositions[base + 2] = az;
        linePositions[base + 3] = curX[j];
        linePositions[base + 4] = curY[j];
        linePositions[base + 5] = curZ[j];

        const aIdx = edgeIdx * 2;
        lineAlpha[aIdx] = alpha;
        lineAlpha[aIdx + 1] = alpha;
        linePulse[aIdx] = (i % 7) * 0.14;
        linePulse[aIdx + 1] = (i % 7) * 0.14 + 0.55;

        edgeIdx += 1;
        perNodeEdges += 1;
      }
    }

    const g = lineGeomRef.current;
    if (g) {
      (g.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (g.attributes.aEdgeAlpha as THREE.BufferAttribute).needsUpdate = true;
      (g.attributes.aEdgePulse as THREE.BufferAttribute).needsUpdate = true;
      g.setDrawRange(0, edgeIdx * 2);
    }
  });

  return (
    <group>
      <points geometry={pointGeo} frustumCulled={false}>
        <shaderMaterial
          ref={pointsMatRef}
          vertexShader={PARTICLE_VERTEX}
          fragmentShader={PARTICLE_FRAGMENT}
          uniforms={pointUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </points>

      <lineSegments frustumCulled={false}>
        <bufferGeometry ref={lineGeomRef} />
        <shaderMaterial
          ref={lineMatRef}
          vertexShader={NETWORK_LINE_VERTEX}
          fragmentShader={NETWORK_LINE_FRAGMENT}
          uniforms={lineUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </lineSegments>
    </group>
  );
}

/* =========================================================
   LAYER C — PERSPECTIVE DIGITAL GRID WITH SHADER PULSES
   ========================================================= */

const GRID_VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float uScroll;
  varying vec2 vWorldXZ;
  varying vec2 vUv;
  varying vec4 vClipPos;

  void main() {
    vUv = uv;
    vec3 pos = position;
    // Gentle horizon curve downward at far edges
    float distFactor = uv.y;
    pos.z += sin(pos.x * 0.14 + uTime * 0.35 + uScroll * 2.0) * 0.14 * distFactor;
    vec4 worldPos = modelMatrix * vec4(pos, 1.0);
    vWorldXZ = worldPos.xz;
    vClipPos = projectionMatrix * viewMatrix * worldPos;
    gl_Position = vClipPos;
  }
`;

const GRID_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uScroll;
  uniform float uGridIntensity;
  uniform float uPathway;
  uniform float uFooterSettle;
  uniform float uPastHero;
  uniform float uIsCeiling;
  uniform vec4 uReadCorridor;
  uniform float uReadStrength;

  varying vec2 vWorldXZ;
  varying vec2 vUv;
  varying vec4 vClipPos;

  float gridLine(vec2 coord, float scale, float thickness) {
    vec2 scaled = coord / scale;
    vec2 grid = abs(fract(scaled - 0.5) - 0.5) / fwidth(scaled);
    float line = min(grid.x, grid.y);
    return 1.0 - smoothstep(0.0, thickness, line);
  }

  void main() {
    vec2 coord = vWorldXZ + vec2(0.0, -uScroll * 7.5 - uTime * 0.28);
    float macroScale = 1.85;
    float microScale = macroScale * 0.25;

    float major = gridLine(coord, macroScale, 1.35);
    float minor = gridLine(coord, microScale, 1.0) * (0.24 + uPathway * 0.36);

    // Restrained grid intersections (damped past Hero so scroll text never sits over star flares)
    vec2 cell = fract(coord / macroScale + 0.5) - 0.5;
    float nodeDot = 1.0 - smoothstep(0.015, 0.10, length(cell));
    float crossH = (1.0 - smoothstep(0.008, 0.03, abs(cell.y))) * (1.0 - smoothstep(0.04, 0.20, abs(cell.x)));
    float crossV = (1.0 - smoothstep(0.008, 0.03, abs(cell.x))) * (1.0 - smoothstep(0.04, 0.20, abs(cell.y)));
    float rawIntersection = clamp(nodeDot * 0.56 + (crossH + crossV) * 0.24, 0.0, 1.0);
    float intersection = rawIntersection * mix(1.0, 0.22, uPastHero);

    // Restrained travelling radial + linear pulses across the grid
    float radialDist = length(vWorldXZ - vec2(0.0, -4.5));
    float ringWave = pow(clamp(1.0 - abs(fract(radialDist * 0.075 - uTime * 0.22) - 0.5) * 4.0, 0.0, 1.0), 2.4);
    float sweepZ = pow(clamp(1.0 - abs(fract(coord.y * 0.045 - uTime * 0.32) - 0.5) * 5.0, 0.0, 1.0), 3.0);

    vec3 deepBlue = vec3(0.16, 0.44, 0.88);
    vec3 cyan = vec3(0.36, 0.84, 0.98);
    vec3 indigo = vec3(0.46, 0.36, 0.88);

    vec3 col = mix(deepBlue, indigo, 0.32);
    col = mix(col, cyan, clamp(intersection * 0.5 + ringWave * 0.52 + sweepZ * 0.38, 0.0, 1.0));
    col *= (1.0 + intersection * 0.18 + (ringWave + sweepZ) * 0.22);

    // Attenuate bright grid intersections behind active reading corridors & lower scroll bands
    vec2 ndc = vClipPos.xy / max(0.001, vClipPos.w);
    float corrDist = length((ndc - uReadCorridor.xy) / max(vec2(0.08), uReadCorridor.zw));
    float corridorCalm = mix(1.0 - uReadStrength * 0.72, 1.0, smoothstep(0.28, 1.18, corrDist));
    float lowerCalm = mix(1.0, 0.46 + 0.54 * smoothstep(-0.75, 0.25, ndc.y), uPastHero);

    // Smooth horizon & edge attenuation so perspective plane fills bottom & horizon cleanly
    float fadeDist = 1.0 - smoothstep(6.0, 29.0, length(vWorldXZ - vec2(0.0, -2.5)));
    float sideFade = smoothstep(0.0, 0.16, vUv.x) * (1.0 - smoothstep(0.84, 1.0, vUv.x));
    float nearFade = smoothstep(0.0, 0.08, vUv.y) * (1.0 - smoothstep(0.72, 1.0, vUv.y));

    float signal = major * 0.34 + minor * 0.12 + intersection * (0.32 * corridorCalm) + (major * (ringWave * 0.3 + sweepZ * 0.24));
    float ceilingScale = mix(1.0, 0.22 * uPathway, uIsCeiling);
    float alpha = signal * fadeDist * sideFade * nearFade * uGridIntensity * ceilingScale * corridorCalm * lowerCalm * (1.0 - uFooterSettle * 0.78);

    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.34));
  }
`;

function PerspectiveGrid({
  runtimeRef,
}: {
  runtimeRef: React.MutableRefObject<SmoothedRuntime>;
}) {
  const floorGroupRef = useRef<THREE.Group>(null);
  const floorMatRef = useRef<THREE.ShaderMaterial>(null);
  const ceilingMatRef = useRef<THREE.ShaderMaterial>(null);

  const floorUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uScroll: { value: 0 },
      uGridIntensity: { value: 0.54 },
      uPathway: { value: 0.2 },
      uFooterSettle: { value: 0 },
      uPastHero: { value: 0 },
      uIsCeiling: { value: 0 },
      uReadCorridor: { value: new THREE.Vector4(-0.44, 0.04, 0.5, 0.56) },
      uReadStrength: { value: 0.64 },
    }),
    []
  );

  const ceilingUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uScroll: { value: 0 },
      uGridIntensity: { value: 0.54 },
      uPathway: { value: 0.2 },
      uFooterSettle: { value: 0 },
      uPastHero: { value: 0 },
      uIsCeiling: { value: 1 },
      uReadCorridor: { value: new THREE.Vector4(-0.44, 0.04, 0.5, 0.56) },
      uReadStrength: { value: 0.64 },
    }),
    []
  );

  useFrame(() => {
    const rt = runtimeRef.current;
    const prof = rt.profile;

    // Subtle smooth scroll-driven perspective shift (gently drops floor behind lower reading panels)
    if (floorGroupRef.current) {
      const arsenalDrop = arsenalRuntime.visibility * 0.85;
      floorGroupRef.current.position.y =
        -2.75 -
        prof.pastHero * 0.52 +
        prof.weights.skills * 0.28 +
        prof.weights.projects * 0.1 -
        prof.footerSettle * 0.35 -
        arsenalDrop;
      floorGroupRef.current.rotation.x =
        0.04 + prof.weights.skills * 0.045 - prof.weights.experience * 0.03;
    }

    if (floorMatRef.current) {
      floorMatRef.current.uniforms.uTime.value = rt.simTime;
      floorMatRef.current.uniforms.uScroll.value = rt.progress;
      floorMatRef.current.uniforms.uGridIntensity.value = prof.gridIntensity;
      floorMatRef.current.uniforms.uPathway.value = prof.pathwayIntensity;
      floorMatRef.current.uniforms.uFooterSettle.value = prof.footerSettle;
      floorMatRef.current.uniforms.uPastHero.value = prof.pastHero;
      floorMatRef.current.uniforms.uReadCorridor.value.set(
        prof.readCorridor.x,
        prof.readCorridor.y,
        prof.readCorridor.rx,
        prof.readCorridor.ry
      );
      floorMatRef.current.uniforms.uReadStrength.value = prof.readCorridor.strength;
    }

    if (ceilingMatRef.current) {
      ceilingMatRef.current.uniforms.uTime.value = rt.simTime;
      ceilingMatRef.current.uniforms.uScroll.value = rt.progress;
      ceilingMatRef.current.uniforms.uGridIntensity.value = prof.gridIntensity;
      ceilingMatRef.current.uniforms.uPathway.value = prof.pathwayIntensity;
      ceilingMatRef.current.uniforms.uFooterSettle.value = prof.footerSettle;
      ceilingMatRef.current.uniforms.uPastHero.value = prof.pastHero;
      ceilingMatRef.current.uniforms.uReadCorridor.value.set(
        prof.readCorridor.x,
        prof.readCorridor.y,
        prof.readCorridor.rx,
        prof.readCorridor.ry
      );
      ceilingMatRef.current.uniforms.uReadStrength.value = prof.readCorridor.strength;
    }
  });

  return (
    <group>
      <group ref={floorGroupRef} position={[0, -2.75, 0]}>
        <mesh position={[0, 0, -6.0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[64, 58, 28, 24]} />
          <shaderMaterial
            ref={floorMatRef}
            vertexShader={GRID_VERTEX}
            fragmentShader={GRID_FRAGMENT}
            uniforms={floorUniforms}
            transparent
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
      </group>

      <mesh position={[0, 4.3, -9.0]} rotation={[Math.PI / 2 + 0.05, 0, 0]}>
        <planeGeometry args={[58, 46, 20, 16]} />
        <shaderMaterial
          ref={ceilingMatRef}
          vertexShader={GRID_VERTEX}
          fragmentShader={GRID_FRAGMENT}
          uniforms={ceilingUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
    </group>
  );
}

/* =========================================================
   LAYER D — ENERGY TRAILS + EXPERIENCE TIMELINE MERIDIAN
   ========================================================= */

const TRAIL_VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying vec4 vClipPos;
  void main() {
    vUv = uv;
    vClipPos = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = vClipPos;
  }
`;

const TRAIL_FRAGMENT = /* glsl */ `
  uniform float uClock;
  uniform float uSpeed;
  uniform float uOffset;
  uniform float uIntensity;
  uniform float uFooterSettle;
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  uniform vec4 uReadCorridor;
  uniform float uReadStrength;
  varying vec2 vUv;
  varying vec4 vClipPos;

  float pulseEnvelope(float u, float head) {
    float d = mod(head - u + 1.0, 1.0);
    float tail = exp(-d * 11.5) * step(d, 0.28);
    float tip = 1.0 - smoothstep(0.0, 0.025, d);
    return tail + tip * 0.85;
  }

  void main() {
    float u = vUv.x;
    float edgeFade = smoothstep(0.0, 0.1, u) * (1.0 - smoothstep(0.9, 1.0, u));

    float h1 = fract(uClock * uSpeed + uOffset);
    float h2 = fract(uClock * uSpeed * 0.72 + uOffset + 0.48);

    float p1 = pulseEnvelope(u, h1);
    float p2 = pulseEnvelope(u, h2) * 0.78;
    float pulse = clamp(p1 + p2, 0.0, 1.4);

    vec2 ndc = vClipPos.xy / max(0.001, vClipPos.w);
    float cDist = length((ndc - uReadCorridor.xy) / max(vec2(0.08), uReadCorridor.zw));
    float corridorCalm = mix(1.0 - uReadStrength * 0.85, 1.0, smoothstep(0.28, 1.2, cDist));

    vec3 col = mix(uColorA, uColorB, u);
    col = mix(col, vec3(0.75, 0.96, 1.0), clamp(pulse * 0.55, 0.0, 1.0));
    col *= (1.0 + pulse * 0.26);

    float baseFilament = 0.06 * (1.0 - uFooterSettle * 0.65);
    float alpha = (baseFilament + pulse * 0.46) * edgeFade * uIntensity * corridorCalm * (1.0 - uFooterSettle * 0.68);

    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.48));
  }
`;

interface TrailSpec {
  geometry: THREE.TubeGeometry;
  speed: number;
  offset: number;
  colorA: THREE.Color;
  colorB: THREE.Color;
  depthGroup: number;
}

function EnergyTrails({
  isMobile,
  runtimeRef,
}: {
  isMobile: boolean;
  runtimeRef: React.MutableRefObject<SmoothedRuntime>;
}) {
  const matRefs = useRef<(THREE.ShaderMaterial | null)[]>([]);

  const trails = useMemo<TrailSpec[]>(() => {
    const cyan = new THREE.Color("#4ae2ff");
    const blue = new THREE.Color("#3b82f6");
    const indigo = new THREE.Color("#7a5af8");

    const defs: Array<{ pts: [number, number, number][]; radius: number; speed: number; offset: number; cA: THREE.Color; cB: THREE.Color; group: number }> = [
      // Right sweeping orbital stream (frames Hero & About)
      {
        pts: [
          [7.8, 3.6, -4.5],
          [5.6, 1.8, -2.2],
          [4.2, -0.4, -3.6],
          [5.8, -2.4, -5.8],
          [8.5, -3.5, -8.2],
        ],
        radius: 0.014,
        speed: 0.24,
        offset: 0.12,
        cA: cyan,
        cB: blue,
        group: 0,
      },
      // Left deep atmospheric arc
      {
        pts: [
          [-8.2, -3.2, -6.5],
          [-5.4, -1.2, -3.8],
          [-4.5, 1.1, -2.8],
          [-6.2, 3.0, -5.0],
          [-8.6, 3.9, -7.8],
        ],
        radius: 0.013,
        speed: 0.2,
        offset: 0.45,
        cA: indigo,
        cB: cyan,
        group: 0,
      },
      // Deep horizon sweep threading across mid depth behind Projects
      {
        pts: [
          [-9.5, -1.8, -8.2],
          [-4.2, -2.1, -6.2],
          [0.4, -1.5, -5.2],
          [4.8, -0.9, -6.4],
          [9.4, -1.6, -8.8],
        ],
        radius: 0.016,
        speed: 0.28,
        offset: 0.72,
        cA: blue,
        cB: cyan,
        group: 1,
      },
      // Upper sweeping data arch
      {
        pts: [
          [9.2, 2.9, -7.2],
          [4.0, 2.6, -4.8],
          [-0.6, 3.0, -5.6],
          [-5.2, 2.3, -6.8],
          [-9.5, 1.4, -9.0],
        ],
        radius: 0.012,
        speed: 0.22,
        offset: 0.31,
        cA: cyan,
        cB: indigo,
        group: 1,
      },
      // Lower foreground flanking diagonal right
      {
        pts: [
          [3.6, -3.9, -1.2],
          [4.8, -1.9, -2.6],
          [6.3, 0.2, -4.4],
          [7.8, 2.1, -6.6],
        ],
        radius: 0.012,
        speed: 0.31,
        offset: 0.58,
        cA: blue,
        cB: cyan,
        group: 1,
      },
      // Mid depth S-curve behind project grid
      {
        pts: [
          [-7.6, 1.8, -5.6],
          [-3.2, 0.9, -4.2],
          [0.0, -0.2, -4.6],
          [3.6, -1.1, -4.0],
          [7.9, -1.9, -5.8],
        ],
        radius: 0.014,
        speed: 0.26,
        offset: 0.88,
        cA: indigo,
        cB: blue,
        group: 2,
      },
      // Extra desktop outer flank trails
      {
        pts: [
          [-7.2, -3.8, -2.2],
          [-5.9, -1.5, -3.2],
          [-5.2, 0.8, -4.8],
          [-6.4, 3.2, -7.2],
        ],
        radius: 0.011,
        speed: 0.19,
        offset: 0.19,
        cA: cyan,
        cB: blue,
        group: 2,
      },
      {
        pts: [
          [8.8, -0.4, -4.2],
          [5.6, 0.6, -3.0],
          [3.1, 1.9, -5.0],
          [1.2, 3.8, -8.5],
        ],
        radius: 0.012,
        speed: 0.27,
        offset: 0.64,
        cA: cyan,
        cB: indigo,
        group: 2,
      },
      {
        pts: [
          [-8.8, 0.4, -7.4],
          [-4.8, -0.6, -6.2],
          [0.2, -2.3, -5.8],
          [5.0, -2.7, -6.8],
          [9.0, -1.9, -8.6],
        ],
        radius: 0.015,
        speed: 0.21,
        offset: 0.05,
        cA: blue,
        cB: indigo,
        group: 1,
      },
      {
        pts: [
          [6.8, 4.1, -6.0],
          [5.2, 1.4, -3.8],
          [4.6, -1.2, -3.2],
          [6.2, -3.6, -5.2],
        ],
        radius: 0.011,
        speed: 0.29,
        offset: 0.77,
        cA: cyan,
        cB: blue,
        group: 0,
      },
    ];

    const activeDefs = isMobile ? defs.slice(0, 6) : defs;
    return activeDefs.map((d) => {
      const curve = new THREE.CatmullRomCurve3(
        d.pts.map(([x, y, z]) => new THREE.Vector3(x, y, z))
      );
      return {
        geometry: new THREE.TubeGeometry(curve, 88, d.radius, 6, false),
        speed: d.speed,
        offset: d.offset,
        colorA: d.cA,
        colorB: d.cB,
        depthGroup: d.group,
      };
    });
  }, [isMobile]);

  useEffect(() => {
    return () => {
      trails.forEach((t) => t.geometry.dispose());
    };
  }, [trails]);

  const uniformsList = useMemo(
    () =>
      trails.map((t) => ({
        uClock: { value: 0 },
        uSpeed: { value: t.speed },
        uOffset: { value: t.offset },
        uIntensity: { value: 0.55 },
        uFooterSettle: { value: 0 },
        uColorA: { value: t.colorA },
        uColorB: { value: t.colorB },
        uReadCorridor: { value: new THREE.Vector4(-0.44, 0.04, 0.5, 0.56) },
        uReadStrength: { value: 0.64 },
      })),
    [trails]
  );

  useFrame(() => {
    const rt = runtimeRef.current;
    const prof = rt.profile;
    const intensity = clamp01(
      0.22 +
      prof.pathwayIntensity * 0.22 +
      prof.depthLayering * 0.22 +
      prof.networkIntensity * 0.1
    );

    for (let i = 0; i < trails.length; i += 1) {
      const mat = matRefs.current[i];
      if (!mat) continue;
      mat.uniforms.uClock.value = rt.trailClock;
      mat.uniforms.uIntensity.value = intensity;
      mat.uniforms.uFooterSettle.value = prof.footerSettle;
      mat.uniforms.uReadCorridor.value.set(
        isMobile ? 0 : prof.readCorridor.x,
        prof.readCorridor.y,
        isMobile ? 0.84 : prof.readCorridor.rx,
        prof.readCorridor.ry
      );
      mat.uniforms.uReadStrength.value = prof.readCorridor.strength;
    }
  });

  return (
    <group>
      {trails.map((tr, i) => (
        <mesh key={i} geometry={tr.geometry}>
          <shaderMaterial
            ref={(el) => {
              matRefs.current[i] = el;
            }}
            vertexShader={TRAIL_VERTEX}
            fragmentShader={TRAIL_FRAGMENT}
            uniforms={uniformsList[i]}
            transparent
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
      ))}
    </group>
  );
}

const EXPERIENCE_NODE_YS = [2.45, 1.45, 0.45, -0.55, -1.55, -2.55];

function ExperienceMeridian({
  isMobile,
  runtimeRef,
}: {
  isMobile: boolean;
  runtimeRef: React.MutableRefObject<SmoothedRuntime>;
}) {
  const spineMatRef = useRef<THREE.ShaderMaterial>(null);
  const ghostMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const coreRefs = useRef<(THREE.Mesh | null)[]>([]);
  const ringRefs = useRef<(THREE.Mesh | null)[]>([]);
  const branchRefs = useRef<(THREE.Mesh | null)[]>([]);

  const axisX = isMobile ? -1.9 : -6.45;

  const spineGeo = useMemo(() => {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(axisX, 3.8, -1.8),
      new THREE.Vector3(axisX, 0.0, -1.8),
      new THREE.Vector3(axisX, -3.8, -1.8),
    ]);
    return new THREE.TubeGeometry(curve, 64, 0.018, 8, false);
  }, [axisX]);

  useEffect(() => {
    return () => {
      spineGeo.dispose();
    };
  }, [spineGeo]);

  const spineUniforms = useMemo(
    () => ({
      uClock: { value: 0 },
      uSpeed: { value: 0.36 },
      uOffset: { value: 0.0 },
      uIntensity: { value: 0.0 },
      uFooterSettle: { value: 0.0 },
      uColorA: { value: new THREE.Color("#64dfff") },
      uColorB: { value: new THREE.Color("#7a5af8") },
    }),
    []
  );

  useFrame(() => {
    const rt = runtimeRef.current;
    const prof = rt.profile;
    const strength = prof.verticalMeridian;

    if (spineMatRef.current) {
      spineMatRef.current.uniforms.uClock.value = rt.trailClock;
      spineMatRef.current.uniforms.uIntensity.value = strength * 1.15;
      spineMatRef.current.uniforms.uFooterSettle.value = prof.footerSettle;
    }

    if (ghostMatRef.current) {
      ghostMatRef.current.opacity = strength * 0.18;
    }

    // Progressive sequential activation as Experience chapter (3.2 -> 4.4) enters view
    const revealProgress = smoothstep(3.15, 4.35, rt.chapter);

    for (let i = 0; i < EXPERIENCE_NODE_YS.length; i += 1) {
      const nodeThreshold = i / (EXPERIENCE_NODE_YS.length - 0.5);
      const localAct =
        clamp01((revealProgress - nodeThreshold * 0.72) / 0.28) * strength;

      const core = coreRefs.current[i];
      if (core) {
        const s = 0.35 + localAct * 0.9;
        core.scale.setScalar(s);
        const mat = core.material as THREE.MeshBasicMaterial;
        mat.opacity = localAct * 0.92;
      }

      const ring = ringRefs.current[i];
      if (ring) {
        const pulse = 1 + Math.sin(rt.simTime * 2.2 - i * 0.7) * 0.14 * localAct;
        ring.scale.setScalar((0.55 + localAct * 0.75) * pulse);
        const mat = ring.material as THREE.MeshBasicMaterial;
        mat.opacity = localAct * 0.55;
      }

      const branch = branchRefs.current[i];
      if (branch) {
        branch.scale.x = 0.01 + localAct;
        const mat = branch.material as THREE.MeshBasicMaterial;
        mat.opacity = localAct * 0.28;
      }
    }
  });

  return (
    <group>
      <mesh geometry={spineGeo}>
        <shaderMaterial
          ref={spineMatRef}
          vertexShader={TRAIL_VERTEX}
          fragmentShader={TRAIL_FRAGMENT}
          uniforms={spineUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>

      <mesh position={[axisX + 0.14, 0, -2.0]}>
        <planeGeometry args={[0.012, 7.2]} />
        <meshBasicMaterial
          ref={ghostMatRef}
          color="#64dfff"
          transparent
          opacity={0}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>

      {EXPERIENCE_NODE_YS.map((y, idx) => (
        <group key={idx} position={[axisX, y, -1.78]}>
          <mesh
            ref={(el) => {
              coreRefs.current[idx] = el;
            }}
          >
            <sphereGeometry args={[0.055, 16, 16]} />
            <meshBasicMaterial
              color={[1.15, 1.8, 2.2]}
              toneMapped={false}
              transparent
              opacity={0}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
            />
          </mesh>

          <mesh
            ref={(el) => {
              ringRefs.current[idx] = el;
            }}
          >
            <ringGeometry args={[0.1, 0.125, 28]} />
            <meshBasicMaterial
              color="#64dfff"
              transparent
              opacity={0}
              side={THREE.DoubleSide}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
            />
          </mesh>

          <mesh
            ref={(el) => {
              branchRefs.current[idx] = el;
            }}
            position={[0.45, 0, -0.05]}
          >
            <planeGeometry args={[0.85, 0.012]} />
            <meshBasicMaterial
              color="#3b82f6"
              transparent
              opacity={0}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
            />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/* =========================================================
   LAYER E — ATMOSPHERIC RIM LIGHTING BACKPLATES & POSTFX
   ========================================================= */

const RIM_HALO_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const RIM_HALO_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uIntensity;
  varying vec2 vUv;

  void main() {
    vec2 p = vUv - vec2(0.5);
    float d = length(p) * 2.0;
    float glow = exp(-d * d * 3.8) * (1.0 - smoothstep(0.25, 1.0, d));
    gl_FragColor = vec4(uColor * (0.95 + glow * 0.45), glow * uIntensity);
  }
`;

function AtmosphericLighting({
  runtimeRef,
}: {
  runtimeRef: React.MutableRefObject<SmoothedRuntime>;
}) {
  const cyanMeshRef = useRef<THREE.Mesh>(null);
  const cyanMatRef = useRef<THREE.ShaderMaterial>(null);
  const indigoMeshRef = useRef<THREE.Mesh>(null);
  const indigoMatRef = useRef<THREE.ShaderMaterial>(null);
  const footerMatRef = useRef<THREE.ShaderMaterial>(null);

  const cyanUniforms = useMemo(
    () => ({
      uColor: { value: new THREE.Color("#2dc8f2") },
      uIntensity: { value: 0.22 },
    }),
    []
  );

  const indigoUniforms = useMemo(
    () => ({
      uColor: { value: new THREE.Color("#563fd6") },
      uIntensity: { value: 0.24 },
    }),
    []
  );

  const footerUniforms = useMemo(
    () => ({
      uColor: { value: new THREE.Color("#2b6fe8") },
      uIntensity: { value: 0.0 },
    }),
    []
  );

  useFrame(() => {
    const rt = runtimeRef.current;
    const prof = rt.profile;

    if (cyanMeshRef.current && cyanMatRef.current) {
      cyanMeshRef.current.position.x =
        4.6 - prof.weights.projects * 1.4 - prof.weights.experience * 7.4;
      cyanMeshRef.current.position.y =
        2.1 - prof.weights.skills * 1.2 - prof.weights.footer * 2.6;
      cyanMatRef.current.uniforms.uIntensity.value =
        (0.18 + prof.auroraIntensity * 0.14 + prof.verticalMeridian * 0.1) *
        (1 - prof.footerSettle * 0.55);
    }

    if (indigoMeshRef.current && indigoMatRef.current) {
      indigoMeshRef.current.position.x =
        -4.8 + prof.weights.projects * 9.4 + prof.weights.skills * 2.2;
      indigoMeshRef.current.position.y =
        -1.1 + prof.weights.about * 1.8 - prof.weights.footer * 1.4;
      indigoMatRef.current.uniforms.uIntensity.value =
        (0.2 + prof.depthLayering * 0.14) * (1 - prof.footerSettle * 0.5);
    }

    if (footerMatRef.current) {
      footerMatRef.current.uniforms.uIntensity.value = 0.04 + prof.footerSettle * 0.22;
    }
  });

  return (
    <group>
      <mesh ref={cyanMeshRef} position={[4.6, 2.1, -13]}>
        <planeGeometry args={[18, 14]} />
        <shaderMaterial
          ref={cyanMatRef}
          vertexShader={RIM_HALO_VERTEX}
          fragmentShader={RIM_HALO_FRAGMENT}
          uniforms={cyanUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>

      <mesh ref={indigoMeshRef} position={[-4.8, -1.1, -12.5]}>
        <planeGeometry args={[18, 15]} />
        <shaderMaterial
          ref={indigoMatRef}
          vertexShader={RIM_HALO_VERTEX}
          fragmentShader={RIM_HALO_FRAGMENT}
          uniforms={indigoUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>

      <mesh position={[0, -3.6, -12]}>
        <planeGeometry args={[22, 10]} />
        <shaderMaterial
          ref={footerMatRef}
          vertexShader={RIM_HALO_VERTEX}
          fragmentShader={RIM_HALO_FRAGMENT}
          uniforms={footerUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
    </group>
  );
}

/* =========================================================
   COORDINATOR RIG — CAMERA PARALLAX & UNIFIED TIMEBASE
   ========================================================= */

function DigitalUniverseRig({
  shouldAnimate,
  isMobile,
  flowStateRef,
  scrollSignalRef,
  skills = [],
}: {
  shouldAnimate: boolean;
  isMobile: boolean;
  flowStateRef: React.MutableRefObject<FlowSceneState>;
  scrollSignalRef?: React.MutableRefObject<(() => void) | null>;
  skills?: PublicCmsSkillCategory[];
}) {
  const arsenalGraph = useMemo(() => buildDynamicArsenalGraph(skills), [skills]);
  const { camera, invalidate } = useThree();

  const runtimeRef = useRef<SmoothedRuntime>({
    chapter: flowStateRef.current.chapter,
    progress: flowStateRef.current.progress,
    pointerX: 0,
    pointerY: 0,
    pointerGlow: 0,
    simTime: 0,
    trailClock: 0,
    profile: evaluateAtmosphereProfile(flowStateRef.current.chapter),
  });

  const arsenalCamRef = useRef({
    blend: 0,
    progress: 0,
    basePos: new THREE.Vector3(),
    baseLook: new THREE.Vector3(),
    targetPos: new THREE.Vector3(),
    targetLook: new THREE.Vector3(),
    finalLook: new THREE.Vector3(),
  });

  useEffect(() => {
    if (!scrollSignalRef) return;
    scrollSignalRef.current = () => {
      if (!shouldAnimate) {
        const rt = runtimeRef.current;
        rt.chapter = flowStateRef.current.chapter;
        rt.progress = flowStateRef.current.progress;
        rt.profile = evaluateAtmosphereProfile(rt.chapter);
        invalidate();
      }
    };
    return () => {
      scrollSignalRef.current = null;
    };
  }, [flowStateRef, invalidate, scrollSignalRef, shouldAnimate]);

  useFrame((_, rawDelta) => {
    const dt = Math.min(0.05, Math.max(0.001, rawDelta));
    const target = flowStateRef.current;
    const rt = runtimeRef.current;

    if (shouldAnimate) {
      const follow = 1 - Math.exp(-dt * 8.5);
      rt.chapter += (target.chapter - rt.chapter) * follow;
      rt.progress = clamp01(rt.chapter / 5);

      const targetPx = (target.pointerX - 0.5) * 2;
      const targetPy = -(target.pointerY - 0.5) * 2;
      const pFollow = 1 - Math.exp(-dt * 5.5);
      rt.pointerX += (targetPx - rt.pointerX) * pFollow;
      rt.pointerY += (targetPy - rt.pointerY) * pFollow;

      const targetGlow = target.pointerActive && !isMobile ? 1 : 0;
      rt.pointerGlow += (targetGlow - rt.pointerGlow) * (1 - Math.exp(-dt * 6.5));

      rt.profile = evaluateAtmosphereProfile(rt.chapter);
      rt.simTime += dt * (0.28 + rt.profile.activityLevel * 0.72);
      rt.trailClock += dt * (0.14 + rt.profile.trailSpeed * 0.86);
    } else {
      rt.chapter = target.chapter;
      rt.progress = clamp01(target.chapter / 5);
      rt.profile = evaluateAtmosphereProfile(rt.chapter);
      rt.pointerGlow = 0;
    }

    // Restrained subtle perspective parallax & smooth Hero->About depth glide
    const parX = !isMobile && shouldAnimate ? rt.pointerX * 0.28 : 0;
    const parY = !isMobile && shouldAnimate ? rt.pointerY * 0.16 : 0;
    const scrollElev = 0.38 - rt.progress * 0.34;
    const heroDolly = Math.min(0.45, rt.progress * 2.2);

    const ac = arsenalCamRef.current;
    const camFollow = shouldAnimate ? 1 - Math.exp(-dt * 7.0) : 1;
    ac.blend += (arsenalRuntime.visibility - ac.blend) * camFollow;
    ac.progress += (arsenalRuntime.scrollProgress - ac.progress) * camFollow;
    arsenalRuntime.smoothBlend = ac.blend;
    arsenalRuntime.smoothProgress = ac.progress;

    ac.basePos.set(parX, scrollElev + parY, 9.65 - heroDolly);
    ac.baseLook.set(parX * 0.25, scrollElev * 0.45 + parY * 0.25, -4.0);

    if (ac.blend > 0.002) {
      const journey = evaluateArsenalCamera(
        ac.progress,
        ac.targetPos,
        ac.targetLook,
        isMobile
      );
      if (!isMobile && shouldAnimate) {
        ac.targetPos.x += rt.pointerX * 0.32;
        ac.targetPos.y += rt.pointerY * 0.2;
      }
      const w = ac.blend * ac.blend * (3 - 2 * ac.blend);
      camera.position.lerpVectors(ac.basePos, ac.targetPos, w);
      ac.finalLook.lerpVectors(ac.baseLook, ac.targetLook, w);
      camera.lookAt(ac.finalLook);

      if (camera instanceof THREE.PerspectiveCamera) {
        const nextFov = THREE.MathUtils.lerp(46, journey.fov, w);
        if (Math.abs(camera.fov - nextFov) > 0.01) {
          camera.fov = nextFov;
          camera.updateProjectionMatrix();
        }
      }
    } else {
      camera.position.copy(ac.basePos);
      camera.lookAt(ac.baseLook);
      if (camera instanceof THREE.PerspectiveCamera && Math.abs(camera.fov - 46) > 0.02) {
        camera.fov = 46;
        camera.updateProjectionMatrix();
      }
    }

    camera.updateMatrixWorld();
  });

  return (
    <>
      <color attach="background" args={["#04060c"]} />
      <fog attach="fog" args={["#04060c", 12, 34]} />

      <AtmosphericLighting runtimeRef={runtimeRef} />
      <AuroraField runtimeRef={runtimeRef} />
      <PerspectiveGrid runtimeRef={runtimeRef} />
      <ParticleUniverse isMobile={isMobile} runtimeRef={runtimeRef} />
      <EnergyTrails isMobile={isMobile} runtimeRef={runtimeRef} />
      <AySignatureMonogram
        runtimeRef={runtimeRef}
        isMobile={isMobile}
        shouldAnimate={shouldAnimate}
      />
      <HeroDimensionalStage
        runtimeRef={runtimeRef}
        isMobile={isMobile}
        shouldAnimate={shouldAnimate}
      />
      <ExperienceMeridian isMobile={isMobile} runtimeRef={runtimeRef} />
      <TechArsenalNetwork
        shouldAnimate={shouldAnimate}
        isMobile={isMobile}
        graph={arsenalGraph}
      />
    </>
  );
}

interface SceneProps {
  active?: boolean;
  isMobile?: boolean;
  flowStateRef: React.MutableRefObject<FlowSceneState>;
  scrollSignalRef?: React.MutableRefObject<(() => void) | null>;
  skills?: PublicCmsSkillCategory[];
}

export default function Scene({
  active = true,
  isMobile = false,
  flowStateRef,
  scrollSignalRef,
  skills = [],
}: SceneProps) {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const shouldAnimate = active && !prefersReducedMotion;

  return (
    <Canvas
      dpr={[1, 1.5]}
      frameloop={shouldAnimate ? "always" : "demand"}
      camera={{ position: [0, 0.38, 9.4], fov: 46, near: 0.1, far: 75 }}
      gl={{
        antialias: true,
        powerPreference: "high-performance",
        toneMapping: THREE.ACESFilmicToneMapping,
        toneMappingExposure: 1.0,
      }}
      style={{ width: "100%", height: "100%", pointerEvents: "none" }}
    >
      <DigitalUniverseRig
        shouldAnimate={shouldAnimate}
        isMobile={isMobile}
        flowStateRef={flowStateRef}
        scrollSignalRef={scrollSignalRef}
        skills={skills}
      />
    </Canvas>
  );
}
