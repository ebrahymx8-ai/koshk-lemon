"use client";

import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { NearbyVoicePeer, RoomPlayer } from "@/types/game";

function RemotePlayerAvatar({
  player,
  peerVoice,
}: {
  player: RoomPlayer;
  peerVoice?: NearbyVoicePeer;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const voiceRingRef = useRef<THREE.Mesh>(null);
  const targetPos = useRef(new THREE.Vector3(0, 0, -1.6));

  const pos = player.position ?? [1.6, 1.68, -1.5];
  const rotY = player.rotationY ?? 0;
  const audible = Boolean(peerVoice?.audible && !peerVoice?.micMuted);

  useFrame((state, delta) => {
    targetPos.current.set(pos[0], 0, pos[2]);
    if (groupRef.current) {
      groupRef.current.position.lerp(targetPos.current, Math.min(1, delta * 9));
      groupRef.current.rotation.y = rotY;
    }
    if (voiceRingRef.current) {
      const t = state.clock.getElapsedTime();
      const s = audible ? 1 + Math.sin(t * 9) * 0.18 : 1;
      voiceRingRef.current.scale.set(s, s, s);
    }
  });

  return (
    <group ref={groupRef} position={[pos[0], 0, pos[2]]}>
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
}

export function RemotePlayers({
  players,
  localPlayerId,
  nearbyPeers,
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
        />
      ))}
    </group>
  );
}
