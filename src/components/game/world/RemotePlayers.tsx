"use client";

import { useEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { WORLD_BOUNDS } from "@/lib/worldLayout";
import type { PlayerPresencePayload } from "@/lib/roomService";
import type { NearbyVoicePeer, RoomPlayer } from "@/types/game";

const MAX_EXTRAPOLATION_SEC = 0.2; // Max 200ms dead reckoning on delayed packets

function lerpAngle(current: number, target: number, factor: number): number {
  let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * factor;
}

function RemotePlayerAvatar({
  player,
  peerVoice,
  remotePresenceRef,
}: {
  player: RoomPlayer;
  peerVoice?: NearbyVoicePeer;
  remotePresenceRef: React.MutableRefObject<Map<string, PlayerPresencePayload>>;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const bodyRef = useRef<THREE.Group>(null);
  const leftLegRef = useRef<THREE.Mesh>(null);
  const rightLegRef = useRef<THREE.Mesh>(null);
  const voiceRingRef = useRef<THREE.Mesh>(null);
  const targetPos = useRef(new THREE.Vector3(1.6, 0, -1.5));
  const initializedRef = useRef<boolean>(false);
  const walkPhaseRef = useRef<number>(0);

  const audible = Boolean(peerVoice?.audible && !peerVoice?.micMuted);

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

  // Smooth interpolation + 200ms capped velocity dead reckoning (zero setState, pure refs)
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
        // Snap if remote player spawned far away (> 8 units)
        group.position.copy(targetPos.current);
      } else {
        const posAlpha = 1 - Math.exp(-14 * dt);
        group.position.lerp(targetPos.current, posAlpha);
      }

      const rotAlpha = 1 - Math.exp(-16 * dt);
      group.rotation.y = lerpAngle(group.rotation.y, live.rotationY, rotAlpha);

      // Animate legs & subtle bob purely from actual interpolated displacement
      const movedDist = Math.hypot(
        group.position.x - prevX,
        group.position.z - prevZ
      );
      const visualSpeed = dt > 0.0001 ? movedDist / dt : 0;
      if (visualSpeed > 0.25) {
        walkPhaseRef.current += dt * Math.min(16, visualSpeed * 1.9);
      }
      const swing = visualSpeed > 0.25 ? Math.sin(walkPhaseRef.current) * 0.52 : 0;
      const bob =
        visualSpeed > 0.25 ? Math.abs(Math.sin(walkPhaseRef.current)) * 0.05 : 0;

      if (leftLegRef.current) {
        leftLegRef.current.rotation.x = THREE.MathUtils.lerp(
          leftLegRef.current.rotation.x,
          swing,
          Math.min(1, dt * 15)
        );
      }
      if (rightLegRef.current) {
        rightLegRef.current.rotation.x = THREE.MathUtils.lerp(
          rightLegRef.current.rotation.x,
          -swing,
          Math.min(1, dt * 15)
        );
      }
      if (bodyRef.current) {
        bodyRef.current.position.y = THREE.MathUtils.lerp(
          bodyRef.current.position.y,
          bob,
          Math.min(1, dt * 15)
        );
      }
    }

    if (voiceRingRef.current) {
      const t = state.clock.getElapsedTime();
      const s = audible ? 1 + Math.sin(t * 9) * 0.18 : 1;
      voiceRingRef.current.scale.set(s, s, s);
    }
  });

  return (
    <group ref={groupRef}>
      <group ref={bodyRef}>
        {/* Legs */}
        <mesh ref={leftLegRef} position={[-0.14, 0.38, 0]} castShadow>
          <capsuleGeometry args={[0.1, 0.44, 6, 8]} />
          <meshStandardMaterial color="#1e293b" roughness={0.75} />
        </mesh>
        <mesh ref={rightLegRef} position={[0.14, 0.38, 0]} castShadow>
          <capsuleGeometry args={[0.1, 0.44, 6, 8]} />
          <meshStandardMaterial color="#1e293b" roughness={0.75} />
        </mesh>
        {/* Colored Shirt */}
        <mesh position={[0, 1.0, 0]} castShadow>
          <boxGeometry args={[0.52, 0.68, 0.32]} />
          <meshStandardMaterial color={player.color} roughness={0.55} />
        </mesh>
        {/* Head */}
        <mesh position={[0, 1.58, 0]} castShadow>
          <sphereGeometry args={[0.25, 14, 14]} />
          <meshStandardMaterial color="#fed7aa" roughness={0.6} />
        </mesh>
        {/* Team Cap */}
        <mesh position={[0, 1.8, 0]} castShadow>
          <cylinderGeometry args={[0.24, 0.26, 0.16, 12]} />
          <meshStandardMaterial color={player.color} roughness={0.5} />
        </mesh>
      </group>

      {/* Floating Voice Proximity Ring above teammate head when within range */}
      {peerVoice && (
        <mesh
          ref={voiceRingRef}
          position={[0, 2.25, 0]}
          rotation={[Math.PI / 2, 0, 0]}
        >
          <torusGeometry args={[0.24, 0.045, 8, 20]} />
          <meshStandardMaterial
            color={audible ? "#22c55e" : "#94a3b8"}
            emissive={audible ? "#4ade80" : "#000000"}
            emissiveIntensity={audible ? 0.7 : 0}
          />
        </mesh>
      )}
    </group>
  );
}

interface RemotePlayersProps {
  players: RoomPlayer[];
  localPlayerId: string;
  nearbyPeers: NearbyVoicePeer[];
  remotePresenceRef: React.MutableRefObject<Map<string, PlayerPresencePayload>>;
}

export function RemotePlayers({
  players,
  localPlayerId,
  nearbyPeers,
  remotePresenceRef,
}: RemotePlayersProps) {
  const remotes = players.filter((p) => p.id !== localPlayerId);
  if (remotes.length === 0) return null;

  return (
    <group>
      {remotes.map((player) => (
        <RemotePlayerAvatar
          key={player.id}
          player={player}
          peerVoice={nearbyPeers.find((n) => n.playerId === player.id)}
          remotePresenceRef={remotePresenceRef}
        />
      ))}
    </group>
  );
}
