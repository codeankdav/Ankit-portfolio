"use client";

import React, { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import {
  ARSENAL_CORE_POS,
  arsenalRuntime,
  evaluateArsenalCamera,
  getInspectedTechId,
  getLayerCenter,
  getLayerHeaderPos,
  getLayerRingRadius,
  getNodePos,
  getRelatedTechIds,
  notifyArsenalListeners,
  type ArsenalLayerId,
  type ArsenalNodeSpec,
  type ArsenalShape,
  type DynamicArsenalGraph,
} from "./arsenalNetworkData";
import { getTechBrandSpec } from "./techBrandSpecs";

const PATHWAY_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const PATHWAY_FRAGMENT = /* glsl */ `
  uniform float uClock;
  uniform float uOffset;
  uniform float uActive;
  uniform float uHighlight;
  uniform float uBlend;
  uniform vec3 uColorBase;
  uniform vec3 uColorHot;
  varying vec2 vUv;

  float pulseEnvelope(float u, float head) {
    float d = mod(head - u + 1.0, 1.0);
    float tail = exp(-d * 12.0) * step(d, 0.26);
    float tip = 1.0 - smoothstep(0.0, 0.025, d);
    return tail + tip * 0.85;
  }

  void main() {
    float u = vUv.x;
    float edgeFade = smoothstep(0.0, 0.06, u) * (1.0 - smoothstep(0.94, 1.0, u));
    float speed = mix(0.18, 0.48, uHighlight);
    float h = fract(uClock * speed + uOffset);
    float pulse = pulseEnvelope(u, h);

    vec3 col = mix(uColorBase, uColorHot, clamp(pulse * 0.45 + uHighlight * 0.72, 0.0, 1.0));
    col *= (0.75 + pulse * 0.35 + uHighlight * 0.75);

    float baseAlpha = mix(0.11, 0.56, uHighlight) * (0.48 + 0.52 * uActive);
    float pulseAlpha = pulse * mix(0.22, 0.78, uHighlight);
    float alpha = (baseAlpha + pulseAlpha) * edgeFade * uBlend;

    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.94));
  }
`;

/**
 * Generates crisp 512x512 procedural CanvasTextures from official brand vector specs
 * with glass radial reflections, subtle brand-tinted backlight, and illuminated inner rim.
 */
function createTechLogoTexture(name: string, iconKey?: string): THREE.CanvasTexture {
  const size = 512;
  const cx = size / 2;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  const brand = getTechBrandSpec(name, iconKey);

  if (ctx) {
    ctx.clearRect(0, 0, size, size);

    // Rich deep obsidian-navy radial plaque + restrained upper-left studio reflection
    const baseGrad = ctx.createRadialGradient(cx - 36, cx - 44, 24, cx, cx, 236);
    baseGrad.addColorStop(0, "rgba(22, 38, 74, 0.96)");
    baseGrad.addColorStop(0.62, "rgba(10, 17, 34, 0.98)");
    baseGrad.addColorStop(1, "rgba(5, 9, 20, 0.99)");
    ctx.fillStyle = baseGrad;
    ctx.beginPath();
    ctx.arc(cx, cx, 236, 0, Math.PI * 2);
    ctx.fill();

    // Subtle brand-colored center ambient glow behind icon for contrast separation
    const brandGlow = ctx.createRadialGradient(cx, cx, 12, cx, cx, 176);
    brandGlow.addColorStop(0, brand.glowRgba);
    brandGlow.addColorStop(0.58, "rgba(56, 189, 248, 0.08)");
    brandGlow.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = brandGlow;
    ctx.beginPath();
    ctx.arc(cx, cx, 176, 0, Math.PI * 2);
    ctx.fill();

    // Controlled top-left glass specular crescent
    const specGrad = ctx.createLinearGradient(cx - 180, cx - 190, cx + 80, cx + 80);
    specGrad.addColorStop(0, "rgba(255, 255, 255, 0.14)");
    specGrad.addColorStop(0.45, "rgba(186, 230, 253, 0.04)");
    specGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = specGrad;
    ctx.beginPath();
    ctx.arc(cx, cx, 224, -Math.PI * 0.92, -Math.PI * 0.08);
    ctx.closePath();
    ctx.fill();

    // Fine illuminated inner rim matching brand / cyan edge
    ctx.strokeStyle = brand.ringHex;
    ctx.globalAlpha = 0.68;
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.arc(cx, cx, 222, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = "rgba(186, 230, 253, 0.32)";
    ctx.globalAlpha = 1;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cx, 206, 0, Math.PI * 2);
    ctx.stroke();

    // Scale 24x24 brand viewBox cleanly into centered 292x292 canvas target
    const iconSpan = 292;
    const offset = (size - iconSpan) / 2;
    ctx.save();
    ctx.translate(offset, offset);
    ctx.scale(iconSpan / 24, iconSpan / 24);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    brand.drawCanvas(ctx);
    ctx.restore();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function getBackingGeometry(
  shape: ArsenalShape,
  shared: {
    oct: THREE.CylinderGeometry;
    disc: THREE.CylinderGeometry;
    prism: THREE.CylinderGeometry;
    hex: THREE.CylinderGeometry;
    beacon: THREE.CylinderGeometry;
    bevel: THREE.CylinderGeometry;
  }
): THREE.BufferGeometry {
  switch (shape) {
    case "octa":
      return shared.oct;
    case "disc":
      return shared.disc;
    case "prism":
      return shared.prism;
    case "hex":
      return shared.hex;
    case "beacon":
      return shared.beacon;
    default:
      return shared.bevel;
  }
}

export default function TechArsenalNetwork({
  shouldAnimate,
  isMobile,
  graph,
}: {
  shouldAnimate: boolean;
  isMobile: boolean;
  graph: DynamicArsenalGraph;
}) {
  const { camera, size } = useThree();

  const rootRef = useRef<THREE.Group>(null);
  const coreGroupRef = useRef<THREE.Group>(null);
  const coreRingRef = useRef<THREE.Mesh>(null);
  const pulseInstancedRef = useRef<THREE.InstancedMesh>(null);

  const nodeGroupRefs = useRef<(THREE.Group | null)[]>([]);
  const nodeBackMeshRefs = useRef<(THREE.Mesh | null)[]>([]);
  const nodeRingMatsRef = useRef<(THREE.MeshStandardMaterial | null)[]>([]);
  const nodeBackMatsRef = useRef<(THREE.MeshStandardMaterial | null)[]>([]);
  const nodeFaceMatsRef = useRef<(THREE.MeshBasicMaterial | null)[]>([]);
  const edgeMatsRef = useRef<(THREE.ShaderMaterial | null)[]>([]);
  const clusterRingMatsRef = useRef<(THREE.MeshBasicMaterial | null)[]>([]);

  const nodeBrands = useMemo(
    () => graph.nodes.map((node) => getTechBrandSpec(node.label, node.iconKey)),
    [graph.nodes]
  );

  const nodeById = useMemo(
    () => new Map(graph.nodes.map((node) => [node.id, node])),
    [graph.nodes]
  );

  // Per-frame scratch objects cleanly pooled in ref
  const scratch = useRef({
    blend: 0,
    progress: 0,
    clock: 0,
    projVec: new THREE.Vector3(),
    targetPos: new THREE.Vector3(),
    dirToCam: new THREE.Vector3(),
    camPos: new THREE.Vector3(),
    camLook: new THREE.Vector3(),
    dummy: new THREE.Object3D(),
    hoverVecs: graph.nodes.map(() => 0),
    activeWaypointLayers: new Set<ArsenalLayerId>(),
    lastNodeTransforms: graph.nodes.map(() => ""),
    lastNodeOpacities: graph.nodes.map(() => ""),
    lastZoneTransforms: graph.layers.map(() => ""),
    lastZoneOpacities: graph.layers.map(() => ""),
    pendingNotify: false,
  });

  useEffect(() => {
    const st = scratch.current;
    st.hoverVecs = graph.nodes.map(() => 0);
    st.lastNodeTransforms = graph.nodes.map(() => "");
    st.lastNodeOpacities = graph.nodes.map(() => "");
    st.lastZoneTransforms = graph.layers.map(() => "");
    st.lastZoneOpacities = graph.layers.map(() => "");
  }, [graph]);

  // Lookup map for responsive coordinates of Central Core & every technology node
  const coordLookup = useMemo(() => {
    const map = new Map<string, THREE.Vector3>();
    map.set("CORE", new THREE.Vector3(...ARSENAL_CORE_POS));
    graph.nodes.forEach((n) => {
      map.set(n.id, new THREE.Vector3(...getNodePos(n, isMobile)));
    });
    return map;
  }, [graph.nodes, isMobile]);

  // Build curved 3D pathways & CatmullRomCurves dynamically
  const builtEdges = useMemo(() => {
    return graph.edges.map((edge, idx) => {
      const a = coordLookup.get(edge.from) ?? new THREE.Vector3();
      const b = coordLookup.get(edge.to) ?? new THREE.Vector3();
      const mid = a.clone().lerp(b, 0.5);
      mid.y += edge.archHeight;
      mid.z += edge.corridorZ;
      const curve = new THREE.CatmullRomCurve3([a.clone(), mid, b.clone()]);
      const radius = edge.emphasis === "trunk" ? 0.01 : edge.emphasis === "primary" ? 0.0085 : 0.0075;
      const geometry = new THREE.TubeGeometry(curve, isMobile ? 14 : 22, radius, 5, false);

      return {
        spec: edge,
        curve,
        geometry,
        offset: (idx * 0.217) % 1,
      };
    });
  }, [graph.edges, coordLookup, isMobile]);

  // Shared procedural geometries (reused cleanly across all clusters & nodes)
  const sharedGeo = useMemo(() => {
    const oct = new THREE.CylinderGeometry(1, 0.92, 0.16, 8, 1);
    oct.rotateX(Math.PI / 2);

    const disc = new THREE.CylinderGeometry(1, 0.94, 0.14, 28, 1);
    disc.rotateX(Math.PI / 2);

    const prism = new THREE.CylinderGeometry(1, 0.9, 0.16, 4, 1);
    prism.rotateX(Math.PI / 2);

    const hex = new THREE.CylinderGeometry(1, 0.9, 0.16, 6, 1);
    hex.rotateX(Math.PI / 2);

    const beacon = new THREE.CylinderGeometry(1.04, 0.9, 0.18, 10, 1);
    beacon.rotateX(Math.PI / 2);

    const bevel = new THREE.CylinderGeometry(1, 0.88, 0.15, 12, 1);
    bevel.rotateX(Math.PI / 2);

    const facePlane = new THREE.CircleGeometry(0.84, 32);
    const haloTorus = new THREE.TorusGeometry(1.06, 0.022, 10, 42);
    const clusterRing = new THREE.RingGeometry(0.96, 1.0, 56);
    const pulseSphere = new THREE.SphereGeometry(0.022, 8, 8);

    return {
      oct,
      disc,
      prism,
      hex,
      beacon,
      bevel,
      facePlane,
      haloTorus,
      clusterRing,
      pulseSphere,
    };
  }, []);

  // Generate sharp CanvasTextures synchronously for active nodes
  const logoTextures = useMemo(() => {
    return graph.nodes.map((node) => createTechLogoTexture(node.label, node.iconKey));
  }, [graph.nodes]);

  // Build individual ShaderMaterials per edge for pulse propagation control
  const edgeShaders = useMemo(() => {
    const baseColor = new THREE.Color("#1e3a8a");
    const hotColor = new THREE.Color("#76d9ff");
    const crossColor = new THREE.Color("#3b82f6");

    return builtEdges.map((e) => ({
      uniforms: {
        uClock: { value: 0 },
        uOffset: { value: e.offset },
        uActive: { value: 1 },
        uHighlight: { value: 0 },
        uBlend: { value: 0 },
        uColorBase: {
          value: e.spec.emphasis === "cross" ? crossColor.clone() : baseColor.clone(),
        },
        uColorHot: { value: hotColor.clone() },
      },
    }));
  }, [builtEdges]);

  // Cleanly dispose shared geometries only on unmount
  useEffect(() => {
    return () => {
      Object.values(sharedGeo).forEach((g) => g.dispose());
    };
  }, [sharedGeo]);

  // Dispose dynamic pathway geometries & CanvasTextures when graph updates or unmounts
  useEffect(() => {
    return () => {
      builtEdges.forEach((e) => e.geometry.dispose());
    };
  }, [builtEdges]);

  useEffect(() => {
    return () => {
      logoTextures.forEach((t) => t.dispose());
    };
  }, [logoTextures]);

  // Single restrained energy packet per active pathway
  const pulseCount = builtEdges.length;

  useFrame((_, rawDelta) => {
    const root = rootRef.current;
    if (!root) return;

    const dt = Math.min(0.05, Math.max(0.001, rawDelta));
    const st = scratch.current;

    // Read unified smoothed camera blend & progress computed once by DigitalUniverseRig
    st.blend = arsenalRuntime.smoothBlend;
    st.progress = arsenalRuntime.smoothProgress;

    if (shouldAnimate) {
      st.clock += dt;
    }

    const visible = st.blend > 0.015;
    root.visible = visible;
    if (!visible) {
      graph.nodes.forEach((node, idx) => {
        const btn = arsenalRuntime.hitTargets.get(node.id);
        if (btn && st.lastNodeOpacities[idx] !== "0") {
          st.lastNodeOpacities[idx] = "0";
          btn.style.pointerEvents = "none";
          btn.style.opacity = "0";
        }
      });
      graph.layers.forEach((layer, lIdx) => {
        const el = arsenalRuntime.zoneTargets.get(layer.id);
        if (el && st.lastZoneOpacities[lIdx] !== "0") {
          st.lastZoneOpacities[lIdx] = "0";
          el.style.opacity = "0";
        }
      });
      return;
    }

    // Evaluate active scroll stage layers cleanly
    const camEval = evaluateArsenalCamera(
      st.progress,
      st.camPos,
      st.camLook,
      isMobile
    );
    st.activeWaypointLayers = camEval.activeLayers;

    if (camEval.waypointIndex !== arsenalRuntime.waypointIndex && !st.pendingNotify) {
      arsenalRuntime.waypointIndex = camEval.waypointIndex;
      st.pendingNotify = true;
      queueMicrotask(() => {
        st.pendingNotify = false;
        notifyArsenalListeners();
      });
    }

    const inspectedId = getInspectedTechId();
    const inspectedNode = inspectedId ? nodeById.get(inspectedId) ?? null : null;
    const relatedSet = getRelatedTechIds(inspectedId, graph.edges);
    const layerFilter = arsenalRuntime.focusedLayer;

    // Gentle orbital spin for Central Architecture Core
    if (coreGroupRef.current) {
      const cs = st.blend * (isMobile ? 0.72 : 1.0);
      coreGroupRef.current.scale.setScalar(Math.max(0.001, cs));
      if (shouldAnimate) {
        coreGroupRef.current.rotation.y = st.clock * 0.22 + st.progress * Math.PI;
      }
    }
    if (coreRingRef.current && shouldAnimate) {
      coreRingRef.current.rotation.z = -st.clock * 0.18;
    }

    // Update orbital cluster horizon rings & project borderless cluster titles cleanly
    graph.layers.forEach((layer, lIdx) => {
      const inStage = st.activeWaypointLayers.has(layer.id);
      const matchesFilter = layerFilter ? layerFilter === layer.id : true;
      const dimByInspect = Boolean(inspectedNode && inspectedNode.layer !== layer.id);
      const isFocusedZone = inStage && matchesFilter && !dimByInspect;

      const ringMat = clusterRingMatsRef.current[lIdx];
      if (ringMat) {
        const targetRingOp = st.blend * (isFocusedZone ? 0.52 : dimByInspect ? 0.1 : 0.24);
        ringMat.opacity = THREE.MathUtils.lerp(ringMat.opacity, targetRingOp, 1 - Math.exp(-dt * 8));
      }

      const headerEl = arsenalRuntime.zoneTargets.get(layer.id);
      if (headerEl) {
        st.projVec.set(...getLayerHeaderPos(layer, isMobile)).project(camera);
        const inFront = st.projVec.z >= -1 && st.projVec.z <= 1;
        if (!inFront || st.blend < 0.25) {
          if (st.lastZoneOpacities[lIdx] !== "0") {
            st.lastZoneOpacities[lIdx] = "0";
            headerEl.style.opacity = "0";
          }
        } else {
          const rawSx = (st.projVec.x * 0.5 + 0.5) * size.width;
          const rawSy = (-st.projVec.y * 0.5 + 0.5) * size.height;
          const minZoneY = isMobile ? 236 : 112;
          const maxZoneY = isMobile ? size.height - 108 : size.height - 88;
          const overlapsHudHeader = !isMobile && rawSx < 500 && rawSy < 216;
          if (
            rawSy < minZoneY ||
            rawSy > maxZoneY ||
            rawSx < -40 ||
            rawSx > size.width + 40 ||
            overlapsHudHeader
          ) {
            if (st.lastZoneOpacities[lIdx] !== "0") {
              st.lastZoneOpacities[lIdx] = "0";
              headerEl.style.opacity = "0";
            }
          } else {
            // Clamp cluster headers horizontally inside safe reading bounds
            const padX = isMobile ? 104 : 138;
            const sx = Math.max(padX, Math.min(size.width - padX, rawSx));
            const sy = rawSy;
            const tr = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
            if (st.lastZoneTransforms[lIdx] !== tr) {
              st.lastZoneTransforms[lIdx] = tr;
              headerEl.style.transform = tr;
            }
            const targetOp = isFocusedZone ? "1" : dimByInspect ? "0.18" : "0.72";
            if (st.lastZoneOpacities[lIdx] !== targetOp) {
              st.lastZoneOpacities[lIdx] = targetOp;
              headerEl.style.opacity = targetOp;
            }
          }
        }
      }
    });

    const nodeFollow = shouldAnimate ? 1 - Math.exp(-dt * 9.5) : 1;

    // Update dynamic 3D technology nodes & project 2D hit-target coordinates
    graph.nodes.forEach((node, idx) => {
      const group = nodeGroupRefs.current[idx];
      if (!group) return;

      const isSelected = inspectedId === node.id;
      const isRelated = Boolean(inspectedId && relatedSet.has(node.id));
      const isMutedByInspected = Boolean(inspectedId && !isSelected && !isRelated);
      const matchesLayer = layerFilter ? layerFilter === node.layer : true;
      const isStageActive = st.activeWaypointLayers.has(node.layer);

      const targetHover = isSelected ? 1 : isRelated ? 0.5 : 0;
      const prevHover = st.hoverVecs[idx] ?? 0;
      const hv = prevHover + (targetHover - prevHover) * nodeFollow;
      st.hoverVecs[idx] = hv;

      // Smooth staggered entrance across nodes as the section scrolls into view
      const rawEnter = Math.max(0, Math.min(1, (st.blend - idx * 0.015) / 0.48));
      const nodeEnter = rawEnter * rawEnter * (3 - 2 * rawEnter);

      // Rest position + gentle ambient float + smooth depth pull forward on hover
      const [nx, ny, nz] = getNodePos(node, isMobile);
      const basePos = st.targetPos.set(nx, ny, nz);
      if (shouldAnimate) {
        basePos.y += Math.sin(st.clock * 1.15 + idx * 0.55) * 0.03;
      }

      st.dirToCam.subVectors(camera.position, basePos).normalize();
      basePos.addScaledVector(st.dirToCam, hv * 0.34);
      group.position.copy(basePos);

      group.lookAt(camera.position);

      const brand = nodeBrands[idx];
      const backMesh = nodeBackMeshRefs.current[idx];
      if (backMesh && shouldAnimate && (brand?.rotateBacking || isSelected)) {
        backMesh.rotation.z += dt * (isSelected ? 0.42 : 0.18);
      }

      const scaleFactor =
        nodeEnter *
        node.size *
        (isMutedByInspected ? 0.88 : 1 + hv * 0.2) *
        (matchesLayer ? 1 : 0.88);
      group.scale.setScalar(Math.max(0.001, scaleFactor));

      const ringMat = nodeRingMatsRef.current[idx];
      if (ringMat) {
        const targetEmissive = isSelected
          ? 1.45
          : isRelated
            ? 0.96
            : isStageActive && matchesLayer
              ? 0.68
              : 0.34;
        ringMat.emissiveIntensity = THREE.MathUtils.lerp(
          ringMat.emissiveIntensity,
          targetEmissive * nodeEnter,
          nodeFollow
        );
        ringMat.opacity =
          nodeEnter * (isMutedByInspected || !matchesLayer ? 0.36 : 0.82 + hv * 0.18);
      }

      const backMat = nodeBackMatsRef.current[idx];
      if (backMat) {
        backMat.emissiveIntensity = THREE.MathUtils.lerp(
          backMat.emissiveIntensity,
          (isSelected ? 0.56 : isRelated ? 0.34 : isStageActive ? 0.22 : 0.12) * nodeEnter,
          nodeFollow
        );
        backMat.opacity = nodeEnter * (isMutedByInspected || !matchesLayer ? 0.58 : 0.98);
      }

      const faceMat = nodeFaceMatsRef.current[idx];
      if (faceMat) {
        faceMat.opacity =
          nodeEnter *
          (isMutedByInspected ? 0.56 : !matchesLayer ? 0.72 : isStageActive || isSelected || isRelated ? 1.0 : 0.9);
      }

      // Project 3D node center to DOM viewport pixels inside synchronized HUD overlay
      const btn = arsenalRuntime.hitTargets.get(node.id);
      if (btn) {
        st.projVec.copy(group.position).project(camera);
        const inFront = st.projVec.z >= -1 && st.projVec.z <= 1;
        if (!inFront || st.blend < 0.25) {
          if (st.lastNodeOpacities[idx] !== "0") {
            st.lastNodeOpacities[idx] = "0";
            btn.style.pointerEvents = "none";
            btn.style.opacity = "0";
          }
        } else {
          const sx = (st.projVec.x * 0.5 + 0.5) * size.width;
          const sy = (-st.projVec.y * 0.5 + 0.5) * size.height;
          const minNodeY = isMobile ? 210 : 94;
          const maxNodeY = isMobile ? size.height - 102 : size.height - 62;
          const padNodeX = isMobile ? 42 : 40;
          const overlapsNodeHud = !isMobile && sx < 470 && sy < 196;
          if (
            sy < minNodeY ||
            sy > maxNodeY ||
            sx < padNodeX ||
            sx > size.width - padNodeX ||
            overlapsNodeHud
          ) {
            if (st.lastNodeOpacities[idx] !== "0") {
              st.lastNodeOpacities[idx] = "0";
              btn.style.pointerEvents = "none";
              btn.style.opacity = "0";
            }
          } else {
            const hitScale = Math.max(0.72, Math.min(1.06, scaleFactor * 2.0));
            const tr = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%) scale(${hitScale.toFixed(3)})`;
            if (st.lastNodeTransforms[idx] !== tr) {
              st.lastNodeTransforms[idx] = tr;
              btn.style.transform = tr;
            }
            const targetOp = isMutedByInspected || !matchesLayer ? "0.62" : isStageActive || isSelected || isRelated ? "1" : "0.88";
            if (st.lastNodeOpacities[idx] !== targetOp) {
              st.lastNodeOpacities[idx] = targetOp;
              btn.style.pointerEvents = "auto";
              btn.style.opacity = targetOp;
            }
          }
        }
      }
    });

    // Update clean routed pathways & subtle single pulses
    const pulseMesh = pulseInstancedRef.current;
    builtEdges.forEach((edge, eIdx) => {
      const mat = edgeMatsRef.current[eIdx];
      const touchesInspected = Boolean(
        inspectedId && (edge.spec.from === inspectedId || edge.spec.to === inspectedId)
      );
      const fromNode = nodeById.get(edge.spec.from);
      const toNode = nodeById.get(edge.spec.to);
      const stageActive = Boolean(
        (fromNode && st.activeWaypointLayers.has(fromNode.layer)) ||
        (toNode && st.activeWaypointLayers.has(toNode.layer))
      );

      const targetHighlight = touchesInspected
        ? 1.0
        : inspectedId
          ? 0.06
          : stageActive
            ? 0.36
            : 0.14;

      if (mat) {
        mat.uniforms.uClock.value = st.clock;
        mat.uniforms.uBlend.value = st.blend;
        mat.uniforms.uActive.value = stageActive ? 1.0 : 0.38;
        mat.uniforms.uHighlight.value = THREE.MathUtils.lerp(
          mat.uniforms.uHighlight.value,
          targetHighlight,
          nodeFollow
        );
      }

      if (pulseMesh) {
        const speed = touchesInspected ? 0.48 : 0.18;
        const t = (st.clock * speed + edge.offset) % 1;
        edge.curve.getPointAt(t, st.projVec);

        const packetScale =
          st.blend *
          (touchesInspected ? 1.42 : inspectedId ? 0.001 : stageActive ? 0.85 : 0.34);

        st.dummy.position.copy(st.projVec);
        st.dummy.scale.setScalar(Math.max(0.001, packetScale));
        st.dummy.updateMatrix();
        pulseMesh.setMatrixAt(eIdx, st.dummy.matrix);
      }
    });

    if (pulseMesh) {
      pulseMesh.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group ref={rootRef} visible={false}>
      {/* Balanced Key & Cyan Rim Lights for 3D Plaque Reflections & Depth */}
      <pointLight
        position={[ARSENAL_CORE_POS[0] - 2.4, ARSENAL_CORE_POS[1] + 4.0, 6.2]}
        color="#dbeafe"
        intensity={2.2}
        distance={30}
        decay={1.25}
      />
      <pointLight
        position={[ARSENAL_CORE_POS[0] + 6.4, ARSENAL_CORE_POS[1] + 2.2, 3.6]}
        color="#38bdf8"
        intensity={1.45}
        distance={28}
        decay={1.3}
      />

      {/* CENTRAL ECOSYSTEM ANCHOR CORE */}
      <group ref={coreGroupRef} position={ARSENAL_CORE_POS}>
        <mesh>
          <octahedronGeometry args={[0.42, 0]} />
          <meshStandardMaterial
            color="#070d1d"
            metalness={0.86}
            roughness={0.22}
            emissive="#1e40af"
            emissiveIntensity={0.35}
            flatShading
          />
        </mesh>
        <mesh ref={coreRingRef} rotation={[Math.PI / 2.2, 0, 0]}>
          <torusGeometry args={[0.92, 0.011, 10, 56]} />
          <meshBasicMaterial color="#60a5fa" transparent opacity={0.44} />
        </mesh>
      </group>

      {/* BALANCED ORBITAL CLUSTER FLOOR RINGS (ZERO BOXES) */}
      {graph.layers.map((layer, idx) => {
        const center = getLayerCenter(layer, isMobile);
        const radius = getLayerRingRadius(layer, isMobile);
        return (
          <mesh
            key={layer.id}
            position={[center[0], center[1] - 0.58, center[2]]}
            rotation={[-Math.PI / 2.18, 0, 0]}
            scale={[radius, radius, 1]}
            geometry={sharedGeo.clusterRing}
          >
            <meshBasicMaterial
              ref={(el) => {
                clusterRingMatsRef.current[idx] = el;
              }}
              color={layer.accentHex}
              transparent
              opacity={0.22}
              side={THREE.DoubleSide}
              depthWrite={false}
            />
          </mesh>
        );
      })}

      {/* CURVED 3D ARCHITECTURAL PATHWAYS */}
      {builtEdges.map((edge, idx) => (
        <mesh key={`${edge.spec.from}->${edge.spec.to}`} geometry={edge.geometry}>
          <shaderMaterial
            ref={(el) => {
              edgeMatsRef.current[idx] = el;
            }}
            vertexShader={PATHWAY_VERTEX}
            fragmentShader={PATHWAY_FRAGMENT}
            uniforms={edgeShaders[idx].uniforms}
            transparent
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
      ))}

      {/* SINGLE DRAW-CALL INSTANCED PHOTON PULSES */}
      {pulseCount > 0 && (
        <instancedMesh
          key={`pulses-${pulseCount}`}
          ref={pulseInstancedRef}
          args={[sharedGeo.pulseSphere, undefined, pulseCount]}
          frustumCulled={false}
        >
          <meshBasicMaterial
            color="#93e2ff"
            transparent
            opacity={0.9}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            toneMapped={false}
          />
        </instancedMesh>
      )}

      {/* REAL 3D TECHNOLOGY OBJECTS WITH BRAND LOGO TEXTURES */}
      {graph.nodes.map((node: ArsenalNodeSpec, idx: number) => {
        const brand = nodeBrands[idx] ?? getTechBrandSpec(node.label, node.iconKey);
        return (
          <group
            key={node.id}
            ref={(el) => {
              nodeGroupRefs.current[idx] = el;
            }}
            position={getNodePos(node, isMobile)}
          >
            {/* Dimensional Metallic Backing Mesh */}
            <mesh
              ref={(el) => {
                nodeBackMeshRefs.current[idx] = el;
              }}
              geometry={getBackingGeometry(node.shape, sharedGeo)}
              position={[0, 0, -0.09]}
            >
              <meshStandardMaterial
                ref={(el) => {
                  nodeBackMatsRef.current[idx] = el;
                }}
                color="#0c152b"
                metalness={0.84}
                roughness={0.22}
                emissive={brand.accentHex}
                emissiveIntensity={0.2}
                transparent
                opacity={0.98}
              />
            </mesh>

            {/* Outer Brand-Tinted Luminance Halo Torus Ring */}
            <mesh geometry={sharedGeo.haloTorus} position={[0, 0, 0.01]}>
              <meshStandardMaterial
                ref={(el) => {
                  nodeRingMatsRef.current[idx] = el;
                }}
                color={brand.ringHex}
                metalness={0.55}
                roughness={0.18}
                emissive={brand.accentHex}
                emissiveIntensity={0.55}
                transparent
                opacity={0.88}
                toneMapped={false}
              />
            </mesh>

            {/* Crisp Full-Color Brand Plaque Front Face */}
            <mesh geometry={sharedGeo.facePlane} position={[0, 0, 0.04]}>
              <meshBasicMaterial
                ref={(el) => {
                  nodeFaceMatsRef.current[idx] = el;
                }}
                map={logoTextures[idx]}
                transparent
                opacity={1}
                toneMapped={false}
              />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}
