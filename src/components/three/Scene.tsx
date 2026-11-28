
"use client";

import { useRef } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import {
  Float,
  MeshDistortMaterial,
  Sparkles,
  Stars,
} from "@react-three/drei";
import * as THREE from "three";

function EnergyCore() {
  const core = useRef<THREE.Mesh>(null);
  const group = useRef<THREE.Group>(null);

  useFrame((state, delta) => {
    if (core.current) {
      core.current.rotation.y += delta * 0.18;
      core.current.rotation.x += delta * 0.08;
    }

    if (group.current) {
      group.current.rotation.y = THREE.MathUtils.lerp(
        group.current.rotation.y,
        state.pointer.x * 0.22,
        0.035
      );

      group.current.rotation.x = THREE.MathUtils.lerp(
        group.current.rotation.x,
        -state.pointer.y * 0.16,
        0.035
      );
    }
  });

  return (
    <group ref={group}>

      {/* Main energy sphere */}
      <Float speed={1.5} rotationIntensity={0.3} floatIntensity={0.5}>
        <mesh ref={core}>
          <icosahedronGeometry args={[1.18, 32]} />

          <MeshDistortMaterial
            color="#8655ff"
            emissive="#4915c9"
            emissiveIntensity={1.1}
            roughness={0.15}
            metalness={0.65}
            distort={0.32}
            speed={2}
          />
        </mesh>
      </Float>

      {/* Inner glowing core */}
      <mesh scale={0.67}>
        <sphereGeometry args={[1, 48, 48]} />
        <meshBasicMaterial
          color="#c8aaff"
          transparent
          opacity={0.12}
        />
      </mesh>

      {/* First orbital ring */}
      <mesh rotation={[1.15, 0.2, 0.35]}>
        <torusGeometry args={[1.75, 0.012, 16, 160]} />
        <meshStandardMaterial
          color="#a987ff"
          emissive="#7a38ff"
          emissiveIntensity={2}
        />
      </mesh>

      {/* Second orbital ring */}
      <mesh rotation={[0.65, 1.1, -0.4]}>
        <torusGeometry args={[2.05, 0.009, 16, 160]} />
        <meshStandardMaterial
          color="#62dfff"
          emissive="#39aaff"
          emissiveIntensity={1.8}
        />
      </mesh>

      {/* Outer orbital ring */}
      <mesh rotation={[1.7, 0.5, 0.7]}>
        <torusGeometry args={[2.35, 0.006, 12, 160]} />
        <meshBasicMaterial
          color="#a987ff"
          transparent
          opacity={0.45}
        />
      </mesh>

      {/* Orbiting satellite */}
      <Satellite />

    </group>
  );
}

function Satellite() {
  const satellite = useRef<THREE.Group>(null);

  useFrame((state) => {
    if (satellite.current) {
      const t = state.clock.elapsedTime * 0.45;

      satellite.current.position.set(
        Math.cos(t) * 2.1,
        Math.sin(t * 1.4) * 0.65,
        Math.sin(t) * 1.2
      );
    }
  });

  return (
    <group ref={satellite}>
      <mesh>
        <icosahedronGeometry args={[0.095, 2]} />
        <meshStandardMaterial
          color="#70eaff"
          emissive="#2ebdff"
          emissiveIntensity={3}
        />
      </mesh>

      <pointLight color="#63dfff" intensity={1.5} distance={2} />
    </group>
  );
}

function SceneContent() {
  return (
    <>
      <ambientLight intensity={0.8} />

      <pointLight
        position={[4, 3, 4]}
        intensity={25}
        color="#9664ff"
      />

      <pointLight
        position={[-4, -2, 3]}
        intensity={15}
        color="#3cbfff"
      />

      <spotLight
        position={[0, 5, 5]}
        intensity={20}
        angle={0.6}
        penumbra={1}
      />

      <EnergyCore />

      <Sparkles
        count={120}
        scale={6}
        size={2}
        speed={0.35}
        opacity={0.65}
        color="#a78bfa"
      />

      <Stars
        radius={12}
        depth={5}
        count={450}
        factor={2}
        saturation={0.6}
        fade
        speed={0.4}
      />
    </>
  );
}

export default function Scene() {
  return (
    <Canvas
      camera={{
        position: [0, 0, 6.5],
        fov: 45,
      }}
      dpr={[1, 1.5]}
      gl={{
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      }}
      style={{
        width: "100%",
        height: "100%",
      }}
    >
      <SceneContent />
    </Canvas>
  );
}
