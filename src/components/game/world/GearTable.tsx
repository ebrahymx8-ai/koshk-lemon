"use client";

import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import {
  GEAR_TABLE_CENTER,
  GEAR_TABLE_TOP_Y,
  getGearTableSlotWorldPos,
} from "@/lib/worldLayout";
import { getMachineWorldScale } from "@/lib/shopCatalog";
import { GearItemMesh } from "@/components/game/world/GearItemVisuals";
import type { DayPhase, PurchasedGearMap, ShopItemId } from "@/types/game";

const BULB_GEO = new THREE.SphereGeometry(0.068, 10, 8);
const BULB_MAT = new THREE.MeshStandardMaterial({
  color: "#fef08a",
  emissive: "#facc15",
  emissiveIntensity: 1.25,
});
const LAMP_POST_MAT = new THREE.MeshStandardMaterial({
  color: "#1e293b",
  metalness: 0.45,
  roughness: 0.45,
});
const BULB_XS = [-1.04, -0.52, 0, 0.52, 1.04];

interface GearTableProps {
  purchasedGear: PurchasedGearMap;
  tableLightingOwned: boolean;
  timeOfDay: DayPhase;
  highlightedTable: boolean;
  highlightedItemId: ShopItemId | null;
}

export function GearTable({
  purchasedGear,
  tableLightingOwned,
  timeOfDay,
  highlightedTable,
  highlightedItemId,
}: GearTableProps) {
  const bulbsRef = useRef<THREE.InstancedMesh>(null);

  const tableItems = useMemo(() => {
    return Object.values(purchasedGear).filter(
      (entry): entry is NonNullable<typeof entry> =>
        Boolean(entry && entry.location === "table")
    );
  }, [purchasedGear]);

  const worldMachines = useMemo(() => {
    return Object.values(purchasedGear).filter(
      (entry): entry is NonNullable<typeof entry> =>
        Boolean(entry && entry.location === "world" && Array.isArray(entry.position))
    );
  }, [purchasedGear]);

  useLayoutEffect(() => {
    if (!tableLightingOwned || !bulbsRef.current) return;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < BULB_XS.length; i++) {
      dummy.position.set(BULB_XS[i], 2.08, -0.04);
      dummy.updateMatrix();
      bulbsRef.current.setMatrixAt(i, dummy.matrix);
    }
    bulbsRef.current.instanceMatrix.needsUpdate = true;
  }, [tableLightingOwned]);

  const lightIntensity =
    timeOfDay === "night" ? 4.2 : timeOfDay === "sunset" ? 2.6 : 1.1;

  return (
    <group>
      {/* === KIOSK GEAR TABLE RIGHT BESIDE THE MAIN KIOSK === */}
      <group position={[GEAR_TABLE_CENTER.x, 0, GEAR_TABLE_CENTER.z]}>
        {/* Four sturdy wooden legs */}
        {[
          [-1.25, -0.45],
          [1.25, -0.45],
          [-1.25, 0.45],
          [1.25, 0.45],
        ].map(([lx, lz], idx) => (
          <mesh key={idx} position={[lx, 0.48, lz]} castShadow receiveShadow>
            <boxGeometry args={[0.14, 0.96, 0.14]} />
            <meshStandardMaterial color="#92400e" roughness={0.78} />
          </mesh>
        ))}

        {/* Lower storage shelf */}
        <mesh position={[0, 0.42, 0]} castShadow receiveShadow>
          <boxGeometry args={[2.56, 0.08, 0.94]} />
          <meshStandardMaterial color="#b45309" roughness={0.78} />
        </mesh>

        {/* Main Wooden Tabletop */}
        <mesh position={[0, GEAR_TABLE_TOP_Y - 0.05, 0]} castShadow receiveShadow>
          <boxGeometry args={[2.76, 0.1, 1.12]} />
          <meshStandardMaterial
            color="#fef3c7"
            emissive={highlightedTable ? "#fde047" : "#000000"}
            emissiveIntensity={highlightedTable ? 0.32 : 0}
            roughness={0.55}
          />
        </mesh>

        {/* Decorative amber-striped table rim accent */}
        <mesh position={[0, GEAR_TABLE_TOP_Y - 0.14, 0.52]} castShadow>
          <boxGeometry args={[2.68, 0.12, 0.05]} />
          <meshStandardMaterial color="#f59e0b" roughness={0.65} />
        </mesh>

        {/* Subtle visual slot mats on tabletop */}
        {Array.from({ length: 6 }).map((_, col) => (
          <mesh
            key={`mat-${col}`}
            position={[-1.05 + col * 0.42, GEAR_TABLE_TOP_Y + 0.004, 0]}
            rotation={[-Math.PI / 2, 0, 0]}
          >
            <planeGeometry args={[0.34, 0.88]} />
            <meshStandardMaterial color="#fde68a" roughness={0.85} />
          </mesh>
        ))}

        {/* Highlight outline ring when aiming at the table to place a held item */}
        {highlightedTable && (
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]}>
            <ringGeometry args={[1.55, 1.72, 32]} />
            <meshBasicMaterial color="#fde047" />
          </mesh>
        )}

        {/* PAID GEAR TABLE LIGHTING RIG (strictly hidden until tableLightingOwned === true) */}
        {tableLightingOwned && (
          <group>
            {/* Left & Right Lamp Support Posts */}
            <mesh position={[-1.26, 1.56, -0.46]} material={LAMP_POST_MAT} castShadow>
              <cylinderGeometry args={[0.04, 0.05, 1.24, 8]} />
            </mesh>
            <mesh position={[1.26, 1.56, -0.46]} material={LAMP_POST_MAT} castShadow>
              <cylinderGeometry args={[0.04, 0.05, 1.24, 8]} />
            </mesh>
            {/* Top Cantilever Arms & Crossbar */}
            <mesh position={[-1.26, 2.16, -0.25]} material={LAMP_POST_MAT}>
              <boxGeometry args={[0.06, 0.06, 0.48]} />
            </mesh>
            <mesh position={[1.26, 2.16, -0.25]} material={LAMP_POST_MAT}>
              <boxGeometry args={[0.06, 0.06, 0.48]} />
            </mesh>
            <mesh position={[0, 2.16, -0.04]} material={LAMP_POST_MAT}>
              <boxGeometry args={[2.62, 0.07, 0.07]} />
            </mesh>
            {/* Instanced Warm Hanging Bulbs */}
            <instancedMesh
              ref={bulbsRef}
              args={[BULB_GEO, BULB_MAT, BULB_XS.length]}
            />
            {/* Warm illumination over purchased gear items */}
            <pointLight
              position={[0, 1.92, 0.08]}
              color="#fde047"
              intensity={lightIntensity}
              distance={8.5}
            />
          </group>
        )}
      </group>

      {/* === LIVE SYNCED PURCHASED ITEMS CURRENTLY RESTING ON THE GEAR TABLE === */}
      {tableItems.map((entry) => {
        const pos = getGearTableSlotWorldPos(entry.slotIndex);
        const isHighlighted = highlightedItemId === entry.itemId;
        return (
          <group key={entry.itemId} position={pos}>
            <GearItemMesh itemId={entry.itemId} scale={1.18} />
            {isHighlighted && (
              <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.015, 0]}>
                <ringGeometry args={[0.18, 0.24, 20]} />
                <meshBasicMaterial color="#fde047" />
              </mesh>
            )}
          </group>
        );
      })}

      {/* === LIVE SYNCED FREE-PLACED LARGE MACHINES ANYWHERE IN THE WORLD === */}
      {worldMachines.map((entry) => {
        const pos = entry.position!;
        const rotY = entry.rotation ?? 0;
        const worldScale = getMachineWorldScale(entry.itemId);
        const isHighlighted = highlightedItemId === entry.itemId;
        return (
          <group
            key={`world-${entry.itemId}`}
            position={[pos[0], 0, pos[2]]}
            rotation={[0, rotY, 0]}
          >
            {/* Grounded wooden/rubber base pad so enlarged machines look planted cleanly */}
            <mesh position={[0, 0.018, 0]} receiveShadow>
              <cylinderGeometry args={[0.52, 0.56, 0.036, 18]} />
              <meshStandardMaterial color="#334155" roughness={0.78} />
            </mesh>
            <group position={[0, 0.036, 0]}>
              <GearItemMesh
                itemId={entry.itemId}
                scale={worldScale}
                animatePreview
              />
            </group>
            {isHighlighted && (
              <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.045, 0]}>
                <ringGeometry args={[0.62, 0.76, 28]} />
                <meshBasicMaterial color="#fde047" />
              </mesh>
            )}
          </group>
        );
      })}
    </group>
  );
}
