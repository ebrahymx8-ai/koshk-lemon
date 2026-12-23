"use client";

import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { ShopItemId } from "@/types/game";

// Shared geometries & materials for all purchased gear items (table + workshop + first-person + remote handSocket)
const GEAR_GEO = {
  basketBody: new THREE.CylinderGeometry(0.16, 0.12, 0.18, 12),
  basketRim: new THREE.TorusGeometry(0.16, 0.018, 6, 16),
  basketArch: new THREE.TorusGeometry(0.145, 0.014, 6, 14, Math.PI),
  scoopHandle: new THREE.CylinderGeometry(0.02, 0.024, 0.28, 8),
  scoopBowl: new THREE.SphereGeometry(
    0.085,
    10,
    8,
    0,
    Math.PI * 2,
    Math.PI * 0.45,
    Math.PI * 0.55
  ),
  cartBox: new THREE.BoxGeometry(0.28, 0.16, 0.2),
  cartWheel: new THREE.CylinderGeometry(0.048, 0.048, 0.03, 10),
  boardSlab: new THREE.BoxGeometry(0.28, 0.035, 0.2),
  knifeBlade: new THREE.BoxGeometry(0.24, 0.018, 0.065),
  knifeHandle: new THREE.BoxGeometry(0.11, 0.03, 0.045),
  juicerBase: new THREE.CylinderGeometry(0.12, 0.14, 0.14, 12),
  juicerCone: new THREE.ConeGeometry(0.095, 0.12, 10),
  blenderJar: new THREE.CylinderGeometry(0.1, 0.085, 0.22, 12),
  dispenserBody: new THREE.CylinderGeometry(0.095, 0.095, 0.3, 12),
  iceCube: new THREE.BoxGeometry(0.065, 0.065, 0.065),
  mintLeaf: new THREE.SphereGeometry(0.055, 8, 6),
  bottleBody: new THREE.CylinderGeometry(0.065, 0.072, 0.22, 12),
  bottleNeck: new THREE.CylinderGeometry(0.026, 0.04, 0.08, 10),
  capCrown: new THREE.CylinderGeometry(0.11, 0.12, 0.1, 12),
  capBrim: new THREE.BoxGeometry(0.17, 0.024, 0.12),
  neonBar: new THREE.BoxGeometry(0.28, 0.12, 0.05),
  megaphone: new THREE.ConeGeometry(0.11, 0.22, 12),
  promoBox: new THREE.BoxGeometry(0.22, 0.2, 0.22),
  ribbon: new THREE.BoxGeometry(0.23, 0.21, 0.04),
  // Paid Juicer Tiers & Capacity Accessories shared geometries
  pressBasePlate: new THREE.BoxGeometry(0.32, 0.045, 0.26),
  pressColumn: new THREE.CylinderGeometry(0.024, 0.028, 0.36, 10),
  pressArm: new THREE.BoxGeometry(0.04, 0.04, 0.28),
  pressGrip: new THREE.SphereGeometry(0.036, 10, 8),
  pressPlunger: new THREE.CylinderGeometry(0.075, 0.085, 0.07, 12),
  clearCylinder: new THREE.CylinderGeometry(0.095, 0.085, 0.22, 14),
  juiceColumn: new THREE.CylinderGeometry(0.08, 0.074, 0.16, 14),
  chopGridBar: new THREE.BoxGeometry(0.22, 0.025, 0.022),
  twinHousing: new THREE.BoxGeometry(0.38, 0.12, 0.24),
  barrelBody: new THREE.CylinderGeometry(0.135, 0.125, 0.28, 14),
  barrelBand: new THREE.TorusGeometry(0.134, 0.012, 6, 16),
  pipeLong: new THREE.CylinderGeometry(0.032, 0.032, 0.34, 10),
  pipeLeg: new THREE.CylinderGeometry(0.016, 0.02, 0.16, 8),
  pipeElbow: new THREE.SphereGeometry(0.04, 10, 8),
  valveWheel: new THREE.TorusGeometry(0.045, 0.01, 6, 12),
};

const GEAR_MAT = {
  wicker: new THREE.MeshStandardMaterial({ color: "#b45309", roughness: 0.8 }),
  wickerRim: new THREE.MeshStandardMaterial({ color: "#d97706", roughness: 0.72 }),
  gold: new THREE.MeshStandardMaterial({
    color: "#facc15",
    emissive: "#eab308",
    emissiveIntensity: 0.25,
    metalness: 0.4,
    roughness: 0.3,
  }),
  steel: new THREE.MeshStandardMaterial({
    color: "#e2e8f0",
    metalness: 0.6,
    roughness: 0.25,
  }),
  darkWheel: new THREE.MeshStandardMaterial({ color: "#1e293b", roughness: 0.85 }),
  wood: new THREE.MeshStandardMaterial({ color: "#ca8a04", roughness: 0.65 }),
  woodDark: new THREE.MeshStandardMaterial({ color: "#78350f", roughness: 0.78 }),
  emerald: new THREE.MeshStandardMaterial({ color: "#10b981", roughness: 0.5 }),
  blue: new THREE.MeshStandardMaterial({ color: "#3b82f6", roughness: 0.4 }),
  sky: new THREE.MeshStandardMaterial({ color: "#0284c7", roughness: 0.4 }),
  cyan: new THREE.MeshStandardMaterial({ color: "#06b6d4", roughness: 0.35 }),
  ice: new THREE.MeshStandardMaterial({
    color: "#bae6fd",
    transparent: true,
    opacity: 0.65,
    roughness: 0.14,
  }),
  juiceGlow: new THREE.MeshStandardMaterial({
    color: "#ffe600",
    emissive: "#facc15",
    emissiveIntensity: 0.35,
    roughness: 0.22,
  }),
  mint: new THREE.MeshStandardMaterial({ color: "#22c55e", roughness: 0.5 }),
  terracotta: new THREE.MeshStandardMaterial({ color: "#ea580c", roughness: 0.8 }),
  honey: new THREE.MeshStandardMaterial({
    color: "#f59e0b",
    emissive: "#d97706",
    emissiveIntensity: 0.2,
    roughness: 0.25,
  }),
  purple: new THREE.MeshStandardMaterial({
    color: "#a855f7",
    metalness: 0.25,
    roughness: 0.2,
  }),
  pink: new THREE.MeshStandardMaterial({ color: "#ec4899", roughness: 0.45 }),
  rose: new THREE.MeshStandardMaterial({ color: "#f43f5e", roughness: 0.45 }),
  red: new THREE.MeshStandardMaterial({ color: "#ef4444", roughness: 0.45 }),
  white: new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.5 }),
  neon: new THREE.MeshStandardMaterial({
    color: "#fde047",
    emissive: "#facc15",
    emissiveIntensity: 0.85,
  }),
};

interface GearItemMeshProps {
  itemId: ShopItemId;
  scale?: number;
  animatePreview?: boolean;
}

export function GearItemMesh({
  itemId,
  scale = 1,
  animatePreview = false,
}: GearItemMeshProps) {
  const animPartARef = useRef<THREE.Group>(null);
  const animPartBRef = useRef<THREE.Group>(null);
  const juiceLevelRef = useRef<THREE.Mesh>(null);

  useFrame(({ clock }, delta) => {
    if (!animatePreview) return;
    const dt = Math.min(delta, 0.05);
    const t = clock.getElapsedTime();
    const wave = Math.sin(t * 3.4) * 0.5 + 0.5;

    if (itemId === "hand_juicer" && animPartARef.current) {
      animPartARef.current.rotation.y += dt * 4.5;
      animPartARef.current.position.y = 0.11 - wave * 0.02;
    } else if (itemId === "lever_press") {
      if (animPartARef.current) {
        animPartARef.current.rotation.x = -0.35 + wave * 0.95;
      }
      if (juiceLevelRef.current) {
        const lvl = 0.35 + (1 - wave) * 0.65;
        juiceLevelRef.current.scale.y = lvl;
        juiceLevelRef.current.position.y = 0.05 + lvl * 0.08;
      }
    } else if (itemId === "chopping_lever" && animPartARef.current) {
      animPartARef.current.position.y = 0.28 - wave * 0.13;
    } else if (itemId === "twin_press") {
      const waveA = Math.sin(t * 7.5) * 0.5 + 0.5;
      const waveB = Math.sin(t * 7.5 + Math.PI) * 0.5 + 0.5;
      if (animPartARef.current) animPartARef.current.position.y = 0.29 - waveA * 0.1;
      if (animPartBRef.current) animPartBRef.current.position.y = 0.29 - waveB * 0.1;
    } else if (itemId === "gravity_pipe" && animPartARef.current) {
      animPartARef.current.rotation.z = t * 2.2;
    }
  });

  return (
    <group scale={scale}>
      {/* === 4 PAID JUICER TIERS === */}
      {itemId === "hand_juicer" && (
        <group position={[0, 0.07, 0]}>
          <mesh geometry={GEAR_GEO.juicerBase} material={GEAR_MAT.white} castShadow />
          <group ref={animPartARef} position={[0, 0.11, 0]}>
            <mesh geometry={GEAR_GEO.juicerCone} material={GEAR_MAT.gold} castShadow />
          </group>
        </group>
      )}

      {itemId === "lever_press" && (
        <group position={[0, 0, 0]}>
          <mesh position={[0, 0.0225, 0]} geometry={GEAR_GEO.pressBasePlate} material={GEAR_MAT.darkWheel} castShadow />
          <mesh position={[0, 0.2, -0.09]} geometry={GEAR_GEO.pressColumn} material={GEAR_MAT.steel} castShadow />
          {/* Translucent juice cylinder with dynamic level */}
          <mesh position={[0, 0.15, 0.03]} geometry={GEAR_GEO.clearCylinder} material={GEAR_MAT.ice} />
          <mesh
            ref={juiceLevelRef}
            position={[0, 0.12, 0.03]}
            geometry={GEAR_GEO.juiceColumn}
            material={GEAR_MAT.juiceGlow}
          />
          {/* Hinged overhead lever arm & press plunger */}
          <group ref={animPartARef} position={[0, 0.36, -0.09]}>
            <mesh position={[0, 0, 0.13]} geometry={GEAR_GEO.pressArm} material={GEAR_MAT.steel} castShadow />
            <mesh position={[0, 0, 0.27]} geometry={GEAR_GEO.pressGrip} material={GEAR_MAT.red} />
            <mesh position={[0, -0.08, 0.12]} geometry={GEAR_GEO.pressPlunger} material={GEAR_MAT.gold} castShadow />
          </group>
        </group>
      )}

      {itemId === "chopping_lever" && (
        <group position={[0, 0, 0]}>
          <mesh position={[0, 0.0225, 0]} geometry={GEAR_GEO.pressBasePlate} material={GEAR_MAT.emerald} castShadow />
          <mesh position={[-0.12, 0.2, 0]} geometry={GEAR_GEO.pressColumn} material={GEAR_MAT.steel} castShadow />
          <mesh position={[0.12, 0.2, 0]} geometry={GEAR_GEO.pressColumn} material={GEAR_MAT.steel} castShadow />
          {/* Multi-point chopping & pressing grid head */}
          <group ref={animPartARef} position={[0, 0.26, 0]}>
            <mesh geometry={GEAR_GEO.pressBasePlate} material={GEAR_MAT.darkWheel} castShadow />
            <mesh position={[0, -0.04, -0.04]} geometry={GEAR_GEO.chopGridBar} material={GEAR_MAT.steel} />
            <mesh position={[0, -0.04, 0.04]} geometry={GEAR_GEO.chopGridBar} material={GEAR_MAT.steel} />
            <mesh position={[0, 0.06, 0]} geometry={GEAR_GEO.pressArm} material={GEAR_MAT.gold} />
          </group>
        </group>
      )}

      {itemId === "twin_press" && (
        <group position={[0, 0, 0]}>
          <mesh position={[0, 0.06, 0]} geometry={GEAR_GEO.twinHousing} material={GEAR_MAT.blue} castShadow />
          {/* Twin translucent juice tubes */}
          <mesh position={[-0.095, 0.2, 0.03]} geometry={GEAR_GEO.clearCylinder} material={GEAR_MAT.ice} />
          <mesh position={[0.095, 0.2, 0.03]} geometry={GEAR_GEO.clearCylinder} material={GEAR_MAT.ice} />
          <mesh position={[-0.095, 0.18, 0.03]} geometry={GEAR_GEO.juiceColumn} material={GEAR_MAT.juiceGlow} />
          <mesh position={[0.095, 0.18, 0.03]} geometry={GEAR_GEO.juiceColumn} material={GEAR_MAT.juiceGlow} />
          {/* Dual high-speed press pistons */}
          <group ref={animPartARef} position={[-0.095, 0.28, 0.03]}>
            <mesh geometry={GEAR_GEO.pressPlunger} material={GEAR_MAT.steel} castShadow />
            <mesh position={[0, 0.06, 0]} geometry={GEAR_GEO.pressGrip} material={GEAR_MAT.red} />
          </group>
          <group ref={animPartBRef} position={[0.095, 0.28, 0.03]}>
            <mesh geometry={GEAR_GEO.pressPlunger} material={GEAR_MAT.steel} castShadow />
            <mesh position={[0, 0.06, 0]} geometry={GEAR_GEO.pressGrip} material={GEAR_MAT.gold} />
          </group>
        </group>
      )}

      {/* === 3 PAID CAPACITY & DISTRIBUTION ACCESSORIES === */}
      {itemId === "lemonade_pail" && (
        <group position={[0, 0.09, 0]}>
          <mesh geometry={GEAR_GEO.basketBody} material={GEAR_MAT.gold} castShadow />
          <mesh
            position={[0, 0.09, 0]}
            rotation={[Math.PI / 2, 0, 0]}
            geometry={GEAR_GEO.basketRim}
            material={GEAR_MAT.steel}
          />
          <mesh position={[0, 0.09, 0]} geometry={GEAR_GEO.basketArch} material={GEAR_MAT.steel} />
          <mesh position={[0, 0.02, 0]} geometry={GEAR_GEO.juiceColumn} material={GEAR_MAT.juiceGlow} />
        </group>
      )}

      {itemId === "barrel_cart" && (
        <group position={[0, 0.148, 0]}>
          <mesh rotation={[0, 0, Math.PI / 2]} geometry={GEAR_GEO.barrelBody} material={GEAR_MAT.wicker} castShadow />
          <mesh position={[-0.08, 0, 0]} rotation={[0, Math.PI / 2, 0]} geometry={GEAR_GEO.barrelBand} material={GEAR_MAT.darkWheel} />
          <mesh position={[0.08, 0, 0]} rotation={[0, Math.PI / 2, 0]} geometry={GEAR_GEO.barrelBand} material={GEAR_MAT.darkWheel} />
          <mesh position={[-0.1, -0.1, 0.1]} rotation={[Math.PI / 2, 0, 0]} geometry={GEAR_GEO.cartWheel} material={GEAR_MAT.darkWheel} />
          <mesh position={[-0.1, -0.1, -0.1]} rotation={[Math.PI / 2, 0, 0]} geometry={GEAR_GEO.cartWheel} material={GEAR_MAT.darkWheel} />
          <mesh position={[0.1, -0.1, 0.1]} rotation={[Math.PI / 2, 0, 0]} geometry={GEAR_GEO.cartWheel} material={GEAR_MAT.darkWheel} />
          <mesh position={[0.1, -0.1, -0.1]} rotation={[Math.PI / 2, 0, 0]} geometry={GEAR_GEO.cartWheel} material={GEAR_MAT.darkWheel} />
        </group>
      )}

      {itemId === "gravity_pipe" && (
        <group position={[0, 0.16, 0]}>
          <mesh rotation={[0, 0, Math.PI / 2]} geometry={GEAR_GEO.pipeLong} material={GEAR_MAT.ice} castShadow />
          <mesh rotation={[0, 0, Math.PI / 2]} scale={[0.55, 0.95, 0.55]} geometry={GEAR_GEO.pipeLong} material={GEAR_MAT.juiceGlow} />
          <mesh position={[-0.16, 0, 0]} geometry={GEAR_GEO.pipeElbow} material={GEAR_MAT.cyan} />
          <mesh position={[0.16, 0, 0]} geometry={GEAR_GEO.pipeElbow} material={GEAR_MAT.cyan} />
          {/* Sturdy support legs touching ground y = 0 cleanly */}
          <mesh position={[-0.14, -0.08, 0]} geometry={GEAR_GEO.pipeLeg} material={GEAR_MAT.steel} castShadow />
          <mesh position={[0.14, -0.08, 0]} geometry={GEAR_GEO.pipeLeg} material={GEAR_MAT.steel} castShadow />
          <group ref={animPartARef} position={[0, 0.08, 0]}>
            <mesh geometry={GEAR_GEO.valveWheel} material={GEAR_MAT.red} />
          </group>
        </group>
      )}
      {itemId === "scoop" && (
        <group position={[0, 0.14, 0]} rotation={[0.45, 0.25, 0]}>
          <mesh geometry={GEAR_GEO.scoopHandle} material={GEAR_MAT.wickerRim} castShadow />
          <mesh
            position={[0, 0.15, 0.02]}
            rotation={[Math.PI * 0.4, 0, 0]}
            geometry={GEAR_GEO.scoopBowl}
            material={GEAR_MAT.steel}
            castShadow
          />
        </group>
      )}

      {itemId === "double_scoop" && (
        <group position={[0, 0.15, 0]} rotation={[0.4, 0.2, 0]}>
          <mesh geometry={GEAR_GEO.scoopHandle} material={GEAR_MAT.gold} castShadow />
          <mesh
            position={[-0.04, 0.15, 0.02]}
            rotation={[Math.PI * 0.4, 0, 0.2]}
            geometry={GEAR_GEO.scoopBowl}
            material={GEAR_MAT.steel}
            castShadow
          />
          <mesh
            position={[0.04, 0.15, 0.02]}
            rotation={[Math.PI * 0.4, 0, -0.2]}
            geometry={GEAR_GEO.scoopBowl}
            material={GEAR_MAT.gold}
            castShadow
          />
        </group>
      )}

      {itemId === "medium_basket" && (
        <group position={[0, 0.09, 0]}>
          <mesh geometry={GEAR_GEO.basketBody} material={GEAR_MAT.wicker} castShadow />
          <mesh
            position={[0, 0.09, 0]}
            rotation={[Math.PI / 2, 0, 0]}
            geometry={GEAR_GEO.basketRim}
            material={GEAR_MAT.wickerRim}
          />
          <mesh
            position={[0, 0.09, 0]}
            geometry={GEAR_GEO.basketArch}
            material={GEAR_MAT.woodDark}
          />
        </group>
      )}

      {itemId === "transport_cart" && (
        <group position={[0, 0.11, 0]}>
          <mesh position={[0, 0.03, 0]} geometry={GEAR_GEO.cartBox} material={GEAR_MAT.terracotta} castShadow />
          {[
            [-0.1, -0.06, -0.09],
            [0.1, -0.06, -0.09],
            [-0.1, -0.06, 0.09],
            [0.1, -0.06, 0.09],
          ].map(([wx, wy, wz], idx) => (
            <mesh
              key={idx}
              position={[wx, wy, wz]}
              rotation={[Math.PI / 2, 0, 0]}
              geometry={GEAR_GEO.cartWheel}
              material={GEAR_MAT.darkWheel}
            />
          ))}
        </group>
      )}

      {itemId === "cutting_board" && (
        <group position={[0, 0.03, 0]}>
          <mesh geometry={GEAR_GEO.boardSlab} material={GEAR_MAT.wood} castShadow />
          <mesh position={[-0.17, 0, 0]} geometry={GEAR_GEO.knifeHandle} material={GEAR_MAT.woodDark} />
        </group>
      )}

      {itemId === "fast_knives" && (
        <group position={[0, 0.06, 0]} rotation={[0.15, 0.4, 0]}>
          <mesh position={[0, 0.02, 0]} geometry={GEAR_GEO.knifeBlade} material={GEAR_MAT.steel} castShadow />
          <mesh position={[0.14, 0.02, 0]} geometry={GEAR_GEO.knifeHandle} material={GEAR_MAT.emerald} />
        </group>
      )}

      {itemId === "manual_juicer" && (
        <group position={[0, 0.07, 0]}>
          <mesh geometry={GEAR_GEO.juicerBase} material={GEAR_MAT.white} castShadow />
          <mesh position={[0, 0.11, 0]} geometry={GEAR_GEO.juicerCone} material={GEAR_MAT.gold} castShadow />
        </group>
      )}

      {itemId === "electric_juicer" && (
        <group position={[0, 0.07, 0]}>
          <mesh geometry={GEAR_GEO.juicerBase} material={GEAR_MAT.blue} castShadow />
          <mesh position={[0, 0.12, 0]} geometry={GEAR_GEO.juicerCone} material={GEAR_MAT.cyan} castShadow />
        </group>
      )}

      {itemId === "ice_mint_blender" && (
        <group position={[0, 0.07, 0]}>
          <mesh geometry={GEAR_GEO.juicerBase} material={GEAR_MAT.cyan} castShadow />
          <mesh position={[0, 0.17, 0]} geometry={GEAR_GEO.blenderJar} material={GEAR_MAT.ice} castShadow />
        </group>
      )}

      {itemId === "auto_cup_dispenser" && (
        <group position={[0, 0.15, 0]}>
          <mesh geometry={GEAR_GEO.dispenserBody} material={GEAR_MAT.sky} castShadow />
          <mesh position={[0, 0.16, 0]} geometry={GEAR_GEO.capCrown} material={GEAR_MAT.white} />
        </group>
      )}

      {itemId === "addon_ice" && (
        <group position={[0, 0.09, 0]}>
          <mesh geometry={GEAR_GEO.basketBody} material={GEAR_MAT.sky} castShadow />
          <mesh position={[-0.04, 0.09, 0.02]} rotation={[0.3, 0.4, 0.2]} geometry={GEAR_GEO.iceCube} material={GEAR_MAT.ice} />
          <mesh position={[0.05, 0.1, -0.02]} rotation={[0.1, 0.8, 0.4]} geometry={GEAR_GEO.iceCube} material={GEAR_MAT.ice} />
        </group>
      )}

      {itemId === "addon_mint" && (
        <group position={[0, 0.08, 0]}>
          <mesh geometry={GEAR_GEO.juicerBase} material={GEAR_MAT.terracotta} castShadow />
          <mesh position={[-0.04, 0.11, 0.03]} geometry={GEAR_GEO.mintLeaf} material={GEAR_MAT.mint} />
          <mesh position={[0.05, 0.12, -0.02]} geometry={GEAR_GEO.mintLeaf} material={GEAR_MAT.mint} />
          <mesh position={[0, 0.15, 0]} geometry={GEAR_GEO.mintLeaf} material={GEAR_MAT.emerald} />
        </group>
      )}

      {itemId === "addon_honey" && (
        <group position={[0, 0.1, 0]}>
          <mesh geometry={GEAR_GEO.blenderJar} material={GEAR_MAT.honey} castShadow />
          <mesh position={[0, 0.13, 0]} geometry={GEAR_GEO.capCrown} material={GEAR_MAT.woodDark} />
        </group>
      )}

      {itemId === "addon_luxury_bottles" && (
        <group position={[0, 0.11, 0]}>
          <mesh geometry={GEAR_GEO.bottleBody} material={GEAR_MAT.purple} castShadow />
          <mesh position={[0, 0.14, 0]} geometry={GEAR_GEO.bottleNeck} material={GEAR_MAT.gold} />
        </group>
      )}

      {itemId === "neon_sign" && (
        <group position={[0, 0.08, 0]}>
          <mesh geometry={GEAR_GEO.neonBar} material={GEAR_MAT.neon} castShadow />
        </group>
      )}

      {itemId === "loudspeaker" && (
        <group position={[0, 0.11, 0]} rotation={[Math.PI / 2, 0.3, 0]}>
          <mesh geometry={GEAR_GEO.megaphone} material={GEAR_MAT.pink} castShadow />
        </group>
      )}

      {itemId === "promo_campaign" && (
        <group position={[0, 0.1, 0]}>
          <mesh geometry={GEAR_GEO.promoBox} material={GEAR_MAT.rose} castShadow />
          <mesh geometry={GEAR_GEO.ribbon} material={GEAR_MAT.gold} />
        </group>
      )}

      {itemId === "vip_billboard" && (
        <group position={[0, 0.08, 0]}>
          <mesh position={[0, 0.02, 0]} geometry={GEAR_GEO.pressColumn} material={GEAR_MAT.darkWheel} castShadow />
          <mesh position={[0, 0.18, 0]} geometry={GEAR_GEO.neonBar} material={GEAR_MAT.neon} castShadow />
        </group>
      )}

      {itemId === "influencer_ads" && (
        <group position={[0, 0.11, 0]}>
          <mesh geometry={GEAR_GEO.promoBox} material={GEAR_MAT.purple} castShadow />
          <mesh position={[0, 0.14, 0]} geometry={GEAR_GEO.pressGrip} material={GEAR_MAT.gold} />
        </group>
      )}

      {itemId === "table_lighting" && (
        <group position={[0, 0.08, 0]}>
          <mesh position={[0, 0.04, 0]} geometry={GEAR_GEO.pressColumn} material={GEAR_MAT.darkWheel} castShadow />
          <mesh position={[0, 0.22, 0]} geometry={GEAR_GEO.pressGrip} material={GEAR_MAT.neon} />
        </group>
      )}

      {(itemId === "seating_basic" || itemId === "seating_deluxe") && (
        <group position={[0, 0.08, 0]}>
          <mesh position={[0, 0.04, 0]} geometry={GEAR_GEO.boardSlab} material={GEAR_MAT.wicker} castShadow />
          <mesh
            position={[0, 0.12, -0.07]}
            rotation={[Math.PI / 2, 0, 0]}
            geometry={GEAR_GEO.boardSlab}
            material={itemId === "seating_deluxe" ? GEAR_MAT.sky : GEAR_MAT.emerald}
            scale={[0.85, 0.7, 0.55]}
          />
        </group>
      )}
    </group>
  );
}
