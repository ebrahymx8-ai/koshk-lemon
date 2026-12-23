"use client";

import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { SEATING_SLOTS, SEATING_TABLES } from "@/lib/worldLayout";
import type { DayPhase } from "@/types/game";

// Shared geometries & materials for paid customer patio seating (zero per-frame allocations)
const SEAT_GEO = {
  tableTop: new THREE.CylinderGeometry(0.68, 0.68, 0.08, 16),
  tableLeg: new THREE.CylinderGeometry(0.08, 0.12, 0.72, 10),
  tableBase: new THREE.CylinderGeometry(0.36, 0.4, 0.06, 12),
  chairSeat: new THREE.BoxGeometry(0.46, 0.07, 0.44),
  chairBack: new THREE.BoxGeometry(0.46, 0.46, 0.07),
  chairPost: new THREE.CylinderGeometry(0.045, 0.05, 0.42, 8),
  umbrellaPole: new THREE.CylinderGeometry(0.045, 0.05, 2.35, 8),
  umbrellaTop: new THREE.ConeGeometry(1.45, 0.55, 8),
};

const SEAT_MAT = {
  woodWarm: new THREE.MeshStandardMaterial({ color: "#d97706", roughness: 0.7 }),
  tableCream: new THREE.MeshStandardMaterial({ color: "#fef3c7", roughness: 0.55 }),
  ironDark: new THREE.MeshStandardMaterial({ color: "#334155", roughness: 0.65 }),
  cushionBasic: new THREE.MeshStandardMaterial({ color: "#10b981", roughness: 0.6 }),
  cushionDeluxe: new THREE.MeshStandardMaterial({ color: "#0ea5e9", roughness: 0.5 }),
  umbrellaRed: new THREE.MeshStandardMaterial({ color: "#ef4444", roughness: 0.55 }),
  lampGlow: new THREE.MeshStandardMaterial({
    color: "#fef08a",
    emissive: "#facc15",
    emissiveIntensity: 1.0,
  }),
};

interface CustomerSeatingAreaProps {
  seatingLevel: number;
  timeOfDay: DayPhase;
}

export function CustomerSeatingArea({
  seatingLevel,
  timeOfDay,
}: CustomerSeatingAreaProps) {
  const tableTopRef = useRef<THREE.InstancedMesh>(null);
  const tableLegRef = useRef<THREE.InstancedMesh>(null);
  const tableBaseRef = useRef<THREE.InstancedMesh>(null);
  const chairSeatRef = useRef<THREE.InstancedMesh>(null);
  const chairBackRef = useRef<THREE.InstancedMesh>(null);
  const chairPostRef = useRef<THREE.InstancedMesh>(null);

  const activeTables = useMemo(
    () => (seatingLevel >= 2 ? SEATING_TABLES : SEATING_TABLES.slice(0, 1)),
    [seatingLevel]
  );
  const activeSeats = useMemo(
    () => (seatingLevel >= 2 ? SEATING_SLOTS : SEATING_SLOTS.slice(0, 3)),
    [seatingLevel]
  );

  useLayoutEffect(() => {
    if (seatingLevel <= 0) return;
    const dummy = new THREE.Object3D();

    if (tableTopRef.current && tableLegRef.current && tableBaseRef.current) {
      activeTables.forEach((tbl, i) => {
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);

        dummy.position.set(tbl.x, 0.76, tbl.z);
        dummy.updateMatrix();
        tableTopRef.current!.setMatrixAt(i, dummy.matrix);

        dummy.position.set(tbl.x, 0.38, tbl.z);
        dummy.updateMatrix();
        tableLegRef.current!.setMatrixAt(i, dummy.matrix);

        dummy.position.set(tbl.x, 0.04, tbl.z);
        dummy.updateMatrix();
        tableBaseRef.current!.setMatrixAt(i, dummy.matrix);
      });
      tableTopRef.current.count = activeTables.length;
      tableLegRef.current.count = activeTables.length;
      tableBaseRef.current.count = activeTables.length;
      tableTopRef.current.instanceMatrix.needsUpdate = true;
      tableLegRef.current.instanceMatrix.needsUpdate = true;
      tableBaseRef.current.instanceMatrix.needsUpdate = true;
    }

    if (chairSeatRef.current && chairBackRef.current && chairPostRef.current) {
      activeSeats.forEach((seat, i) => {
        dummy.scale.set(1, 1, 1);
        dummy.rotation.set(0, seat.facingY, 0);

        dummy.position.set(seat.x, 0.44, seat.z);
        dummy.updateMatrix();
        chairSeatRef.current!.setMatrixAt(i, dummy.matrix);

        dummy.position.set(seat.x, 0.22, seat.z);
        dummy.updateMatrix();
        chairPostRef.current!.setMatrixAt(i, dummy.matrix);

        // Place backrest behind seat relative to facingY
        const backOffsetX = -Math.sin(seat.facingY) * 0.2;
        const backOffsetZ = -Math.cos(seat.facingY) * 0.2;
        dummy.position.set(seat.x + backOffsetX, 0.68, seat.z + backOffsetZ);
        dummy.updateMatrix();
        chairBackRef.current!.setMatrixAt(i, dummy.matrix);
      });
      chairSeatRef.current.count = activeSeats.length;
      chairBackRef.current.count = activeSeats.length;
      chairPostRef.current.count = activeSeats.length;
      chairSeatRef.current.instanceMatrix.needsUpdate = true;
      chairBackRef.current.instanceMatrix.needsUpdate = true;
      chairPostRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [seatingLevel, activeTables, activeSeats]);

  // Strictly hidden until purchased (seatingOwned === true)
  if (seatingLevel <= 0) return null;

  const isDeluxe = seatingLevel >= 2;
  const lampIntensity = timeOfDay === "night" ? 2.8 : timeOfDay === "sunset" ? 1.5 : 0.4;

  return (
    <group>
      {/* Patio Paving Pads under active seating tables */}
      {activeTables.map((tbl, idx) => (
        <mesh
          key={`pad-${idx}`}
          position={[tbl.x, 0.02, tbl.z]}
          rotation={[-Math.PI / 2, 0, 0]}
          receiveShadow
        >
          <circleGeometry args={[1.65, 20]} />
          <meshStandardMaterial color="#fde68a" roughness={0.88} />
        </mesh>
      ))}

      {/* Instanced Café Tables & Chairs */}
      <instancedMesh
        ref={tableTopRef}
        args={[SEAT_GEO.tableTop, SEAT_MAT.tableCream, SEATING_TABLES.length]}
        castShadow
        receiveShadow
      />
      <instancedMesh
        ref={tableLegRef}
        args={[SEAT_GEO.tableLeg, SEAT_MAT.ironDark, SEATING_TABLES.length]}
        castShadow
      />
      <instancedMesh
        ref={tableBaseRef}
        args={[SEAT_GEO.tableBase, SEAT_MAT.ironDark, SEATING_TABLES.length]}
      />
      <instancedMesh
        ref={chairSeatRef}
        args={[
          SEAT_GEO.chairSeat,
          isDeluxe ? SEAT_MAT.cushionDeluxe : SEAT_MAT.cushionBasic,
          SEATING_SLOTS.length,
        ]}
        castShadow
      />
      <instancedMesh
        ref={chairBackRef}
        args={[SEAT_GEO.chairBack, SEAT_MAT.woodWarm, SEATING_SLOTS.length]}
        castShadow
      />
      <instancedMesh
        ref={chairPostRef}
        args={[SEAT_GEO.chairPost, SEAT_MAT.ironDark, SEATING_SLOTS.length]}
      />

      {/* Level 2 Deluxe Patio Umbrellas & Cozy Evening Lanterns */}
      {isDeluxe &&
        activeTables.map((tbl, idx) => (
          <group key={`umb-${idx}`} position={[tbl.x, 0, tbl.z]}>
            <mesh
              position={[0, 1.48, 0]}
              geometry={SEAT_GEO.umbrellaPole}
              material={SEAT_MAT.ironDark}
              castShadow
            />
            <mesh
              position={[0, 2.55, 0]}
              geometry={SEAT_GEO.umbrellaTop}
              material={SEAT_MAT.umbrellaRed}
              castShadow
            />
            <mesh position={[0, 2.2, 0]} material={SEAT_MAT.lampGlow}>
              <sphereGeometry args={[0.1, 10, 8]} />
            </mesh>
            {timeOfDay !== "day" && (
              <pointLight
                position={[0, 2.05, 0]}
                color="#fde047"
                intensity={lampIntensity}
                distance={7}
              />
            )}
          </group>
        ))}
    </group>
  );
}
