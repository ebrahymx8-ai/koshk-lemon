"use client";

import { useMemo } from "react";
import {
  GEAR_TABLE_CENTER,
  GEAR_TABLE_TOP_Y,
  getGearTableSlotWorldPos,
} from "@/lib/worldLayout";
import { GearItemMesh } from "@/components/game/world/GearItemVisuals";
import type { PurchasedGearMap, ShopItemId } from "@/types/game";

interface GearTableProps {
  purchasedGear: PurchasedGearMap;
  highlightedTable: boolean;
  highlightedItemId: ShopItemId | null;
}

export function GearTable({
  purchasedGear,
  highlightedTable,
  highlightedItemId,
}: GearTableProps) {
  const tableItems = useMemo(() => {
    return Object.values(purchasedGear).filter(
      (entry): entry is NonNullable<typeof entry> =>
        Boolean(entry && entry.location === "table")
    );
  }, [purchasedGear]);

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
      </group>

      {/* === LIVE SYNCED PURCHASED ITEMS CURRENTLY RESTING ON THE GEAR TABLE === */}
      {tableItems.map((entry) => {
        const pos = getGearTableSlotWorldPos(entry.slotIndex);
        const isHighlighted = highlightedItemId === entry.itemId;
        return (
          <group key={entry.itemId} position={pos}>
            <GearItemMesh itemId={entry.itemId} scale={1.08} />
            {isHighlighted && (
              <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.015, 0]}>
                <ringGeometry args={[0.16, 0.22, 20]} />
                <meshBasicMaterial color="#fde047" />
              </mesh>
            )}
          </group>
        );
      })}
    </group>
  );
}
