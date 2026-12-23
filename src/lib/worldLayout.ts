export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export const WORLD_BOUNDS = {
  minX: -36,
  maxX: 38,
  minZ: -32,
  maxZ: 17.2,
};

export const PLAYER_SPAWN: Vec3 = { x: 0, y: 1.68, z: -0.65 };

// Distant large wooden cow-barn warehouse center (wide open door faces +Z at z = -15.5)
export const SHOP_BARN_CENTER: Vec3 = { x: 21, y: 0, z: -20 };

// Kiosk Gear Table placed right beside the kiosk counter for purchased item display & pick/place
export const GEAR_TABLE_CENTER: Vec3 = { x: 4.35, y: 0, z: 1.05 };
export const GEAR_TABLE_TOP_Y = 1.02;

export const STATION_POSITIONS = {
  lemonPile: { x: 0, y: 1.6, z: -22.5 } as Vec3,
  cuttingBoard: { x: -1.25, y: 1.06, z: 1.15 } as Vec3,
  juicer: { x: 0, y: 1.12, z: 1.15 } as Vec3,
  cupsStation: { x: 1.25, y: 1.08, z: 1.15 } as Vec3,
  // Shop interaction counter inside the distant barn warehouse
  shopCorner: { x: 21, y: 1.35, z: -20.6 } as Vec3,
  // Gear Table right beside the kiosk
  gearTable: { x: 4.35, y: 1.1, z: 1.05 } as Vec3,
};

/**
 * Computes deterministic tabletop world position for a purchased item slot on the Gear Table.
 * Supports up to 24 neatly spaced items across two rows on top (and lower shelf overflow).
 */
export function getGearTableSlotWorldPos(slotIndex: number): [number, number, number] {
  const safe = Math.max(0, slotIndex);
  const cols = 6;
  const layer = Math.floor(safe / (cols * 2));
  const inLayer = safe % (cols * 2);
  const row = Math.floor(inLayer / cols);
  const col = inLayer % cols;

  const localX = -1.05 + col * 0.42;
  const localZ = row === 0 ? -0.24 : 0.24;
  const y = layer === 0 ? GEAR_TABLE_TOP_Y : 0.46;
  return [
    GEAR_TABLE_CENTER.x + localX,
    y,
    GEAR_TABLE_CENTER.z + localZ,
  ];
}

// 9 non-overlapping standing customer slots distributed neatly around the kiosk front & queue
export const CUSTOMER_SLOTS: Vec3[] = [
  { x: -1.65, y: 0.14, z: 2.48 },
  { x: -0.55, y: 0.14, z: 2.48 },
  { x: 0.55, y: 0.14, z: 2.48 },
  { x: 1.65, y: 0.14, z: 2.48 },
  { x: -1.65, y: 0.14, z: 3.55 },
  { x: -0.55, y: 0.14, z: 3.55 },
  { x: 0.55, y: 0.14, z: 3.55 },
  { x: 1.65, y: 0.14, z: 3.55 },
  { x: -2.68, y: 0.14, z: 2.48 },
];

export interface SeatSlotSpec {
  x: number;
  y: number;
  z: number;
  facingY: number;
  tableIndex: number;
}

// Paid customer patio tables (Level 1 unlocks table 0 -> 3 seats; Level 2 unlocks table 1 -> 6 seats)
export const SEATING_TABLES: Vec3[] = [
  { x: -5.4, y: 0, z: 1.45 },
  { x: 7.55, y: 0, z: 1.45 },
];

export const SEATING_SLOTS: SeatSlotSpec[] = [
  // Table 0 (Left patio — Level 1)
  { x: -5.4, y: 0.14, z: 2.32, facingY: Math.PI, tableIndex: 0 },
  { x: -6.28, y: 0.14, z: 1.45, facingY: Math.PI / 2, tableIndex: 0 },
  { x: -4.52, y: 0.14, z: 1.45, facingY: -Math.PI / 2, tableIndex: 0 },
  // Table 1 (Right patio — Level 2)
  { x: 7.55, y: 0.14, z: 2.32, facingY: Math.PI, tableIndex: 1 },
  { x: 6.67, y: 0.14, z: 1.45, facingY: Math.PI / 2, tableIndex: 1 },
  { x: 8.43, y: 0.14, z: 1.45, facingY: -Math.PI / 2, tableIndex: 1 },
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
  // Kiosk Gear Table right next to the kiosk
  { minX: 2.9, maxX: 5.8, minZ: 0.45, maxZ: 1.65 },
  // Giant 100,000-lemon pyramidal mountain ~23.6 units behind the kiosk
  { minX: -2.45, maxX: 2.45, minZ: -24.95, maxZ: -20.05 },
  // Distant Large Barn Warehouse walls (leaves wide open 4.4m doorway at x: 18.8..23.2, z: -15.5)
  // Back wall
  { minX: 15.2, maxX: 26.8, minZ: -24.8, maxZ: -24.0 },
  // Left wall
  { minX: 15.2, maxX: 16.0, minZ: -24.6, maxZ: -15.4 },
  // Right wall
  { minX: 26.0, maxX: 26.8, minZ: -24.6, maxZ: -15.4 },
  // Front-left wall wing
  { minX: 15.2, maxX: 18.8, minZ: -16.0, maxZ: -15.2 },
  // Front-right wall wing
  { minX: 23.2, maxX: 26.8, minZ: -16.0, maxZ: -15.2 },
  // Interior shop counter inside the barn
  { minX: 18.9, maxX: 23.1, minZ: -22.2, maxZ: -20.8 },
];
