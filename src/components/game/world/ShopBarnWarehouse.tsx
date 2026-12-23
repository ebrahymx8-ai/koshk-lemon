"use client";

import { useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { SHOP_BARN_CENTER } from "@/lib/worldLayout";

// Module-level shared geometries & materials for the large wooden cow-barn warehouse (zero allocations in useFrame)
const BARN_GEO = {
  plank: new THREE.BoxGeometry(0.1, 4.1, 0.34),
  rafter: new THREE.BoxGeometry(0.18, 0.22, 6.2),
  basket: new THREE.CylinderGeometry(0.24, 0.17, 0.26, 10),
  cup: new THREE.CylinderGeometry(0.085, 0.065, 0.2, 10),
  toolHandle: new THREE.CylinderGeometry(0.025, 0.028, 0.52, 6),
  toolHead: new THREE.BoxGeometry(0.18, 0.22, 0.06),
  crate: new THREE.BoxGeometry(0.86, 0.56, 0.62),
  lemon: new THREE.SphereGeometry(0.11, 8, 6),
};

const BARN_MAT = {
  wallRed: new THREE.MeshStandardMaterial({ color: "#b91c1c", roughness: 0.78 }),
  wallPlank: new THREE.MeshStandardMaterial({ color: "#991b1b", roughness: 0.85 }),
  woodDark: new THREE.MeshStandardMaterial({ color: "#78350f", roughness: 0.82 }),
  woodWarm: new THREE.MeshStandardMaterial({ color: "#b45309", roughness: 0.75 }),
  woodShelf: new THREE.MeshStandardMaterial({ color: "#d97706", roughness: 0.72 }),
  trimWhite: new THREE.MeshStandardMaterial({ color: "#f8fafc", roughness: 0.65 }),
  roofSlate: new THREE.MeshStandardMaterial({ color: "#451a03", roughness: 0.72 }),
  floorWood: new THREE.MeshStandardMaterial({ color: "#d6b88d", roughness: 0.9 }),
  hay: new THREE.MeshStandardMaterial({ color: "#eab308", roughness: 0.92 }),
  basket: new THREE.MeshStandardMaterial({ color: "#ca8a04", roughness: 0.82 }),
  cup: new THREE.MeshStandardMaterial({ color: "#fef9c3", roughness: 0.4 }),
  metal: new THREE.MeshStandardMaterial({
    color: "#cbd5e1",
    metalness: 0.55,
    roughness: 0.3,
  }),
  crate: new THREE.MeshStandardMaterial({ color: "#a16207", roughness: 0.84 }),
  lemon: new THREE.MeshStandardMaterial({ color: "#ffe600", roughness: 0.35 }),
  counterBody: new THREE.MeshStandardMaterial({ color: "#2563eb", roughness: 0.55 }),
  counterTop: new THREE.MeshStandardMaterial({ color: "#fb923c", roughness: 0.5 }),
  goldEmblem: new THREE.MeshStandardMaterial({
    color: "#fde047",
    emissive: "#f59e0b",
    emissiveIntensity: 0.38,
    metalness: 0.45,
    roughness: 0.25,
  }),
};

interface TransformSpec {
  pos: [number, number, number];
  rot?: [number, number, number];
  scale?: [number, number, number];
}

function buildBarnInstances(): {
  planks: TransformSpec[];
  rafters: TransformSpec[];
  baskets: TransformSpec[];
  cups: TransformSpec[];
  toolHandles: TransformSpec[];
  toolHeads: TransformSpec[];
  crates: TransformSpec[];
  crateLemons: TransformSpec[];
} {
  const planks: TransformSpec[] = [];
  // Exterior vertical wood plank accents on left & right walls
  for (let z = -4.1; z <= 4.1; z += 0.68) {
    planks.push({ pos: [-5.62, 2.15, z] });
    planks.push({ pos: [5.62, 2.15, z] });
  }
  // Back wall vertical planks
  for (let x = -5.1; x <= 5.1; x += 0.68) {
    planks.push({ pos: [x, 2.15, -4.55], rot: [0, Math.PI / 2, 0] });
  }

  // Interior roof rafters / trusses along barn length (clearly visible from inside)
  const rafters: TransformSpec[] = [];
  for (let z = -3.8; z <= 3.8; z += 1.52) {
    // Left pitched rafter
    rafters.push({
      pos: [-2.85, 5.45, z],
      rot: [0, Math.PI / 2, 0.44],
    });
    // Right pitched rafter
    rafters.push({
      pos: [2.85, 5.45, z],
      rot: [0, Math.PI / 2, -0.44],
    });
  }

  // Visual-only hanging wicker baskets mounted neatly on left & right interior walls
  const baskets: TransformSpec[] = [];
  for (let i = 0; i < 5; i++) {
    const z = -2.8 + i * 1.45;
    baskets.push({ pos: [-5.15, 2.95, z], rot: [0, 0, -0.35] });
    baskets.push({ pos: [5.15, 2.95, z], rot: [0, 0, 0.35] });
  }

  // Visual-only stacked cups arranged neatly on right interior wall shelves
  const cups: TransformSpec[] = [];
  for (let row = 0; row < 2; row++) {
    const shelfY = row === 0 ? 1.82 : 2.38;
    for (let i = 0; i < 9; i++) {
      const z = -3.1 + i * 0.72;
      cups.push({ pos: [5.15, shelfY, z] });
      cups.push({ pos: [5.15, shelfY + 0.14, z] });
    }
  }

  // Visual-only hanging scoops & prep tools mounted along left & back pegboards
  const toolHandles: TransformSpec[] = [];
  const toolHeads: TransformSpec[] = [];
  for (let i = 0; i < 7; i++) {
    const z = -3.0 + i * 0.96;
    toolHandles.push({ pos: [-5.2, 2.05, z] });
    toolHeads.push({ pos: [-5.18, 2.35, z] });
  }
  for (let i = 0; i < 5; i++) {
    const x = -3.2 + i * 1.6;
    toolHandles.push({ pos: [x, 2.65, -4.18], rot: [0, Math.PI / 2, 0] });
    toolHeads.push({ pos: [x, 2.95, -4.16], rot: [0, Math.PI / 2, 0] });
  }

  // Visual-only wooden lemon crates lined neatly along lower walls + instanced lemons inside
  const crates: TransformSpec[] = [];
  const crateLemons: TransformSpec[] = [];
  const cratePositions: Array<[number, number, number, number]> = [
    [-4.85, 0.34, -3.2, Math.PI / 2],
    [-4.85, 0.34, -1.9, Math.PI / 2],
    [-4.85, 0.34, -0.6, Math.PI / 2],
    [-4.85, 0.34, 0.7, Math.PI / 2],
    [-4.85, 0.92, -2.55, Math.PI / 2],
    [4.85, 0.34, -3.2, Math.PI / 2],
    [4.85, 0.34, -1.9, Math.PI / 2],
    [4.85, 0.34, -0.6, Math.PI / 2],
    [4.85, 0.34, 0.7, Math.PI / 2],
    [4.85, 0.92, -1.25, Math.PI / 2],
  ];

  for (const [cx, cy, cz, ry] of cratePositions) {
    crates.push({ pos: [cx, cy, cz], rot: [0, ry, 0] });
    for (let lx = -1; lx <= 1; lx++) {
      for (let lz = -1; lz <= 0; lz++) {
        crateLemons.push({
          pos: [cx + lz * 0.16 + 0.08, cy + 0.32, cz + lx * 0.22],
          scale: [1.2, 0.9, 0.9],
        });
      }
    }
  }

  return {
    planks,
    rafters,
    baskets,
    cups,
    toolHandles,
    toolHeads,
    crates,
    crateLemons,
  };
}

function StaticInstancedGroup({
  geometry,
  material,
  specs,
  castShadow = false,
}: {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  specs: TransformSpec[];
  castShadow?: boolean;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < specs.length; i++) {
      const s = specs[i];
      dummy.position.set(s.pos[0], s.pos[1], s.pos[2]);
      if (s.rot) {
        dummy.rotation.set(s.rot[0], s.rot[1], s.rot[2]);
      } else {
        dummy.rotation.set(0, 0, 0);
      }
      if (s.scale) {
        dummy.scale.set(s.scale[0], s.scale[1], s.scale[2]);
      } else {
        dummy.scale.set(1, 1, 1);
      }
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }, [specs]);

  return (
    <instancedMesh
      ref={ref}
      args={[geometry, material, specs.length]}
      castShadow={castShadow}
      receiveShadow
    />
  );
}

export function ShopBarnWarehouse({ highlighted }: { highlighted: boolean }) {
  const emblemRef = useRef<THREE.Group>(null);
  const instances = useMemo(() => buildBarnInstances(), []);

  useFrame(({ clock }) => {
    if (emblemRef.current) {
      const t = clock.getElapsedTime();
      emblemRef.current.rotation.y = t * 1.15;
      emblemRef.current.position.y = 2.75 + Math.sin(t * 2.4) * 0.09;
    }
  });

  return (
    <group position={[SHOP_BARN_CENTER.x, 0, SHOP_BARN_CENTER.z]}>
      {/* Sturdy wooden barn foundation floor */}
      <mesh position={[0, 0.05, 0]} receiveShadow>
        <boxGeometry args={[12.2, 0.1, 10.2]} />
        <meshStandardMaterial color="#b5946b" roughness={0.92} />
      </mesh>
      <mesh position={[0, 0.11, 0]} material={BARN_MAT.floorWood} receiveShadow>
        <boxGeometry args={[11.2, 0.04, 9.0]} />
      </mesh>

      {/* === MAIN WOODEN BARN WALLS (Wide 4.4m Open Doorway on +Z Front) === */}
      {/* Back Wall */}
      <mesh position={[0, 2.15, -4.4]} material={BARN_MAT.wallRed} castShadow receiveShadow>
        <boxGeometry args={[11.2, 4.2, 0.28]} />
      </mesh>
      {/* Left Wall */}
      <mesh position={[-5.48, 2.15, 0]} material={BARN_MAT.wallRed} castShadow receiveShadow>
        <boxGeometry args={[0.28, 4.2, 9.0]} />
      </mesh>
      {/* Right Wall */}
      <mesh position={[5.48, 2.15, 0]} material={BARN_MAT.wallRed} castShadow receiveShadow>
        <boxGeometry args={[0.28, 4.2, 9.0]} />
      </mesh>
      {/* Front-Left Wall Wing */}
      <mesh position={[-3.85, 2.15, 4.4]} material={BARN_MAT.wallRed} castShadow receiveShadow>
        <boxGeometry args={[3.5, 4.2, 0.28]} />
      </mesh>
      {/* Front-Right Wall Wing */}
      <mesh position={[3.85, 2.15, 4.4]} material={BARN_MAT.wallRed} castShadow receiveShadow>
        <boxGeometry args={[3.5, 4.2, 0.28]} />
      </mesh>
      {/* Doorway Header Beam */}
      <mesh position={[0, 4.02, 4.4]} material={BARN_MAT.trimWhite} castShadow>
        <boxGeometry args={[4.6, 0.36, 0.38]} />
      </mesh>

      {/* White Corner Trim Posts & Doorway Posts */}
      {[
        [-5.55, -4.45],
        [5.55, -4.45],
        [-5.55, 4.45],
        [5.55, 4.45],
        [-2.2, 4.45],
        [2.2, 4.45],
      ].map(([px, pz], idx) => (
        <mesh key={idx} position={[px, 2.15, pz]} material={BARN_MAT.trimWhite} castShadow>
          <boxGeometry args={[0.26, 4.26, 0.26]} />
        </mesh>
      ))}

      {/* Swung-Open Double Barn Doors with Classic White X-Bracing */}
      {[-1, 1].map((side) => (
        <group
          key={`door-${side}`}
          position={[side * 2.25, 1.95, 4.52]}
          rotation={[0, side * -1.18, 0]}
        >
          <mesh position={[side * -1.02, 0, 0]} material={BARN_MAT.wallRed} castShadow>
            <boxGeometry args={[2.0, 3.7, 0.14]} />
          </mesh>
          <mesh position={[side * -1.02, 1.75, 0.08]} material={BARN_MAT.trimWhite}>
            <boxGeometry args={[2.04, 0.18, 0.05]} />
          </mesh>
          <mesh position={[side * -1.02, -1.75, 0.08]} material={BARN_MAT.trimWhite}>
            <boxGeometry args={[2.04, 0.18, 0.05]} />
          </mesh>
          <mesh
            position={[side * -1.02, 0, 0.08]}
            rotation={[0, 0, 0.56]}
            material={BARN_MAT.trimWhite}
          >
            <boxGeometry args={[0.16, 3.85, 0.05]} />
          </mesh>
          <mesh
            position={[side * -1.02, 0, 0.08]}
            rotation={[0, 0, -0.56]}
            material={BARN_MAT.trimWhite}
          >
            <boxGeometry args={[0.16, 3.85, 0.05]} />
          </mesh>
        </group>
      ))}

      {/* === PITCHED GABLE BARN ROOF + FRONT/BACK GABLES + LOFT WINDOW === */}
      {/* Left Roof Slope */}
      <mesh
        position={[-3.05, 5.55, 0]}
        rotation={[0, 0, 0.44]}
        material={BARN_MAT.roofSlate}
        castShadow
        receiveShadow
      >
        <boxGeometry args={[6.8, 0.22, 10.2]} />
      </mesh>
      {/* Right Roof Slope */}
      <mesh
        position={[3.05, 5.55, 0]}
        rotation={[0, 0, -0.44]}
        material={BARN_MAT.roofSlate}
        castShadow
        receiveShadow
      >
        <boxGeometry args={[6.8, 0.22, 10.2]} />
      </mesh>
      {/* Roof Ridge Cap */}
      <mesh position={[0, 6.95, 0]} material={BARN_MAT.trimWhite} castShadow>
        <boxGeometry args={[0.42, 0.28, 10.35]} />
      </mesh>

      {/* Front & Back Triangular Gable End Walls */}
      {[-4.4, 4.4].map((gz) => (
        <group key={`gable-${gz}`} position={[0, 4.25, gz]}>
          <mesh position={[0, 0.55, 0]} material={BARN_MAT.wallRed} castShadow>
            <boxGeometry args={[9.2, 1.1, 0.26]} />
          </mesh>
          <mesh position={[0, 1.5, 0]} material={BARN_MAT.wallRed} castShadow>
            <boxGeometry args={[5.4, 0.95, 0.26]} />
          </mesh>
          <mesh position={[0, 2.2, 0]} material={BARN_MAT.wallRed} castShadow>
            <boxGeometry args={[2.2, 0.65, 0.26]} />
          </mesh>
        </group>
      ))}

      {/* Hay Loft Window on Front Gable */}
      <group position={[0, 5.25, 4.56]}>
        <mesh material={BARN_MAT.trimWhite}>
          <boxGeometry args={[1.6, 1.35, 0.14]} />
        </mesh>
        <mesh position={[0, 0, 0.04]} material={BARN_MAT.woodDark}>
          <boxGeometry args={[1.25, 1.0, 0.12]} />
        </mesh>
        {/* Hay bale peeking out of loft */}
        <mesh position={[0, -0.18, 0.12]} material={BARN_MAT.hay}>
          <boxGeometry args={[0.92, 0.56, 0.45]} />
        </mesh>
      </group>

      {/* Interior Horizontal Cross-Beams (عوارض سقف واضحة) */}
      {[-3.2, -1.0, 1.2, 3.4].map((bz) => (
        <mesh key={`beam-${bz}`} position={[0, 4.18, bz]} material={BARN_MAT.woodDark}>
          <boxGeometry args={[10.8, 0.24, 0.24]} />
        </mesh>
      ))}

      {/* Interior Wall Shelves & Tool Pegboard Rails (Left, Right, Back) */}
      {/* Right wall cup shelves */}
      <mesh position={[5.15, 1.68, 0]} material={BARN_MAT.woodShelf}>
        <boxGeometry args={[0.42, 0.08, 7.6]} />
      </mesh>
      <mesh position={[5.15, 2.24, 0]} material={BARN_MAT.woodShelf}>
        <boxGeometry args={[0.42, 0.08, 7.6]} />
      </mesh>
      {/* Left wall tool rack board */}
      <mesh position={[-5.28, 2.15, 0]} material={BARN_MAT.woodWarm}>
        <boxGeometry args={[0.08, 1.25, 7.4]} />
      </mesh>
      {/* Left & right upper basket peg rails */}
      <mesh position={[-5.28, 3.15, 0]} material={BARN_MAT.woodDark}>
        <boxGeometry args={[0.12, 0.14, 7.6]} />
      </mesh>
      <mesh position={[5.28, 3.15, 0]} material={BARN_MAT.woodDark}>
        <boxGeometry args={[0.12, 0.14, 7.6]} />
      </mesh>
      {/* Back wall tool rack board */}
      <mesh position={[0, 2.8, -4.22]} material={BARN_MAT.woodWarm}>
        <boxGeometry args={[8.4, 1.1, 0.08]} />
      </mesh>

      {/* Cozy Corner Hay Bales (Cow-Barn Farm Atmosphere) */}
      <mesh position={[-4.5, 0.46, 3.25]} material={BARN_MAT.hay} castShadow receiveShadow>
        <boxGeometry args={[1.3, 0.72, 0.85]} />
      </mesh>
      <mesh position={[4.5, 0.46, 3.25]} material={BARN_MAT.hay} castShadow receiveShadow>
        <boxGeometry args={[1.3, 0.72, 0.85]} />
      </mesh>

      {/* === HIGH-PERFORMANCE INSTANCED PLANKS, RAFTERS & VISUAL-ONLY WALL PROPS === */}
      <StaticInstancedGroup
        geometry={BARN_GEO.plank}
        material={BARN_MAT.wallPlank}
        specs={instances.planks}
      />
      <StaticInstancedGroup
        geometry={BARN_GEO.rafter}
        material={BARN_MAT.woodDark}
        specs={instances.rafters}
      />
      <StaticInstancedGroup
        geometry={BARN_GEO.basket}
        material={BARN_MAT.basket}
        specs={instances.baskets}
      />
      <StaticInstancedGroup
        geometry={BARN_GEO.cup}
        material={BARN_MAT.cup}
        specs={instances.cups}
      />
      <StaticInstancedGroup
        geometry={BARN_GEO.toolHandle}
        material={BARN_MAT.woodDark}
        specs={instances.toolHandles}
      />
      <StaticInstancedGroup
        geometry={BARN_GEO.toolHead}
        material={BARN_MAT.metal}
        specs={instances.toolHeads}
      />
      <StaticInstancedGroup
        geometry={BARN_GEO.crate}
        material={BARN_MAT.crate}
        specs={instances.crates}
      />
      <StaticInstancedGroup
        geometry={BARN_GEO.lemon}
        material={BARN_MAT.lemon}
        specs={instances.crateLemons}
      />

      {/* === INTERIOR SHOP WAREHOUSE COUNTER (Interaction Point for Shop Modal) === */}
      <group position={[0, 0.12, -1.5]}>
        <mesh position={[0, 0.52, 0]} castShadow receiveShadow>
          <boxGeometry args={[3.9, 1.04, 1.25]} />
          <meshStandardMaterial
            color="#2563eb"
            emissive={highlighted ? "#3b82f6" : "#000000"}
            emissiveIntensity={highlighted ? 0.38 : 0}
            roughness={0.55}
          />
        </mesh>
        <mesh position={[0, 1.08, 0]} material={BARN_MAT.counterTop} castShadow receiveShadow>
          <boxGeometry args={[4.12, 0.12, 1.42]} />
        </mesh>

        {/* Rotating golden shop coin emblem above warehouse counter */}
        <group ref={emblemRef} position={[0, 2.75, 0]}>
          <mesh rotation={[Math.PI / 2, 0, 0]} material={BARN_MAT.goldEmblem} castShadow>
            <cylinderGeometry args={[0.42, 0.42, 0.12, 18]} />
          </mesh>
        </group>

        {highlighted && (
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.04, 0.9]}>
            <ringGeometry args={[1.55, 1.8, 32]} />
            <meshBasicMaterial color="#38bdf8" />
          </mesh>
        )}
      </group>
    </group>
  );
}
