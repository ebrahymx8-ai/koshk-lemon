"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import {
  CUP_JUICE_COST_ML,
  INITIAL_LEMON_PILE,
  getActiveJuicerTier,
  getKioskSkinDef,
} from "@/lib/shopCatalog";
import { STATION_POSITIONS } from "@/lib/worldLayout";
import { STATION_IDS } from "@/lib/roomService";
import type {
  DayPhase,
  KioskSkinId,
  PrepStationState,
  ShopItemId,
  StationId,
  SyncedStationsMap,
} from "@/types/game";

const STATION_BAR_BG_MAT = new THREE.MeshBasicMaterial({
  color: "#0f172a",
  transparent: true,
  opacity: 0.78,
});
const STATION_BAR_PROC_MAT = new THREE.MeshStandardMaterial({
  color: "#fbbf24",
  emissive: "#f59e0b",
  emissiveIntensity: 0.75,
  roughness: 0.35,
});
const STATION_BAR_READY_MAT = new THREE.MeshStandardMaterial({
  color: "#10b981",
  emissive: "#34d399",
  emissiveIntensity: 0.95,
  roughness: 0.3,
});
const STATION_READY_RING_MAT = new THREE.MeshBasicMaterial({
  color: "#34d399",
  transparent: true,
  opacity: 0.82,
  side: THREE.DoubleSide,
});

const kioskMatCache = new Map<string, THREE.MeshStandardMaterial>();
function getCachedKioskMaterial(
  key: string,
  opts: THREE.MeshStandardMaterialParameters
): THREE.MeshStandardMaterial {
  let mat = kioskMatCache.get(key);
  if (!mat) {
    mat = new THREE.MeshStandardMaterial(opts);
    kioskMatCache.set(key, mat);
  }
  return mat;
}

interface LemonadeKioskProps {
  lemonPileCount: number;
  pickBurstNonce: number;
  pickBurstCount: number;
  prep: PrepStationState;
  stations: SyncedStationsMap;
  stationsRef: React.MutableRefObject<SyncedStationsMap>;
  maxPitcherMl: number;
  kioskLevel: number;
  activeKioskSkin: KioskSkinId;
  timeOfDay: DayPhase;
  ownedUpgrades: ShopItemId[];
  highlightedStation: StationId | null;
  chopAnimNonce: number;
  squeezeAnimNonce: number;
  pourAnimNonce: number;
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

      // First ~30% pull visibly toward the player/kiosk (+Z) while the rest tumble down the pyramid slopes
      const isPullArc = i < Math.ceil(spawnAmount * 0.35);
      const spreadAngle = isPullArc
        ? Math.PI * 0.5 + (Math.random() - 0.5) * 0.55
        : Math.PI * 0.5 + (Math.random() - 0.5) * Math.PI * 1.45;
      const startR = slopeRadius * (0.55 + Math.random() * 0.55);
      const outSpeed = isPullArc
        ? 2.8 + Math.random() * 1.6
        : 1.45 + Math.random() * 2.15;

      p.active = true;
      p.x = Math.cos(spreadAngle) * startR;
      p.y = topHeight * (0.55 + Math.random() * 0.45);
      p.z = Math.sin(spreadAngle) * startR;
      p.vx = Math.cos(spreadAngle) * outSpeed;
      p.vy = isPullArc ? 2.4 + Math.random() * 1.4 : 1.2 + Math.random() * 2.1;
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

export function LemonadeKiosk({
  lemonPileCount,
  pickBurstNonce,
  pickBurstCount,
  prep,
  stations,
  stationsRef,
  maxPitcherMl,
  kioskLevel,
  activeKioskSkin,
  timeOfDay,
  ownedUpgrades,
  highlightedStation,
  chopAnimNonce,
  squeezeAnimNonce,
  pourAnimNonce,
}: LemonadeKioskProps) {
  const knifeRef = useRef<THREE.Group>(null);
  const lastChopRef = useRef<number>(chopAnimNonce);
  const chopTimerRef = useRef<number>(0);

  // Dedicated juicer press & gradual cup-fill animation refs (zero setState in useFrame)
  const lastSqueezeRef = useRef<number>(squeezeAnimNonce);
  const squeezeTimerRef = useRef<number>(0);
  const lastPourRef = useRef<number>(pourAnimNonce);
  const pourTimerRef = useRef<number>(0);
  const displayJuiceRatioRef = useRef<number>(0);
  const displayCutterProgRef = useRef<number>(0);
  const displayJuicerProgRef = useRef<number>(0);
  const lastSyncedCutterNonceRef = useRef<number>(-1);
  const lastSyncedJuicerNonceRef = useRef<number>(-1);

  const pitcherJuiceMeshRef = useRef<THREE.Mesh>(null);
  const electricRotorRef = useRef<THREE.Mesh>(null);
  const leverArmRef = useRef<THREE.Group>(null);
  const chopPressHeadRef = useRef<THREE.Group>(null);
  const twinPistonARef = useRef<THREE.Group>(null);
  const twinPistonBRef = useRef<THREE.Group>(null);
  const gravityFlowRef = useRef<THREE.Mesh>(null);
  const activeCupFillRef = useRef<THREE.Mesh>(null);
  const crownRef = useRef<THREE.Group>(null);

  // Synced 3D Cutter & Juicer progress/readiness HUD refs (mutated inside useFrame -> zero setState)
  const cutterBarGroupRef = useRef<THREE.Group>(null);
  const cutterBarFillRef = useRef<THREE.Mesh>(null);
  const cutterReadyRingRef = useRef<THREE.Mesh>(null);
  const juicerBarGroupRef = useRef<THREE.Group>(null);
  const juicerBarFillRef = useRef<THREE.Mesh>(null);
  const juicerReadyRingRef = useRef<THREE.Mesh>(null);
  const juicerLemonGroupRef = useRef<THREE.Group>(null);

  const juicerTier = getActiveJuicerTier(ownedUpgrades);
  const hasUpgradedBoard =
    ownedUpgrades.includes("cutting_board") ||
    ownedUpgrades.includes("fast_knives") ||
    juicerTier === "chopping_lever" ||
    juicerTier === "twin_press";
  const hasManualJuicer =
    ownedUpgrades.includes("manual_juicer") || juicerTier === "hand_juicer";
  const hasElectricJuicer = ownedUpgrades.includes("electric_juicer");
  const hasBlender = ownedUpgrades.includes("ice_mint_blender");
  const hasCupDispenser = ownedUpgrades.includes("auto_cup_dispenser");
  const hasLemonadePail = ownedUpgrades.includes("lemonade_pail");
  const hasBarrelCart = ownedUpgrades.includes("barrel_cart");
  const hasGravityPipe = ownedUpgrades.includes("gravity_pipe");
  const hasNeonSign = ownedUpgrades.includes("neon_sign");
  const hasLoudspeaker = ownedUpgrades.includes("loudspeaker");
  const hasVipBillboard = ownedUpgrades.includes("vip_billboard");
  const skin = getKioskSkinDef(activeKioskSkin);
  const isEveningOrNight = timeOfDay === "sunset" || timeOfDay === "night";

  const stripePrimaryMat = useMemo(
    () =>
      getCachedKioskMaterial(`stripe-p-${skin.id}`, {
        color: skin.stripePrimary,
        roughness: 0.45,
      }),
    [skin.id, skin.stripePrimary]
  );
  const stripeSecondaryMat = useMemo(
    () =>
      getCachedKioskMaterial(`stripe-s-${skin.id}`, {
        color: skin.stripeSecondary,
        roughness: 0.45,
      }),
    [skin.id, skin.stripeSecondary]
  );
  const counterBodyMat = useMemo(
    () =>
      getCachedKioskMaterial(`counter-${skin.id}-${kioskLevel >= 5 ? 5 : 1}`, {
        color: skin.id === "classic" && kioskLevel >= 5 ? "#fbbf24" : skin.counterColor,
        roughness: kioskLevel >= 5 ? 0.5 : 0.72,
      }),
    [skin.id, skin.counterColor, kioskLevel]
  );
  const pillarMat = useMemo(
    () =>
      getCachedKioskMaterial(`pillar-${skin.id}-${kioskLevel >= 5 ? 5 : 1}`, {
        color: kioskLevel >= 5 && skin.id === "classic" ? "#eab308" : skin.pillarColor,
        metalness: kioskLevel >= 5 ? 0.35 : 0,
        roughness: 0.55,
      }),
    [skin.id, skin.pillarColor, kioskLevel]
  );

  useEffect(() => {
    if (chopAnimNonce !== lastChopRef.current) {
      lastChopRef.current = chopAnimNonce;
      chopTimerRef.current = 0.24;
    }
  }, [chopAnimNonce]);

  useEffect(() => {
    if (squeezeAnimNonce !== lastSqueezeRef.current) {
      lastSqueezeRef.current = squeezeAnimNonce;
      squeezeTimerRef.current = 0.42;
    }
  }, [squeezeAnimNonce]);

  useEffect(() => {
    if (pourAnimNonce !== lastPourRef.current) {
      lastPourRef.current = pourAnimNonce;
      pourTimerRef.current = 0.48;
    }
  }, [pourAnimNonce]);

  const cutterStation = stations[STATION_IDS.CUTTER];
  const juicerStation = stations[STATION_IDS.JUICER];
  const cutterWholeCount =
    cutterStation?.status === "processing"
      ? cutterStation.inputCount
      : prep.boardWholeLemons;
  const cutterReadyHalvesCount =
    cutterStation?.status === "ready" && cutterStation.outputItem === "cut_lemon"
      ? cutterStation.outputCount
      : prep.boardCutHalves;
  const juicerActiveLemonCount =
    juicerStation?.status === "processing" && juicerStation.hasLemon
      ? Math.max(1, juicerStation.inputCount)
      : 0;
  const syncedPitcherMl = juicerStation ? juicerStation.juiceMl : prep.pitcherJuiceMl;

  useFrame(({ clock }, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = clock.getElapsedTime();

    // Read authoritative synced station state directly from stationsRef (instant remote updates, zero setState)
    const liveCutter = stationsRef.current[STATION_IDS.CUTTER];
    const liveJuicer = stationsRef.current[STATION_IDS.JUICER];

    if (liveCutter) {
      if (lastSyncedCutterNonceRef.current === -1) {
        lastSyncedCutterNonceRef.current = liveCutter.actionNonce;
      } else if (liveCutter.actionNonce !== lastSyncedCutterNonceRef.current) {
        lastSyncedCutterNonceRef.current = liveCutter.actionNonce;
        if (liveCutter.status !== "idle") {
          chopTimerRef.current = 0.24;
        }
      }
    }

    if (liveJuicer) {
      if (lastSyncedJuicerNonceRef.current === -1) {
        lastSyncedJuicerNonceRef.current = liveJuicer.actionNonce;
      } else if (liveJuicer.actionNonce !== lastSyncedJuicerNonceRef.current) {
        lastSyncedJuicerNonceRef.current = liveJuicer.actionNonce;
        if (liveJuicer.status === "processing" || liveJuicer.status === "ready") {
          squeezeTimerRef.current = 0.46;
        }
      }
    }

    if (knifeRef.current) {
      if (chopTimerRef.current > 0) {
        chopTimerRef.current = Math.max(0, chopTimerRef.current - dt);
        const p = Math.sin((chopTimerRef.current / 0.24) * Math.PI);
        knifeRef.current.position.y = 0.14 + p * 0.22;
        knifeRef.current.rotation.z = -p * 0.65;
      } else {
        knifeRef.current.position.y = 0.06;
        knifeRef.current.rotation.z = 0;
      }
    }

    // Step squeeze & pour timers
    if (squeezeTimerRef.current > 0) {
      squeezeTimerRef.current = Math.max(0, squeezeTimerRef.current - dt);
    }
    if (pourTimerRef.current > 0) {
      pourTimerRef.current = Math.max(0, pourTimerRef.current - dt);
    }
    const juicerIsProcessing = liveJuicer?.status === "processing";
    const baseSqueezePulse =
      squeezeTimerRef.current > 0
        ? Math.sin((squeezeTimerRef.current / 0.42) * Math.PI)
        : 0;
    const squeezePulse = juicerIsProcessing
      ? Math.max(baseSqueezePulse, 0.52 + Math.sin(t * 14) * 0.48)
      : baseSqueezePulse;

    // 3D Cutter progress bar & green readiness glow
    if (cutterBarGroupRef.current && cutterBarFillRef.current && liveCutter) {
      const showBar = liveCutter.status !== "idle";
      cutterBarGroupRef.current.visible = showBar;
      if (showBar) {
        const targetProg =
          liveCutter.status === "ready" ? 1 : Math.max(0.08, liveCutter.progress);
        displayCutterProgRef.current = THREE.MathUtils.lerp(
          displayCutterProgRef.current,
          targetProg,
          1 - Math.exp(-12 * dt)
        );
        const fill = Math.max(0.06, Math.min(1, displayCutterProgRef.current));
        cutterBarFillRef.current.scale.set(fill, 1, 1);
        cutterBarFillRef.current.position.x = -0.25 * (1 - fill);
        const nextMat =
          liveCutter.status === "ready" ? STATION_BAR_READY_MAT : STATION_BAR_PROC_MAT;
        if (cutterBarFillRef.current.material !== nextMat) {
          cutterBarFillRef.current.material = nextMat;
        }
      } else {
        displayCutterProgRef.current = 0;
      }
    }
    if (cutterReadyRingRef.current && liveCutter) {
      const isReady = liveCutter.status === "ready" && liveCutter.outputCount > 0;
      cutterReadyRingRef.current.visible = isReady;
      if (isReady) {
        const pulse = 1 + Math.sin(t * 5.2) * 0.045;
        cutterReadyRingRef.current.scale.set(pulse, pulse, 1);
      }
    }

    // 3D Juicer progress bar, spinning lemon inside press, & green readiness glow
    const liveJuiceMl = liveJuicer ? liveJuicer.juiceMl : prep.pitcherJuiceMl;
    const liveJuiceFillRatio = Math.min(1, liveJuiceMl / Math.max(100, maxPitcherMl));
    const juicerIsReady =
      liveJuicer?.status === "ready" && liveJuiceMl >= CUP_JUICE_COST_ML;

    if (juicerBarGroupRef.current && juicerBarFillRef.current && liveJuicer) {
      const showBar = juicerIsProcessing || juicerIsReady;
      juicerBarGroupRef.current.visible = showBar;
      if (showBar) {
        const targetProg = juicerIsProcessing
          ? Math.max(0.14, liveJuicer.progress)
          : Math.max(0.18, liveJuiceFillRatio);
        displayJuicerProgRef.current = THREE.MathUtils.lerp(
          displayJuicerProgRef.current,
          targetProg,
          1 - Math.exp(-10 * dt)
        );
        const fill = Math.max(0.08, Math.min(1, displayJuicerProgRef.current));
        juicerBarFillRef.current.scale.set(fill, 1, 1);
        juicerBarFillRef.current.position.x = -0.25 * (1 - fill);
        const nextMat = juicerIsProcessing
          ? STATION_BAR_PROC_MAT
          : STATION_BAR_READY_MAT;
        if (juicerBarFillRef.current.material !== nextMat) {
          juicerBarFillRef.current.material = nextMat;
        }
      } else {
        displayJuicerProgRef.current = 0;
      }
    }
    if (juicerReadyRingRef.current) {
      juicerReadyRingRef.current.visible = juicerIsReady && !juicerIsProcessing;
      if (juicerIsReady && !juicerIsProcessing) {
        const pulse = 1 + Math.sin(t * 4.8) * 0.05;
        juicerReadyRingRef.current.scale.set(pulse, pulse, 1);
      }
    }
    if (juicerLemonGroupRef.current && juicerIsProcessing) {
      juicerLemonGroupRef.current.rotation.y += dt * 4.2;
      juicerLemonGroupRef.current.position.y =
        (hasElectricJuicer ? 0.68 : 0.56) - squeezePulse * 0.06;
    }

    // Smoothly interpolate translucent pitcher/cylinder juice column (rises on squeeze, drops on pour)
    displayJuiceRatioRef.current = THREE.MathUtils.lerp(
      displayJuiceRatioRef.current,
      liveJuiceFillRatio,
      1 - Math.exp(-8.5 * dt)
    );
    const smoothRatio = displayJuiceRatioRef.current;
    if (pitcherJuiceMeshRef.current) {
      const visible = smoothRatio > 0.015;
      pitcherJuiceMeshRef.current.visible = visible;
      if (visible) {
        pitcherJuiceMeshRef.current.scale.set(1, smoothRatio, 1);
        const baseOffset = hasElectricJuicer || juicerTier === "twin_press" ? 0.18 : 0.06;
        pitcherJuiceMeshRef.current.position.y = baseOffset + (0.44 * smoothRatio) / 2;
      }
    }

    // Tier-specific juicer press animations
    if (electricRotorRef.current) {
      const spinSpeed = hasElectricJuicer
        ? 5.5 + squeezePulse * 8
        : squeezePulse > 0
          ? 9.5
          : 0;
      electricRotorRef.current.rotation.y += dt * spinSpeed;
      electricRotorRef.current.position.y =
        (hasElectricJuicer ? 0.72 : 0.6) - squeezePulse * 0.05;
    }

    // Lever Press overhead arm drops down smoothly onto lemon
    if (leverArmRef.current) {
      leverArmRef.current.rotation.x = -0.42 + squeezePulse * 0.92;
    }

    // Chopping Lever multi-point press head slams straight down along twin rails
    if (chopPressHeadRef.current) {
      chopPressHeadRef.current.position.y = 0.68 - squeezePulse * 0.24;
    }

    // Industrial Twin Press dual high-speed alternating pistons
    if (twinPistonARef.current && twinPistonBRef.current) {
      const activePhase =
        squeezeTimerRef.current > 0 || juicerIsProcessing
          ? Math.sin(t * 24) * 0.5 + 0.5
          : Math.sin(t * 3.2) * 0.12 + 0.12;
      const activePhaseB =
        squeezeTimerRef.current > 0 || juicerIsProcessing
          ? Math.sin(t * 24 + Math.PI) * 0.5 + 0.5
          : Math.sin(t * 3.2 + Math.PI) * 0.12 + 0.12;
      twinPistonARef.current.position.y = 0.72 - activePhase * 0.18;
      twinPistonBRef.current.position.y = 0.72 - activePhaseB * 0.18;
    }

    // Gravity Pipe juice glow pulse when pouring into cups
    if (gravityFlowRef.current) {
      const pulse = pourTimerRef.current > 0 ? 1.15 : liveJuiceFillRatio > 0.05 ? 0.85 : 0.35;
      gravityFlowRef.current.scale.set(pulse, 1, pulse);
    }

    // Gradual cup fill liquid animation right after pouring
    if (activeCupFillRef.current) {
      const fillProg =
        pourTimerRef.current > 0 ? 1 - pourTimerRef.current / 0.48 : 1;
      const clampedFill = Math.max(0.12, Math.min(1, fillProg));
      activeCupFillRef.current.scale.set(1, clampedFill, 1);
      activeCupFillRef.current.position.y = -0.09 + 0.08 * clampedFill;
    }

    if (crownRef.current && kioskLevel >= 5) {
      crownRef.current.rotation.y = t * 1.1;
    }
  });

  // Awning widens with kiosk upgrades (Level 1 -> Level 5)
  const awningWidth = 5.4 + (kioskLevel - 1) * 0.36;
  const counterWidth = 4.75 + (kioskLevel >= 3 ? 0.55 : 0);
  const tabletopWidth = 4.95 + (kioskLevel >= 3 ? 0.65 : 0);

  const awningStripes = useMemo(() => {
    const count = kioskLevel >= 4 ? 11 : 9;
    const width = awningWidth / count;
    return Array.from({ length: count }, (_, idx) => ({
      x: -awningWidth / 2 + width / 2 + idx * width,
      width,
      isRed: idx % 2 === 0,
    }));
  }, [awningWidth, kioskLevel]);

  const readyCupSlots = Math.min(
    4,
    prep.readyCupsOnCounter + Math.floor(syncedPitcherMl / CUP_JUICE_COST_ML)
  );

  return (
    <group>
      {/* === MAIN LEMONADE KIOSK BOOTH (centered at x:0, z:1.15) === */}
      <group position={[0, 0, 1.15]}>
        {/* Wooden/themed counter body (widens at Level 3+) */}
        <mesh position={[0, 0.48, 0]} material={counterBodyMat} castShadow receiveShadow>
          <boxGeometry args={[counterWidth, 0.96, 1.12]} />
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

        {/* Four wooden/themed awning support pillars */}
        {[
          [-counterWidth / 2 + 0.12, -0.48],
          [counterWidth / 2 - 0.12, -0.48],
          [-counterWidth / 2 + 0.12, 0.48],
          [counterWidth / 2 - 0.12, 0.48],
        ].map(([px, pz], i) => (
          <mesh key={i} position={[px, 1.85, pz]} material={pillarMat} castShadow>
            <boxGeometry args={[0.16, 1.75, 0.16]} />
          </mesh>
        ))}

        {/* Themed Striped Slanted Awning (expands with kioskLevel, reuses cached skin materials) */}
        <group position={[0, 2.86, 0.16]} rotation={[0.24, 0, 0]}>
          {awningStripes.map((stripe, idx) => {
            const mat = stripe.isRed ? stripePrimaryMat : stripeSecondaryMat;
            return (
              <group key={idx} position={[stripe.x, 0, 0]}>
                {/* Main sloped stripe */}
                <mesh material={mat} castShadow receiveShadow>
                  <boxGeometry args={[stripe.width, 0.14, 2.25 + (kioskLevel - 1) * 0.12]} />
                </mesh>
                {/* Scalloped front valance drop */}
                <mesh
                  position={[0, -0.22, 1.08 + (kioskLevel - 1) * 0.06]}
                  material={mat}
                  castShadow
                >
                  <cylinderGeometry
                    args={[stripe.width * 0.48, stripe.width * 0.48, 0.1, 12]}
                  />
                </mesh>
                <mesh
                  position={[0, -0.14, 1.08 + (kioskLevel - 1) * 0.06]}
                  material={mat}
                  castShadow
                >
                  <boxGeometry args={[stripe.width, 0.24, 0.1]} />
                </mesh>
              </group>
            );
          })}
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

        {/* MARKETING & SKIN ILLUMINATED SIGN BAR (glows brighter in Sunset & Night!) */}
        {(hasNeonSign || skin.id !== "classic") && (
          <group position={[0, 3.25, 0.95]}>
            <mesh>
              <boxGeometry args={[2.35, 0.26, 0.12]} />
              <meshStandardMaterial
                color={skin.signColor}
                emissive={skin.signEmissive}
                emissiveIntensity={isEveningOrNight ? 1.65 : 0.95}
              />
            </mesh>
            {isEveningOrNight && (
              <pointLight
                position={[0, -0.15, 0.4]}
                color={skin.signColor}
                intensity={timeOfDay === "night" ? 2.6 : 1.4}
                distance={7}
              />
            )}
          </group>
        )}

        {/* PAID MARKETING: Illuminated Night VIP Billboard beside the left awning pillar */}
        {hasVipBillboard && (
          <group position={[-counterWidth / 2 - 0.55, 2.25, 0.52]} rotation={[0, 0.22, 0]}>
            <mesh position={[0, -0.85, 0]} castShadow>
              <cylinderGeometry args={[0.055, 0.065, 1.7, 8]} />
              <meshStandardMaterial color="#1e293b" metalness={0.5} roughness={0.45} />
            </mesh>
            <mesh castShadow>
              <boxGeometry args={[1.05, 0.62, 0.1]} />
              <meshStandardMaterial color="#0f172a" roughness={0.45} />
            </mesh>
            <mesh position={[0, 0, 0.06]}>
              <boxGeometry args={[0.92, 0.48, 0.03]} />
              <meshStandardMaterial
                color="#facc15"
                emissive="#eab308"
                emissiveIntensity={isEveningOrNight ? 1.55 : 0.75}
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

        {/* PAID ACCESSORY: Lemonade Pail beside the pitcher (prominently scaled) */}
        {hasLemonadePail && (
          <group position={[0.62, 1.06, -0.25]} scale={1.32}>
            <mesh position={[0, 0.16, 0]} castShadow>
              <cylinderGeometry args={[0.2, 0.16, 0.32, 14]} />
              <meshStandardMaterial color="#facc15" roughness={0.45} />
            </mesh>
            <mesh position={[0, 0.32, 0]} rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry args={[0.2, 0.02, 6, 16]} />
              <meshStandardMaterial color="#cbd5e1" metalness={0.6} roughness={0.25} />
            </mesh>
            <mesh position={[0, 0.24, 0]}>
              <cylinderGeometry args={[0.17, 0.15, 0.14, 12]} />
              <meshStandardMaterial
                color="#ffe600"
                emissive="#facc15"
                emissiveIntensity={0.3}
              />
            </mesh>
          </group>
        )}

        {/* PAID ACCESSORY: Rolling Oak Barrel Cart parked right next to left side of kiosk (prominently scaled, grounded at y=0) */}
        {hasBarrelCart && (
          <group position={[-3.25, 0, -0.1]} scale={1.32}>
            <mesh position={[0, 0.62, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
              <cylinderGeometry args={[0.42, 0.4, 0.88, 14]} />
              <meshStandardMaterial color="#b45309" roughness={0.78} />
            </mesh>
            {[-0.25, 0.25].map((bx) => (
              <mesh key={bx} position={[bx, 0.62, 0]} rotation={[0, Math.PI / 2, 0]}>
                <torusGeometry args={[0.42, 0.03, 6, 16]} />
                <meshStandardMaterial color="#334155" metalness={0.5} roughness={0.4} />
              </mesh>
            ))}
            {[
              [-0.32, 0.18, 0.34],
              [0.32, 0.18, 0.34],
              [-0.32, 0.18, -0.34],
              [0.32, 0.18, -0.34],
            ].map(([wx, wy, wz], idx) => (
              <mesh key={idx} position={[wx, wy, wz]} rotation={[Math.PI / 2, 0, 0]} castShadow>
                <cylinderGeometry args={[0.18, 0.18, 0.08, 12]} />
                <meshStandardMaterial color="#1e293b" roughness={0.85} />
              </mesh>
            ))}
          </group>
        )}

        {/* PAID ACCESSORY: Overhead Gravity Pipe carrying lemonade from juicer to cups (prominently scaled) */}
        {hasGravityPipe && (
          <group position={[0.62, 1.98, 0]} scale={[1.08, 1.25, 1.25]}>
            <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
              <cylinderGeometry args={[0.06, 0.06, 1.32, 12]} />
              <meshStandardMaterial color="#bae6fd" transparent opacity={0.52} roughness={0.12} />
            </mesh>
            <mesh ref={gravityFlowRef} rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[0.036, 0.036, 1.28, 10]} />
              <meshStandardMaterial
                color="#ffe600"
                emissive="#facc15"
                emissiveIntensity={0.45}
              />
            </mesh>
            {/* Spigot drop pipe down over Ready Cups Station */}
            <mesh position={[0.62, -0.24, 0]}>
              <cylinderGeometry args={[0.045, 0.045, 0.48, 10]} />
              <meshStandardMaterial color="#06b6d4" roughness={0.35} />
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

        {/* Whole lemons waiting on cutting board (synced across multiplayer) */}
        {Array.from({ length: Math.min(4, cutterWholeCount) }).map((_, i) => (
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

        {/* Cut lemon halves ready on board (synced across multiplayer) */}
        {Array.from({ length: Math.min(4, cutterReadyHalvesCount) }).map((_, i) => (
          <mesh
            key={`cut-${i}`}
            position={[-0.15 + (i % 2) * 0.22, 0.07, -0.04 + Math.floor(i / 2) * 0.18]}
            castShadow
          >
            <cylinderGeometry args={[0.085, 0.065, 0.065, 12]} />
            <meshStandardMaterial
              color="#fef08a"
              emissive="#facc15"
              emissiveIntensity={0.28}
              roughness={0.3}
            />
          </mesh>
        ))}

        {/* Green ready glow ring when cut lemons are ready to pick up */}
        <mesh
          ref={cutterReadyRingRef}
          position={[0, 0.032, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          material={STATION_READY_RING_MAT}
          visible={false}
        >
          <ringGeometry args={[0.3, 0.38, 24]} />
        </mesh>

        {/* Synced 3D Cutter Progress / Ready Bar */}
        <group ref={cutterBarGroupRef} position={[0, 0.46, 0]} visible={false}>
          <mesh material={STATION_BAR_BG_MAT}>
            <boxGeometry args={[0.56, 0.075, 0.03]} />
          </mesh>
          <mesh
            ref={cutterBarFillRef}
            position={[0, 0, 0.02]}
            material={STATION_BAR_PROC_MAT}
          >
            <boxGeometry args={[0.5, 0.045, 0.02]} />
          </mesh>
        </group>
      </group>

      {/* === STATION 2: MEASURING PITCHER / JUICER (prominently scaled when machine upgraded) === */}
      <group
        position={[
          STATION_POSITIONS.juicer.x,
          1.06,
          STATION_POSITIONS.juicer.z,
        ]}
        scale={juicerTier !== "none" || hasElectricJuicer ? 1.3 : 1}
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

        {/* Smoothly animated bright yellow juice inside translucent cylinder (rises on squeeze, drops on pour) */}
        <mesh
          ref={pitcherJuiceMeshRef}
          position={[0, hasElectricJuicer || juicerTier === "twin_press" ? 0.4 : 0.28, 0]}
          visible={false}
        >
          <cylinderGeometry args={[0.195, 0.175, 0.44, 16]} />
          <meshStandardMaterial
            color="#ffe600"
            emissive="#facc15"
            emissiveIntensity={0.35}
            roughness={0.2}
          />
        </mesh>

        {/* TIER 1: Hand Juicer / Manual or Electric Reamer Dome */}
        {(juicerTier === "hand_juicer" ||
          (juicerTier === "none" && (hasManualJuicer || hasElectricJuicer))) && (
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

        {/* TIER 2: Lever Press (overhead hinged arm pressing down onto lemon + clear cylinder) */}
        {juicerTier === "lever_press" && (
          <group position={[0, 0, -0.26]}>
            <mesh position={[0, 0.44, 0]} castShadow>
              <cylinderGeometry args={[0.045, 0.055, 0.88, 10]} />
              <meshStandardMaterial color="#cbd5e1" metalness={0.6} roughness={0.25} />
            </mesh>
            <group ref={leverArmRef} position={[0, 0.84, 0]}>
              <mesh position={[0, 0, 0.28]} castShadow>
                <boxGeometry args={[0.07, 0.07, 0.62]} />
                <meshStandardMaterial color="#94a3b8" metalness={0.6} roughness={0.28} />
              </mesh>
              <mesh position={[0, 0, 0.6]} castShadow>
                <sphereGeometry args={[0.065, 10, 10]} />
                <meshStandardMaterial color="#ef4444" roughness={0.45} />
              </mesh>
              <mesh position={[0, -0.18, 0.26]} castShadow>
                <cylinderGeometry args={[0.14, 0.16, 0.12, 12]} />
                <meshStandardMaterial color="#f59e0b" roughness={0.35} />
              </mesh>
            </group>
          </group>
        )}

        {/* TIER 3: Chopping Lever (twin guide rails + multi-point chopping/pressing grid) */}
        {juicerTier === "chopping_lever" && (
          <group>
            <mesh position={[-0.29, 0.44, 0]} castShadow>
              <cylinderGeometry args={[0.036, 0.04, 0.88, 10]} />
              <meshStandardMaterial color="#e2e8f0" metalness={0.65} roughness={0.22} />
            </mesh>
            <mesh position={[0.29, 0.44, 0]} castShadow>
              <cylinderGeometry args={[0.036, 0.04, 0.88, 10]} />
              <meshStandardMaterial color="#e2e8f0" metalness={0.65} roughness={0.22} />
            </mesh>
            <group ref={chopPressHeadRef} position={[0, 0.68, 0]}>
              <mesh castShadow>
                <boxGeometry args={[0.66, 0.08, 0.36]} />
                <meshStandardMaterial color="#10b981" roughness={0.4} />
              </mesh>
              <mesh position={[0, -0.07, -0.08]}>
                <boxGeometry args={[0.46, 0.05, 0.035]} />
                <meshStandardMaterial color="#cbd5e1" metalness={0.75} roughness={0.2} />
              </mesh>
              <mesh position={[0, -0.07, 0.08]}>
                <boxGeometry args={[0.46, 0.05, 0.035]} />
                <meshStandardMaterial color="#cbd5e1" metalness={0.75} roughness={0.2} />
              </mesh>
            </group>
          </group>
        )}

        {/* TIER 4: Industrial Twin Press (dual high-speed alternating pistons + rush light) */}
        {juicerTier === "twin_press" && (
          <group>
            <mesh position={[0, 0.88, -0.18]} castShadow>
              <boxGeometry args={[0.76, 0.12, 0.22]} />
              <meshStandardMaterial color="#2563eb" roughness={0.35} />
            </mesh>
            <mesh position={[-0.34, 0.46, -0.18]} castShadow>
              <cylinderGeometry args={[0.042, 0.045, 0.86, 10]} />
              <meshStandardMaterial color="#cbd5e1" metalness={0.65} roughness={0.22} />
            </mesh>
            <mesh position={[0.34, 0.46, -0.18]} castShadow>
              <cylinderGeometry args={[0.042, 0.045, 0.86, 10]} />
              <meshStandardMaterial color="#cbd5e1" metalness={0.65} roughness={0.22} />
            </mesh>
            <group ref={twinPistonARef} position={[-0.14, 0.72, 0]}>
              <mesh castShadow>
                <cylinderGeometry args={[0.1, 0.11, 0.14, 12]} />
                <meshStandardMaterial color="#e2e8f0" metalness={0.6} roughness={0.25} />
              </mesh>
              <mesh position={[0, 0.1, 0]}>
                <sphereGeometry args={[0.05, 8, 8]} />
                <meshStandardMaterial color="#ef4444" emissive="#dc2626" emissiveIntensity={0.4} />
              </mesh>
            </group>
            <group ref={twinPistonBRef} position={[0.14, 0.72, 0]}>
              <mesh castShadow>
                <cylinderGeometry args={[0.1, 0.11, 0.14, 12]} />
                <meshStandardMaterial color="#e2e8f0" metalness={0.6} roughness={0.25} />
              </mesh>
              <mesh position={[0, 0.1, 0]}>
                <sphereGeometry args={[0.05, 8, 8]} />
                <meshStandardMaterial color="#facc15" emissive="#eab308" emissiveIntensity={0.45} />
              </mesh>
            </group>
          </group>
        )}

        {/* Synced Cut Lemons visibly inside/atop the Juicer while squeezing (seen by all players!) */}
        {juicerActiveLemonCount > 0 && (
          <group
            ref={juicerLemonGroupRef}
            position={[0, hasElectricJuicer ? 0.68 : 0.56, 0]}
          >
            {Array.from({ length: Math.min(3, juicerActiveLemonCount) }).map((_, idx) => {
              const offsetAngle = (idx / Math.min(3, juicerActiveLemonCount)) * Math.PI * 2;
              const radius = juicerActiveLemonCount > 1 ? 0.075 : 0;
              return (
                <mesh
                  key={`juicing-lemon-${idx}`}
                  position={[
                    Math.cos(offsetAngle) * radius,
                    idx * 0.025,
                    Math.sin(offsetAngle) * radius,
                  ]}
                  castShadow
                >
                  <cylinderGeometry args={[0.095, 0.075, 0.075, 12]} />
                  <meshStandardMaterial
                    color="#ffe600"
                    emissive="#facc15"
                    emissiveIntensity={0.35}
                    roughness={0.3}
                  />
                </mesh>
              );
            })}
          </group>
        )}

        {/* Green ready ring around juicer base when juice is ready to pour */}
        <mesh
          ref={juicerReadyRingRef}
          position={[0, 0.045, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          material={STATION_READY_RING_MAT}
          visible={false}
        >
          <ringGeometry args={[0.31, 0.39, 24]} />
        </mesh>

        {/* Synced 3D Juicer Progress / Ready Bar */}
        <group ref={juicerBarGroupRef} position={[0, 1.02, 0]} visible={false}>
          <mesh material={STATION_BAR_BG_MAT}>
            <boxGeometry args={[0.56, 0.075, 0.03]} />
          </mesh>
          <mesh
            ref={juicerBarFillRef}
            position={[0, 0, 0.02]}
            material={STATION_BAR_PROC_MAT}
          >
            <boxGeometry args={[0.5, 0.045, 0.02]} />
          </mesh>
        </group>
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
          const filled = i < readyCupSlots && syncedPitcherMl >= CUP_JUICE_COST_ML;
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
                  <mesh
                    ref={i === 0 ? activeCupFillRef : undefined}
                    position={[0, -0.01, 0]}
                  >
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
    </group>
  );
}
