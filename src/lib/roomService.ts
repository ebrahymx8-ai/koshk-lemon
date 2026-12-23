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
  BRANCH_DEFINITIONS,
  DEFAULT_ACTIVE_BRANCH_ID,
  INITIAL_LEMON_PILE,
  MAX_ROOM_PLAYERS,
  createInitialAddonStock,
  createInitialBranches,
  createInitialRushHourState,
  createShiftQuests,
  getSeatingLevel,
  isValidKioskSkinId,
  normalizeActiveBranchId,
  normalizeAddonList,
  sanitizeOwnedUpgrades,
} from "@/lib/shopCatalog";
import { getUnlockedBranchIds, isValidBranchId } from "@/lib/branchConfig";
import type {
  AddonStockMap,
  BranchId,
  BranchesMap,
  DayPhase,
  HeldItem,
  JuiceAddonId,
  KioskSkinId,
  LocalSaveSnapshot,
  PurchasedGearMap,
  RoomPlayer,
  RoomState,
  RushHourState,
  ShiftQuestState,
  ShopItemId,
  SyncedStationOutput,
  SyncedStationState,
  SyncedStationStatus,
  SyncedStationType,
  SyncedStationsMap,
  TouchScaleSettings,
  VoiceSignalMessage,
  VoiceStatus,
} from "@/types/game";

const LOCAL_STORAGE_PREFIX = "koshk-lemon-room:";
const LOCAL_STATIONS_PREFIX = "koshk-lemon-stations:";
const LOCAL_SAVE_KEY = "koshk-lemon-local-save-v3";
const LEGACY_LOCAL_SAVE_KEY = "koshk-lemon-local-save-v2";
const TOUCH_SCALE_STORAGE_KEY = "koshk-lemon-touch-scale-v1";
const DROP_KEYBIND_STORAGE_KEY = "koshk-lemon-drop-keybind-v1";
export const DEFAULT_DROP_KEY_CODE = "KeyQ";
const BROADCAST_CHANNEL_NAME = "koshk-lemon-rooms-v1";
const PRESENCE_CHANNEL_NAME = "koshk-lemon-presence-v1";
const STATIONS_CHANNEL_NAME = "koshk-lemon-stations-v1";
const VOICE_SIGNAL_CHANNEL_NAME = "koshk-lemon-voice-signals-v1";
const PLAYER_COLORS = ["#ef4444", "#3b82f6", "#10b981"];

export const STATION_IDS = {
  CUTTER: "main_cutter",
  JUICER: "main_juicer",
} as const;

export function createInitialStationsMap(): SyncedStationsMap {
  return {
    [STATION_IDS.CUTTER]: {
      stationId: STATION_IDS.CUTTER,
      type: "cutter",
      hasLemon: false,
      inputCount: 0,
      chopSteps: 0,
      juiceMl: 0,
      progress: 0,
      status: "idle",
      outputItem: "none",
      outputCount: 0,
      actionNonce: 0,
      updatedByPlayerId: "",
      updatedAt: 0,
    },
    [STATION_IDS.JUICER]: {
      stationId: STATION_IDS.JUICER,
      type: "juicer",
      hasLemon: false,
      inputCount: 0,
      chopSteps: 0,
      juiceMl: 0,
      progress: 0,
      status: "idle",
      outputItem: "none",
      outputCount: 0,
      actionNonce: 0,
      updatedByPlayerId: "",
      updatedAt: 0,
    },
  };
}

export function normalizeStationState(
  raw: Partial<SyncedStationState> | null | undefined,
  fallbackId: string,
  fallbackType: SyncedStationType
): SyncedStationState {
  const status: SyncedStationStatus =
    raw?.status === "processing" || raw?.status === "ready" ? raw.status : "idle";
  const outputItem: SyncedStationOutput =
    raw?.outputItem === "cut_lemon" || raw?.outputItem === "juice_cup"
      ? raw.outputItem
      : "none";
  const type: SyncedStationType =
    raw?.type === "cutter" || raw?.type === "juicer" ? raw.type : fallbackType;
  const inputCount =
    typeof raw?.inputCount === "number" && Number.isFinite(raw.inputCount)
      ? Math.max(0, Math.floor(raw.inputCount))
      : 0;
  const chopSteps =
    typeof raw?.chopSteps === "number" && Number.isFinite(raw.chopSteps)
      ? Math.max(0, Math.floor(raw.chopSteps))
      : 0;
  const juiceMl =
    typeof raw?.juiceMl === "number" && Number.isFinite(raw.juiceMl)
      ? Math.max(0, Math.round(raw.juiceMl))
      : 0;
  const progress =
    typeof raw?.progress === "number" && Number.isFinite(raw.progress)
      ? Math.max(0, Math.min(1, Math.round(raw.progress * 1000) / 1000))
      : 0;
  const outputCount =
    typeof raw?.outputCount === "number" && Number.isFinite(raw.outputCount)
      ? Math.max(0, Math.floor(raw.outputCount))
      : 0;
  const actionNonce =
    typeof raw?.actionNonce === "number" && Number.isFinite(raw.actionNonce)
      ? Math.max(0, Math.floor(raw.actionNonce))
      : 0;
  const updatedAt =
    typeof raw?.updatedAt === "number" && Number.isFinite(raw.updatedAt)
      ? Math.max(0, Math.floor(raw.updatedAt))
      : 0;

  return {
    stationId:
      typeof raw?.stationId === "string" && raw.stationId.trim().length > 0
        ? raw.stationId.trim()
        : fallbackId,
    type,
    hasLemon: Boolean(raw?.hasLemon) || inputCount > 0,
    inputCount,
    chopSteps,
    juiceMl,
    progress,
    status,
    outputItem,
    outputCount,
    actionNonce,
    updatedByPlayerId:
      typeof raw?.updatedByPlayerId === "string" ? raw.updatedByPlayerId : "",
    updatedAt,
  };
}

export function normalizeStationsMap(
  raw?: Partial<Record<string, Partial<SyncedStationState>>> | null
): SyncedStationsMap {
  const base = createInitialStationsMap();
  if (!raw || typeof raw !== "object") return base;
  const result: SyncedStationsMap = { ...base };
  for (const [key, entry] of Object.entries(raw)) {
    if (!entry || typeof entry !== "object") continue;
    const fallbackType: SyncedStationType =
      key.includes("juicer") || entry.type === "juicer" ? "juicer" : "cutter";
    result[key] = normalizeStationState(entry, key, fallbackType);
  }
  return result;
}

export const HEARTBEAT_INTERVAL_MS = 12_000;
export const PLAYER_STALE_TIMEOUT_MS = 90_000;
export const OFFLINE_GRACE_MS = 35_000;

export interface PlayerPresencePayload {
  playerId: string;
  position: [number, number, number];
  velocity: [number, number];
  rotationY: number;
  moving: boolean;
  micMuted: boolean;
  micStatus?: VoiceStatus;
  audioLevel?: number;
  heldItem?: HeldItem;
  cupAddons?: JuiceAddonId[];
  tool?: "none" | "scoop" | "basket";
  equippedGearId?: ShopItemId | null;
  pickNonce?: number;
  online: boolean;
  lastSeen: number;
  kicked?: boolean;
  updatedAt: number;
  receivedAt?: number;
}

/**
 * Recursively strips all `undefined` properties before writing to Firestore
 * so `setDoc` / `tx.set` / `addDoc` can never throw `invalid-argument`.
 */
function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

function toAsciiDigits(input: string): string {
  return input
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

export function normalizeRoomCode(input: string): string {
  return toAsciiDigits(String(input ?? ""))
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

export function generateRoomCode(): string {
  return normalizeRoomCode(String(Math.floor(1000 + Math.random() * 9000)));
}

function extractFirestoreErrorDetails(err: unknown): { code: string; message: string } {
  const code =
    typeof err === "object" && err !== null && "code" in err
      ? String((err as { code?: unknown }).code ?? "")
      : "";
  const message = err instanceof Error ? err.message : String(err ?? "");
  return { code, message };
}

function mapFirestoreRoomError(err: unknown, context: "create" | "join"): string {
  const { code, message: msg } = extractFirestoreErrorDetails(err);

  if (msg === "NOT_FOUND") {
    return "رمز الغرفة غير موجود. تأكد من الرمز وحاول مرة أخرى.";
  }
  if (msg === "ROOM_CLOSED") {
    return "الغرفة مغلقة حالياً ولا يمكن الانضمام إليها.";
  }
  if (msg === "PLAYER_KICKED") {
    return "تم طردك من هذه الغرفة بواسطة المضيف.";
  }
  if (msg === "ROOM_FULL") {
    return "الغرفة ممتلئة (الحد الأقصى 3 لاعبين).";
  }
  if (
    code === "permission-denied" ||
    msg.includes("permission-denied") ||
    msg.includes("Missing or insufficient permissions")
  ) {
    return "تم رفض صلاحيات Firestore (permission-denied). تحقق من قواعد الأمان لمجموعة الغرف.";
  }
  if (code === "unavailable" || code === "deadline-exceeded") {
    return "تعذّر الاتصال بخادم Firestore حالياً. تحقق من الإنترنت وحاول مرة أخرى.";
  }
  const detail = code || msg || "خطأ غير متوقع";
  return context === "create"
    ? `تعذّر إنشاء الغرفة (${detail}).`
    : `تعذّر الانضمام للغرفة (${detail}).`;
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

export function readDropKeyCode(): string {
  if (typeof window === "undefined") return DEFAULT_DROP_KEY_CODE;
  try {
    const raw = window.localStorage.getItem(DROP_KEYBIND_STORAGE_KEY);
    if (!raw || raw.trim().length === 0) return DEFAULT_DROP_KEY_CODE;
    return raw.trim();
  } catch {
    return DEFAULT_DROP_KEY_CODE;
  }
}

export function writeDropKeyCode(code: string): void {
  if (typeof window === "undefined") return;
  const clean = (code ?? "").trim() || DEFAULT_DROP_KEY_CODE;
  try {
    window.localStorage.setItem(DROP_KEYBIND_STORAGE_KEY, clean);
  } catch {
    // Ignore storage quota issues
  }
}

export function formatKeyCodeLabel(code: string): string {
  if (!code) return "Q";
  if (code.startsWith("Key") && code.length === 4) return code.slice(3).toUpperCase();
  if (code.startsWith("Digit") && code.length === 6) return code.slice(5);
  if (code === "Space") return "Space";
  if (code === "Backspace") return "Bksp";
  return code.slice(0, 6);
}

export function normalizeBranches(
  input?: Partial<Record<string, unknown>>,
  unlockedBranches?: unknown[]
): BranchesMap {
  const base = createInitialBranches();
  const src =
    input && typeof input === "object"
      ? (input as Partial<
          Record<
            string,
            { unlocked?: boolean; level?: number; hasWorker?: boolean } | undefined
          >
        >)
      : {};

  const unlockedSet = new Set<BranchId>([DEFAULT_ACTIVE_BRANCH_ID]);
  if (Array.isArray(unlockedBranches)) {
    for (const id of unlockedBranches) {
      if (isValidBranchId(id)) unlockedSet.add(id);
    }
  }

  for (const def of BRANCH_DEFINITIONS) {
    // Backward-compatible legacy keys for original 3 branches
    const legacyFallback =
      def.id === "al_awali"
        ? src.north_street
        : def.id === "al_aziziyah"
          ? src.east_district
          : def.id === "batha_quraish"
            ? src.station_branch
            : undefined;
    const rawEntry = src[def.id] ?? legacyFallback;
    const isUnlocked =
      def.id === DEFAULT_ACTIVE_BRANCH_ID ||
      unlockedSet.has(def.id) ||
      Boolean(rawEntry?.unlocked);
    const level =
      typeof rawEntry?.level === "number"
        ? Math.max(1, Math.min(5, Math.floor(rawEntry.level)))
        : 1;
    base[def.id] = {
      unlocked: isUnlocked,
      level,
      hasWorker: false,
    };
  }
  return base;
}

function normalizePlayer(raw: Partial<RoomPlayer>, fallbackIndex: number): RoomPlayer {
  const now = Date.now();
  const safeName =
    typeof raw.name === "string" && raw.name.trim().length > 0
      ? raw.name.trim()
      : `لاعب ${fallbackIndex + 1}`;
  const player: RoomPlayer = {
    id: raw.id && raw.id.trim().length > 0 ? raw.id.trim() : `p-unknown-${fallbackIndex}`,
    name: safeName,
    color: raw.color ?? PLAYER_COLORS[fallbackIndex % PLAYER_COLORS.length],
    joinedAt: typeof raw.joinedAt === "number" ? raw.joinedAt : now,
    micMuted: Boolean(raw.micMuted),
    lastSeen: typeof raw.lastSeen === "number" ? raw.lastSeen : now,
    online: raw.online !== false,
    kicked: Boolean(raw.kicked),
  };
  if (Array.isArray(raw.position) && raw.position.length === 3) {
    player.position = [
      Number(raw.position[0]) || 0,
      Number(raw.position[1]) || 0,
      Number(raw.position[2]) || 0,
    ];
  }
  if (typeof raw.rotationY === "number" && Number.isFinite(raw.rotationY)) {
    player.rotationY = raw.rotationY;
  }
  return player;
}

export function isPlayerStale(player: RoomPlayer, now = Date.now()): boolean {
  const refTs = player.lastSeen || player.joinedAt || 0;
  if (!refTs) return false;
  const age = now - refTs;
  // Never consider a player stale when clock skew makes age negative or tiny
  if (age < 0) return false;
  if (player.online === false && age >= OFFLINE_GRACE_MS) {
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

    const hasWorldPos =
      existing?.location === "world" &&
      Array.isArray(existing.position) &&
      existing.position.length === 3 &&
      Number.isFinite(existing.position[0]) &&
      Number.isFinite(existing.position[2]);

    const rotY =
      typeof existing?.rotation === "number" && Number.isFinite(existing.rotation)
        ? Math.round(existing.rotation * 1000) / 1000
        : 0;

    if (holderValid) {
      result[id] = {
        itemId: id,
        owned: true,
        placedOnTable: false,
        placed: false,
        location: "held",
        rotation: rotY,
        heldByPlayerId: holder,
        slotIndex,
      };
    } else if (hasWorldPos && existing?.position) {
      result[id] = {
        itemId: id,
        owned: true,
        placedOnTable: false,
        placed: true,
        location: "world",
        position: [
          Math.round(existing.position[0] * 100) / 100,
          0,
          Math.round(existing.position[2] * 100) / 100,
        ],
        rotation: rotY,
        heldByPlayerId: null,
        slotIndex,
      };
    } else {
      result[id] = {
        itemId: id,
        owned: true,
        placedOnTable: true,
        placed: true,
        location: "table",
        rotation: rotY,
        heldByPlayerId: null,
        slotIndex,
      };
    }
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
        placed: true,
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

export function normalizeReputation(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.round(Math.max(1, Math.min(5, value)) * 100) / 100;
  }
  return 4.2;
}

export function normalizeOwnedKioskSkins(input?: unknown[]): KioskSkinId[] {
  const unique = new Set<KioskSkinId>(["classic"]);
  if (Array.isArray(input)) {
    for (const id of input) {
      if (isValidKioskSkinId(id)) {
        unique.add(id);
      }
    }
  }
  return Array.from(unique);
}

export function normalizeActiveKioskSkin(
  value: unknown,
  owned: KioskSkinId[]
): KioskSkinId {
  if (isValidKioskSkinId(value) && owned.includes(value)) {
    return value;
  }
  return "classic";
}

export function normalizeShiftQuests(
  input: unknown,
  shiftNumber: number
): ShiftQuestState[] {
  const fallback = createShiftQuests(shiftNumber);
  if (!Array.isArray(input) || input.length === 0) return fallback;
  const cleaned: ShiftQuestState[] = [];
  for (const raw of input) {
    if (!raw || typeof raw !== "object") continue;
    const q = raw as Partial<ShiftQuestState>;
    if (
      typeof q.id !== "string" ||
      !q.id ||
      (q.kind !== "clean_sales" && q.kind !== "addon_sales" && q.kind !== "vip_serve") ||
      typeof q.title !== "string" ||
      typeof q.target !== "number" ||
      q.target <= 0
    ) {
      continue;
    }
    const target = Math.max(1, Math.floor(q.target));
    const progress =
      typeof q.progress === "number"
        ? Math.max(0, Math.min(target, Math.floor(q.progress)))
        : 0;
    const completed = Boolean(q.completed) || progress >= target;
    cleaned.push({
      id: q.id,
      kind: q.kind,
      title: q.title,
      progress,
      target,
      reward: typeof q.reward === "number" ? Math.max(10, Math.round(q.reward)) : 60,
      completed,
      rewardClaimed: Boolean(q.rewardClaimed),
    });
  }
  return cleaned.length > 0 ? cleaned : fallback;
}

export function normalizeRushHour(raw: unknown): RushHourState {
  if (!raw || typeof raw !== "object") return createInitialRushHourState();
  const r = raw as Partial<RushHourState>;
  const phase =
    r.phase === "warning" || r.phase === "active" ? r.phase : "idle";
  const priceMultiplier =
    typeof r.priceMultiplier === "number" && Number.isFinite(r.priceMultiplier)
      ? Math.max(1, Math.min(2.5, r.priceMultiplier))
      : 1;
  const endsAt =
    typeof r.endsAt === "number" && Number.isFinite(r.endsAt)
      ? Math.max(0, Math.floor(r.endsAt))
      : 0;
  return { phase, priceMultiplier, endsAt };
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
      const ownedUpgrades = sanitizeOwnedUpgrades(parsed.ownedUpgrades);
      const seatingLevel = getSeatingLevel(ownedUpgrades);
        const branches = normalizeBranches(
          parsed.branches as Record<string, unknown>,
          parsed.unlockedBranches
        );
        const rawActive = normalizeActiveBranchId(parsed.activeBranchId);
        const safeActive = branches[rawActive]?.unlocked
          ? rawActive
          : DEFAULT_ACTIVE_BRANCH_ID;
        const ownedKioskSkins = normalizeOwnedKioskSkins(parsed.ownedKioskSkins);
        const activeKioskSkin = normalizeActiveKioskSkin(
          parsed.activeKioskSkin,
          ownedKioskSkins
        );
        const shiftNumber =
          typeof parsed.shiftNumber === "number" && parsed.shiftNumber >= 1
            ? Math.floor(parsed.shiftNumber)
            : 1;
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
        activeBranchId: safeActive,
        unlockedBranches: getUnlockedBranchIds(branches),
        branches,
        tableLightingOwned: ownedUpgrades.includes("table_lighting"),
        seatingOwned: seatingLevel > 0,
        seatingLevel,
        addonStock: normalizeAddonStock(parsed.addonStock),
        timeOfDay: normalizeDayPhase(parsed.timeOfDay),
        reputation: normalizeReputation(parsed.reputation),
        shiftNumber,
        shiftQuests: normalizeShiftQuests(parsed.shiftQuests, shiftNumber),
        ownedKioskSkins,
        activeKioskSkin,
        roundStartedAt:
          typeof parsed.roundStartedAt === "number" ? parsed.roundStartedAt : undefined,
        lastRoundSummary: parsed.lastRoundSummary ?? null,
      };
    }

    // Migrate v2 progress seamlessly while upgrading the mountain to 100,000 lemons
    const rawLegacy = window.localStorage.getItem(LEGACY_LOCAL_SAVE_KEY);
    if (!rawLegacy) return null;
    const legacy = JSON.parse(rawLegacy) as Partial<LocalSaveSnapshot>;
    const legacyOwned = sanitizeOwnedUpgrades(legacy.ownedUpgrades);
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
  const ownedUpgrades = sanitizeOwnedUpgrades(raw.ownedUpgrades);
  const playerIds = new Set(players.map((p) => p.id));
  const derivedSeatingLevel = getSeatingLevel(ownedUpgrades);
  const tableLightingOwned =
    Boolean(raw.tableLightingOwned) && ownedUpgrades.includes("table_lighting");
  const seatingOwned =
    Boolean(raw.seatingOwned || derivedSeatingLevel > 0) && derivedSeatingLevel > 0;
  const normalizedBranches = normalizeBranches(
    raw.branches as Record<string, unknown>,
    raw.unlockedBranches
  );
  const candidateActive = normalizeActiveBranchId(raw.activeBranchId);
  const safeActiveBranch = normalizedBranches[candidateActive]?.unlocked
    ? candidateActive
    : DEFAULT_ACTIVE_BRANCH_ID;
  const ownedKioskSkins = normalizeOwnedKioskSkins(raw.ownedKioskSkins);
  const activeKioskSkin = normalizeActiveKioskSkin(raw.activeKioskSkin, ownedKioskSkins);
  const shiftNumber =
    typeof raw.shiftNumber === "number" && raw.shiftNumber >= 1
      ? Math.floor(raw.shiftNumber)
      : 1;
  const room: RoomState = {
    code: normalizeRoomCode(raw.code ?? "0000"),
    mode: raw.mode === "firebase" ? "firebase" : "local",
    hostId,
    closed: Boolean(raw.closed),
    kickedPlayerIds: Array.isArray(raw.kickedPlayerIds) ? raw.kickedPlayerIds : [],
    processedTxIds: Array.isArray(raw.processedTxIds) ? raw.processedTxIds.slice(-80) : [],
    activeBranchId: safeActiveBranch,
    unlockedBranches: getUnlockedBranchIds(normalizedBranches),
    timeOfDay: normalizeDayPhase(raw.timeOfDay),
    tableLightingOwned,
    seatingOwned,
    seatingLevel: seatingOwned ? derivedSeatingLevel : 0,
    addonStock: normalizeAddonStock(raw.addonStock),
    reputation: normalizeReputation(raw.reputation),
    shiftNumber,
    shiftQuests: normalizeShiftQuests(raw.shiftQuests, shiftNumber),
    rushHour: normalizeRushHour(raw.rushHour),
    ownedKioskSkins,
    activeKioskSkin,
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
    branches: normalizedBranches,
    stations: normalizeStationsMap(raw.stations),
    players,
    updatedAt: typeof raw.updatedAt === "number" ? raw.updatedAt : Date.now(),
  };
  if (typeof raw.closedReason === "string" && raw.closedReason.length > 0) {
    room.closedReason = raw.closedReason;
  }
  return room;
}

function readLocalRoom(codeInput: string): RoomState | null {
  if (typeof window === "undefined") return null;
  const code = normalizeRoomCode(codeInput);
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
  const normalizedCode = normalizeRoomCode(room.code);
  const payload = normalizedCode === room.code ? room : { ...room, code: normalizedCode };
  try {
    window.localStorage.setItem(
      `${LOCAL_STORAGE_PREFIX}${normalizedCode}`,
      JSON.stringify(payload)
    );
    if ("BroadcastChannel" in window) {
      const channel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
      channel.postMessage({ type: "room-update", code: normalizedCode, room: payload });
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
    timeOfDay?: DayPhase;
    addonStock?: AddonStockMap;
    reputation?: number;
    shiftNumber?: number;
    shiftQuests?: ShiftQuestState[];
    rushHour?: RushHourState;
    ownedKioskSkins?: KioskSkinId[];
    activeKioskSkin?: KioskSkinId;
    stations?: SyncedStationsMap;
    branches: BranchesMap;
  }
): Promise<RoomActionResult> {
  const cleanPlayerId = (playerId ?? "").trim() || createLocalPlayerId();
  const code = generateRoomCode();
  const now = Date.now();
  const host: RoomPlayer = {
    id: cleanPlayerId,
    name: (playerName ?? "").trim() || "لاعب",
    color: PLAYER_COLORS[0],
    joinedAt: now,
    lastSeen: now,
    online: true,
    kicked: false,
  };

  const seedOwned = sanitizeOwnedUpgrades(seedState?.ownedUpgrades);
  const seedSeatingLevel = getSeatingLevel(seedOwned);
  const seedBranches = normalizeBranches(seedState?.branches as Record<string, unknown>);
  const seedActive = normalizeActiveBranchId(seedState?.activeBranchId);
  const seedOwnedSkins = normalizeOwnedKioskSkins(seedState?.ownedKioskSkins);
  const seedActiveSkin = normalizeActiveKioskSkin(
    seedState?.activeKioskSkin,
    seedOwnedSkins
  );
  const seedShift =
    typeof seedState?.shiftNumber === "number" && seedState.shiftNumber >= 1
      ? Math.floor(seedState.shiftNumber)
      : 1;
  const initialRoom: RoomState = {
    code,
    mode: isFirebaseConfigured ? "firebase" : "local",
    hostId: cleanPlayerId,
    closed: false,
    kickedPlayerIds: [],
    processedTxIds: [],
    activeBranchId: seedBranches[seedActive]?.unlocked
      ? seedActive
      : DEFAULT_ACTIVE_BRANCH_ID,
    unlockedBranches: getUnlockedBranchIds(seedBranches),
    timeOfDay: normalizeDayPhase(seedState?.timeOfDay),
    tableLightingOwned: seedOwned.includes("table_lighting"),
    seatingOwned: seedSeatingLevel > 0,
    seatingLevel: seedSeatingLevel,
    addonStock: normalizeAddonStock(seedState?.addonStock),
    reputation: normalizeReputation(seedState?.reputation),
    shiftNumber: seedShift,
    shiftQuests: normalizeShiftQuests(seedState?.shiftQuests, seedShift),
    rushHour: normalizeRushHour(seedState?.rushHour),
    ownedKioskSkins: seedOwnedSkins,
    activeKioskSkin: seedActiveSkin,
    sharedBalance: seedState?.balance ?? 0,
    cupsServed: seedState?.cupsServed ?? 0,
    lemonPileCount: seedState?.lemonPileCount ?? INITIAL_LEMON_PILE,
    ownedUpgrades: seedOwned,
    purchasedGear: normalizePurchasedGear(seedOwned, seedState?.purchasedGear),
    kioskLevel: seedState?.kioskLevel ?? 1,
    branches: seedBranches,
    stations: normalizeStationsMap(seedState?.stations),
    players: [host],
    updatedAt: now,
  };

  const db = getFirebaseDb();
  if (db) {
    try {
      const ref = doc(db, "rooms", code);
      await setDoc(ref, stripUndefinedDeep(initialRoom), { merge: true });
      const seedStations = normalizeStationsMap(seedState?.stations);
      await Promise.all(
        Object.values(seedStations).map((st) =>
          setDoc(
            doc(db, "rooms", code, "stations", st.stationId),
            stripUndefinedDeep(st),
            { merge: true }
          )
        )
      );
      const hostPresenceRef = doc(db, "rooms", code, "presence", cleanPlayerId);
      await setDoc(
        hostPresenceRef,
        stripUndefinedDeep({
          playerId: cleanPlayerId,
          position: [0, 1.68, -0.65],
          velocity: [0, 0],
          rotationY: 0,
          moving: false,
          micMuted: false,
          heldItem: { type: "none", count: 0, addons: [] },
          cupAddons: [],
          tool: "none",
          equippedGearId: null,
          pickNonce: 0,
          online: true,
          lastSeen: now,
          updatedAt: now,
        }),
        { merge: true }
      );
      return { ok: true, room: initialRoom };
    } catch (err) {
      const { code: errCode, message: errMsg } = extractFirestoreErrorDetails(err);
      console.error("[roomService] createRoom failed", {
        code: errCode,
        message: errMsg,
        roomCode: code,
        playerId: cleanPlayerId,
        err,
      });
      return { ok: false, error: mapFirestoreRoomError(err, "create") };
    }
  }

  writeLocalRoom(initialRoom);
  return { ok: true, room: initialRoom };
}

export function pickNextHostId(
  players: RoomPlayer[],
  currentHostId: string
): string {
  if (players.length === 0) return "";
  if (currentHostId && players.some((p) => p.id === currentHostId)) {
    return currentHostId;
  }
  const sorted = [...players].sort((a, b) => {
    if (a.online !== b.online) return a.online ? -1 : 1;
    return (a.joinedAt || 0) - (b.joinedAt || 0);
  });
  return sorted[0]?.id ?? "";
}

export async function joinRoom(
  codeInput: string,
  playerId: string,
  playerName: string
): Promise<RoomActionResult> {
  const cleanCode = normalizeRoomCode(codeInput);
  const cleanPlayerId = (playerId ?? "").trim();
  const safePlayerName = (playerName ?? "").trim() || "لاعب";

  if (!cleanCode || cleanCode.length < 4) {
    return { ok: false, error: "أدخل رمز غرفة صحيح (4 أرقام على الأقل)." };
  }
  if (!cleanPlayerId) {
    return { ok: false, error: "معرّف اللاعب غير جاهز بعد، أعد المحاولة." };
  }

  const now = Date.now();
  const db = getFirebaseDb();
  if (db) {
    try {
      const ref = doc(db, "rooms", cleanCode);
      const updated = await runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists()) {
          throw new Error("NOT_FOUND");
        }
        const data = normalizeRoom(snap.data() as Partial<RoomState>);
        if (data.closed) {
          throw new Error("ROOM_CLOSED");
        }
        if (data.kickedPlayerIds?.includes(cleanPlayerId)) {
          throw new Error("PLAYER_KICKED");
        }

        // Do NOT reject or drop existing players / host on delayed first heartbeat or temporary online: false
        const activePlayers = [...data.players];

        const existingIdx = activePlayers.findIndex((p) => p.id === cleanPlayerId);
        if (existingIdx === -1) {
          if (activePlayers.length >= MAX_ROOM_PLAYERS) {
            throw new Error("ROOM_FULL");
          }
          activePlayers.push({
            id: cleanPlayerId,
            name: safePlayerName,
            color: PLAYER_COLORS[activePlayers.length % PLAYER_COLORS.length],
            joinedAt: now,
            lastSeen: now,
            online: true,
            kicked: false,
          });
        } else {
          activePlayers[existingIdx] = {
            ...activePlayers[existingIdx],
            name: safePlayerName || activePlayers[existingIdx].name,
            lastSeen: now,
            online: true,
            kicked: false,
          };
        }
        const nextHostId = pickNextHostId(activePlayers, data.hostId);
        const nextRoom: RoomState = stripUndefinedDeep({
          ...data,
          code: cleanCode,
          mode: "firebase",
          closed: false,
          hostId: nextHostId,
          players: activePlayers,
          updatedAt: now,
        });
        tx.set(ref, nextRoom, { merge: true });
        return nextRoom;
      });

      // Immediately create/merge the joining player's presence document
      const presenceRef = doc(db, "rooms", cleanCode, "presence", cleanPlayerId);
      await setDoc(
        presenceRef,
        stripUndefinedDeep({
          playerId: cleanPlayerId,
          position: [1.2, 1.68, -0.65],
          velocity: [0, 0],
          rotationY: 0,
          moving: false,
          micMuted: false,
          heldItem: { type: "none", count: 0, addons: [] },
          cupAddons: [],
          tool: "none",
          equippedGearId: null,
          pickNonce: 0,
          online: true,
          lastSeen: now,
          kicked: false,
          updatedAt: now,
        }),
        { merge: true }
      );

      return { ok: true, room: updated };
    } catch (err) {
      const { code: errCode, message: errMsg } = extractFirestoreErrorDetails(err);
      console.error("[roomService] joinRoom failed", {
        code: errCode,
        message: errMsg,
        roomCode: cleanCode,
        playerId: cleanPlayerId,
        err,
      });
      // Never silently fall back to a local demo room when Firebase is configured
      return { ok: false, error: mapFirestoreRoomError(err, "join") };
    }
  }

  const existing = readLocalRoom(cleanCode);
  if (!existing) {
    return { ok: false, error: "رمز الغرفة غير موجود محلياً. أنشئ غرفة أولاً أو تحقق من الرمز." };
  }

  if (existing.closed) {
    return { ok: false, error: "الغرفة مغلقة حالياً ولا يمكن الانضمام إليها." };
  }

  if (existing.kickedPlayerIds?.includes(cleanPlayerId)) {
    return { ok: false, error: "تم طردك من هذه الغرفة بواسطة المضيف." };
  }

  const activePlayers = [...existing.players];

  const existingIdx = activePlayers.findIndex((p) => p.id === cleanPlayerId);
  if (existingIdx === -1) {
    if (activePlayers.length >= MAX_ROOM_PLAYERS) {
      return { ok: false, error: "الغرفة ممتلئة (الحد الأقصى 3 لاعبين)." };
    }
    activePlayers.push({
      id: cleanPlayerId,
      name: safePlayerName,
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
    code: cleanCode,
    closed: false,
    hostId: pickNextHostId(activePlayers, existing.hostId),
    players: activePlayers,
    updatedAt: now,
  };
  writeLocalRoom(nextRoom);
  return { ok: true, room: nextRoom };
}

export async function leaveRoom(
  codeInput: string,
  playerId: string,
  mode: "firebase" | "local"
): Promise<void> {
  const code = normalizeRoomCode(codeInput);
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
          const remaining = data.players.filter((p) => p.id !== playerId);
          const nextHostId = pickNextHostId(remaining, data.hostId);
          tx.set(
            ref,
            stripUndefinedDeep({
              ...data,
              closed: false,
              hostId: nextHostId,
              players: remaining,
              purchasedGear: releaseGearHeldBy(data.purchasedGear, playerId),
              updatedAt: now,
            })
          );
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
  if (!localRoom) return;
  const remaining = localRoom.players.filter((p) => p.id !== playerId);
  writeLocalRoom({
    ...localRoom,
    closed: false,
    hostId: pickNextHostId(remaining, localRoom.hostId),
    players: remaining,
    purchasedGear: releaseGearHeldBy(localRoom.purchasedGear, playerId),
    updatedAt: now,
  });
}

export async function kickPlayerFromRoom(
  codeInput: string,
  mode: "firebase" | "local",
  hostId: string,
  targetPlayerId: string
): Promise<boolean> {
  if (!targetPlayerId || targetPlayerId === hostId) return false;
  const code = normalizeRoomCode(codeInput);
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
          tx.set(
            ref,
            stripUndefinedDeep({
              ...data,
              players: remaining,
              purchasedGear: releaseGearHeldBy(data.purchasedGear, targetPlayerId),
              kickedPlayerIds: Array.from(kickedSet),
              updatedAt: now,
            })
          );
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
  codeInput: string,
  mode: "firebase" | "local",
  playerId: string,
  online: boolean
): Promise<void> {
  const code = normalizeRoomCode(codeInput);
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
          tx.set(
            roomRef,
            stripUndefinedDeep({
              ...data,
              players: nextPlayers,
              updatedAt: now,
            })
          );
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
  codeInput: string,
  mode: "firebase" | "local"
): Promise<void> {
  const code = normalizeRoomCode(codeInput);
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

          const activePlayers = data.players.filter((p) => !isPlayerStale(p, now));
          const nextHostId = pickNextHostId(activePlayers, data.hostId);
          if (
            activePlayers.length !== data.players.length ||
            nextHostId !== data.hostId
          ) {
            const activeIds = new Set(activePlayers.map((p) => p.id));
            tx.set(
              roomRef,
              stripUndefinedDeep({
                ...data,
                closed: false,
                hostId: nextHostId,
                players: activePlayers,
                purchasedGear: normalizePurchasedGear(
                  data.ownedUpgrades,
                  data.purchasedGear,
                  activeIds
                ),
                updatedAt: now,
              })
            );
          }
        });
        return;
      } catch {
        // Ignore transient errors
      }
    }
  }

  const localRoom = readLocalRoom(code);
  if (!localRoom) return;
  const activePlayers = localRoom.players.filter((p) => !isPlayerStale(p, now));
  const nextHostId = pickNextHostId(activePlayers, localRoom.hostId);
  if (
    activePlayers.length !== localRoom.players.length ||
    nextHostId !== localRoom.hostId
  ) {
    const activeIds = new Set(activePlayers.map((p) => p.id));
    writeLocalRoom({
      ...localRoom,
      closed: false,
      hostId: nextHostId,
      players: activePlayers,
      purchasedGear: normalizePurchasedGear(
        localRoom.ownedUpgrades,
        localRoom.purchasedGear,
        activeIds
      ),
      updatedAt: now,
    });
  }
}

/**
 * Best-effort immediate exit signal on pagehide / beforeunload.
 * Removes ONLY the departing player (and transfers hostId if they were host),
 * never closing the room for remaining players.
 */
export function signalImmediateExit(
  codeInput: string,
  mode: "firebase" | "local",
  playerId: string
): void {
  const code = normalizeRoomCode(codeInput);
  void leaveRoom(code, playerId, mode);

  if (mode === "firebase" && typeof fetch === "function") {
    const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
    const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
    if (projectId && apiKey) {
      const nowStr = String(Date.now());
      try {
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
  unlockedBranches?: BranchId[];
  addonStock?: AddonStockMap;
  ownedKioskSkins?: KioskSkinId[];
  activeKioskSkin?: KioskSkinId;
  shiftQuests?: ShiftQuestState[];
  reputation?: number;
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
    const nextBranches = txInput.branches
      ? normalizeBranches(
          txInput.branches as Record<string, unknown>,
          txInput.unlockedBranches
        )
      : current.branches;
    const mergedSkins = txInput.ownedKioskSkins
      ? normalizeOwnedKioskSkins([
          ...(current.ownedKioskSkins ?? ["classic"]),
          ...txInput.ownedKioskSkins,
        ])
      : normalizeOwnedKioskSkins(current.ownedKioskSkins);
    const nextActiveSkin = txInput.activeKioskSkin
      ? normalizeActiveKioskSkin(txInput.activeKioskSkin, mergedSkins)
      : normalizeActiveKioskSkin(current.activeKioskSkin, mergedSkins);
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
      branches: nextBranches,
      unlockedBranches: getUnlockedBranchIds(nextBranches),
      addonStock: txInput.addonStock
        ? normalizeAddonStock(txInput.addonStock)
        : current.addonStock,
      ownedKioskSkins: mergedSkins,
      activeKioskSkin: nextActiveSkin,
      shiftQuests: txInput.shiftQuests
        ? normalizeShiftQuests(txInput.shiftQuests, current.shiftNumber)
        : current.shiftQuests,
      reputation:
        typeof txInput.reputation === "number"
          ? normalizeReputation(txInput.reputation)
          : current.reputation,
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
            tx.set(ref, stripUndefinedDeep(next));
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
      | "unlockedBranches"
      | "timeOfDay"
      | "addonStock"
      | "reputation"
      | "shiftNumber"
      | "shiftQuests"
      | "rushHour"
      | "ownedKioskSkins"
      | "activeKioskSkin"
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
          const mergedSkins = normalizeOwnedKioskSkins([
            ...(current.ownedKioskSkins ?? ["classic"]),
            ...(patch.ownedKioskSkins ?? []),
          ]);
          const nextActiveSkin = patch.activeKioskSkin
            ? normalizeActiveKioskSkin(patch.activeKioskSkin, mergedSkins)
            : normalizeActiveKioskSkin(current.activeKioskSkin, mergedSkins);
          tx.set(
            ref,
            stripUndefinedDeep({
              ...current,
              ...patch,
              ownedUpgrades: mergedUpgrades,
              purchasedGear: mergedGear,
              ownedKioskSkins: mergedSkins,
              activeKioskSkin: nextActiveSkin,
              updatedAt: Date.now(),
            })
          );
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
  codeInput: string,
  mode: "firebase" | "local",
  onUpdate: (room: RoomState) => void,
  onError?: (errorMessage: string) => void
): () => void {
  const code = normalizeRoomCode(codeInput);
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
              code,
              mode: "firebase",
            });
          }
        },
        (err) => {
          onError?.(mapFirestoreRoomError(err, "join"));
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

/**
 * Starts the live room `onSnapshot` listener and awaits the first confirmed snapshot
 * BEFORE the caller announces join success (surfacing permission-denied / not-found / closed).
 */
export function connectRoomListener(
  codeInput: string,
  mode: "firebase" | "local",
  onUpdate: (room: RoomState) => void,
  timeoutMs = 8000
): Promise<
  | { ok: true; room: RoomState; unsubscribe: () => void }
  | { ok: false; error: string }
> {
  const code = normalizeRoomCode(codeInput);
  if (!code) {
    return Promise.resolve({
      ok: false,
      error: "رمز الغرفة فارغ أو غير صالح.",
    });
  }

  if (mode === "firebase") {
    const db = getFirebaseDb();
    if (!db) {
      return Promise.resolve({
        ok: false,
        error: "خدمة Firebase غير مهيأة على هذا الجهاز.",
      });
    }

    return new Promise((resolve) => {
      let settled = false;
      const ref = doc(db, "rooms", code);

      const timer =
        typeof window !== "undefined"
          ? window.setTimeout(() => {
              if (settled) return;
              settled = true;
              unsub();
              resolve({
                ok: false,
                error: "انتهت مهلة الاتصال بغرفة Firestore. تحقق من الشبكة وحاول مجدداً.",
              });
            }, timeoutMs)
          : null;

      const clearTimer = () => {
        if (timer !== null && typeof window !== "undefined") {
          window.clearTimeout(timer);
        }
      };

      const unsub: Unsubscribe = onSnapshot(
        ref,
        (snap) => {
          if (!snap.exists()) {
            if (!settled) {
              settled = true;
              clearTimer();
              unsub();
              resolve({
                ok: false,
                error: "رمز الغرفة غير موجود. تأكد من الرمز وحاول مرة أخرى.",
              });
            }
            return;
          }

          const liveRoom: RoomState = {
            ...normalizeRoom(snap.data() as Partial<RoomState>),
            code,
            mode: "firebase",
          };

          if (!settled) {
            settled = true;
            clearTimer();
            if (liveRoom.closed) {
              unsub();
              resolve({
                ok: false,
                error: "الغرفة مغلقة حالياً ولا يمكن الانضمام إليها.",
              });
              return;
            }
            resolve({ ok: true, room: liveRoom, unsubscribe: unsub });
            return;
          }

          onUpdate(liveRoom);
        },
        (err) => {
          if (!settled) {
            settled = true;
            clearTimer();
            unsub();
            const { code: errCode, message: errMsg } = extractFirestoreErrorDetails(err);
            console.error("[roomService] connectRoomListener failed", {
              code: errCode,
              message: errMsg,
              roomCode: code,
              err,
            });
            resolve({ ok: false, error: mapFirestoreRoomError(err, "join") });
          }
        }
      );
    });
  }

  const localRoom = readLocalRoom(code);
  if (!localRoom) {
    return Promise.resolve({
      ok: false,
      error: "رمز الغرفة غير موجود محلياً.",
    });
  }
  if (localRoom.closed) {
    return Promise.resolve({
      ok: false,
      error: "الغرفة مغلقة حالياً ولا يمكن الانضمام إليها.",
    });
  }
  const unsubscribe = subscribeToRoom(code, "local", onUpdate);
  return Promise.resolve({ ok: true, room: localRoom, unsubscribe });
}

export async function updatePlayerPresence(
  codeInput: string,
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
  equippedGearId: ShopItemId | null = null,
  micStatus: VoiceStatus = "idle",
  audioLevel = 0
): Promise<void> {
  const code = normalizeRoomCode(codeInput);
  const now = Date.now();
  const normalizedAddons = normalizeAddonList(heldItem.addons);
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
    micStatus,
    audioLevel: Math.max(0, Math.min(100, Math.round(audioLevel))),
    heldItem: {
      type: heldItem.type,
      count: heldItem.count,
      addons: normalizedAddons,
    },
    cupAddons: heldItem.type === "lemonade_cup" ? normalizedAddons : [],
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
        await setDoc(ref, stripUndefinedDeep(payload), { merge: true });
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
  codeInput: string,
  mode: "firebase" | "local",
  localPlayerId: string,
  onPresence: (payload: PlayerPresencePayload) => void,
  onLocalKicked?: () => void
): () => void {
  const code = normalizeRoomCode(codeInput);
  const handle = (raw: PlayerPresencePayload) => {
    if (!raw || !raw.playerId || raw.playerId.startsWith("_")) return;
    if (raw.playerId === localPlayerId) {
      if (raw.kicked) {
        onLocalKicked?.();
      }
      return;
    }
    const velocity: [number, number] = Array.isArray(raw.velocity)
      ? [raw.velocity[0] ?? 0, raw.velocity[1] ?? 0]
      : [0, 0];
    const resolvedAddons = normalizeAddonList(raw.cupAddons ?? raw.heldItem?.addons);
    onPresence({
      ...raw,
      velocity,
      moving: Boolean(raw.moving),
      micStatus: raw.micStatus ?? "idle",
      audioLevel: typeof raw.audioLevel === "number" ? raw.audioLevel : 0,
      heldItem: raw.heldItem
        ? {
            type: raw.heldItem.type,
            count: raw.heldItem.count,
            addons: resolvedAddons,
          }
        : { type: "none", count: 0, addons: [] },
      cupAddons: resolvedAddons,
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

/**
 * Writes a single prep station (`main_cutter` | `main_juicer`) immediately to
 * `rooms/{code}/stations/{stationId}` (or localStorage + BroadcastChannel in local mode)
 * with zero contention against room economy transactions.
 */
export async function upsertRoomStation(
  codeInput: string,
  mode: "firebase" | "local",
  station: SyncedStationState
): Promise<void> {
  const code = normalizeRoomCode(codeInput);
  if (!code || !station.stationId) return;
  const clean = stripUndefinedDeep(
    normalizeStationState(station, station.stationId, station.type)
  );

  if (mode === "firebase") {
    const db = getFirebaseDb();
    if (db) {
      try {
        const ref = doc(db, "rooms", code, "stations", clean.stationId);
        await setDoc(ref, clean, { merge: true });
        return;
      } catch (err) {
        console.error("[roomService] upsertRoomStation failed", {
          roomCode: code,
          stationId: clean.stationId,
          err,
        });
      }
    }
  }

  if (typeof window !== "undefined") {
    try {
      const key = `${LOCAL_STATIONS_PREFIX}${code}`;
      const existingRaw = window.localStorage.getItem(key);
      const existing = existingRaw
        ? (JSON.parse(existingRaw) as SyncedStationsMap)
        : createInitialStationsMap();
      const nextMap: SyncedStationsMap = {
        ...existing,
        [clean.stationId]: clean,
      };
      window.localStorage.setItem(key, JSON.stringify(nextMap));
      if ("BroadcastChannel" in window) {
        const channel = new BroadcastChannel(STATIONS_CHANNEL_NAME);
        channel.postMessage({ type: "station-update", code, station: clean });
        channel.close();
      }
    } catch {
      // Ignore storage/broadcast errors in private mode
    }
  }
}

/**
 * Subscribes in real time to `rooms/{code}/stations` so all room clients immediately
 * see lemon placement, chopping/juicing progress, ready output, and station clearing.
 */
export function subscribeRoomStations(
  codeInput: string,
  mode: "firebase" | "local",
  onStationUpdate: (station: SyncedStationState) => void
): () => void {
  const code = normalizeRoomCode(codeInput);
  if (!code) return () => {};

  if (mode === "firebase") {
    const db = getFirebaseDb();
    if (db) {
      const col = collection(db, "rooms", code, "stations");
      const unsub: Unsubscribe = onSnapshot(
        col,
        (snapshot) => {
          snapshot.docChanges().forEach((change) => {
            if (change.type === "added" || change.type === "modified") {
              const raw = change.doc.data() as Partial<SyncedStationState>;
              const fallbackId = change.doc.id;
              const fallbackType: SyncedStationType =
                fallbackId.includes("juicer") || raw.type === "juicer"
                  ? "juicer"
                  : "cutter";
              onStationUpdate(normalizeStationState(raw, fallbackId, fallbackType));
            }
          });
        },
        (err) => {
          console.error("[roomService] subscribeRoomStations error", { code, err });
        }
      );
      return unsub;
    }
  }

  const key = `${LOCAL_STATIONS_PREFIX}${code}`;
  if (typeof window !== "undefined") {
    try {
      const raw = window.localStorage.getItem(key);
      if (raw) {
        const parsed = normalizeStationsMap(
          JSON.parse(raw) as Partial<Record<string, Partial<SyncedStationState>>>
        );
        Object.values(parsed).forEach((st) => onStationUpdate(st));
      }
    } catch {
      // Ignore malformed cache
    }
  }

  const handleStorage = (event: StorageEvent) => {
    if (event.key === key && event.newValue) {
      try {
        const parsed = normalizeStationsMap(
          JSON.parse(event.newValue) as Partial<Record<string, Partial<SyncedStationState>>>
        );
        Object.values(parsed).forEach((st) => onStationUpdate(st));
      } catch {
        // Ignore malformed payload
      }
    }
  };

  let channel: BroadcastChannel | null = null;
  if (typeof window !== "undefined") {
    window.addEventListener("storage", handleStorage);
    if ("BroadcastChannel" in window) {
      channel = new BroadcastChannel(STATIONS_CHANNEL_NAME);
      channel.onmessage = (evt: MessageEvent) => {
        if (evt.data?.type === "station-update" && evt.data?.code === code) {
          const st = evt.data.station as Partial<SyncedStationState>;
          const fallbackId = st.stationId ?? STATION_IDS.CUTTER;
          const fallbackType: SyncedStationType =
            fallbackId.includes("juicer") || st.type === "juicer" ? "juicer" : "cutter";
          onStationUpdate(normalizeStationState(st, fallbackId, fallbackType));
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

export function getVoicePairId(playerA: string, playerB: string): string {
  const a = String(playerA ?? "").trim();
  const b = String(playerB ?? "").trim();
  return a < b ? `${a}_${b}` : `${b}_${a}`;
}

export function getVoiceDirectionKey(fromId: string, toId: string): string {
  return `${String(fromId ?? "").trim()}_${String(toId ?? "").trim()}`;
}

/**
 * Pair-keyed Mesh WebRTC Signaling:
 * - offers & answers & hangup are stored on `rooms/{code}/voicePairs/{minId_maxId}`
 *   keyed by directional `${fromId}_${toId}` (never host-only).
 * - ICE candidates are stored in `rooms/{code}/voicePairs/{minId_maxId}/candidates`
 *   with `pairId` and `channelKey`.
 */
export async function sendVoiceSignal(
  codeInput: string,
  mode: "firebase" | "local",
  signal: VoiceSignalMessage
): Promise<void> {
  const code = normalizeRoomCode(codeInput);
  if (!code || !signal.from || !signal.to) return;
  const pairId = signal.pairId || getVoicePairId(signal.from, signal.to);
  const channelKey = signal.channelKey || getVoiceDirectionKey(signal.from, signal.to);
  const normalized: VoiceSignalMessage = stripUndefinedDeep({
    ...signal,
    pairId,
    channelKey,
  });

  if (mode === "firebase") {
    const db = getFirebaseDb();
    if (db) {
      try {
        const pairDocRef = doc(db, "rooms", code, "voicePairs", pairId);
        if (normalized.kind === "offer") {
          await setDoc(
            pairDocRef,
            stripUndefinedDeep({
              pairId,
              offers: { [channelKey]: normalized },
              updatedAt: Date.now(),
            }),
            { merge: true }
          );
          return;
        }
        if (normalized.kind === "answer") {
          await setDoc(
            pairDocRef,
            stripUndefinedDeep({
              pairId,
              answers: { [channelKey]: normalized },
              updatedAt: Date.now(),
            }),
            { merge: true }
          );
          return;
        }
        if (normalized.kind === "hangup") {
          await setDoc(
            pairDocRef,
            stripUndefinedDeep({
              pairId,
              hangups: { [channelKey]: normalized },
              updatedAt: Date.now(),
            }),
            { merge: true }
          );
          return;
        }
        // ICE candidates subcollection under the specific pair document
        const candidatesCol = collection(
          db,
          "rooms",
          code,
          "voicePairs",
          pairId,
          "candidates"
        );
        await addDoc(candidatesCol, normalized);
        return;
      } catch (err) {
        console.error("[voice] sendVoiceSignal failed", {
          roomCode: code,
          pairId,
          kind: normalized.kind,
          err,
        });
      }
    }
  }

  if (typeof window !== "undefined" && "BroadcastChannel" in window) {
    try {
      const channel = new BroadcastChannel(VOICE_SIGNAL_CHANNEL_NAME);
      channel.postMessage({
        type: "voice-signal",
        code,
        pairId,
        signal: normalized,
      });
      channel.close();
    } catch {
      // Ignore BroadcastChannel errors
    }
  }
}

/**
 * Subscribes exclusively to a single pair's bidirectional mesh channel (`minId_maxId`)
 * for offers, answers, hangups, and ICE candidates. Cleanly tears down all listeners on unsub.
 */
export function subscribePairVoiceSignals(
  codeInput: string,
  mode: "firebase" | "local",
  localPlayerId: string,
  remotePlayerId: string,
  onSignal: (signal: VoiceSignalMessage) => void
): () => void {
  const code = normalizeRoomCode(codeInput);
  const pairId = getVoicePairId(localPlayerId, remotePlayerId);
  const incomingKey = getVoiceDirectionKey(remotePlayerId, localPlayerId);
  const seenIds = new Set<string>();
  // Ignore only very old stale room signals (> 5 min); never drop fresh signals due to clock skew
  const maxStaleAgeMs = 5 * 60 * 1000;

  const deliver = (signal?: VoiceSignalMessage | null) => {
    if (!signal || !signal.id) return;
    if (signal.from !== remotePlayerId || signal.to !== localPlayerId) return;
    if (seenIds.has(signal.id)) return;
    if (
      typeof signal.createdAt === "number" &&
      Date.now() - signal.createdAt > maxStaleAgeMs
    ) {
      return;
    }
    seenIds.add(signal.id);
    onSignal(signal);
  };

  if (mode === "firebase") {
    const db = getFirebaseDb();
    if (db) {
      const pairDocRef = doc(db, "rooms", code, "voicePairs", pairId);
      const candidatesCol = collection(
        db,
        "rooms",
        code,
        "voicePairs",
        pairId,
        "candidates"
      );

      const unsubPair: Unsubscribe = onSnapshot(
        pairDocRef,
        (snap) => {
          if (!snap.exists()) return;
          const data = snap.data() as {
            offers?: Record<string, VoiceSignalMessage>;
            answers?: Record<string, VoiceSignalMessage>;
            hangups?: Record<string, VoiceSignalMessage>;
          };
          deliver(data.offers?.[incomingKey]);
          deliver(data.answers?.[incomingKey]);
          deliver(data.hangups?.[incomingKey]);
        },
        (err) => {
          console.error("[voice] pair doc listener error", { code, pairId, err });
        }
      );

      const unsubCandidates: Unsubscribe = onSnapshot(
        candidatesCol,
        (snapshot) => {
          snapshot.docChanges().forEach((change) => {
            if (change.type === "added") {
              deliver(change.doc.data() as VoiceSignalMessage);
            }
          });
        },
        (err) => {
          console.error("[voice] pair candidates listener error", { code, pairId, err });
        }
      );

      return () => {
        unsubPair();
        unsubCandidates();
      };
    }
  }

  let channel: BroadcastChannel | null = null;
  if (typeof window !== "undefined" && "BroadcastChannel" in window) {
    channel = new BroadcastChannel(VOICE_SIGNAL_CHANNEL_NAME);
    channel.onmessage = (evt: MessageEvent) => {
      if (
        evt.data?.type === "voice-signal" &&
        evt.data?.code === code &&
        evt.data?.pairId === pairId
      ) {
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
