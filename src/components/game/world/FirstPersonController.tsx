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

interface FirstPersonControllerProps {
  uiModalOpen: boolean;
  customers: CustomerOrderInfo[];
  droppedItems: DroppedItem[];
  heldItem: HeldItem;
  moveSpeed: number;
  mobileInputRef: React.MutableRefObject<MobileInputState>;
  dropPosRef: React.MutableRefObject<[number, number, number]>;
  playerPoseRef: React.MutableRefObject<{
    position: [number, number, number];
    rotationY: number;
  }>;
  onAimChange: (hit: RawAimHit | null) => void;
  onPointerLockChange?: (locked: boolean) => void;
  onTriggerInteract: () => void;
  onTriggerDrop: () => void;
}

const PLAYER_RADIUS = 0.42;

function resolveCollisions(nextX: number, nextZ: number): [number, number] {
  let x = Math.max(WORLD_BOUNDS.minX, Math.min(WORLD_BOUNDS.maxX, nextX));
  let z = Math.max(WORLD_BOUNDS.minZ, Math.min(WORLD_BOUNDS.maxZ, nextZ));

  for (const box of WORLD_OBSTACLES) {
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
  return [x, z];
}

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

  // Scratch vectors to avoid per-frame allocations
  const forwardVec = useRef(new THREE.Vector3());
  const rightVec = useRef(new THREE.Vector3());
  const moveVec = useRef(new THREE.Vector3());
  const camDir = useRef(new THREE.Vector3());
  const toTarget = useRef(new THREE.Vector3());
  const upVec = useRef(new THREE.Vector3(0, 1, 0));
  const eulerRef = useRef(new THREE.Euler(0, 0, 0, "YXZ"));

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
    const dt = Math.min(delta, 0.08);

    // Apply mobile touch look deltas when present
    const mobile = mobileInputRef.current;
    if (!uiModalOpen && (mobile.lookDeltaX !== 0 || mobile.lookDeltaY !== 0)) {
      eulerRef.current.setFromQuaternion(cam.quaternion, "YXZ");
      eulerRef.current.y -= mobile.lookDeltaX * 0.0055;
      eulerRef.current.x = Math.max(
        -Math.PI / 2.4,
        Math.min(Math.PI / 2.4, eulerRef.current.x - mobile.lookDeltaY * 0.0055)
      );
      cam.quaternion.setFromEuler(eulerRef.current);
      mobile.lookDeltaX = 0;
      mobile.lookDeltaY = 0;
    }

    // Movement (WASD / Arrows + Mobile buttons)
    let isMoving = false;
    if (!uiModalOpen) {
      const keys = keysRef.current;
      const f =
        (keys.KeyW || keys.ArrowUp || mobile.forward ? 1 : 0) -
        (keys.KeyS || keys.ArrowDown || mobile.backward ? 1 : 0);
      const s =
        (keys.KeyD || keys.ArrowRight || mobile.right ? 1 : 0) -
        (keys.KeyA || keys.ArrowLeft || mobile.left ? 1 : 0);

      if (f !== 0 || s !== 0) {
        isMoving = true;
        cam.getWorldDirection(forwardVec.current);
        forwardVec.current.y = 0;
        if (forwardVec.current.lengthSq() > 0.0001) {
          forwardVec.current.normalize();
        }
        rightVec.current.crossVectors(forwardVec.current, upVec.current).normalize();

        moveVec.current
          .set(0, 0, 0)
          .addScaledVector(forwardVec.current, f)
          .addScaledVector(rightVec.current, s);
        if (moveVec.current.lengthSq() > 0.0001) {
          moveVec.current.normalize().multiplyScalar(moveSpeed * dt);
        }

        const [rx, rz] = resolveCollisions(
          cam.position.x + moveVec.current.x,
          cam.position.z + moveVec.current.z
        );
        cam.position.set(rx, cam.position.y, rz);
      }
    }

    // Subtle footsteps head-bob
    if (isMoving) {
      walkBobRef.current += dt * 10;
      cam.position.setY(PLAYER_SPAWN.y + Math.sin(walkBobRef.current) * 0.032);
    } else {
      cam.position.setY(THREE.MathUtils.lerp(cam.position.y, PLAYER_SPAWN.y, dt * 8));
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

    // Crosshair target detection (ray-angle + proximity)
    cam.getWorldDirection(camDir.current);

    // Publish live 3D player position & yaw for proximity voice chat and presence sync
    playerPoseRef.current.position[0] = cam.position.x;
    playerPoseRef.current.position[1] = cam.position.y;
    playerPoseRef.current.position[2] = cam.position.z;
    playerPoseRef.current.rotationY = Math.atan2(camDir.current.x, camDir.current.z);

    // Track ground drop coordinate ~1.15m directly in front of player for Q/G or mobile Drop
    forwardVec.current.set(camDir.current.x, 0, camDir.current.z);
    if (forwardVec.current.lengthSq() > 0.0001) {
      forwardVec.current.normalize();
    } else {
      forwardVec.current.set(0, 0, 1);
    }
    const [dropX, dropZ] = resolveCollisions(
      cam.position.x + forwardVec.current.x * 1.15,
      cam.position.z + forwardVec.current.z * 1.15
    );
    dropPosRef.current = [dropX, 0.14, dropZ];

    type Candidate = {
      hit: RawAimHit;
      pos: { x: number; y: number; z: number };
      maxDist: number;
      minDot: number;
    };

    const candidates: Candidate[] = [
      {
        hit: { station: "lemon_pile" },
        pos: STATION_POSITIONS.lemonPile,
        maxDist: 5.5,
        minDot: 0.78,
      },
      {
        hit: { station: "cutting_board" },
        pos: STATION_POSITIONS.cuttingBoard,
        maxDist: 3.5,
        minDot: 0.88,
      },
      {
        hit: { station: "juicer" },
        pos: STATION_POSITIONS.juicer,
        maxDist: 3.5,
        minDot: 0.88,
      },
      {
        hit: { station: "cups_station" },
        pos: STATION_POSITIONS.cupsStation,
        maxDist: 3.5,
        minDot: 0.88,
      },
      {
        hit: { station: "shop_corner" },
        pos: STATION_POSITIONS.shopCorner,
        maxDist: 4.2,
        minDot: 0.84,
      },
    ];

    for (const c of customers) {
      if (c.status !== "waiting") continue;
      const slot = CUSTOMER_SLOTS[c.slotIndex] ?? CUSTOMER_SLOTS[1];
      candidates.push({
        hit: { station: "customer", customerId: c.id },
        pos: { x: slot.x, y: 1.35, z: slot.z },
        maxDist: 4.5,
        minDot: 0.86,
      });
    }

    for (const item of droppedItems) {
      candidates.push({
        hit: { station: "dropped_item", droppedItemId: item.id },
        pos: { x: item.position[0], y: 0.22, z: item.position[2] },
        maxDist: 3.6,
        minDot: 0.84,
      });
    }

    let bestHit: RawAimHit | null = null;
    let bestScore = -Infinity;

    for (const cand of candidates) {
      toTarget.current.set(
        cand.pos.x - cam.position.x,
        cand.pos.y - cam.position.y,
        cand.pos.z - cam.position.z
      );
      const dist = toTarget.current.length();
      if (dist > cand.maxDist || dist < 0.1) continue;
      toTarget.current.divideScalar(dist);
      const dot = camDir.current.dot(toTarget.current);
      if (dot < cand.minDot) continue;
      const score = dot * 3 - dist * 0.25;
      if (score > bestScore) {
        bestScore = score;
        bestHit = cand.hit;
      }
    }

    const hitKey = bestHit
      ? `${bestHit.station}:${bestHit.customerId ?? ""}:${bestHit.droppedItemId ?? ""}`
      : "";
    if (hitKey !== lastHitKeyRef.current) {
      lastHitKeyRef.current = hitKey;
      onAimChange(bestHit);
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
