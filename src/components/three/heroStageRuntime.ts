export type HeroTriadId = "code" | "design" | "tech";

export const HERO_TRIAD_ITEMS: readonly {
  id: HeroTriadId;
  label: string;
  position: readonly [number, number, number];
}[] = [
  {
    id: "code",
    label: "CODE",
    position: [-0.38, 1.04, -0.24],
  },
  {
    id: "design",
    label: "DESIGN",
    position: [0.14, 0.08, 0.22],
  },
  {
    id: "tech",
    label: "TECH",
    position: [-0.16, -0.84, 0.58],
  },
] as const;

export const heroStageRuntime: {
  hoveredId: HeroTriadId | null;
  hitTargets: Map<HeroTriadId, HTMLButtonElement>;
} = {
  hoveredId: null,
  hitTargets: new Map(),
};

export function setHeroTriadHover(id: HeroTriadId | null): void {
  heroStageRuntime.hoveredId = id;
}

export function setHeroTriadHitTarget(
  id: HeroTriadId,
  el: HTMLButtonElement | null
): void {
  if (el) {
    heroStageRuntime.hitTargets.set(id, el);
  } else {
    heroStageRuntime.hitTargets.delete(id);
  }
}
