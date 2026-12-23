"use client";

import * as THREE from "three";
import {
  ADDONS_TABLE_CENTER,
  ADDONS_TABLE_TOP_Y,
  ADDON_STATION_SLOTS,
} from "@/lib/worldLayout";
import type { AddonStockMap, JuiceAddonId } from "@/types/game";

// Shared module-level geometries & materials (zero per-render GPU allocations)
const LEG_GEO = new THREE.BoxGeometry(0.12, 0.96, 0.12);
const LEG_MAT = new THREE.MeshStandardMaterial({ color: "#78350f", roughness: 0.78 });
const SHELF_GEO = new THREE.BoxGeometry(2.04, 0.07, 0.8);
const SHELF_MAT = new THREE.MeshStandardMaterial({ color: "#b45309", roughness: 0.78 });
const TOP_GEO = new THREE.BoxGeometry(2.18, 0.1, 0.94);
const TOP_MAT = new THREE.MeshStandardMaterial({ color: "#fefce8", roughness: 0.5 });
const TRIM_GEO = new THREE.BoxGeometry(2.12, 0.11, 0.05);
const TRIM_MAT = new THREE.MeshStandardMaterial({ color: "#0ea5e9", roughness: 0.55 });
const BACKSPLASH_GEO = new THREE.BoxGeometry(2.14, 0.24, 0.06);
const BACKSPLASH_MAT = new THREE.MeshStandardMaterial({ color: "#e0f2fe", roughness: 0.6 });
const MAT_GEO = new THREE.PlaneGeometry(0.4, 0.62);

const RING_GEO = new THREE.RingGeometry(0.16, 0.22, 24);
const RING_AIM_MAT = new THREE.MeshBasicMaterial({ color: "#fde047" });
const RING_ACTIVE_MAT = new THREE.MeshBasicMaterial({ color: "#22c55e" });

const STATUS_DOT_GEO = new THREE.SphereGeometry(0.032, 8, 8);
const DOT_READY_MAT = new THREE.MeshStandardMaterial({
  color: "#22c55e",
  emissive: "#16a34a",
  emissiveIntensity: 0.6,
});
const DOT_EMPTY_MAT = new THREE.MeshStandardMaterial({
  color: "#ef4444",
  emissive: "#dc2626",
  emissiveIntensity: 0.7,
});

// Ice bucket assets
const BUCKET_GEO = new THREE.CylinderGeometry(0.14, 0.115, 0.2, 14);
const BUCKET_MAT = new THREE.MeshStandardMaterial({
  color: "#38bdf8",
  roughness: 0.28,
  metalness: 0.2,
});
const ICE_CUBE_GEO = new THREE.BoxGeometry(0.056, 0.056, 0.056);
const ICE_CUBE_MAT = new THREE.MeshStandardMaterial({
  color: "#e0f2fe",
  emissive: "#7dd3fc",
  emissiveIntensity: 0.22,
  transparent: true,
  opacity: 0.88,
  roughness: 0.12,
});

// Mint pot assets
const POT_GEO = new THREE.CylinderGeometry(0.125, 0.095, 0.18, 12);
const POT_MAT = new THREE.MeshStandardMaterial({ color: "#c2410c", roughness: 0.78 });
const SOIL_GEO = new THREE.CylinderGeometry(0.112, 0.112, 0.03, 12);
const SOIL_MAT = new THREE.MeshStandardMaterial({ color: "#451a03", roughness: 0.95 });
const LEAF_GEO = new THREE.SphereGeometry(0.052, 8, 6);
const LEAF_LIGHT_MAT = new THREE.MeshStandardMaterial({ color: "#22c55e", roughness: 0.42 });
const LEAF_DARK_MAT = new THREE.MeshStandardMaterial({ color: "#15803d", roughness: 0.45 });

// Extra Sugar / Honey jar assets
const JAR_GEO = new THREE.CylinderGeometry(0.115, 0.115, 0.21, 14);
const JAR_MAT = new THREE.MeshStandardMaterial({
  color: "#fffbeb",
  transparent: true,
  opacity: 0.72,
  roughness: 0.15,
});
const SUGAR_FILL_GEO = new THREE.CylinderGeometry(0.102, 0.102, 0.15, 14);
const SUGAR_FILL_MAT = new THREE.MeshStandardMaterial({
  color: "#fef3c7",
  emissive: "#fde68a",
  emissiveIntensity: 0.25,
  roughness: 0.35,
});
const JAR_LID_GEO = new THREE.CylinderGeometry(0.122, 0.122, 0.035, 14);
const JAR_LID_MAT = new THREE.MeshStandardMaterial({ color: "#f59e0b", roughness: 0.45 });

// Lemon Slice tray assets
const TRAY_GEO = new THREE.CylinderGeometry(0.16, 0.14, 0.03, 16);
const TRAY_MAT = new THREE.MeshStandardMaterial({ color: "#d97706", roughness: 0.65 });
const SLICE_GEO = new THREE.CylinderGeometry(0.068, 0.068, 0.02, 14);
const SLICE_MAT = new THREE.MeshStandardMaterial({
  color: "#ffe600",
  emissive: "#facc15",
  emissiveIntensity: 0.22,
  roughness: 0.32,
});
const SLICE_INNER_GEO = new THREE.CylinderGeometry(0.054, 0.054, 0.022, 12);
const SLICE_INNER_MAT = new THREE.MeshStandardMaterial({ color: "#fef9c3", roughness: 0.35 });

const MAT_COLORS: Record<JuiceAddonId, string> = {
  ice: "#bae6fd",
  mint: "#bbf7d0",
  extra_sugar: "#fde68a",
  lemon_slice: "#fef08a",
};

interface AddonsTableProps {
  addonStock: AddonStockMap;
  highlightedAddonId: JuiceAddonId | null;
  activeCupAddons: JuiceAddonId[];
}

export function AddonsTable({
  addonStock,
  highlightedAddonId,
  activeCupAddons,
}: AddonsTableProps) {
  return (
    <group position={[ADDONS_TABLE_CENTER.x, 0, ADDONS_TABLE_CENTER.z]}>
      {/* Four sturdy wooden legs */}
      {[
        [-0.96, -0.36],
        [0.96, -0.36],
        [-0.96, 0.36],
        [0.96, 0.36],
      ].map(([lx, lz], idx) => (
        <mesh
          key={idx}
          position={[lx, 0.48, lz]}
          geometry={LEG_GEO}
          material={LEG_MAT}
          castShadow
          receiveShadow
        />
      ))}

      {/* Lower storage shelf */}
      <mesh
        position={[0, 0.4, 0]}
        geometry={SHELF_GEO}
        material={SHELF_MAT}
        castShadow
        receiveShadow
      />

      {/* Main Prep Tabletop */}
      <mesh
        position={[0, ADDONS_TABLE_TOP_Y - 0.05, 0]}
        geometry={TOP_GEO}
        material={TOP_MAT}
        castShadow
        receiveShadow
      />

      {/* Front & Back Sky-Blue Accent Trim (distinct from Gear Table) */}
      <mesh
        position={[0, ADDONS_TABLE_TOP_Y - 0.13, 0.44]}
        geometry={TRIM_GEO}
        material={TRIM_MAT}
        castShadow
      />
      <mesh
        position={[0, ADDONS_TABLE_TOP_Y - 0.13, -0.44]}
        geometry={TRIM_GEO}
        material={TRIM_MAT}
        castShadow
      />

      {/* Low Rear Backsplash Divider */}
      <mesh
        position={[0, ADDONS_TABLE_TOP_Y + 0.12, -0.43]}
        geometry={BACKSPLASH_GEO}
        material={BACKSPLASH_MAT}
        castShadow
      />

      {/* Four Individual Add-on Ingredient Stations */}
      {ADDON_STATION_SLOTS.map((slot) => {
        const stock = addonStock[slot.id] ?? 0;
        const hasStock = stock > 0;
        const isAimed = highlightedAddonId === slot.id;
        const isOnCup = activeCupAddons.includes(slot.id);

        return (
          <group key={slot.id} position={[slot.localX, ADDONS_TABLE_TOP_Y, 0]}>
            {/* Color-coded Ingredient Mat */}
            <mesh position={[0, 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]} geometry={MAT_GEO}>
              <meshStandardMaterial
                color={MAT_COLORS[slot.id]}
                emissive={isAimed ? "#fde047" : isOnCup ? "#22c55e" : "#000000"}
                emissiveIntensity={isAimed ? 0.45 : isOnCup ? 0.3 : 0}
                roughness={0.75}
              />
            </mesh>

            {/* Stock availability LED dot on the front edge of the mat */}
            <mesh
              position={[0, 0.028, 0.27]}
              geometry={STATUS_DOT_GEO}
              material={hasStock ? DOT_READY_MAT : DOT_EMPTY_MAT}
            />

            {/* Highlight Ring when aimed or currently active on held cup */}
            {(isAimed || isOnCup) && (
              <mesh
                position={[0, 0.012, 0]}
                rotation={[-Math.PI / 2, 0, 0]}
                geometry={RING_GEO}
                material={isAimed ? RING_AIM_MAT : RING_ACTIVE_MAT}
              />
            )}

            {/* === 1. ICE BUCKET === */}
            {slot.id === "ice" && (
              <group position={[0, 0.1, 0]}>
                <mesh geometry={BUCKET_GEO} material={BUCKET_MAT} castShadow />
                {hasStock && (
                  <>
                    <mesh
                      position={[-0.045, 0.105, 0.03]}
                      rotation={[0.3, 0.4, 0.2]}
                      geometry={ICE_CUBE_GEO}
                      material={ICE_CUBE_MAT}
                    />
                    <mesh
                      position={[0.042, 0.112, -0.025]}
                      rotation={[0.2, 0.9, 0.35]}
                      geometry={ICE_CUBE_GEO}
                      material={ICE_CUBE_MAT}
                    />
                    <mesh
                      position={[0.0, 0.135, 0.015]}
                      rotation={[0.5, 0.2, -0.3]}
                      geometry={ICE_CUBE_GEO}
                      material={ICE_CUBE_MAT}
                    />
                  </>
                )}
              </group>
            )}

            {/* === 2. FRESH MINT POT === */}
            {slot.id === "mint" && (
              <group position={[0, 0.09, 0]}>
                <mesh geometry={POT_GEO} material={POT_MAT} castShadow />
                <mesh position={[0, 0.085, 0]} geometry={SOIL_GEO} material={SOIL_MAT} />
                {hasStock && (
                  <>
                    <mesh
                      position={[-0.048, 0.14, 0.02]}
                      rotation={[0.3, 0.4, 0.4]}
                      scale={[1.35, 0.48, 0.9]}
                      geometry={LEAF_GEO}
                      material={LEAF_LIGHT_MAT}
                    />
                    <mesh
                      position={[0.048, 0.145, -0.02]}
                      rotation={[-0.25, -0.5, -0.4]}
                      scale={[1.3, 0.48, 0.85]}
                      geometry={LEAF_GEO}
                      material={LEAF_DARK_MAT}
                    />
                    <mesh
                      position={[0, 0.175, 0]}
                      rotation={[0.2, 0.8, 0.15]}
                      scale={[1.25, 0.5, 0.9]}
                      geometry={LEAF_GEO}
                      material={LEAF_LIGHT_MAT}
                    />
                  </>
                )}
              </group>
            )}

            {/* === 3. EXTRA SUGAR / HONEY JAR === */}
            {slot.id === "extra_sugar" && (
              <group position={[0, 0.105, 0]}>
                <mesh geometry={JAR_GEO} material={JAR_MAT} castShadow />
                {hasStock && (
                  <mesh
                    position={[0, -0.02, 0]}
                    geometry={SUGAR_FILL_GEO}
                    material={SUGAR_FILL_MAT}
                  />
                )}
                <mesh position={[0, 0.115, 0]} geometry={JAR_LID_GEO} material={JAR_LID_MAT} />
              </group>
            )}

            {/* === 4. FRESH LEMON SLICES TRAY === */}
            {slot.id === "lemon_slice" && (
              <group position={[0, 0.018, 0]}>
                <mesh geometry={TRAY_GEO} material={TRAY_MAT} castShadow />
                {hasStock && (
                  <>
                    <group position={[-0.045, 0.026, 0.02]} rotation={[0.05, 0.2, 0.08]}>
                      <mesh geometry={SLICE_GEO} material={SLICE_MAT} />
                      <mesh geometry={SLICE_INNER_GEO} material={SLICE_INNER_MAT} />
                    </group>
                    <group position={[0.045, 0.026, -0.02]} rotation={[-0.06, -0.3, -0.05]}>
                      <mesh geometry={SLICE_GEO} material={SLICE_MAT} />
                      <mesh geometry={SLICE_INNER_GEO} material={SLICE_INNER_MAT} />
                    </group>
                    <group position={[0.005, 0.052, 0.0]} rotation={[0.12, 0.5, -0.14]}>
                      <mesh geometry={SLICE_GEO} material={SLICE_MAT} />
                      <mesh geometry={SLICE_INNER_GEO} material={SLICE_INNER_MAT} />
                    </group>
                  </>
                )}
              </group>
            )}
          </group>
        );
      })}
    </group>
  );
}
