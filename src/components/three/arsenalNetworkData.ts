import * as THREE from "three";
import type { PublicCmsSkillCategory } from "@/lib/public-cms-types";
import { skills } from "@/lib/portfolio-data";

export type ArsenalLayerId =
  | "languages"
  | "frontend"
  | "backend"
  | "databases"
  | "cloud"
  | "tools";

export type ArsenalShape = "octa" | "disc" | "prism" | "hex" | "beacon" | "bevel";

export interface ArsenalLayerSpec {
  id: ArsenalLayerId;
  code: string;
  label: string;
  shortLabel: string;
  accentHex: string;
  center: readonly [number, number, number];
  ringRadius: number;
  headerPos: readonly [number, number, number];
  mobileCenter: readonly [number, number, number];
  mobileRingRadius: number;
  mobileHeaderPos: readonly [number, number, number];
}

export interface ArsenalNodeSpec {
  id: string;
  label: string;
  iconKey?: string;
  layer: ArsenalLayerId;
  position: readonly [number, number, number];
  mobilePosition: readonly [number, number, number];
  shape: ArsenalShape;
  size: number;
  featured?: boolean;
}

export interface ArsenalEdgeSpec {
  from: string; // "CORE" or tech id
  to: string;
  archHeight: number;
  corridorZ: number;
  emphasis: "trunk" | "primary" | "cross";
}

export interface CameraWaypoint {
  progress: number;
  stageCode: string;
  stageLabel: string;
  pos: readonly [number, number, number];
  lookAt: readonly [number, number, number];
  fov: number;
  activeLayers: readonly ArsenalLayerId[];
}

export const ARSENAL_CORE_POS: readonly [number, number, number] = [0, 0.3, 0];

/**
 * 6 spatial clusters orbiting a Central Architecture Core in a terraced 360° amphitheater:
 * front clusters sit lower (+Z, -Y), back clusters sit elevated (-Z, +Y) so overview & close-ups
 * preserve clear separation with zero label collision.
 */
export const ARSENAL_LAYERS: readonly ArsenalLayerSpec[] = [
  {
    id: "languages",
    code: "01",
    label: "Programming Languages",
    shortLabel: "LANGUAGES",
    accentHex: "#60a5fa",
    center: [-4.95, -1.35, 2.3],
    ringRadius: 1.5,
    headerPos: [-4.95, -0.05, 2.3],
    mobileCenter: [-2.1, 3.05, 1.1],
    mobileRingRadius: 1.2,
    mobileHeaderPos: [-2.1, 4.18, 1.1],
  },
  {
    id: "frontend",
    code: "02",
    label: "Frontend",
    shortLabel: "FRONTEND",
    accentHex: "#76d9ff",
    center: [0.0, -1.15, 3.2],
    ringRadius: 1.8,
    headerPos: [0.0, 0.45, 3.2],
    mobileCenter: [2.1, 3.15, 1.4],
    mobileRingRadius: 1.35,
    mobileHeaderPos: [2.1, 4.5, 1.4],
  },
  {
    id: "backend",
    code: "03",
    label: "Backend",
    shortLabel: "BACKEND",
    accentHex: "#38bdf8",
    center: [4.95, -1.35, 2.3],
    ringRadius: 1.5,
    headerPos: [4.95, -0.05, 2.3],
    mobileCenter: [-2.1, -0.55, 0.6],
    mobileRingRadius: 1.2,
    mobileHeaderPos: [-2.1, 0.52, 0.6],
  },
  {
    id: "databases",
    code: "04",
    label: "Databases",
    shortLabel: "DATABASES",
    accentHex: "#818cf8",
    center: [4.75, 1.45, -2.5],
    ringRadius: 1.5,
    headerPos: [4.75, 2.75, -2.5],
    mobileCenter: [2.1, -0.55, 0.2],
    mobileRingRadius: 1.2,
    mobileHeaderPos: [2.1, 0.52, 0.2],
  },
  {
    id: "cloud",
    code: "05",
    label: "Cloud & DevOps",
    shortLabel: "CLOUD & DEVOPS",
    accentHex: "#93c5fd",
    center: [0.0, 2.25, -3.2],
    ringRadius: 1.1,
    headerPos: [0.0, 3.35, -3.2],
    mobileCenter: [-2.1, -4.05, -0.4],
    mobileRingRadius: 0.95,
    mobileHeaderPos: [-2.1, -2.95, -0.4],
  },
  {
    id: "tools",
    code: "06",
    label: "Developer Tools",
    shortLabel: "DEV TOOLS",
    accentHex: "#cbd5e1",
    center: [-4.75, 1.45, -2.5],
    ringRadius: 1.65,
    headerPos: [-4.75, 2.95, -2.5],
    mobileCenter: [2.1, -4.05, -0.2],
    mobileRingRadius: 1.25,
    mobileHeaderPos: [2.1, -2.72, -0.2],
  },
];

const RAW_NODE_SPECS: Record<string, Omit<ArsenalNodeSpec, "id" | "label">> = {
  // 01 Programming Languages (Front-West Lower)
  JavaScript: {
    layer: "languages",
    position: [-6.1, -1.02, 2.65],
    mobilePosition: [-3.1, 3.15, 1.2],
    shape: "octa",
    size: 0.36,
    featured: true,
  },
  Python: {
    layer: "languages",
    position: [-4.9, -1.9, 2.3],
    mobilePosition: [-2.1, 2.48, 1.1],
    shape: "octa",
    size: 0.36,
    featured: true,
  },
  Java: {
    layer: "languages",
    position: [-3.75, -0.98, 1.85],
    mobilePosition: [-1.1, 3.15, 1.0],
    shape: "octa",
    size: 0.35,
  },

  // 02 Frontend (Center-Front Lower)
  HTML5: {
    layer: "frontend",
    position: [-1.25, -0.52, 3.05],
    mobilePosition: [1.05, 3.65, 1.4],
    shape: "disc",
    size: 0.34,
  },
  CSS3: {
    layer: "frontend",
    position: [0.0, -0.38, 3.3],
    mobilePosition: [2.1, 3.8, 1.45],
    shape: "disc",
    size: 0.34,
  },
  "Tailwind CSS": {
    layer: "frontend",
    position: [1.25, -0.52, 3.1],
    mobilePosition: [3.15, 3.65, 1.4],
    shape: "disc",
    size: 0.35,
  },
  React: {
    layer: "frontend",
    position: [-0.75, -1.78, 3.48],
    mobilePosition: [1.5, 2.65, 1.55],
    shape: "disc",
    size: 0.38,
    featured: true,
  },
  "Next.js": {
    layer: "frontend",
    position: [0.75, -1.78, 3.48],
    mobilePosition: [2.7, 2.65, 1.55],
    shape: "disc",
    size: 0.38,
    featured: true,
  },

  // 03 Backend (East-Front Lower)
  FastAPI: {
    layer: "backend",
    position: [3.8, -0.98, 1.85],
    mobilePosition: [-3.1, -0.35, 0.6],
    shape: "prism",
    size: 0.36,
    featured: true,
  },
  "Node.js": {
    layer: "backend",
    position: [4.95, -1.9, 2.3],
    mobilePosition: [-2.1, -1.1, 0.65],
    shape: "prism",
    size: 0.36,
  },
  "REST APIs": {
    layer: "backend",
    position: [6.05, -1.02, 2.65],
    mobilePosition: [-1.1, -0.35, 0.6],
    shape: "prism",
    size: 0.35,
  },

  // 04 Databases (East-Back Elevated)
  PostgreSQL: {
    layer: "databases",
    position: [3.65, 1.78, -2.15],
    mobilePosition: [1.05, -0.35, 0.25],
    shape: "hex",
    size: 0.36,
    featured: true,
  },
  MySQL: {
    layer: "databases",
    position: [4.75, 0.92, -2.55],
    mobilePosition: [2.1, -1.1, 0.2],
    shape: "hex",
    size: 0.35,
  },
  MongoDB: {
    layer: "databases",
    position: [5.85, 1.75, -2.65],
    mobilePosition: [3.15, -0.35, 0.25],
    shape: "hex",
    size: 0.35,
  },

  // 05 Cloud & DevOps (High Crown Center-Back)
  AWS: {
    layer: "cloud",
    position: [0.0, 2.25, -3.2],
    mobilePosition: [-2.1, -4.0, -0.35],
    shape: "beacon",
    size: 0.4,
    featured: true,
  },

  // 06 Developer Tools (West-Back Elevated)
  Git: {
    layer: "tools",
    position: [-5.6, 2.05, -2.55],
    mobilePosition: [1.45, -3.5, -0.15],
    shape: "bevel",
    size: 0.35,
  },
  GitHub: {
    layer: "tools",
    position: [-3.9, 2.05, -2.25],
    mobilePosition: [2.75, -3.5, -0.15],
    shape: "bevel",
    size: 0.36,
    featured: true,
  },
  "VS Code": {
    layer: "tools",
    position: [-5.6, 0.85, -2.55],
    mobilePosition: [1.45, -4.65, -0.15],
    shape: "bevel",
    size: 0.34,
  },
  Postman: {
    layer: "tools",
    position: [-3.9, 0.85, -2.25],
    mobilePosition: [2.75, -4.65, -0.15],
    shape: "bevel",
    size: 0.34,
  },
};

export function getLayerCenter(layer: ArsenalLayerSpec, isMobile: boolean) {
  return isMobile ? layer.mobileCenter : layer.center;
}

export function getLayerRingRadius(layer: ArsenalLayerSpec, isMobile: boolean) {
  return isMobile ? layer.mobileRingRadius : layer.ringRadius;
}

export function getLayerHeaderPos(layer: ArsenalLayerSpec, isMobile: boolean) {
  return isMobile ? layer.mobileHeaderPos : layer.headerPos;
}

export function getNodePos(node: ArsenalNodeSpec, isMobile: boolean) {
  return isMobile ? node.mobilePosition : node.position;
}

export function getArsenalNodes(): ArsenalNodeSpec[] {
  const seen = new Set<string>();
  const nodes: ArsenalNodeSpec[] = [];

  skills.forEach((group) => {
    group.items.forEach((name) => {
      if (seen.has(name)) return;
      seen.add(name);
      const spec = RAW_NODE_SPECS[name];
      if (!spec) return;
      nodes.push({
        id: name,
        label: name,
        ...spec,
      });
    });
  });

  return nodes;
}

export const ARSENAL_NODES: readonly ArsenalNodeSpec[] = getArsenalNodes();

/**
 * Curated ecosystem connections anchored cleanly from core hubs + true stack relationships.
 */
export const ARSENAL_EDGES: readonly ArsenalEdgeSpec[] = [
  // Primary trunks from Central Digital Core to Cluster Leaders
  { from: "CORE", to: "JavaScript", archHeight: 0.25, corridorZ: 0.1, emphasis: "trunk" },
  { from: "CORE", to: "React", archHeight: 0.28, corridorZ: 0.15, emphasis: "trunk" },
  { from: "CORE", to: "FastAPI", archHeight: 0.25, corridorZ: 0.1, emphasis: "trunk" },
  { from: "CORE", to: "PostgreSQL", archHeight: 0.15, corridorZ: -0.15, emphasis: "trunk" },
  { from: "CORE", to: "AWS", archHeight: 0.45, corridorZ: -0.25, emphasis: "trunk" },
  { from: "CORE", to: "GitHub", archHeight: 0.15, corridorZ: -0.15, emphasis: "trunk" },

  // Within-cluster & cross-stack semantic relationships
  { from: "HTML5", to: "CSS3", archHeight: 0.12, corridorZ: 0.1, emphasis: "primary" },
  { from: "CSS3", to: "Tailwind CSS", archHeight: 0.12, corridorZ: 0.1, emphasis: "primary" },
  { from: "Tailwind CSS", to: "React", archHeight: 0.08, corridorZ: 0.1, emphasis: "primary" },
  { from: "React", to: "Next.js", archHeight: -0.12, corridorZ: 0.15, emphasis: "primary" },
  { from: "JavaScript", to: "React", archHeight: 0.35, corridorZ: 0.2, emphasis: "cross" },
  { from: "JavaScript", to: "Node.js", archHeight: 0.85, corridorZ: -0.4, emphasis: "cross" },
  { from: "Python", to: "FastAPI", archHeight: 0.75, corridorZ: -0.35, emphasis: "cross" },
  { from: "FastAPI", to: "REST APIs", archHeight: 0.22, corridorZ: 0.15, emphasis: "primary" },
  { from: "Node.js", to: "REST APIs", archHeight: -0.12, corridorZ: 0.15, emphasis: "primary" },
  { from: "FastAPI", to: "PostgreSQL", archHeight: 0.28, corridorZ: -0.25, emphasis: "cross" },
  { from: "Node.js", to: "MongoDB", archHeight: 0.28, corridorZ: -0.25, emphasis: "cross" },
  { from: "PostgreSQL", to: "MySQL", archHeight: -0.2, corridorZ: -0.1, emphasis: "primary" },
  { from: "PostgreSQL", to: "AWS", archHeight: 0.4, corridorZ: -0.2, emphasis: "cross" },
  { from: "Git", to: "GitHub", archHeight: 0.15, corridorZ: -0.1, emphasis: "primary" },
  { from: "VS Code", to: "Git", archHeight: 0.08, corridorZ: -0.1, emphasis: "primary" },
  { from: "GitHub", to: "AWS", archHeight: 0.4, corridorZ: -0.2, emphasis: "cross" },
  { from: "Postman", to: "REST APIs", archHeight: 0.55, corridorZ: -0.35, emphasis: "cross" },
  { from: "Java", to: "MySQL", archHeight: 0.7, corridorZ: -0.45, emphasis: "cross" },
];

/**
 * True orbital 3D camera journey around the Central Ecosystem Anchor.
 */
export const CAMERA_WAYPOINTS: readonly CameraWaypoint[] = [
  {
    progress: 0.0,
    stageCode: "01",
    stageLabel: "Programming Languages",
    pos: [-6.9, 0.35, 7.8],
    lookAt: [-4.6, -1.05, 2.1],
    fov: 44,
    activeLayers: ["languages"],
  },
  {
    progress: 0.18,
    stageCode: "02",
    stageLabel: "Frontend Ecosystem",
    pos: [0.0, -0.15, 8.8],
    lookAt: [0.0, -0.95, 3.1],
    fov: 45,
    activeLayers: ["frontend"],
  },
  {
    progress: 0.35,
    stageCode: "03",
    stageLabel: "Backend Systems",
    pos: [7.2, -0.25, 7.2],
    lookAt: [4.6, -1.15, 2.0],
    fov: 44,
    activeLayers: ["backend"],
  },
  {
    progress: 0.52,
    stageCode: "04",
    stageLabel: "Database Fabric",
    pos: [8.0, 2.4, -6.4],
    lookAt: [4.4, 1.4, -2.4],
    fov: 45,
    activeLayers: ["databases"],
  },
  {
    progress: 0.68,
    stageCode: "05",
    stageLabel: "Cloud & Infrastructure",
    pos: [0.2, 3.65, -8.4],
    lookAt: [0.0, 2.0, -3.1],
    fov: 45,
    activeLayers: ["cloud"],
  },
  {
    progress: 0.83,
    stageCode: "06",
    stageLabel: "Developer Tooling",
    pos: [-8.0, 2.55, -6.2],
    lookAt: [-4.4, 1.45, -2.3],
    fov: 45,
    activeLayers: ["tools"],
  },
  {
    progress: 1.0,
    stageCode: "07",
    stageLabel: "3D Ecosystem Overview",
    pos: [0.0, 1.85, 17.8],
    lookAt: [0.0, 0.35, 0.0],
    fov: 46,
    activeLayers: ["languages", "frontend", "backend", "databases", "cloud", "tools"],
  },
];

const MOBILE_WAYPOINTS: readonly CameraWaypoint[] = [
  {
    progress: 0.0,
    stageCode: "01",
    stageLabel: "Programming Languages",
    pos: [-2.1, 3.55, 8.6],
    lookAt: [-2.1, 3.05, 1.1],
    fov: 50,
    activeLayers: ["languages"],
  },
  {
    progress: 0.18,
    stageCode: "02",
    stageLabel: "Frontend Ecosystem",
    pos: [2.1, 3.65, 9.2],
    lookAt: [2.1, 3.15, 1.4],
    fov: 50,
    activeLayers: ["frontend"],
  },
  {
    progress: 0.35,
    stageCode: "03",
    stageLabel: "Backend Systems",
    pos: [-2.1, 0.05, 8.2],
    lookAt: [-2.1, -0.55, 0.6],
    fov: 50,
    activeLayers: ["backend"],
  },
  {
    progress: 0.52,
    stageCode: "04",
    stageLabel: "Database Fabric",
    pos: [2.1, 0.05, 7.8],
    lookAt: [2.1, -0.55, 0.2],
    fov: 50,
    activeLayers: ["databases"],
  },
  {
    progress: 0.68,
    stageCode: "05",
    stageLabel: "Cloud & Infrastructure",
    pos: [-2.1, -3.35, 6.8],
    lookAt: [-2.1, -3.95, -0.4],
    fov: 50,
    activeLayers: ["cloud"],
  },
  {
    progress: 0.83,
    stageCode: "06",
    stageLabel: "Developer Tooling",
    pos: [2.1, -3.4, 7.8],
    lookAt: [2.1, -4.0, -0.2],
    fov: 50,
    activeLayers: ["tools"],
  },
  {
    progress: 1.0,
    stageCode: "07",
    stageLabel: "3D Ecosystem Overview",
    pos: [0.0, 2.0, 20.6],
    lookAt: [0.0, -0.3, 0.2],
    fov: 54,
    activeLayers: ["languages", "frontend", "backend", "databases", "cloud", "tools"],
  },
];

function smoothstep01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

export function evaluateArsenalCamera(
  progress: number,
  outPos: THREE.Vector3,
  outLookAt: THREE.Vector3,
  isMobile = false
): { fov: number; waypointIndex: number; activeLayers: Set<ArsenalLayerId> } {
  const waypoints = isMobile ? MOBILE_WAYPOINTS : CAMERA_WAYPOINTS;
  const p = Math.max(0, Math.min(1, progress));
  let idx = 0;
  for (let i = 0; i < waypoints.length - 1; i += 1) {
    if (p >= waypoints[i].progress) idx = i;
  }

  const a = waypoints[idx];
  const b = waypoints[Math.min(waypoints.length - 1, idx + 1)];
  const span = Math.max(0.0001, b.progress - a.progress);
  const local = a === b ? 0 : smoothstep01((p - a.progress) / span);

  const posX = THREE.MathUtils.lerp(a.pos[0], b.pos[0], local);
  const posY = THREE.MathUtils.lerp(a.pos[1], b.pos[1], local);
  const posZ = THREE.MathUtils.lerp(a.pos[2], b.pos[2], local);

  const lookX = THREE.MathUtils.lerp(a.lookAt[0], b.lookAt[0], local);
  const lookY = THREE.MathUtils.lerp(a.lookAt[1], b.lookAt[1], local);
  const lookZ = THREE.MathUtils.lerp(a.lookAt[2], b.lookAt[2], local);

  outPos.set(posX, posY, posZ);
  outLookAt.set(lookX, lookY, lookZ);
  const fov = THREE.MathUtils.lerp(a.fov, b.fov, local);

  let closestIdx = 0;
  let bestDist = Infinity;
  waypoints.forEach((wp, wIdx) => {
    const d = Math.abs(p - wp.progress);
    if (d < bestDist) {
      bestDist = d;
      closestIdx = wIdx;
    }
  });

  const activeSet = new Set<ArsenalLayerId>();
  waypoints[closestIdx].activeLayers.forEach((l) => activeSet.add(l));
  if (local > 0.4 && local < 0.8) {
    b.activeLayers.forEach((l) => activeSet.add(l));
  }

  return {
    fov,
    waypointIndex: closestIdx,
    activeLayers: activeSet,
  };
}

export interface ArsenalRuntimeBridge {
  visibility: number;
  scrollProgress: number;
  smoothBlend: number;
  smoothProgress: number;
  hoveredId: string | null;
  pinnedId: string | null;
  focusedLayer: ArsenalLayerId | null;
  waypointIndex: number;
  hitTargets: Map<string, HTMLButtonElement>;
  zoneTargets: Map<ArsenalLayerId, HTMLDivElement>;
  listeners: Set<() => void>;
}

export const arsenalRuntime: ArsenalRuntimeBridge = {
  visibility: 0,
  scrollProgress: 0,
  smoothBlend: 0,
  smoothProgress: 0,
  hoveredId: null,
  pinnedId: null,
  focusedLayer: null,
  waypointIndex: 0,
  hitTargets: new Map(),
  zoneTargets: new Map(),
  listeners: new Set(),
};

export function notifyArsenalListeners() {
  arsenalRuntime.listeners.forEach((cb) => cb());
}

export function setArsenalFocusedLayer(layer: ArsenalLayerId | null) {
  arsenalRuntime.focusedLayer = layer;
  arsenalRuntime.hoveredId = null;
  arsenalRuntime.pinnedId = null;
  notifyArsenalListeners();
}

export function getInspectedTechId(): string | null {
  return arsenalRuntime.hoveredId ?? arsenalRuntime.pinnedId;
}

export function getRelatedTechIds(
  techId: string | null,
  edges: readonly ArsenalEdgeSpec[] = ARSENAL_EDGES
): Set<string> {
  const out = new Set<string>();
  if (!techId) return out;
  edges.forEach((edge) => {
    if (edge.from === techId && edge.to !== "CORE") out.add(edge.to);
    if (edge.to === techId && edge.from !== "CORE") out.add(edge.from);
  });
  return out;
}

export interface DynamicArsenalGraph {
  layers: readonly ArsenalLayerSpec[];
  nodes: readonly ArsenalNodeSpec[];
  edges: readonly ArsenalEdgeSpec[];
}

const LAYER_DEFAULT_SHAPE: Record<ArsenalLayerId, ArsenalShape> = {
  languages: "octa",
  frontend: "disc",
  backend: "prism",
  databases: "hex",
  cloud: "beacon",
  tools: "bevel",
};

function dist3(
  a: readonly [number, number, number],
  b: readonly [number, number, number]
): number {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  const dz = a[2] - b[2];
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

function findCollisionFreeSlot(
  center: readonly [number, number, number],
  radius: number,
  index: number,
  total: number,
  occupied: Array<readonly [number, number, number]>,
  minSep: number,
  scaleZ = 0.45
): readonly [number, number, number] {
  const baseAngle = -Math.PI / 2 + (index / Math.max(1, total)) * Math.PI * 2;
  for (let ringStep = 0; ringStep < 4; ringStep += 1) {
    const r = Math.max(0.75, radius * (0.76 + ringStep * 0.24));
    for (let aStep = 0; aStep < 12; aStep += 1) {
      const angle = baseAngle + aStep * ((Math.PI * 2) / 12);
      const cand: readonly [number, number, number] = [
        Number((center[0] + Math.cos(angle) * r).toFixed(2)),
        Number((center[1] + Math.sin(angle) * r * 0.62).toFixed(2)),
        Number((center[2] + Math.sin(angle * 0.5) * r * scaleZ).toFixed(2)),
      ];
      if (occupied.every((p) => dist3(cand, p) >= minSep)) {
        return cand;
      }
    }
  }
  const fallbackAngle = baseAngle + index * 0.4;
  return [
    Number((center[0] + Math.cos(fallbackAngle) * (radius * 1.1)).toFixed(2)),
    Number((center[1] + Math.sin(fallbackAngle) * (radius * 0.68)).toFixed(2)),
    Number((center[2] + (index % 2 === 0 ? 0.25 : -0.25)).toFixed(2)),
  ];
}

export function buildDynamicArsenalGraph(
  categories: readonly PublicCmsSkillCategory[]
): DynamicArsenalGraph {
  const layerMetaMap = new Map(ARSENAL_LAYERS.map((l) => [l.id, l]));
  const nonEmptyCategories = [...categories]
    .filter((cat) => cat.items.length > 0 && layerMetaMap.has(cat.layerKey as ArsenalLayerId))
    .sort((a, b) => a.displayOrder - b.displayOrder);

  if (nonEmptyCategories.length === 0) {
    return { layers: [], nodes: [], edges: [] };
  }

  const layers: ArsenalLayerSpec[] = [];
  const nodes: ArsenalNodeSpec[] = [];
  const nodeNameToId = new Map<string, string>();
  const layerLeaders: string[] = [];

  for (const cat of nonEmptyCategories) {
    const layerId = cat.layerKey as ArsenalLayerId;
    const baseLayer = layerMetaMap.get(layerId)!;
    const items = [...cat.items].sort((a, b) => a.displayOrder - b.displayOrder);

    layers.push({
      ...baseLayer,
      code: String(layers.length + 1).padStart(2, "0"),
      label: cat.label,
      shortLabel: cat.shortLabel,
      accentHex: cat.accentHex || baseLayer.accentHex,
    });

    const occupiedDesktop: Array<readonly [number, number, number]> = [];
    const occupiedMobile: Array<readonly [number, number, number]> = [];
    const layerNodeIds: string[] = [];

    items.forEach((item, idx) => {
      const staticSpec = RAW_NODE_SPECS[item.name];
      const matchesLayer = staticSpec && staticSpec.layer === layerId;

      let pos: readonly [number, number, number];
      let mobPos: readonly [number, number, number];

      if (
        matchesLayer &&
        occupiedDesktop.every((p) => dist3(staticSpec.position, p) >= 0.88)
      ) {
        pos = staticSpec.position;
      } else {
        pos = findCollisionFreeSlot(
          baseLayer.center,
          baseLayer.ringRadius,
          idx,
          items.length,
          occupiedDesktop,
          0.92,
          0.42
        );
      }

      if (
        matchesLayer &&
        occupiedMobile.every((p) => dist3(staticSpec.mobilePosition, p) >= 0.68)
      ) {
        mobPos = staticSpec.mobilePosition;
      } else {
        mobPos = findCollisionFreeSlot(
          baseLayer.mobileCenter,
          baseLayer.mobileRingRadius,
          idx,
          items.length,
          occupiedMobile,
          0.7,
          0.25
        );
      }

      occupiedDesktop.push(pos);
      occupiedMobile.push(mobPos);

      const nodeId = item.id || item.name;
      layerNodeIds.push(nodeId);
      if (!nodeNameToId.has(item.name)) {
        nodeNameToId.set(item.name, nodeId);
      }

      nodes.push({
        id: nodeId,
        label: item.name,
        iconKey: item.iconKey,
        layer: layerId,
        position: pos,
        mobilePosition: mobPos,
        shape: staticSpec?.shape ?? LAYER_DEFAULT_SHAPE[layerId],
        size: staticSpec?.size ?? (item.featured ? 0.37 : 0.34),
        featured: item.featured,
      });
    });

    const leaderIdx = items.findIndex((it) => it.featured);
    const chosenLeaderId = layerNodeIds[leaderIdx >= 0 ? leaderIdx : 0];
    if (chosenLeaderId) {
      layerLeaders.push(chosenLeaderId);
    }
  }

  const edges: ArsenalEdgeSpec[] = [];
  const edgeKeys = new Set<string>();
  const addEdge = (edge: ArsenalEdgeSpec) => {
    const key = `${edge.from}->${edge.to}`;
    const revKey = `${edge.to}->${edge.from}`;
    if (edge.from === edge.to || edgeKeys.has(key) || edgeKeys.has(revKey)) return;
    edgeKeys.add(key);
    edges.push(edge);
  };

  // Trunks from Central Core to each non-empty category leader
  layerLeaders.forEach((leaderId, idx) => {
    addEdge({
      from: "CORE",
      to: leaderId,
      archHeight: idx % 2 === 0 ? 0.25 : 0.3,
      corridorZ: idx < 3 ? 0.1 : -0.15,
      emphasis: "trunk",
    });
  });

  // Preserve curated semantic edges whenever both endpoints exist
  for (const curated of ARSENAL_EDGES) {
    if (curated.from === "CORE") {
      const targetId = nodeNameToId.get(curated.to);
      if (targetId) {
        addEdge({ ...curated, to: targetId });
      }
      continue;
    }
    const fromId = nodeNameToId.get(curated.from);
    const toId = nodeNameToId.get(curated.to);
    if (fromId && toId) {
      addEdge({ ...curated, from: fromId, to: toId });
    }
  }

  // Ensure every dynamic skill added inside a multi-item layer connects cleanly to its neighbor
  const byLayer = new Map<ArsenalLayerId, ArsenalNodeSpec[]>();
  nodes.forEach((n) => {
    const list = byLayer.get(n.layer) ?? [];
    list.push(n);
    byLayer.set(n.layer, list);
  });
  byLayer.forEach((layerNodes) => {
    for (let i = 0; i < layerNodes.length - 1; i += 1) {
      addEdge({
        from: layerNodes[i].id,
        to: layerNodes[i + 1].id,
        archHeight: i % 2 === 0 ? 0.14 : -0.12,
        corridorZ: 0.1,
        emphasis: "primary",
      });
    }
  });

  return { layers, nodes, edges };
}
