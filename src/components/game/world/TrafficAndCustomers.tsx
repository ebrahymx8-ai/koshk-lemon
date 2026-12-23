"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { CUSTOMER_SLOTS, SEATING_SLOTS } from "@/lib/worldLayout";
import type { CustomerOrderInfo, JuiceAddonId } from "@/types/game";

interface CarConfig {
  id: string;
  laneZ: number;
  dir: 1 | -1;
  speed: number;
  startX: number;
  bodyColor: string;
  roofColor: string;
}

const CAR_FLEET: CarConfig[] = [
  { id: "c1", laneZ: 7.8, dir: -1, speed: 12.5, startX: 48, bodyColor: "#ff3b30", roofColor: "#ffffff" },
  { id: "c2", laneZ: 7.8, dir: -1, speed: 10.5, startX: -12, bodyColor: "#38bdf8", roofColor: "#e0f2fe" },
  { id: "c3", laneZ: 7.8, dir: -1, speed: 14.0, startX: -66, bodyColor: "#facc15", roofColor: "#fef9c3" },
  { id: "c4", laneZ: 12.6, dir: 1, speed: 11.5, startX: -54, bodyColor: "#22c55e", roofColor: "#dcfce7" },
  { id: "c5", laneZ: 12.6, dir: 1, speed: 13.5, startX: 6, bodyColor: "#a855f7", roofColor: "#f3e8ff" },
  { id: "c6", laneZ: 12.6, dir: 1, speed: 9.8, startX: 64, bodyColor: "#fb923c", roofColor: "#ffedd5" },
];

function CartoonCar({ car }: { car: CarConfig }) {
  const ref = useRef<THREE.Group>(null);

  useFrame((_, delta) => {
    if (!ref.current) return;
    const dt = Math.min(delta, 0.05);
    ref.current.position.x += car.dir * car.speed * dt;
    if (car.dir === 1 && ref.current.position.x > 105) {
      ref.current.position.x = -105;
    } else if (car.dir === -1 && ref.current.position.x < -105) {
      ref.current.position.x = 105;
    }
  });

  return (
    <group
      ref={ref}
      position={[car.startX, 0.05, car.laneZ]}
      rotation={[0, car.dir === 1 ? 0 : Math.PI, 0]}
    >
      {/* Lower body */}
      <mesh position={[0, 0.58, 0]} castShadow>
        <boxGeometry args={[3.5, 0.72, 1.75]} />
        <meshStandardMaterial color={car.bodyColor} roughness={0.35} />
      </mesh>
      {/* Cabin */}
      <mesh position={[-0.2, 1.2, 0]} castShadow>
        <boxGeometry args={[1.95, 0.65, 1.52]} />
        <meshStandardMaterial color={car.roofColor} roughness={0.35} />
      </mesh>
      {/* Side & front windows */}
      <mesh position={[-0.2, 1.2, 0]}>
        <boxGeometry args={[1.99, 0.44, 1.56]} />
        <meshStandardMaterial color="#7dd3fc" roughness={0.15} metalness={0.2} />
      </mesh>
      {/* Headlights */}
      {[-0.55, 0.55].map((hz) => (
        <mesh key={hz} position={[1.76, 0.62, hz]}>
          <boxGeometry args={[0.08, 0.22, 0.32]} />
          <meshStandardMaterial
            color="#fef08a"
            emissive="#facc15"
            emissiveIntensity={0.65}
          />
        </mesh>
      ))}
      {/* Taillights */}
      {[-0.55, 0.55].map((hz) => (
        <mesh key={`tail-${hz}`} position={[-1.76, 0.62, hz]}>
          <boxGeometry args={[0.08, 0.2, 0.3]} />
          <meshStandardMaterial
            color="#ef4444"
            emissive="#dc2626"
            emissiveIntensity={0.45}
          />
        </mesh>
      ))}
      {/* 4 Chunky Cartoon Wheels */}
      {[
        [-1.08, -0.88],
        [1.08, -0.88],
        [-1.08, 0.88],
        [1.08, 0.88],
      ].map(([wx, wz], idx) => (
        <mesh
          key={idx}
          position={[wx, 0.32, wz]}
          rotation={[Math.PI / 2, 0, 0]}
          castShadow
        >
          <cylinderGeometry args={[0.32, 0.32, 0.22, 14]} />
          <meshStandardMaterial color="#1e293b" roughness={0.85} />
        </mesh>
      ))}
    </group>
  );
}

interface StrollerConfig {
  id: string;
  sidewalkZ: number;
  dir: 1 | -1;
  speed: number;
  startX: number;
  shirtColor: string;
  pantsColor: string;
  skinColor: string;
  hairColor: string;
}

const AMBIENT_STROLLERS: StrollerConfig[] = [
  { id: "s1", sidewalkZ: 4.2, dir: 1, speed: 2.1, startX: -28, shirtColor: "#f43f5e", pantsColor: "#1e3a8a", skinColor: "#fed7aa", hairColor: "#451a03" },
  { id: "s2", sidewalkZ: 4.55, dir: -1, speed: 1.85, startX: 26, shirtColor: "#06b6d4", pantsColor: "#334155", skinColor: "#f5cba7", hairColor: "#1f2937" },
  { id: "s3", sidewalkZ: 16.3, dir: 1, speed: 2.2, startX: -36, shirtColor: "#a855f7", pantsColor: "#1e293b", skinColor: "#fde68a", hairColor: "#78350f" },
  { id: "s4", sidewalkZ: 16.7, dir: -1, speed: 1.95, startX: 18, shirtColor: "#10b981", pantsColor: "#1d4ed8", skinColor: "#fed7aa", hairColor: "#111827" },
  { id: "s5", sidewalkZ: 16.1, dir: 1, speed: 2.35, startX: 8, shirtColor: "#f97316", pantsColor: "#0f172a", skinColor: "#f5cba7", hairColor: "#3b2f2f" },
];

const COLOR_GREEN = new THREE.Color("#22c55e");
const COLOR_YELLOW = new THREE.Color("#facc15");
const COLOR_RED = new THREE.Color("#ef4444");

function computePatienceHex(patience: number): string {
  const p = Math.max(0, Math.min(1, patience));
  const out = new THREE.Color();
  if (p >= 0.5) {
    out.lerpColors(COLOR_YELLOW, COLOR_GREEN, (p - 0.5) * 2);
  } else {
    out.lerpColors(COLOR_RED, COLOR_YELLOW, p * 2);
  }
  return `#${out.getHexString()}`;
}

function CustomerPatienceHUD({
  patience,
  isAngry,
  leavingAngry,
}: {
  patience: number;
  isAngry: boolean;
  leavingAngry: boolean;
}) {
  const billboardRef = useRef<THREE.Group>(null);
  const exclRef = useRef<THREE.Group>(null);

  useFrame((state) => {
    if (billboardRef.current) {
      billboardRef.current.lookAt(state.camera.position);
    }
    if (exclRef.current && (isAngry || leavingAngry)) {
      const t = state.clock.getElapsedTime();
      const pulse = 1 + Math.sin(t * 14) * 0.16;
      exclRef.current.scale.set(pulse, pulse, pulse);
      exclRef.current.position.y = 0.42 + Math.abs(Math.sin(t * 10)) * 0.08;
    }
  });

  const clamped = Math.max(0, Math.min(1, patience));
  const barWidth = 0.86;
  const fillWidth = Math.max(0.02, barWidth * clamped);
  const fillColor = computePatienceHex(clamped);

  return (
    <group ref={billboardRef} position={[0, 2.74, 0]}>
      {/* Patience Bar Frame */}
      {!leavingAngry && (
        <group>
          <mesh position={[0, 0, -0.01]}>
            <planeGeometry args={[barWidth + 0.09, 0.19]} />
            <meshBasicMaterial color="#0f172a" />
          </mesh>
          <mesh position={[0, 0, 0]}>
            <planeGeometry args={[barWidth + 0.03, 0.13]} />
            <meshBasicMaterial color="#334155" />
          </mesh>
          {clamped > 0.01 && (
            <mesh position={[-(barWidth - fillWidth) / 2, 0, 0.01]}>
              <planeGeometry args={[fillWidth, 0.11]} />
              <meshBasicMaterial color={fillColor} />
            </mesh>
          )}
        </group>
      )}

      {/* Bold Red '!' Anger Marker in the last 30% of patience or when leaving angry */}
      {(isAngry || leavingAngry) && (
        <group ref={exclRef} position={[0, 0.42, 0.02]}>
          {/* Glowing red circle badge */}
          <mesh position={[0, 0, -0.01]}>
            <circleGeometry args={[0.24, 18]} />
            <meshBasicMaterial color="#ef4444" />
          </mesh>
          <mesh position={[0, 0, -0.015]}>
            <circleGeometry args={[0.28, 18]} />
            <meshBasicMaterial color="#fef08a" />
          </mesh>
          {/* Exclamation mark stem '!' */}
          <mesh position={[0, 0.055, 0.01]}>
            <boxGeometry args={[0.075, 0.21, 0.02]} />
            <meshBasicMaterial color="#ffffff" />
          </mesh>
          {/* Exclamation mark dot */}
          <mesh position={[0, -0.115, 0.01]}>
            <boxGeometry args={[0.075, 0.075, 0.02]} />
            <meshBasicMaterial color="#ffffff" />
          </mesh>
        </group>
      )}
    </group>
  );
}

function CartoonPersonModel({
  shirtColor,
  pantsColor,
  skinColor,
  hairColor,
  phaseRef,
  sitBlendRef,
  sipActiveRef,
  highlighted,
  wantsLemonade,
  holdingCup,
  isVip,
  requestedAddons,
  isAngry,
  leavingAngry,
  isSeated,
}: {
  shirtColor: string;
  pantsColor: string;
  skinColor: string;
  hairColor: string;
  phaseRef: React.MutableRefObject<number>;
  sitBlendRef?: React.MutableRefObject<number>;
  sipActiveRef?: React.MutableRefObject<boolean>;
  highlighted?: boolean;
  wantsLemonade?: boolean;
  holdingCup?: boolean;
  isVip?: boolean;
  requestedAddons?: JuiceAddonId[];
  isAngry?: boolean;
  leavingAngry?: boolean;
  isSeated?: boolean;
}) {
  const bodyRef = useRef<THREE.Group>(null);
  const leftLegRef = useRef<THREE.Mesh>(null);
  const rightLegRef = useRef<THREE.Mesh>(null);
  const leftArmRef = useRef<THREE.Mesh>(null);
  const rightArmGroupRef = useRef<THREE.Group>(null);
  const bubbleRef = useRef<THREE.Group>(null);

  useFrame((state) => {
    const phase = phaseRef.current;
    const t = state.clock.getElapsedTime();
    const sitBlend = sitBlendRef ? sitBlendRef.current : isSeated ? 1 : 0;
    const walkWeight = 1 - sitBlend;
    const swing = Math.sin(phase) * (leavingAngry ? 0.8 : 0.48) * walkWeight;
    const bounce =
      -0.22 * sitBlend +
      Math.abs(Math.sin(phase)) * (leavingAngry ? 0.09 : 0.05) * walkWeight;

    // Nervous shake in last 30% of patience or when storming off
    const shakeAmp = leavingAngry ? 0.045 : isAngry ? 0.035 : 0;
    const shakeX = shakeAmp > 0 ? Math.sin(t * 42) * shakeAmp : 0;
    const shakeZ = shakeAmp > 0 ? Math.cos(t * 37) * shakeAmp * 0.6 : 0;

    if (bodyRef.current) {
      bodyRef.current.position.set(shakeX, bounce, shakeZ);
    }
    if (leftLegRef.current) {
      leftLegRef.current.rotation.x = -1.42 * sitBlend + swing;
    }
    if (rightLegRef.current) {
      rightLegRef.current.rotation.x = -1.42 * sitBlend - swing;
    }
    if (leftArmRef.current) {
      leftArmRef.current.rotation.x =
        isAngry || leavingAngry
          ? -0.9 + Math.sin(t * 16) * 0.45
          : -0.45 * sitBlend - swing * 0.8;
    }
    if (rightArmGroupRef.current) {
      if (isAngry || leavingAngry) {
        rightArmGroupRef.current.rotation.x = -0.9 - Math.sin(t * 16) * 0.45;
      } else if (holdingCup) {
        // Hold cup forward while walking, and periodically lift it to sip while seated
        const sipping = Boolean(sipActiveRef?.current);
        const sipLift = sipping ? Math.max(0, Math.sin(t * 2.1)) * 0.58 : 0;
        rightArmGroupRef.current.rotation.x = -0.78 - sipLift;
      } else {
        rightArmGroupRef.current.rotation.x = -0.45 * sitBlend + swing * 0.8;
      }
    }
    if (bubbleRef.current) {
      bubbleRef.current.position.y = 2.24 + Math.sin(phase * 1.1) * 0.06;
    }
  });

  const headColor = isAngry || leavingAngry ? "#fca5a5" : skinColor;

  return (
    <group ref={bodyRef}>
      {/* Legs */}
      <mesh ref={leftLegRef} position={[-0.14, 0.36, 0]} castShadow>
        <capsuleGeometry args={[0.095, 0.42, 6, 8]} />
        <meshStandardMaterial color={pantsColor} roughness={0.75} />
      </mesh>
      <mesh ref={rightLegRef} position={[0.14, 0.36, 0]} castShadow>
        <capsuleGeometry args={[0.095, 0.42, 6, 8]} />
        <meshStandardMaterial color={pantsColor} roughness={0.75} />
      </mesh>
      {/* Torso */}
      <mesh position={[0, 0.98, 0]} castShadow>
        <boxGeometry args={[0.5, 0.66, 0.3]} />
        <meshStandardMaterial
          color={shirtColor}
          emissive={highlighted ? "#fde047" : isAngry || leavingAngry ? "#ef4444" : "#000000"}
          emissiveIntensity={highlighted ? 0.35 : isAngry || leavingAngry ? 0.22 : 0}
          roughness={0.6}
        />
      </mesh>
      {/* Arms */}
      <mesh ref={leftArmRef} position={[-0.34, 1.0, 0]} rotation={[0, 0, 0.15]} castShadow>
        <capsuleGeometry args={[0.08, 0.4, 6, 8]} />
        <meshStandardMaterial color={skinColor} roughness={0.65} />
      </mesh>
      <group ref={rightArmGroupRef} position={[0.34, 1.0, 0]} rotation={[0, 0, -0.15]}>
        <mesh castShadow>
          <capsuleGeometry args={[0.08, 0.4, 6, 8]} />
          <meshStandardMaterial color={skinColor} roughness={0.65} />
        </mesh>
        {/* Purchased Lemonade Cup held in hand while walking to seat, sitting & sipping, or leaving */}
        {holdingCup && (
          <group position={[0, -0.22, 0.12]} rotation={[0.78, 0, 0]}>
            <mesh castShadow>
              <cylinderGeometry args={[0.078, 0.06, 0.19, 12]} />
              <meshStandardMaterial
                color="#fef08a"
                transparent
                opacity={0.82}
                roughness={0.2}
              />
            </mesh>
            <mesh position={[0, -0.01, 0]}>
              <cylinderGeometry args={[0.068, 0.054, 0.145, 12]} />
              <meshStandardMaterial
                color="#ffe600"
                emissive="#facc15"
                emissiveIntensity={0.35}
              />
            </mesh>
            <mesh position={[0.022, 0.12, 0]} rotation={[0, 0, -0.2]}>
              <cylinderGeometry args={[0.012, 0.012, 0.14, 8]} />
              <meshStandardMaterial color="#ff2a3a" />
            </mesh>
          </group>
        )}
      </group>
      {/* Head (flushes slightly red when angry) */}
      <mesh position={[0, 1.56, 0]} castShadow>
        <sphereGeometry args={[0.24, 14, 14]} />
        <meshStandardMaterial color={headColor} roughness={0.6} />
      </mesh>
      {/* Hair cap (or Golden VIP Municipal Inspector Crown Hat) */}
      {isVip ? (
        <group position={[0, 1.82, 0]}>
          <mesh castShadow>
            <cylinderGeometry args={[0.24, 0.2, 0.18, 8]} />
            <meshStandardMaterial
              color="#facc15"
              emissive="#eab308"
              emissiveIntensity={0.55}
              metalness={0.55}
              roughness={0.22}
            />
          </mesh>
          <mesh position={[0, 0.12, 0]}>
            <sphereGeometry args={[0.075, 10, 8]} />
            <meshStandardMaterial
              color="#fef08a"
              emissive="#facc15"
              emissiveIntensity={0.8}
            />
          </mesh>
        </group>
      ) : (
        <mesh position={[0, 1.68, -0.03]} castShadow>
          <sphereGeometry args={[0.23, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.55]} />
          <meshStandardMaterial color={hairColor} roughness={0.8} />
        </mesh>
      )}
      {/* Cute Cartoon Eyes */}
      <mesh position={[-0.08, 1.58, 0.21]}>
        <sphereGeometry args={[0.032, 8, 8]} />
        <meshBasicMaterial color="#0f172a" />
      </mesh>
      <mesh position={[0.08, 1.58, 0.21]}>
        <sphereGeometry args={[0.032, 8, 8]} />
        <meshBasicMaterial color="#0f172a" />
      </mesh>
      {/* Angry furrowed eyebrows when impatient */}
      {(isAngry || leavingAngry) && (
        <>
          <mesh position={[-0.08, 1.64, 0.225]} rotation={[0, 0, -0.35]}>
            <boxGeometry args={[0.09, 0.025, 0.02]} />
            <meshBasicMaterial color="#7f1d1d" />
          </mesh>
          <mesh position={[0.08, 1.64, 0.225]} rotation={[0, 0, 0.35]}>
            <boxGeometry args={[0.09, 0.025, 0.02]} />
            <meshBasicMaterial color="#7f1d1d" />
          </mesh>
        </>
      )}

      {/* Floating 3D Lemonade Order Bubble + Requested Custom Add-on Icons above waiting customers */}
      {wantsLemonade && !leavingAngry && (
        <group ref={bubbleRef} position={[0, 2.24, 0]}>
          <mesh>
            <sphereGeometry args={[0.28, 14, 14]} />
            <meshStandardMaterial
              color={isAngry ? "#fee2e2" : "#ffffff"}
              emissive={highlighted ? "#fef08a" : isAngry ? "#ef4444" : "#ffffff"}
              emissiveIntensity={highlighted ? 0.5 : isAngry ? 0.28 : 0.15}
              roughness={0.3}
            />
          </mesh>
          {/* Mini lemonade cup inside bubble */}
          <mesh position={[0, -0.02, 0.22]}>
            <cylinderGeometry args={[0.085, 0.064, 0.19, 12]} />
            <meshStandardMaterial
              color="#ffe600"
              emissive="#facc15"
              emissiveIntensity={0.45}
            />
          </mesh>
          <mesh position={[0.028, 0.09, 0.22]} rotation={[0, 0, -0.2]}>
            <cylinderGeometry args={[0.013, 0.013, 0.13, 8]} />
            <meshStandardMaterial color="#ff2a3a" />
          </mesh>

          {/* Distinct 3D color-coded custom add-on badges flanking the order bubble */}
          {requestedAddons && requestedAddons.length > 0 && (
            <group position={[0, 0.34, 0.18]}>
              {requestedAddons.map((addon, idx) => {
                const offsetX =
                  (idx - (requestedAddons.length - 1) / 2) * 0.22;
                return (
                  <group key={addon} position={[offsetX, 0, 0]}>
                    {addon === "ice" && (
                      <mesh rotation={[0.35, 0.45, 0.2]}>
                        <boxGeometry args={[0.11, 0.11, 0.11]} />
                        <meshStandardMaterial
                          color="#38bdf8"
                          emissive="#7dd3fc"
                          emissiveIntensity={0.45}
                          roughness={0.15}
                        />
                      </mesh>
                    )}
                    {addon === "mint" && (
                      <mesh scale={[1.35, 0.65, 0.85]} rotation={[0.2, 0.3, 0.3]}>
                        <sphereGeometry args={[0.075, 8, 6]} />
                        <meshStandardMaterial
                          color="#22c55e"
                          emissive="#4ade80"
                          emissiveIntensity={0.35}
                          roughness={0.4}
                        />
                      </mesh>
                    )}
                    {addon === "extra_sugar" && (
                      <mesh rotation={[0.2, 0.6, 0.2]}>
                        <octahedronGeometry args={[0.08, 0]} />
                        <meshStandardMaterial
                          color="#f59e0b"
                          emissive="#fde047"
                          emissiveIntensity={0.4}
                          roughness={0.25}
                        />
                      </mesh>
                    )}
                    {addon === "lemon_slice" && (
                      <mesh rotation={[Math.PI / 2, 0, 0]}>
                        <cylinderGeometry args={[0.085, 0.085, 0.025, 12]} />
                        <meshStandardMaterial
                          color="#ffe600"
                          emissive="#facc15"
                          emissiveIntensity={0.45}
                          roughness={0.28}
                        />
                      </mesh>
                    )}
                  </group>
                );
              })}
            </group>
          )}
        </group>
      )}
    </group>
  );
}

function AmbientPedestrian({ person }: { person: StrollerConfig }) {
  const ref = useRef<THREE.Group>(null);
  const phaseRef = useRef(person.startX);

  useFrame((_, delta) => {
    if (!ref.current) return;
    const dt = Math.min(delta, 0.05);
    ref.current.position.x += person.dir * person.speed * dt;
    phaseRef.current += dt * person.speed * 3.2;
    if (person.dir === 1 && ref.current.position.x > 58) {
      ref.current.position.x = -58;
    } else if (person.dir === -1 && ref.current.position.x < -58) {
      ref.current.position.x = 58;
    }
  });

  return (
    <group
      ref={ref}
      position={[person.startX, 0.14, person.sidewalkZ]}
      rotation={[0, person.dir === 1 ? Math.PI / 2 : -Math.PI / 2, 0]}
    >
      <CartoonPersonModel
        shirtColor={person.shirtColor}
        pantsColor={person.pantsColor}
        skinColor={person.skinColor}
        hairColor={person.hairColor}
        phaseRef={phaseRef}
      />
    </group>
  );
}

interface CustomerActorProps {
  customer: CustomerOrderInfo;
  highlighted: boolean;
  servedNonce: number;
  seatOccupancyRef: React.MutableRefObject<Record<string, string | null>>;
  onCustomerArrived: (customerId: string) => void;
  onCustomerFinished: (customerId: string) => void;
  onSeatSound: (kind: "seat_sit" | "seat_stand") => void;
}

type PostPurchasePhase = "walk_to_seat" | "sitting_drink" | "standing_up" | "walk_away";

function WaitingCustomerActor({
  customer,
  highlighted,
  seatOccupancyRef,
  onCustomerArrived,
  onCustomerFinished,
  onSeatSound,
}: CustomerActorProps) {
  const groupRef = useRef<THREE.Group>(null);
  const seatSpec =
    typeof customer.seatIndex === "number" && SEATING_SLOTS[customer.seatIndex]
      ? SEATING_SLOTS[customer.seatIndex]
      : null;
  const standingSlot = CUSTOMER_SLOTS[customer.slotIndex] ?? CUSTOMER_SLOTS[0];
  const waitTargetX = standingSlot.x;
  const waitTargetY = standingSlot.y;
  const waitTargetZ = standingSlot.z;

  const arrivedNotifiedRef = useRef(false);
  const finishedNotifiedRef = useRef(false);
  const postPhaseRef = useRef<PostPurchasePhase>("walk_to_seat");
  const sitTimerRef = useRef(0);
  const sitBlendRef = useRef(0);
  const sipActiveRef = useRef(false);
  const phaseRef = useRef((customer.slotIndex + (customer.seatIndex ?? 0)) * 1.7);

  // Start customer off to the side on the sidewalk and walk smoothly to their counter queue slot
  const spawnX = useMemo(
    () =>
      customer.slotIndex % 2 === 0
        ? -12 - (customer.slotIndex % 4) * 2
        : 12 + (customer.slotIndex % 4) * 2,
    [customer.slotIndex]
  );
  const leaveDir = customer.slotIndex % 2 === 0 ? -1 : 1;

  useEffect(() => {
    arrivedNotifiedRef.current = false;
    finishedNotifiedRef.current = false;
    postPhaseRef.current = "walk_to_seat";
    sitTimerRef.current = 0;
    sitBlendRef.current = 0;
    sipActiveRef.current = false;
    if (groupRef.current) {
      groupRef.current.position.set(spawnX, waitTargetY, 4.1);
    }
  }, [customer.id, spawnX, waitTargetY]);

  const isWaiting = customer.status === "waiting";
  const isLeavingAngry = customer.status === "leaving_angry";
  const isDrinkingAtSeat = customer.status === "drinking_at_seat";
  const isLeavingHappy = customer.status === "leaving_happy";
  const holdingCup = isDrinkingAtSeat || isLeavingHappy;
  const drinkDurationSec = customer.drinkDurationSec ?? 8;

  const patienceRatio = Math.max(0, Math.min(1, customer.patience / 100));
  const isAngry = isWaiting && customer.arrived && customer.patience <= 30;

  useFrame((_, delta) => {
    if (!groupRef.current) return;
    const dt = Math.min(delta, 0.05);
    const pos = groupRef.current.position;

    if (isLeavingAngry) {
      sipActiveRef.current = false;
      sitBlendRef.current = Math.max(0, sitBlendRef.current - dt * 3.5);
      // Storm off angrily along the sidewalk (pays 0 SAR)
      const targetLeaveZ = 4.25;
      const dz = targetLeaveZ - pos.z;
      const vx = leaveDir * 4.6;
      const vz = Math.abs(dz) > 0.1 ? Math.sign(dz) * 3.0 : 0;
      pos.x += vx * dt;
      pos.z += vz * dt;
      groupRef.current.rotation.y = Math.atan2(vx, vz);
      phaseRef.current += dt * 14;
      return;
    }

    // === POST-PURCHASE LIFECYCLE: WALK TO CHAIR -> SIT & DRINK (6..12s) -> RELEASE SEAT & STAND -> LEAVE ===
    if (isDrinkingAtSeat && seatSpec) {
      const pPhase = postPhaseRef.current;

      if (pPhase === "walk_to_seat") {
        sipActiveRef.current = false;
        sitBlendRef.current = Math.max(0, sitBlendRef.current - dt * 3.5);
        const dx = seatSpec.x - pos.x;
        const dz = seatSpec.z - pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.08) {
          const step = Math.min(dist, 3.4 * dt);
          pos.x += (dx / dist) * step;
          pos.z += (dz / dist) * step;
          groupRef.current.rotation.y = Math.atan2(dx, dz);
          phaseRef.current += dt * 8.5;
        } else {
          pos.x = seatSpec.x;
          pos.z = seatSpec.z;
          groupRef.current.rotation.y = seatSpec.rotation;
          sitTimerRef.current = 0;
          postPhaseRef.current = "sitting_drink";
          onSeatSound("seat_sit");
        }
        return;
      }

      if (pPhase === "sitting_drink") {
        pos.x = seatSpec.x;
        pos.z = seatSpec.z;
        groupRef.current.rotation.y = seatSpec.rotation;
        sitBlendRef.current = Math.min(1, sitBlendRef.current + dt * 3.2);
        sipActiveRef.current = sitBlendRef.current > 0.85;
        sitTimerRef.current += dt;
        if (sitTimerRef.current >= drinkDurationSec) {
          // Release seat occupancy immediately inside ref (zero setState in useFrame!)
          if (seatOccupancyRef.current[seatSpec.seatId] === customer.id) {
            seatOccupancyRef.current[seatSpec.seatId] = null;
          }
          sipActiveRef.current = false;
          postPhaseRef.current = "standing_up";
          onSeatSound("seat_stand");
        }
        return;
      }

      if (pPhase === "standing_up") {
        sipActiveRef.current = false;
        sitBlendRef.current = Math.max(0, sitBlendRef.current - dt * 2.8);
        if (sitBlendRef.current <= 0.02) {
          sitBlendRef.current = 0;
          postPhaseRef.current = "walk_away";
        }
        return;
      }

      // walk_away after standing up from seat
      const targetLeaveZ = 4.25;
      const dz = targetLeaveZ - pos.z;
      const exitDir = pos.x < 0 ? -1 : 1;
      const vx = Math.abs(dz) > 0.35 ? exitDir * 1.4 : exitDir * 3.6;
      const vz = Math.abs(dz) > 0.12 ? Math.sign(dz) * 2.8 : 0;
      pos.x += vx * dt;
      pos.z += vz * dt;
      groupRef.current.rotation.y = Math.atan2(vx, vz);
      phaseRef.current += dt * 9.0;

      if (Math.abs(pos.x) > 19 && !finishedNotifiedRef.current) {
        finishedNotifiedRef.current = true;
        onCustomerFinished(customer.id);
      }
      return;
    }

    // === ALL SEATS OCCUPIED: TAKE CUP AND WALK AWAY CALMLY ===
    if (isLeavingHappy) {
      sipActiveRef.current = false;
      sitBlendRef.current = Math.max(0, sitBlendRef.current - dt * 3.5);
      const targetLeaveZ = 4.25;
      const dz = targetLeaveZ - pos.z;
      const vx = Math.abs(dz) > 0.35 ? leaveDir * 1.4 : leaveDir * 3.6;
      const vz = Math.abs(dz) > 0.12 ? Math.sign(dz) * 2.8 : 0;
      pos.x += vx * dt;
      pos.z += vz * dt;
      groupRef.current.rotation.y = Math.atan2(vx, vz);
      phaseRef.current += dt * 9.0;

      if (Math.abs(pos.x) > 19 && !finishedNotifiedRef.current) {
        finishedNotifiedRef.current = true;
        onCustomerFinished(customer.id);
      }
      return;
    }

    // === WAITING IN QUEUE AT KIOSK COUNTER ===
    sipActiveRef.current = false;
    sitBlendRef.current = Math.max(0, sitBlendRef.current - dt * 3.5);
    const dx = waitTargetX - pos.x;
    const dz = waitTargetZ - pos.z;
    const dist = Math.hypot(dx, dz);

    if (dist > 0.08) {
      const speed = 3.6;
      const step = Math.min(dist, speed * dt);
      pos.x += (dx / dist) * step;
      pos.z += (dz / dist) * step;
      groupRef.current.rotation.y = Math.atan2(dx, dz);
      phaseRef.current += dt * 9;
    } else {
      pos.x = waitTargetX;
      pos.z = waitTargetZ;
      groupRef.current.rotation.y = Math.PI;
      phaseRef.current += dt * (isAngry ? 7.5 : 2.4);
      if (!arrivedNotifiedRef.current) {
        arrivedNotifiedRef.current = true;
        onCustomerArrived(customer.id);
      }
    }
  });

  return (
    <group ref={groupRef} position={[spawnX, waitTargetY, 4.1]}>
      <CartoonPersonModel
        shirtColor={customer.shirtColor}
        pantsColor="#1e3a8a"
        skinColor="#fed7aa"
        hairColor="#3b2f2f"
        phaseRef={phaseRef}
        sitBlendRef={sitBlendRef}
        sipActiveRef={sipActiveRef}
        highlighted={highlighted && isWaiting}
        wantsLemonade={isWaiting}
        holdingCup={holdingCup}
        isVip={Boolean(customer.isVip)}
        requestedAddons={customer.requestedAddons}
        isAngry={isAngry}
        leavingAngry={isLeavingAngry}
      />

      {/* Golden Aura Ring under VIP Municipal Inspector */}
      {customer.isVip && isWaiting && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.025, 0]}>
          <ringGeometry args={[0.48, 0.62, 24]} />
          <meshBasicMaterial color="#facc15" />
        </mesh>
      )}

      {/* Patience timer bar (100 -> 0: green -> yellow -> red) & anger '!' indicator ONLY while waiting/angry */}
      {(isWaiting || isLeavingAngry) && (customer.arrived || isLeavingAngry) && (
        <CustomerPatienceHUD
          patience={patienceRatio}
          isAngry={isAngry}
          leavingAngry={isLeavingAngry}
        />
      )}

      {highlighted && isWaiting && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
          <ringGeometry args={[0.55, 0.72, 24]} />
          <meshBasicMaterial color="#4ade80" />
        </mesh>
      )}
    </group>
  );
}

interface TrafficAndCustomersProps {
  customers: CustomerOrderInfo[];
  highlightedCustomerId: string | null;
  servedNonce: number;
  seatOccupancyRef: React.MutableRefObject<Record<string, string | null>>;
  onCustomerArrived: (customerId: string) => void;
  onCustomerFinished: (customerId: string) => void;
  onSeatSound: (kind: "seat_sit" | "seat_stand") => void;
}

export function TrafficAndCustomers({
  customers,
  highlightedCustomerId,
  servedNonce,
  seatOccupancyRef,
  onCustomerArrived,
  onCustomerFinished,
  onSeatSound,
}: TrafficAndCustomersProps) {
  return (
    <group>
      {/* Driving cartoon cars in both lanes */}
      {CAR_FLEET.map((car) => (
        <CartoonCar key={car.id} car={car} />
      ))}

      {/* Strolling ambient pedestrians on both sidewalks */}
      {AMBIENT_STROLLERS.map((p) => (
        <AmbientPedestrian key={p.id} person={p} />
      ))}

      {/* Active customers (ordering at counter, sitting & drinking at café tables, or leaving) */}
      {customers.map((customer) => (
        <WaitingCustomerActor
          key={customer.id}
          customer={customer}
          highlighted={highlightedCustomerId === customer.id}
          servedNonce={servedNonce}
          seatOccupancyRef={seatOccupancyRef}
          onCustomerArrived={onCustomerArrived}
          onCustomerFinished={onCustomerFinished}
          onSeatSound={onSeatSound}
        />
      ))}
    </group>
  );
}
