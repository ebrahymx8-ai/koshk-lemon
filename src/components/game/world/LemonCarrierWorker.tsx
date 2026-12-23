"use client";

import { useEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import {
  PlayerCharacterModel,
  type CharacterAnimationInput,
} from "@/components/game/world/PlayerCharacterModel";
import type { CarrierWorkerPhase, CarrierWorkerSyncPayload } from "@/types/game";

interface LemonCarrierWorkerProps {
  enabled: boolean;
  roundEnded: boolean;
  isAuthority: boolean;
  lemonPileRef: React.MutableRefObject<number>;
  carrierSyncRef: React.MutableRefObject<CarrierWorkerSyncPayload>;
  onPickupFromMountain: (requestedCount: number) => number;
  onPlaceAtKiosk: (carriedCount: number) => void;
}

const KIOSK_DROP_POS = { x: -1.45, z: -0.22 };
const MOUNTAIN_PICK_POS = { x: -0.95, z: -19.45 };
const CARRIER_WALK_SPEED = 2.15; // Calm, slow walking pace along the trail
const CARRY_BATCH_COUNT = 3; // Raw whole lemons carried per round trip

function lerpAngle(current: number, target: number, factor: number): number {
  let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * factor;
}

export function LemonCarrierWorker({
  enabled,
  roundEnded,
  isAuthority,
  lemonPileRef,
  carrierSyncRef,
  onPickupFromMountain,
  onPlaceAtKiosk,
}: LemonCarrierWorkerProps) {
  const groupRef = useRef<THREE.Group>(null);
  const initializedRef = useRef<boolean>(false);

  // Pure ref state machine (ZERO setState in useFrame; NO cut, squeeze, serve, or money states)
  const phaseRef = useRef<CarrierWorkerPhase>("idle");
  const timerRef = useRef<number>(1.0);
  const carryingCountRef = useRef<number>(0);
  const pickNonceRef = useRef<number>(0);
  const targetVecRef = useRef<THREE.Vector3>(
    new THREE.Vector3(KIOSK_DROP_POS.x, 0, KIOSK_DROP_POS.z)
  );

  const animStateRef = useRef<CharacterAnimationInput>({
    speed: 0,
    heldType: "none",
    heldCount: 0,
    tool: "basket",
    hasEquippedGear: false,
    pickNonce: 0,
  });

  useEffect(() => {
    if (!groupRef.current || initializedRef.current) return;
    const initial = carrierSyncRef.current;
    groupRef.current.position.set(
      initial.position[0],
      0,
      initial.position[2]
    );
    groupRef.current.rotation.y = initial.rotationY;
    initializedRef.current = true;
  }, [carrierSyncRef]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const group = groupRef.current;
    if (!group || !enabled) return;

    const anim = animStateRef.current;

    // Non-authority online guest: smoothly interpolate from synced room carrier state
    if (!isAuthority) {
      const synced = carrierSyncRef.current;
      const prevX = group.position.x;
      const prevZ = group.position.z;
      targetVecRef.current.set(synced.position[0], 0, synced.position[2]);

      const posAlpha = 1 - Math.exp(-10 * dt);
      const rotAlpha = 1 - Math.exp(-10 * dt);
      group.position.lerp(targetVecRef.current, posAlpha);
      group.rotation.y = lerpAngle(group.rotation.y, synced.rotationY, rotAlpha);

      const moved = Math.hypot(group.position.x - prevX, group.position.z - prevZ);
      anim.speed = dt > 0.0001 ? moved / dt : 0;
      anim.heldType = synced.carryingCount > 0 ? "whole_lemon" : "none";
      anim.heldCount = synced.carryingCount;
      anim.tool = "basket";
      anim.hasEquippedGear = false;
      anim.pickNonce = synced.pickNonce;
      return;
    }

    // Authority (solo or room host): run calm slow mountain <-> kiosk delivery loop
    const hasStock = lemonPileRef.current > 0;
    const stopRequested = roundEnded || (!hasStock && carryingCountRef.current <= 0);
    const rotBlend = 1 - Math.exp(-6.5 * dt);
    let currentSpeed = 0;

    if (stopRequested) {
      phaseRef.current = "idle";
      timerRef.current = 1.2;
      carryingCountRef.current = 0;
      group.rotation.y = lerpAngle(group.rotation.y, 0, rotBlend);
    } else {
      switch (phaseRef.current) {
        case "idle": {
          // Short calm rest at kiosk facing the counter before next mountain trip
          group.rotation.y = lerpAngle(group.rotation.y, 0, rotBlend);
          timerRef.current -= dt;
          if (timerRef.current <= 0 && hasStock) {
            phaseRef.current = "to_mountain";
          }
          break;
        }

        case "to_mountain": {
          if (!hasStock) {
            phaseRef.current = "idle";
            timerRef.current = 1.5;
            break;
          }
          const dx = MOUNTAIN_PICK_POS.x - group.position.x;
          const dz = MOUNTAIN_PICK_POS.z - group.position.z;
          const dist = Math.hypot(dx, dz);

          if (dist <= 0.16) {
            group.position.set(MOUNTAIN_PICK_POS.x, 0, MOUNTAIN_PICK_POS.z);
            const taken = onPickupFromMountain(CARRY_BATCH_COUNT);
            if (taken > 0) {
              carryingCountRef.current = taken;
              pickNonceRef.current += 1;
              phaseRef.current = "carrying";
              timerRef.current = 1.1;
            } else {
              phaseRef.current = "idle";
              timerRef.current = 1.5;
            }
          } else {
            const step = Math.min(dist, CARRIER_WALK_SPEED * dt);
            group.position.x += (dx / dist) * step;
            group.position.z += (dz / dist) * step;
            const targetYaw = Math.atan2(dx, dz);
            group.rotation.y = lerpAngle(group.rotation.y, targetYaw, rotBlend);
            currentSpeed = step / Math.max(dt, 0.0001);
          }
          break;
        }

        case "carrying": {
          // Brief pause at mountain while grabbing and lifting the lemon basket
          group.rotation.y = lerpAngle(group.rotation.y, Math.PI, rotBlend);
          timerRef.current -= dt;
          if (timerRef.current <= 0) {
            phaseRef.current = carryingCountRef.current > 0 ? "to_kiosk" : "idle";
          }
          break;
        }

        case "to_kiosk": {
          const dx = KIOSK_DROP_POS.x - group.position.x;
          const dz = KIOSK_DROP_POS.z - group.position.z;
          const dist = Math.hypot(dx, dz);

          if (dist <= 0.16) {
            group.position.set(KIOSK_DROP_POS.x, 0, KIOSK_DROP_POS.z);
            const dropCount = carryingCountRef.current;
            carryingCountRef.current = 0;
            pickNonceRef.current += 1;
            if (dropCount > 0) {
              onPlaceAtKiosk(dropCount);
            }
            phaseRef.current = "placing";
            timerRef.current = 0.95;
          } else {
            const step = Math.min(dist, CARRIER_WALK_SPEED * dt);
            group.position.x += (dx / dist) * step;
            group.position.z += (dz / dist) * step;
            const targetYaw = Math.atan2(dx, dz);
            group.rotation.y = lerpAngle(group.rotation.y, targetYaw, rotBlend);
            currentSpeed = step / Math.max(dt, 0.0001);
          }
          break;
        }

        case "placing": {
          // Calm pause facing the kiosk counter right after placing whole lemons (never cuts/squeezes)
          group.rotation.y = lerpAngle(group.rotation.y, 0, rotBlend);
          timerRef.current -= dt;
          if (timerRef.current <= 0) {
            phaseRef.current = "idle";
            timerRef.current = 1.85;
          }
          break;
        }
      }
    }

    // Drive shared procedural character animations & handSocket directly via ref
    anim.speed = currentSpeed;
    anim.heldType = carryingCountRef.current > 0 ? "whole_lemon" : "none";
    anim.heldCount = carryingCountRef.current;
    anim.tool = "basket";
    anim.hasEquippedGear = false;
    anim.pickNonce = pickNonceRef.current;

    // Publish live pose & phase to ref for throttled online room synchronization
    const sync = carrierSyncRef.current;
    sync.enabled = enabled;
    sync.phase = phaseRef.current;
    sync.position[0] = group.position.x;
    sync.position[1] = 0;
    sync.position[2] = group.position.z;
    sync.rotationY = group.rotation.y;
    sync.carryingCount = carryingCountRef.current;
    sync.pickNonce = pickNonceRef.current;
  });

  if (!enabled) return null;

  return (
    <group ref={groupRef}>
      <PlayerCharacterModel
        shirtColor="#f97316"
        animStateRef={animStateRef}
      />
    </group>
  );
}
