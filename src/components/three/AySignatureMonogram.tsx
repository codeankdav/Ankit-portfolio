"use client";

import React, { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { Font, type FontData } from "three/examples/jsm/loaders/FontLoader.js";
import { TextGeometry } from "three/examples/jsm/geometries/TextGeometry.js";
import heroTypefaceData from "./heroTypeface.json";
import { arsenalRuntime } from "./arsenalNetworkData";

export interface AySignatureRuntime {
  chapter: number;
  progress: number;
  simTime: number;
  pointerX: number;
  pointerY: number;
}

interface ChapterPose {
  x: number;
  y: number;
  z: number;
  rotY: number;
  rotX: number;
  scale: number;
  intensity: number;
  corridorX: number;
  corridorY: number;
  corridorRx: number;
  corridorRy: number;
  corridorStrength: number;
}

// Carefully composed positions across all 6 chapters so AY commands negative space cleanly
const CHAPTER_POSES: readonly ChapterPose[] = [
  // 0: Hero — centered-right behind perspective horizon without CODE/DESIGN/TECH hiding Y
  {
    x: 2.15,
    y: 0.48,
    z: -2.05,
    rotY: -0.18,
    rotX: 0.04,
    scale: 1.08,
    intensity: 1.0,
    corridorX: -0.48,
    corridorY: 0.02,
    corridorRx: 0.46,
    corridorRy: 0.54,
    corridorStrength: 0.45,
  },
  // 1: About — luminous presence framing right upper quadrant above bio pills
  {
    x: 2.75,
    y: 0.88,
    z: -3.2,
    rotY: -0.16,
    rotX: 0.04,
    scale: 0.96,
    intensity: 0.72,
    corridorX: -0.1,
    corridorY: -0.04,
    corridorRx: 0.62,
    corridorRy: 0.62,
    corridorStrength: 0.42,
  },
  // 2: Skills / Technical Arsenal — sculptural depth emblem framing top-right constellation
  {
    x: 2.7,
    y: 0.78,
    z: -5.2,
    rotY: -0.14,
    rotX: 0.03,
    scale: 1.15,
    intensity: 0.66,
    corridorX: -0.04,
    corridorY: 0.36,
    corridorRx: 0.56,
    corridorRy: 0.42,
    corridorStrength: 0.38,
  },
  // 3: Projects — bold illuminated AY framing SELECTED WORK sky & right-upper stage
  {
    x: 2.55,
    y: 0.86,
    z: -2.35,
    rotY: -0.18,
    rotX: 0.04,
    scale: 1.12,
    intensity: 0.88,
    corridorX: -0.24,
    corridorY: -0.18,
    corridorRx: 0.58,
    corridorRy: 0.56,
    corridorStrength: 0.44,
  },
  // 4: Experience — balanced left-upper anchor clear of timeline spine & certs
  {
    x: -2.45,
    y: 0.72,
    z: -2.85,
    rotY: 0.16,
    rotX: 0.04,
    scale: 1.0,
    intensity: 0.74,
    corridorX: 0.1,
    corridorY: -0.08,
    corridorRx: 0.62,
    corridorRy: 0.58,
    corridorStrength: 0.44,
  },
  // 5: Let's Connect — commanding signature behind "LET'S CREATE / SOMETHING / EXTRAORDINARY."
  {
    x: 2.45,
    y: 0.74,
    z: -2.0,
    rotY: -0.18,
    rotX: 0.04,
    scale: 1.14,
    intensity: 0.94,
    corridorX: -0.32,
    corridorY: -0.12,
    corridorRx: 0.52,
    corridorRy: 0.54,
    corridorStrength: 0.4,
  },
];

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function samplePose(chapter: number, out: ChapterPose): void {
  const c = Math.max(0, Math.min(5, chapter));
  const i0 = Math.min(4, Math.floor(c));
  const i1 = i0 + 1;
  const raw = c - i0;
  const t = raw * raw * raw * (raw * (raw * 6 - 15) + 10);
  const a = CHAPTER_POSES[i0];
  const b = CHAPTER_POSES[i1];

  out.x = lerp(a.x, b.x, t);
  out.y = lerp(a.y, b.y, t);
  out.z = lerp(a.z, b.z, t);
  out.rotY = lerp(a.rotY, b.rotY, t);
  out.rotX = lerp(a.rotX, b.rotX, t);
  out.scale = lerp(a.scale, b.scale, t);
  out.intensity = lerp(a.intensity, b.intensity, t);
  out.corridorX = lerp(a.corridorX, b.corridorX, t);
  out.corridorY = lerp(a.corridorY, b.corridorY, t);
  out.corridorRx = lerp(a.corridorRx, b.corridorRx, t);
  out.corridorRy = lerp(a.corridorRy, b.corridorRy, t);
  out.corridorStrength = lerp(a.corridorStrength, b.corridorStrength, t);
}

const AY_HALO_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const AY_HALO_FRAGMENT = /* glsl */ `
  uniform float uIntensity;
  uniform float uSweep;
  varying vec2 vUv;

  void main() {
    vec2 centered = (vUv - 0.5) * vec2(1.5, 2.05);
    float d = length(centered);
    float inner = exp(-d * d * 3.4);
    float outer = exp(-d * d * 1.45);
    float edgeFade =
      smoothstep(0.0, 0.24, vUv.x) *
      (1.0 - smoothstep(0.76, 1.0, vUv.x)) *
      smoothstep(0.0, 0.24, vUv.y) *
      (1.0 - smoothstep(0.76, 1.0, vUv.y));
    float shimmer = 0.92 + 0.08 * sin(uSweep * 1.5);
    vec3 col = mix(vec3(0.08, 0.25, 0.54), vec3(0.16, 0.68, 0.96), inner);
    float alpha = (inner * 0.24 + outer * 0.14) * edgeFade * uIntensity * shimmer;
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.34));
  }
`;

const AY_FILL_VERTEX = /* glsl */ `
  varying vec3 vLocalPos;
  varying vec3 vNormalDir;
  varying vec3 vViewDir;
  varying vec4 vClipPos;

  void main() {
    vLocalPos = position;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vNormalDir = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);
    vClipPos = projectionMatrix * mvPos;
    gl_Position = vClipPos;
  }
`;

const AY_FILL_FRAGMENT = /* glsl */ `
  uniform float uSweep;
  uniform float uScrollGlow;
  uniform float uIntensity;
  uniform float uEnter;
  uniform vec4 uCorridor;
  uniform float uCorridorStrength;

  varying vec3 vLocalPos;
  varying vec3 vNormalDir;
  varying vec3 vViewDir;
  varying vec4 vClipPos;

  void main() {
    vec2 ndc = vClipPos.xy / max(0.001, vClipPos.w);
    vec2 d = (ndc - uCorridor.xy) / max(vec2(0.08), uCorridor.zw);
    float maskDist = length(d);
    float localAtten = mix(1.0 - uCorridorStrength, 1.0, smoothstep(0.3, 1.16, maskDist));

    vec3 n = normalize(vNormalDir);
    vec3 v = normalize(vViewDir);
    float ndv = max(0.0, abs(dot(n, v)));
    float fresnel = pow(1.0 - ndv, 1.85);

    // Directional studio reflection for brushed metallic silver depth
    float studioKey = clamp(dot(n, normalize(vec3(0.42, 0.65, 0.62))) * 0.5 + 0.5, 0.0, 1.0);
    float metallicGrad = clamp((vLocalPos.y + 1.4) / 2.8, 0.0, 1.0);

    // Crisp animated light sweep traveling diagonally across letter contours
    float sweepCoord = vLocalPos.x * 0.32 + vLocalPos.y * 0.24;
    float sweepBand = exp(-pow((sweepCoord - uSweep) * 2.4, 2.0));

    vec3 brushedSilverDark = vec3(0.16, 0.25, 0.38);
    vec3 brushedSilverBright = vec3(0.56, 0.71, 0.88);
    vec3 cyanRim = vec3(0.24, 0.80, 1.0);
    vec3 specularWhite = vec3(0.92, 0.98, 1.0);

    vec3 surfaceCol = mix(brushedSilverDark, brushedSilverBright, studioKey * 0.68 + metallicGrad * 0.32);
    surfaceCol = mix(surfaceCol, cyanRim, fresnel * 0.72 + uScrollGlow * 0.14);
    surfaceCol = mix(surfaceCol, specularWhite, sweepBand * 0.72);

    float alpha = (0.30 + fresnel * 0.32 + sweepBand * 0.34) * uIntensity * uEnter * localAtten;
    gl_FragColor = vec4(surfaceCol, clamp(alpha, 0.0, 0.72));
  }
`;

const AY_EDGE_VERTEX = /* glsl */ `
  varying vec3 vLocalPos;
  varying vec4 vClipPos;

  void main() {
    vLocalPos = position;
    vClipPos = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = vClipPos;
  }
`;

const AY_EDGE_FRAGMENT = /* glsl */ `
  uniform float uSweep;
  uniform float uScrollGlow;
  uniform float uIntensity;
  uniform float uEnter;
  uniform float uIsEcho;
  uniform vec4 uCorridor;
  uniform float uCorridorStrength;

  varying vec3 vLocalPos;
  varying vec4 vClipPos;

  void main() {
    vec2 ndc = vClipPos.xy / max(0.001, vClipPos.w);
    vec2 d = (ndc - uCorridor.xy) / max(vec2(0.08), uCorridor.zw);
    float maskDist = length(d);
    float localAtten = mix(1.0 - uCorridorStrength * 0.82, 1.0, smoothstep(0.3, 1.15, maskDist));

    float sweepCoord = vLocalPos.x * 0.32 + vLocalPos.y * 0.24;
    float sweepBand = exp(-pow((sweepCoord - uSweep) * 2.2, 2.0));

    vec3 silverOutline = vec3(0.82, 0.92, 1.0);
    vec3 cyanEdge = vec3(0.36, 0.88, 1.0);
    vec3 col = mix(silverOutline, cyanEdge, 0.36 + uIsEcho * 0.56 + uScrollGlow * 0.14);
    col = mix(col, vec3(0.96, 0.99, 1.0), sweepBand * 0.82);

    float baseOpacity = mix(0.86, 0.42, uIsEcho);
    float alpha = (baseOpacity + sweepBand * mix(0.24, 0.18, uIsEcho)) * uIntensity * uEnter * localAtten;
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.96));
  }
`;

export default function AySignatureMonogram<T extends AySignatureRuntime>({
  runtimeRef,
  isMobile,
  shouldAnimate,
}: {
  runtimeRef: React.MutableRefObject<T>;
  isMobile: boolean;
  shouldAnimate: boolean;
}) {
  const { size } = useThree();
  const groupRef = useRef<THREE.Group>(null);
  const haloMatRef = useRef<THREE.ShaderMaterial>(null);
  const fillMatRef = useRef<THREE.ShaderMaterial>(null);
  const edgeMatRef = useRef<THREE.ShaderMaterial>(null);
  const edgeOffsetMatRef = useRef<THREE.ShaderMaterial>(null);
  const echoMatRef = useRef<THREE.ShaderMaterial>(null);

  const scratch = useRef({
    entrance: shouldAnimate ? 0 : 1,
    pose: { ...CHAPTER_POSES[0] },
  });

  const geos = useMemo(() => {
    const font = new Font(heroTypefaceData as unknown as FontData);
    const body = new TextGeometry("AY", {
      font,
      size: 2.86,
      depth: 0.22,
      curveSegments: 10,
      bevelEnabled: true,
      bevelThickness: 0.022,
      bevelSize: 0.015,
      bevelSegments: 3,
    });
    body.center();
    body.computeVertexNormals();

    const edges = new THREE.EdgesGeometry(body, 26);
    const haloPlane = new THREE.PlaneGeometry(12.2, 7.2);
    return { body, edges, haloPlane };
  }, []);

  useEffect(() => {
    return () => {
      geos.body.dispose();
      geos.edges.dispose();
      geos.haloPlane.dispose();
    };
  }, [geos]);

  const haloUniforms = useMemo(
    () => ({
      uIntensity: { value: 1.0 },
      uSweep: { value: 0 },
    }),
    []
  );

  const fillUniforms = useMemo(
    () => ({
      uSweep: { value: -1.4 },
      uScrollGlow: { value: 0 },
      uIntensity: { value: 1.0 },
      uEnter: { value: 1 },
      uCorridor: { value: new THREE.Vector4(-0.48, 0.02, 0.46, 0.54) },
      uCorridorStrength: { value: 0.45 },
    }),
    []
  );

  const edgeUniforms = useMemo(
    () => ({
      uSweep: { value: -1.4 },
      uScrollGlow: { value: 0 },
      uIntensity: { value: 1.0 },
      uEnter: { value: 1 },
      uIsEcho: { value: 0 },
      uCorridor: { value: new THREE.Vector4(-0.48, 0.02, 0.46, 0.54) },
      uCorridorStrength: { value: 0.45 },
    }),
    []
  );

  const edgeOffsetUniforms = useMemo(
    () => ({
      uSweep: { value: -1.4 },
      uScrollGlow: { value: 0 },
      uIntensity: { value: 1.0 },
      uEnter: { value: 1 },
      uIsEcho: { value: 0.35 },
      uCorridor: { value: new THREE.Vector4(-0.48, 0.02, 0.46, 0.54) },
      uCorridorStrength: { value: 0.45 },
    }),
    []
  );

  const echoUniforms = useMemo(
    () => ({
      uSweep: { value: -1.4 },
      uScrollGlow: { value: 0 },
      uIntensity: { value: 1.0 },
      uEnter: { value: 1 },
      uIsEcho: { value: 1 },
      uCorridor: { value: new THREE.Vector4(-0.48, 0.02, 0.46, 0.54) },
      uCorridorStrength: { value: 0.45 },
    }),
    []
  );

  useFrame((_, rawDelta) => {
    const grp = groupRef.current;
    if (!grp) return;

    const rt = runtimeRef.current;
    const st = scratch.current;
    const dt = Math.min(0.05, Math.max(0.001, rawDelta));
    const follow = shouldAnimate ? 1 - Math.exp(-dt * 5.2) : 1;

    if (shouldAnimate && st.entrance < 1) {
      st.entrance = Math.min(1, st.entrance + dt / 0.85);
    } else if (!shouldAnimate) {
      st.entrance = 1;
    }
    const enterEase = 1 - Math.pow(1 - st.entrance, 3);

    samplePose(rt.chapter, st.pose);
    const p = st.pose;

    const narrow = isMobile || size.width < 900;
    const targetX = narrow ? p.x * 0.1 : p.x;
    const targetY = narrow ? p.y + 0.34 : p.y;
    const targetZ = narrow ? p.z - 0.85 : p.z;
    const targetScale = (narrow ? 0.62 : 1.0) * p.scale;

    const arsenalFade = 1 - Math.min(0.48, arsenalRuntime.visibility * 0.48);
    const finalIntensity = p.intensity * arsenalFade;

    const parX = shouldAnimate ? rt.pointerX * 0.2 : 0;
    const parY = shouldAnimate ? rt.pointerY * 0.14 : 0;
    const driftY = shouldAnimate ? Math.sin(rt.simTime * 0.28) * 0.05 : 0;
    const driftRotY = shouldAnimate ? Math.sin(rt.simTime * 0.18) * 0.036 : 0;

    grp.position.x = THREE.MathUtils.lerp(grp.position.x, targetX + parX, follow);
    grp.position.y = THREE.MathUtils.lerp(grp.position.y, targetY + parY + driftY, follow);
    grp.position.z = THREE.MathUtils.lerp(grp.position.z, targetZ, follow);
    grp.rotation.y = THREE.MathUtils.lerp(grp.rotation.y, p.rotY + driftRotY + rt.pointerX * 0.08, follow);
    grp.rotation.x = THREE.MathUtils.lerp(grp.rotation.x, p.rotX - rt.pointerY * 0.05, follow);
    const nextScale = THREE.MathUtils.lerp(grp.scale.x, targetScale, follow);
    grp.scale.setScalar(nextScale);

    // Slow, elegant diagonal light sweep across contours + scroll-responsive pulse
    const sweepCoord = shouldAnimate ? (((rt.simTime * 0.15) % 1) * 3.2 - 1.6) : 0.1;
    const scrollGlow = Math.sin(rt.progress * Math.PI * 5) * 0.35 + 0.45;

    if (haloMatRef.current) {
      haloMatRef.current.uniforms.uIntensity.value = finalIntensity * enterEase;
      haloMatRef.current.uniforms.uSweep.value = sweepCoord;
    }

    const matList = [fillMatRef.current, edgeMatRef.current, edgeOffsetMatRef.current, echoMatRef.current];
    for (const mat of matList) {
      if (!mat) continue;
      mat.uniforms.uSweep.value = sweepCoord;
      mat.uniforms.uScrollGlow.value = scrollGlow;
      mat.uniforms.uIntensity.value = finalIntensity;
      mat.uniforms.uEnter.value = enterEase;
      mat.uniforms.uCorridor.value.set(
        narrow ? 0 : p.corridorX,
        p.corridorY,
        narrow ? 0.8 : p.corridorRx,
        p.corridorRy
      );
      mat.uniforms.uCorridorStrength.value = p.corridorStrength;
    }
  });

  return (
    <group ref={groupRef} position={[2.15, 0.48, -2.05]} rotation={[0.04, -0.18, 0]} renderOrder={-4}>
      <mesh geometry={geos.haloPlane} position={[0, 0, -0.45]}>
        <shaderMaterial
          ref={haloMatRef}
          vertexShader={AY_HALO_VERTEX}
          fragmentShader={AY_HALO_FRAGMENT}
          uniforms={haloUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
      <mesh geometry={geos.body}>
        <shaderMaterial
          ref={fillMatRef}
          vertexShader={AY_FILL_VERTEX}
          fragmentShader={AY_FILL_FRAGMENT}
          uniforms={fillUniforms}
          transparent
          depthWrite={false}
        />
      </mesh>
      {/* Multi-edge contour shell for crisp silver-blue stroke weight */}
      <lineSegments geometry={geos.edges} position={[0, 0, 0.016]}>
        <shaderMaterial
          ref={edgeMatRef}
          vertexShader={AY_EDGE_VERTEX}
          fragmentShader={AY_EDGE_FRAGMENT}
          uniforms={edgeUniforms}
          transparent
          depthWrite={false}
        />
      </lineSegments>
      <lineSegments geometry={geos.edges} position={[-0.012, 0.012, 0.022]} scale={1.003}>
        <shaderMaterial
          ref={edgeOffsetMatRef}
          vertexShader={AY_EDGE_VERTEX}
          fragmentShader={AY_EDGE_FRAGMENT}
          uniforms={edgeOffsetUniforms}
          transparent
          depthWrite={false}
        />
      </lineSegments>
      <lineSegments geometry={geos.edges} position={[0.06, -0.05, -0.09]}>
        <shaderMaterial
          ref={echoMatRef}
          vertexShader={AY_EDGE_VERTEX}
          fragmentShader={AY_EDGE_FRAGMENT}
          uniforms={echoUniforms}
          transparent
          depthWrite={false}
        />
      </lineSegments>
    </group>
  );
}
