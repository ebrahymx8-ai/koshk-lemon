"use client";

import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { BRANCH_DEFINITIONS } from "@/lib/shopCatalog";
import type { BranchDefinition, BranchRuntimeState, BranchesMap } from "@/types/game";

function BranchMiniKiosk({
  def,
  state,
}: {
  def: BranchDefinition;
  state: BranchRuntimeState;
}) {
  const beaconRef = useRef<THREE.Group>(null);
  const workerRef = useRef<THREE.Group>(null);

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    if (beaconRef.current) {
      beaconRef.current.rotation.y = t * 1.4;
      beaconRef.current.position.y = 3.15 + Math.sin(t * 2.6) * 0.12;
    }
    if (workerRef.current) {
      workerRef.current.position.y = Math.abs(Math.sin(t * 4.5)) * 0.07;
    }
  });

  const scaleBoost = 1 + (state.level - 1) * 0.06;
  const stripes = [-0.96, -0.48, 0, 0.48, 0.96];

  return (
    <group
      position={def.worldPosition}
      rotation={[0, def.rotationY, 0]}
      scale={[scaleBoost, 1, scaleBoost]}
    >
      {/* Cozy base pad */}
      <mesh position={[0, 0.025, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[3.6, 2.8]} />
        <meshStandardMaterial color="#fde68a" roughness={0.9} />
      </mesh>

      {/* Wooden branch booth counter */}
      <mesh position={[0, 0.48, 0]} castShadow receiveShadow>
        <boxGeometry args={[2.5, 0.96, 1.05]} />
        <meshStandardMaterial color="#f59e0b" roughness={0.7} />
      </mesh>
      <mesh position={[0, 1.0, 0]} castShadow>
        <boxGeometry args={[2.7, 0.1, 1.2]} />
        <meshStandardMaterial color="#fef3c7" roughness={0.55} />
      </mesh>

      {/* Pillars */}
      {[
        [-1.15, -0.42],
        [1.15, -0.42],
        [-1.15, 0.42],
        [1.15, 0.42],
      ].map(([px, pz], i) => (
        <mesh key={i} position={[px, 1.78, pz]} castShadow>
          <boxGeometry args={[0.13, 1.56, 0.13]} />
          <meshStandardMaterial
            color={state.level >= 4 ? "#eab308" : "#92400e"}
            roughness={0.6}
          />
        </mesh>
      ))}

      {/* Red-and-white (or accented) striped branch awning */}
      <group position={[0, 2.6, 0.08]} rotation={[0.22, 0, 0]}>
        {stripes.map((sx, idx) => (
          <mesh key={sx} position={[sx, 0, 0]} castShadow>
            <boxGeometry args={[0.48, 0.12, 1.65]} />
            <meshStandardMaterial
              color={idx % 2 === 0 ? def.accent : "#ffffff"}
              roughness={0.45}
            />
          </mesh>
        ))}
      </group>

      {/* Branch level lights */}
      {state.level >= 2 &&
        [-0.9, -0.45, 0, 0.45, 0.9].map((lx) => (
          <mesh key={lx} position={[lx, 2.42, 0.85]}>
            <sphereGeometry args={[0.06, 8, 8]} />
            <meshStandardMaterial
              color="#fef08a"
              emissive="#facc15"
              emissiveIntensity={0.85}
            />
          </mesh>
        ))}

      {/* Rotating golden lemon beacon showing this open branch */}
      <group ref={beaconRef} position={[0, 3.15, 0]}>
        <mesh scale={[1.25, 0.92, 0.92]} castShadow>
          <sphereGeometry args={[0.24, 14, 12]} />
          <meshStandardMaterial
            color="#ffe600"
            emissive="#facc15"
            emissiveIntensity={0.45}
            roughness={0.25}
          />
        </mesh>
        <mesh position={[0.18, 0.16, 0]} rotation={[0, 0, -0.45]}>
          <sphereGeometry args={[0.09, 8, 8]} />
          <meshStandardMaterial color="#22c55e" />
        </mesh>
      </group>

      {/* Mini branch worker when assigned */}
      {state.hasWorker && (
        <group ref={workerRef} position={[0, 0, -0.82]}>
          <mesh position={[0, 0.86, 0]} castShadow>
            <boxGeometry args={[0.46, 0.62, 0.28]} />
            <meshStandardMaterial color={def.accent} roughness={0.6} />
          </mesh>
          <mesh position={[0, 1.4, 0]} castShadow>
            <sphereGeometry args={[0.22, 12, 12]} />
            <meshStandardMaterial color="#fed7aa" roughness={0.6} />
          </mesh>
          <mesh position={[0, 1.6, 0]}>
            <cylinderGeometry args={[0.21, 0.23, 0.14, 10]} />
            <meshStandardMaterial color="#fde047" />
          </mesh>
        </group>
      )}
    </group>
  );
}

export function BranchKiosks({ branches }: { branches: BranchesMap }) {
  return (
    <group>
      {BRANCH_DEFINITIONS.map((def) => {
        const state = branches[def.id];
        if (!state?.unlocked) return null;
        return <BranchMiniKiosk key={def.id} def={def} state={state} />;
      })}
    </group>
  );
}
