"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import {
  CUP_JUICE_COST_ML,
  INITIAL_LEMON_PILE,
} from "@/lib/shopCatalog";
import { STATION_POSITIONS } from "@/lib/worldLayout";
import type { PrepStationState, ShopItemId, StationId } from "@/types/game";

interface LemonadeKioskProps {
  lemonPileCount: number;
  pickBurstNonce: number;
  pickBurstCount: number;
  prep: PrepStationState;
  maxPitcherMl: number;
  kioskLevel: number;
  ownedUpgrades: ShopItemId[];
  highlightedStation: StationId | null;
  chopAnimNonce: number;
}

interface LemonSlot {
  pos: [number, number, number];
  rot: [number, number, number];
  scale: number;
}

// Deterministic towering 100K-lemon pyramidal shell (~2,200 instanced lemons with LOD)
// Ordered strictly bottom-to-top so decreasing lemonPileCount lowers the mountain smoothly
function buildLemonMountainSlots(): LemonSlot[] {
  const slots: LemonSlot[] = [];
  const totalLayers = 22;
  const baseY = 0.3;
  const peakY = 4.35;
  const baseRadius = 2.28;

  let idx = 0;
  for (let l = 0; l < totalLayers; l++) {
    const t = l / (totalLayers - 1); // 0 at base, 1 at peak
    const y = baseY + t * (peakY - baseY);
    const outerRadius = baseRadius * (1 - t * 0.94);

    if (l === totalLayers - 1) {
      slots.push({
        pos: [0, peakY + 0.08, 0],
        rot: [0.25, 0.6, 0.15],
        scale: 1.15,
      });
      idx++;
      continue;
    }

    // Outer lush shell ring + one inner backing ring on lower layers for rock-solid fullness
    const rings = outerRadius > 1.15 ? [outerRadius, outerRadius - 0.34] : [outerRadius];
    for (const r of rings) {
      const circumference = 2 * Math.PI * r;
      const ringCount = Math.max(5, Math.round(circumference / 0.25));
      const angleOffset = l * 0.52 + r * 0.85;
      for (let i = 0; i < ringCount; i++) {
        const angle = angleOffset + (i / ringCount) * Math.PI * 2;
        const radialJitter = Math.sin(idx * 12.9898) * 0.045;
        const yJitter = Math.cos(idx * 78.233) * 0.035;
        const rr = Math.max(0.08, r + radialJitter);
        slots.push({
          pos: [Math.cos(angle) * rr, y + yJitter, Math.sin(angle) * rr],
          rot: [
            ((idx * 37) % 100) * 0.031,
            ((idx * 53) % 100) * 0.062,
            ((idx * 19) % 100) * 0.025,
          ],
          scale: 0.9 + ((idx * 29) % 22) * 0.01,
        });
        idx++;
      }
    }
  }
  return slots;
}

const LEMON_MOUNTAIN_SLOTS = buildLemonMountainSlots();
const LEMON_MOUNTAIN_INSTANCES = LEMON_MOUNTAIN_SLOTS.length;
const FALLING_POOL_SIZE = 48;

interface FallingLemonParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  age: number;
  maxAge: number;
}

function createFallingPool(): FallingLemonParticle[] {
  return Array.from({ length: FALLING_POOL_SIZE }, () => ({
    active: false,
    x: 0,
    y: -10,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    rx: 0,
    ry: 0,
    rz: 0,
    age: 0,
    maxAge: 1.8,
  }));
}

function LemonPile({
  count,
  pickBurstNonce,
  pickBurstCount,
  highlighted,
}: {
  count: number;
  pickBurstNonce: number;
  pickBurstCount: number;
  highlighted: boolean;
}) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const poolMeshRef = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const lodTierRef = useRef<0 | 1 | 2>(0);
  const lastVisibleRef = useRef<number>(-1);
  const lastLodRef = useRef<number>(-1);
  const lastPoolCountRef = useRef<number>(0);
  const poolRef = useRef<FallingLemonParticle[]>(createFallingPool());
  const poolCursorRef = useRef<number>(0);
  const lastBurstRef = useRef<number>(pickBurstNonce);
  const fillRatio = Math.max(0, Math.min(1, count / INITIAL_LEMON_PILE));

  // Spawn falling/rolling lemons from the current mountain slope into the 48-lemon physics pool
  useEffect(() => {
    if (pickBurstNonce === lastBurstRef.current) return;
    lastBurstRef.current = pickBurstNonce;

    const pool = poolRef.current;
    const spawnAmount = Math.min(12, Math.max(5, Math.ceil(pickBurstCount * 1.5)));
    const topHeight = Math.max(0.55, 0.35 + fillRatio * 3.85);
    const slopeRadius = Math.max(0.35, 0.45 + (1 - fillRatio * 0.45) * 1.35);

    for (let i = 0; i < spawnAmount; i++) {
      const idx = poolCursorRef.current % FALLING_POOL_SIZE;
      poolCursorRef.current++;
      const p = pool[idx];
      if (!p) continue;

      // Prefer front/side angles facing the player along +Z so falling lemons are clearly visible
      const spreadAngle =
        Math.PI * 0.5 + (Math.random() - 0.5) * Math.PI * 1.45;
      const startR = slopeRadius * (0.55 + Math.random() * 0.55);
      const outSpeed = 1.45 + Math.random() * 2.15;

      p.active = true;
      p.x = Math.cos(spreadAngle) * startR;
      p.y = topHeight * (0.55 + Math.random() * 0.45);
      p.z = Math.sin(spreadAngle) * startR;
      p.vx = Math.cos(spreadAngle) * outSpeed;
      p.vy = 1.2 + Math.random() * 2.1;
      p.vz = Math.sin(spreadAngle) * outSpeed;
      p.rx = Math.random() * Math.PI;
      p.ry = Math.random() * Math.PI;
      p.rz = Math.random() * Math.PI;
      p.age = 0;
      p.maxAge = 1.45 + Math.random() * 0.75;
    }
  }, [pickBurstNonce, pickBurstCount, fillRatio]);

  // Distance-based LOD + pooled falling/rolling physics tick (zero allocations, zero setState)
  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);

    // 1. Distance-based LOD with hysteresis to prevent rapid threshold flipping
    const camPos = state.camera.position;
    const dx = camPos.x - STATION_POSITIONS.lemonPile.x;
    const dy = camPos.y - STATION_POSITIONS.lemonPile.y;
    const dz = camPos.z - STATION_POSITIONS.lemonPile.z;
    const distSq = dx * dx + dy * dy + dz * dz;

    let nextLod = lodTierRef.current;
    if (nextLod === 0) {
      if (distSq > 16.5 * 16.5) nextLod = 1;
    } else if (nextLod === 1) {
      if (distSq < 13.5 * 13.5) nextLod = 0;
      else if (distSq > 27.5 * 27.5) nextLod = 2;
    } else {
      if (distSq < 24.5 * 24.5) nextLod = 1;
    }
    lodTierRef.current = nextLod;

    const visibleFull =
      count <= 0
        ? 0
        : Math.max(1, Math.round(fillRatio * LEMON_MOUNTAIN_INSTANCES));

    if (
      meshRef.current &&
      (visibleFull !== lastVisibleRef.current || nextLod !== lastLodRef.current)
    ) {
      lastVisibleRef.current = visibleFull;
      lastLodRef.current = nextLod;
      const mesh = meshRef.current;
      const stride = nextLod === 0 ? 1 : nextLod === 1 ? 2 : 4;
      const lodScaleBoost = nextLod === 0 ? 1 : nextLod === 1 ? 1.22 : 1.45;
      let written = 0;

      for (let i = 0; i < visibleFull; i += stride) {
        const slot = LEMON_MOUNTAIN_SLOTS[i];
        if (!slot) continue;
        dummy.position.set(slot.pos[0], slot.pos[1], slot.pos[2]);
        dummy.rotation.set(slot.rot[0], slot.rot[1], slot.rot[2]);
        dummy.scale.set(
          1.28 * slot.scale * lodScaleBoost,
          0.92 * slot.scale * lodScaleBoost,
          0.92 * slot.scale * lodScaleBoost
        );
        dummy.updateMatrix();
        mesh.setMatrixAt(written, dummy.matrix);
        written++;
      }
      mesh.count = written;
      mesh.instanceMatrix.needsUpdate = true;
    }

    // 2. Step pooled falling & rolling lemons with gravity, bounce, and recycling
    const poolMesh = poolMeshRef.current;
    if (poolMesh) {
      const pool = poolRef.current;
      let activeWritten = 0;

      for (let i = 0; i < FALLING_POOL_SIZE; i++) {
        const p = pool[i];
        if (!p || !p.active) continue;

        p.age += dt;
        if (p.age >= p.maxAge) {
          p.active = false;
          continue;
        }

        // Gravity & movement
        p.vy -= 12.5 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;

        // Ground bounce & rolling friction
        const groundY = 0.17;
        if (p.y < groundY) {
          p.y = groundY;
          if (Math.abs(p.vy) > 0.65) {
            p.vy = -p.vy * 0.42;
            p.vx *= 0.86;
            p.vz *= 0.86;
          } else {
            p.vy = 0;
            const drag = Math.pow(0.22, dt);
            p.vx *= drag;
            p.vz *= drag;
          }
        }

        // Rolling spin proportional to velocity
        p.rx += p.vz * dt * 4.5;
        p.rz -= p.vx * dt * 4.5;
        p.ry += dt * 1.4;

        // Smooth scale-out during final 25% of lifetime before recycling
        const fadeStart = p.maxAge * 0.75;
        const fadeFactor =
          p.age > fadeStart
            ? Math.max(0.01, 1 - (p.age - fadeStart) / (p.maxAge - fadeStart))
            : 1;

        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.set(p.rx, p.ry, p.rz);
        dummy.scale.set(1.25 * fadeFactor, 0.92 * fadeFactor, 0.92 * fadeFactor);
        dummy.updateMatrix();
        poolMesh.setMatrixAt(activeWritten, dummy.matrix);
        activeWritten++;
      }

      if (activeWritten > 0 || lastPoolCountRef.current > 0) {
        poolMesh.count = activeWritten;
        poolMesh.instanceMatrix.needsUpdate = true;
        lastPoolCountRef.current = activeWritten;
      }
    }
  });

  const coreHeight = Math.max(0.05, 4.0 * fillRatio);
  const coreRadius = Math.max(0.1, 2.12 * Math.sqrt(fillRatio));

  return (
    <group
      position={[
        STATION_POSITIONS.lemonPile.x,
        0,
        STATION_POSITIONS.lemonPile.z,
      ]}
    >
      {/* Sturdy wooden retaining base for the 100K lemon mountain */}
      <mesh position={[0, 0.14, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[2.46, 2.58, 0.28, 16]} />
        <meshStandardMaterial color="#b45309" roughness={0.8} />
      </mesh>
      <mesh position={[0, 0.3, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <torusGeometry args={[2.4, 0.12, 8, 28]} />
        <meshStandardMaterial color="#d97706" roughness={0.75} />
      </mesh>

      {/* Inner yellow pyramidal core that scales down smoothly with count */}
      {fillRatio > 0.005 && (
        <mesh position={[0, 0.2 + coreHeight / 2, 0]} castShadow receiveShadow>
          <coneGeometry args={[coreRadius, coreHeight, 16]} />
          <meshStandardMaterial
            color="#facc15"
            emissive={highlighted ? "#eab308" : "#000000"}
            emissiveIntensity={highlighted ? 0.25 : 0}
            roughness={0.5}
          />
        </mesh>
      )}

      {/* High-performance InstancedMesh shell (2,200 lemons with distance LOD; shadow cast by core cone) */}
      <instancedMesh
        ref={meshRef}
        args={[undefined, undefined, LEMON_MOUNTAIN_INSTANCES]}
        frustumCulled={false}
      >
        <sphereGeometry args={[0.145, 7, 6]} />
        <meshStandardMaterial
          color="#ffe600"
          emissive={highlighted ? "#facc15" : "#000000"}
          emissiveIntensity={highlighted ? 0.35 : 0}
          roughness={0.32}
        />
      </instancedMesh>

      {/* Pooled Falling & Rolling Lemons (48 instances, recycled cleanly) */}
      <instancedMesh
        ref={poolMeshRef}
        args={[undefined, undefined, FALLING_POOL_SIZE]}
        count={0}
        frustumCulled={false}
      >
        <sphereGeometry args={[0.145, 8, 7]} />
        <meshStandardMaterial
          color="#fff024"
          emissive="#facc15"
          emissiveIntensity={0.22}
          roughness={0.28}
        />
      </instancedMesh>

      {/* Highlight ring around the lemon mountain base when aimed at */}
      {highlighted && count > 0 && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]}>
          <ringGeometry args={[2.62, 2.9, 36]} />
          <meshBasicMaterial color="#fde047" />
        </mesh>
      )}
    </group>
  );
}

function HelperWorkerNPC({
  position,
  shirtColor = "#ef4444",
  capColor = "#ef4444",
  phaseOffset = 0,
}: {
  position: [number, number, number];
  shirtColor?: string;
  capColor?: string;
  phaseOffset?: number;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const armRef = useRef<THREE.Mesh>(null);

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime() + phaseOffset;
    if (groupRef.current) {
      groupRef.current.position.y = Math.abs(Math.sin(t * 4)) * 0.08;
      groupRef.current.rotation.y = Math.sin(t * 1.4) * 0.35;
    }
    if (armRef.current) {
      armRef.current.rotation.x = -0.6 + Math.sin(t * 6) * 0.45;
    }
  });

  return (
    <group ref={groupRef} position={position}>
      {/* Legs */}
      <mesh position={[-0.14, 0.38, 0]} castShadow>
        <capsuleGeometry args={[0.1, 0.45, 6, 8]} />
        <meshStandardMaterial color="#1d4ed8" roughness={0.7} />
      </mesh>
      <mesh position={[0.14, 0.38, 0]} castShadow>
        <capsuleGeometry args={[0.1, 0.45, 6, 8]} />
        <meshStandardMaterial color="#1d4ed8" roughness={0.7} />
      </mesh>
      {/* Torso with bright yellow apron */}
      <mesh position={[0, 1.02, 0]} castShadow>
        <boxGeometry args={[0.52, 0.68, 0.34]} />
        <meshStandardMaterial color={shirtColor} roughness={0.6} />
      </mesh>
      <mesh position={[0, 0.96, 0.18]}>
        <boxGeometry args={[0.42, 0.54, 0.04]} />
        <meshStandardMaterial color="#fde047" roughness={0.6} />
      </mesh>
      {/* Animated right arm */}
      <mesh ref={armRef} position={[0.36, 1.05, 0.14]} castShadow>
        <capsuleGeometry args={[0.09, 0.4, 6, 8]} />
        <meshStandardMaterial color="#fdba74" roughness={0.6} />
      </mesh>
      <mesh position={[-0.36, 1.0, 0.06]} castShadow>
        <capsuleGeometry args={[0.09, 0.4, 6, 8]} />
        <meshStandardMaterial color="#fdba74" roughness={0.6} />
      </mesh>
      {/* Head */}
      <mesh position={[0, 1.6, 0]} castShadow>
        <sphereGeometry args={[0.25, 14, 14]} />
        <meshStandardMaterial color="#fed7aa" roughness={0.6} />
      </mesh>
      {/* Worker cap */}
      <mesh position={[0, 1.82, 0]} castShadow>
        <cylinderGeometry args={[0.24, 0.26, 0.18, 12]} />
        <meshStandardMaterial color={capColor} roughness={0.5} />
      </mesh>
      <mesh position={[0, 1.76, 0.16]}>
        <boxGeometry args={[0.36, 0.05, 0.24]} />
        <meshStandardMaterial color="#ffffff" roughness={0.5} />
      </mesh>
    </group>
  );
}

function ShopCornerStall({ highlighted }: { highlighted: boolean }) {
  const emblemRef = useRef<THREE.Group>(null);

  useFrame(({ clock }) => {
    if (emblemRef.current) {
      const t = clock.getElapsedTime();
      emblemRef.current.rotation.y = t * 1.2;
      emblemRef.current.position.y = 2.95 + Math.sin(t * 2.5) * 0.1;
    }
  });

  const stripes = [-0.9, -0.45, 0, 0.45, 0.9];

  return (
    <group
      position={[STATION_POSITIONS.shopCorner.x, 0, STATION_POSITIONS.shopCorner.z]}
    >
      {/* Counter base */}
      <mesh position={[0, 0.52, 0]} castShadow receiveShadow>
        <boxGeometry args={[2.3, 1.04, 1.45]} />
        <meshStandardMaterial
          color="#2563eb"
          emissive={highlighted ? "#3b82f6" : "#000000"}
          emissiveIntensity={highlighted ? 0.32 : 0}
          roughness={0.55}
        />
      </mesh>
      {/* Bright orange countertop */}
      <mesh position={[0, 1.08, 0]} castShadow receiveShadow>
        <boxGeometry args={[2.46, 0.12, 1.62]} />
        <meshStandardMaterial color="#fb923c" roughness={0.5} />
      </mesh>
      {/* Support pillars */}
      {[
        [-1.02, -0.58],
        [1.02, -0.58],
        [-1.02, 0.58],
        [1.02, 0.58],
      ].map(([px, pz], idx) => (
        <mesh key={idx} position={[px, 1.82, pz]} castShadow>
          <boxGeometry args={[0.14, 1.48, 0.14]} />
          <meshStandardMaterial color="#f8fafc" roughness={0.5} />
        </mesh>
      ))}
      {/* Blue & Orange Striped Shop Awning */}
      <group position={[0, 2.58, 0.08]} rotation={[0.2, 0, 0]}>
        {stripes.map((sx, idx) => (
          <mesh key={sx} position={[sx, 0, 0]} castShadow>
            <boxGeometry args={[0.45, 0.12, 1.95]} />
            <meshStandardMaterial
              color={idx % 2 === 0 ? "#2563eb" : "#f97316"}
              roughness={0.5}
            />
          </mesh>
        ))}
      </group>
      {/* Decorative display items on the shop counter */}
      {/* Mini Scoop */}
      <mesh position={[-0.72, 1.24, 0.1]} rotation={[0.2, 0.4, 0.4]} castShadow>
        <cylinderGeometry args={[0.04, 0.04, 0.42, 8]} />
        <meshStandardMaterial color="#f59e0b" roughness={0.4} />
      </mesh>
      {/* Mini Electric Juicer */}
      <mesh position={[0, 1.32, 0.05]} castShadow>
        <cylinderGeometry args={[0.2, 0.24, 0.38, 12]} />
        <meshStandardMaterial color="#38bdf8" roughness={0.35} />
      </mesh>
      {/* Mini Golden Coin Trophy */}
      <mesh position={[0.72, 1.34, 0.1]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <cylinderGeometry args={[0.2, 0.2, 0.07, 16]} />
        <meshStandardMaterial
          color="#facc15"
          emissive="#eab308"
          emissiveIntensity={0.25}
          metalness={0.4}
          roughness={0.3}
        />
      </mesh>
      {/* Rotating floating gold coin emblem over Shop Corner */}
      <group ref={emblemRef} position={[0, 2.95, 0]}>
        <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
          <cylinderGeometry args={[0.36, 0.36, 0.12, 18]} />
          <meshStandardMaterial
            color="#fde047"
            emissive="#f59e0b"
            emissiveIntensity={0.35}
            metalness={0.45}
            roughness={0.25}
          />
        </mesh>
      </group>

      {highlighted && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]}>
          <ringGeometry args={[1.45, 1.65, 32]} />
          <meshBasicMaterial color="#38bdf8" />
        </mesh>
      )}
    </group>
  );
}

export function LemonadeKiosk({
  lemonPileCount,
  pickBurstNonce,
  pickBurstCount,
  prep,
  maxPitcherMl,
  kioskLevel,
  ownedUpgrades,
  highlightedStation,
  chopAnimNonce,
}: LemonadeKioskProps) {
  const knifeRef = useRef<THREE.Group>(null);
  const lastChopRef = useRef<number>(chopAnimNonce);
  const chopTimerRef = useRef<number>(0);
  const electricRotorRef = useRef<THREE.Mesh>(null);
  const crownRef = useRef<THREE.Group>(null);

  const hasUpgradedBoard =
    ownedUpgrades.includes("cutting_board") || ownedUpgrades.includes("fast_knives");
  const hasManualJuicer = ownedUpgrades.includes("manual_juicer");
  const hasElectricJuicer = ownedUpgrades.includes("electric_juicer");
  const hasBlender = ownedUpgrades.includes("ice_mint_blender");
  const hasCupDispenser = ownedUpgrades.includes("auto_cup_dispenser");
  const hasNeonSign = ownedUpgrades.includes("neon_sign");
  const hasLoudspeaker = ownedUpgrades.includes("loudspeaker");
  const hasPrepWorker = ownedUpgrades.includes("worker_prep");
  const hasCashierWorker = ownedUpgrades.includes("worker_cashier");
  const hasGathererWorker = ownedUpgrades.includes("worker_gatherer");

  useEffect(() => {
    if (chopAnimNonce !== lastChopRef.current) {
      lastChopRef.current = chopAnimNonce;
      chopTimerRef.current = 0.24;
    }
  }, [chopAnimNonce]);

  useFrame(({ clock }, delta) => {
    if (knifeRef.current) {
      if (chopTimerRef.current > 0) {
        chopTimerRef.current = Math.max(0, chopTimerRef.current - delta);
        const p = Math.sin((chopTimerRef.current / 0.24) * Math.PI);
        knifeRef.current.position.y = 0.14 + p * 0.22;
        knifeRef.current.rotation.z = -p * 0.65;
      } else {
        knifeRef.current.position.y = 0.06;
        knifeRef.current.rotation.z = 0;
      }
    }
    if (electricRotorRef.current && hasElectricJuicer) {
      electricRotorRef.current.rotation.y += delta * 5.5;
    }
    if (crownRef.current && kioskLevel >= 5) {
      crownRef.current.rotation.y = clock.getElapsedTime() * 1.1;
    }
  });

  // Awning widens with kiosk upgrades (Level 1 -> Level 5)
  const awningWidth = 5.4 + (kioskLevel - 1) * 0.36;
  const counterWidth = 4.75 + (kioskLevel >= 3 ? 0.55 : 0);
  const tabletopWidth = 4.95 + (kioskLevel >= 3 ? 0.65 : 0);
  const pillarColor =
    kioskLevel >= 5 ? "#eab308" : kioskLevel >= 4 ? "#b91c1c" : "#92400e";

  const awningStripes = useMemo(() => {
    const count = kioskLevel >= 4 ? 11 : 9;
    const width = awningWidth / count;
    return Array.from({ length: count }, (_, idx) => ({
      x: -awningWidth / 2 + width / 2 + idx * width,
      width,
      isRed: idx % 2 === 0,
    }));
  }, [awningWidth, kioskLevel]);

  const juiceFillRatio = Math.min(1, prep.pitcherJuiceMl / Math.max(100, maxPitcherMl));
  const readyCupSlots = Math.min(
    4,
    prep.readyCupsOnCounter + Math.floor(prep.pitcherJuiceMl / CUP_JUICE_COST_ML)
  );

  return (
    <group>
      {/* === MAIN LEMONADE KIOSK BOOTH (centered at x:0, z:1.15) === */}
      <group position={[0, 0, 1.15]}>
        {/* Wooden counter body (widens at Level 3+) */}
        <mesh position={[0, 0.48, 0]} castShadow receiveShadow>
          <boxGeometry args={[counterWidth, 0.96, 1.12]} />
          <meshStandardMaterial
            color={kioskLevel >= 5 ? "#fbbf24" : "#f59e0b"}
            roughness={kioskLevel >= 5 ? 0.5 : 0.72}
          />
        </mesh>
        {/* Front decorative wooden planks */}
        {[-0.22, 0.05, 0.32].map((py) => (
          <mesh key={py} position={[0, 0.48 + py, 0.58]} castShadow>
            <boxGeometry args={[counterWidth - 0.15, 0.18, 0.05]} />
            <meshStandardMaterial color="#d97706" roughness={0.78} />
          </mesh>
        ))}
        {/* Clean wooden tabletop prep counter */}
        <mesh position={[0, 1.0, 0]} castShadow receiveShadow>
          <boxGeometry args={[tabletopWidth, 0.1, 1.32]} />
          <meshStandardMaterial color="#fef3c7" roughness={0.55} />
        </mesh>

        {/* Four wooden/upgraded awning support pillars */}
        {[
          [-counterWidth / 2 + 0.12, -0.48],
          [counterWidth / 2 - 0.12, -0.48],
          [-counterWidth / 2 + 0.12, 0.48],
          [counterWidth / 2 - 0.12, 0.48],
        ].map(([px, pz], i) => (
          <mesh key={i} position={[px, 1.85, pz]} castShadow>
            <boxGeometry args={[0.16, 1.75, 0.16]} />
            <meshStandardMaterial
              color={pillarColor}
              metalness={kioskLevel >= 5 ? 0.35 : 0}
              roughness={0.55}
            />
          </mesh>
        ))}

        {/* Red-and-White Striped Slanted Awning (expands with kioskLevel) */}
        <group position={[0, 2.86, 0.16]} rotation={[0.24, 0, 0]}>
          {awningStripes.map((stripe, idx) => (
            <group key={idx} position={[stripe.x, 0, 0]}>
              {/* Main sloped stripe */}
              <mesh castShadow receiveShadow>
                <boxGeometry args={[stripe.width, 0.14, 2.25 + (kioskLevel - 1) * 0.12]} />
                <meshStandardMaterial
                  color={stripe.isRed ? "#ff2a3a" : "#ffffff"}
                  roughness={0.45}
                />
              </mesh>
              {/* Scalloped front valance drop */}
              <mesh
                position={[0, -0.22, 1.08 + (kioskLevel - 1) * 0.06]}
                castShadow
              >
                <cylinderGeometry
                  args={[stripe.width * 0.48, stripe.width * 0.48, 0.1, 12]}
                />
                <meshStandardMaterial
                  color={stripe.isRed ? "#ff2a3a" : "#ffffff"}
                  roughness={0.45}
                />
              </mesh>
              <mesh
                position={[0, -0.14, 1.08 + (kioskLevel - 1) * 0.06]}
                castShadow
              >
                <boxGeometry args={[stripe.width, 0.24, 0.1]} />
                <meshStandardMaterial
                  color={stripe.isRed ? "#ff2a3a" : "#ffffff"}
                  roughness={0.45}
                />
              </mesh>
            </group>
          ))}
        </group>

        {/* LEVEL 2+: Warm glowing string lights along front valance */}
        {kioskLevel >= 2 &&
          [-2.2, -1.65, -1.1, -0.55, 0, 0.55, 1.1, 1.65, 2.2].map((lx) => (
            <mesh key={`bulb-${lx}`} position={[lx, 2.48, 1.24]}>
              <sphereGeometry args={[0.075, 10, 10]} />
              <meshStandardMaterial
                color="#fef08a"
                emissive="#facc15"
                emissiveIntensity={kioskLevel >= 4 ? 1.1 : 0.75}
              />
            </mesh>
          ))}

        {/* LEVEL 3+: Front wooden display crates filled with fresh lemons */}
        {kioskLevel >= 3 &&
          [-1.7, 1.7].map((cx) => (
            <group key={`crate-${cx}`} position={[cx, 0.22, 0.88]}>
              <mesh castShadow receiveShadow>
                <boxGeometry args={[0.92, 0.44, 0.46]} />
                <meshStandardMaterial color="#b45309" roughness={0.8} />
              </mesh>
              {[-0.25, 0, 0.25].map((lx) => (
                <mesh key={lx} position={[lx, 0.26, 0]} scale={[1.2, 0.9, 0.9]} castShadow>
                  <sphereGeometry args={[0.11, 10, 8]} />
                  <meshStandardMaterial color="#ffe600" roughness={0.35} />
                </mesh>
              ))}
            </group>
          ))}

        {/* LEVEL 4+: Decorative side display shelves */}
        {kioskLevel >= 4 &&
          [-counterWidth / 2 - 0.35, counterWidth / 2 + 0.35].map((sx) => (
            <group key={`shelf-${sx}`} position={[sx, 0.6, 0.1]}>
              <mesh castShadow>
                <boxGeometry args={[0.55, 0.1, 0.95]} />
                <meshStandardMaterial color="#fef3c7" roughness={0.5} />
              </mesh>
              <mesh position={[0, 0.16, 0]} castShadow>
                <cylinderGeometry args={[0.1, 0.08, 0.24, 12]} />
                <meshStandardMaterial
                  color="#ffe600"
                  emissive="#facc15"
                  emissiveIntensity={0.25}
                />
              </mesh>
            </group>
          ))}

        {/* LEVEL 5: Royal rotating golden lemon crown atop the kiosk */}
        {kioskLevel >= 5 && (
          <group ref={crownRef} position={[0, 3.65, 0.15]}>
            <mesh castShadow>
              <cylinderGeometry args={[0.52, 0.42, 0.28, 8]} />
              <meshStandardMaterial
                color="#facc15"
                emissive="#eab308"
                emissiveIntensity={0.45}
                metalness={0.5}
                roughness={0.25}
              />
            </mesh>
            <mesh position={[0, 0.32, 0]} scale={[1.25, 0.9, 0.9]}>
              <sphereGeometry args={[0.24, 14, 12]} />
              <meshStandardMaterial
                color="#ffe600"
                emissive="#fde047"
                emissiveIntensity={0.6}
              />
            </mesh>
          </group>
        )}

        {/* MARKETING: Glowing Neon Sign bar above awning */}
        {hasNeonSign && (
          <group position={[0, 3.25, 0.95]}>
            <mesh>
              <boxGeometry args={[2.1, 0.24, 0.12]} />
              <meshStandardMaterial
                color="#facc15"
                emissive="#fde047"
                emissiveIntensity={1.1}
              />
            </mesh>
          </group>
        )}

        {/* MARKETING: Cartoon Loudspeaker on right awning pillar */}
        {hasLoudspeaker && (
          <group position={[counterWidth / 2 - 0.1, 2.55, 0.58]} rotation={[0.15, 0.35, 0]}>
            <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
              <coneGeometry args={[0.22, 0.42, 12]} />
              <meshStandardMaterial color="#ec4899" roughness={0.4} />
            </mesh>
          </group>
        )}

        {/* PREP UPGRADES: Blender & Auto Cup Dispenser decorative props on counter */}
        {hasBlender && (
          <group position={[-0.58, 1.06, -0.22]}>
            <mesh position={[0, 0.08, 0]} castShadow>
              <cylinderGeometry args={[0.14, 0.16, 0.16, 12]} />
              <meshStandardMaterial color="#06b6d4" roughness={0.35} />
            </mesh>
            <mesh position={[0, 0.32, 0]} castShadow>
              <cylinderGeometry args={[0.13, 0.11, 0.34, 14]} />
              <meshStandardMaterial color="#a7f3d0" transparent opacity={0.65} />
            </mesh>
          </group>
        )}

        {hasCupDispenser && (
          <group position={[1.88, 1.06, -0.15]}>
            <mesh position={[0, 0.34, 0]} castShadow>
              <cylinderGeometry args={[0.14, 0.14, 0.68, 14]} />
              <meshStandardMaterial color="#0284c7" roughness={0.35} />
            </mesh>
          </group>
        )}

        {/* Cute 3D Lemon Emblem (no text) mounted on front of counter */}
        <group position={[0, 0.52, 0.64]}>
          <mesh>
            <cylinderGeometry args={[0.32, 0.32, 0.06, 20]} />
            <meshStandardMaterial color="#ffffff" roughness={0.45} />
          </mesh>
          <mesh position={[0, 0, 0.06]} scale={[1.25, 0.9, 0.6]}>
            <sphereGeometry args={[0.18, 14, 12]} />
            <meshStandardMaterial
              color="#ffe600"
              emissive="#facc15"
              emissiveIntensity={0.2}
              roughness={0.3}
            />
          </mesh>
          <mesh position={[0.14, 0.15, 0.08]} rotation={[0, 0, -0.5]}>
            <sphereGeometry args={[0.07, 10, 8]} />
            <meshStandardMaterial color="#22c55e" roughness={0.4} />
          </mesh>
        </group>
      </group>

      {/* === STATION 1: CUTTING BOARD (x = -1.25, y = 1.06, z = 1.15) === */}
      <group
        position={[
          STATION_POSITIONS.cuttingBoard.x,
          STATION_POSITIONS.cuttingBoard.y,
          STATION_POSITIONS.cuttingBoard.z,
        ]}
      >
        {/* Board slab */}
        <mesh castShadow receiveShadow>
          <boxGeometry
            args={[hasUpgradedBoard ? 0.96 : 0.78, 0.05, hasUpgradedBoard ? 0.64 : 0.54]}
          />
          <meshStandardMaterial
            color={hasUpgradedBoard ? "#ca8a04" : "#d6a46c"}
            emissive={highlightedStation === "cutting_board" ? "#fde047" : "#000000"}
            emissiveIntensity={highlightedStation === "cutting_board" ? 0.3 : 0}
            roughness={0.65}
          />
        </mesh>
        {/* Board handle accent */}
        <mesh position={[-0.45, 0, 0]}>
          <boxGeometry args={[0.14, 0.045, 0.2]} />
          <meshStandardMaterial color="#92400e" roughness={0.7} />
        </mesh>

        {/* Knife (animated when chopping) */}
        <group ref={knifeRef} position={[0.24, 0.06, -0.14]} rotation={[0, 0.4, 0]}>
          <mesh position={[0, 0, 0]} castShadow>
            <boxGeometry args={[hasUpgradedBoard ? 0.36 : 0.28, 0.02, 0.09]} />
            <meshStandardMaterial
              color={hasUpgradedBoard ? "#e2e8f0" : "#cbd5e1"}
              metalness={0.75}
              roughness={0.2}
            />
          </mesh>
          <mesh position={[0.22, 0, 0]} castShadow>
            <boxGeometry args={[0.16, 0.035, 0.055]} />
            <meshStandardMaterial
              color={hasUpgradedBoard ? "#10b981" : "#1e293b"}
              roughness={0.5}
            />
          </mesh>
        </group>

        {/* Whole lemons waiting on cutting board */}
        {Array.from({ length: Math.min(4, prep.boardWholeLemons) }).map((_, i) => (
          <mesh
            key={`whole-${i}`}
            position={[-0.16 + (i % 2) * 0.2, 0.11, -0.06 + Math.floor(i / 2) * 0.18]}
            scale={[1.25, 0.9, 0.9]}
            castShadow
          >
            <sphereGeometry args={[0.09, 12, 10]} />
            <meshStandardMaterial color="#ffe600" roughness={0.35} />
          </mesh>
        ))}

        {/* Cut lemon halves if present on board */}
        {Array.from({ length: Math.min(4, prep.boardCutHalves) }).map((_, i) => (
          <mesh
            key={`cut-${i}`}
            position={[0.12 - i * 0.1, 0.06, 0.14]}
            castShadow
          >
            <cylinderGeometry args={[0.08, 0.06, 0.06, 12]} />
            <meshStandardMaterial color="#fef08a" roughness={0.3} />
          </mesh>
        ))}
      </group>

      {/* === STATION 2: MEASURING PITCHER / JUICER (x = 0, y = 1.06, z = 1.15) === */}
      <group
        position={[
          STATION_POSITIONS.juicer.x,
          1.06,
          STATION_POSITIONS.juicer.z,
        ]}
      >
        {/* Base mat / Electric juicer motor housing */}
        {hasElectricJuicer ? (
          <mesh position={[0, 0.08, 0]} castShadow>
            <cylinderGeometry args={[0.3, 0.34, 0.16, 16]} />
            <meshStandardMaterial
              color="#3b82f6"
              emissive={highlightedStation === "juicer" ? "#60a5fa" : "#1d4ed8"}
              emissiveIntensity={highlightedStation === "juicer" ? 0.5 : 0.15}
              roughness={0.35}
            />
          </mesh>
        ) : (
          <mesh position={[0, 0.02, 0]} receiveShadow>
            <cylinderGeometry args={[0.28, 0.28, 0.04, 16]} />
            <meshStandardMaterial
              color={highlightedStation === "juicer" ? "#fef08a" : "#e2e8f0"}
              roughness={0.6}
            />
          </mesh>
        )}

        {/* Translucent Measuring Pitcher */}
        <mesh position={[0, hasElectricJuicer ? 0.42 : 0.3, 0]} castShadow>
          <cylinderGeometry args={[0.24, 0.2, 0.52, 18]} />
          <meshStandardMaterial
            color="#e0f2fe"
            transparent
            opacity={0.45}
            roughness={0.12}
            metalness={0.1}
          />
        </mesh>

        {/* Pitcher handle */}
        <mesh
          position={[0.26, hasElectricJuicer ? 0.42 : 0.3, 0]}
          rotation={[0, 0, Math.PI / 2]}
        >
          <torusGeometry args={[0.14, 0.025, 8, 16, Math.PI]} />
          <meshStandardMaterial color="#bae6fd" roughness={0.3} />
        </mesh>

        {/* Rising Bright Neon-Yellow Juice inside pitcher */}
        {juiceFillRatio > 0.02 && (
          <mesh
            position={[
              0,
              (hasElectricJuicer ? 0.18 : 0.06) + (0.44 * juiceFillRatio) / 2,
              0,
            ]}
          >
            <cylinderGeometry
              args={[
                0.18 + 0.03 * juiceFillRatio,
                0.175,
                0.44 * juiceFillRatio,
                16,
              ]}
            />
            <meshStandardMaterial
              color="#ffe600"
              emissive="#facc15"
              emissiveIntensity={0.35}
              roughness={0.2}
            />
          </mesh>
        )}

        {/* Manual or Electric Reamer Dome on top of pitcher */}
        {(hasManualJuicer || hasElectricJuicer) && (
          <mesh
            ref={electricRotorRef}
            position={[0, hasElectricJuicer ? 0.72 : 0.6, 0]}
            castShadow
          >
            <coneGeometry args={[0.16, 0.18, 8]} />
            <meshStandardMaterial
              color={hasElectricJuicer ? "#38bdf8" : "#facc15"}
              roughness={0.3}
            />
          </mesh>
        )}
      </group>

      {/* === STATION 3: READY CUPS STATION (x = 1.25, y = 1.06, z = 1.15) === */}
      <group
        position={[
          STATION_POSITIONS.cupsStation.x,
          1.06,
          STATION_POSITIONS.cupsStation.z,
        ]}
      >
        {/* Serving tray */}
        <mesh castShadow receiveShadow>
          <boxGeometry args={[0.92, 0.04, 0.62]} />
          <meshStandardMaterial
            color="#f8fafc"
            emissive={highlightedStation === "cups_station" ? "#fde047" : "#000000"}
            emissiveIntensity={highlightedStation === "cups_station" ? 0.35 : 0}
            roughness={0.45}
          />
        </mesh>

        {/* Empty stack of cups on the left side of tray */}
        {[0, 1, 2].map((s) => (
          <mesh key={`stack-${s}`} position={[-0.26, 0.12 + s * 0.04, -0.1]} castShadow>
            <cylinderGeometry args={[0.095, 0.072, 0.2, 14]} />
            <meshStandardMaterial color="#ffffff" roughness={0.45} />
          </mesh>
        ))}

        {/* Filled vibrant lemonade cups with striped red straw */}
        {Array.from({ length: Math.max(1, readyCupSlots) }).map((_, i) => {
          const filled = i < readyCupSlots && prep.pitcherJuiceMl >= CUP_JUICE_COST_ML;
          const cx = 0.02 + (i % 2) * 0.24;
          const cz = -0.1 + Math.floor(i / 2) * 0.24;
          return (
            <group key={`cup-${i}`} position={[cx, 0.13, cz]}>
              <mesh castShadow>
                <cylinderGeometry args={[0.095, 0.072, 0.22, 14]} />
                <meshStandardMaterial
                  color={filled ? "#fef08a" : "#f1f5f9"}
                  transparent
                  opacity={0.78}
                  roughness={0.2}
                />
              </mesh>
              {filled && (
                <>
                  <mesh position={[0, -0.01, 0]}>
                    <cylinderGeometry args={[0.084, 0.066, 0.17, 14]} />
                    <meshStandardMaterial
                      color="#ffe600"
                      emissive="#facc15"
                      emissiveIntensity={0.28}
                    />
                  </mesh>
                  <mesh position={[0.025, 0.13, 0]} rotation={[0, 0, -0.18]}>
                    <cylinderGeometry args={[0.014, 0.014, 0.18, 8]} />
                    <meshStandardMaterial color="#ff2a3a" roughness={0.4} />
                  </mesh>
                </>
              )}
            </group>
          );
        })}
      </group>

      {/* === 100K-LEMON PYRAMIDAL MOUNTAIN WITH LOD & FALLING POOL === */}
      <LemonPile
        count={lemonPileCount}
        pickBurstNonce={pickBurstNonce}
        pickBurstCount={pickBurstCount}
        highlighted={highlightedStation === "lemon_pile"}
      />

      {/* === VISIBLE SHOP CORNER STALL IN THE 3D WORLD === */}
      <ShopCornerStall highlighted={highlightedStation === "shop_corner"} />

      {/* === HIRED STAFF WORKER NPCs === */}
      {hasPrepWorker && (
        <HelperWorkerNPC
          position={[-1.95, 0, 0.05]}
          shirtColor="#14b8a6"
          capColor="#0f766e"
          phaseOffset={0}
        />
      )}
      {hasCashierWorker && (
        <HelperWorkerNPC
          position={[1.95, 0, 0.05]}
          shirtColor="#ef4444"
          capColor="#dc2626"
          phaseOffset={1.6}
        />
      )}
      {hasGathererWorker && (
        <HelperWorkerNPC
          position={[-2.1, 0, -5.2]}
          shirtColor="#f97316"
          capColor="#ea580c"
          phaseOffset={3.1}
        />
      )}
    </group>
  );
}
