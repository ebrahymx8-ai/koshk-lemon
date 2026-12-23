"use client";

import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { PointerLockControls } from "@react-three/drei";
import * as THREE from "three";
import type { PointerLockControls as PointerLockControlsImpl } from "three-stdlib";
import {
  CUSTOMER_SLOTS,
  PLAYER_SPAWN,
  STATION_POSITIONS,
  WORLD_BOUNDS,
  WORLD_OBSTACLES,
} from "@/lib/worldLayout";
import type {
  CustomerOrderInfo,
  DroppedItem,
  HeldItem,
  MobileInputState,
  StationId,
} from "@/types/game";

export interface RawAimHit {
  station: StationId;
  customerId?: string;
  droppedItemId?: string;
}

export interface LocalPlayerPose {
  position: [number, number, number];
  velocity: [number, number];
  rotationY: number;
  moving: boolean;
}

interface FirstPersonControllerProps {
  uiModalOpen: boolean;
  customers: CustomerOrderInfo[];
  droppedItems: DroppedItem[];
  heldItem: HeldItem;
  moveSpeed: number;
  mobileInputRef: React.MutableRefObject<MobileInputState>;
  dropPosRef: React.MutableRefObject<[number, number, number]>;
  playerPoseRef: React.MutableRefObject<LocalPlayerPose>;
  onAimChange: (hit: RawAimHit | null) => void;
  onPointerLockChange?: (locked: boolean) => void;
  onTriggerInteract: () => void;
  onTriggerDrop: () => void;
}

const PLAYER_RADIUS = 0.42;
const SPRINT_MULTIPLIER = 1.32;
const ACCEL_RATE = 18;
const DECEL_RATE = 16;

interface Vec2Out {
  x: number;
  z: number;
}

function resolveCollisionsInPlace(nextX: number, nextZ: number, out: Vec2Out): void {
  let x = Math.max(WORLD_BOUNDS.minX, Math.min(WORLD_BOUNDS.maxX, nextX));
  let z = Math.max(WORLD_BOUNDS.minZ, Math.min(WORLD_BOUNDS.maxZ, nextZ));

  for (let i = 0; i < WORLD_OBSTACLES.length; i++) {
    const box = WORLD_OBSTACLES[i];
    const minX = box.minX - PLAYER_RADIUS;
    const maxX = box.maxX + PLAYER_RADIUS;
    const minZ = box.minZ - PLAYER_RADIUS;
    const maxZ = box.maxZ + PLAYER_RADIUS;

    if (x > minX && x < maxX && z > minZ && z < maxZ) {
      const pushLeft = x - minX;
      const pushRight = maxX - x;
      const pushBack = z - minZ;
      const pushFront = maxZ - z;
      const minPush = Math.min(pushLeft, pushRight, pushBack, pushFront);
      if (minPush === pushLeft) x = minX;
      else if (minPush === pushRight) x = maxX;
      else if (minPush === pushBack) z = minZ;
      else z = maxZ;
    }
  }
  out.x = x;
  out.z = z;
}

const STATIC_STATIONS: ReadonlyArray<{
  hit: RawAimHit;
  x: number;
  y: number;
  z: number;
  maxDist: number;
  minDot: number;
}> = [
  {
    hit: { station: "lemon_pile" },
    x: STATION_POSITIONS.lemonPile.x,
    y: STATION_POSITIONS.lemonPile.y,
    z: STATION_POSITIONS.lemonPile.z,
    maxDist: 5.5,
    minDot: 0.78,
  },
  {
    hit: { station: "cutting_board" },
    x: STATION_POSITIONS.cuttingBoard.x,
    y: STATION_POSITIONS.cuttingBoard.y,
    z: STATION_POSITIONS.cuttingBoard.z,
    maxDist: 3.5,
    minDot: 0.88,
  },
  {
    hit: { station: "juicer" },
    x: STATION_POSITIONS.juicer.x,
    y: STATION_POSITIONS.juicer.y,
    z: STATION_POSITIONS.juicer.z,
    maxDist: 3.5,
    minDot: 0.88,
  },
  {
    hit: { station: "cups_station" },
    x: STATION_POSITIONS.cupsStation.x,
    y: STATION_POSITIONS.cupsStation.y,
    z: STATION_POSITIONS.cupsStation.z,
    maxDist: 3.5,
    minDot: 0.88,
  },
  {
    hit: { station: "shop_corner" },
    x: STATION_POSITIONS.shopCorner.x,
    y: STATION_POSITIONS.shopCorner.y,
    z: STATION_POSITIONS.shopCorner.z,
    maxDist: 4.2,
    minDot: 0.84,
  },
];

export function FirstPersonController({
  uiModalOpen,
  customers,
  droppedItems,
  heldItem,
  moveSpeed,
  mobileInputRef,
  dropPosRef,
  playerPoseRef,
  onAimChange,
  onPointerLockChange,
  onTriggerInteract,
  onTriggerDrop,
}: FirstPersonControllerProps) {
  const { camera } = useThree();
  const controlsRef = useRef<PointerLockControlsImpl | null>(null);
  const heldGroupRef = useRef<THREE.Group>(null);
  const keysRef = useRef<Record<string, boolean>>({});
  const lastHitKeyRef = useRef<string>("");
  const walkBobRef = useRef<number>(0);
  const isLockedRef = useRef<boolean>(false);

  // Scratch vectors & velocity state to avoid any per-frame allocations
  const forwardVec = useRef(new THREE.Vector3());
  const rightVec = useRef(new THREE.Vector3());
  const wishDir = useRef(new THREE.Vector3());
  const camDir = useRef(new THREE.Vector3());
  const toTarget = useRef(new THREE.Vector3());
  const upVec = useRef(new THREE.Vector3(0, 1, 0));
  const eulerRef = useRef(new THREE.Euler(0, 0, 0, "YXZ"));
  const velocityRef = useRef<{ x: number; z: number }>({ x: 0, z: 0 });
  const collisionScratchRef = useRef<Vec2Out>({ x: 0, z: 0 });

  // Initial spawn position & orientation facing the counter, street, and mountains (+Z)
  useEffect(() => {
    camera.position.set(PLAYER_SPAWN.x, PLAYER_SPAWN.y, PLAYER_SPAWN.z);
    camera.lookAt(0, 1.35, 6);
  }, [camera]);

  // Release pointer lock automatically when a modal opens
  useEffect(() => {
    if (uiModalOpen && controlsRef.current?.isLocked) {
      controlsRef.current.unlock();
    }
  }, [uiModalOpen]);

  // Keyboard & mouse click bindings
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (uiModalOpen) return;
      const code = e.code;
      keysRef.current[code] = true;
      if (code === "KeyE" && !e.repeat) {
        onTriggerInteract();
      } else if ((code === "KeyQ" || code === "KeyG") && !e.repeat) {
        onTriggerDrop();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current[e.code] = false;
    };

    const onMouseDown = (e: MouseEvent) => {
      if (uiModalOpen) return;
      if (e.button === 0 && isLockedRef.current) {
        onTriggerInteract();
      }
    };

    const onBlur = () => {
      keysRef.current = {};
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("blur", onBlur);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("blur", onBlur);
    };
  }, [uiModalOpen, onTriggerInteract, onTriggerDrop]);

  useFrame((state, delta) => {
    const cam = state.camera;
    // Strict clamped delta for deterministic, immediate client-side movement
    const dt = Math.min(delta, 0.05);

    // Apply mobile touch look deltas immediately
    const mobile = mobileInputRef.current;
    if (!uiModalOpen && (mobile.lookDeltaX !== 0 || mobile.lookDeltaY !== 0)) {
      eulerRef.current.setFromQuaternion(cam.quaternion, "YXZ");
      eulerRef.current.y -= mobile.lookDeltaX * 0.0058;
      eulerRef.current.x = Math.max(
        -Math.PI / 2.4,
        Math.min(Math.PI / 2.4, eulerRef.current.x - mobile.lookDeltaY * 0.0058)
      );
      cam.quaternion.setFromEuler(eulerRef.current);
      mobile.lookDeltaX = 0;
      mobile.lookDeltaY = 0;
    }

    // Client-side predicted movement (WASD / Arrows + Shift Sprint + Mobile Joystick)
    const vel = velocityRef.current;
    let targetVx = 0;
    let targetVz = 0;

    if (!uiModalOpen) {
      const keys = keysRef.current;
      const f =
        (keys.KeyW || keys.ArrowUp || mobile.forward ? 1 : 0) -
        (keys.KeyS || keys.ArrowDown || mobile.backward ? 1 : 0);
      const s =
        (keys.KeyD || keys.ArrowRight || mobile.right ? 1 : 0) -
        (keys.KeyA || keys.ArrowLeft || mobile.left ? 1 : 0);

      if (f !== 0 || s !== 0) {
        const sprinting = Boolean(keys.ShiftLeft || keys.ShiftRight);
        const speed = sprinting ? moveSpeed * SPRINT_MULTIPLIER : moveSpeed;

        cam.getWorldDirection(forwardVec.current);
        forwardVec.current.y = 0;
        if (forwardVec.current.lengthSq() > 0.0001) {
          forwardVec.current.normalize();
        }
        rightVec.current.crossVectors(forwardVec.current, upVec.current).normalize();

        wishDir.current
          .set(0, 0, 0)
          .addScaledVector(forwardVec.current, f)
          .addScaledVector(rightVec.current, s);
        if (wishDir.current.lengthSq() > 0.0001) {
          wishDir.current.normalize();
          targetVx = wishDir.current.x * speed;
          targetVz = wishDir.current.z * speed;
        }
      }
    }

    // Smooth snappy acceleration / deceleration (instant response, no sluggishness)
    const hasInput = targetVx !== 0 || targetVz !== 0;
    const blend = 1 - Math.exp(-(hasInput ? ACCEL_RATE : DECEL_RATE) * dt);
    vel.x += (targetVx - vel.x) * blend;
    vel.z += (targetVz - vel.z) * blend;

    if (!hasInput && Math.abs(vel.x) < 0.04 && Math.abs(vel.z) < 0.04) {
      vel.x = 0;
      vel.z = 0;
    }

    const speedSq = vel.x * vel.x + vel.z * vel.z;
    const isMoving = speedSq > 0.05;

    if (speedSq > 0.0001) {
      const col = collisionScratchRef.current;
      resolveCollisionsInPlace(
        cam.position.x + vel.x * dt,
        cam.position.z + vel.z * dt,
        col
      );
      cam.position.set(col.x, cam.position.y, col.z);
    }

    // Subtle footsteps head-bob
    if (isMoving) {
      walkBobRef.current += dt * (Math.sqrt(speedSq) * 1.45);
      cam.position.setY(PLAYER_SPAWN.y + Math.sin(walkBobRef.current) * 0.032);
    } else {
      cam.position.setY(
        THREE.MathUtils.lerp(cam.position.y, PLAYER_SPAWN.y, Math.min(1, dt * 10))
      );
    }

    // Position the first-person held item in bottom-right of camera view
    if (heldGroupRef.current) {
      const bobX = isMoving ? Math.cos(walkBobRef.current * 0.5) * 0.025 : 0;
      const bobY = isMoving ? Math.abs(Math.sin(walkBobRef.current * 0.5)) * 0.025 : 0;
      heldGroupRef.current.position.copy(cam.position);
      heldGroupRef.current.quaternion.copy(cam.quaternion);
      heldGroupRef.current.translateX(0.36 + bobX);
      heldGroupRef.current.translateY(-0.28 - bobY);
      heldGroupRef.current.translateZ(-0.62);
    }

    // Publish live 3D player position, velocity & yaw locally (never overwritten by Firestore!)
    cam.getWorldDirection(camDir.current);
    const pose = playerPoseRef.current;
    pose.position[0] = cam.position.x;
    pose.position[1] = cam.position.y;
    pose.position[2] = cam.position.z;
    pose.velocity[0] = vel.x;
    pose.velocity[1] = vel.z;
    pose.rotationY = Math.atan2(camDir.current.x, camDir.current.z);
    pose.moving = isMoving;

    // Track ground drop coordinate ~1.15m directly in front of player (zero allocation)
    forwardVec.current.set(camDir.current.x, 0, camDir.current.z);
    if (forwardVec.current.lengthSq() > 0.0001) {
      forwardVec.current.normalize();
    } else {
      forwardVec.current.set(0, 0, 1);
    }
    const dropCol = collisionScratchRef.current;
    resolveCollisionsInPlace(
      cam.position.x + forwardVec.current.x * 1.15,
      cam.position.z + forwardVec.current.z * 1.15,
      dropCol
    );
    dropPosRef.current[0] = dropCol.x;
    dropPosRef.current[1] = 0.14;
    dropPosRef.current[2] = dropCol.z;

    // Zero-allocation crosshair target evaluation
    let bestScore = -Infinity;
    let bestStation: StationId | null = null;
    let bestCustomerId: string | undefined;
    let bestDroppedId: string | undefined;

    for (let i = 0; i < STATIC_STATIONS.length; i++) {
      const st = STATIC_STATIONS[i];
      toTarget.current.set(
        st.x - cam.position.x,
        st.y - cam.position.y,
        st.z - cam.position.z
      );
      const dist = toTarget.current.length();
      if (dist > st.maxDist || dist < 0.1) continue;
      toTarget.current.divideScalar(dist);
      const dot = camDir.current.dot(toTarget.current);
      if (dot < st.minDot) continue;
      const score = dot * 3 - dist * 0.25;
      if (score > bestScore) {
        bestScore = score;
        bestStation = st.hit.station;
        bestCustomerId = undefined;
        bestDroppedId = undefined;
      }
    }

    for (let i = 0; i < customers.length; i++) {
      const c = customers[i];
      if (c.status !== "waiting") continue;
      const slot = CUSTOMER_SLOTS[c.slotIndex] ?? CUSTOMER_SLOTS[1];
      toTarget.current.set(
        slot.x - cam.position.x,
        1.35 - cam.position.y,
        slot.z - cam.position.z
      );
      const dist = toTarget.current.length();
      if (dist > 4.5 || dist < 0.1) continue;
      toTarget.current.divideScalar(dist);
      const dot = camDir.current.dot(toTarget.current);
      if (dot < 0.86) continue;
      const score = dot * 3 - dist * 0.25;
      if (score > bestScore) {
        bestScore = score;
        bestStation = "customer";
        bestCustomerId = c.id;
        bestDroppedId = undefined;
      }
    }

    for (let i = 0; i < droppedItems.length; i++) {
      const item = droppedItems[i];
      toTarget.current.set(
        item.position[0] - cam.position.x,
        0.22 - cam.position.y,
        item.position[2] - cam.position.z
      );
      const dist = toTarget.current.length();
      if (dist > 3.6 || dist < 0.1) continue;
      toTarget.current.divideScalar(dist);
      const dot = camDir.current.dot(toTarget.current);
      if (dot < 0.84) continue;
      const score = dot * 3 - dist * 0.25;
      if (score > bestScore) {
        bestScore = score;
        bestStation = "dropped_item";
        bestCustomerId = undefined;
        bestDroppedId = item.id;
      }
    }

    const hitKey = bestStation
      ? `${bestStation}:${bestCustomerId ?? ""}:${bestDroppedId ?? ""}`
      : "";
    if (hitKey !== lastHitKeyRef.current) {
      lastHitKeyRef.current = hitKey;
      onAimChange(
        bestStation
          ? {
              station: bestStation,
              customerId: bestCustomerId,
              droppedItemId: bestDroppedId,
            }
          : null
      );
    }
  });

  return (
    <>
      <PointerLockControls
        ref={controlsRef}
        enabled={!uiModalOpen}
        selector="#koshk-canvas-lock-trigger"
        onLock={() => {
          isLockedRef.current = true;
          onPointerLockChange?.(true);
        }}
        onUnlock={() => {
          isLockedRef.current = false;
          onPointerLockChange?.(false);
        }}
      />

      {/* First-Person Held Item attached smoothly to camera */}
      <group ref={heldGroupRef} visible={heldItem.type !== "none"}>
        {heldItem.type === "whole_lemon" && (
          <group rotation={[0.2, 0.5, 0]}>
            <mesh scale={[1.25, 0.9, 0.9]}>
              <sphereGeometry args={[0.11, 14, 12]} />
              <meshStandardMaterial
                color="#ffe600"
                emissive="#facc15"
                emissiveIntensity={0.2}
                roughness={0.3}
              />
            </mesh>
            <mesh position={[0.09, 0.08, 0]} rotation={[0, 0, -0.5]}>
              <sphereGeometry args={[0.042, 8, 8]} />
              <meshStandardMaterial color="#22c55e" roughness={0.4} />
            </mesh>
          </group>
        )}

        {heldItem.type === "cut_lemon" && (
          <group rotation={[0.45, 0.3, 0.15]}>
            <mesh position={[-0.06, 0, 0]}>
              <cylinderGeometry args={[0.085, 0.065, 0.06, 14]} />
              <meshStandardMaterial color="#fef08a" roughness={0.3} />
            </mesh>
            <mesh position={[0.07, 0.02, -0.02]} rotation={[0.2, 0, -0.25]}>
              <cylinderGeometry args={[0.085, 0.065, 0.06, 14]} />
              <meshStandardMaterial color="#ffe600" roughness={0.3} />
            </mesh>
          </group>
        )}

        {heldItem.type === "lemonade_cup" && (
          <group rotation={[0.08, 0, -0.06]}>
            <mesh>
              <cylinderGeometry args={[0.085, 0.064, 0.21, 16]} />
              <meshStandardMaterial
                color="#fef9c3"
                transparent
                opacity={0.75}
                roughness={0.18}
              />
            </mesh>
            <mesh position={[0, -0.015, 0]}>
              <cylinderGeometry args={[0.076, 0.058, 0.165, 16]} />
              <meshStandardMaterial
                color="#ffe600"
                emissive="#facc15"
                emissiveIntensity={0.35}
              />
            </mesh>
            <mesh position={[0.025, 0.13, 0]} rotation={[0, 0, -0.2]}>
              <cylinderGeometry args={[0.012, 0.012, 0.16, 8]} />
              <meshStandardMaterial color="#ff2a3a" />
            </mesh>
          </group>
        )}
      </group>
    </>
  );
}
