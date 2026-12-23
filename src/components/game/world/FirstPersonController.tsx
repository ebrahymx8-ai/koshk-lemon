"use client";

import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { PointerLockControls } from "@react-three/drei";
import * as THREE from "three";
import type { PointerLockControls as PointerLockControlsImpl } from "three-stdlib";
import {
  ADDON_STATION_SLOTS,
  CUSTOMER_SLOTS,
  PLAYER_SPAWN,
  SEATING_SLOTS,
  STATION_POSITIONS,
  WORLD_BOUNDS,
  WORLD_OBSTACLES,
  getGearTableSlotWorldPos,
  validateMachinePlacement,
  type MachinePlacementPreview,
} from "@/lib/worldLayout";
import { getMachineWorldScale } from "@/lib/shopCatalog";
import { GearItemMesh } from "@/components/game/world/GearItemVisuals";
import type { PlayerToolKind } from "@/components/game/world/PlayerCharacterModel";
import type {
  CustomerOrderInfo,
  DroppedItem,
  HeldItem,
  JuiceAddonId,
  MobileInputState,
  PurchasedGearMap,
  ShopItemId,
  StationId,
} from "@/types/game";

export interface RawAimHit {
  station: StationId;
  customerId?: string;
  droppedItemId?: string;
  gearItemId?: ShopItemId;
  addonId?: JuiceAddonId;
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
  purchasedGear: PurchasedGearMap;
  equippedGearId: ShopItemId | null;
  heldItem: HeldItem;
  activeTool: PlayerToolKind;
  pickAnimNonce: number;
  pourAnimNonce: number;
  moveSpeed: number;
  dropKeyCode: string;
  mobileInputRef: React.MutableRefObject<MobileInputState>;
  dropPosRef: React.MutableRefObject<[number, number, number]>;
  placementPreviewRef: React.MutableRefObject<MachinePlacementPreview>;
  placementRotationRef: React.MutableRefObject<number>;
  playerPoseRef: React.MutableRefObject<LocalPlayerPose>;
  onAimChange: (hit: RawAimHit | null) => void;
  onPointerLockChange?: (locked: boolean) => void;
  onTriggerInteract: () => void;
  onTriggerDrop: () => void;
  onRotatePlacement: () => void;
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
    maxDist: 6.5,
    minDot: 0.78,
  },
  {
    hit: { station: "gear_table" },
    x: STATION_POSITIONS.gearTable.x,
    y: STATION_POSITIONS.gearTable.y,
    z: STATION_POSITIONS.gearTable.z,
    maxDist: 3.9,
    minDot: 0.8,
  },
];

export function FirstPersonController({
  uiModalOpen,
  customers,
  droppedItems,
  purchasedGear,
  equippedGearId,
  heldItem,
  activeTool,
  pickAnimNonce,
  pourAnimNonce,
  moveSpeed,
  dropKeyCode,
  mobileInputRef,
  dropPosRef,
  placementPreviewRef,
  placementRotationRef,
  playerPoseRef,
  onAimChange,
  onPointerLockChange,
  onTriggerInteract,
  onTriggerDrop,
  onRotatePlacement,
}: FirstPersonControllerProps) {
  const { camera } = useThree();
  const controlsRef = useRef<PointerLockControlsImpl | null>(null);
  const heldGroupRef = useRef<THREE.Group>(null);
  const ghostGroupRef = useRef<THREE.Group>(null);
  const ghostRingMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const ghostPadMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const ghostArrowMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const keysRef = useRef<Record<string, boolean>>({});
  const lastHitKeyRef = useRef<string>("");
  const walkBobRef = useRef<number>(0);
  const isLockedRef = useRef<boolean>(false);
  const lastPickNonceRef = useRef<number>(pickAnimNonce);
  const pickTimerRef = useRef<number>(0);
  const lastPourNonceRef = useRef<number>(pourAnimNonce);
  const pourFillTimerRef = useRef<number>(0);
  const heldCupJuiceRef = useRef<THREE.Mesh>(null);

  useEffect(() => {
    if (pickAnimNonce !== lastPickNonceRef.current) {
      lastPickNonceRef.current = pickAnimNonce;
      pickTimerRef.current = 0.32;
    }
  }, [pickAnimNonce]);

  useEffect(() => {
    if (pourAnimNonce !== lastPourNonceRef.current) {
      lastPourNonceRef.current = pourAnimNonce;
      pourFillTimerRef.current = 0.42;
    }
  }, [pourAnimNonce]);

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

  // Keyboard & mouse click bindings (ignores shortcuts inside input/textarea/contentEditable)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (uiModalOpen) return;
      const target = e.target as HTMLElement | null;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target?.isContentEditable
      ) {
        return;
      }
      const code = e.code;
      keysRef.current[code] = true;
      const isDropKey =
        code === dropKeyCode || (dropKeyCode === "KeyQ" && code === "KeyG");
      if (code === "KeyE" && !e.repeat) {
        onTriggerInteract();
      } else if (isDropKey && !e.repeat) {
        onTriggerDrop();
      } else if (code === "KeyR" && !e.repeat) {
        onRotatePlacement();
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

    const onWheel = () => {
      if (uiModalOpen || !equippedGearId) return;
      onRotatePlacement();
    };

    const onBlur = () => {
      keysRef.current = {};
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("wheel", onWheel, { passive: true });
    window.addEventListener("blur", onBlur);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("blur", onBlur);
    };
  }, [
    uiModalOpen,
    equippedGearId,
    dropKeyCode,
    onTriggerInteract,
    onTriggerDrop,
    onRotatePlacement,
  ]);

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

    // Position first-person hands & tray/handSocket with velocity-coupled sway, breath & pick reach
    if (pickTimerRef.current > 0) {
      pickTimerRef.current = Math.max(0, pickTimerRef.current - dt);
    }
    if (pourFillTimerRef.current > 0) {
      pourFillTimerRef.current = Math.max(0, pourFillTimerRef.current - dt);
    }
    if (heldCupJuiceRef.current) {
      const fillProg =
        pourFillTimerRef.current > 0 ? 1 - pourFillTimerRef.current / 0.42 : 1;
      const clamped = Math.max(0.12, Math.min(1, fillProg));
      heldCupJuiceRef.current.scale.set(1, clamped, 1);
      heldCupJuiceRef.current.position.y = -0.095 + 0.08 * clamped;
    }
    if (heldGroupRef.current) {
      const t = state.clock.getElapsedTime();
      const speedNorm = Math.min(1.5, Math.sqrt(speedSq) / 7.6);
      const breathY = Math.sin(t * 2.4) * 0.008;
      const bobX = isMoving
        ? Math.cos(walkBobRef.current * 0.5) * 0.026 * speedNorm
        : 0;
      const bobY = isMoving
        ? Math.abs(Math.sin(walkBobRef.current * 0.5)) * 0.022 * speedNorm
        : 0;
      const swayRoll = isMoving
        ? Math.sin(walkBobRef.current * 0.5) * 0.042 * speedNorm
        : Math.sin(t * 1.4) * 0.008;
      const pickReach =
        pickTimerRef.current > 0
          ? Math.sin((pickTimerRef.current / 0.32) * Math.PI)
          : 0;
      const isTwoHandedTray =
        heldItem.type === "lemonade_cup" ||
        (heldItem.type === "whole_lemon" &&
          (heldItem.count >= 4 || activeTool === "basket")) ||
        Boolean(equippedGearId);

      heldGroupRef.current.position.copy(cam.position);
      heldGroupRef.current.quaternion.copy(cam.quaternion);
      heldGroupRef.current.translateX((isTwoHandedTray ? 0.0 : 0.34) + bobX);
      heldGroupRef.current.translateY(-0.31 - bobY + breathY - pickReach * 0.055);
      heldGroupRef.current.translateZ(-0.62 - pickReach * 0.2);
      heldGroupRef.current.rotateZ(swayRoll);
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

    // Live translucent Free-Placement Ghost Preview when holding a purchased machine (zero setState!)
    const preview = placementPreviewRef.current;
    if (equippedGearId && heldItem.type === "none") {
      // Intersect look ray with ground plane y = 0, clamped cleanly between 1.8m and 5.4m ahead
      let placeDist = 2.8;
      if (camDir.current.y < -0.08) {
        placeDist = Math.max(1.8, Math.min(5.4, -cam.position.y / camDir.current.y));
      }
      const px = Math.round((cam.position.x + forwardVec.current.x * placeDist) * 20) / 20;
      const pz = Math.round((cam.position.z + forwardVec.current.z * placeDist) * 20) / 20;
      const rotY = placementRotationRef.current;
      const check = validateMachinePlacement(
        px,
        pz,
        cam.position.x,
        cam.position.z,
        purchasedGear,
        equippedGearId
      );
      preview.active = true;
      preview.x = px;
      preview.y = 0;
      preview.z = pz;
      preview.rotationY = rotY;
      preview.valid = check.valid;
      preview.reason = check.reason;

      if (ghostGroupRef.current) {
        ghostGroupRef.current.visible = true;
        ghostGroupRef.current.position.set(px, 0.02, pz);
        ghostGroupRef.current.rotation.set(0, rotY, 0);
      }
      const colorHex = check.valid ? 0x22c55e : 0xef4444;
      if (ghostRingMatRef.current) ghostRingMatRef.current.color.setHex(colorHex);
      if (ghostPadMatRef.current) ghostPadMatRef.current.color.setHex(colorHex);
      if (ghostArrowMatRef.current) ghostArrowMatRef.current.color.setHex(colorHex);
    } else {
      preview.active = false;
      if (ghostGroupRef.current) {
        ghostGroupRef.current.visible = false;
      }
    }

    // Zero-allocation crosshair target evaluation
    let bestScore = -Infinity;
    let bestStation: StationId | null = null;
    let bestCustomerId: string | undefined;
    let bestDroppedId: string | undefined;
    let bestGearItemId: ShopItemId | undefined;
    let bestAddonId: JuiceAddonId | undefined;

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
        bestGearItemId = undefined;
        bestAddonId = undefined;
      }
    }

    // Aim at individual ingredient stations on the Dedicated Add-ons Table
    for (let i = 0; i < ADDON_STATION_SLOTS.length; i++) {
      const slot = ADDON_STATION_SLOTS[i];
      toTarget.current.set(
        slot.x - cam.position.x,
        slot.y - cam.position.y,
        slot.z - cam.position.z
      );
      const dist = toTarget.current.length();
      if (dist > 3.8 || dist < 0.1) continue;
      toTarget.current.divideScalar(dist);
      const dot = camDir.current.dot(toTarget.current);
      if (dot < 0.89) continue;
      const score = dot * 3.35 - dist * 0.22;
      if (score > bestScore) {
        bestScore = score;
        bestStation = "addons_station";
        bestCustomerId = undefined;
        bestDroppedId = undefined;
        bestGearItemId = undefined;
        bestAddonId = slot.id;
      }
    }

    // Aim at individual purchased gear items on the Gear Table OR free-placed machines anywhere in the world
    if (!equippedGearId) {
      const gearValues = Object.values(purchasedGear);
      for (let i = 0; i < gearValues.length; i++) {
        const g = gearValues[i];
        if (!g || (g.location !== "table" && g.location !== "world")) continue;
        const pos =
          g.location === "world" && g.position
            ? g.position
            : getGearTableSlotWorldPos(g.slotIndex);
        const aimY = g.location === "world" ? 0.45 : pos[1] + 0.1;
        toTarget.current.set(
          pos[0] - cam.position.x,
          aimY - cam.position.y,
          pos[2] - cam.position.z
        );
        const dist = toTarget.current.length();
        const maxRange = g.location === "world" ? 4.6 : 3.9;
        if (dist > maxRange || dist < 0.1) continue;
        toTarget.current.divideScalar(dist);
        const dot = camDir.current.dot(toTarget.current);
        if (dot < (g.location === "world" ? 0.85 : 0.88)) continue;
        const score = dot * 3.25 - dist * 0.22;
        if (score > bestScore) {
          bestScore = score;
          bestStation = "gear_table_item";
          bestCustomerId = undefined;
          bestDroppedId = undefined;
          bestGearItemId = g.itemId;
          bestAddonId = undefined;
        }
      }
    }

    for (let i = 0; i < customers.length; i++) {
      const c = customers[i];
      if (c.status !== "waiting") continue;
      const targetPos =
        c.seated && typeof c.seatIndex === "number" && SEATING_SLOTS[c.seatIndex]
          ? SEATING_SLOTS[c.seatIndex]
          : (CUSTOMER_SLOTS[c.slotIndex] ?? CUSTOMER_SLOTS[0]);
      toTarget.current.set(
        targetPos.x - cam.position.x,
        (c.seated ? 1.15 : 1.35) - cam.position.y,
        targetPos.z - cam.position.z
      );
      const dist = toTarget.current.length();
      if (dist > 5.5 || dist < 0.1) continue;
      toTarget.current.divideScalar(dist);
      const dot = camDir.current.dot(toTarget.current);
      if (dot < 0.86) continue;
      const score = dot * 3 - dist * 0.22;
      if (score > bestScore) {
        bestScore = score;
        bestStation = "customer";
        bestCustomerId = c.id;
        bestDroppedId = undefined;
        bestGearItemId = undefined;
        bestAddonId = undefined;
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
        bestGearItemId = undefined;
        bestAddonId = undefined;
      }
    }

    const hitKey = bestStation
      ? `${bestStation}:${bestCustomerId ?? ""}:${bestDroppedId ?? ""}:${bestGearItemId ?? ""}:${bestAddonId ?? ""}`
      : "";
    if (hitKey !== lastHitKeyRef.current) {
      lastHitKeyRef.current = hitKey;
      onAimChange(
        bestStation
          ? {
              station: bestStation,
              customerId: bestCustomerId,
              droppedItemId: bestDroppedId,
              gearItemId: bestGearItemId,
              addonId: bestAddonId,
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

      {/* Translucent Free-Placement Ghost Preview (green = valid, red = blocked) */}
      <group ref={ghostGroupRef} visible={false}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
          <ringGeometry args={[0.56, 0.7, 28]} />
          <meshBasicMaterial
            ref={ghostRingMatRef}
            color="#22c55e"
            transparent
            opacity={0.85}
          />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 0]}>
          <circleGeometry args={[0.56, 24]} />
          <meshBasicMaterial
            ref={ghostPadMatRef}
            color="#22c55e"
            transparent
            opacity={0.28}
          />
        </mesh>
        {/* Front-facing orientation arrow */}
        <mesh position={[0, 0.05, 0.78]} rotation={[Math.PI / 2, 0, 0]}>
          <coneGeometry args={[0.14, 0.28, 8]} />
          <meshBasicMaterial
            ref={ghostArrowMatRef}
            color="#22c55e"
            transparent
            opacity={0.9}
          />
        </mesh>
        {equippedGearId && heldItem.type === "none" && (
          <group position={[0, 0.036, 0]}>
            <GearItemMesh
              itemId={equippedGearId}
              scale={getMachineWorldScale(equippedGearId)}
            />
          </group>
        )}
      </group>

      {/* First-Person Animated Hands, Cup Tray & Held Item Socket */}
      <group
        ref={heldGroupRef}
        visible={
          heldItem.type !== "none" ||
          Boolean(equippedGearId) ||
          activeTool === "scoop"
        }
      >
        {/* Cartoon Right Forearm & Hand */}
        <group
          position={[
            heldItem.type === "lemonade_cup" ||
            (heldItem.type === "whole_lemon" &&
              (heldItem.count >= 4 || activeTool === "basket")) ||
            Boolean(equippedGearId)
              ? 0.24
              : 0.04,
            -0.12,
            0.12,
          ]}
          rotation={[0.45, -0.2, 0.12]}
        >
          <mesh position={[0, -0.11, 0.08]} rotation={[0.55, 0, 0]}>
            <capsuleGeometry args={[0.048, 0.2, 6, 8]} />
            <meshStandardMaterial color="#ef4444" roughness={0.6} />
          </mesh>
          <mesh position={[0, 0.01, -0.02]}>
            <sphereGeometry args={[0.064, 10, 10]} />
            <meshStandardMaterial color="#fed7aa" roughness={0.6} />
          </mesh>
          <mesh position={[-0.045, 0.025, -0.04]}>
            <sphereGeometry args={[0.028, 8, 8]} />
            <meshStandardMaterial color="#fed7aa" roughness={0.6} />
          </mesh>
        </group>

        {/* Cartoon Left Forearm & Hand (visible when holding Cup Tray, Full Basket, or Workshop Gear) */}
        {(heldItem.type === "lemonade_cup" ||
          (heldItem.type === "whole_lemon" &&
            (heldItem.count >= 4 || activeTool === "basket")) ||
          Boolean(equippedGearId)) && (
          <group position={[-0.24, -0.12, 0.12]} rotation={[0.45, 0.2, -0.12]}>
            <mesh position={[0, -0.11, 0.08]} rotation={[0.55, 0, 0]}>
              <capsuleGeometry args={[0.048, 0.2, 6, 8]} />
              <meshStandardMaterial color="#ef4444" roughness={0.6} />
            </mesh>
            <mesh position={[0, 0.01, -0.02]}>
              <sphereGeometry args={[0.064, 10, 10]} />
              <meshStandardMaterial color="#fed7aa" roughness={0.6} />
            </mesh>
            <mesh position={[0.045, 0.025, -0.04]}>
              <sphereGeometry args={[0.028, 8, 8]} />
              <meshStandardMaterial color="#fed7aa" roughness={0.6} />
            </mesh>
          </group>
        )}

        {/* Hand Socket: Single/Few Whole Lemons */}
        {heldItem.type === "whole_lemon" &&
          heldItem.count < 4 &&
          activeTool !== "basket" && (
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

        {/* Hand Socket: Full Lemon Basket (when holding >= 4 lemons or basket upgrade) */}
        {heldItem.type === "whole_lemon" &&
          (heldItem.count >= 4 || activeTool === "basket") && (
            <group position={[-0.06, -0.02, -0.04]} rotation={[0.15, -0.25, 0]}>
              <mesh>
                <cylinderGeometry args={[0.17, 0.13, 0.17, 12]} />
                <meshStandardMaterial color="#b45309" roughness={0.8} />
              </mesh>
              <mesh position={[0, 0.085, 0]} rotation={[Math.PI / 2, 0, 0]}>
                <torusGeometry args={[0.17, 0.018, 6, 16]} />
                <meshStandardMaterial color="#d97706" roughness={0.75} />
              </mesh>
              <mesh position={[-0.055, 0.09, 0.03]} scale={[1.15, 0.85, 0.85]}>
                <sphereGeometry args={[0.068, 10, 8]} />
                <meshStandardMaterial color="#ffe600" roughness={0.32} />
              </mesh>
              <mesh position={[0.055, 0.09, 0.02]} scale={[1.15, 0.85, 0.85]}>
                <sphereGeometry args={[0.068, 10, 8]} />
                <meshStandardMaterial color="#ffe600" roughness={0.32} />
              </mesh>
              <mesh position={[0, 0.13, -0.03]} scale={[1.15, 0.85, 0.85]}>
                <sphereGeometry args={[0.068, 10, 8]} />
                <meshStandardMaterial color="#ffe600" roughness={0.32} />
              </mesh>
            </group>
          )}

        {/* Hand Socket: Cut Lemon Halves */}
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

        {/* Hand Socket: Two-Handed Serving Tray + Gradually Filling Lemonade Cup */}
        {heldItem.type === "lemonade_cup" && (
          <group position={[0, -0.06, -0.04]} rotation={[0.08, 0, 0]}>
            {/* Serving Tray */}
            <mesh position={[0, -0.04, 0]}>
              <boxGeometry args={[0.42, 0.024, 0.26]} />
              <meshStandardMaterial color="#f59e0b" roughness={0.55} />
            </mesh>
            <mesh position={[0, -0.026, 0]}>
              <boxGeometry args={[0.37, 0.012, 0.21]} />
              <meshStandardMaterial color="#fef3c7" roughness={0.6} />
            </mesh>
            {/* Cup with Smooth Gradual Fill Liquid */}
            <group position={[0, 0.09, 0]}>
              <mesh>
                <cylinderGeometry args={[0.085, 0.064, 0.21, 16]} />
                <meshStandardMaterial
                  color="#fef9c3"
                  transparent
                  opacity={0.75}
                  roughness={0.18}
                />
              </mesh>
              <mesh ref={heldCupJuiceRef} position={[0, -0.015, 0]}>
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
              {/* Visual Custom Add-ons inside/on the held cup */}
              {heldItem.addons?.includes("ice") && (
                <>
                  <mesh position={[-0.028, 0.068, 0.02]} rotation={[0.35, 0.4, 0.2]}>
                    <boxGeometry args={[0.036, 0.036, 0.036]} />
                    <meshStandardMaterial color="#bae6fd" transparent opacity={0.85} roughness={0.1} />
                  </mesh>
                  <mesh position={[0.026, 0.072, -0.022]} rotation={[0.2, 0.8, 0.45]}>
                    <boxGeometry args={[0.034, 0.034, 0.034]} />
                    <meshStandardMaterial color="#7dd3fc" transparent opacity={0.85} roughness={0.1} />
                  </mesh>
                </>
              )}
              {heldItem.addons?.includes("mint") && (
                <>
                  <mesh position={[-0.032, 0.105, -0.015]} rotation={[0.3, 0.5, 0.4]} scale={[1.3, 0.45, 0.85]}>
                    <sphereGeometry args={[0.032, 8, 6]} />
                    <meshStandardMaterial color="#22c55e" roughness={0.45} />
                  </mesh>
                  <mesh position={[-0.008, 0.112, 0.025]} rotation={[-0.25, -0.4, -0.3]} scale={[1.2, 0.45, 0.8]}>
                    <sphereGeometry args={[0.028, 8, 6]} />
                    <meshStandardMaterial color="#16a34a" roughness={0.45} />
                  </mesh>
                </>
              )}
              {heldItem.addons?.includes("extra_sugar") && (
                <mesh position={[0, 0.104, 0]} rotation={[Math.PI / 2, 0, 0]}>
                  <torusGeometry args={[0.084, 0.012, 6, 18]} />
                  <meshStandardMaterial
                    color="#fffbeb"
                    emissive="#fde68a"
                    emissiveIntensity={0.45}
                    roughness={0.25}
                  />
                </mesh>
              )}
              {heldItem.addons?.includes("lemon_slice") && (
                <mesh position={[0.082, 0.102, 0.01]} rotation={[0.15, 0.2, -0.55]}>
                  <cylinderGeometry args={[0.052, 0.052, 0.014, 12]} />
                  <meshStandardMaterial
                    color="#ffe600"
                    emissive="#facc15"
                    emissiveIntensity={0.25}
                    roughness={0.3}
                  />
                </mesh>
              )}
            </group>
          </group>
        )}

        {/* Hand Socket: Purchased Gear Item picked up from Kiosk Gear Table */}
        {heldItem.type === "none" && equippedGearId && (
          <group position={[0, -0.07, -0.04]} rotation={[0.12, -0.25, 0]}>
            <GearItemMesh itemId={equippedGearId} scale={0.95} />
          </group>
        )}

        {/* Hand Socket: Gathering Scoop Tool (when hand empty, no table gear equipped, and scoop unlocked) */}
        {heldItem.type === "none" && !equippedGearId && activeTool === "scoop" && (
          <group position={[-0.02, -0.02, -0.06]} rotation={[0.65, 0.2, -0.15]}>
            <mesh>
              <cylinderGeometry args={[0.018, 0.022, 0.28, 8]} />
              <meshStandardMaterial color="#d97706" roughness={0.6} />
            </mesh>
            <mesh position={[0, 0.16, 0.02]} rotation={[Math.PI * 0.4, 0, 0]}>
              <sphereGeometry args={[0.08, 10, 8, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.55]} />
              <meshStandardMaterial color="#e2e8f0" metalness={0.55} roughness={0.25} />
            </mesh>
          </group>
        )}
      </group>
    </>
  );
}
