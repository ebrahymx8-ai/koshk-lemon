"use client";

import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { BRANCH_DEFINITIONS } from "@/lib/shopCatalog";
import type { BranchDefinition, BranchRuntimeState, BranchesMap } from "@/types/game";

// Module-level shared geometries & materials so up to 20 unlocked branches reuse GPU buffers cleanly
const PAD_GEO = new THREE.PlaneGeometry(3.6, 2.8);
const PAD_MAT = new THREE.MeshStandardMaterial({ color: "#fde68a", roughness: 0.9 });
const COUNTER_GEO = new THREE.BoxGeometry(2.5, 0.96, 1.05);
const COUNTER_MAT = new THREE.MeshStandardMaterial({ color: "#f59e0b", roughness: 0.7 });
const TOP_GEO = new THREE.BoxGeometry(2.7, 0.1, 1.2);
const TOP_MAT = new THREE.MeshStandardMaterial({ color: "#fef3c7", roughness: 0.55 });
const PILLAR_GEO = new THREE.BoxGeometry(0.13, 1.56, 0.13);
const PILLAR_WOOD_MAT = new THREE.MeshStandardMaterial({ color: "#92400e", roughness: 0.6 });
const PILLAR_GOLD_MAT = new THREE.MeshStandardMaterial({ color: "#eab308", roughness: 0.5 });
const STRIPE_GEO = new THREE.BoxGeometry(0.48, 0.12, 1.65);
const WHITE_MAT = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.45 });
const BULB_GEO = new THREE.SphereGeometry(0.06, 8, 8);
const BULB_MAT = new THREE.MeshStandardMaterial({
  color: "#fef08a",
  emissive: "#facc15",
  emissiveIntensity: 0.85,
});
const BEACON_LEMON_GEO = new THREE.SphereGeometry(0.24, 12, 10);
const BEACON_LEMON_MAT = new THREE.MeshStandardMaterial({
  color: "#ffe600",
  emissive: "#facc15",
  emissiveIntensity: 0.45,
  roughness: 0.25,
});
const BEACON_LEAF_GEO = new THREE.SphereGeometry(0.09, 8, 8);
const BEACON_LEAF_MAT = new THREE.MeshStandardMaterial({ color: "#22c55e" });

const STRIPES = [-0.96, -0.48, 0, 0.48, 0.96];
const PILLARS: ReadonlyArray<[number, number]> = [
  [-1.15, -0.42],
  [1.15, -0.42],
  [-1.15, 0.42],
  [1.15, 0.42],
];
const LIGHT_XS = [-0.9, -0.45, 0, 0.45, 0.9];

const accentMaterialCache = new Map<string, THREE.MeshStandardMaterial>();
function getAccentMaterial(hex: string): THREE.MeshStandardMaterial {
  let mat = accentMaterialCache.get(hex);
  if (!mat) {
    mat = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.45 });
    accentMaterialCache.set(hex, mat);
  }
  return mat;
}

function BranchMiniKiosk({
  def,
  state,
}: {
  def: BranchDefinition;
  state: BranchRuntimeState;
}) {
  const beaconRef = useRef<THREE.Group>(null);
  const accentMat = useMemo(() => getAccentMaterial(def.accent), [def.accent]);

  useFrame(({ clock }) => {
    if (!beaconRef.current) return;
    const t = clock.getElapsedTime();
    beaconRef.current.rotation.y = t * 1.4;
    beaconRef.current.position.y = 3.15 + Math.sin(t * 2.6) * 0.12;
  });

  const scaleBoost = 1 + (state.level - 1) * 0.06;
  const pillarMat = state.level >= 4 ? PILLAR_GOLD_MAT : PILLAR_WOOD_MAT;

  return (
    <group
      position={def.worldPosition}
      rotation={[0, def.rotationY, 0]}
      scale={[scaleBoost, 1, scaleBoost]}
    >
      <mesh
        position={[0, 0.025, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        geometry={PAD_GEO}
        material={PAD_MAT}
        receiveShadow
      />

      <mesh
        position={[0, 0.48, 0]}
        geometry={COUNTER_GEO}
        material={COUNTER_MAT}
        castShadow
        receiveShadow
      />
      <mesh position={[0, 1.0, 0]} geometry={TOP_GEO} material={TOP_MAT} castShadow />

      {PILLARS.map(([px, pz], i) => (
        <mesh
          key={i}
          position={[px, 1.78, pz]}
          geometry={PILLAR_GEO}
          material={pillarMat}
          castShadow
        />
      ))}

      <group position={[0, 2.6, 0.08]} rotation={[0.22, 0, 0]}>
        {STRIPES.map((sx, idx) => (
          <mesh
            key={sx}
            position={[sx, 0, 0]}
            geometry={STRIPE_GEO}
            material={idx % 2 === 0 ? accentMat : WHITE_MAT}
            castShadow
          />
        ))}
      </group>

      {state.level >= 2 &&
        LIGHT_XS.map((lx) => (
          <mesh key={lx} position={[lx, 2.42, 0.85]} geometry={BULB_GEO} material={BULB_MAT} />
        ))}

      <group ref={beaconRef} position={[0, 3.15, 0]}>
        <mesh
          scale={[1.25, 0.92, 0.92]}
          geometry={BEACON_LEMON_GEO}
          material={BEACON_LEMON_MAT}
          castShadow
        />
        <mesh
          position={[0.18, 0.16, 0]}
          rotation={[0, 0, -0.45]}
          geometry={BEACON_LEAF_GEO}
          material={BEACON_LEAF_MAT}
        />
      </group>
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
