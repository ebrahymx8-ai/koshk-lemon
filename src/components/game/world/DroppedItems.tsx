"use client";

import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { DroppedItem } from "@/types/game";

function DroppedItemActor({
  item,
  highlighted,
}: {
  item: DroppedItem;
  highlighted: boolean;
}) {
  const spinRef = useRef<THREE.Group>(null);

  useFrame(({ clock }) => {
    if (!spinRef.current) return;
    const t = clock.getElapsedTime();
    spinRef.current.rotation.y = t * 1.1;
    spinRef.current.position.y = 0.12 + Math.sin(t * 3 + item.position[0]) * 0.03;
  });

  const visualCount = Math.min(3, Math.max(1, item.count));

  return (
    <group position={[item.position[0], 0.02, item.position[2]]}>
      {/* Ground shadow / highlight ring */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.015, 0]}>
        <ringGeometry args={[0.24, highlighted ? 0.36 : 0.3, 20]} />
        <meshBasicMaterial
          color={highlighted ? "#fde047" : "#ffffff"}
          transparent
          opacity={highlighted ? 0.95 : 0.45}
        />
      </mesh>

      <group ref={spinRef} position={[0, 0.12, 0]}>
        {item.itemType === "whole_lemon" && (
          <group>
            {Array.from({ length: visualCount }).map((_, idx) => {
              const ox = visualCount === 1 ? 0 : (idx - (visualCount - 1) / 2) * 0.16;
              const oz = idx % 2 === 0 ? 0.04 : -0.05;
              return (
                <group key={idx} position={[ox, 0.02, oz]}>
                  <mesh scale={[1.25, 0.9, 0.9]} castShadow>
                    <sphereGeometry args={[0.11, 12, 10]} />
                    <meshStandardMaterial
                      color="#ffe600"
                      emissive={highlighted ? "#facc15" : "#000000"}
                      emissiveIntensity={highlighted ? 0.4 : 0}
                      roughness={0.32}
                    />
                  </mesh>
                  <mesh position={[0.09, 0.08, 0]} rotation={[0, 0, -0.5]}>
                    <sphereGeometry args={[0.04, 8, 8]} />
                    <meshStandardMaterial color="#22c55e" roughness={0.4} />
                  </mesh>
                </group>
              );
            })}
          </group>
        )}

        {item.itemType === "cut_lemon" && (
          <group>
            <mesh position={[-0.07, 0, 0]} rotation={[0.2, 0, 0.1]} castShadow>
              <cylinderGeometry args={[0.095, 0.075, 0.065, 14]} />
              <meshStandardMaterial
                color="#fef08a"
                emissive={highlighted ? "#facc15" : "#000000"}
                emissiveIntensity={highlighted ? 0.4 : 0}
                roughness={0.3}
              />
            </mesh>
            <mesh position={[0.08, 0.02, -0.03]} rotation={[0.15, 0.3, -0.2]} castShadow>
              <cylinderGeometry args={[0.095, 0.075, 0.065, 14]} />
              <meshStandardMaterial
                color="#ffe600"
                emissive={highlighted ? "#facc15" : "#000000"}
                emissiveIntensity={highlighted ? 0.4 : 0}
                roughness={0.3}
              />
            </mesh>
          </group>
        )}

        {item.itemType === "lemonade_cup" && (
          <group position={[0, 0.05, 0]}>
            <mesh castShadow>
              <cylinderGeometry args={[0.095, 0.072, 0.22, 16]} />
              <meshStandardMaterial
                color="#fef9c3"
                transparent
                opacity={0.78}
                roughness={0.18}
              />
            </mesh>
            <mesh position={[0, -0.015, 0]}>
              <cylinderGeometry args={[0.084, 0.064, 0.17, 16]} />
              <meshStandardMaterial
                color="#ffe600"
                emissive="#facc15"
                emissiveIntensity={highlighted ? 0.6 : 0.3}
              />
            </mesh>
            <mesh position={[0.028, 0.13, 0]} rotation={[0, 0, -0.2]}>
              <cylinderGeometry args={[0.014, 0.014, 0.17, 8]} />
              <meshStandardMaterial color="#ff2a3a" />
            </mesh>
          </group>
        )}
      </group>
    </group>
  );
}

interface DroppedItemsProps {
  items: DroppedItem[];
  highlightedId: string | null;
}

export function DroppedItems({ items, highlightedId }: DroppedItemsProps) {
  if (items.length === 0) return null;

  return (
    <group>
      {items.map((item) => (
        <DroppedItemActor
          key={item.id}
          item={item}
          highlighted={highlightedId === item.id}
        />
      ))}
    </group>
  );
}
