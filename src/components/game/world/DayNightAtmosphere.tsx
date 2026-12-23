"use client";

import { useLayoutEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { DayPhase } from "@/types/game";

interface AtmospherePreset {
  sky: THREE.Color;
  fog: THREE.Color;
  sunLight: THREE.Color;
  sunPos: THREE.Vector3;
  sunIntensity: number;
  hemiIntensity: number;
  fillIntensity: number;
  sunOrbPos: THREE.Vector3;
  moonOrbPos: THREE.Vector3;
  starOpacity: number;
}

const PRESETS: Record<DayPhase, AtmospherePreset> = {
  day: {
    sky: new THREE.Color("#52c8ff"),
    fog: new THREE.Color("#7ed8ff"),
    sunLight: new THREE.Color("#fffbeb"),
    sunPos: new THREE.Vector3(32, 46, 28),
    sunIntensity: 1.75,
    hemiIntensity: 1.05,
    fillIntensity: 0.45,
    sunOrbPos: new THREE.Vector3(55, 56, 75),
    moonOrbPos: new THREE.Vector3(-55, -24, 65),
    starOpacity: 0,
  },
  sunset: {
    sky: new THREE.Color("#f97316"),
    fog: new THREE.Color("#fdba74"),
    sunLight: new THREE.Color("#fed7aa"),
    // Low sun angle produces warm golden afternoon light & long dramatic shadows
    sunPos: new THREE.Vector3(58, 15, 22),
    sunIntensity: 1.5,
    hemiIntensity: 0.78,
    fillIntensity: 0.32,
    sunOrbPos: new THREE.Vector3(82, 16, 48),
    moonOrbPos: new THREE.Vector3(-60, 8, 60),
    starOpacity: 0.28,
  },
  night: {
    sky: new THREE.Color("#0f172a"),
    fog: new THREE.Color("#1e293b"),
    sunLight: new THREE.Color("#93c5fd"),
    sunPos: new THREE.Vector3(-28, 34, -22),
    sunIntensity: 0.45,
    hemiIntensity: 0.36,
    fillIntensity: 0.18,
    sunOrbPos: new THREE.Vector3(85, -26, 48),
    moonOrbPos: new THREE.Vector3(-42, 48, 62),
    starOpacity: 0.95,
  },
};

const STAR_GEO = new THREE.SphereGeometry(0.42, 6, 6);
const STAR_COUNT = 54;

function buildStarPositions(): Array<[number, number, number, number]> {
  const arr: Array<[number, number, number, number]> = [];
  for (let i = 0; i < STAR_COUNT; i++) {
    const theta = (i / STAR_COUNT) * Math.PI * 2 + (i % 5) * 0.19;
    const radius = 85 + (i % 7) * 7;
    const y = 34 + ((i * 17) % 44);
    const scale = 0.65 + (i % 4) * 0.25;
    arr.push([Math.cos(theta) * radius, y, Math.sin(theta) * radius, scale]);
  }
  return arr;
}

const STAR_POSITIONS = buildStarPositions();

export function DayNightAtmosphere({ timeOfDay }: { timeOfDay: DayPhase }) {
  const hemiRef = useRef<THREE.HemisphereLight>(null);
  const sunLightRef = useRef<THREE.DirectionalLight>(null);
  const fillLightRef = useRef<THREE.DirectionalLight>(null);
  const sunOrbRef = useRef<THREE.Mesh>(null);
  const moonOrbRef = useRef<THREE.Mesh>(null);
  const starsRef = useRef<THREE.InstancedMesh>(null);
  const starMatRef = useRef<THREE.MeshBasicMaterial>(null);

  const bgColorRef = useRef<THREE.Color>(PRESETS.day.sky.clone());
  const fogColorRef = useRef<THREE.Color>(PRESETS.day.fog.clone());

  useLayoutEffect(() => {
    const mesh = starsRef.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < STAR_POSITIONS.length; i++) {
      const [sx, sy, sz, sc] = STAR_POSITIONS[i];
      dummy.position.set(sx, sy, sz);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }, []);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const alpha = 1 - Math.exp(-1.8 * dt);
    const target = PRESETS[timeOfDay];

    // Smoothly transition sky background & fog
    bgColorRef.current.lerp(target.sky, alpha);
    fogColorRef.current.lerp(target.fog, alpha);
    if (state.scene.background instanceof THREE.Color) {
      state.scene.background.copy(bgColorRef.current);
    }
    if (state.scene.fog instanceof THREE.Fog) {
      state.scene.fog.color.copy(fogColorRef.current);
    }

    // Smoothly transition directional sunlight position, color & intensity
    if (sunLightRef.current) {
      sunLightRef.current.position.lerp(target.sunPos, alpha);
      sunLightRef.current.color.lerp(target.sunLight, alpha);
      sunLightRef.current.intensity = THREE.MathUtils.lerp(
        sunLightRef.current.intensity,
        target.sunIntensity,
        alpha
      );
    }
    if (hemiRef.current) {
      hemiRef.current.intensity = THREE.MathUtils.lerp(
        hemiRef.current.intensity,
        target.hemiIntensity,
        alpha
      );
    }
    if (fillLightRef.current) {
      fillLightRef.current.intensity = THREE.MathUtils.lerp(
        fillLightRef.current.intensity,
        target.fillIntensity,
        alpha
      );
    }

    // Celestial orbs & twinkling night stars
    if (sunOrbRef.current) {
      sunOrbRef.current.position.lerp(target.sunOrbPos, alpha);
    }
    if (moonOrbRef.current) {
      moonOrbRef.current.position.lerp(target.moonOrbPos, alpha);
    }
    if (starMatRef.current) {
      starMatRef.current.opacity = THREE.MathUtils.lerp(
        starMatRef.current.opacity,
        target.starOpacity,
        alpha
      );
      if (starsRef.current) {
        starsRef.current.visible = starMatRef.current.opacity > 0.02;
      }
    }
  });

  return (
    <>
      <color attach="background" args={["#52c8ff"]} />
      <fog attach="fog" args={["#7ed8ff", 78, 185]} />

      <hemisphereLight ref={hemiRef} args={["#ffffff", "#4ade80", 1.05]} />
      <directionalLight
        ref={sunLightRef}
        position={[32, 46, 28]}
        intensity={1.75}
        color="#fffbeb"
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-camera-left={-38}
        shadow-camera-right={38}
        shadow-camera-top={38}
        shadow-camera-bottom={-38}
        shadow-camera-near={4}
        shadow-camera-far={140}
      />
      <directionalLight
        ref={fillLightRef}
        position={[-24, 18, -20]}
        intensity={0.45}
        color="#bae6fd"
      />

      {/* Dynamic Cartoon Sun */}
      <mesh ref={sunOrbRef} position={[55, 56, 75]}>
        <sphereGeometry args={[8.5, 20, 20]} />
        <meshBasicMaterial color="#fde047" />
      </mesh>

      {/* Dynamic Glowing Crescent-Style Moon */}
      <mesh ref={moonOrbRef} position={[-55, -24, 65]}>
        <sphereGeometry args={[5.8, 18, 18]} />
        <meshBasicMaterial color="#e0f2fe" />
      </mesh>

      {/* Instanced Night Sky Stars */}
      <instancedMesh
        ref={starsRef}
        args={[STAR_GEO, undefined, STAR_COUNT]}
        visible={false}
        frustumCulled={false}
      >
        <meshBasicMaterial
          ref={starMatRef}
          color="#fef9c3"
          transparent
          opacity={0}
        />
      </instancedMesh>
    </>
  );
}
