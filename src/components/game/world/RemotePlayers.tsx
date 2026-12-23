"use client";

import { useEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { WORLD_BOUNDS } from "@/lib/worldLayout";
import {
  PlayerCharacterModel,
  type CharacterAnimationInput,
} from "@/components/game/world/PlayerCharacterModel";
import type { PlayerPresencePayload } from "@/lib/roomService";
import type {
  NearbyVoicePeer,
  PurchasedGearMap,
  RoomPlayer,
  ShopItemId,
} from "@/types/game";

const MAX_EXTRAPOLATION_SEC = 0.2; // Max 200ms dead reckoning on delayed packets

function lerpAngle(current: number, target: number, factor: number): number {
  let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * factor;
}

function RemotePlayerAvatar({
  player,
  equippedGearId,
  peerVoice,
  remotePresenceRef,
}: {
  player: RoomPlayer;
  equippedGearId: ShopItemId | null;
  peerVoice?: NearbyVoicePeer;
  remotePresenceRef: React.MutableRefObject<Map<string, PlayerPresencePayload>>;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const voiceRingRef = useRef<THREE.Mesh>(null);
  const targetPos = useRef(new THREE.Vector3(1.6, 0, -1.5));
  const initializedRef = useRef<boolean>(false);
  const animStateRef = useRef<CharacterAnimationInput>({
    speed: 0,
    heldType: "none",
    heldCount: 0,
    tool: "none",
    hasEquippedGear: false,
    pickNonce: 0,
  });

  const audible = Boolean(peerVoice?.audible && !peerVoice?.micMuted);
  const speaking = Boolean(peerVoice?.speaking && !peerVoice?.micMuted);

  // Set initial world position once on mount; never overwrite via reactive JSX props
  useEffect(() => {
    if (!groupRef.current || initializedRef.current) return;
    const live = remotePresenceRef.current.get(player.id);
    const startX = live ? live.position[0] : (player.position?.[0] ?? 1.6);
    const startZ = live ? live.position[2] : (player.position?.[2] ?? -1.5);
    const startRot = live ? live.rotationY : (player.rotationY ?? 0);
    groupRef.current.position.set(startX, 0, startZ);
    groupRef.current.rotation.y = startRot;
    targetPos.current.set(startX, 0, startZ);
    initializedRef.current = true;
  }, [player.id, player.position, player.rotationY, remotePresenceRef]);

  // Smooth interpolation + 200ms velocity dead reckoning + synced heldItem/pick animations (zero setState)
  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const group = groupRef.current;
    if (!group) return;

    const live = remotePresenceRef.current.get(player.id);
    if (live) {
      let predX = live.position[0];
      let predZ = live.position[2];

      if (live.moving && live.receivedAt !== undefined) {
        const nowMs =
          typeof performance !== "undefined" ? performance.now() : Date.now();
        const ageSec = Math.max(
          0,
          Math.min(MAX_EXTRAPOLATION_SEC, (nowMs - live.receivedAt) / 1000)
        );
        predX += live.velocity[0] * ageSec;
        predZ += live.velocity[1] * ageSec;
      }

      predX = Math.max(WORLD_BOUNDS.minX, Math.min(WORLD_BOUNDS.maxX, predX));
      predZ = Math.max(WORLD_BOUNDS.minZ, Math.min(WORLD_BOUNDS.maxZ, predZ));
      targetPos.current.set(predX, 0, predZ);

      const prevX = group.position.x;
      const prevZ = group.position.z;
      const distToTargetSq =
        (predX - prevX) * (predX - prevX) + (predZ - prevZ) * (predZ - prevZ);

      if (distToTargetSq > 64) {
        group.position.copy(targetPos.current);
      } else {
        const posAlpha = 1 - Math.exp(-14 * dt);
        group.position.lerp(targetPos.current, posAlpha);
      }

      const rotAlpha = 1 - Math.exp(-16 * dt);
      group.rotation.y = lerpAngle(group.rotation.y, live.rotationY, rotAlpha);

      const movedDist = Math.hypot(
        group.position.x - prevX,
        group.position.z - prevZ
      );
      const visualSpeed = dt > 0.0001 ? movedDist / dt : 0;

      // Feed live speed, held item, cup add-on bitmask, equipped gear, tool & pickNonce straight into character ref
      const anim = animStateRef.current;
      anim.speed = visualSpeed;
      anim.heldType = live.heldItem?.type ?? "none";
      anim.heldCount = live.heldItem?.count ?? 0;
      const addons = live.cupAddons ?? live.heldItem?.addons;
      let mask = 0;
      if (Array.isArray(addons)) {
        if (addons.includes("ice")) mask |= 1;
        if (addons.includes("mint")) mask |= 2;
        if (addons.includes("extra_sugar")) mask |= 4;
        if (addons.includes("lemon_slice")) mask |= 8;
      }
      anim.cupAddonsMask = mask;
      anim.tool = live.tool ?? "none";
      anim.hasEquippedGear = Boolean(equippedGearId || live.equippedGearId);
      anim.pickNonce = live.pickNonce ?? 0;
    } else {
      animStateRef.current.hasEquippedGear = Boolean(equippedGearId);
    }

    if (voiceRingRef.current) {
      const t = state.clock.getElapsedTime();
      const s = speaking
        ? 1.12 + Math.sin(t * 14) * 0.24
        : audible
          ? 1 + Math.sin(t * 9) * 0.14
          : 1;
      voiceRingRef.current.scale.set(s, s, s);
    }
  });

  return (
    <group ref={groupRef}>
      <PlayerCharacterModel
        shirtColor={player.color}
        equippedGearId={equippedGearId}
        animStateRef={animStateRef}
      />

      {/* Floating Voice Proximity Ring above teammate head when within range */}
      {peerVoice && peerVoice.inRange && (
        <mesh
          ref={voiceRingRef}
          position={[0, 2.25, 0]}
          rotation={[Math.PI / 2, 0, 0]}
        >
          <torusGeometry args={[0.24, 0.045, 8, 20]} />
          <meshStandardMaterial
            color={speaking ? "#4ade80" : audible ? "#22c55e" : "#94a3b8"}
            emissive={speaking ? "#22c55e" : audible ? "#4ade80" : "#000000"}
            emissiveIntensity={speaking ? 1.05 : audible ? 0.6 : 0}
          />
        </mesh>
      )}
    </group>
  );
}

interface RemotePlayersProps {
  players: RoomPlayer[];
  localPlayerId: string;
  purchasedGear: PurchasedGearMap;
  nearbyPeers: NearbyVoicePeer[];
  remotePresenceRef: React.MutableRefObject<Map<string, PlayerPresencePayload>>;
}

export function RemotePlayers({
  players,
  localPlayerId,
  purchasedGear,
  nearbyPeers,
  remotePresenceRef,
}: RemotePlayersProps) {
  const remotes = players.filter((p) => p.id !== localPlayerId);
  if (remotes.length === 0) return null;

  const findHeldGear = (playerId: string): ShopItemId | null => {
    for (const entry of Object.values(purchasedGear)) {
      if (entry && entry.location === "held" && entry.heldByPlayerId === playerId) {
        return entry.itemId;
      }
    }
    return null;
  };

  return (
    <group>
      {remotes.map((player) => (
        <RemotePlayerAvatar
          key={player.id}
          player={player}
          equippedGearId={findHeldGear(player.id)}
          peerVoice={nearbyPeers.find((n) => n.playerId === player.id)}
          remotePresenceRef={remotePresenceRef}
        />
      ))}
    </group>
  );
}
