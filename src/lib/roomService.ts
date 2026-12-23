import {
  addDoc,
  collection,
  doc,
  onSnapshot,
  runTransaction,
  setDoc,
  type Unsubscribe,
} from "firebase/firestore";
import { getFirebaseDb, isFirebaseConfigured } from "@/lib/firebase";
import {
  DEFAULT_ACTIVE_BRANCH_ID,
  INITIAL_LEMON_PILE,
  MAX_ROOM_PLAYERS,
  createInitialAddonStock,
  createInitialBranches,
  getSeatingLevel,
  normalizeActiveBranchId,
  normalizeAddonList,
} from "@/lib/shopCatalog";
import type {
  AddonStockMap,
  BranchId,
  BranchesMap,
  CarrierWorkerSyncPayload,
  DayPhase,
  HeldItem,
  LocalSaveSnapshot,
  PurchasedGearMap,
  RoomPlayer,
  RoomState,
  ShopItemId,
  TouchScaleSettings,
  VoiceSignalMessage,
} from "@/types/game";

const LOCAL_STORAGE_PREFIX = "koshk-lemon-room:";
const LOCAL_SAVE_KEY = "koshk-lemon-local-save-v3";
const LEGACY_LOCAL_SAVE_KEY = "koshk-lemon-local-save-v2";
const TOUCH_SCALE_STORAGE_KEY = "koshk-lemon-touch-scale-v1";
const BROADCAST_CHANNEL_NAME = "koshk-lemon-rooms-v1";
const PRESENCE_CHANNEL_NAME = "koshk-lemon-presence-v1";
const CARRIER_CHANNEL_NAME = "koshk-lemon-carrier-v1";
const CARRIER_PRESENCE_DOC_ID = "_carrier_worker";
const VOICE_SIGNAL_CHANNEL_NAME = "koshk-lemon-voice-signals-v1";
const PLAYER_COLORS = ["#ef4444", "#3b82f6", "#10b981"];

export const HEARTBEAT_INTERVAL_MS = 12_000;
export const PLAYER_STALE_TIMEOUT_MS = 35_000;
export const OFFLINE_GRACE_MS = 8_000;
export const HOST_LEFT_CLOSED_REASON = "تم إغلاق الغرفة لأن المضيف غادر";

export interface PlayerPresencePayload {
  playerId: string;
  position: [number, number, number];
  velocity: [number, number];
  rotationY: number;
  moving: boolean;
  micMuted: boolean;
  heldItem?: HeldItem;
  tool?: "none" | "scoop" | "basket";
  equippedGearId?: ShopItemId | null;
  pickNonce?: number;
  online: boolean;
  lastSeen: number;
  kicked?: boolean;
  updatedAt: number;
  receivedAt?: number;
}

export function generateRoomCode(): string {
  return String(Math.floor(1000 + Math.random() * 9000));
}

export function createLocalPlayerId(): string {
  return `p-${Math.random().toString(36).slice(2, 10)}`;
}

export function clampIconScale(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.round(Math.max(0.75, Math.min(1.5, value)) * 100) / 100;
}

export function readTouchScaleSettings(): TouchScaleSettings {
  if (typeof window === "undefined") {
    return { moveIconScale: 1, pickIconScale: 1 };
  }
  try {
    const raw = window.localStorage.getItem(TOUCH_SCALE_STORAGE_KEY);
    if (!raw) return { moveIconScale: 1, pickIconScale: 1 };
    const parsed = JSON.parse(raw) as Partial<TouchScaleSettings>;
    return {
      moveIconScale: clampIconScale(parsed.moveIconScale ?? 1),
      pickIconScale: clampIconScale(parsed.pickIconScale ?? 1),
    };
  } catch {
    return { moveIconScale: 1, pickIconScale: 1 };
  }
}

export function writeTouchScaleSettings(settings: TouchScaleSettings): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      TOUCH_SCALE_STORAGE_KEY,
      JSON.stringify({
        moveIconScale: clampIconScale(settings.moveIconScale),
        pickIconScale: clampIconScale(settings.pickIconScale),
      })
    );
  } catch {
    // Ignore storage quota issues
  }
}

export function normalizeBranches(input?: Partial<Record<string, unknown>>): BranchesMap {
  const base = createInitialBranches();
  if (!input || typeof input !== "object") return base;
  const src = input as Partial<
    Record<
      string,
      { unlocked?: boolean; level?: number; hasWorker?: boolean } | undefined
    >
  >;
  // Backward-compatible mapping from legacy branch keys
  const awaliSrc = src.al_awali ?? src.north_street;
  const aziziyahSrc = src.al_aziziyah ?? src.east_district;
  const bathaSrc = src.batha_quraish ?? src.station_branch;
  return {
    al_awali: { ...base.al_awali, ...(awaliSrc ?? {}), unlocked: true },
    al_aziziyah: { ...base.al_aziziyah, ...(aziziyahSrc ?? {}) },
    batha_quraish: { ...base.batha_quraish, ...(bathaSrc ?? {}) },
  };
}

function normalizePlayer(raw: Partial<RoomPlayer>, fallbackIndex: number): RoomPlayer {
  const now = Date.now();
  return {
    id: raw.id ?? `p-unknown-${fallbackIndex}`,
    name: raw.name ?? `بائع الليمون ${fallbackIndex + 1}`,
    color: raw.color ?? PLAYER_COLORS[fallbackIndex % PLAYER_COLORS.length],
    joinedAt: typeof raw.joinedAt === "number" ? raw.joinedAt : now,
    position: raw.position,
    rotationY: raw.rotationY,
    micMuted: Boolean(raw.micMuted),
    lastSeen: typeof raw.lastSeen === "number" ? raw.lastSeen : now,
    online: raw.online !== false,
    kicked: Boolean(raw.kicked),
  };
}

export function isPlayerStale(player: RoomPlayer, now = Date.now()): boolean {
  const age = now - (player.lastSeen || player.joinedAt || 0);
  if (!player.online && age >= OFFLINE_GRACE_MS) {
    return true;
  }
  return age >= PLAYER_STALE_TIMEOUT_MS;
}

export function normalizePurchasedGear(
  ownedUpgrades: ShopItemId[],
  rawGear?: PurchasedGearMap | null,
  activePlayerIds?: Set<string>
): PurchasedGearMap {
  const result: PurchasedGearMap = {};
  const usedSlots = new Set<number>();

  if (rawGear && typeof rawGear === "object") {
    for (const id of ownedUpgrades) {
      const existing = rawGear[id];
      if (existing && typeof existing === "object") {
        const slotIndex =
          typeof existing.slotIndex === "number" && existing.slotIndex >= 0
            ? Math.floor(existing.slotIndex)
            : -1;
        if (slotIndex >= 0) usedSlots.add(slotIndex);
      }
    }
  }

  const nextFreeSlot = (): number => {
    let s = 0;
    while (usedSlots.has(s)) s++;
    usedSlots.add(s);
    return s;
  };

  for (const id of ownedUpgrades) {
    const existing = rawGear?.[id];
    const slotIndex =
      existing && typeof existing.slotIndex === "number" && existing.slotIndex >= 0
        ? Math.floor(existing.slotIndex)
        : nextFreeSlot();

    const holder = existing?.heldByPlayerId ?? null;
    const holderValid =
      existing?.location === "held" &&
      Boolean(holder) &&
      (!activePlayerIds || activePlayerIds.has(holder as string));

    result[id] = {
      itemId: id,
      owned: true,
      placedOnTable: !holderValid,
      location: holderValid ? "held" : "table",
      heldByPlayerId: holderValid ? holder : null,
      slotIndex,
    };
  }

  return result;
}

function releaseGearHeldBy(
  gear: PurchasedGearMap,
  playerId: string
): PurchasedGearMap {
  let changed = false;
  const next: PurchasedGearMap = { ...gear };
  for (const key of Object.keys(next) as ShopItemId[]) {
    const entry = next[key];
    if (entry && entry.location === "held" && entry.heldByPlayerId === playerId) {
      next[key] = {
        ...entry,
        owned: true,
        placedOnTable: true,
        location: "table",
        heldByPlayerId: null,
      };
      changed = true;
    }
  }
  return changed ? next : gear;
}

export function normalizeDayPhase(value: unknown): DayPhase {
  if (value === "sunset" || value === "night") return value;
  return "day";
}

export function normalizeAddonStock(input?: Partial<AddonStockMap> | null): AddonStockMap {
  const base = createInitialAddonStock();
  if (!input || typeof input !== "object") return base;
  return {
    ice: typeof input.ice === "number" ? Math.max(0, Math.floor(input.ice)) : base.ice,
    mint: typeof input.mint === "number" ? Math.max(0, Math.floor(input.mint)) : base.mint,
    extra_sugar:
      typeof input.extra_sugar === "number"
        ? Math.max(0, Math.floor(input.extra_sugar))
        : base.extra_sugar,
    lemon_slice:
      typeof input.lemon_slice === "number"
        ? Math.max(0, Math.floor(input.lemon_slice))
        : base.lemon_slice,
  };
}

export function readLocalSave(): LocalSaveSnapshot | null {
  if (typeof window === "undefined") return null;
  try {
    const rawV3 = window.localStorage.getItem(LOCAL_SAVE_KEY);
    if (rawV3) {
      const parsed = JSON.parse(rawV3) as Partial<LocalSaveSnapshot>;
      const ownedUpgrades = Array.isArray(parsed.ownedUpgrades)
        ? parsed.ownedUpgrades
        : [];
      const seatingLevel = getSeatingLevel(ownedUpgrades);
      return {
        balance: typeof parsed.balance === "number" ? Math.max(0, parsed.balance) : 0,
        cupsServed:
          typeof parsed.cupsServed === "number" ? Math.max(0, parsed.cupsServed) : 0,
        lemonPileCount:
          typeof parsed.lemonPileCount === "number"
            ? Math.max(0, Math.min(INITIAL_LEMON_PILE, parsed.lemonPileCount))
            : INITIAL_LEMON_PILE,
        ownedUpgrades,
        purchasedGear: normalizePurchasedGear(ownedUpgrades, parsed.purchasedGear),
        kioskLevel:
          typeof parsed.kioskLevel === "number"
            ? Math.max(1, Math.min(5, parsed.kioskLevel))
            : 1,
        activeBranchId: normalizeActiveBranchId(parsed.activeBranchId),
        branches: normalizeBranches(parsed.branches as Record<string, unknown>),
        tableLightingOwned: ownedUpgrades.includes("table_lighting"),
        seatingOwned: seatingLevel > 0,
        seatingLevel,
        addonStock: normalizeAddonStock(parsed.addonStock),
        timeOfDay: normalizeDayPhase(parsed.timeOfDay),
        roundStartedAt:
          typeof parsed.roundStartedAt === "number" ? parsed.roundStartedAt : undefined,
        lastRoundSummary: parsed.lastRoundSummary ?? null,
      };
    }

    // Migrate v2 progress seamlessly while upgrading the mountain to 100,000 lemons
    const rawLegacy = window.localStorage.getItem(LEGACY_LOCAL_SAVE_KEY);
    if (!rawLegacy) return null;
    const legacy = JSON.parse(rawLegacy) as Partial<LocalSaveSnapshot>;
    const legacyOwned = Array.isArray(legacy.ownedUpgrades) ? legacy.ownedUpgrades : [];
    return {
      balance: typeof legacy.balance === "number" ? Math.max(0, legacy.balance) : 0,
      cupsServed:
        typeof legacy.cupsServed === "number" ? Math.max(0, legacy.cupsServed) : 0,
      lemonPileCount: INITIAL_LEMON_PILE,
      ownedUpgrades: legacyOwned,
      purchasedGear: normalizePurchasedGear(legacyOwned),
      kioskLevel:
        typeof legacy.kioskLevel === "number"
          ? Math.max(1, Math.min(5, legacy.kioskLevel))
          : 1,
      activeBranchId: DEFAULT_ACTIVE_BRANCH_ID,
      branches: normalizeBranches(legacy.branches as Record<string, unknown>),
      roundStartedAt: Date.now(),
      lastRoundSummary: null,
    };
  } catch {
    return null;
  }
}

export function writeLocalSave(snapshot: LocalSaveSnapshot): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LOCAL_SAVE_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota issues
  }
}

export function clearLocalSave(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(LOCAL_SAVE_KEY);
    window.localStorage.removeItem(LEGACY_LOCAL_SAVE_KEY);
  } catch {
    // Ignore
  }
}

function normalizeRoom(raw: Partial<RoomState>): RoomState {
  const players = Array.isArray(raw.players)
    ? raw.players.map((p, idx) => normalizePlayer(p, idx))
    : [];
  const hostId = raw.hostId || players[0]?.id || "";
  const ownedUpgrades = Array.isArray(raw.ownedUpgrades) ? raw.ownedUpgrades : [];
  const playerIds = new Set(players.map((p) => p.id));
  const derivedSeatingLevel = getSeatingLevel(ownedUpgrades);
  const tableLightingOwned =
    Boolean(raw.tableLightingOwned) && ownedUpgrades.includes("table_lighting");
  const seatingOwned =
    Boolean(raw.seatingOwned || derivedSeatingLevel > 0) && derivedSeatingLevel > 0;
  return {
    code: raw.code ?? "0000",
    mode: raw.mode === "firebase" ? "firebase" : "local",
    hostId,
    closed: Boolean(raw.closed),
    closedReason: raw.closedReason,
    kickedPlayerIds: Array.isArray(raw.kickedPlayerIds) ? raw.kickedPlayerIds : [],
    processedTxIds: Array.isArray(raw.processedTxIds) ? raw.processedTxIds.slice(-80) : [],
    activeBranchId: normalizeActiveBranchId(raw.activeBranchId),
    carrierEnabled: Boolean(raw.carrierEnabled),
    timeOfDay: normalizeDayPhase(raw.timeOfDay),
    tableLightingOwned,
    seatingOwned,
    seatingLevel: seatingOwned ? derivedSeatingLevel : 0,
    addonStock: normalizeAddonStock(raw.addonStock),
    sharedBalance: typeof raw.sharedBalance === "number" ? raw.sharedBalance : 0,
    cupsServed: typeof raw.cupsServed === "number" ? raw.cupsServed : 0,
    lemonPileCount:
      typeof raw.lemonPileCount === "number" ? raw.lemonPileCount : INITIAL_LEMON_PILE,
    ownedUpgrades,
    purchasedGear: normalizePurchasedGear(
      ownedUpgrades,
      raw.purchasedGear,
      playerIds.size > 0 ? playerIds : undefined
    ),
    kioskLevel: typeof raw.kioskLevel === "number" ? raw.kioskLevel : 1,
    branches: normalizeBranches(raw.branches as Record<string, unknown>),
    players,
    updatedAt: typeof raw.updatedAt === "number" ? raw.updatedAt : Date.now(),
  };
}

function readLocalRoom(code: string): RoomState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(`${LOCAL_STORAGE_PREFIX}${code}`);
    if (!raw) return null;
    return normalizeRoom(JSON.parse(raw) as Partial<RoomState>);
  } catch {
    return null;
  }
}

function writeLocalRoom(room: RoomState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      `${LOCAL_STORAGE_PREFIX}${room.code}`,
      JSON.stringify(room)
    );
    if ("BroadcastChannel" in window) {
      const channel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
      channel.postMessage({ type: "room-update", code: room.code, room });
      channel.close();
    }
  } catch {
    // Ignore storage quota errors in private mode
  }
}

export interface RoomActionResult {
  ok: boolean;
  room?: RoomState;
  error?: string;
}

export async function createRoom(
  playerId: string,
  playerName: string,
  seedState?: {
    balance: number;
    cupsServed: number;
    lemonPileCount: number;
    ownedUpgrades: ShopItemId[];
    purchasedGear?: PurchasedGearMap;
    kioskLevel: number;
    activeBranchId: BranchId;
    carrierEnabled?: boolean;
    timeOfDay?: DayPhase;
    addonStock?: AddonStockMap;
    branches: BranchesMap;
  }
): Promise<RoomActionResult> {
  const code = generateRoomCode();
  const now = Date.now();
  const host: RoomPlayer = {
    id: playerId,
    name: playerName.trim() || "بائع الليمون 1",
    color: PLAYER_COLORS[0],
    joinedAt: now,
    lastSeen: now,
    online: true,
    kicked: false,
  };

  const seedOwned = seedState?.ownedUpgrades ?? [];
  const seedSeatingLevel = getSeatingLevel(seedOwned);
  const initialRoom: RoomState = {
    code,
    mode: isFirebaseConfigured ? "firebase" : "local",
    hostId: playerId,
    closed: false,
    kickedPlayerIds: [],
    processedTxIds: [],
    activeBranchId: normalizeActiveBranchId(seedState?.activeBranchId),
    carrierEnabled: Boolean(seedState?.carrierEnabled),
    timeOfDay: normalizeDayPhase(seedState?.timeOfDay),
    tableLightingOwned: seedOwned.includes("table_lighting"),
    seatingOwned: seedSeatingLevel > 0,
    seatingLevel: seedSeatingLevel,
    addonStock: normalizeAddonStock(seedState?.addonStock),
    sharedBalance: seedState?.balance ?? 0,
    cupsServed: seedState?.cupsServed ?? 0,
    lemonPileCount: seedState?.lemonPileCount ?? INITIAL_LEMON_PILE,
    ownedUpgrades: seedOwned,
    purchasedGear: normalizePurchasedGear(seedOwned, seedState?.purchasedGear),
    kioskLevel: seedState?.kioskLevel ?? 1,
    branches: normalizeBranches(seedState?.branches as Record<string, unknown>),
    players: [host],
    updatedAt: now,
  };

  const db = getFirebaseDb();
  if (db) {
    try {
      const ref = doc(db, "rooms", code);
      await setDoc(ref, initialRoom);
      return { ok: true, room: initialRoom };
    } catch {
      const fallbackRoom: RoomState = { ...initialRoom, mode: "local" };
      writeLocalRoom(fallbackRoom);
      return { ok: true, room: fallbackRoom };
    }
  }

  writeLocalRoom(initialRoom);
  return { ok: true, room: initialRoom };
}

export async function joinRoom(
  codeInput: string,
  playerId: string,
  playerName: string
): Promise<RoomActionResult> {
  const code = codeInput.replace(/\D/g, "").slice(0, 4);
  if (code.length !== 4) {
    return { ok: false, error: "أدخل رمز غرفة مكون من 4 أرقام." };
  }

  const now = Date.now();
  const db = getFirebaseDb();
  if (db) {
    try {
      const ref = doc(db, "rooms", code);
      const updated = await runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists()) {
          throw new Error("NOT_FOUND");
        }
        const data = normalizeRoom(snap.data() as Partial<RoomState>);
        if (data.closed) {
          throw new Error("ROOM_CLOSED");
        }
        if (data.kickedPlayerIds?.includes(playerId)) {
          throw new Error("PLAYER_KICKED");
        }

        // Prune stale players during join; close room if host has already timed out
        const activePlayers = data.players.filter((p) => !isPlayerStale(p, now));
        const hostStillPresent = activePlayers.some((p) => p.id === data.hostId);
        if (!hostStillPresent) {
          tx.set(ref, {
            ...data,
            closed: true,
            closedReason: HOST_LEFT_CLOSED_REASON,
            players: [],
            updatedAt: now,
          });
          throw new Error("ROOM_CLOSED");
        }

        const existingIdx = activePlayers.findIndex((p) => p.id === playerId);
        if (existingIdx === -1) {
          if (activePlayers.length >= MAX_ROOM_PLAYERS) {
            throw new Error("ROOM_FULL");
          }
          activePlayers.push({
            id: playerId,
            name: playerName.trim() || `بائع الليمون ${activePlayers.length + 1}`,
            color: PLAYER_COLORS[activePlayers.length % PLAYER_COLORS.length],
            joinedAt: now,
            lastSeen: now,
            online: true,
            kicked: false,
          });
        } else {
          activePlayers[existingIdx] = {
            ...activePlayers[existingIdx],
            lastSeen: now,
            online: true,
            kicked: false,
          };
        }
        const nextRoom: RoomState = {
          ...data,
          mode: "firebase",
          players: activePlayers,
          updatedAt: now,
        };
        tx.set(ref, nextRoom);
        return nextRoom;
      });
      return { ok: true, room: updated };
    } catch (err) {
      if (err instanceof Error && err.message === "NOT_FOUND") {
        return { ok: false, error: "لم يتم العثور على غرفة بهذا الرمز." };
      }
      if (err instanceof Error && err.message === "ROOM_CLOSED") {
        return { ok: false, error: "تم إغلاق هذه الغرفة لأن المضيف غادر." };
      }
      if (err instanceof Error && err.message === "PLAYER_KICKED") {
        return { ok: false, error: "تم طردك من هذه الغرفة بواسطة المضيف." };
      }
      if (err instanceof Error && err.message === "ROOM_FULL") {
        return { ok: false, error: "الغرفة ممتلئة (الحد الأقصى 3 لاعبين)." };
      }
    }
  }

  const existing = readLocalRoom(code);
  if (!existing) {
    const demoRoom: RoomState = {
      code,
      mode: "local",
      hostId: playerId,
      closed: false,
      kickedPlayerIds: [],
      processedTxIds: [],
      activeBranchId: DEFAULT_ACTIVE_BRANCH_ID,
      timeOfDay: "day",
      tableLightingOwned: false,
      seatingOwned: false,
      seatingLevel: 0,
      addonStock: createInitialAddonStock(),
      sharedBalance: 0,
      cupsServed: 0,
      lemonPileCount: INITIAL_LEMON_PILE,
      ownedUpgrades: [],
      purchasedGear: {},
      kioskLevel: 1,
      branches: createInitialBranches(),
      players: [
        {
          id: playerId,
          name: playerName.trim() || "بائع الليمون 1",
          color: PLAYER_COLORS[0],
          joinedAt: now,
          lastSeen: now,
          online: true,
          kicked: false,
        },
      ],
      updatedAt: now,
    };
    writeLocalRoom(demoRoom);
    return { ok: true, room: demoRoom };
  }

  if (existing.closed) {
    return { ok: false, error: "تم إغلاق هذه الغرفة لأن المضيف غادر." };
  }
  if (existing.kickedPlayerIds?.includes(playerId)) {
    return { ok: false, error: "تم طردك من هذه الغرفة بواسطة المضيف." };
  }

  const activePlayers = existing.players.filter((p) => !isPlayerStale(p, now));
  if (!activePlayers.some((p) => p.id === existing.hostId)) {
    writeLocalRoom({
      ...existing,
      closed: true,
      closedReason: HOST_LEFT_CLOSED_REASON,
      players: [],
      updatedAt: now,
    });
    return { ok: false, error: "تم إغلاق هذه الغرفة لأن المضيف غادر." };
  }

  const existingIdx = activePlayers.findIndex((p) => p.id === playerId);
  if (existingIdx === -1) {
    if (activePlayers.length >= MAX_ROOM_PLAYERS) {
      return { ok: false, error: "الغرفة ممتلئة (الحد الأقصى 3 لاعبين)." };
    }
    activePlayers.push({
      id: playerId,
      name: playerName.trim() || `بائع الليمون ${activePlayers.length + 1}`,
      color: PLAYER_COLORS[activePlayers.length % PLAYER_COLORS.length],
      joinedAt: now,
      lastSeen: now,
      online: true,
      kicked: false,
    });
  } else {
    activePlayers[existingIdx] = {
      ...activePlayers[existingIdx],
      lastSeen: now,
      online: true,
      kicked: false,
    };
  }

  const nextRoom: RoomState = {
    ...existing,
    players: activePlayers,
    updatedAt: now,
  };
  writeLocalRoom(nextRoom);
  return { ok: true, room: nextRoom };
}

export async function leaveRoom(
  code: string,
  playerId: string,
  mode: "firebase" | "local"
): Promise<void> {
  const now = Date.now();
  if (mode === "firebase") {
    const db = getFirebaseDb();
    if (db) {
      try {
        const ref = doc(db, "rooms", code);
        await runTransaction(db, async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists()) return;
          const data = normalizeRoom(snap.data() as Partial<RoomState>);
          if (data.closed) return;

          if (data.hostId === playerId) {
            tx.set(ref, {
              ...data,
              closed: true,
              closedReason: HOST_LEFT_CLOSED_REASON,
              players: [],
              updatedAt: now,
            });
          } else {
            const remaining = data.players.filter((p) => p.id !== playerId);
            tx.set(ref, {
              ...data,
              players: remaining,
              purchasedGear: releaseGearHeldBy(data.purchasedGear, playerId),
              updatedAt: now,
            });
          }
        });
        const presenceRef = doc(db, "rooms", code, "presence", playerId);
        await setDoc(
          presenceRef,
          { playerId, online: false, lastSeen: now, updatedAt: now },
          { merge: true }
        );
        return;
      } catch {
        // Ignore network errors on leave
      }
    }
  }

  const localRoom = readLocalRoom(code);
  if (!localRoom || localRoom.closed) return;
  if (localRoom.hostId === playerId) {
    writeLocalRoom({
      ...localRoom,
      closed: true,
      closedReason: HOST_LEFT_CLOSED_REASON,
      players: [],
      updatedAt: now,
    });
  } else {
    const remaining = localRoom.players.filter((p) => p.id !== playerId);
    writeLocalRoom({
      ...localRoom,
      players: remaining,
      purchasedGear: releaseGearHeldBy(localRoom.purchasedGear, playerId),
      updatedAt: now,
    });
  }
}

export async function kickPlayerFromRoom(
  code: string,
  mode: "firebase" | "local",
  hostId: string,
  targetPlayerId: string
): Promise<boolean> {
  if (!targetPlayerId || targetPlayerId === hostId) return false;
  const now = Date.now();

  if (mode === "firebase") {
    const db = getFirebaseDb();
    if (db) {
      try {
        const ref = doc(db, "rooms", code);
        const didKick = await runTransaction(db, async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists()) return false;
          const data = normalizeRoom(snap.data() as Partial<RoomState>);
          if (data.closed || data.hostId !== hostId) return false;
          const kickedSet = new Set(data.kickedPlayerIds ?? []);
          kickedSet.add(targetPlayerId);
          const remaining = data.players.filter((p) => p.id !== targetPlayerId);
          tx.set(ref, {
            ...data,
            players: remaining,
            purchasedGear: releaseGearHeldBy(data.purchasedGear, targetPlayerId),
            kickedPlayerIds: Array.from(kickedSet),
            updatedAt: now,
          });
          return true;
        });
        if (didKick) {
          const targetPresenceRef = doc(db, "rooms", code, "presence", targetPlayerId);
          await setDoc(
            targetPresenceRef,
            {
              playerId: targetPlayerId,
              kicked: true,
              online: false,
              lastSeen: now,
              updatedAt: now,
            },
            { merge: true }
          );
        }
        return didKick;
      } catch {
        return false;
      }
    }
  }

  const localRoom = readLocalRoom(code);
  if (!localRoom || localRoom.closed || localRoom.hostId !== hostId) return false;
  const kickedSet = new Set(localRoom.kickedPlayerIds ?? []);
  kickedSet.add(targetPlayerId);
  writeLocalRoom({
    ...localRoom,
    players: localRoom.players.filter((p) => p.id !== targetPlayerId),
    purchasedGear: releaseGearHeldBy(localRoom.purchasedGear, targetPlayerId),
    kickedPlayerIds: Array.from(kickedSet),
    updatedAt: now,
  });
  return true;
}

export async function sendPlayerHeartbeat(
  code: string,
  mode: "firebase" | "local",
  playerId: string,
  online: boolean
): Promise<void> {
  const now = Date.now();
  if (mode === "firebase") {
    const db = getFirebaseDb();
    if (db) {
      try {
        const presenceRef = doc(db, "rooms", code, "presence", playerId);
        await setDoc(
          presenceRef,
          { playerId, online, lastSeen: now, updatedAt: now },
          { merge: true }
        );

        const roomRef = doc(db, "rooms", code);
        await runTransaction(db, async (tx) => {
          const snap = await tx.get(roomRef);
          if (!snap.exists()) return;
          const data = normalizeRoom(snap.data() as Partial<RoomState>);
          if (data.closed || data.kickedPlayerIds?.includes(playerId)) return;
          const idx = data.players.findIndex((p) => p.id === playerId);
          if (idx === -1) return;
          const nextPlayers = [...data.players];
          nextPlayers[idx] = {
            ...nextPlayers[idx],
            online,
            lastSeen: now,
          };
          tx.set(roomRef, {
            ...data,
            players: nextPlayers,
            updatedAt: now,
          });
        });
        return;
      } catch {
        // Ignore transient network errors
      }
    }
  }

  const localRoom = readLocalRoom(code);
  if (!localRoom || localRoom.closed || localRoom.kickedPlayerIds?.includes(playerId)) {
    return;
  }
  const idx = localRoom.players.findIndex((p) => p.id === playerId);
  if (idx === -1) return;
  const nextPlayers = [...localRoom.players];
  nextPlayers[idx] = {
    ...nextPlayers[idx],
    online,
    lastSeen: now,
  };
  writeLocalRoom({
    ...localRoom,
    players: nextPlayers,
    updatedAt: now,
  });
}

export async function pruneStalePlayers(
  code: string,
  mode: "firebase" | "local"
): Promise<void> {
  const now = Date.now();
  if (mode === "firebase") {
    const db = getFirebaseDb();
    if (db) {
      try {
        const roomRef = doc(db, "rooms", code);
        await runTransaction(db, async (tx) => {
          const snap = await tx.get(roomRef);
          if (!snap.exists()) return;
          const data = normalizeRoom(snap.data() as Partial<RoomState>);
          if (data.closed) return;

          const host = data.players.find((p) => p.id === data.hostId);
          if (!host || isPlayerStale(host, now)) {
            tx.set(roomRef, {
              ...data,
              closed: true,
              closedReason: HOST_LEFT_CLOSED_REASON,
              players: [],
              updatedAt: now,
            });
            return;
          }

          const activePlayers = data.players.filter((p) => !isPlayerStale(p, now));
          if (activePlayers.length !== data.players.length) {
            const activeIds = new Set(activePlayers.map((p) => p.id));
            tx.set(roomRef, {
              ...data,
              players: activePlayers,
              purchasedGear: normalizePurchasedGear(
                data.ownedUpgrades,
                data.purchasedGear,
                activeIds
              ),
              updatedAt: now,
            });
          }
        });
        return;
      } catch {
        // Ignore transient errors
      }
    }
  }

  const localRoom = readLocalRoom(code);
  if (!localRoom || localRoom.closed) return;
  const host = localRoom.players.find((p) => p.id === localRoom.hostId);
  if (!host || isPlayerStale(host, now)) {
    writeLocalRoom({
      ...localRoom,
      closed: true,
      closedReason: HOST_LEFT_CLOSED_REASON,
      players: [],
      updatedAt: now,
    });
    return;
  }
  const activePlayers = localRoom.players.filter((p) => !isPlayerStale(p, now));
  if (activePlayers.length !== localRoom.players.length) {
    writeLocalRoom({
      ...localRoom,
      players: activePlayers,
      updatedAt: now,
    });
  }
}

/**
 * Best-effort immediate exit signal on pagehide / beforeunload.
 * Uses both SDK leaveRoom and keepalive Firestore REST PATCH so closing the tab
 * flushes host-close or guest-offline even during browser unload.
 */
export function signalImmediateExit(
  code: string,
  mode: "firebase" | "local",
  playerId: string,
  isHost: boolean
): void {
  void leaveRoom(code, playerId, mode);

  if (mode === "firebase" && typeof fetch === "function") {
    const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
    const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
    if (projectId && apiKey) {
      const nowStr = String(Date.now());
      try {
        if (isHost) {
          const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
            projectId
          )}/databases/(default)/documents/rooms/${encodeURIComponent(
            code
          )}?updateMask.fieldPaths=closed&updateMask.fieldPaths=closedReason&updateMask.fieldPaths=players&updateMask.fieldPaths=updatedAt&key=${encodeURIComponent(
            apiKey
          )}`;
          void fetch(url, {
            method: "PATCH",
            keepalive: true,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              fields: {
                closed: { booleanValue: true },
                closedReason: { stringValue: HOST_LEFT_CLOSED_REASON },
                players: { arrayValue: { values: [] } },
                updatedAt: { integerValue: nowStr },
              },
            }),
          });
        } else {
          const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
            projectId
          )}/databases/(default)/documents/rooms/${encodeURIComponent(
            code
          )}/presence/${encodeURIComponent(
            playerId
          )}?updateMask.fieldPaths=online&updateMask.fieldPaths=lastSeen&updateMask.fieldPaths=updatedAt&key=${encodeURIComponent(
            apiKey
          )}`;
          void fetch(url, {
            method: "PATCH",
            keepalive: true,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              fields: {
                online: { booleanValue: false },
                lastSeen: { integerValue: nowStr },
                updatedAt: { integerValue: nowStr },
              },
            }),
          });
        }
      } catch {
        // Ignore fetch errors during page unload
      }
    }
  }
}

export interface EconomyTransactionInput {
  transactionId: string;
  balanceDelta: number;
  cupsServedDelta?: number;
  lemonPileCount?: number;
  ownedUpgrades?: ShopItemId[];
  purchasedGear?: PurchasedGearMap;
  kioskLevel?: number;
  branches?: BranchesMap;
  addonStock?: AddonStockMap;
}

/**
 * Idempotent room economy update: applies a balanceDelta / cupsServedDelta at most ONCE
 * per unique `transactionId` inside a Firestore transaction (or localStorage room),
 * preventing duplicate credits, multi-client race overwrites, or onSnapshot double-counting.
 */
export async function applyRoomEconomyTransaction(
  room: RoomState,
  txInput: EconomyTransactionInput
): Promise<RoomState | null> {
  if (room.closed || !txInput.transactionId) return null;
  const now = Date.now();

  const applyToRoom = (current: RoomState): RoomState | null => {
    if (current.closed) return null;
    const processed = current.processedTxIds ?? [];
    if (processed.includes(txInput.transactionId)) {
      // Idempotent no-op: this sale or purchase was already applied
      return current;
    }
    const rawNextBalance = current.sharedBalance + txInput.balanceDelta;
    if (txInput.balanceDelta < 0 && rawNextBalance < 0) {
      return null;
    }
    const mergedUpgrades = txInput.ownedUpgrades
      ? Array.from(new Set([...(current.ownedUpgrades ?? []), ...txInput.ownedUpgrades]))
      : current.ownedUpgrades;
    const mergedGear = txInput.purchasedGear
      ? normalizePurchasedGear(mergedUpgrades, {
          ...current.purchasedGear,
          ...txInput.purchasedGear,
        })
      : current.purchasedGear;

    const nextSeatingLevel = getSeatingLevel(mergedUpgrades);
    return {
      ...current,
      sharedBalance: Math.max(0, Math.round(rawNextBalance)),
      cupsServed: Math.max(0, current.cupsServed + (txInput.cupsServedDelta ?? 0)),
      lemonPileCount:
        typeof txInput.lemonPileCount === "number"
          ? Math.max(0, txInput.lemonPileCount)
          : current.lemonPileCount,
      ownedUpgrades: mergedUpgrades,
      purchasedGear: mergedGear,
      tableLightingOwned: mergedUpgrades.includes("table_lighting"),
      seatingOwned: nextSeatingLevel > 0,
      seatingLevel: nextSeatingLevel,
      kioskLevel:
        typeof txInput.kioskLevel === "number"
          ? Math.max(current.kioskLevel, txInput.kioskLevel)
          : current.kioskLevel,
      branches: txInput.branches ?? current.branches,
      addonStock: txInput.addonStock
        ? normalizeAddonStock(txInput.addonStock)
        : current.addonStock,
      processedTxIds: [...processed.slice(-79), txInput.transactionId],
      updatedAt: now,
    };
  };

  if (room.mode === "firebase") {
    const db = getFirebaseDb();
    if (db) {
      try {
        const ref = doc(db, "rooms", room.code);
        return await runTransaction(db, async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists()) return null;
          const current = normalizeRoom(snap.data() as Partial<RoomState>);
          const next = applyToRoom(current);
          if (!next) return null;
          if (next !== current) {
            tx.set(ref, next);
          }
          return next;
        });
      } catch {
        // Fallback to local write if network dropped
      }
    }
  }

  const localExisting = readLocalRoom(room.code) ?? room;
  const nextLocal = applyToRoom(localExisting);
  if (!nextLocal) return null;
  if (nextLocal !== localExisting) {
    writeLocalRoom(nextLocal);
  }
  return nextLocal;
}

export async function syncRoomProgress(
  room: RoomState,
  patch: Partial<
    Pick<
      RoomState,
      | "sharedBalance"
      | "cupsServed"
      | "lemonPileCount"
      | "ownedUpgrades"
      | "purchasedGear"
      | "kioskLevel"
      | "activeBranchId"
      | "carrierEnabled"
      | "timeOfDay"
      | "addonStock"
      | "branches"
    >
  >
): Promise<void> {
  if (room.closed) return;

  const nextRoom: RoomState = {
    ...room,
    ...patch,
    updatedAt: Date.now(),
  };

  if (room.mode === "firebase") {
    const db = getFirebaseDb();
    if (db) {
      try {
        const ref = doc(db, "rooms", room.code);
        await runTransaction(db, async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists()) return;
          const current = normalizeRoom(snap.data() as Partial<RoomState>);
          // Never re-sync or overwrite a closed room
          if (current.closed) return;
          const mergedUpgrades = Array.from(
            new Set([
              ...(current.ownedUpgrades ?? []),
              ...(patch.ownedUpgrades ?? []),
            ])
          );
          const mergedGear = normalizePurchasedGear(
            mergedUpgrades,
            patch.purchasedGear
              ? { ...current.purchasedGear, ...patch.purchasedGear }
              : current.purchasedGear
          );
          tx.set(ref, {
            ...current,
            ...patch,
            ownedUpgrades: mergedUpgrades,
            purchasedGear: mergedGear,
            updatedAt: Date.now(),
          });
        });
        return;
      } catch {
        // Fallback to local write if network dropped
      }
    }
  }

  const localExisting = readLocalRoom(room.code);
  if (localExisting?.closed) return;
  writeLocalRoom(nextRoom);
}

export function subscribeToRoom(
  code: string,
  mode: "firebase" | "local",
  onUpdate: (room: RoomState) => void
): () => void {
  if (mode === "firebase") {
    const db = getFirebaseDb();
    if (db) {
      const ref = doc(db, "rooms", code);
      const unsub: Unsubscribe = onSnapshot(
        ref,
        (snap) => {
          if (snap.exists()) {
            onUpdate({
              ...normalizeRoom(snap.data() as Partial<RoomState>),
              mode: "firebase",
            });
          } else {
            // Room document deleted -> treat as closed by host
            onUpdate(
              normalizeRoom({
                code,
                mode: "firebase",
                closed: true,
                closedReason: HOST_LEFT_CLOSED_REASON,
                players: [],
              })
            );
          }
        },
        () => {
          // Ignore transient listener errors
        }
      );
      return unsub;
    }
  }

  const handleStorage = (event: StorageEvent) => {
    if (event.key === `${LOCAL_STORAGE_PREFIX}${code}` && event.newValue) {
      try {
        onUpdate(normalizeRoom(JSON.parse(event.newValue) as Partial<RoomState>));
      } catch {
        // Ignore malformed payloads
      }
    }
  };

  let channel: BroadcastChannel | null = null;
  if (typeof window !== "undefined") {
    window.addEventListener("storage", handleStorage);
    if ("BroadcastChannel" in window) {
      channel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
      channel.onmessage = (evt: MessageEvent) => {
        if (evt.data?.type === "room-update" && evt.data?.code === code) {
          onUpdate(normalizeRoom(evt.data.room as Partial<RoomState>));
        }
      };
    }
  }

  return () => {
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", handleStorage);
    }
    if (channel) {
      channel.close();
    }
  };
}

export async function updatePlayerPresence(
  code: string,
  mode: "firebase" | "local",
  playerId: string,
  position: [number, number, number],
  velocity: [number, number],
  rotationY: number,
  moving: boolean,
  micMuted: boolean,
  heldItem: HeldItem,
  tool: "none" | "scoop" | "basket",
  pickNonce: number,
  equippedGearId: ShopItemId | null = null
): Promise<void> {
  const now = Date.now();
  const payload: PlayerPresencePayload = {
    playerId,
    position: [
      Math.round(position[0] * 100) / 100,
      Math.round(position[1] * 100) / 100,
      Math.round(position[2] * 100) / 100,
    ],
    velocity: [
      Math.round(velocity[0] * 100) / 100,
      Math.round(velocity[1] * 100) / 100,
    ],
    rotationY: Math.round(rotationY * 100) / 100,
    moving,
    micMuted,
    heldItem: {
      type: heldItem.type,
      count: heldItem.count,
      addons: normalizeAddonList(heldItem.addons),
    },
    tool,
    equippedGearId,
    pickNonce,
    online: true,
    lastSeen: now,
    updatedAt: now,
  };

  if (mode === "firebase") {
    const db = getFirebaseDb();
    if (db) {
      try {
        const ref = doc(db, "rooms", code, "presence", playerId);
        await setDoc(ref, payload, { merge: true });
        return;
      } catch {
        // Ignore transient network errors for throttled presence ticks
      }
    }
  }

  if (typeof window !== "undefined" && "BroadcastChannel" in window) {
    try {
      const channel = new BroadcastChannel(PRESENCE_CHANNEL_NAME);
      channel.postMessage({ type: "presence-update", code, payload });
      channel.close();
    } catch {
      // Ignore BroadcastChannel errors
    }
  }
}

export function subscribeRoomPresence(
  code: string,
  mode: "firebase" | "local",
  localPlayerId: string,
  onPresence: (payload: PlayerPresencePayload) => void,
  onLocalKicked?: () => void
): () => void {
  const handle = (raw: PlayerPresencePayload) => {
    if (!raw || !raw.playerId || raw.playerId === CARRIER_PRESENCE_DOC_ID) return;
    if (raw.playerId === localPlayerId) {
      if (raw.kicked) {
        onLocalKicked?.();
      }
      return;
    }
    const velocity: [number, number] = Array.isArray(raw.velocity)
      ? [raw.velocity[0] ?? 0, raw.velocity[1] ?? 0]
      : [0, 0];
    onPresence({
      ...raw,
      velocity,
      moving: Boolean(raw.moving),
      heldItem: raw.heldItem
        ? {
            type: raw.heldItem.type,
            count: raw.heldItem.count,
            addons: normalizeAddonList(raw.heldItem.addons),
          }
        : { type: "none", count: 0, addons: [] },
      tool: raw.tool ?? "none",
      equippedGearId: raw.equippedGearId ?? null,
      pickNonce: typeof raw.pickNonce === "number" ? raw.pickNonce : 0,
      online: raw.online !== false,
      lastSeen: typeof raw.lastSeen === "number" ? raw.lastSeen : raw.updatedAt ?? Date.now(),
      receivedAt: typeof performance !== "undefined" ? performance.now() : Date.now(),
    });
  };

  if (mode === "firebase") {
    const db = getFirebaseDb();
    if (db) {
      const col = collection(db, "rooms", code, "presence");
      const unsub: Unsubscribe = onSnapshot(
        col,
        (snapshot) => {
          snapshot.docChanges().forEach((change) => {
            if (change.type === "added" || change.type === "modified") {
              handle(change.doc.data() as PlayerPresencePayload);
            }
          });
        },
        () => {
          // Ignore transient listener errors
        }
      );
      return unsub;
    }
  }

  let channel: BroadcastChannel | null = null;
  if (typeof window !== "undefined" && "BroadcastChannel" in window) {
    channel = new BroadcastChannel(PRESENCE_CHANNEL_NAME);
    channel.onmessage = (evt: MessageEvent) => {
      if (evt.data?.type === "presence-update" && evt.data?.code === code) {
        handle(evt.data.payload as PlayerPresencePayload);
      }
    };
  }

  return () => {
    if (channel) {
      channel.close();
    }
  };
}

export async function updateCarrierWorkerState(
  code: string,
  mode: "firebase" | "local",
  payload: CarrierWorkerSyncPayload
): Promise<void> {
  const normalized: CarrierWorkerSyncPayload = {
    enabled: Boolean(payload.enabled),
    phase: payload.phase,
    position: [
      Math.round(payload.position[0] * 100) / 100,
      Math.round(payload.position[1] * 100) / 100,
      Math.round(payload.position[2] * 100) / 100,
    ],
    rotationY: Math.round(payload.rotationY * 100) / 100,
    carryingCount: Math.max(0, Math.floor(payload.carryingCount)),
    pickNonce: Math.max(0, Math.floor(payload.pickNonce)),
    updatedAt: Date.now(),
  };

  if (mode === "firebase") {
    const db = getFirebaseDb();
    if (db) {
      try {
        const ref = doc(db, "rooms", code, "presence", CARRIER_PRESENCE_DOC_ID);
        await setDoc(ref, {
          ...normalized,
          playerId: CARRIER_PRESENCE_DOC_ID,
        });
        return;
      } catch {
        // Ignore transient network errors
      }
    }
  }

  if (typeof window !== "undefined" && "BroadcastChannel" in window) {
    try {
      const channel = new BroadcastChannel(CARRIER_CHANNEL_NAME);
      channel.postMessage({ type: "carrier-update", code, payload: normalized });
      channel.close();
    } catch {
      // Ignore BroadcastChannel errors
    }
  }
}

export function subscribeCarrierWorkerState(
  code: string,
  mode: "firebase" | "local",
  onCarrier: (payload: CarrierWorkerSyncPayload) => void
): () => void {
  const handle = (raw: Partial<CarrierWorkerSyncPayload>) => {
    if (!raw || !Array.isArray(raw.position)) return;
    onCarrier({
      enabled: Boolean(raw.enabled),
      phase: raw.phase ?? "idle",
      position: [
        raw.position[0] ?? -1.45,
        raw.position[1] ?? 0,
        raw.position[2] ?? -0.45,
      ],
      rotationY: typeof raw.rotationY === "number" ? raw.rotationY : 0,
      carryingCount: typeof raw.carryingCount === "number" ? raw.carryingCount : 0,
      pickNonce: typeof raw.pickNonce === "number" ? raw.pickNonce : 0,
      updatedAt: typeof raw.updatedAt === "number" ? raw.updatedAt : Date.now(),
    });
  };

  if (mode === "firebase") {
    const db = getFirebaseDb();
    if (db) {
      const ref = doc(db, "rooms", code, "presence", CARRIER_PRESENCE_DOC_ID);
      const unsub: Unsubscribe = onSnapshot(
        ref,
        (snap) => {
          if (snap.exists()) {
            handle(snap.data() as Partial<CarrierWorkerSyncPayload>);
          }
        },
        () => {
          // Ignore transient listener errors
        }
      );
      return unsub;
    }
  }

  let channel: BroadcastChannel | null = null;
  if (typeof window !== "undefined" && "BroadcastChannel" in window) {
    channel = new BroadcastChannel(CARRIER_CHANNEL_NAME);
    channel.onmessage = (evt: MessageEvent) => {
      if (evt.data?.type === "carrier-update" && evt.data?.code === code) {
        handle(evt.data.payload as Partial<CarrierWorkerSyncPayload>);
      }
    };
  }

  return () => {
    if (channel) {
      channel.close();
    }
  };
}

export async function sendVoiceSignal(
  code: string,
  mode: "firebase" | "local",
  signal: VoiceSignalMessage
): Promise<void> {
  if (mode === "firebase") {
    const db = getFirebaseDb();
    if (db) {
      try {
        const signalsCol = collection(db, "rooms", code, "voiceSignals");
        await addDoc(signalsCol, signal);
        return;
      } catch {
        // Fall through to local BroadcastChannel if network fails
      }
    }
  }

  if (typeof window !== "undefined" && "BroadcastChannel" in window) {
    try {
      const channel = new BroadcastChannel(VOICE_SIGNAL_CHANNEL_NAME);
      channel.postMessage({ type: "voice-signal", code, signal });
      channel.close();
    } catch {
      // Ignore BroadcastChannel errors
    }
  }
}

export function subscribeVoiceSignals(
  code: string,
  mode: "firebase" | "local",
  localPlayerId: string,
  onSignal: (signal: VoiceSignalMessage) => void
): () => void {
  const seenIds = new Set<string>();
  const startedAt = Date.now() - 3000;

  const deliver = (signal: VoiceSignalMessage) => {
    if (!signal || signal.to !== localPlayerId || signal.from === localPlayerId) {
      return;
    }
    if (signal.createdAt < startedAt) return;
    if (seenIds.has(signal.id)) return;
    seenIds.add(signal.id);
    onSignal(signal);
  };

  if (mode === "firebase") {
    const db = getFirebaseDb();
    if (db) {
      const signalsCol = collection(db, "rooms", code, "voiceSignals");
      const unsub: Unsubscribe = onSnapshot(
        signalsCol,
        (snapshot) => {
          snapshot.docChanges().forEach((change) => {
            if (change.type === "added") {
              deliver(change.doc.data() as VoiceSignalMessage);
            }
          });
        },
        () => {
          // Ignore transient listener errors
        }
      );
      return unsub;
    }
  }

  let channel: BroadcastChannel | null = null;
  if (typeof window !== "undefined" && "BroadcastChannel" in window) {
    channel = new BroadcastChannel(VOICE_SIGNAL_CHANNEL_NAME);
    channel.onmessage = (evt: MessageEvent) => {
      if (evt.data?.type === "voice-signal" && evt.data?.code === code) {
        deliver(evt.data.signal as VoiceSignalMessage);
      }
    };
  }

  return () => {
    if (channel) {
      channel.close();
    }
  };
}
