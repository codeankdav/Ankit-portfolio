"use client";

import React, { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { Font, type FontData } from "three/examples/jsm/loaders/FontLoader.js";
import { TextGeometry } from "three/examples/jsm/geometries/TextGeometry.js";
import heroTypefaceData from "./heroTypeface.json";
import { arsenalRuntime } from "./arsenalNetworkData";
import {
  HERO_TRIAD_ITEMS,
  heroStageRuntime,
  type HeroTriadId,
} from "./heroStageRuntime";

export interface HeroStageRuntime {
  progress: number;
  simTime: number;
  pointerX: number;
  pointerY: number;
  profile: {
    weights: {
      hero: number;
      about: number;
    };
  };
}

const BACKLIGHT_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const BACKLIGHT_FRAGMENT = /* glsl */ `
  uniform vec3 uColorCore;
  uniform vec3 uColorRim;
  uniform float uIntensity;
  uniform float uPulse;
  varying vec2 vUv;

  void main() {
    vec2 centered = (vUv - 0.5) * vec2(1.45, 1.85);
    float dist = length(centered);
    float core = exp(-dist * dist * 3.1);
    float halo = exp(-dist * dist * 1.15);
    vec3 col = mix(uColorRim, uColorCore, core);
    float alpha = (core * 0.52 + halo * 0.28) * uIntensity * (0.94 + 0.06 * sin(uPulse));
    gl_FragColor = vec4(col * alpha, alpha);
  }
`;

function buildStudioReflectionTexture(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color("#0c182c");

  const overheadPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(16, 6),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color("#f8fafc").multiplyScalar(1.9),
      side: THREE.DoubleSide,
    })
  );
  overheadPanel.position.set(0, 8, 2);
  overheadPanel.rotation.x = Math.PI / 2;
  envScene.add(overheadPanel);

  const frontSoftbox = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 9),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color("#e2e8f0").multiplyScalar(1.3),
      side: THREE.DoubleSide,
    })
  );
  frontSoftbox.position.set(0, 1, 9);
  envScene.add(frontSoftbox);

  const cyanStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(3.6, 12),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color("#38bdf8").multiplyScalar(2.1),
      side: THREE.DoubleSide,
    })
  );
  cyanStrip.position.set(9, 1.2, 1.5);
  cyanStrip.rotation.y = -Math.PI / 2;
  envScene.add(cyanStrip);

  const renderTarget = pmrem.fromScene(envScene, 0.04);

  [overheadPanel, frontSoftbox, cyanStrip].forEach((m) => {
    m.geometry.dispose();
    (m.material as THREE.Material).dispose();
  });
  pmrem.dispose();

  return renderTarget.texture;
}

function buildCenteredTextGeometry(
  font: Font,
  text: string,
  options: {
    size: number;
    depth: number;
    bevelThickness?: number;
    bevelSize?: number;
    curveSegments?: number;
  }
): THREE.BufferGeometry {
  const geo = new TextGeometry(text, {
    font,
    size: options.size,
    depth: options.depth,
    curveSegments: options.curveSegments ?? 6,
    bevelEnabled: true,
    bevelThickness: options.bevelThickness ?? 0.011,
    bevelSize: options.bevelSize ?? 0.008,
    bevelSegments: 2,
  });
  geo.center();
  geo.computeVertexNormals();
  return geo;
}

export default function HeroDimensionalStage<T extends HeroStageRuntime>({
  runtimeRef,
  isMobile,
  shouldAnimate,
}: {
  runtimeRef: React.MutableRefObject<T>;
  isMobile: boolean;
  shouldAnimate: boolean;
}) {
  const { gl, camera, size } = useThree();

  const rootRef = useRef<THREE.Group>(null);
  const sculptureRef = useRef<THREE.Group>(null);
  const codeWordRef = useRef<THREE.Mesh>(null);
  const designWordRef = useRef<THREE.Mesh>(null);
  const techWordRef = useRef<THREE.Mesh>(null);
  const arcRef = useRef<THREE.Mesh>(null);
  const sweepLightRef = useRef<THREE.PointLight>(null);

  const backlightMeshRef = useRef<THREE.Mesh>(null);
  const backlightMatRef = useRef<THREE.ShaderMaterial>(null);

  const codeMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const codeEdgeMatRef = useRef<THREE.LineBasicMaterial>(null);
  const designMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const designEdgeMatRef = useRef<THREE.LineBasicMaterial>(null);
  const techMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const techEdgeMatRef = useRef<THREE.LineBasicMaterial>(null);
  const arcMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const railMatRef = useRef<THREE.LineBasicMaterial>(null);

  const scratch = useRef({
    entrance: shouldAnimate ? 0 : 1,
    hoverCode: 0,
    hoverDesign: 0,
    hoverTech: 0,
    worldPos: new THREE.Vector3(),
    projPos: new THREE.Vector3(),
  });

  const envMap = useMemo(() => buildStudioReflectionTexture(gl), [gl]);

  useEffect(() => {
    return () => {
      envMap.dispose();
    };
  }, [envMap]);

  const geos = useMemo(() => {
    const font = new Font(heroTypefaceData as unknown as FontData);

    const codeWord = buildCenteredTextGeometry(font, "CODE", {
      size: 0.56,
      depth: 0.08,
    });
    const codeEdges = new THREE.EdgesGeometry(codeWord, 36);

    const designWord = buildCenteredTextGeometry(font, "DESIGN", {
      size: 0.66,
      depth: 0.095,
    });
    const designEdges = new THREE.EdgesGeometry(designWord, 36);

    const techWord = buildCenteredTextGeometry(font, "TECH", {
      size: 0.54,
      depth: 0.08,
    });
    const techEdges = new THREE.EdgesGeometry(techWord, 36);

    const arc = new THREE.TorusGeometry(2.14, 0.008, 8, 96, Math.PI * 1.38);

    const railPts = new Float32Array([
      -2.35, 0.0, -0.45,  2.35, 0.0, -0.45,
       0.0, -1.75, -0.45, 0.0, 1.75, -0.45,
      -1.65, 1.35,  0.22, -1.35, 1.35, 0.22,
       1.35, -1.25, 0.22,  1.68, -1.25, 0.22,
    ]);
    const rails = new THREE.BufferGeometry();
    rails.setAttribute("position", new THREE.BufferAttribute(railPts, 3));

    return {
      codeWord,
      codeEdges,
      designWord,
      designEdges,
      techWord,
      techEdges,
      arc,
      rails,
    };
  }, []);

  useEffect(() => {
    return () => {
      geos.codeWord.dispose();
      geos.codeEdges.dispose();
      geos.designWord.dispose();
      geos.designEdges.dispose();
      geos.techWord.dispose();
      geos.techEdges.dispose();
      geos.arc.dispose();
      geos.rails.dispose();
    };
  }, [geos]);

  const backlightUniforms = useMemo(
    () => ({
      uColorCore: { value: new THREE.Color("#22d3ee") },
      uColorRim: { value: new THREE.Color("#1d4ed8") },
      uIntensity: { value: 0.34 },
      uPulse: { value: 0 },
    }),
    []
  );

  useFrame((_, rawDelta) => {
    const root = rootRef.current;
    const grp = sculptureRef.current;
    if (!root || !grp) return;

    const rt = runtimeRef.current;
    const st = scratch.current;
    const wHero = rt.profile.weights.hero;
    const wAbout = rt.profile.weights.about;
    const arsenalFade = 1 - Math.min(1, arsenalRuntime.visibility * 1.5);
    const strength = Math.max(0, Math.min(1, (wHero + wAbout * 0.05) * arsenalFade));

    root.visible = strength > 0.02;
    if (!root.visible) {
      heroStageRuntime.hitTargets.forEach((btn) => {
        btn.style.pointerEvents = "none";
      });
      return;
    }

    const dt = Math.min(0.05, Math.max(0.001, rawDelta));
    const follow = shouldAnimate ? 1 - Math.exp(-dt * 6.5) : 1;

    if (shouldAnimate && st.entrance < 1) {
      st.entrance = Math.min(1, st.entrance + dt / 0.95);
    } else if (!shouldAnimate) {
      st.entrance = 1;
    }
    const enterEase = 1 - Math.pow(1 - st.entrance, 3);

    const hov = heroStageRuntime.hoveredId;
    st.hoverCode = THREE.MathUtils.lerp(st.hoverCode, hov === "code" ? 1 : 0, follow);
    st.hoverDesign = THREE.MathUtils.lerp(st.hoverDesign, hov === "design" ? 1 : 0, follow);
    st.hoverTech = THREE.MathUtils.lerp(st.hoverTech, hov === "tech" ? 1 : 0, follow);

    // Original asymmetric right positioning + gentle scroll glide into About
    const showTriad = !isMobile && size.width >= 900;
    grp.visible = showTriad && strength > 0.03;

    const targetX = 3.92 - wAbout * 5.2;
    const targetY = 0.02 + wAbout * 0.25;
    const targetZ = (0.85 - wAbout * 2.15) - (1 - enterEase) * 0.35;

    grp.position.x = THREE.MathUtils.lerp(grp.position.x, targetX + rt.pointerX * 0.25, follow);
    grp.position.y = THREE.MathUtils.lerp(grp.position.y, targetY + rt.pointerY * 0.16, follow);
    grp.position.z = THREE.MathUtils.lerp(grp.position.z, targetZ, follow);
    grp.scale.setScalar(0.84 * (0.8 + strength * 0.2));

    if (shouldAnimate) {
      const targetRotY =
        -0.24 + rt.pointerX * 0.18 - rt.progress * 1.25 + Math.sin(rt.simTime * 0.22) * 0.04;
      const targetRotX = 0.07 - rt.pointerY * 0.11 + Math.cos(rt.simTime * 0.18) * 0.025;
      grp.rotation.y = THREE.MathUtils.lerp(grp.rotation.y, targetRotY, follow);
      grp.rotation.x = THREE.MathUtils.lerp(grp.rotation.x, targetRotX, follow);
    } else {
      grp.rotation.y = -0.24;
      grp.rotation.x = 0.07;
    }

    const codeSpec = HERO_TRIAD_ITEMS[0];
    const designSpec = HERO_TRIAD_ITEMS[1];
    const techSpec = HERO_TRIAD_ITEMS[2];

    if (codeWordRef.current) {
      const drift = shouldAnimate ? Math.sin(rt.simTime * 0.3) * 0.04 + rt.pointerX * 0.07 : 0;
      codeWordRef.current.position.x = THREE.MathUtils.lerp(
        codeWordRef.current.position.x,
        codeSpec.position[0] + drift,
        follow
      );
      codeWordRef.current.position.z = THREE.MathUtils.lerp(
        codeWordRef.current.position.z,
        codeSpec.position[2] + st.hoverCode * 0.18,
        follow
      );
      codeWordRef.current.scale.setScalar(1 + st.hoverCode * 0.045);
    }

    if (designWordRef.current) {
      const drift = shouldAnimate ? Math.cos(rt.simTime * 0.26) * 0.035 + rt.pointerX * 0.12 : 0;
      designWordRef.current.position.x = THREE.MathUtils.lerp(
        designWordRef.current.position.x,
        designSpec.position[0] + drift,
        follow
      );
      designWordRef.current.position.z = THREE.MathUtils.lerp(
        designWordRef.current.position.z,
        designSpec.position[2] + st.hoverDesign * 0.2,
        follow
      );
      designWordRef.current.scale.setScalar(1 + st.hoverDesign * 0.05);
    }

    if (techWordRef.current) {
      const drift = shouldAnimate ? Math.sin(rt.simTime * 0.34 + 1.4) * 0.04 + rt.pointerX * 0.16 : 0;
      techWordRef.current.position.x = THREE.MathUtils.lerp(
        techWordRef.current.position.x,
        techSpec.position[0] + drift,
        follow
      );
      techWordRef.current.position.z = THREE.MathUtils.lerp(
        techWordRef.current.position.z,
        techSpec.position[2] + st.hoverTech * 0.18,
        follow
      );
      techWordRef.current.scale.setScalar(1 + st.hoverTech * 0.045);
    }

    if (arcRef.current && shouldAnimate) {
      arcRef.current.rotation.z = 0.45 + rt.simTime * 0.08 + rt.progress * 0.75;
    }

    if (sweepLightRef.current) {
      const hasHover = Math.max(st.hoverCode, st.hoverDesign, st.hoverTech);
      const targetLx =
        hasHover > 0.05
          ? st.hoverCode * codeSpec.position[0] +
            st.hoverDesign * designSpec.position[0] +
            st.hoverTech * techSpec.position[0]
          : Math.sin(rt.simTime * 0.55) * 2.5;
      const targetLy =
        hasHover > 0.05
          ? st.hoverCode * codeSpec.position[1] +
            st.hoverDesign * designSpec.position[1] +
            st.hoverTech * techSpec.position[1]
          : 0.65 + Math.cos(rt.simTime * 0.4) * 0.4;

      sweepLightRef.current.position.x = THREE.MathUtils.lerp(
        sweepLightRef.current.position.x,
        targetLx,
        follow
      );
      sweepLightRef.current.position.y = THREE.MathUtils.lerp(
        sweepLightRef.current.position.y,
        targetLy,
        follow
      );
      sweepLightRef.current.intensity = (4.4 + hasHover * 2.2) * strength * enterEase;
    }

    // Backlight behind the DOM headline
    if (backlightMeshRef.current && backlightMatRef.current) {
      backlightMeshRef.current.position.x = isMobile ? 0.0 : -2.35 - wAbout * 0.9;
      backlightMeshRef.current.position.y = isMobile ? 0.55 : 0.28 - wAbout * 0.35;
      backlightMatRef.current.uniforms.uIntensity.value =
        (isMobile ? 0.22 : 0.34) * strength;
      if (shouldAnimate) {
        backlightMatRef.current.uniforms.uPulse.value = rt.simTime * 0.65;
      }
    }

    // Luminous silver-white & soft warm-white materials + subtle hover boost
    const fgAlpha = strength * enterEase;

    if (codeMatRef.current) {
      codeMatRef.current.opacity = fgAlpha;
      codeMatRef.current.emissiveIntensity = 0.78 + st.hoverCode * 0.45;
    }
    if (codeEdgeMatRef.current) {
      codeEdgeMatRef.current.opacity = fgAlpha * (0.65 + st.hoverCode * 0.35);
    }

    if (designMatRef.current) {
      designMatRef.current.opacity = fgAlpha;
      designMatRef.current.emissiveIntensity = 0.86 + st.hoverDesign * 0.42;
    }
    if (designEdgeMatRef.current) {
      designEdgeMatRef.current.opacity = fgAlpha * (0.48 + st.hoverDesign * 0.45);
    }

    if (techMatRef.current) {
      techMatRef.current.opacity = fgAlpha;
      techMatRef.current.emissiveIntensity = 0.8 + st.hoverTech * 0.45;
    }
    if (techEdgeMatRef.current) {
      techEdgeMatRef.current.opacity = fgAlpha * (0.68 + st.hoverTech * 0.32);
    }

    if (arcMatRef.current) {
      arcMatRef.current.opacity =
        fgAlpha * (0.22 + (st.hoverCode + st.hoverDesign + st.hoverTech) * 0.14);
    }
    if (railMatRef.current) {
      railMatRef.current.opacity =
        fgAlpha * (0.16 + (st.hoverCode + st.hoverDesign + st.hoverTech) * 0.12);
    }

    // Keep transparent hover targets aligned over CODE / DESIGN / TECH on desktop
    const meshMap: Record<HeroTriadId, THREE.Mesh | null> = {
      code: codeWordRef.current,
      design: designWordRef.current,
      tech: techWordRef.current,
    };

    HERO_TRIAD_ITEMS.forEach((item) => {
      const btn = heroStageRuntime.hitTargets.get(item.id);
      const mesh = meshMap[item.id];
      if (!btn) return;

      if (!showTriad || !mesh || strength < 0.4) {
        btn.style.pointerEvents = "none";
        return;
      }

      mesh.getWorldPosition(st.worldPos);
      st.projPos.copy(st.worldPos).project(camera);
      if (st.projPos.z < -1 || st.projPos.z > 1) {
        btn.style.pointerEvents = "none";
        return;
      }

      const sx = (st.projPos.x * 0.5 + 0.5) * size.width;
      const sy = (-st.projPos.y * 0.5 + 0.5) * size.height;
      btn.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
      btn.style.pointerEvents = "auto";
    });
  });

  return (
    <group ref={rootRef}>
      {/* Atmospheric Radial Backlight behind Left Headline */}
      <mesh ref={backlightMeshRef} position={[-2.35, 0.28, -4.4]}>
        <planeGeometry args={[12.5, 8.6]} />
        <shaderMaterial
          ref={backlightMatRef}
          vertexShader={BACKLIGHT_VERTEX}
          fragmentShader={BACKLIGHT_FRAGMENT}
          uniforms={backlightUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>

      {/* Preserved Stacked Right-Side Architectural Composition */}
      <group ref={sculptureRef} position={[3.45, 0.12, 0.72]}>
        <ambientLight intensity={0.62} color="#e0f2fe" />
        <directionalLight position={[1.8, 3.6, 5.2]} intensity={2.65} color="#ffffff" />
        <directionalLight position={[-3.4, -1.6, 2.6]} intensity={1.15} color="#7dd3fc" />
        <pointLight
          ref={sweepLightRef}
          position={[0, 0.7, 2.4]}
          intensity={4.4}
          distance={9.5}
          decay={1.5}
          color="#67e8f9"
        />

        {/* CODE — Luminous Silver-White with Restrained Cyan Highlight */}
        <mesh ref={codeWordRef} geometry={geos.codeWord} position={[...HERO_TRIAD_ITEMS[0].position]}>
          <meshStandardMaterial
            ref={codeMatRef}
            color="#f8fafc"
            emissive="#7dd3fc"
            emissiveIntensity={0.78}
            metalness={0.12}
            roughness={0.28}
            envMap={envMap}
            envMapIntensity={1.4}
            fog={false}
            transparent
            opacity={1}
          />
          <lineSegments geometry={geos.codeEdges} scale={1.002}>
            <lineBasicMaterial ref={codeEdgeMatRef} color="#bae6fd" fog={false} transparent opacity={0.65} />
          </lineSegments>
        </mesh>

        {/* DESIGN — Luminous Warm-White Focal Balance */}
        <mesh ref={designWordRef} geometry={geos.designWord} position={[...HERO_TRIAD_ITEMS[1].position]}>
          <meshStandardMaterial
            ref={designMatRef}
            color="#ffffff"
            emissive="#e2e8f0"
            emissiveIntensity={0.86}
            metalness={0.1}
            roughness={0.22}
            envMap={envMap}
            envMapIntensity={1.6}
            fog={false}
            transparent
            opacity={1}
          />
          <lineSegments geometry={geos.designEdges} scale={1.002}>
            <lineBasicMaterial ref={designEdgeMatRef} color="#ffffff" fog={false} transparent opacity={0.48} />
          </lineSegments>
        </mesh>

        {/* TECH — Luminous Silver-White + Restrained Electric Cyan Edge */}
        <mesh ref={techWordRef} geometry={geos.techWord} position={[...HERO_TRIAD_ITEMS[2].position]}>
          <meshStandardMaterial
            ref={techMatRef}
            color="#f1f5f9"
            emissive="#38bdf8"
            emissiveIntensity={0.8}
            metalness={0.14}
            roughness={0.26}
            envMap={envMap}
            envMapIntensity={1.45}
            fog={false}
            transparent
            opacity={1}
          />
          <lineSegments geometry={geos.techEdges} scale={1.002}>
            <lineBasicMaterial ref={techEdgeMatRef} color="#7dd3fc" fog={false} transparent opacity={0.68} />
          </lineSegments>
        </mesh>

        {/* Subtle Orbital Horizon Arc & Datum Lines */}
        <mesh ref={arcRef} geometry={geos.arc} rotation={[0.18, -0.14, 0.45]} position={[0, 0.06, -0.2]}>
          <meshBasicMaterial
            ref={arcMatRef}
            color="#38bdf8"
            fog={false}
            transparent
            opacity={0.22}
          />
        </mesh>

        <lineSegments geometry={geos.rails}>
          <lineBasicMaterial
            ref={railMatRef}
            color="#7dd3fc"
            fog={false}
            transparent
            opacity={0.16}
          />
        </lineSegments>
      </group>
    </group>
  );
}
