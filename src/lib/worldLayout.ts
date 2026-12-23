export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export const WORLD_BOUNDS = {
  minX: -36,
  maxX: 36,
  minZ: -30,
  maxZ: 17.2,
};

export const PLAYER_SPAWN: Vec3 = { x: 0, y: 1.68, z: -0.65 };

export const STATION_POSITIONS = {
  lemonPile: { x: 0, y: 1.6, z: -22.5 } as Vec3,
  cuttingBoard: { x: -1.25, y: 1.06, z: 1.15 } as Vec3,
  juicer: { x: 0, y: 1.12, z: 1.15 } as Vec3,
  cupsStation: { x: 1.25, y: 1.08, z: 1.15 } as Vec3,
  shopCorner: { x: 4.35, y: 1.25, z: 0.85 } as Vec3,
};

export const CUSTOMER_SLOTS: Vec3[] = [
  { x: -1.4, y: 0.14, z: 2.55 },
  { x: -0.47, y: 0.14, z: 2.55 },
  { x: 0.47, y: 0.14, z: 2.55 },
  { x: 1.4, y: 0.14, z: 2.55 },
];

export interface ObstacleBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

// Axis-aligned collision boxes for the player (with small player radius added in controller)
export const WORLD_OBSTACLES: ObstacleBox[] = [
  // Main kiosk counter
  { minX: -2.45, maxX: 2.45, minZ: 0.58, maxZ: 1.78 },
  // Giant 100,000-lemon pyramidal mountain ~23.6 units behind the kiosk
  { minX: -2.45, maxX: 2.45, minZ: -24.95, maxZ: -20.05 },
  // Shop corner stall
  { minX: 3.15, maxX: 5.55, minZ: 0.05, maxZ: 1.75 },
];
