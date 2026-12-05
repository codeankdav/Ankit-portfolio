"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import SkillIcon from "@/components/SkillIcon";
import { usePublicCms } from "@/components/PublicCmsProvider";
import {
  CAMERA_WAYPOINTS,
  arsenalRuntime,
  buildDynamicArsenalGraph,
  getRelatedTechIds,
  notifyArsenalListeners,
  setArsenalFocusedLayer,
  type ArsenalLayerId,
} from "@/components/three/arsenalNetworkData";
import { getTechBrandSpec } from "@/components/three/techBrandSpecs";

let cachedWebGLSupport: boolean | null = null;
function hasWebGL(): boolean {
  if (typeof window === "undefined") return true;
  if (cachedWebGLSupport !== null) return cachedWebGLSupport;
  try {
    const c = document.createElement("canvas");
    cachedWebGLSupport = Boolean(
      window.WebGLRenderingContext &&
        (c.getContext("webgl2") || c.getContext("webgl") || c.getContext("experimental-webgl"))
    );
    return cachedWebGLSupport;
  } catch {
    cachedWebGLSupport = false;
    return false;
  }
}

function subscribeNoop() {
  return () => {};
}

export default function Skills() {
  const sectionRef = useRef<HTMLElement>(null);
  const { skills } = usePublicCms();

  const arsenalGraph = useMemo(() => buildDynamicArsenalGraph(skills), [skills]);
  const hasSkills = arsenalGraph.nodes.length > 0;

  const webglAvailable = useSyncExternalStore(
    subscribeNoop,
    hasWebGL,
    () => true
  );
  const [inspectedId, setInspectedId] = useState<string | null>(null);
  const [pinnedId, setPinnedId] = useState<string | null>(null);
  const [focusedLayer, setFocusedLayer] = useState<ArsenalLayerId | null>(null);
  const [waypointIndex, setWaypointIndex] = useState(0);

  const relatedIds = useMemo(
    () => getRelatedTechIds(inspectedId, arsenalGraph.edges),
    [inspectedId, arsenalGraph.edges]
  );

  const activeNodeSpec = useMemo(
    () => arsenalGraph.nodes.find((n) => n.id === inspectedId) ?? null,
    [arsenalGraph.nodes, inspectedId]
  );

  const layerById = useMemo(
    () => new Map(arsenalGraph.layers.map((layer) => [layer.id, layer])),
    [arsenalGraph.layers]
  );

  const activeWaypoints = useMemo(() => {
    if (arsenalGraph.layers.length === 0) return [];
    return CAMERA_WAYPOINTS.map((wp, idx) => ({ wp, idx })).filter(({ wp }) =>
      wp.stageCode === "07"
        ? true
        : wp.activeLayers.some((layerId) => layerById.has(layerId))
    );
  }, [arsenalGraph.layers.length, layerById]);

  useEffect(() => {
    const sync = () => {
      setInspectedId(arsenalRuntime.hoveredId ?? arsenalRuntime.pinnedId);
      setPinnedId(arsenalRuntime.pinnedId);
      setFocusedLayer(arsenalRuntime.focusedLayer);
      setWaypointIndex(arsenalRuntime.waypointIndex);
    };

    arsenalRuntime.listeners.add(sync);
    sync();

    return () => {
      arsenalRuntime.listeners.delete(sync);
      arsenalRuntime.visibility = 0;
      arsenalRuntime.scrollProgress = 0;
      arsenalRuntime.hoveredId = null;
      arsenalRuntime.pinnedId = null;
      arsenalRuntime.focusedLayer = null;
      arsenalRuntime.hitTargets.clear();
      arsenalRuntime.zoneTargets.clear();
    };
  }, []);

  // Coordinated GSAP ScrollTrigger camera orbit across #skills
  useEffect(() => {
    const sectionEl = sectionRef.current;
    if (!sectionEl || typeof window === "undefined") return;

    gsap.registerPlugin(ScrollTrigger);

    const computeEnvelope = () => {
      const rect = sectionEl.getBoundingClientRect();
      const vh = window.innerHeight || 900;

      const enterT = Math.max(0, Math.min(1, (vh * 0.85 - rect.top) / (vh * 0.65)));
      const exitT = Math.max(0, Math.min(1, (rect.bottom - vh * 0.2) / (vh * 0.55)));
      arsenalRuntime.visibility = Math.min(enterT, exitT);

      const travel = Math.max(1, rect.height - vh);
      arsenalRuntime.scrollProgress = Math.max(0, Math.min(1, -rect.top / travel));
    };

    const ctx = gsap.context(() => {
      ScrollTrigger.create({
        id: "ay-arsenal-camera-journey",
        trigger: sectionEl,
        start: "top 90%",
        end: "bottom 10%",
        scrub: true,
        invalidateOnRefresh: true,
        onUpdate: computeEnvelope,
        onRefresh: computeEnvelope,
      });
    }, sectionRef);

    computeEnvelope();

    return () => {
      arsenalRuntime.visibility = 0;
      ctx.revert();
    };
  }, []);

  const jumpToProgress = (progress: number, layer: ArsenalLayerId | null = null) => {
    const sectionEl = sectionRef.current;
    if (!sectionEl || typeof window === "undefined") return;

    setArsenalFocusedLayer(layer);

    const rect = sectionEl.getBoundingClientRect();
    const absTop = rect.top + window.scrollY;
    const vh = window.innerHeight || 900;
    const travel = Math.max(1, rect.height - vh);
    const targetY = absTop + travel * Math.max(0, Math.min(1, progress));

    window.scrollTo({ top: targetY, behavior: "smooth" });
  };

  const rawWaypoint = CAMERA_WAYPOINTS[waypointIndex] ?? CAMERA_WAYPOINTS[0];
  const activeStageLabel =
    rawWaypoint.stageCode === "07"
      ? rawWaypoint.stageLabel
      : layerById.get(rawWaypoint.activeLayers[0])?.label ?? rawWaypoint.stageLabel;
  const activeLayerMeta = activeNodeSpec
    ? layerById.get(activeNodeSpec.layer) ?? null
    : null;

  return (
    <section
      ref={sectionRef}
      className="skills-section theme-skills arsenal-scroll-track"
      id="skills"
    >
      <div
        className="skills-sticky-viewport"
        onClick={(e) => {
          const target = e.target as HTMLElement | null;
          if (
            target &&
            !target.closest(".arsenal-hit-btn, .arsenal-waypoint-rail, .arsenal-hud-header") &&
            (arsenalRuntime.pinnedId || arsenalRuntime.hoveredId)
          ) {
            arsenalRuntime.pinnedId = null;
            arsenalRuntime.hoveredId = null;
            notifyArsenalListeners();
          }
        }}
      >
        <div className="arsenal-hud-scrim" aria-hidden="true" />

        {/* WHISPER-QUIET FLOATING 3D MAP HUD (NO PAGE-LIKE TAB ROWS) */}
        <header className="arsenal-hud-header arsenal-map-hud">
          <div className="arsenal-hud-title-block">
            <div className="arsenal-eyebrow-row">
              <span className="eyebrow eyebrow-electric">03 / SKILLS — TECHNICAL ARSENAL</span>
              <span className="arsenal-stage-chip">
                {hasSkills
                  ? `${rawWaypoint.stageCode} // ${activeStageLabel.toUpperCase()}`
                  : "00 // ARCHIVE SYNCED"}
              </span>
            </div>

            <h2 className="arsenal-compact-heading">
              <span>Technology </span>
              <span className="skills-metallic-blue-accent">Ecosystem.</span>
            </h2>
          </div>

          <div className="arsenal-hud-controls">
            {activeNodeSpec && (
              <div className="arsenal-active-badge" aria-live="polite">
                <SkillIcon
                  name={activeNodeSpec.label}
                  iconKey={activeNodeSpec.iconKey}
                  size={16}
                />
                <span className="arsenal-badge-name">{activeNodeSpec.label}</span>
                {activeLayerMeta && (
                  <span className="arsenal-badge-layer">
                    {activeLayerMeta.label.toUpperCase()}
                  </span>
                )}
              </div>
            )}
          </div>
        </header>

        {!hasSkills ? (
          <div
            style={{
              position: "relative",
              zIndex: 4,
              maxWidth: "34rem",
              margin: "auto",
              padding: "2rem 2.25rem",
              borderRadius: "1rem",
              border: "1px solid var(--border-subtle, rgba(248, 246, 239, 0.14))",
              background: "rgba(6, 10, 22, 0.72)",
              backdropFilter: "blur(12px)",
              textAlign: "center",
            }}
          >
            <p
              style={{
                fontFamily: "var(--font-mono)",
                fontSize: "0.75rem",
                letterSpacing: "0.14em",
                textTransform: "uppercase",
                color: "var(--accent-cyan)",
                marginBottom: "0.65rem",
              }}
            >
              No technical skills published
            </p>
            <p style={{ color: "rgba(248, 246, 239, 0.74)", fontSize: "0.95rem" }}>
              Published technology clusters and stack skills appear automatically in this
              interactive 3D ecosystem once published.
            </p>
          </div>
        ) : null}

        {/* SYNCHRONOUS 3D-PROJECTED BORDERLESS CLUSTER TITLES */}
        {webglAvailable && hasSkills && (
          <div className="arsenal-zone-layer" aria-hidden="true">
            {arsenalGraph.layers.map((layer) => {
              const isZoneActive =
                focusedLayer === layer.id ||
                rawWaypoint.activeLayers.includes(layer.id);
              const isZoneMuted = Boolean(
                (activeNodeSpec && activeNodeSpec.layer !== layer.id) ||
                  (focusedLayer && focusedLayer !== layer.id)
              );

              return (
                <div
                  key={layer.id}
                  ref={(el) => {
                    if (el) arsenalRuntime.zoneTargets.set(layer.id, el);
                    else arsenalRuntime.zoneTargets.delete(layer.id);
                  }}
                  className={`arsenal-cluster-label ${isZoneActive ? "is-active" : ""} ${isZoneMuted ? "is-muted" : ""}`.trim()}
                >
                  <span className="arsenal-cluster-code">{layer.code}</span>
                  <span className="arsenal-cluster-name">{layer.label}</span>
                </div>
              );
            })}
          </div>
        )}

        {/* TRANSPARENT 3D-PROJECTED NODE INTERACTION TARGETS */}
        {!hasSkills ? null : webglAvailable ? (
          <div className="arsenal-hit-layer" aria-label="Interactive 3D technology nodes">
            {arsenalGraph.nodes.map((node) => {
              const isSelected = inspectedId === node.id;
              const isRelated = Boolean(inspectedId && relatedIds.has(node.id));
              const isLayerActive =
                rawWaypoint.activeLayers.includes(node.layer) ||
                focusedLayer === node.layer;
              const isMuted = Boolean(
                (inspectedId && !isSelected && !isRelated) ||
                  (focusedLayer && focusedLayer !== node.layer)
              );
              const brand = getTechBrandSpec(node.label, node.iconKey);

              return (
                <button
                  key={node.id}
                  ref={(el) => {
                    if (el) arsenalRuntime.hitTargets.set(node.id, el);
                    else arsenalRuntime.hitTargets.delete(node.id);
                  }}
                  type="button"
                  aria-label={node.label}
                  aria-pressed={pinnedId === node.id}
                  style={{ "--tech-accent": brand.accentHex } as React.CSSProperties}
                  onPointerEnter={(e) => {
                    if (e.pointerType === "touch") return;
                    arsenalRuntime.hoveredId = node.id;
                    notifyArsenalListeners();
                  }}
                  onPointerLeave={(e) => {
                    if (e.pointerType === "touch") return;
                    if (arsenalRuntime.hoveredId === node.id) {
                      arsenalRuntime.hoveredId = null;
                      notifyArsenalListeners();
                    }
                  }}
                  onFocus={() => {
                    arsenalRuntime.hoveredId = node.id;
                    notifyArsenalListeners();
                  }}
                  onBlur={() => {
                    if (arsenalRuntime.hoveredId === node.id) {
                      arsenalRuntime.hoveredId = null;
                      notifyArsenalListeners();
                    }
                  }}
                  onClick={() => {
                    const nextPinned = arsenalRuntime.pinnedId === node.id ? null : node.id;
                    arsenalRuntime.pinnedId = nextPinned;
                    if (!nextPinned && arsenalRuntime.hoveredId === node.id) {
                      arsenalRuntime.hoveredId = null;
                    }
                    notifyArsenalListeners();
                  }}
                  className={`arsenal-hit-btn ${isSelected ? "is-selected" : ""} ${isRelated ? "is-related" : ""} ${isLayerActive ? "is-layer-active" : ""} ${isMuted ? "is-muted" : ""}`.trim()}
                >
                  <span className="arsenal-hit-ring" aria-hidden="true" />
                  <span className="arsenal-hit-label">{node.label}</span>
                </button>
              );
            })}
          </div>
        ) : (
          /* Non-WebGL Structured Pictorial Fallback */
          <div className="arsenal-webgl-fallback">
            {arsenalGraph.layers.map((layer) => {
              const nodes = arsenalGraph.nodes.filter((n) => n.layer === layer.id);
              return (
                <div key={layer.id} className="arsenal-fallback-group">
                  <span className="arsenal-fallback-tag">
                    {layer.code} {"//"} {layer.label.toUpperCase()}
                  </span>
                  <div className="arsenal-fallback-nodes">
                    {nodes.map((node) => {
                      const isSel = inspectedId === node.id;
                      const isRel = Boolean(inspectedId && relatedIds.has(node.id));
                      return (
                        <button
                          key={node.id}
                          type="button"
                          onClick={() => {
                            arsenalRuntime.pinnedId =
                              arsenalRuntime.pinnedId === node.id ? null : node.id;
                            notifyArsenalListeners();
                          }}
                          className={`arsenal-fallback-node ${isSel ? "is-selected" : ""} ${isRel ? "is-related" : ""}`.trim()}
                        >
                          <SkillIcon name={node.label} iconKey={node.iconKey} size={22} />
                          <span>{node.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* RIGHT ORBITAL TELEMETRY RAIL */}
        {hasSkills && (
          <nav
            className="arsenal-waypoint-rail"
            aria-label="3D Ecosystem Camera Stages"
          >
            {activeWaypoints.map(({ wp, idx }) => {
              const label =
                wp.stageCode === "07"
                  ? wp.stageLabel
                  : layerById.get(wp.activeLayers[0])?.label ?? wp.stageLabel;
              return (
                <button
                  key={wp.stageCode}
                  type="button"
                  onClick={() => jumpToProgress(wp.progress, null)}
                  aria-label={`Orbit stage ${wp.stageCode}: ${label}`}
                  className={`arsenal-waypoint-dot ${waypointIndex === idx ? "is-current" : ""}`}
                >
                  <span className="arsenal-waypoint-code">{wp.stageCode}</span>
                  <span className="arsenal-waypoint-pip" aria-hidden="true" />
                </button>
              );
            })}
          </nav>
        )}

        <div className="arsenal-bottom-hint" aria-hidden="true">
          <span>
            {!hasSkills
              ? "TECHNICAL ARSENAL READY"
              : pinnedId
                ? "TAP NODE TO RELEASE"
                : waypointIndex < CAMERA_WAYPOINTS.length - 1
                  ? "SCROLL ORBIT // HOVER NODE TO TRACE CONNECTIONS"
                  : "ECOSYSTEM OVERVIEW"}
          </span>
        </div>
      </div>
    </section>
  );
}
