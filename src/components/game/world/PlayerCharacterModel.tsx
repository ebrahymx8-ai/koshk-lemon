"use client";

import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { GearItemMesh } from "@/components/game/world/GearItemVisuals";
import type { HeldItemType, ShopItemId } from "@/types/game";

export type PlayerToolKind = "none" | "scoop" | "basket";

// Module-level shared geometries & materials reused across all players (zero allocations in useFrame)
const SHARED_GEO = {
  leg: new THREE.CapsuleGeometry(0.095, 0.36, 6, 8),
  shoe: new THREE.BoxGeometry(0.2, 0.12, 0.3),
  torso: new THREE.BoxGeometry(0.5, 0.62, 0.3),
  apronFront: new THREE.BoxGeometry(0.42, 0.52, 0.04),
  apronPocket: new THREE.BoxGeometry(0.22, 0.14, 0.03),
  apronStrap: new THREE.BoxGeometry(0.06, 0.24, 0.32),
  arm: new THREE.CapsuleGeometry(0.075, 0.34, 6, 8),
  hand: new THREE.SphereGeometry(0.088, 10, 10),
  thumb: new THREE.SphereGeometry(0.038, 8, 8),
  head: new THREE.SphereGeometry(0.255, 16, 14),
  eyeWhite: new THREE.SphereGeometry(0.062, 10, 10),
  eyePupil: new THREE.SphereGeometry(0.034, 10, 10),
  eyeHighlight: new THREE.SphereGeometry(0.013, 6, 6),
  eyebrow: new THREE.BoxGeometry(0.09, 0.022, 0.02),
  cheek: new THREE.SphereGeometry(0.038, 8, 8),
  smile: new THREE.TorusGeometry(0.055, 0.012, 6, 12, Math.PI),
  capCrown: new THREE.CylinderGeometry(0.245, 0.265, 0.16, 14),
  capBrim: new THREE.BoxGeometry(0.36, 0.04, 0.24),
  capBadge: new THREE.SphereGeometry(0.045, 8, 8),
  // Held item geometries
  lemon: new THREE.SphereGeometry(0.105, 12, 10),
  lemonLeaf: new THREE.SphereGeometry(0.04, 8, 8),
  basketBody: new THREE.CylinderGeometry(0.2, 0.15, 0.2, 12),
  basketRim: new THREE.TorusGeometry(0.2, 0.022, 6, 16),
  cutLemon: new THREE.CylinderGeometry(0.085, 0.065, 0.058, 12),
  cupOuter: new THREE.CylinderGeometry(0.088, 0.066, 0.22, 14),
  cupJuice: new THREE.CylinderGeometry(0.078, 0.06, 0.17, 14),
  straw: new THREE.CylinderGeometry(0.013, 0.013, 0.17, 8),
  cupIceCube: new THREE.BoxGeometry(0.036, 0.036, 0.036),
  cupMintLeaf: new THREE.SphereGeometry(0.032, 8, 6),
  cupSugarRim: new THREE.TorusGeometry(0.086, 0.013, 6, 16),
  cupLemonSlice: new THREE.CylinderGeometry(0.052, 0.052, 0.015, 12),
  scoopHandle: new THREE.CylinderGeometry(0.022, 0.026, 0.34, 8),
  scoopBowl: new THREE.SphereGeometry(0.095, 10, 8, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.55),
};

const SHARED_MAT = {
  pants: new THREE.MeshStandardMaterial({ color: "#1e3a8a", roughness: 0.78 }),
  shoe: new THREE.MeshStandardMaterial({ color: "#0f172a", roughness: 0.8 }),
  skin: new THREE.MeshStandardMaterial({ color: "#fed7aa", roughness: 0.62 }),
  apron: new THREE.MeshStandardMaterial({ color: "#fde047", roughness: 0.55 }),
  apronPocket: new THREE.MeshStandardMaterial({ color: "#facc15", roughness: 0.6 }),
  white: new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.45 }),
  pupil: new THREE.MeshBasicMaterial({ color: "#0f172a" }),
  eyebrow: new THREE.MeshStandardMaterial({ color: "#451a03", roughness: 0.8 }),
  cheek: new THREE.MeshStandardMaterial({ color: "#fb7185", roughness: 0.7 }),
  smile: new THREE.MeshBasicMaterial({ color: "#7c2d12" }),
  lemon: new THREE.MeshStandardMaterial({
    color: "#ffe600",
    emissive: "#facc15",
    emissiveIntensity: 0.18,
    roughness: 0.32,
  }),
  leaf: new THREE.MeshStandardMaterial({ color: "#22c55e", roughness: 0.4 }),
  basket: new THREE.MeshStandardMaterial({ color: "#b45309", roughness: 0.82 }),
  basketRim: new THREE.MeshStandardMaterial({ color: "#d97706", roughness: 0.75 }),
  cutLemon: new THREE.MeshStandardMaterial({ color: "#fef08a", roughness: 0.3 }),
  cupGlass: new THREE.MeshStandardMaterial({
    color: "#fef9c3",
    transparent: true,
    opacity: 0.76,
    roughness: 0.18,
  }),
  cupJuice: new THREE.MeshStandardMaterial({
    color: "#ffe600",
    emissive: "#facc15",
    emissiveIntensity: 0.32,
  }),
  straw: new THREE.MeshStandardMaterial({ color: "#ff2a3a", roughness: 0.4 }),
  iceCube: new THREE.MeshStandardMaterial({
    color: "#bae6fd",
    transparent: true,
    opacity: 0.85,
    roughness: 0.12,
  }),
  sugarRim: new THREE.MeshStandardMaterial({
    color: "#fffbeb",
    emissive: "#fde68a",
    emissiveIntensity: 0.45,
    roughness: 0.25,
  }),
  scoopWood: new THREE.MeshStandardMaterial({ color: "#d97706", roughness: 0.6 }),
  scoopMetal: new THREE.MeshStandardMaterial({
    color: "#e2e8f0",
    metalness: 0.55,
    roughness: 0.25,
  }),
};

export interface CharacterAnimationInput {
  speed: number;
  heldType: HeldItemType;
  heldCount: number;
  cupAddonsMask?: number;
  tool: PlayerToolKind;
  hasEquippedGear: boolean;
  pickNonce: number;
}

interface PlayerCharacterModelProps {
  shirtColor: string;
  equippedGearId?: ShopItemId | null;
  animStateRef: React.MutableRefObject<CharacterAnimationInput>;
}

export function PlayerCharacterModel({
  shirtColor,
  equippedGearId = null,
  animStateRef,
}: PlayerCharacterModelProps) {
  const bodyRef = useRef<THREE.Group>(null);
  const torsoRef = useRef<THREE.Group>(null);
  const headRef = useRef<THREE.Group>(null);
  const leftEyeRef = useRef<THREE.Group>(null);
  const rightEyeRef = useRef<THREE.Group>(null);
  const leftArmPivotRef = useRef<THREE.Group>(null);
  const rightArmPivotRef = useRef<THREE.Group>(null);
  const leftLegPivotRef = useRef<THREE.Group>(null);
  const rightLegPivotRef = useRef<THREE.Group>(null);

  // Hand socket sub-groups toggled via `.visible` in useFrame (zero setState!)
  const wholeLemonRef = useRef<THREE.Group>(null);
  const lemonBasketRef = useRef<THREE.Group>(null);
  const cutLemonRef = useRef<THREE.Group>(null);
  const cupRef = useRef<THREE.Group>(null);
  const cupIceRef = useRef<THREE.Mesh>(null);
  const cupMintRef = useRef<THREE.Mesh>(null);
  const cupSugarRef = useRef<THREE.Mesh>(null);
  const cupSliceRef = useRef<THREE.Mesh>(null);
  const scoopToolRef = useRef<THREE.Group>(null);
  const equippedGearRef = useRef<THREE.Group>(null);

  // Pure ref animation timers
  const walkPhaseRef = useRef<number>(0);
  const blinkTimerRef = useRef<number>(2.4);
  const lastPickNonceRef = useRef<number>(0);
  const pickTimerRef = useRef<number>(0);

  // Memoize per-player shirt/cap material cleanly (never recreated in useFrame)
  const shirtMat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: shirtColor, roughness: 0.55 }),
    [shirtColor]
  );

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = state.clock.getElapsedTime();
    const anim = animStateRef.current;

    // Detect new pick action
    if (anim.pickNonce !== lastPickNonceRef.current) {
      lastPickNonceRef.current = anim.pickNonce;
      pickTimerRef.current = 0.36;
    }
    if (pickTimerRef.current > 0) {
      pickTimerRef.current = Math.max(0, pickTimerRef.current - dt);
    }

    const isWalking = anim.speed > 0.22;
    const isCarrying = anim.heldType !== "none" || anim.hasEquippedGear;
    const isCarryingBasket =
      anim.heldType === "whole_lemon" &&
      (anim.heldCount >= 4 || anim.tool === "basket");
    const isPicking = pickTimerRef.current > 0;

    // 1. Walk cycle phase driven directly by real speed
    if (isWalking) {
      walkPhaseRef.current += dt * Math.min(16, Math.max(4.5, anim.speed * 1.85));
    }

    const legSwing = isWalking ? Math.sin(walkPhaseRef.current) * 0.58 : 0;
    const walkBob = isWalking ? Math.abs(Math.sin(walkPhaseRef.current)) * 0.055 : 0;
    const breathBob = Math.sin(t * 2.5) * 0.018;

    const blend = 1 - Math.exp(-16 * dt);

    // Body vertical bounce + idle breathing
    if (bodyRef.current) {
      bodyRef.current.position.y = THREE.MathUtils.lerp(
        bodyRef.current.position.y,
        walkBob + breathBob,
        blend
      );
    }

    // Torso subtle lean on pick / breathing scale
    if (torsoRef.current) {
      const pickLean = isPicking
        ? Math.sin((pickTimerRef.current / 0.36) * Math.PI) * 0.24
        : 0;
      torsoRef.current.rotation.x = THREE.MathUtils.lerp(
        torsoRef.current.rotation.x,
        pickLean,
        blend
      );
      torsoRef.current.scale.y = 1 + Math.sin(t * 2.5) * 0.015;
    }

    // Legs (walk animation)
    if (leftLegPivotRef.current) {
      leftLegPivotRef.current.rotation.x = THREE.MathUtils.lerp(
        leftLegPivotRef.current.rotation.x,
        legSwing,
        blend
      );
    }
    if (rightLegPivotRef.current) {
      rightLegPivotRef.current.rotation.x = THREE.MathUtils.lerp(
        rightLegPivotRef.current.rotation.x,
        -legSwing,
        blend
      );
    }

    // Arms (pick > carry > walk > idle)
    const pickReach = isPicking
      ? Math.sin((pickTimerRef.current / 0.36) * Math.PI)
      : 0;

    let targetRightArmX = isWalking ? legSwing * 0.72 : Math.sin(t * 1.9) * 0.05;
    let targetRightArmZ = -0.14;
    let targetLeftArmX = isWalking ? -legSwing * 0.72 : -Math.sin(t * 1.9) * 0.05;
    let targetLeftArmZ = 0.14;

    if (isCarrying) {
      // Carry pose: hold right arm forward steadily around handSocket
      targetRightArmX = -0.96 + (isWalking ? Math.sin(walkPhaseRef.current) * 0.06 : 0);
      targetRightArmZ = isCarryingBasket ? 0.18 : 0.08;
      if (isCarryingBasket) {
        // Two-handed carry for a full lemon basket
        targetLeftArmX = -0.92 + (isWalking ? -Math.sin(walkPhaseRef.current) * 0.06 : 0);
        targetLeftArmZ = -0.22;
      }
    }

    if (isPicking) {
      // Pick pose: extend right hand forward/down to grab lemons
      targetRightArmX = -1.38 * pickReach + targetRightArmX * (1 - pickReach);
      targetRightArmZ = -0.05;
    }

    if (rightArmPivotRef.current) {
      rightArmPivotRef.current.rotation.x = THREE.MathUtils.lerp(
        rightArmPivotRef.current.rotation.x,
        targetRightArmX,
        blend
      );
      rightArmPivotRef.current.rotation.z = THREE.MathUtils.lerp(
        rightArmPivotRef.current.rotation.z,
        targetRightArmZ,
        blend
      );
    }

    if (leftArmPivotRef.current) {
      leftArmPivotRef.current.rotation.x = THREE.MathUtils.lerp(
        leftArmPivotRef.current.rotation.x,
        targetLeftArmX,
        blend
      );
      leftArmPivotRef.current.rotation.z = THREE.MathUtils.lerp(
        leftArmPivotRef.current.rotation.z,
        targetLeftArmZ,
        blend
      );
    }

    // Head subtle idle glance & periodic eye blink
    if (headRef.current) {
      headRef.current.rotation.y = isWalking
        ? Math.sin(walkPhaseRef.current * 0.5) * 0.05
        : Math.sin(t * 0.85) * 0.09;
      headRef.current.rotation.z = Math.sin(t * 1.1) * 0.025;
    }

    blinkTimerRef.current -= dt;
    if (blinkTimerRef.current <= -0.13) {
      blinkTimerRef.current = 2.8 + (Math.sin(t * 13.7) * 0.5 + 0.5) * 2.2;
    }
    const eyeScaleY = blinkTimerRef.current < 0 ? 0.12 : 1;
    if (leftEyeRef.current) leftEyeRef.current.scale.y = eyeScaleY;
    if (rightEyeRef.current) rightEyeRef.current.scale.y = eyeScaleY;

    // Toggle held item socket visuals directly via `.visible` (zero React state churn!)
    if (wholeLemonRef.current) {
      wholeLemonRef.current.visible =
        anim.heldType === "whole_lemon" && !isCarryingBasket;
    }
    if (lemonBasketRef.current) {
      lemonBasketRef.current.visible = isCarryingBasket;
    }
    if (cutLemonRef.current) {
      cutLemonRef.current.visible = anim.heldType === "cut_lemon";
    }
    if (cupRef.current) {
      cupRef.current.visible = anim.heldType === "lemonade_cup";
      const mask = anim.cupAddonsMask ?? 0;
      if (cupIceRef.current) cupIceRef.current.visible = (mask & 1) !== 0;
      if (cupMintRef.current) cupMintRef.current.visible = (mask & 2) !== 0;
      if (cupSugarRef.current) cupSugarRef.current.visible = (mask & 4) !== 0;
      if (cupSliceRef.current) cupSliceRef.current.visible = (mask & 8) !== 0;
    }
    if (scoopToolRef.current) {
      scoopToolRef.current.visible =
        anim.heldType === "none" && !anim.hasEquippedGear && anim.tool === "scoop";
    }
    if (equippedGearRef.current) {
      equippedGearRef.current.visible =
        anim.heldType === "none" && anim.hasEquippedGear;
    }
  });

  return (
    <group ref={bodyRef}>
      {/* === LEGS & SHOES (pivoted at hips y = 0.64) === */}
      <group ref={leftLegPivotRef} position={[-0.14, 0.64, 0]}>
        <mesh position={[0, -0.26, 0]} geometry={SHARED_GEO.leg} material={SHARED_MAT.pants} castShadow />
        <mesh position={[0, -0.54, 0.05]} geometry={SHARED_GEO.shoe} material={SHARED_MAT.shoe} castShadow />
      </group>
      <group ref={rightLegPivotRef} position={[0.14, 0.64, 0]}>
        <mesh position={[0, -0.26, 0]} geometry={SHARED_GEO.leg} material={SHARED_MAT.pants} castShadow />
        <mesh position={[0, -0.54, 0.05]} geometry={SHARED_GEO.shoe} material={SHARED_MAT.shoe} castShadow />
      </group>

      {/* === UPPER BODY (Torso, Apron, Head, Arms, Hand Socket) === */}
      <group ref={torsoRef} position={[0, 0.64, 0]}>
        {/* Shirt Torso */}
        <mesh position={[0, 0.34, 0]} geometry={SHARED_GEO.torso} material={shirtMat} castShadow />

        {/* Lemonade Stand Yellow Apron */}
        <mesh position={[0, 0.3, 0.165]} geometry={SHARED_GEO.apronFront} material={SHARED_MAT.apron} />
        <mesh position={[0, 0.2, 0.19]} geometry={SHARED_GEO.apronPocket} material={SHARED_MAT.apronPocket} />
        <mesh position={[-0.14, 0.56, 0]} geometry={SHARED_GEO.apronStrap} material={SHARED_MAT.white} />
        <mesh position={[0.14, 0.56, 0]} geometry={SHARED_GEO.apronStrap} material={SHARED_MAT.white} />

        {/* === LEFT ARM & HAND (pivoted at left shoulder) === */}
        <group ref={leftArmPivotRef} position={[-0.33, 0.56, 0]}>
          <mesh position={[0, -0.2, 0]} geometry={SHARED_GEO.arm} material={shirtMat} castShadow />
          <mesh position={[0, -0.43, 0.02]} geometry={SHARED_GEO.hand} material={SHARED_MAT.skin} castShadow />
          <mesh position={[0.06, -0.42, 0.06]} geometry={SHARED_GEO.thumb} material={SHARED_MAT.skin} />
        </group>

        {/* === RIGHT ARM, HAND & HELD ITEM SOCKET (pivoted at right shoulder) === */}
        <group ref={rightArmPivotRef} position={[0.33, 0.56, 0]}>
          <mesh position={[0, -0.2, 0]} geometry={SHARED_GEO.arm} material={shirtMat} castShadow />
          <mesh position={[0, -0.43, 0.02]} geometry={SHARED_GEO.hand} material={SHARED_MAT.skin} castShadow />
          <mesh position={[-0.06, -0.42, 0.06]} geometry={SHARED_GEO.thumb} material={SHARED_MAT.skin} />

          {/* === HAND SOCKET (shows held lemon, basket, cut lemon, cup, or scoop tool) === */}
          <group name="handSocket" position={[0, -0.45, 0.12]}>
            {/* Whole Lemon(s) */}
            <group ref={wholeLemonRef} visible={false}>
              <mesh
                scale={[1.22, 0.9, 0.9]}
                geometry={SHARED_GEO.lemon}
                material={SHARED_MAT.lemon}
                castShadow
              />
              <mesh
                position={[0.09, 0.08, 0]}
                rotation={[0, 0, -0.5]}
                geometry={SHARED_GEO.lemonLeaf}
                material={SHARED_MAT.leaf}
              />
            </group>

            {/* Full Lemon Basket (when holding >= 4 lemons or basket upgrade) */}
            <group ref={lemonBasketRef} visible={false} position={[-0.22, -0.02, 0.08]}>
              <mesh geometry={SHARED_GEO.basketBody} material={SHARED_MAT.basket} castShadow />
              <mesh
                position={[0, 0.1, 0]}
                rotation={[Math.PI / 2, 0, 0]}
                geometry={SHARED_GEO.basketRim}
                material={SHARED_MAT.basketRim}
              />
              <mesh position={[-0.06, 0.11, 0.03]} scale={[0.85, 0.65, 0.65]} geometry={SHARED_GEO.lemon} material={SHARED_MAT.lemon} />
              <mesh position={[0.06, 0.11, 0.02]} scale={[0.85, 0.65, 0.65]} geometry={SHARED_GEO.lemon} material={SHARED_MAT.lemon} />
              <mesh position={[0, 0.16, -0.03]} scale={[0.85, 0.65, 0.65]} geometry={SHARED_GEO.lemon} material={SHARED_MAT.lemon} />
            </group>

            {/* Cut Lemon Halves */}
            <group ref={cutLemonRef} visible={false}>
              <mesh position={[-0.05, 0, 0]} rotation={[0.4, 0, 0.2]} geometry={SHARED_GEO.cutLemon} material={SHARED_MAT.cutLemon} />
              <mesh position={[0.06, 0.02, -0.02]} rotation={[0.3, 0.2, -0.25]} geometry={SHARED_GEO.cutLemon} material={SHARED_MAT.lemon} />
            </group>

            {/* Lemonade Cup with Red Straw & Synced Custom Add-ons */}
            <group ref={cupRef} visible={false} rotation={[0.92, 0, 0]} position={[0, 0.02, 0.05]}>
              <mesh geometry={SHARED_GEO.cupOuter} material={SHARED_MAT.cupGlass} />
              <mesh position={[0, -0.015, 0]} geometry={SHARED_GEO.cupJuice} material={SHARED_MAT.cupJuice} />
              <mesh position={[0.025, 0.13, 0]} rotation={[0, 0, -0.18]} geometry={SHARED_GEO.straw} material={SHARED_MAT.straw} />
              <mesh ref={cupIceRef} visible={false} position={[-0.025, 0.072, 0.015]} rotation={[0.3, 0.4, 0.2]} geometry={SHARED_GEO.cupIceCube} material={SHARED_MAT.iceCube} />
              <mesh ref={cupMintRef} visible={false} position={[-0.028, 0.11, -0.01]} scale={[1.25, 0.45, 0.8]} geometry={SHARED_GEO.cupMintLeaf} material={SHARED_MAT.leaf} />
              <mesh ref={cupSugarRef} visible={false} position={[0, 0.108, 0]} rotation={[Math.PI / 2, 0, 0]} geometry={SHARED_GEO.cupSugarRim} material={SHARED_MAT.sugarRim} />
              <mesh ref={cupSliceRef} visible={false} position={[0.082, 0.105, 0]} rotation={[0.15, 0.2, -0.55]} geometry={SHARED_GEO.cupLemonSlice} material={SHARED_MAT.lemon} />
            </group>

            {/* Gathering Scoop Tool */}
            <group ref={scoopToolRef} visible={false} rotation={[0.5, 0, 0]} position={[0, -0.04, 0.08]}>
              <mesh geometry={SHARED_GEO.scoopHandle} material={SHARED_MAT.scoopWood} />
              <mesh position={[0, 0.18, 0.03]} rotation={[Math.PI * 0.4, 0, 0]} geometry={SHARED_GEO.scoopBowl} material={SHARED_MAT.scoopMetal} />
            </group>

            {/* Synced Purchased Gear Item Picked Up from Kiosk Gear Table */}
            <group ref={equippedGearRef} visible={false} position={[0, -0.02, 0.08]}>
              {equippedGearId && <GearItemMesh itemId={equippedGearId} scale={0.95} />}
            </group>
          </group>
        </group>

        {/* === HEAD WITH PROMINENT EXPRESSIVE EYES & LEMONADE CAP === */}
        <group ref={headRef} position={[0, 0.92, 0]}>
          {/* Head sphere */}
          <mesh geometry={SHARED_GEO.head} material={SHARED_MAT.skin} castShadow />

          {/* Left Prominent Eye */}
          <group ref={leftEyeRef} position={[-0.095, 0.03, 0.215]}>
            <mesh geometry={SHARED_GEO.eyeWhite} material={SHARED_MAT.white} />
            <mesh position={[0, 0, 0.042]} geometry={SHARED_GEO.eyePupil} material={SHARED_MAT.pupil} />
            <mesh position={[0.016, 0.018, 0.068]} geometry={SHARED_GEO.eyeHighlight} material={SHARED_MAT.white} />
          </group>

          {/* Right Prominent Eye */}
          <group ref={rightEyeRef} position={[0.095, 0.03, 0.215]}>
            <mesh geometry={SHARED_GEO.eyeWhite} material={SHARED_MAT.white} />
            <mesh position={[0, 0, 0.042]} geometry={SHARED_GEO.eyePupil} material={SHARED_MAT.pupil} />
            <mesh position={[0.016, 0.018, 0.068]} geometry={SHARED_GEO.eyeHighlight} material={SHARED_MAT.white} />
          </group>

          {/* Eyebrows */}
          <mesh position={[-0.095, 0.115, 0.23]} rotation={[0, 0, 0.08]} geometry={SHARED_GEO.eyebrow} material={SHARED_MAT.eyebrow} />
          <mesh position={[0.095, 0.115, 0.23]} rotation={[0, 0, -0.08]} geometry={SHARED_GEO.eyebrow} material={SHARED_MAT.eyebrow} />

          {/* Rosy cheeks & friendly smile */}
          <mesh position={[-0.155, -0.045, 0.195]} geometry={SHARED_GEO.cheek} material={SHARED_MAT.cheek} />
          <mesh position={[0.155, -0.045, 0.195]} geometry={SHARED_GEO.cheek} material={SHARED_MAT.cheek} />
          <mesh position={[0, -0.075, 0.235]} rotation={[0, 0, Math.PI]} geometry={SHARED_GEO.smile} material={SHARED_MAT.smile} />

          {/* Lemonade Stand Visor Cap */}
          <mesh position={[0, 0.22, 0]} geometry={SHARED_GEO.capCrown} material={shirtMat} castShadow />
          <mesh position={[0, 0.165, 0.18]} geometry={SHARED_GEO.capBrim} material={SHARED_MAT.white} castShadow />
          <mesh position={[0, 0.23, 0.25]} scale={[1.2, 0.9, 0.6]} geometry={SHARED_GEO.capBadge} material={SHARED_MAT.lemon} />
        </group>
      </group>
    </group>
  );
}
