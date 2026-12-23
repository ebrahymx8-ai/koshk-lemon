"use client";

import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { PlayerPresencePayload } from "@/lib/roomService";
import type { NearbyVoicePeer, RoomPlayer } from "@/types/game";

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
  const voiceRingRef = useRef<THREE.Mesh>(null);
  const targetPos = useRef(new THREE.Vector3(1.6, 0, -1.5));

  const fallbackPos = player.position ?? [1.6, 1.68, -1.5];
  const fallbackRotY = player.rotationY ?? 0;
  const audible = Boolean(peerVoice?.audible && !peerVoice?.micMuted);

  // Smooth exponential interpolation ONLY for remote players (local player never interpolates from network)
  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const live = remotePresenceRef.current.get(player.id);
    const tx = live ? live.position[0] : fallbackPos[0];
    const tz = live ? live.position[2] : fallbackPos[2];
    const tRot = live ? live.rotationY : fallbackRotY;

    targetPos.current.set(tx, 0, tz);
    if (groupRef.current) {
      const alpha = 1 - Math.exp(-12 * dt);
      groupRef.current.position.lerp(targetPos.current, alpha);
      groupRef.current.rotation.y = lerpAngle(
        groupRef.current.rotation.y,
        tRot,
        alpha
      );
    }
    if (voiceRingRef.current) {
      const t = state.clock.getElapsedTime();
      const s = audible ? 1 + Math.sin(t * 9) * 0.18 : 1;
      voiceRingRef.current.scale.set(s, s, s);
    }
  });

  return (
    <group ref={groupRef} position={[fallbackPos[0], 0, fallbackPos[2]]}>
      {/* Legs */}
      <mesh position={[-0.14, 0.38, 0]} castShadow>
        <capsuleGeometry args={[0.1, 0.44, 6, 8]} />
        <meshStandardMaterial color="#1e293b" roughness={0.75} />
      </mesh>
      <mesh position={[0.14, 0.38, 0]} castShadow>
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
