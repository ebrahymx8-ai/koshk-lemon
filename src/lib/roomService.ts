import {
  addDoc,
  collection,
  doc,
  getDoc,
  onSnapshot,
  runTransaction,
  setDoc,
  type Unsubscribe,
} from "firebase/firestore";
import { getFirebaseDb, isFirebaseConfigured } from "@/lib/firebase";
import {
  INITIAL_LEMON_PILE,
  MAX_ROOM_PLAYERS,
  createInitialBranches,
} from "@/lib/shopCatalog";
import type {
  BranchesMap,
  HeldItem,
  LocalSaveSnapshot,
  RoomPlayer,
  RoomState,
  ShopItemId,
  VoiceSignalMessage,
} from "@/types/game";

const LOCAL_STORAGE_PREFIX = "koshk-lemon-room:";
const LOCAL_SAVE_KEY = "koshk-lemon-local-save-v3";
const LEGACY_LOCAL_SAVE_KEY = "koshk-lemon-local-save-v2";
const BROADCAST_CHANNEL_NAME = "koshk-lemon-rooms-v1";
const PRESENCE_CHANNEL_NAME = "koshk-lemon-presence-v1";
const VOICE_SIGNAL_CHANNEL_NAME = "koshk-lemon-voice-signals-v1";
const PLAYER_COLORS = ["#ef4444", "#3b82f6", "#10b981"];

export interface PlayerPresencePayload {
  playerId: string;
  position: [number, number, number];
  velocity: [number, number];
  rotationY: number;
  moving: boolean;
  micMuted: boolean;
  heldItem?: HeldItem;
  tool?: "none" | "scoop" | "basket";
  pickNonce?: number;
  updatedAt: number;
  receivedAt?: number;
}

export function generateRoomCode(): string {
  return String(Math.floor(1000 + Math.random() * 9000));
}

export function createLocalPlayerId(): string {
  return `p-${Math.random().toString(36).slice(2, 10)}`;
}

export function normalizeBranches(input?: Partial<BranchesMap>): BranchesMap {
  const base = createInitialBranches();
  if (!input) return base;
  return {
    north_street: { ...base.north_street, ...(input.north_street ?? {}) },
    east_district: { ...base.east_district, ...(input.east_district ?? {}) },
    station_branch: { ...base.station_branch, ...(input.station_branch ?? {}) },
  };
}

export function readLocalSave(): LocalSaveSnapshot | null {
  if (typeof window === "undefined") return null;
  try {
    const rawV3 = window.localStorage.getItem(LOCAL_SAVE_KEY);
    if (rawV3) {
      const parsed = JSON.parse(rawV3) as Partial<LocalSaveSnapshot>;
      return {
        balance: typeof parsed.balance === "number" ? Math.max(0, parsed.balance) : 0,
        cupsServed: typeof parsed.cupsServed === "number" ? Math.max(0, parsed.cupsServed) : 0,
        lemonPileCount:
          typeof parsed.lemonPileCount === "number"
            ? Math.max(0, Math.min(INITIAL_LEMON_PILE, parsed.lemonPileCount))
            : INITIAL_LEMON_PILE,
        ownedUpgrades: Array.isArray(parsed.ownedUpgrades) ? parsed.ownedUpgrades : [],
        kioskLevel:
          typeof parsed.kioskLevel === "number"
            ? Math.max(1, Math.min(5, parsed.kioskLevel))
            : 1,
        branches: normalizeBranches(parsed.branches),
        roundStartedAt:
          typeof parsed.roundStartedAt === "number" ? parsed.roundStartedAt : undefined,
        lastRoundSummary: parsed.lastRoundSummary ?? null,
      };
    }

    // Migrate v2 progress seamlessly while upgrading the mountain to 100,000 lemons
    const rawLegacy = window.localStorage.getItem(LEGACY_LOCAL_SAVE_KEY);
    if (!rawLegacy) return null;
    const legacy = JSON.parse(rawLegacy) as Partial<LocalSaveSnapshot>;
    return {
      balance: typeof legacy.balance === "number" ? Math.max(0, legacy.balance) : 0,
      cupsServed: typeof legacy.cupsServed === "number" ? Math.max(0, legacy.cupsServed) : 0,
      lemonPileCount: INITIAL_LEMON_PILE,
      ownedUpgrades: Array.isArray(legacy.ownedUpgrades) ? legacy.ownedUpgrades : [],
      kioskLevel:
        typeof legacy.kioskLevel === "number"
          ? Math.max(1, Math.min(5, legacy.kioskLevel))
          : 1,
      branches: normalizeBranches(legacy.branches),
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

function normalizeRoom(raw: RoomState): RoomState {
  return {
    ...raw,
    kioskLevel: typeof raw.kioskLevel === "number" ? raw.kioskLevel : 1,
    branches: normalizeBranches(raw.branches),
    ownedUpgrades: Array.isArray(raw.ownedUpgrades) ? raw.ownedUpgrades : [],
  };
}

function readLocalRoom(code: string): RoomState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(`${LOCAL_STORAGE_PREFIX}${code}`);
    if (!raw) return null;
    return normalizeRoom(JSON.parse(raw) as RoomState);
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
    kioskLevel: number;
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
  };

  const initialRoom: RoomState = {
    code,
    mode: isFirebaseConfigured ? "firebase" : "local",
    sharedBalance: seedState?.balance ?? 0,
    cupsServed: seedState?.cupsServed ?? 0,
    lemonPileCount: seedState?.lemonPileCount ?? INITIAL_LEMON_PILE,
    ownedUpgrades: seedState?.ownedUpgrades ?? [],
    kioskLevel: seedState?.kioskLevel ?? 1,
    branches: normalizeBranches(seedState?.branches),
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

  const db = getFirebaseDb();
  if (db) {
    try {
      const ref = doc(db, "rooms", code);
      const updated = await runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists()) {
          throw new Error("NOT_FOUND");
        }
        const data = normalizeRoom(snap.data() as RoomState);
        const players = Array.isArray(data.players) ? [...data.players] : [];
        const existingIdx = players.findIndex((p) => p.id === playerId);
        if (existingIdx === -1) {
          if (players.length >= MAX_ROOM_PLAYERS) {
            throw new Error("ROOM_FULL");
          }
          players.push({
            id: playerId,
            name: playerName.trim() || `بائع الليمون ${players.length + 1}`,
            color: PLAYER_COLORS[players.length % PLAYER_COLORS.length],
            joinedAt: Date.now(),
          });
        }
        const nextRoom: RoomState = {
          ...data,
          mode: "firebase",
          players,
          updatedAt: Date.now(),
        };
        tx.set(ref, nextRoom);
        return nextRoom;
      });
      return { ok: true, room: updated };
    } catch (err) {
      if (err instanceof Error && err.message === "NOT_FOUND") {
        return { ok: false, error: "لم يتم العثور على غرفة بهذا الرمز." };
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
      sharedBalance: 0,
      cupsServed: 0,
      lemonPileCount: INITIAL_LEMON_PILE,
      ownedUpgrades: [],
      kioskLevel: 1,
      branches: createInitialBranches(),
      players: [
        {
          id: playerId,
          name: playerName.trim() || "بائع الليمون 1",
          color: PLAYER_COLORS[0],
          joinedAt: Date.now(),
        },
      ],
      updatedAt: Date.now(),
    };
    writeLocalRoom(demoRoom);
    return { ok: true, room: demoRoom };
  }

  const players = [...existing.players];
  if (!players.some((p) => p.id === playerId)) {
    if (players.length >= MAX_ROOM_PLAYERS) {
      return { ok: false, error: "الغرفة ممتلئة (الحد الأقصى 3 لاعبين)." };
    }
    players.push({
      id: playerId,
      name: playerName.trim() || `بائع الليمون ${players.length + 1}`,
      color: PLAYER_COLORS[players.length % PLAYER_COLORS.length],
      joinedAt: Date.now(),
    });
  }

  const nextRoom: RoomState = {
    ...existing,
    players,
    updatedAt: Date.now(),
  };
  writeLocalRoom(nextRoom);
  return { ok: true, room: nextRoom };
}

export async function leaveRoom(
  code: string,
  playerId: string,
  mode: "firebase" | "local"
): Promise<void> {
  if (mode === "firebase") {
    const db = getFirebaseDb();
    if (db) {
      try {
        const ref = doc(db, "rooms", code);
        const snap = await getDoc(ref);
        if (snap.exists()) {
          const data = normalizeRoom(snap.data() as RoomState);
          const remaining = data.players.filter((p) => p.id !== playerId);
          await setDoc(ref, {
            ...data,
            players: remaining,
            updatedAt: Date.now(),
          });
        }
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
    players: remaining,
    updatedAt: Date.now(),
  });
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
      | "kioskLevel"
      | "branches"
    >
  >
): Promise<void> {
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
          const current = snap.exists()
            ? normalizeRoom(snap.data() as RoomState)
            : nextRoom;
          const mergedUpgrades = Array.from(
            new Set([
              ...(current.ownedUpgrades ?? []),
              ...(patch.ownedUpgrades ?? []),
            ])
          );
          tx.set(ref, {
            ...current,
            ...patch,
            ownedUpgrades: mergedUpgrades,
            updatedAt: Date.now(),
          });
        });
        return;
      } catch {
        // Fallback to local write if network dropped
      }
    }
  }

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
              ...normalizeRoom(snap.data() as RoomState),
              mode: "firebase",
            });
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
        onUpdate(normalizeRoom(JSON.parse(event.newValue) as RoomState));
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
          onUpdate(normalizeRoom(evt.data.room as RoomState));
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
  pickNonce: number
): Promise<void> {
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
    heldItem: { type: heldItem.type, count: heldItem.count },
    tool,
    pickNonce,
    updatedAt: Date.now(),
  };

  if (mode === "firebase") {
    const db = getFirebaseDb();
    if (db) {
      try {
        // Lightweight per-player presence doc: avoids full-room transaction lock & economy re-renders
        const ref = doc(db, "rooms", code, "presence", playerId);
        await setDoc(ref, payload);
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
  onPresence: (payload: PlayerPresencePayload) => void
): () => void {
  const handle = (raw: PlayerPresencePayload) => {
    if (!raw || !raw.playerId || raw.playerId === localPlayerId) {
      return;
    }
    const velocity: [number, number] = Array.isArray(raw.velocity)
      ? [raw.velocity[0] ?? 0, raw.velocity[1] ?? 0]
      : [0, 0];
    onPresence({
      ...raw,
      velocity,
      moving: Boolean(raw.moving),
      heldItem: raw.heldItem ?? { type: "none", count: 0 },
      tool: raw.tool ?? "none",
      pickNonce: typeof raw.pickNonce === "number" ? raw.pickNonce : 0,
      // Stamp local monotonic receipt time for skew-free dead reckoning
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
