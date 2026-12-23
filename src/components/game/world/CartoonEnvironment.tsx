"use client";

import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

function createTwoToneGrassTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    // Two close saturated cartoon green shades
    const shadeA = "#38cf3d";
    const shadeB = "#2cbf34";

    ctx.fillStyle = shadeA;
    ctx.fillRect(0, 0, size, size);

    // Subtle crisp alternating lawn bands + soft organic cartoon patches
    const stripeWidth = size / 4;
    ctx.fillStyle = shadeB;
    for (let i = 0; i < 4; i += 2) {
      ctx.fillRect(i * stripeWidth, 0, stripeWidth, size);
    }

    // Subtle cartoon grass tuft accents in deterministic pattern
    ctx.fillStyle = "#4be04f";
    for (let y = 16; y < size; y += 64) {
      for (let x = 20; x < size; x += 64) {
        ctx.beginPath();
        ctx.ellipse(x + ((y * 7) % 23), y, 10, 4, 0.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(32, 32);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface HouseConfig {
  x: number;
  z: number;
  rotY: number;
  wallColor: string;
  roofColor: string;
  doorColor: string;
  width: number;
  height: number;
  depth: number;
}

const NEIGHBORHOOD_HOUSES: HouseConfig[] = [
  // Across the road (facing -Z toward the kiosk)
  { x: -46, z: 25.5, rotY: Math.PI, wallColor: "#ff595e", roofColor: "#7b2cbf", doorColor: "#ffd166", width: 7.2, height: 5.0, depth: 6.4 },
  { x: -32, z: 24.8, rotY: Math.PI, wallColor: "#1982c4", roofColor: "#ff6b35", doorColor: "#fff3b0", width: 6.8, height: 4.6, depth: 6.0 },
  { x: -18, z: 25.2, rotY: Math.PI, wallColor: "#ffbe0b", roofColor: "#ef233c", doorColor: "#118ab2", width: 7.4, height: 5.3, depth: 6.2 },
  { x: -4, z: 24.6, rotY: Math.PI, wallColor: "#06d6a0", roofColor: "#ff4d6d", doorColor: "#ffe66d", width: 6.8, height: 4.8, depth: 6.0 },
  { x: 10, z: 25.4, rotY: Math.PI, wallColor: "#9b5de5", roofColor: "#ff9f1c", doorColor: "#00f5d4", width: 7.2, height: 5.2, depth: 6.4 },
  { x: 24, z: 24.8, rotY: Math.PI, wallColor: "#ff9f1c", roofColor: "#118ab2", doorColor: "#ff595e", width: 6.6, height: 4.6, depth: 6.0 },
  { x: 38, z: 25.5, rotY: Math.PI, wallColor: "#f15bb5", roofColor: "#3a86ff", doorColor: "#ffbe0b", width: 7.4, height: 5.0, depth: 6.2 },
  { x: 52, z: 25.0, rotY: Math.PI, wallColor: "#00bbf9", roofColor: "#fb5607", doorColor: "#fee440", width: 7.0, height: 4.9, depth: 6.2 },
  // Flanking houses on the kiosk side (shifted right to give a clear sightline to the Barn Warehouse)
  { x: -24, z: -7.5, rotY: 0, wallColor: "#ff758f", roofColor: "#00a8e8", doorColor: "#ffd166", width: 6.8, height: 4.7, depth: 6.0 },
  { x: -40, z: -8.0, rotY: 0, wallColor: "#4cc9f0", roofColor: "#f72585", doorColor: "#ffbe0b", width: 7.2, height: 5.1, depth: 6.2 },
  { x: 36, z: -7.5, rotY: 0, wallColor: "#ffd166", roofColor: "#ef476f", doorColor: "#118ab2", width: 7.0, height: 4.8, depth: 6.0 },
  { x: 52, z: -8.0, rotY: 0, wallColor: "#72efdd", roofColor: "#ff6b35", doorColor: "#9b5de5", width: 7.2, height: 5.0, depth: 6.2 },
];

const TREE_SPOTS: Array<{ x: number; z: number; scale: number; tint: string }> = [
  { x: -11, z: -3.5, scale: 1.15, tint: "#1fd655" },
  { x: -16, z: 0.5, scale: 0.95, tint: "#22c55e" },
  { x: -32, z: -2.0, scale: 1.25, tint: "#16a34a" },
  { x: 11.5, z: -2.5, scale: 1.15, tint: "#22c55e" },
  { x: 16.5, z: -3.5, scale: 0.95, tint: "#1fd655" },
  { x: 30, z: -2.0, scale: 1.25, tint: "#16a34a" },
  { x: -10, z: -12, scale: 1.35, tint: "#22c55e" },
  { x: -7.5, z: -19, scale: 1.25, tint: "#1fd655" },
  { x: 8.2, z: -16.5, scale: 1.3, tint: "#1fd655" },
  { x: 7.5, z: -23, scale: 1.2, tint: "#22c55e" },
  { x: 30, z: -16, scale: 1.2, tint: "#16a34a" },
  { x: -5, z: -27, scale: 1.3, tint: "#16a34a" },
  { x: 5.5, z: -27.5, scale: 1.35, tint: "#22c55e" },
  // Across the street between houses
  { x: -39, z: 20.8, scale: 1.1, tint: "#22c55e" },
  { x: -25, z: 20.5, scale: 1.2, tint: "#1fd655" },
  { x: -11, z: 20.8, scale: 1.05, tint: "#16a34a" },
  { x: 3, z: 20.6, scale: 1.15, tint: "#22c55e" },
  { x: 17, z: 20.8, scale: 1.25, tint: "#1fd655" },
  { x: 31, z: 20.5, scale: 1.1, tint: "#16a34a" },
  { x: 45, z: 20.8, scale: 1.2, tint: "#22c55e" },
];

const MOUNTAINS: Array<{
  x: number;
  z: number;
  radius: number;
  height: number;
  color: string;
  snowCap: boolean;
}> = [
  { x: -95, z: 78, radius: 34, height: 42, color: "#3b82f6", snowCap: true },
  { x: -55, z: 86, radius: 40, height: 54, color: "#4f46e5", snowCap: true },
  { x: -12, z: 82, radius: 36, height: 46, color: "#0ea5e9", snowCap: true },
  { x: 30, z: 88, radius: 42, height: 58, color: "#6366f1", snowCap: true },
  { x: 74, z: 80, radius: 38, height: 48, color: "#2563eb", snowCap: true },
  { x: 108, z: 54, radius: 34, height: 38, color: "#0284c7", snowCap: false },
  { x: -112, z: 45, radius: 32, height: 36, color: "#0284c7", snowCap: false },
  // Lower foreground emerald hills in front of mountains
  { x: -72, z: 62, radius: 28, height: 22, color: "#10b981", snowCap: false },
  { x: -28, z: 66, radius: 32, height: 24, color: "#059669", snowCap: false },
  { x: 18, z: 64, radius: 30, height: 21, color: "#14b8a6", snowCap: false },
  { x: 60, z: 62, radius: 28, height: 23, color: "#10b981", snowCap: false },
  // Behind the kiosk so 360° horizon looks complete
  { x: -50, z: -76, radius: 38, height: 42, color: "#3b82f6", snowCap: true },
  { x: 6, z: -84, radius: 44, height: 50, color: "#4f46e5", snowCap: true },
  { x: 64, z: -74, radius: 36, height: 40, color: "#0ea5e9", snowCap: true },
];

const CLOUDS: Array<{ x: number; y: number; z: number; scale: number; speed: number }> = [
  { x: -45, y: 34, z: 48, scale: 1.5, speed: 0.45 },
  { x: -8, y: 38, z: 58, scale: 1.9, speed: 0.35 },
  { x: 32, y: 33, z: 44, scale: 1.4, speed: 0.5 },
  { x: 68, y: 37, z: 55, scale: 1.7, speed: 0.38 },
  { x: -28, y: 36, z: -36, scale: 1.6, speed: 0.42 },
  { x: 26, y: 35, z: -42, scale: 1.5, speed: 0.36 },
];

function CartoonHouse({ house }: { house: HouseConfig }) {
  return (
    <group position={[house.x, 0, house.z]} rotation={[0, house.rotY, 0]}>
      {/* Foundation plinth */}
      <mesh position={[0, 0.2, 0]} receiveShadow>
        <boxGeometry args={[house.width + 0.4, 0.4, house.depth + 0.4]} />
        <meshStandardMaterial color="#f1f5f9" roughness={0.85} />
      </mesh>
      {/* Main walls */}
      <mesh position={[0, 0.4 + house.height / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[house.width, house.height, house.depth]} />
        <meshStandardMaterial color={house.wallColor} roughness={0.7} />
      </mesh>
      {/* Pitched pyramid/gable cartoon roof */}
      <mesh
        position={[0, 0.4 + house.height + 1.45, 0]}
        rotation={[0, Math.PI / 4, 0]}
        castShadow
      >
        <coneGeometry args={[Math.max(house.width, house.depth) * 0.78, 3.0, 4]} />
        <meshStandardMaterial color={house.roofColor} roughness={0.65} />
      </mesh>
      {/* Chimney */}
      <mesh
        position={[house.width * 0.25, house.height + 1.8, -house.depth * 0.15]}
        castShadow
      >
        <boxGeometry args={[0.75, 1.9, 0.75]} />
        <meshStandardMaterial color="#e63946" roughness={0.8} />
      </mesh>
      {/* Front door */}
      <mesh position={[0, 1.35, house.depth / 2 + 0.06]}>
        <boxGeometry args={[1.2, 2.0, 0.12]} />
        <meshStandardMaterial color={house.doorColor} roughness={0.6} />
      </mesh>
      {/* Door knob */}
      <mesh position={[0.38, 1.3, house.depth / 2 + 0.15]}>
        <sphereGeometry args={[0.09, 10, 10]} />
        <meshStandardMaterial color="#fde047" metalness={0.4} roughness={0.3} />
      </mesh>
      {/* Two bright cartoon windows on front */}
      {[-1.9, 1.9].map((wx) => (
        <group key={wx} position={[wx, 2.6, house.depth / 2 + 0.05]}>
          <mesh>
            <boxGeometry args={[1.35, 1.35, 0.12]} />
            <meshStandardMaterial color="#ffffff" roughness={0.5} />
          </mesh>
          <mesh position={[0, 0, 0.04]}>
            <boxGeometry args={[1.05, 1.05, 0.08]} />
            <meshStandardMaterial color="#7dd3fc" roughness={0.2} metalness={0.1} />
          </mesh>
        </group>
      ))}
      {/* Front yard cute picket posts */}
      {[-2.8, -1.6, 1.6, 2.8].map((px) => (
        <mesh key={px} position={[px, 0.55, house.depth / 2 + 2.1]} castShadow>
          <boxGeometry args={[0.2, 1.1, 0.2]} />
          <meshStandardMaterial color="#ffffff" roughness={0.7} />
        </mesh>
      ))}
      <mesh position={[-2.2, 0.65, house.depth / 2 + 2.1]}>
        <boxGeometry args={[1.4, 0.16, 0.1]} />
        <meshStandardMaterial color="#ffffff" roughness={0.7} />
      </mesh>
      <mesh position={[2.2, 0.65, house.depth / 2 + 2.1]}>
        <boxGeometry args={[1.4, 0.16, 0.1]} />
        <meshStandardMaterial color="#ffffff" roughness={0.7} />
      </mesh>
    </group>
  );
}

function CartoonTree({
  x,
  z,
  scale,
  tint,
}: {
  x: number;
  z: number;
  scale: number;
  tint: string;
}) {
  return (
    <group position={[x, 0, z]} scale={scale}>
      <mesh position={[0, 1.4, 0]} castShadow>
        <cylinderGeometry args={[0.28, 0.42, 2.8, 8]} />
        <meshStandardMaterial color="#8d5524" roughness={0.85} />
      </mesh>
      <mesh position={[0, 3.3, 0]} castShadow>
        <dodecahedronGeometry args={[1.55, 1]} />
        <meshStandardMaterial color={tint} roughness={0.65} />
      </mesh>
      <mesh position={[0.9, 2.8, 0.5]} castShadow>
        <dodecahedronGeometry args={[1.05, 1]} />
        <meshStandardMaterial color="#4ade80" roughness={0.65} />
      </mesh>
      <mesh position={[-0.85, 2.9, -0.45]} castShadow>
        <dodecahedronGeometry args={[1.1, 1]} />
        <meshStandardMaterial color={tint} roughness={0.65} />
      </mesh>
    </group>
  );
}

function StreetLamp({ x, z }: { x: number; z: number }) {
  return (
    <group position={[x, 0.14, z]}>
      <mesh position={[0, 2.4, 0]} castShadow>
        <cylinderGeometry args={[0.09, 0.14, 4.8, 8]} />
        <meshStandardMaterial color="#334155" roughness={0.5} />
      </mesh>
      <mesh position={[0, 4.95, 0]}>
        <sphereGeometry args={[0.32, 12, 12]} />
        <meshStandardMaterial
          color="#fef08a"
          emissive="#facc15"
          emissiveIntensity={0.6}
        />
      </mesh>
    </group>
  );
}

export function CartoonEnvironment() {
  const grassTexture = useMemo(() => createTwoToneGrassTexture(), []);
  const cloudsRef = useRef<THREE.Group>(null);

  useFrame((_, delta) => {
    if (!cloudsRef.current) return;
    cloudsRef.current.children.forEach((child, idx) => {
      const cfg = CLOUDS[idx];
      if (!cfg) return;
      child.position.x += cfg.speed * delta;
      if (child.position.x > 95) {
        child.position.x = -95;
      }
    });
  });

  const roadDashXs = useMemo(() => {
    const arr: number[] = [];
    for (let x = -114; x <= 114; x += 6) {
      arr.push(x);
    }
    return arr;
  }, []);

  const lampXs = useMemo(() => [-44, -22, -8, 10, 26, 46], []);

  return (
    <group>
      {/* Two-tone saturated green grass ground */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow>
        <planeGeometry args={[280, 280]} />
        <meshStandardMaterial map={grassTexture} roughness={0.9} />
      </mesh>

      {/* Long Asphalt Road (z: 5.4 to 15.0, center z = 10.2) */}
      <mesh position={[0, 0.03, 10.2]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[240, 9.6]} />
        <meshStandardMaterial color="#333a45" roughness={0.92} />
      </mesh>

      {/* White road edge stripes */}
      <mesh position={[0, 0.045, 5.7]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[240, 0.18]} />
        <meshStandardMaterial color="#f8fafc" roughness={0.7} />
      </mesh>
      <mesh position={[0, 0.045, 14.7]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[240, 0.18]} />
        <meshStandardMaterial color="#f8fafc" roughness={0.7} />
      </mesh>

      {/* Bright yellow dashed center line */}
      {roadDashXs.map((dx) => (
        <mesh
          key={dx}
          position={[dx, 0.05, 10.2]}
          rotation={[-Math.PI / 2, 0, 0]}
        >
          <planeGeometry args={[3.1, 0.28]} />
          <meshStandardMaterial
            color="#ffd60a"
            emissive="#facc15"
            emissiveIntensity={0.12}
            roughness={0.5}
          />
        </mesh>
      ))}

      {/* Near Sidewalk (kiosk side, z: 2.5 to 5.4) */}
      <mesh position={[0, 0.07, 3.95]} receiveShadow>
        <boxGeometry args={[240, 0.14, 2.9]} />
        <meshStandardMaterial color="#e5e7eb" roughness={0.85} />
      </mesh>
      {/* Near Curb */}
      <mesh position={[0, 0.085, 5.32]} receiveShadow>
        <boxGeometry args={[240, 0.17, 0.22]} />
        <meshStandardMaterial color="#cbd5e1" roughness={0.8} />
      </mesh>

      {/* Far Sidewalk (neighborhood side, z: 15.0 to 17.9) */}
      <mesh position={[0, 0.07, 16.45]} receiveShadow>
        <boxGeometry args={[240, 0.14, 2.9]} />
        <meshStandardMaterial color="#e5e7eb" roughness={0.85} />
      </mesh>
      {/* Far Curb */}
      <mesh position={[0, 0.085, 15.08]} receiveShadow>
        <boxGeometry args={[240, 0.17, 0.22]} />
        <meshStandardMaterial color="#cbd5e1" roughness={0.8} />
      </mesh>

      {/* Cozy warm paving mat around the kiosk & shop */}
      <mesh position={[0.6, 0.015, 0.25]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[12.5, 5.2]} />
        <meshStandardMaterial color="#fde68a" roughness={0.9} />
      </mesh>

      {/* Clear dedicated walking path from kiosk back to the giant lemon mountain (~23 units) */}
      <group>
        {/* Main warm sandy trail */}
        <mesh position={[0, 0.02, -11.4]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <planeGeometry args={[3.4, 18.6]} />
          <meshStandardMaterial color="#fcd34d" roughness={0.92} />
        </mesh>
        {/* Path left & right wooden curb edges */}
        <mesh position={[-1.78, 0.06, -11.4]} receiveShadow castShadow>
          <boxGeometry args={[0.18, 0.12, 18.4]} />
          <meshStandardMaterial color="#b45309" roughness={0.8} />
        </mesh>
        <mesh position={[1.78, 0.06, -11.4]} receiveShadow castShadow>
          <boxGeometry args={[0.18, 0.12, 18.4]} />
          <meshStandardMaterial color="#b45309" roughness={0.8} />
        </mesh>
        {/* Crisp cartoon stepping stones along the walkway */}
        {[-3.8, -5.8, -7.8, -9.8, -11.8, -13.8, -15.8, -17.8, -19.5].map((sz, i) => (
          <mesh
            key={`step-${sz}`}
            position={[i % 2 === 0 ? -0.35 : 0.35, 0.03, sz]}
            rotation={[-Math.PI / 2, 0, (i % 3 - 1) * 0.08]}
            receiveShadow
          >
            <planeGeometry args={[1.65, 1.05]} />
            <meshStandardMaterial color="#fef3c7" roughness={0.85} />
          </mesh>
        ))}
        {/* Guide posts with glowing yellow toppers flanking the lemon trail */}
        {[-5.5, -10.5, -15.5, -19.8].map((pz) => (
          <group key={`post-${pz}`}>
            {[-2.15, 2.15].map((px) => (
              <group key={px} position={[px, 0, pz]}>
                <mesh position={[0, 0.45, 0]} castShadow>
                  <cylinderGeometry args={[0.1, 0.12, 0.9, 8]} />
                  <meshStandardMaterial color="#92400e" roughness={0.8} />
                </mesh>
                <mesh position={[0, 0.96, 0]}>
                  <sphereGeometry args={[0.14, 10, 10]} />
                  <meshStandardMaterial
                    color="#fde047"
                    emissive="#facc15"
                    emissiveIntensity={0.45}
                  />
                </mesh>
              </group>
            ))}
          </group>
        ))}
        {/* Circular plaza pad under the giant lemon mountain */}
        <mesh position={[0, 0.018, -22.5]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <circleGeometry args={[3.6, 28]} />
          <meshStandardMaterial color="#fde68a" roughness={0.9} />
        </mesh>
      </group>

      {/* Clear farm trail connecting the kiosk/gear table directly to the distant Barn Warehouse */}
      <group>
        {/* Horizontal spur from kiosk right side (x: 4.5 -> 21, z: -6.2) */}
        <mesh position={[12.8, 0.022, -6.2]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <planeGeometry args={[17.8, 3.0]} />
          <meshStandardMaterial color="#f5d08a" roughness={0.92} />
        </mesh>
        {/* Connector from kiosk pad down to spur (x: 4.8, z: -1.8 -> -6.2) */}
        <mesh position={[4.8, 0.022, -4.0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <planeGeometry args={[3.0, 4.8]} />
          <meshStandardMaterial color="#f5d08a" roughness={0.92} />
        </mesh>
        {/* Straight approach into the wide open barn doorway (x: 21, z: -6.2 -> -15.4) */}
        <mesh position={[21, 0.022, -10.8]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <planeGeometry args={[3.6, 10.2]} />
          <meshStandardMaterial color="#f5d08a" roughness={0.92} />
        </mesh>
        {/* Stepping stones leading to the Barn Warehouse */}
        {[7.2, 10.2, 13.2, 16.2, 19.2].map((sx, idx) => (
          <mesh
            key={`barn-step-x-${sx}`}
            position={[sx, 0.032, -6.2 + (idx % 2 === 0 ? -0.25 : 0.25)]}
            rotation={[-Math.PI / 2, 0, 0.05 * (idx % 2 === 0 ? 1 : -1)]}
            receiveShadow
          >
            <planeGeometry args={[1.35, 0.95]} />
            <meshStandardMaterial color="#fef3c7" roughness={0.85} />
          </mesh>
        ))}
        {[-8.4, -10.8, -13.2].map((sz, idx) => (
          <mesh
            key={`barn-step-z-${sz}`}
            position={[21 + (idx % 2 === 0 ? -0.3 : 0.3), 0.032, sz]}
            rotation={[-Math.PI / 2, 0, 0]}
            receiveShadow
          >
            <planeGeometry args={[1.45, 0.95]} />
            <meshStandardMaterial color="#fef3c7" roughness={0.85} />
          </mesh>
        ))}
        {/* Wooden guide fence posts along the barn approach */}
        {[-8.5, -12.2].map((pz) => (
          <group key={`barn-post-${pz}`}>
            {[18.8, 23.2].map((px) => (
              <group key={px} position={[px, 0, pz]}>
                <mesh position={[0, 0.45, 0]} castShadow>
                  <cylinderGeometry args={[0.1, 0.12, 0.9, 8]} />
                  <meshStandardMaterial color="#92400e" roughness={0.8} />
                </mesh>
                <mesh position={[0, 0.95, 0]}>
                  <sphereGeometry args={[0.13, 8, 8]} />
                  <meshStandardMaterial
                    color="#fb923c"
                    emissive="#f97316"
                    emissiveIntensity={0.35}
                  />
                </mesh>
              </group>
            ))}
          </group>
        ))}
      </group>

      {/* Colorful Cartoon Houses */}
      {NEIGHBORHOOD_HOUSES.map((house, idx) => (
        <CartoonHouse key={idx} house={house} />
      ))}

      {/* Cartoon Trees */}
      {TREE_SPOTS.map((tree, idx) => (
        <CartoonTree
          key={idx}
          x={tree.x}
          z={tree.z}
          scale={tree.scale}
          tint={tree.tint}
        />
      ))}

      {/* Street Lamps along sidewalks */}
      {lampXs.map((lx) => (
        <group key={lx}>
          <StreetLamp x={lx} z={5.05} />
          <StreetLamp x={lx + 6} z={15.35} />
        </group>
      ))}

      {/* Distant Cartoon Mountains & Hills */}
      {MOUNTAINS.map((m, idx) => (
        <group key={idx} position={[m.x, 0, m.z]}>
          <mesh position={[0, m.height / 2 - 1, 0]}>
            <coneGeometry args={[m.radius, m.height, 6]} />
            <meshStandardMaterial color={m.color} roughness={0.85} flatShading />
          </mesh>
          {m.snowCap && (
            <mesh position={[0, m.height * 0.8 - 1, 0]}>
              <coneGeometry args={[m.radius * 0.3, m.height * 0.3, 6]} />
              <meshStandardMaterial color="#f8fafc" roughness={0.6} flatShading />
            </mesh>
          )}
        </group>
      ))}

      {/* Bright Cartoon Sun */}
      <mesh position={[55, 56, 75]}>
        <sphereGeometry args={[8.5, 20, 20]} />
        <meshBasicMaterial color="#fde047" />
      </mesh>

      {/* Drifting Cartoon Clouds */}
      <group ref={cloudsRef}>
        {CLOUDS.map((c, idx) => (
          <group key={idx} position={[c.x, c.y, c.z]} scale={c.scale}>
            <mesh position={[0, 0, 0]}>
              <sphereGeometry args={[2.3, 12, 12]} />
              <meshStandardMaterial color="#ffffff" roughness={0.9} />
            </mesh>
            <mesh position={[2.1, -0.35, 0.2]}>
              <sphereGeometry args={[1.8, 12, 12]} />
              <meshStandardMaterial color="#ffffff" roughness={0.9} />
            </mesh>
            <mesh position={[-2.1, -0.4, -0.2]}>
              <sphereGeometry args={[1.7, 12, 12]} />
              <meshStandardMaterial color="#ffffff" roughness={0.9} />
            </mesh>
            <mesh position={[0.6, 0.9, -0.3]}>
              <sphereGeometry args={[1.5, 12, 12]} />
              <meshStandardMaterial color="#ffffff" roughness={0.9} />
            </mesh>
          </group>
        ))}
      </group>
    </group>
  );
}
