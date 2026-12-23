"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  CUP_JUICE_COST_ML,
  DEFAULT_ACTIVE_BRANCH_ID,
  INITIAL_LEMON_PILE,
  JUICE_ADDONS,
  MAX_BRANCH_LEVEL,
  MAX_KIOSK_LEVEL,
  createInitialAddonStock,
  createInitialBranches,
  createInitialRushHourState,
  createShiftQuests,
  doAddonsMatchOrder,
  getAddonsOrderBonusPrice,
  getBranchDef,
  getBranchMaxQueueSize,
  getBranchUpgradeCost,
  getCarryLimit,
  getChopsRequired,
  getCupSellPrice,
  getCustomerPatienceBonusSec,
  getCustomerSpawnIntervalMs,
  getJuiceAddonDef,
  getJuicePerLemonMl,
  getJuicerBatchSize,
  getKioskLevelDef,
  getKioskSkinDef,
  getMaxPitcherJuiceMl,
  getPlayerMoveSpeed,
  getSeatingLevel,
  getShopItem,
  getVipSpawnChance,
  normalizeAddonList,
} from "@/lib/shopCatalog";
import {
  DEFAULT_DROP_KEY_CODE,
  HEARTBEAT_INTERVAL_MS,
  STATION_IDS,
  applyRoomEconomyTransaction,
  clampIconScale,
  clearLocalSave,
  connectRoomListener,
  createInitialStationsMap,
  createLocalPlayerId,
  createRoom,
  formatKeyCodeLabel,
  joinRoom,
  kickPlayerFromRoom,
  leaveRoom,
  normalizePurchasedGear,
  normalizeRoomCode,
  pruneStalePlayers,
  readDropKeyCode,
  readLocalSave,
  readTouchScaleSettings,
  sendPlayerHeartbeat,
  signalImmediateExit,
  subscribeRoomPresence,
  subscribeRoomStations,
  subscribeToRoom,
  syncRoomProgress,
  updatePlayerPresence,
  upsertRoomStation,
  writeDropKeyCode,
  writeLocalSave,
  writeTouchScaleSettings,
  type EconomyTransactionInput,
  type PlayerPresencePayload,
} from "@/lib/roomService";
import { getUnlockedBranchIds } from "@/lib/branchConfig";
import {
  DEFAULT_PROXIMITY_DISTANCE,
  ProximityVoiceManager,
  computeDistance3D,
  computeProximityGain,
} from "@/lib/proximityVoice";
import {
  PLAYER_SPAWN,
  SEATING_SLOTS,
  getActiveKioskSeatCount,
  type MachinePlacementPreview,
} from "@/lib/worldLayout";
import {
  playGameSound,
  readSfxMuted,
  unlockGameAudio,
  writeSfxMuted,
} from "@/lib/sound";
import type {
  LocalPlayerPose,
  RawAimHit,
} from "@/components/game/world/FirstPersonController";
import type { PlayerToolKind } from "@/components/game/world/PlayerCharacterModel";
import { GameHUD } from "@/components/ui/GameHUD";
import { ShopModal } from "@/components/ui/ShopModal";
import { WorkshopModal } from "@/components/ui/WorkshopModal";
import { RoomModal, type RoomExitNotice } from "@/components/ui/RoomModal";
import { RoundEndModal } from "@/components/ui/RoundEndModal";
import { MobileLandscapeGuard } from "@/components/ui/MobileLandscapeGuard";
import type {
  AddonStockMap,
  BranchId,
  BranchesMap,
  CustomerOrderInfo,
  DayPhase,
  DroppedItem,
  FloatingToast,
  HeldItem,
  InteractTarget,
  JuiceAddonId,
  KioskSkinId,
  MobileInputState,
  NearbyVoicePeer,
  PrepStationState,
  PurchasedGearMap,
  RoomState,
  RoundSummary,
  RushHourState,
  ShiftQuestState,
  ShopItemId,
  SyncedStationState,
  SyncedStationsMap,
  VoiceStatus,
} from "@/types/game";

const GameScene = dynamic(
  () =>
    import("@/components/game/GameScene").then((mod) => ({
      default: mod.GameScene,
    })),
  {
    ssr: false,
    loading: () => (
      <div
        className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-b from-sky-400 to-emerald-400 text-white"
        dir="rtl"
      >
        <div className="rounded-3xl border-4 border-yellow-300 bg-white/95 px-8 py-6 text-center text-slate-900 shadow-2xl">
          <div className="text-5xl">🍋</div>
          <h1 className="mt-2 text-2xl font-black">كشك الليمون 3D</h1>
          <p className="mt-1 text-sm font-bold text-slate-600">
            جاري تجهيز الكشك والحي الكرتوني...
          </p>
        </div>
      </div>
    ),
  }
);

const CUSTOMER_PALETTE = [
  { name: "سعد", color: "#ef4444" },
  { name: "نورة", color: "#ec4899" },
  { name: "خالد", color: "#3b82f6" },
  { name: "سارة", color: "#a855f7" },
  { name: "فيصل", color: "#14b8a6" },
  { name: "ريم", color: "#f97316" },
];

const INITIAL_CUSTOMERS: CustomerOrderInfo[] = [
  {
    id: "cust-1",
    name: "سعد",
    shirtColor: "#ef4444",
    slotIndex: 1,
    seatIndex: null,
    seated: false,
    requestedAddons: ["ice"],
    patience: 100,
    maxPatienceSec: 42,
    arrived: false,
    status: "waiting",
    tipBonus: 0,
  },
  {
    id: "cust-2",
    name: "نورة",
    shirtColor: "#ec4899",
    slotIndex: 2,
    seatIndex: null,
    seated: false,
    requestedAddons: [],
    patience: 100,
    maxPatienceSec: 45,
    arrived: false,
    status: "waiting",
    tipBonus: 0,
  },
];

function generateRequestedAddons(seq: number, stock: AddonStockMap): JuiceAddonId[] {
  // ~30% plain orders so players are never soft-locked when supplies run low
  const mod = seq % 10;
  if (mod === 0 || mod === 4 || mod === 7) {
    return [];
  }
  const allIds = JUICE_ADDONS.map((a) => a.id);
  const inStockIds = allIds.filter((id) => (stock[id] ?? 0) > 0);
  const pool = inStockIds.length > 0 ? inStockIds : allIds;

  const first = pool[seq % pool.length];
  // ~30% request 2 distinct add-ons
  if ((mod === 2 || mod === 6 || mod === 9) && pool.length >= 2) {
    const second = pool[(seq + 1 + (seq % (pool.length - 1))) % pool.length];
    return normalizeAddonList([first, second]);
  }
  return [first];
}

function getDroppedItemLabel(item: DroppedItem): string {
  switch (item.itemType) {
    case "whole_lemon":
      return `ليمون خام (${item.count})`;
    case "cut_lemon":
      return `ليمون مقطّع (${item.count})`;
    case "lemonade_cup":
      return `كوب عصير ليمون (${item.count})`;
  }
}

function derivePrepFromStations(map: SyncedStationsMap): PrepStationState {
  const cutter = map[STATION_IDS.CUTTER];
  const juicer = map[STATION_IDS.JUICER];
  return {
    boardWholeLemons: cutter?.status === "processing" ? cutter.inputCount : 0,
    boardChopProgress: cutter?.status === "processing" ? cutter.chopSteps : 0,
    boardCutHalves:
      cutter?.status === "ready" && cutter.outputItem === "cut_lemon"
        ? cutter.outputCount
        : 0,
    pitcherJuiceMl: juicer ? juicer.juiceMl : 0,
    readyCupsOnCounter: 0,
  };
}

export function KoshkLemonGame() {
  // Economy & progression (starts at 0 SAR with manual tools only; saved locally once played)
  const [balance, setBalance] = useState<number>(0);
  const [cupsServed, setCupsServed] = useState<number>(0);
  const [lemonPileCount, setLemonPileCount] = useState<number>(INITIAL_LEMON_PILE);
  const [ownedUpgrades, setOwnedUpgrades] = useState<ShopItemId[]>([]);
  const [purchasedGear, setPurchasedGear] = useState<PurchasedGearMap>({});
  const [kioskLevel, setKioskLevel] = useState<number>(1);
  const [timeOfDay, setTimeOfDay] = useState<DayPhase>("day");
  const [activeBranchId, setActiveBranchId] = useState<BranchId>(
    DEFAULT_ACTIVE_BRANCH_ID
  );
  const [branches, setBranches] = useState<BranchesMap>(() => createInitialBranches());
  const [addonStock, setAddonStock] = useState<AddonStockMap>(() =>
    createInitialAddonStock()
  );
  const [reputation, setReputation] = useState<number>(4.2);
  const [shiftNumber, setShiftNumber] = useState<number>(1);
  const [shiftQuests, setShiftQuests] = useState<ShiftQuestState[]>(() =>
    createShiftQuests(1)
  );
  const [rushHour, setRushHour] = useState<RushHourState>(() =>
    createInitialRushHourState()
  );
  const [rushCountdownSec, setRushCountdownSec] = useState<number>(0);
  const [ownedKioskSkins, setOwnedKioskSkins] = useState<KioskSkinId[]>(["classic"]);
  const [activeKioskSkin, setActiveKioskSkin] = useState<KioskSkinId>("classic");
  const hydratedRef = useRef<boolean>(false);

  // Persisted mobile touch icon scale settings (0.75..1.5) & desktop drop keybind
  const [moveIconScale, setMoveIconScale] = useState<number>(1);
  const [pickIconScale, setPickIconScale] = useState<number>(1);
  const [dropKeyCode, setDropKeyCode] = useState<string>(DEFAULT_DROP_KEY_CODE);

  // Core loop & dropped items state
  const [heldItem, setHeldItem] = useState<HeldItem>({ type: "none", count: 0 });
  const [droppedItems, setDroppedItems] = useState<DroppedItem[]>([]);
  const droppedSeqRef = useRef<number>(1);
  const [prep, setPrep] = useState<PrepStationState>({
    boardWholeLemons: 0,
    boardChopProgress: 0,
    boardCutHalves: 0,
    pitcherJuiceMl: 0,
    readyCupsOnCounter: 0,
  });
  const [stations, setStations] = useState<SyncedStationsMap>(() =>
    createInitialStationsMap()
  );
  const stationsRef = useRef<SyncedStationsMap>(createInitialStationsMap());
  const stationGuardRef = useRef<
    Record<string, { updatedAt: number; lockUntil: number }>
  >({});
  const juicerTimersRef = useRef<number[]>([]);
  const flushPresenceNowRef = useRef<(() => void) | null>(null);

  // Customers & animations
  const [customers, setCustomers] = useState<CustomerOrderInfo[]>(INITIAL_CUSTOMERS);
  const customerSeqRef = useRef<number>(3);
  const [chopAnimNonce, setChopAnimNonce] = useState<number>(0);
  const [squeezeAnimNonce, setSqueezeAnimNonce] = useState<number>(0);
  const [pourAnimNonce, setPourAnimNonce] = useState<number>(0);
  const [servedNonce, setServedNonce] = useState<number>(0);
  const [pickAnimNonce, setPickAnimNonce] = useState<number>(0);
  const [pickBurstNonce, setPickBurstNonce] = useState<number>(0);
  const [pickBurstCount, setPickBurstCount] = useState<number>(2);

  // Round lifecycle & End Screen state (triggered when mountainLemons <= 0)
  const roundStartedAtRef = useRef<number>(0);
  const [roundEnded, setRoundEnded] = useState<boolean>(false);
  const [endModalOpen, setEndModalOpen] = useState<boolean>(false);
  const [roundSummary, setRoundSummary] = useState<RoundSummary | null>(null);

  // Aim & UI state
  const [aimHit, setAimHit] = useState<RawAimHit | null>(null);
  const [shopOpen, setShopOpen] = useState<boolean>(false);
  const [workshopOpen, setWorkshopOpen] = useState<boolean>(false);
  const [roomModalOpen, setRoomModalOpen] = useState<boolean>(false);
  const [muted, setMuted] = useState<boolean>(false);
  const [showMobileControls, setShowMobileControls] = useState<boolean>(false);
  const [portraitBlocked, setPortraitBlocked] = useState<boolean>(false);
  const [toasts, setToasts] = useState<FloatingToast[]>([]);
  const toastIdRef = useRef<number>(1);

  // Multiplayer room & Proximity Voice Chat state
  const playerIdRef = useRef<string | null>(null);
  const getPlayerId = useCallback(() => {
    if (!playerIdRef.current) {
      playerIdRef.current = createLocalPlayerId();
    }
    return playerIdRef.current;
  }, []);
  const [localPlayerId, setLocalPlayerId] = useState<string>("");
  const [playerName, setPlayerName] = useState<string>("بائع الليمون");
  const [room, setRoom] = useState<RoomState | null>(null);
  const [roomExitNotice, setRoomExitNotice] = useState<RoomExitNotice | null>(null);
  const roomRef = useRef<RoomState | null>(null);
  const voluntaryLeaveRef = useRef<boolean>(false);
  const activeRoomSubRef = useRef<{
    code: string;
    mode: "firebase" | "local";
    unsubscribe: () => void;
  } | null>(null);
  // Idempotency guards: prevent duplicate credits on double-clicks, retries, or Firestore snapshots
  const localProcessedTxRef = useRef<Set<string>>(new Set());
  const servedCustomerIdsRef = useRef<Set<string>>(new Set());
  const prepRef = useRef<PrepStationState>(prep);
  const addonStockRef = useRef<AddonStockMap>(addonStock);
  const reputationRef = useRef<number>(reputation);
  const shiftNumberRef = useRef<number>(shiftNumber);
  const shiftQuestsRef = useRef<ShiftQuestState[]>(shiftQuests);
  const rushHourRef = useRef<RushHourState>(rushHour);
  const timeOfDayRef = useRef<DayPhase>(timeOfDay);
  const mutedRef = useRef<boolean>(muted);
  const nextRushAtRef = useRef<number>(0);
  const prevRushPhaseRef = useRef<RushHourState["phase"]>("idle");
  const seenVipIdsRef = useRef<Set<string>>(new Set());
  // Live chair occupancy map (`seatId -> occupiedByCustomerId | null`), mutated via ref (zero useFrame setState)
  const seatOccupancyRef = useRef<Record<string, string | null>>(
    Object.fromEntries(SEATING_SLOTS.map((s) => [s.seatId, null]))
  );
  const placementRotationRef = useRef<number>(0);
  const placementPreviewRef = useRef<MachinePlacementPreview>({
    active: false,
    x: 0,
    y: 0,
    z: 0,
    rotationY: 0,
    valid: false,
  });

  const [micMuted, setMicMuted] = useState<boolean>(false);
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus>("idle");
  const [localSpeaking, setLocalSpeaking] = useState<boolean>(false);
  const [localAudioLevel, setLocalAudioLevel] = useState<number>(0);
  const [audioBlocked, setAudioBlocked] = useState<boolean>(false);
  const [proximityRange, setProximityRange] = useState<number>(
    DEFAULT_PROXIMITY_DISTANCE
  );
  const [loopbackTest, setLoopbackTest] = useState<boolean>(false);
  const [nearbyVoicePeers, setNearbyVoicePeers] = useState<NearbyVoicePeer[]>([]);
  const voiceManagerRef = useRef<ProximityVoiceManager | null>(null);
  // Persist local microphone MediaStream in a ref so re-renders never drop captured tracks
  const localStreamRef = useRef<MediaStream | null>(null);
  const localAudioMetaRef = useRef<{ status: VoiceStatus; level: number }>({
    status: "idle",
    level: 0,
  });

  const mobileInputRef = useRef<MobileInputState>({
    forward: false,
    backward: false,
    left: false,
    right: false,
    lookDeltaX: 0,
    lookDeltaY: 0,
  });
  const dropPosRef = useRef<[number, number, number]>([0, 0.14, 0.4]);
  const playerPoseRef = useRef<LocalPlayerPose>({
    position: [PLAYER_SPAWN.x, PLAYER_SPAWN.y, PLAYER_SPAWN.z],
    velocity: [0, 0],
    rotationY: 0,
    moving: false,
  });
  const remotePresenceRef = useRef<Map<string, PlayerPresencePayload>>(new Map());

  // Hydrate local save, touch icon scales & stable localPlayerId on mount without violating SSR prerender determinism
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setLocalPlayerId(getPlayerId());
      const touchScales = readTouchScaleSettings();
      setMoveIconScale(touchScales.moveIconScale);
      setPickIconScale(touchScales.pickIconScale);
      setDropKeyCode(readDropKeyCode());
      setMuted(readSfxMuted());
      const saved = readLocalSave();
      if (saved) {
        setBalance(saved.balance);
        setCupsServed(saved.cupsServed);
        setLemonPileCount(saved.lemonPileCount);
        setOwnedUpgrades(saved.ownedUpgrades);
        setPurchasedGear(
          normalizePurchasedGear(saved.ownedUpgrades, saved.purchasedGear)
        );
        setKioskLevel(saved.kioskLevel);
        setActiveBranchId(saved.activeBranchId);
        if (saved.timeOfDay) {
          setTimeOfDay(saved.timeOfDay);
        }
        if (saved.addonStock) {
          setAddonStock(saved.addonStock);
        }
        if (typeof saved.reputation === "number") {
          setReputation(saved.reputation);
        }
        if (typeof saved.shiftNumber === "number" && saved.shiftNumber >= 1) {
          setShiftNumber(saved.shiftNumber);
        }
        if (Array.isArray(saved.shiftQuests) && saved.shiftQuests.length > 0) {
          setShiftQuests(saved.shiftQuests);
        }
        if (Array.isArray(saved.ownedKioskSkins) && saved.ownedKioskSkins.length > 0) {
          setOwnedKioskSkins(saved.ownedKioskSkins);
        }
        if (saved.activeKioskSkin) {
          setActiveKioskSkin(saved.activeKioskSkin);
        }
        setBranches(saved.branches);
        roundStartedAtRef.current = saved.roundStartedAt ?? Date.now();
        if (saved.lemonPileCount <= 0 && saved.lastRoundSummary) {
          setRoundSummary(saved.lastRoundSummary);
          setRoundEnded(true);
          setEndModalOpen(true);
        }
      } else {
        roundStartedAtRef.current = Date.now();
      }
      hydratedRef.current = true;
    }, 0);
    return () => window.clearTimeout(timer);
  }, [getPlayerId]);

  // Persist progress locally whenever economy/upgrades/kiosk/district/branches/summary change
  useEffect(() => {
    if (!hydratedRef.current) return;
    writeLocalSave({
      balance,
      cupsServed,
      lemonPileCount,
      ownedUpgrades,
      purchasedGear,
      kioskLevel,
      activeBranchId,
      unlockedBranches: getUnlockedBranchIds(branches),
      branches,
      tableLightingOwned: ownedUpgrades.includes("table_lighting"),
      seatingOwned: getSeatingLevel(ownedUpgrades) > 0,
      seatingLevel: getSeatingLevel(ownedUpgrades),
      addonStock,
      timeOfDay,
      reputation,
      shiftNumber,
      shiftQuests,
      ownedKioskSkins,
      activeKioskSkin,
      roundStartedAt: roundStartedAtRef.current || Date.now(),
      lastRoundSummary: roundSummary,
    });
  }, [
    balance,
    cupsServed,
    lemonPileCount,
    ownedUpgrades,
    purchasedGear,
    kioskLevel,
    activeBranchId,
    branches,
    addonStock,
    timeOfDay,
    reputation,
    shiftNumber,
    shiftQuests,
    ownedKioskSkins,
    activeKioskSkin,
    roundSummary,
  ]);

  // Unlock procedural Web Audio SFX on first user interaction (mobile/desktop browsers)
  useEffect(() => {
    const onGesture = () => {
      unlockGameAudio();
    };
    window.addEventListener("pointerdown", onGesture, { once: true, passive: true });
    window.addEventListener("keydown", onGesture, { once: true, passive: true });
    return () => {
      window.removeEventListener("pointerdown", onGesture);
      window.removeEventListener("keydown", onGesture);
    };
  }, []);

  // Enable mobile touch controls automatically when a touch pointer is detected
  useEffect(() => {
    const onFirstTouch = () => {
      setShowMobileControls(true);
    };
    window.addEventListener("touchstart", onFirstTouch, { once: true, passive: true });
    return () => window.removeEventListener("touchstart", onFirstTouch);
  }, []);

  useEffect(() => {
    roomRef.current = room;
  }, [room]);

  useEffect(() => {
    prepRef.current = prep;
  }, [prep]);

  useEffect(() => {
    addonStockRef.current = addonStock;
  }, [addonStock]);

  useEffect(() => {
    reputationRef.current = reputation;
  }, [reputation]);

  useEffect(() => {
    shiftNumberRef.current = shiftNumber;
  }, [shiftNumber]);

  useEffect(() => {
    shiftQuestsRef.current = shiftQuests;
  }, [shiftQuests]);

  useEffect(() => {
    rushHourRef.current = rushHour;
  }, [rushHour]);

  useEffect(() => {
    timeOfDayRef.current = timeOfDay;
  }, [timeOfDay]);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  const pushToast = useCallback(
    (text: string, tone: FloatingToast["tone"] = "info") => {
      const id = toastIdRef.current++;
      setToasts((prev) => [...prev.slice(-3), { id, text, tone }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, 2200);
    },
    []
  );

  const stopLocalMicStream = useCallback(() => {
    const stream = localStreamRef.current;
    if (stream) {
      stream.getTracks().forEach((track) => track.stop());
      localStreamRef.current = null;
    }
  }, []);

  // Ensure microphone stream and juicer timers are released on component unmount
  useEffect(() => {
    return () => {
      stopLocalMicStream();
      for (const tid of juicerTimersRef.current) {
        window.clearTimeout(tid);
      }
      juicerTimersRef.current = [];
    };
  }, [stopLocalMicStream]);

  // Apply an incoming Firestore/BroadcastChannel station snapshot with stale & local-lock guards
  const applyIncomingStation = useCallback(
    (incoming: SyncedStationState) => {
      const stationId = incoming.stationId;
      if (!stationId) return;
      const curr = stationsRef.current[stationId];
      // Ignore stale/out-of-order snapshots with older updatedAt
      if (curr && incoming.updatedAt > 0 && incoming.updatedAt < curr.updatedAt) {
        return;
      }
      // Guard against own-client echo overwriting an in-flight local optimistic update
      const myId = getPlayerId();
      const guard = stationGuardRef.current[stationId];
      if (
        guard &&
        Date.now() < guard.lockUntil &&
        incoming.updatedByPlayerId === myId &&
        incoming.updatedAt <= guard.updatedAt
      ) {
        return;
      }
      // Skip identical no-op updates to prevent unnecessary React re-renders
      if (
        curr &&
        curr.updatedAt === incoming.updatedAt &&
        curr.status === incoming.status &&
        curr.progress === incoming.progress &&
        curr.inputCount === incoming.inputCount &&
        curr.outputCount === incoming.outputCount &&
        curr.chopSteps === incoming.chopSteps &&
        curr.juiceMl === incoming.juiceMl &&
        curr.actionNonce === incoming.actionNonce
      ) {
        return;
      }

      const nextMap: SyncedStationsMap = {
        ...stationsRef.current,
        [stationId]: incoming,
      };
      stationsRef.current = nextMap;
      const nextPrep = derivePrepFromStations(nextMap);
      prepRef.current = nextPrep;
      setStations(nextMap);
      setPrep(nextPrep);
    },
    [getPlayerId]
  );

  // Immediately update local station ref/state AND push to Firestore `rooms/{code}/stations/{stationId}`
  const commitStationUpdate = useCallback(
    (
      stationId: string,
      updater: (prev: SyncedStationState) => Partial<SyncedStationState>
    ): SyncedStationState => {
      const fallbackType = stationId.includes("juicer") ? "juicer" : "cutter";
      const prev =
        stationsRef.current[stationId] ??
        createInitialStationsMap()[stationId] ?? {
          stationId,
          type: fallbackType,
          hasLemon: false,
          inputCount: 0,
          chopSteps: 0,
          juiceMl: 0,
          progress: 0,
          status: "idle" as const,
          outputItem: "none" as const,
          outputCount: 0,
          actionNonce: 0,
          updatedByPlayerId: "",
          updatedAt: 0,
        };
      const updatedAt = Math.max(Date.now(), (prev.updatedAt || 0) + 1);
      const patch = updater(prev);
      const nextStation: SyncedStationState = {
        ...prev,
        ...patch,
        stationId,
        type: prev.type,
        updatedByPlayerId: getPlayerId(),
        updatedAt,
      };

      stationGuardRef.current[stationId] = {
        updatedAt,
        lockUntil: Date.now() + 750,
      };
      const nextMap: SyncedStationsMap = {
        ...stationsRef.current,
        [stationId]: nextStation,
      };
      stationsRef.current = nextMap;
      const nextPrep = derivePrepFromStations(nextMap);
      prepRef.current = nextPrep;
      setStations(nextMap);
      setPrep(nextPrep);

      const currentRoom = roomRef.current;
      if (currentRoom && !currentRoom.closed) {
        void upsertRoomStation(currentRoom.code, currentRoom.mode, nextStation);
      }
      return nextStation;
    },
    [getPlayerId]
  );

  const forceExitRoom = useCallback(
    (notice: RoomExitNotice) => {
      if (!roomRef.current) return;
      if (activeRoomSubRef.current) {
        activeRoomSubRef.current.unsubscribe();
        activeRoomSubRef.current = null;
      }
      stopLocalMicStream();
      roomRef.current = null;
      remotePresenceRef.current.clear();
      setRoom(null);
      setShopOpen(false);
      setWorkshopOpen(false);
      setRoomExitNotice(notice);
      setRoomModalOpen(true);
      if (typeof document !== "undefined" && document.pointerLockElement) {
        try {
          document.exitPointerLock();
        } catch {
          // Ignore pointer lock release errors
        }
      }
      playGameSound("error", muted);
      pushToast(notice.message, "warn");
    },
    [muted, pushToast, stopLocalMicStream]
  );

  // Unified live room snapshot handler (shared by pre-join connectRoomListener and fallback subscribeToRoom)
  const applyIncomingRoomSnapshot = useCallback(
    (updated: RoomState) => {
      const myId = getPlayerId();
      if (updated.closed) {
        if (!voluntaryLeaveRef.current) {
          forceExitRoom({
            tone: "closed",
            message: "الغرفة مغلقة حالياً.",
          });
        }
        return;
      }
      if (myId && updated.kickedPlayerIds?.includes(myId)) {
        if (!voluntaryLeaveRef.current) {
          forceExitRoom({
            tone: "kicked",
            message: "تم طردك من الغرفة بواسطة المضيف.",
          });
        }
        return;
      }

      const prevHostId = roomRef.current?.hostId;
      if (prevHostId && prevHostId !== myId && updated.hostId === myId) {
        pushToast("👑 أصبحت الآن مضيف الغرفة!", "gold");
      }

      setRoom(updated);
      setBalance(updated.sharedBalance);
      setCupsServed(updated.cupsServed);
      setLemonPileCount(updated.lemonPileCount);
      setOwnedUpgrades(updated.ownedUpgrades);
      setPurchasedGear(updated.purchasedGear);
      setKioskLevel(updated.kioskLevel);
      setActiveBranchId(updated.activeBranchId);
      setTimeOfDay(updated.timeOfDay);
      setAddonStock(updated.addonStock);
      setReputation(updated.reputation);
      setShiftNumber(updated.shiftNumber);
      setShiftQuests(updated.shiftQuests);
      setRushHour(updated.rushHour);
      setOwnedKioskSkins(updated.ownedKioskSkins);
      setActiveKioskSkin(updated.activeKioskSkin);
      setBranches(updated.branches);
    },
    [getPlayerId, forceExitRoom, pushToast]
  );

  const applyIncomingRoomSnapshotRef = useRef(applyIncomingRoomSnapshot);
  useEffect(() => {
    applyIncomingRoomSnapshotRef.current = applyIncomingRoomSnapshot;
  }, [applyIncomingRoomSnapshot]);

  // Keep room subscription alive (reusing pre-attached onSnapshot listener created during join/create)
  useEffect(() => {
    if (!room?.code) {
      if (activeRoomSubRef.current) {
        activeRoomSubRef.current.unsubscribe();
        activeRoomSubRef.current = null;
      }
      return;
    }

    const normalized = normalizeRoomCode(room.code);
    if (
      activeRoomSubRef.current &&
      activeRoomSubRef.current.code === normalized &&
      activeRoomSubRef.current.mode === room.mode
    ) {
      return () => {
        if (
          activeRoomSubRef.current &&
          activeRoomSubRef.current.code === normalized &&
          activeRoomSubRef.current.mode === room.mode
        ) {
          activeRoomSubRef.current.unsubscribe();
          activeRoomSubRef.current = null;
        }
      };
    }

    if (activeRoomSubRef.current) {
      activeRoomSubRef.current.unsubscribe();
      activeRoomSubRef.current = null;
    }

    const unsubscribe = subscribeToRoom(normalized, room.mode, (updated) => {
      applyIncomingRoomSnapshotRef.current(updated);
    });
    activeRoomSubRef.current = { code: normalized, mode: room.mode, unsubscribe };

    return () => {
      if (
        activeRoomSubRef.current &&
        activeRoomSubRef.current.code === normalized &&
        activeRoomSubRef.current.mode === room.mode
      ) {
        activeRoomSubRef.current.unsubscribe();
        activeRoomSubRef.current = null;
      }
    };
  }, [room?.code, room?.mode]);

  // Room heartbeat (every 12s), stale player pruning & host transfer (35s), and immediate exit signals on unload/visibility
  useEffect(() => {
    if (!room?.code || !localPlayerId) return;
    const code = room.code;
    const mode = room.mode;
    let exitSent = false;

    void sendPlayerHeartbeat(code, mode, localPlayerId, true);

    const heartbeatTimer = window.setInterval(() => {
      if (!roomRef.current) return;
      const isVisible =
        typeof document === "undefined" || document.visibilityState !== "hidden";
      void sendPlayerHeartbeat(code, mode, localPlayerId, isVisible);
      void pruneStalePlayers(code, mode);
    }, HEARTBEAT_INTERVAL_MS);

    const handlePageExit = () => {
      if (exitSent || !roomRef.current) return;
      exitSent = true;
      signalImmediateExit(code, mode, localPlayerId);
    };

    const handleVisibilityChange = () => {
      if (!roomRef.current) return;
      if (document.visibilityState === "hidden") {
        void sendPlayerHeartbeat(code, mode, localPlayerId, false);
      } else {
        exitSent = false;
        void sendPlayerHeartbeat(code, mode, localPlayerId, true);
      }
    };

    window.addEventListener("pagehide", handlePageExit);
    window.addEventListener("beforeunload", handlePageExit);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      window.clearInterval(heartbeatTimer);
      window.removeEventListener("pagehide", handlePageExit);
      window.removeEventListener("beforeunload", handlePageExit);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [room?.code, room?.mode, localPlayerId]);

  // Proximity Voice Chat lifecycle tied to active room
  useEffect(() => {
    if (!room?.code || !localPlayerId) {
      return;
    }

    const manager = new ProximityVoiceManager({
      roomCode: room.code,
      mode: room.mode,
      localPlayerId,
      initialMicMuted: micMuted,
      localStreamRef,
      onStatusChange: (nextStatus) => {
        localAudioMetaRef.current.status = nextStatus;
        setVoiceStatus(nextStatus);
      },
      onPeerStateChange: () => {
        // Peer connection state is sampled in the proximity tick loop
      },
    });
    voiceManagerRef.current = manager;
    // Decoupled from room join: mic/WebRTC failures must never block or fail joining a room
    void manager.start().catch((err) => {
      console.error("[voice] proximity voice start failed (non-blocking)", err);
      localAudioMetaRef.current.status = "unavailable";
      setVoiceStatus("unavailable");
    });

    return () => {
      manager.dispose();
      if (voiceManagerRef.current === manager) {
        voiceManagerRef.current = null;
      }
      setLoopbackTest(false);
      setNearbyVoicePeers([]);
      setLocalSpeaking(false);
      setLocalAudioLevel(0);
      setAudioBlocked(false);
      localAudioMetaRef.current = { status: "idle", level: 0 };
      setVoiceStatus("idle");
    };
    // Intentionally recreate manager only when room code/mode or localPlayerId changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.code, room?.mode, localPlayerId]);

  // Sync WebRTC peers whenever the room player roster changes
  useEffect(() => {
    const manager = voiceManagerRef.current;
    if (!manager || !room || !localPlayerId) return;
    const remoteIds = room.players
      .filter((p) => p.id !== localPlayerId)
      .map((p) => p.id);
    manager.syncPeers(remoteIds);
  }, [room, localPlayerId]);

  // Apply mic mute toggle immediately to WebRTC tracks
  useEffect(() => {
    voiceManagerRef.current?.setMicMuted(micMuted);
  }, [micMuted]);

  // Subscribe to real-time synced prep stations (`rooms/{code}/stations`)
  useEffect(() => {
    if (!room?.code) return;
    const unsubscribe = subscribeRoomStations(
      room.code,
      room.mode,
      applyIncomingStation
    );
    return () => {
      unsubscribe();
    };
  }, [room?.code, room?.mode, applyIncomingStation]);

  // Subscribe to lightweight remote player presence channel (stored in ref -> zero movement re-renders)
  useEffect(() => {
    const presenceMap = remotePresenceRef.current;
    if (!room?.code || !localPlayerId) {
      presenceMap.clear();
      return;
    }
    const unsubscribe = subscribeRoomPresence(
      room.code,
      room.mode,
      localPlayerId,
      (payload) => {
        presenceMap.set(payload.playerId, payload);
      },
      () => {
        if (!voluntaryLeaveRef.current) {
          forceExitRoom({
            tone: "kicked",
            message: "تم طردك من الغرفة بواسطة المضيف.",
          });
        }
      }
    );
    return () => {
      unsubscribe();
      presenceMap.clear();
    };
  }, [room?.code, room?.mode, localPlayerId, forceExitRoom]);

  const equippedGearId: ShopItemId | null = useMemo(() => {
    if (!localPlayerId) return null;
    for (const entry of Object.values(purchasedGear)) {
      if (
        entry &&
        entry.location === "held" &&
        entry.heldByPlayerId === localPlayerId
      ) {
        return entry.itemId;
      }
    }
    return null;
  }, [purchasedGear, localPlayerId]);

  const activeTool: PlayerToolKind = useMemo(() => {
    if (
      equippedGearId === "medium_basket" ||
      equippedGearId === "transport_cart" ||
      ownedUpgrades.includes("medium_basket") ||
      ownedUpgrades.includes("transport_cart")
    ) {
      return "basket";
    }
    if (
      equippedGearId === "scoop" ||
      equippedGearId === "double_scoop" ||
      ownedUpgrades.includes("scoop") ||
      ownedUpgrades.includes("double_scoop")
    ) {
      return "scoop";
    }
    return "none";
  }, [ownedUpgrades, equippedGearId]);

  const heldSyncRef = useRef<{
    heldItem: HeldItem;
    tool: PlayerToolKind;
    equippedGearId: ShopItemId | null;
    pickNonce: number;
  }>({
    heldItem: { type: "none", count: 0 },
    tool: "none",
    equippedGearId: null,
    pickNonce: 0,
  });

  useEffect(() => {
    heldSyncRef.current = {
      heldItem,
      tool: activeTool,
      equippedGearId,
      pickNonce: pickAnimNonce,
    };
  }, [heldItem, activeTool, equippedGearId, pickAnimNonce]);

  // Fast throttled presence sender (~75ms when moving, plus immediate sync on heldItem/pick changes)
  useEffect(() => {
    if (!room?.code || !localPlayerId) return;
    const code = room.code;
    const mode = room.mode;
    let inFlight = false;
    let queuedSend = false;
    let lastSentX = Number.NaN;
    let lastSentZ = Number.NaN;
    let lastSentRot = Number.NaN;
    let lastSentMoving: boolean | null = null;
    let lastSentMuted: boolean | null = null;
    let lastSentHeldKey = "";
    let lastSentPickNonce = -1;
    let lastSentAt = 0;

    const sendIfNeeded = (force = false) => {
      if (roomRef.current?.closed) return;
      if (inFlight) {
        queuedSend = true;
        return;
      }
      const pose = playerPoseRef.current;
      const syncMeta = heldSyncRef.current;
      const addonsKey = (syncMeta.heldItem.addons ?? []).join(",");
      const heldKey = `${syncMeta.heldItem.type}:${syncMeta.heldItem.count}:${addonsKey}:${syncMeta.tool}:${syncMeta.equippedGearId ?? ""}`;
      const now = Date.now();
      const posDelta = Number.isNaN(lastSentX)
        ? Infinity
        : Math.hypot(pose.position[0] - lastSentX, pose.position[2] - lastSentZ);
      const rotDelta = Number.isNaN(lastSentRot)
        ? Infinity
        : Math.abs(pose.rotationY - lastSentRot);
      const movingChanged = lastSentMoving !== pose.moving;
      const muteChanged = lastSentMuted !== micMuted;
      const heldChanged = lastSentHeldKey !== heldKey;
      const pickChanged = lastSentPickNonce !== syncMeta.pickNonce;
      const heartbeatDue = now - lastSentAt >= 2500;

      // Skip sending if movement & rotation deltas are below 0.02 and no item/flag state changed
      if (
        !force &&
        posDelta < 0.02 &&
        rotDelta < 0.03 &&
        !movingChanged &&
        !muteChanged &&
        !heldChanged &&
        !pickChanged &&
        !heartbeatDue
      ) {
        return;
      }

      lastSentX = pose.position[0];
      lastSentZ = pose.position[2];
      lastSentRot = pose.rotationY;
      lastSentMoving = pose.moving;
      lastSentMuted = micMuted;
      lastSentHeldKey = heldKey;
      lastSentPickNonce = syncMeta.pickNonce;
      lastSentAt = now;
      inFlight = true;
      queuedSend = false;

      void updatePlayerPresence(
        code,
        mode,
        localPlayerId,
        [pose.position[0], pose.position[1], pose.position[2]],
        [pose.velocity[0], pose.velocity[1]],
        pose.rotationY,
        pose.moving,
        micMuted,
        syncMeta.heldItem,
        syncMeta.tool,
        syncMeta.pickNonce,
        syncMeta.equippedGearId,
        localAudioMetaRef.current.status,
        localAudioMetaRef.current.level
      ).finally(() => {
        inFlight = false;
        if (queuedSend) {
          queuedSend = false;
          sendIfNeeded(false);
        }
      });
    };

    flushPresenceNowRef.current = () => sendIfNeeded(true);
    sendIfNeeded(true);
    const timer = window.setInterval(() => sendIfNeeded(false), 75);
    return () => {
      window.clearInterval(timer);
      flushPresenceNowRef.current = null;
    };
  }, [room?.code, room?.mode, localPlayerId, micMuted]);

  // Real-time 3D distance, proximity volume & live diagnostics (muted, speaking, connectionState, audioBlocked)
  useEffect(() => {
    if (!room?.code || !localPlayerId) return;
    const timer = window.setInterval(() => {
      const currentRoom = roomRef.current;
      const manager = voiceManagerRef.current;
      if (!currentRoom) return;
      const myPos = playerPoseRef.current.position;
      const peers: NearbyVoicePeer[] = [];

      for (const p of currentRoom.players) {
        if (p.id === localPlayerId) continue;
        const live = remotePresenceRef.current.get(p.id);
        const remotePos: [number, number, number] = live?.position ??
          p.position ?? [PLAYER_SPAWN.x + 1.5, PLAYER_SPAWN.y, PLAYER_SPAWN.z];
        const distance = computeDistance3D(myPos, remotePos);
        const inRange = distance <= proximityRange;
        const rawGain = computeProximityGain(distance, proximityRange);
        const peerMuted = Boolean(live ? live.micMuted : p.micMuted);
        const effectiveGain = peerMuted ? 0 : rawGain;

        manager?.setPeerGain(p.id, effectiveGain);
        const diag = manager?.getPeerDiagnostics(p.id) ?? {
          connected: false,
          connectionState: "new" as RTCPeerConnectionState,
          speaking: false,
          audioLevel: 0,
          audioBlocked: false,
        };
        const resolvedLevel = Math.max(
          diag.audioLevel,
          peerMuted ? 0 : (live?.audioLevel ?? 0)
        );
        const resolvedSpeaking = !peerMuted && (diag.speaking || resolvedLevel >= 14);

        peers.push({
          playerId: p.id,
          name: p.name,
          color: p.color,
          distance,
          gain: effectiveGain,
          inRange,
          audible: inRange && effectiveGain > 0.02,
          micMuted: peerMuted,
          micStatus: live?.micStatus ?? (diag.connected ? "active" : "idle"),
          speaking: resolvedSpeaking,
          audioLevel: resolvedLevel,
          connected: diag.connected,
          connectionState: diag.connectionState,
          audioBlocked: diag.audioBlocked,
        });
      }

      const myLevel = manager?.getLocalAudioLevel() ?? 0;
      localAudioMetaRef.current.level = myLevel;
      setLocalAudioLevel(myLevel);
      setLocalSpeaking(myLevel >= 14);
      setAudioBlocked(manager?.hasBlockedAudio() ?? false);
      setNearbyVoicePeers((prev) => {
        if (prev.length === 0 && peers.length === 0) return prev;
        return peers;
      });
    }, 200);

    return () => window.clearInterval(timer);
  }, [room?.code, localPlayerId, proximityRange]);

  // Explicit user-gesture audio resume for mobile/desktop autoplay restrictions
  const handleResumeVoiceAudio = useCallback(async () => {
    const manager = voiceManagerRef.current;
    if (!manager) return;
    const unlocked = await manager.resumeAudio();
    setAudioBlocked(!unlocked && manager.hasBlockedAudio());
    if (unlocked) {
      pushToast("🔊 تم تفعيل صوت الغرفة للجميع!", "info");
    } else {
      pushToast("اضغط مجدداً لتأكيد تفعيل الصوت في المتصفح", "warn");
    }
  }, [pushToast]);

  // Unlock peer <audio> automatically on next pointer interaction whenever browser blocked autoplay
  useEffect(() => {
    if (!room?.code || !audioBlocked) return;
    const onUserGesture = () => {
      void voiceManagerRef.current?.resumeAudio().then((ok) => {
        if (ok) setAudioBlocked(false);
      });
    };
    window.addEventListener("pointerdown", onUserGesture, { once: true, passive: true });
    return () => window.removeEventListener("pointerdown", onUserGesture);
  }, [room?.code, audioBlocked]);

  const syncIfInRoom = useCallback(
    (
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
    ) => {
      const currentRoom = roomRef.current;
      if (!currentRoom || currentRoom.closed) return;
      void syncRoomProgress(currentRoom, patch);
    },
    []
  );

  // Authoritative, idempotent economy mutation for completed sales & shop purchases ONLY
  const commitEconomyTransaction = useCallback(
    (txInput: EconomyTransactionInput): boolean => {
      if (!txInput.transactionId) return false;
      if (localProcessedTxRef.current.has(txInput.transactionId)) {
        return false;
      }
      localProcessedTxRef.current.add(txInput.transactionId);
      if (localProcessedTxRef.current.size > 120) {
        const oldest = localProcessedTxRef.current.values().next().value;
        if (oldest) localProcessedTxRef.current.delete(oldest);
      }

      const currentRoom = roomRef.current;
      if (currentRoom && !currentRoom.closed) {
        // Apply optimistic local state once; Firestore transaction + onSnapshot remain authoritative
        setBalance((prev) => Math.max(0, Math.round(prev + txInput.balanceDelta)));
        if (txInput.cupsServedDelta) {
          setCupsServed((prev) => Math.max(0, prev + (txInput.cupsServedDelta ?? 0)));
        }
        void applyRoomEconomyTransaction(currentRoom, txInput);
        return true;
      }

      // Solo mode: apply exact delta once
      setBalance((prev) => Math.max(0, Math.round(prev + txInput.balanceDelta)));
      if (txInput.cupsServedDelta) {
        setCupsServed((prev) => Math.max(0, prev + (txInput.cupsServedDelta ?? 0)));
      }
      return true;
    },
    []
  );

  // Derived stats from upgrades + kiosk level + active Makkah district branch
  const carryLimit = useMemo(
    () => getCarryLimit(ownedUpgrades, kioskLevel),
    [ownedUpgrades, kioskLevel]
  );
  const moveSpeed = useMemo(() => getPlayerMoveSpeed(ownedUpgrades), [ownedUpgrades]);
  const chopsRequired = useMemo(
    () => getChopsRequired(ownedUpgrades),
    [ownedUpgrades]
  );
  const juicePerLemonMl = useMemo(
    () => getJuicePerLemonMl(ownedUpgrades),
    [ownedUpgrades]
  );
  const juicerBatchSize = useMemo(
    () => getJuicerBatchSize(ownedUpgrades),
    [ownedUpgrades]
  );
  const maxPitcherMl = useMemo(
    () => getMaxPitcherJuiceMl(ownedUpgrades, kioskLevel),
    [ownedUpgrades, kioskLevel]
  );
  const cupSellPrice = useMemo(
    () => getCupSellPrice(ownedUpgrades, kioskLevel, activeBranchId, branches),
    [ownedUpgrades, kioskLevel, activeBranchId, branches]
  );
  const effectiveCupSellPrice = useMemo(
    () =>
      Math.round(
        cupSellPrice * (rushHour.phase === "active" ? rushHour.priceMultiplier : 1)
      ),
    [cupSellPrice, rushHour.phase, rushHour.priceMultiplier]
  );
  const patienceBonusSec = useMemo(
    () => getCustomerPatienceBonusSec(ownedUpgrades, kioskLevel),
    [ownedUpgrades, kioskLevel]
  );
  const customerSpawnMs = useMemo(
    () =>
      getCustomerSpawnIntervalMs(
        ownedUpgrades,
        activeBranchId,
        rushHour.phase === "active"
      ),
    [ownedUpgrades, activeBranchId, rushHour.phase]
  );
  const maxQueueSize = useMemo(
    () => getBranchMaxQueueSize(activeBranchId),
    [activeBranchId]
  );
  const openBranchesCount = useMemo(
    () => Object.values(branches).filter((b) => b.unlocked).length,
    [branches]
  );
  // Strictly false / 0 by default until genuinely purchased via real balance
  const tableLightingOwned = useMemo(
    () => ownedUpgrades.includes("table_lighting"),
    [ownedUpgrades]
  );
  const seatingLevel = useMemo(
    () => getSeatingLevel(ownedUpgrades),
    [ownedUpgrades]
  );

  const handleCustomerArrived = useCallback((customerId: string) => {
    setCustomers((prev) =>
      prev.map((c) =>
        c.id === customerId && !c.arrived ? { ...c, arrived: true } : c
      )
    );
  }, []);

  const handleCustomerFinished = useCallback((customerId: string) => {
    const occ = seatOccupancyRef.current;
    for (const seatId of Object.keys(occ)) {
      if (occ[seatId] === customerId) {
        occ[seatId] = null;
      }
    }
    setCustomers((prev) => prev.filter((c) => c.id !== customerId));
  }, []);

  // Trigger Round End Screen once mountain hits 0 (after final falling/rolling burst finishes)
  useEffect(() => {
    if (!hydratedRef.current || lemonPileCount > 0 || roundEnded) return;
    const delayTimer = window.setTimeout(() => {
      const elapsedSec = Math.max(
        1,
        Math.round((Date.now() - (roundStartedAtRef.current || Date.now())) / 1000)
      );
      const summary: RoundSummary = {
        finalBalance: balance,
        cupsServed,
        openBranchesCount,
        kioskLevel,
        durationSec: elapsedSec,
        completedAt: Date.now(),
      };
      setRoundSummary(summary);
      setRoundEnded(true);
      setEndModalOpen(true);
      setShopOpen(false);
      setWorkshopOpen(false);
      setRoomModalOpen(false);
      playGameSound("buy", muted);
    }, 1500);

    return () => window.clearTimeout(delayTimer);
  }, [
    lemonPileCount,
    roundEnded,
    balance,
    cupsServed,
    openBranchesCount,
    kioskLevel,
    muted,
  ]);

  // Periodically ensure waiting customers arrive up to the active district's maxActiveCustomers (no mesh overlap)
  useEffect(() => {
    if (roundEnded) return;
    const interval = window.setInterval(() => {
      setCustomers((prev) => {
        const waitingCustomers = prev.filter((c) => c.status === "waiting");
        if (waitingCustomers.length >= maxQueueSize || prev.length >= maxQueueSize + 10) {
          return prev;
        }

        const usedSlots = new Set(waitingCustomers.map((c) => c.slotIndex));
        const freeSlot = [1, 2, 0, 3, 5, 6, 4, 7, 8].find((s) => !usedSlots.has(s));
        if (freeSlot === undefined) return prev;

        const seq = customerSeqRef.current++;
        const hasActiveVip = waitingCustomers.some((c) => c.isVip);
        const vipChance = getVipSpawnChance(
          ownedUpgrades,
          reputationRef.current,
          activeBranchId
        );
        const spawnVip = !hasActiveVip && Math.random() < vipChance;
        const template = CUSTOMER_PALETTE[seq % CUSTOMER_PALETTE.length];
        const patienceSec = (spawnVip ? 46 : 36 + (seq % 8)) + patienceBonusSec;
        const requestedAddons: JuiceAddonId[] = spawnVip
          ? ["ice", "mint", "extra_sugar", "lemon_slice"]
          : generateRequestedAddons(seq, addonStockRef.current);
        return [
          ...prev,
          {
            id: `cust-${seq}`,
            name: spawnVip ? "👑 مفتّش البلدية" : template.name,
            shirtColor: spawnVip ? "#1e293b" : template.color,
            isVip: spawnVip,
            slotIndex: freeSlot,
            seatId: null,
            seatIndex: null,
            seated: false,
            requestedAddons,
            patience: 100,
            maxPatienceSec: patienceSec,
            arrived: false,
            status: "waiting",
            tipBonus: 0,
          },
        ];
      });
    }, customerSpawnMs);
    return () => window.clearInterval(interval);
  }, [
    customerSpawnMs,
    maxQueueSize,
    patienceBonusSec,
    roundEnded,
    ownedUpgrades,
    activeBranchId,
  ]);

  // Announce newly arrived VIP Municipal Inspector with golden SFX + toast
  useEffect(() => {
    if (roundEnded) return;
    for (const c of customers) {
      if (c.isVip && c.status === "waiting" && !seenVipIdsRef.current.has(c.id)) {
        seenVipIdsRef.current.add(c.id);
        playGameSound("vip_arrive", mutedRef.current);
        pushToast(
          "👑 وصل مفتّش البلدية (VIP)! يطلب جميع الإضافات (+40% بقشيش وتقييم)",
          "gold"
        );
      }
    }
  }, [customers, roundEnded, pushToast]);

  // Customer patience countdown (100 -> 0): faster drain when out of juice, slower when seated on paid seating
  useEffect(() => {
    if (shopOpen || workshopOpen || roomModalOpen || portraitBlocked || roundEnded) return;
    const tickMs = 200;
    const timer = window.setInterval(() => {
      const outOfJuice = prepRef.current.pitcherJuiceMl < CUP_JUICE_COST_ML;
      setCustomers((prev) => {
        let changed = false;
        const next = prev.map((c) => {
          if (c.status !== "waiting" || !c.arrived) return c;
          changed = true;
          const baseDrain = (tickMs / 1000) * (100 / c.maxPatienceSec);
          const outOfJuiceMult = outOfJuice ? 1.45 : 1.0;
          const seatedMult =
            c.seated && seatingLevel > 0 ? (seatingLevel >= 2 ? 0.42 : 0.55) : 1.0;
          const nextPatience = Math.max(
            0,
            c.patience - baseDrain * outOfJuiceMult * seatedMult
          );
          if (nextPatience <= 0) {
            return { ...c, patience: 0, status: "leaving_angry" as const };
          }
          return { ...c, patience: nextPatience };
        });
        return changed ? next : prev;
      });
    }, tickMs);

    return () => window.clearInterval(timer);
  }, [shopOpen, workshopOpen, roomModalOpen, portraitBlocked, roundEnded, seatingLevel]);

  // Handle angry customer side effects (annoyed sound, toast, reputation penalty, clean-streak reset, and despawn)
  const handledAngryIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (roundEnded) return;
    for (const c of customers) {
      if (c.status === "leaving_angry" && !handledAngryIdsRef.current.has(c.id)) {
        handledAngryIdsRef.current.add(c.id);
        playGameSound("angry", muted);
        const repPenalty = c.isVip ? 0.5 : 0.1;
        const nextRep =
          Math.round(Math.max(1, reputationRef.current - repPenalty) * 100) / 100;
        reputationRef.current = nextRep;
        const nextQuests = shiftQuestsRef.current.map((q) =>
          q.kind === "clean_sales" && !q.completed ? { ...q, progress: 0 } : q
        );
        shiftQuestsRef.current = nextQuests;
        window.setTimeout(() => {
          setReputation(nextRep);
          setShiftQuests(nextQuests);
          syncIfInRoom({ reputation: nextRep, shiftQuests: nextQuests });
        }, 0);
        pushToast(
          c.isVip
            ? `👑😠 غادر مفتّش البلدية غاضباً! (-${repPenalty} تقييم)`
            : "😠 غادر الزبون غاضباً!",
          "warn"
        );
        window.setTimeout(() => {
          setCustomers((curr) => curr.filter((x) => x.id !== c.id));
          handledAngryIdsRef.current.delete(c.id);
        }, 2200);
      }
    }
  }, [customers, muted, pushToast, roundEnded, syncIfInRoom]);

  // Day -> Sunset -> Night atmospheric cycle + Shift Quest rotation (driven by Solo or Room Host and synced across Firestore)
  const isHostOrSolo = !room || room.hostId === localPlayerId;

  useEffect(() => {
    if (roundEnded || !isHostOrSolo) return;
    const order: DayPhase[] = ["day", "sunset", "night"];
    const timer = window.setInterval(() => {
      const prev = timeOfDayRef.current;
      const next = order[(order.indexOf(prev) + 1) % order.length];
      timeOfDayRef.current = next;
      setTimeOfDay(next);

      if (next === "day") {
        const nextShift = shiftNumberRef.current + 1;
        const freshQuests = createShiftQuests(nextShift);
        shiftNumberRef.current = nextShift;
        shiftQuestsRef.current = freshQuests;
        setShiftNumber(nextShift);
        setShiftQuests(freshQuests);
        syncIfInRoom({
          timeOfDay: next,
          shiftNumber: nextShift,
          shiftQuests: freshQuests,
        });
        pushToast(`☀️ أشرق النهار — بدأت الوردية #${nextShift} بمهمات جديدة!`, "gold");
      } else {
        syncIfInRoom({ timeOfDay: next });
        pushToast(
          next === "sunset"
            ? "🌇 حلّ وقت العصر — إضاءة دافئة وظلال طويلة"
            : "🌙 حلّ الليل — سماء هادئة وإضاءة مسائية",
          "info"
        );
      }
    }, 55000);
    return () => window.clearInterval(timer);
  }, [isHostOrSolo, roundEnded, syncIfInRoom, pushToast]);

  // Rush Hour Scheduler (Solo or Host drives warning -> active -> idle, synced to Firestore room)
  useEffect(() => {
    if (roundEnded || !isHostOrSolo) return;
    if (nextRushAtRef.current === 0) {
      nextRushAtRef.current = Date.now() + 65_000;
    }
    const timer = window.setInterval(() => {
      const now = Date.now();
      const curr = rushHourRef.current;
      if (curr.phase === "idle") {
        if (now >= nextRushAtRef.current) {
          const mult = timeOfDayRef.current === "day" ? 1.5 : 2;
          const next: RushHourState = {
            phase: "warning",
            priceMultiplier: mult,
            endsAt: now + 10_000,
          };
          rushHourRef.current = next;
          setRushHour(next);
          syncIfInRoom({ rushHour: next });
        }
      } else if (curr.phase === "warning") {
        if (now >= curr.endsAt) {
          const next: RushHourState = {
            phase: "active",
            priceMultiplier: curr.priceMultiplier,
            endsAt: now + 30_000,
          };
          rushHourRef.current = next;
          setRushHour(next);
          syncIfInRoom({ rushHour: next });
        }
      } else if (curr.phase === "active") {
        if (now >= curr.endsAt) {
          const next = createInitialRushHourState();
          rushHourRef.current = next;
          nextRushAtRef.current = now + 65_000;
          setRushHour(next);
          syncIfInRoom({ rushHour: next });
        }
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isHostOrSolo, roundEnded, syncIfInRoom]);

  // Rush Hour phase SFX & toast transitions (fires for host, solo, and remote synced clients alike)
  useEffect(() => {
    const prev = prevRushPhaseRef.current;
    prevRushPhaseRef.current = rushHour.phase;
    if (prev === rushHour.phase || roundEnded) return;
    if (rushHour.phase === "warning") {
      playGameSound("rush_warn", mutedRef.current);
      pushToast(
        `⚡ تنبيه: ساعة الذروة تبدأ خلال 10 ثوانٍ! (السعر ×${rushHour.priceMultiplier})`,
        "gold"
      );
    } else if (rushHour.phase === "active") {
      playGameSound("rush_start", mutedRef.current);
      pushToast(
        `🔥 بدأت ساعة الذروة لمدة 30 ثانية! السعر ×${rushHour.priceMultiplier}`,
        "gold"
      );
    } else if (prev === "active" && rushHour.phase === "idle") {
      pushToast("✨ انتهت ساعة الذروة — عمل رائع!", "info");
    }
  }, [rushHour.phase, rushHour.priceMultiplier, roundEnded, pushToast]);

  // Live countdown ticker while Rush Hour warning/active is running
  useEffect(() => {
    if (rushHour.phase === "idle") return;
    const tick = () => {
      setRushCountdownSec(Math.max(0, Math.ceil((rushHour.endsAt - Date.now()) / 1000)));
    };
    const initTimer = window.setTimeout(tick, 0);
    const interval = window.setInterval(tick, 500);
    return () => {
      window.clearTimeout(initTimer);
      window.clearInterval(interval);
    };
  }, [rushHour.phase, rushHour.endsAt]);

  // Rotate held machine before free placement (+45 deg step)
  const handleRotatePlacement = useCallback(() => {
    if (!equippedGearId) return;
    placementRotationRef.current =
      (placementRotationRef.current + Math.PI / 4) % (Math.PI * 2);
    playGameSound("pick", muted);
  }, [equippedGearId, muted]);

  // Toggle a custom juice add-on onto the currently held lemonade cup (Keys 1-4 or HUD pill tap)
  const handleToggleCupAddon = useCallback(
    (addonId: JuiceAddonId) => {
      if (shopOpen || workshopOpen || roomModalOpen || endModalOpen || roundEnded) {
        return;
      }
      if (heldItem.type !== "lemonade_cup") return;
      const def = getJuiceAddonDef(addonId);
      const currentAddons = normalizeAddonList(heldItem.addons);
      if (currentAddons.includes(addonId)) {
        const nextAddons = currentAddons.filter((id) => id !== addonId);
        setHeldItem({ ...heldItem, addons: nextAddons });
        playGameSound("pick", muted);
        pushToast(`تمت إزالة ${def.icon} ${def.name} من الكوب`, "info");
        return;
      }

      if ((addonStock[addonId] ?? 0) <= 0) {
        playGameSound("error", muted);
        pushToast(
          `نفد مخزون ${def.icon} ${def.name}! اشترِ تعبئة من المتجر ← إضافات العصير`,
          "warn"
        );
        return;
      }

      const nextAddons = normalizeAddonList([...currentAddons, addonId]);
      setHeldItem({ ...heldItem, addons: nextAddons });
      const addonSfx =
        addonId === "ice"
          ? "addon_ice"
          : addonId === "mint"
            ? "addon_mint"
            : "addon_other";
      playGameSound(addonSfx, muted);
      pushToast(`تمت إضافة ${def.icon} ${def.name} إلى الكوب!`, "lemon");
    },
    [
      shopOpen,
      workshopOpen,
      roomModalOpen,
      endModalOpen,
      roundEnded,
      heldItem,
      addonStock,
      muted,
      pushToast,
    ]
  );

  // Global keyboard shortcuts (B = Shop, U = 3D Workshop, M = Room, V = Mic, 1-4 = Cup Add-ons)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      if (e.code === "KeyB" && !e.repeat) {
        setRoomModalOpen(false);
        setWorkshopOpen(false);
        setShopOpen((prev) => !prev);
      } else if (e.code === "KeyU" && !e.repeat) {
        setRoomModalOpen(false);
        setShopOpen(false);
        setWorkshopOpen((prev) => !prev);
      } else if (e.code === "KeyM" && !e.repeat) {
        setShopOpen(false);
        setWorkshopOpen(false);
        setRoomModalOpen((prev) => !prev);
      } else if (e.code === "KeyV" && !e.repeat) {
        setMicMuted((prev) => !prev);
      } else if (e.code === "Digit1" && !e.repeat) {
        handleToggleCupAddon("ice");
      } else if (e.code === "Digit2" && !e.repeat) {
        handleToggleCupAddon("mint");
      } else if (e.code === "Digit3" && !e.repeat) {
        handleToggleCupAddon("extra_sugar");
      } else if (e.code === "Digit4" && !e.repeat) {
        handleToggleCupAddon("lemon_slice");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleToggleCupAddon]);

  // Drop currently held item in front of the player, or return held purchased gear to the Gear Table (Q / G)
  const handleTriggerDrop = useCallback(() => {
    if (shopOpen || workshopOpen || roomModalOpen || endModalOpen || roundEnded) return;
    if (heldItem.type === "none" || heldItem.count <= 0) {
      if (equippedGearId) {
        const entry = purchasedGear[equippedGearId];
        if (!entry) return;
        const item = getShopItem(equippedGearId);
        const nextGear: PurchasedGearMap = {
          ...purchasedGear,
          [equippedGearId]: {
            ...entry,
            owned: true,
            placedOnTable: true,
            placed: true,
            location: "table",
            heldByPlayerId: null,
          },
        };
        setPurchasedGear(nextGear);
        syncIfInRoom({ purchasedGear: nextGear });
        playGameSound("drop", muted);
        pushToast(`📦 تم إرجاع ${item.name} إلى طاولة الأغراض`, "info");
      }
      return;
    }

    const droppedType = heldItem.type;
    const droppedCount = heldItem.count;
    const [dx, dy, dz] = dropPosRef.current;
    const id = `drop-${droppedSeqRef.current++}`;

    const newItem: DroppedItem = {
      id,
      itemType: droppedType,
      count: droppedCount,
      position: [dx, dy, dz],
      droppedAt: Date.now(),
    };

    setDroppedItems((prev) => [...prev.slice(-19), newItem]);
    setHeldItem({ type: "none", count: 0 });
    playGameSound("drop", muted);
    pushToast(`⬇️ تم ترك ${getDroppedItemLabel(newItem)} على الأرض`, "info");
  }, [
    shopOpen,
    workshopOpen,
    roomModalOpen,
    endModalOpen,
    roundEnded,
    heldItem,
    equippedGearId,
    purchasedGear,
    syncIfInRoom,
    muted,
    pushToast,
  ]);

  // Compute contextual prompt for the crosshair target
  const interactTarget: InteractTarget | null = useMemo(() => {
    if (!aimHit || roundEnded) return null;

    switch (aimHit.station) {
      case "dropped_item": {
        const item = droppedItems.find((d) => d.id === aimHit.droppedItemId);
        if (!item) return null;
        const label = getDroppedItemLabel(item);
        const canStack =
          heldItem.type === "none" ||
          (heldItem.type === item.itemType &&
            item.itemType !== "lemonade_cup" &&
            heldItem.count < carryLimit);
        return {
          station: "dropped_item",
          droppedItemId: item.id,
          label: `التقاط ${label}`,
          sublabel: canStack
            ? "عنصر مُسقط على الأرض"
            : "اترك ما بيدك أولاً (Q/G) لالتقاط هذا العنصر",
          canInteract: canStack,
        };
      }

      case "lemon_pile": {
        if (lemonPileCount <= 0) {
          return {
            station: "lemon_pile",
            label: "انتهى جبل الليمون بالكامل!",
            sublabel: "جاري عرض ملخص ختام الجولة...",
            canInteract: false,
          };
        }
        if (heldItem.type !== "none" && heldItem.type !== "whole_lemon") {
          return {
            station: "lemon_pile",
            label: "جبل الليمون الأصفر",
            sublabel: "أفرغ يدك أو اترك العنصر (Q/G) قبل التقاط ليمون جديد",
            canInteract: false,
          };
        }
        if (heldItem.type === "whole_lemon" && heldItem.count >= carryLimit) {
          return {
            station: "lemon_pile",
            label: `يدك ممتلئة (${heldItem.count}/${carryLimit})`,
            sublabel: "توجه عبر الممر إلى لوح التقطيع في الكشك",
            canInteract: false,
          };
        }
        return {
          station: "lemon_pile",
          label: `التقاط ليمون من الجبل (${lemonPileCount}/${INITIAL_LEMON_PILE})`,
          sublabel: `سعة الحمل الحالية: حتى ${carryLimit} ليمونة`,
          canInteract: true,
        };
      }

      case "cutting_board": {
        const cutter = stations[STATION_IDS.CUTTER];
        if (cutter?.status === "ready" && cutter.outputCount > 0) {
          const canCollect =
            heldItem.type === "none" ||
            (heldItem.type === "cut_lemon" && heldItem.count < carryLimit);
          return {
            station: "cutting_board",
            label: `أخذ الليمون المقطّع الجاهز (${cutter.outputCount}) 🍋`,
            sublabel: canCollect
              ? "اضغط E للسحب والتوجه للعصّارة"
              : "أفرغ يدك أولاً لأخذ الليمون المقطّع",
            canInteract: canCollect,
          };
        }
        if (cutter?.status === "processing" && cutter.inputCount > 0) {
          return {
            station: "cutting_board",
            label: `تقطيع الليمون (${cutter.chopSteps}/${chopsRequired})`,
            sublabel: `يوجد ${cutter.inputCount} ليمونة على القطّاعة`,
            canInteract: true,
          };
        }
        if (heldItem.type === "whole_lemon" && heldItem.count > 0) {
          return {
            station: "cutting_board",
            label: "وضع الليمون على القطّاعة",
            sublabel: `معك ${heldItem.count} ليمونة جاهزة للوضع`,
            canInteract: true,
          };
        }
        return {
          station: "cutting_board",
          label: "لوح التقطيع",
          sublabel: "التقط ليموناً من جبل الليمون أولاً",
          canInteract: false,
        };
      }

      case "juicer": {
        const juicer = stations[STATION_IDS.JUICER];
        const liveJuiceMl = juicer ? juicer.juiceMl : prep.pitcherJuiceMl;
        if (juicer?.status === "processing") {
          return {
            station: "juicer",
            label: `جاري العصر... (${Math.round(juicer.progress * 100)}%)`,
            sublabel: `يُعصر ${Math.max(1, juicer.inputCount)} ليمون داخل العصّارة`,
            canInteract: false,
          };
        }
        if (heldItem.type === "cut_lemon" && heldItem.count > 0) {
          if (liveJuiceMl >= maxPitcherMl) {
            return {
              station: "juicer",
              label: "وعاء العصير ممتلئ!",
              sublabel: "صب العصير في الأكواب الجاهزة بجانبك",
              canInteract: false,
            };
          }
          return {
            station: "juicer",
            label: "وضع الليمون وعصره في العصّارة",
            sublabel: `+${juicePerLemonMl} مل عصير • الوعاء: ${liveJuiceMl}/${maxPitcherMl} مل`,
            canInteract: true,
          };
        }
        return {
          station: "juicer",
          label: `وعاء القياس والعصر (${liveJuiceMl}/${maxPitcherMl} مل)`,
          sublabel:
            liveJuiceMl >= CUP_JUICE_COST_ML
              ? "العصير جاهز — توجه إلى الأكواب للصب"
              : "قطّع الليمون على القطّاعة ثم اعصره هنا",
          canInteract: false,
        };
      }

      case "cups_station": {
        const juicer = stations[STATION_IDS.JUICER];
        const liveJuiceMl = juicer ? juicer.juiceMl : prep.pitcherJuiceMl;
        if (heldItem.type === "lemonade_cup") {
          return {
            station: "cups_station",
            label: "تحمل كوب عصير جاهز بالفعل!",
            sublabel: "توجه لطاولة الإضافات أو سلّمه لأحد الزبائن أمام الكشك",
            canInteract: false,
          };
        }
        if (heldItem.type !== "none") {
          return {
            station: "cups_station",
            label: "الأكواب الجاهزة",
            sublabel: "أنهِ ما بيدك أو اتركه (Q/G) ثم صب العصير",
            canInteract: false,
          };
        }
        if (liveJuiceMl >= CUP_JUICE_COST_ML) {
          return {
            station: "cups_station",
            label: "صب عصير الليمون في كوب جاهز",
            sublabel: `متبقي بالوعاء ${liveJuiceMl} مل • قيمة البيع ${effectiveCupSellPrice} ريال`,
            canInteract: true,
          };
        }
        return {
          station: "cups_station",
          label: "الأكواب الجاهزة",
          sublabel: "اعصر ليموناً في الوعاء أولاً لصب كوب",
          canInteract: false,
        };
      }

      case "addons_station": {
        const addonId = aimHit.addonId;
        if (!addonId) return null;
        const def = getJuiceAddonDef(addonId);
        const stock = addonStock[addonId] ?? 0;
        if (heldItem.type === "lemonade_cup") {
          const alreadyAdded = Boolean(heldItem.addons?.includes(addonId));
          if (alreadyAdded) {
            return {
              station: "addons_station",
              addonId,
              label: `إزالة ${def.icon} ${def.name} من الكوب`,
              sublabel: `طاولة الإضافات • المخزون: ${stock}`,
              canInteract: true,
            };
          }
          if (stock <= 0) {
            return {
              station: "addons_station",
              addonId,
              label: `نفد مخزون ${def.icon} ${def.name}`,
              sublabel: "اشترِ تعبئة من المتجر ← إضافات العصير",
              canInteract: false,
            };
          }
          return {
            station: "addons_station",
            addonId,
            label: `إضافة ${def.icon} ${def.name} إلى الكوب`,
            sublabel: `المخزون: ${stock} • +${def.orderPriceBonus} ريال`,
            canInteract: true,
          };
        }
        return {
          station: "addons_station",
          addonId,
          label: `طاولة الإضافات: ${def.icon} ${def.name} (${stock})`,
          sublabel: "صبّ كوب عصير من الأكواب أولاً ثم أضف المكوّن هنا",
          canInteract: false,
        };
      }

      case "customer": {
        const cust = customers.find((c) => c.id === aimHit.customerId);
        if (!cust || cust.status !== "waiting") return null;
        const custName = cust.name;
        const isImpatient = cust.arrived && cust.patience <= 30;
        if (heldItem.type === "lemonade_cup" && heldItem.count > 0) {
          return {
            station: "customer",
            customerId: aimHit.customerId,
            label: `تسليم كوب العصير إلى ${custName} (+${effectiveCupSellPrice} ريال)`,
            sublabel: isImpatient
              ? "⚠️ الزبون على وشك المغادرة غاضباً — أسرع!"
              : cust.isVip
                ? "👑 مفتّش البلدية (VIP): يطلب جميع الإضافات (+40% بقشيش)"
                : "طلب زبون: كوب عصير ليمون طازج 🍋🥤",
            canInteract: true,
          };
        }
        return {
          station: "customer",
          customerId: aimHit.customerId,
          label: isImpatient
            ? `😠 ${custName} بدأ يغضب من التأخير!`
            : `${custName} ينتظر كوب عصير ليمون 🍋`,
          sublabel: "جهّز كوب عصير من الطاولة ثم سلّمه هنا",
          canInteract: false,
        };
      }

      case "shop_corner": {
        return {
          station: "shop_corner",
          label: "فتح مستودع المتجر والأدوات 🏚️",
          sublabel: `رصيدك الحالي: ${balance} ريال`,
          canInteract: true,
        };
      }

      case "gear_table_item": {
        const gearId = aimHit.gearItemId;
        if (!gearId) return null;
        const entry = purchasedGear[gearId];
        if (!entry || (entry.location !== "table" && entry.location !== "world")) {
          return null;
        }
        const item = getShopItem(gearId);
        const canPick = heldItem.type === "none" && !equippedGearId;
        return {
          station: "gear_table_item",
          gearItemId: gearId,
          label: `حمل ${item.name} ${item.icon}`,
          sublabel: canPick
            ? "اضغط E للحمل ثم ضعه في أي مكان (R للتدوير)"
            : "أفرغ يدك أولاً قبل حمل غرض آخر",
          canInteract: canPick,
        };
      }

      case "gear_table": {
        if (equippedGearId) {
          const item = getShopItem(equippedGearId);
          return {
            station: "gear_table",
            label: `وضع ${item.name} على طاولة الأغراض 📦`,
            sublabel: "اضغط E لإرجاع الغرض إلى الطاولة",
            canInteract: true,
          };
        }
        return {
          station: "gear_table",
          label: "طاولة الأغراض المشتراة",
          sublabel:
            Object.keys(purchasedGear).length > 0
              ? "وجّه نحو أي غرض على الطاولة لحمله"
              : "الأغراض التي تشتريها من مستودع المتجر تظهر هنا",
          canInteract: false,
        };
      }
    }
  }, [
    aimHit,
    roundEnded,
    droppedItems,
    purchasedGear,
    equippedGearId,
    lemonPileCount,
    heldItem,
    carryLimit,
    prep,
    stations,
    chopsRequired,
    maxPitcherMl,
    juicePerLemonMl,
    effectiveCupSellPrice,
    addonStock,
    customers,
    balance,
  ]);

  // Core Loop Interaction Handler (triggered by E, Left-Click while locked, or Mobile Interact button)
  const handleTriggerInteract = useCallback(() => {
    if (
      shopOpen ||
      workshopOpen ||
      roomModalOpen ||
      endModalOpen ||
      roundEnded
    ) {
      return;
    }

    // Free Placement anywhere in the world when holding a purchased machine (unless aiming specifically at gear_table to return it)
    if (
      equippedGearId &&
      heldItem.type === "none" &&
      interactTarget?.station !== "gear_table"
    ) {
      const preview = placementPreviewRef.current;
      if (!preview.active || !preview.valid) {
        playGameSound("error", muted);
        pushToast(
          preview.reason ?? "موقع غير صالح للوضع — ابتعد عن العوائق أو الطريق",
          "warn"
        );
        return;
      }
      const entry = purchasedGear[equippedGearId];
      if (!entry) return;
      const item = getShopItem(equippedGearId);
      const nextGear: PurchasedGearMap = {
        ...purchasedGear,
        [equippedGearId]: {
          ...entry,
          owned: true,
          placedOnTable: false,
          placed: true,
          location: "world",
          position: [preview.x, 0, preview.z],
          rotation: Math.round(preview.rotationY * 1000) / 1000,
          heldByPlayerId: null,
        },
      };
      setPurchasedGear(nextGear);
      setPickAnimNonce((n) => n + 1);
      syncIfInRoom({ purchasedGear: nextGear });
      playGameSound("drop", muted);
      pushToast(`✅ تم تثبيت ${item.name} في الموقع!`, "gold");
      return;
    }

    if (!interactTarget) {
      return;
    }

    if (!interactTarget.canInteract) {
      playGameSound("error", muted);
      if (interactTarget.sublabel) {
        pushToast(interactTarget.sublabel, "warn");
      }
      return;
    }

    switch (interactTarget.station) {
      case "dropped_item": {
        if (!interactTarget.droppedItemId) return;
        const target = droppedItems.find((d) => d.id === interactTarget.droppedItemId);
        if (!target) return;

        if (heldItem.type === "none") {
          setHeldItem({ type: target.itemType, count: target.count });
          setDroppedItems((prev) => prev.filter((d) => d.id !== target.id));
        } else if (heldItem.type === target.itemType && target.itemType !== "lemonade_cup") {
          const roomLeft = Math.max(0, carryLimit - heldItem.count);
          const take = Math.min(roomLeft, target.count);
          if (take <= 0) return;
          setHeldItem({ type: heldItem.type, count: heldItem.count + take });
          const remaining = target.count - take;
          setDroppedItems((prev) =>
            remaining > 0
              ? prev.map((d) => (d.id === target.id ? { ...d, count: remaining } : d))
              : prev.filter((d) => d.id !== target.id)
          );
        }
        setPickAnimNonce((n) => n + 1);
        playGameSound("pick", muted);
        pushToast(`✋ التقطت ${getDroppedItemLabel(target)}`, "lemon");
        break;
      }

      case "lemon_pile": {
        if (lemonPileCount <= 0) return;
        const already = heldItem.type === "whole_lemon" ? heldItem.count : 0;
        const canTake = Math.min(carryLimit - already, lemonPileCount);
        if (canTake <= 0) return;

        const nextPile = Math.max(0, lemonPileCount - canTake);
        setLemonPileCount(nextPile);
        setPickAnimNonce((n) => n + 1);
        setPickBurstCount(canTake);
        setPickBurstNonce((n) => n + 1);
        setHeldItem({ type: "whole_lemon", count: already + canTake });
        syncIfInRoom({ lemonPileCount: nextPile });
        playGameSound("pick", muted);
        pushToast(
          nextPile <= 0
            ? "🏆 التقطت آخر ليمونات الجبل!"
            : `🍋 التقطت ${canTake} ليمونة`,
          nextPile <= 0 ? "gold" : "lemon"
        );
        break;
      }

      case "cutting_board": {
        const cutter = stationsRef.current[STATION_IDS.CUTTER];

        // 1. Collect ready cut lemon halves from the synced cutting board & clear station immediately
        if (cutter?.status === "ready" && cutter.outputCount > 0) {
          const alreadyCut = heldItem.type === "cut_lemon" ? heldItem.count : 0;
          if (heldItem.type !== "none" && heldItem.type !== "cut_lemon") return;
          const take = Math.min(Math.max(0, carryLimit - alreadyCut), cutter.outputCount);
          if (take <= 0) return;

          const nextHeld: HeldItem = { type: "cut_lemon", count: alreadyCut + take };
          setHeldItem(nextHeld);
          heldSyncRef.current = { ...heldSyncRef.current, heldItem: nextHeld };
          flushPresenceNowRef.current?.();

          const remainingReady = cutter.outputCount - take;
          commitStationUpdate(STATION_IDS.CUTTER, (prev) =>
            remainingReady > 0
              ? {
                  status: "ready",
                  hasLemon: false,
                  inputCount: 0,
                  progress: 1,
                  outputItem: "cut_lemon",
                  outputCount: remainingReady,
                  actionNonce: prev.actionNonce + 1,
                }
              : {
                  status: "idle",
                  hasLemon: false,
                  inputCount: 0,
                  chopSteps: 0,
                  progress: 0,
                  outputItem: "none",
                  outputCount: 0,
                  actionNonce: prev.actionNonce + 1,
                }
          );
          setPickAnimNonce((n) => n + 1);
          playGameSound("pick", muted);
          pushToast(`🍋 أخذت ${take} ليمون مقطّع — اعصره الآن في العصّارة`, "lemon");
          return;
        }

        // 2. Place whole lemons onto idle cutter: empty handSocket & write Firestore IMMEDIATELY
        if ((!cutter || cutter.status === "idle") && heldItem.type === "whole_lemon" && heldItem.count > 0) {
          const placed = heldItem.count;
          const emptyHand: HeldItem = { type: "none", count: 0 };
          setHeldItem(emptyHand);
          heldSyncRef.current = { ...heldSyncRef.current, heldItem: emptyHand };
          flushPresenceNowRef.current?.();

          commitStationUpdate(STATION_IDS.CUTTER, (prev) => ({
            status: "processing",
            hasLemon: true,
            inputCount: placed,
            chopSteps: 0,
            progress: 0,
            outputItem: "none",
            outputCount: 0,
            actionNonce: prev.actionNonce + 1,
          }));
          playGameSound("pick", muted);
          pushToast("تم وضع الليمون على القطّاعة — اضغط مجدداً للتقطيع!", "info");
          return;
        }

        // 3. Chop lemons on processing cutter: sync progress & transition to `ready` on final chop
        if (cutter?.status === "processing" && cutter.inputCount > 0) {
          setChopAnimNonce((n) => n + 1);
          playGameSound("chop", muted);
          const nextSteps = cutter.chopSteps + 1;
          if (nextSteps >= chopsRequired) {
            const cutBatch = cutter.inputCount;
            commitStationUpdate(STATION_IDS.CUTTER, (prev) => ({
              status: "ready",
              hasLemon: false,
              inputCount: 0,
              chopSteps: chopsRequired,
              progress: 1,
              outputItem: "cut_lemon",
              outputCount: cutBatch,
              actionNonce: prev.actionNonce + 1,
            }));
            pushToast("🔪 الليمون المقطّع جاهز! اضغط E لأخذه من القطّاعة", "lemon");
          } else {
            const nextProg = Math.min(0.95, nextSteps / Math.max(1, chopsRequired));
            commitStationUpdate(STATION_IDS.CUTTER, (prev) => ({
              status: "processing",
              hasLemon: true,
              inputCount: prev.inputCount,
              chopSteps: nextSteps,
              progress: nextProg,
              outputItem: "none",
              outputCount: 0,
              actionNonce: prev.actionNonce + 1,
            }));
          }
        }
        break;
      }

      case "juicer": {
        const juicer = stationsRef.current[STATION_IDS.JUICER];
        if (juicer?.status === "processing") return;
        if (heldItem.type !== "cut_lemon" || heldItem.count <= 0) return;
        if ((juicer?.juiceMl ?? 0) >= maxPitcherMl) return;

        // Batch size strictly follows owned juicer tier (1 by default until upgraded via purchase)
        const batch = Math.min(heldItem.count, juicerBatchSize);
        const addedJuice = batch * juicePerLemonMl;
        const remainingCut = heldItem.count - batch;
        const nextHeld: HeldItem =
          remainingCut > 0
            ? { type: "cut_lemon", count: remainingCut }
            : { type: "none", count: 0 };

        // Immediately clear handSocket & flush player presence before juicing finishes
        setHeldItem(nextHeld);
        heldSyncRef.current = { ...heldSyncRef.current, heldItem: nextHeld };
        flushPresenceNowRef.current?.();

        // Immediately write `processing` + `hasLemon: true` to Firestore so Player 2 sees lemon enter juicer!
        commitStationUpdate(STATION_IDS.JUICER, (prev) => ({
          status: "processing",
          hasLemon: true,
          inputCount: batch,
          progress: 0.18,
          actionNonce: prev.actionNonce + 1,
        }));
        setSqueezeAnimNonce((n) => n + 1);
        playGameSound("squeeze", muted);
        pushToast(
          batch > 1
            ? `🫗 جاري كبس ${batch} ليمونات داخل العصّارة...`
            : "🫗 جاري عصر الليمون داخل العصّارة...",
          "lemon"
        );

        const totalMs = juicerBatchSize > 1 ? 520 : 760;
        const midTimer = window.setTimeout(() => {
          const currJ = stationsRef.current[STATION_IDS.JUICER];
          if (currJ?.status !== "processing") return;
          commitStationUpdate(STATION_IDS.JUICER, (prev) => ({
            status: "processing",
            hasLemon: true,
            inputCount: prev.inputCount,
            progress: 0.62,
          }));
        }, Math.round(totalMs * 0.45));

        const doneTimer = window.setTimeout(() => {
          const finished = commitStationUpdate(STATION_IDS.JUICER, (prev) => {
            const nextJuice = Math.min(maxPitcherMl, prev.juiceMl + addedJuice);
            const cupsAvail = Math.floor(nextJuice / CUP_JUICE_COST_ML);
            return {
              status: nextJuice >= CUP_JUICE_COST_ML ? "ready" : "idle",
              hasLemon: false,
              inputCount: 0,
              juiceMl: nextJuice,
              progress: nextJuice >= CUP_JUICE_COST_ML ? 1 : 0,
              outputItem: nextJuice >= CUP_JUICE_COST_ML ? "juice_cup" : "none",
              outputCount: cupsAvail,
              actionNonce: prev.actionNonce + 1,
            };
          });
          setSqueezeAnimNonce((n) => n + 1);
          pushToast(
            `✅ العصير جاهز! (+${addedJuice} مل • الوعاء ${finished.juiceMl}/${maxPitcherMl} مل)`,
            "gold"
          );
        }, totalMs);

        juicerTimersRef.current.push(midTimer, doneTimer);
        break;
      }

      case "cups_station": {
        const juicer = stationsRef.current[STATION_IDS.JUICER];
        const liveJuiceMl = juicer ? juicer.juiceMl : prep.pitcherJuiceMl;
        if (liveJuiceMl < CUP_JUICE_COST_ML) return;

        commitStationUpdate(STATION_IDS.JUICER, (prev) => {
          const nextJuice = Math.max(0, prev.juiceMl - CUP_JUICE_COST_ML);
          const cupsAvail = Math.floor(nextJuice / CUP_JUICE_COST_ML);
          const stillProcessing = prev.status === "processing";
          return {
            juiceMl: nextJuice,
            status: stillProcessing
              ? "processing"
              : nextJuice >= CUP_JUICE_COST_ML
                ? "ready"
                : "idle",
            progress: stillProcessing
              ? prev.progress
              : nextJuice >= CUP_JUICE_COST_ML
                ? Math.min(1, nextJuice / Math.max(100, maxPitcherMl))
                : 0,
            outputItem: nextJuice >= CUP_JUICE_COST_ML ? "juice_cup" : "none",
            outputCount: cupsAvail,
            actionNonce: prev.actionNonce + 1,
          };
        });

        const cupHeld: HeldItem = { type: "lemonade_cup", count: 1, addons: [] };
        setHeldItem(cupHeld);
        heldSyncRef.current = { ...heldSyncRef.current, heldItem: cupHeld };
        flushPresenceNowRef.current?.();
        setPourAnimNonce((n) => n + 1);
        playGameSound("pour", muted);
        pushToast("🥤 كوب جاهز! توجه لطاولة الإضافات أو (1-4) ثم سلّمه", "lemon");
        break;
      }

      case "addons_station": {
        if (!interactTarget.addonId) return;
        setPickAnimNonce((n) => n + 1);
        handleToggleCupAddon(interactTarget.addonId);
        break;
      }

      case "customer": {
        if (heldItem.type !== "lemonade_cup" || !interactTarget.customerId) return;
        const servedId = interactTarget.customerId;
        if (servedCustomerIdsRef.current.has(servedId)) return;
        const targetCustomer = customers.find(
          (c) => c.id === servedId && c.status === "waiting"
        );
        if (!targetCustomer) return;

        // Strict Custom Add-ons Validation: reject mismatched cups without paying and keep anger/patience ticking!
        const usedAddons = normalizeAddonList(heldItem.addons);
        const validation = doAddonsMatchOrder(
          usedAddons,
          targetCustomer.requestedAddons
        );
        if (!validation.matches) {
          playGameSound("error", muted);
          setCustomers((prev) =>
            prev.map((c) =>
              c.id === servedId
                ? { ...c, patience: Math.max(1, c.patience - (c.isVip ? 12 : 6)) }
                : c
            )
          );
          if (targetCustomer.isVip) {
            const penalized =
              Math.round(Math.max(1, reputationRef.current - 0.25) * 100) / 100;
            reputationRef.current = penalized;
            setReputation(penalized);
            syncIfInRoom({ reputation: penalized });
          }
          if (validation.missing.length > 0) {
            const missingLabels = validation.missing
              .map((id) => {
                const d = getJuiceAddonDef(id);
                return `${d.icon} ${d.name}`;
              })
              .join(" + ");
            pushToast(
              targetCustomer.isVip
                ? `👑❌ طلب المفتّش ناقص (-0.25 تقييم)! يطلب: ${missingLabels}`
                : `❌ الطلب ناقص! الزبون يطلب: ${missingLabels}`,
              "warn"
            );
          } else {
            const extraLabels = validation.extra
              .map((id) => {
                const d = getJuiceAddonDef(id);
                return `${d.icon} ${d.name}`;
              })
              .join(" + ");
            pushToast(
              targetCustomer.requestedAddons.length === 0
                ? "❌ الزبون يطلب عصيراً سادة بدون إضافات!"
                : `❌ إضافات زائدة لم يطلبها الزبون: ${extraLabels}`,
              "warn"
            );
          }
          return;
        }

        // Ensure real stock exists for every used add-on before finalizing sale
        const currStock = addonStockRef.current;
        for (const a of usedAddons) {
          if ((currStock[a] ?? 0) < 1) {
            const d = getJuiceAddonDef(a);
            playGameSound("error", muted);
            pushToast(`❌ نفد مخزون ${d.icon} ${d.name}! اشترِ تعبئة من المتجر`, "warn");
            return;
          }
        }

        const nextStock: AddonStockMap = { ...currStock };
        for (const a of usedAddons) {
          nextStock[a] = Math.max(0, (nextStock[a] ?? 0) - 1);
        }
        addonStockRef.current = nextStock;
        setAddonStock(nextStock);

        const addonsBonus = getAddonsOrderBonusPrice(usedAddons, activeBranchId);
        const baseSaleTotal = effectiveCupSellPrice + addonsBonus;
        const vipTipRate = ownedUpgrades.includes("influencer_ads") ? 0.55 : 0.4;
        const vipTip = targetCustomer.isVip ? Math.round(baseSaleTotal * vipTipRate) : 0;
        const finalPrice = baseSaleTotal + vipTip;

        // Reputation & Shift Quests progression (idempotent one-time rewards)
        const repDelta = targetCustomer.isVip ? 0.3 : 0.05;
        const nextReputation =
          Math.round(Math.min(5, reputationRef.current + repDelta) * 100) / 100;
        reputationRef.current = nextReputation;
        setReputation(nextReputation);

        const newlyCompletedQuests: ShiftQuestState[] = [];
        const nextQuests: ShiftQuestState[] = shiftQuestsRef.current.map((q) => {
          if (q.completed && q.rewardClaimed) return q;
          let inc = 0;
          if (q.kind === "clean_sales") inc = 1;
          else if (q.kind === "addon_sales" && usedAddons.length > 0) inc = 1;
          else if (q.kind === "vip_serve" && targetCustomer.isVip) inc = 1;
          if (inc === 0) return q;
          const nextProg = Math.min(q.target, q.progress + inc);
          const doneNow = nextProg >= q.target;
          const updatedQ: ShiftQuestState = {
            ...q,
            progress: nextProg,
            completed: doneNow || q.completed,
            rewardClaimed: doneNow ? true : q.rewardClaimed,
          };
          if (doneNow && !q.rewardClaimed) {
            newlyCompletedQuests.push(updatedQ);
          }
          return updatedQ;
        });
        shiftQuestsRef.current = nextQuests;
        setShiftQuests(nextQuests);

        servedCustomerIdsRef.current.add(servedId);
        const txId = `sale-${servedId}-${getPlayerId()}`;

        // Reserve an empty café seat beside the kiosk if available; otherwise customer leaves happily with cup
        const activeSeatLimit = getActiveKioskSeatCount(seatingLevel);
        const occ = seatOccupancyRef.current;
        let reservedSeatIndex: number | null = null;
        let reservedSeatId: string | null = null;
        for (let sIdx = 0; sIdx < activeSeatLimit; sIdx++) {
          const spec = SEATING_SLOTS[sIdx];
          if (spec && !occ[spec.seatId]) {
            occ[spec.seatId] = servedId;
            reservedSeatIndex = sIdx;
            reservedSeatId = spec.seatId;
            break;
          }
        }
        const numericSeed = Number(servedId.replace(/\D/g, "")) || 1;
        const drinkDurationSec = 6 + (numericSeed % 7); // 6..12 seconds drinking at table

        setHeldItem({ type: "none", count: 0 });
        setServedNonce((n) => n + 1);
        setCustomers((prev) =>
          prev.map((c) =>
            c.id === servedId
              ? {
                  ...c,
                  status: reservedSeatId ? "drinking_at_seat" : "leaving_happy",
                  seatId: reservedSeatId,
                  seatIndex: reservedSeatIndex,
                  seated: Boolean(reservedSeatId),
                  drinkDurationSec,
                }
              : c
          )
        );
        commitEconomyTransaction({
          transactionId: txId,
          balanceDelta: finalPrice,
          cupsServedDelta: 1,
          addonStock: nextStock,
          shiftQuests: nextQuests,
          reputation: nextReputation,
        });

        playGameSound("coin", muted);
        pushToast(
          targetCustomer.isVip
            ? `👑💰 مفتّش البلدية راضٍ! +${finalPrice} ريال (بقشيش +${vipTip}) و+0.3 تقييم`
            : reservedSeatId
              ? `💰 طلب مطابق (+${finalPrice} ريال) — جلس ${targetCustomer.name} ليشرب العصير!`
              : `💰 طلب مطابق تماماً! +${finalPrice} ريال`,
          "gold"
        );

        // Pay each newly completed Shift Quest reward ONCE via idempotent transactionId
        for (const completedQ of newlyCompletedQuests) {
          commitEconomyTransaction({
            transactionId: `quest-${completedQ.id}`,
            balanceDelta: completedQ.reward,
            shiftQuests: nextQuests,
          });
          playGameSound("quest_done", muted);
          pushToast(
            `📋🏆 اكتملت المهمة: ${completedQ.title} (+${completedQ.reward} ريال)`,
            "gold"
          );
        }
        break;
      }

      case "shop_corner": {
        setShopOpen(true);
        break;
      }

      case "gear_table_item": {
        const gearId = interactTarget.gearItemId;
        if (!gearId) return;
        const entry = purchasedGear[gearId];
        if (!entry || (entry.location !== "table" && entry.location !== "world")) return;
        const myId = getPlayerId();
        const item = getShopItem(gearId);
        placementRotationRef.current = entry.rotation ?? 0;
        const nextGear: PurchasedGearMap = {
          ...purchasedGear,
          [gearId]: {
            ...entry,
            owned: true,
            placedOnTable: false,
            placed: false,
            location: "held",
            heldByPlayerId: myId,
          },
        };
        setPurchasedGear(nextGear);
        setPickAnimNonce((n) => n + 1);
        syncIfInRoom({ purchasedGear: nextGear });
        playGameSound("pick", muted);
        pushToast(`${item.icon} حملت ${item.name} — وجّه للموقع واضغط E للتثبيت (R للتدوير)`, "gold");
        break;
      }

      case "gear_table": {
        if (!equippedGearId) return;
        const entry = purchasedGear[equippedGearId];
        if (!entry) return;
        const item = getShopItem(equippedGearId);
        const nextGear: PurchasedGearMap = {
          ...purchasedGear,
          [equippedGearId]: {
            ...entry,
            owned: true,
            placedOnTable: true,
            placed: true,
            location: "table",
            heldByPlayerId: null,
          },
        };
        setPurchasedGear(nextGear);
        syncIfInRoom({ purchasedGear: nextGear });
        playGameSound("drop", muted);
        pushToast(`📦 وضعت ${item.name} على طاولة الأغراض`, "info");
        break;
      }
    }
  }, [
    shopOpen,
    workshopOpen,
    roomModalOpen,
    endModalOpen,
    roundEnded,
    interactTarget,
    muted,
    pushToast,
    droppedItems,
    purchasedGear,
    equippedGearId,
    getPlayerId,
    lemonPileCount,
    heldItem,
    carryLimit,
    prep,
    chopsRequired,
    juicerBatchSize,
    juicePerLemonMl,
    maxPitcherMl,
    customers,
    ownedUpgrades,
    activeBranchId,
    seatingLevel,
    effectiveCupSellPrice,
    handleToggleCupAddon,
    commitStationUpdate,
    syncIfInRoom,
    commitEconomyTransaction,
  ]);

  // Refill custom juice add-on supply pack via single-source idempotent economy transaction
  const handleRefillAddon = useCallback(
    (addonId: JuiceAddonId) => {
      const def = getJuiceAddonDef(addonId);
      if (balance < def.refillCost) {
        playGameSound("error", muted);
        pushToast(`ينقصك ${def.refillCost - balance} ريال لتعبئة ${def.name}`, "warn");
        return;
      }
      const nextStock: AddonStockMap = {
        ...addonStockRef.current,
        [addonId]: (addonStockRef.current[addonId] ?? 0) + def.refillAmount,
      };
      addonStockRef.current = nextStock;
      setAddonStock(nextStock);
      commitEconomyTransaction({
        transactionId: `refill-${addonId}-${Date.now()}`,
        balanceDelta: -def.refillCost,
        addonStock: nextStock,
      });
      playGameSound("buy", muted);
      pushToast(`🧊 تمت تعبئة +${def.refillAmount} من ${def.icon} ${def.name}!`, "gold");
    },
    [balance, muted, pushToast, commitEconomyTransaction]
  );

  // Shop purchase handler
  const handleBuyItem = useCallback(
    (itemId: ShopItemId) => {
      const item = getShopItem(itemId);
      if (ownedUpgrades.includes(itemId)) return;
      if (balance < item.price) {
        playGameSound("error", muted);
        pushToast(`ينقصك ${item.price - balance} ريال لشراء ${item.name}`, "warn");
        return;
      }

      const nextUpgrades: ShopItemId[] = [...ownedUpgrades, itemId];
      const nextGear = normalizePurchasedGear(nextUpgrades, purchasedGear);
      setOwnedUpgrades(nextUpgrades);
      setPurchasedGear(nextGear);

      // Buying add-on gear also stocks +15 free starter supplies of that ingredient
      let nextStock: AddonStockMap | undefined;
      if (itemId === "addon_ice" || itemId === "addon_mint" || itemId === "addon_honey") {
        const mapped: JuiceAddonId =
          itemId === "addon_ice"
            ? "ice"
            : itemId === "addon_mint"
              ? "mint"
              : "extra_sugar";
        nextStock = {
          ...addonStockRef.current,
          [mapped]: (addonStockRef.current[mapped] ?? 0) + 15,
        };
        addonStockRef.current = nextStock;
        setAddonStock(nextStock);
      }

      commitEconomyTransaction({
        transactionId: `buy-${itemId}-${Date.now()}`,
        balanceDelta: -item.price,
        ownedUpgrades: nextUpgrades,
        purchasedGear: nextGear,
        addonStock: nextStock,
      });

      playGameSound("buy", muted);
      pushToast(`🎉 تم شراء ${item.name} — احمله من الطاولة وضعه في أي مكان!`, "gold");
    },
    [
      balance,
      ownedUpgrades,
      purchasedGear,
      muted,
      pushToast,
      commitEconomyTransaction,
    ]
  );

  // Kiosk Level Upgrade (1 -> 5)
  const handleUpgradeKiosk = useCallback(() => {
    if (kioskLevel >= MAX_KIOSK_LEVEL) return;
    const nextDef = getKioskLevelDef(kioskLevel + 1);
    if (balance < nextDef.cost) {
      playGameSound("error", muted);
      pushToast(`ينقصك ${nextDef.cost - balance} ريال للترقية`, "warn");
      return;
    }

    const nextLevel = kioskLevel + 1;
    setKioskLevel(nextLevel);
    commitEconomyTransaction({
      transactionId: `kiosk-lvl-${nextLevel}-${Date.now()}`,
      balanceDelta: -nextDef.cost,
      kioskLevel: nextLevel,
    });

    playGameSound("buy", muted);
    pushToast(`⛺ تمت ترقية الكشك إلى المستوى ${nextLevel}!`, "gold");
  }, [kioskLevel, balance, muted, pushToast, commitEconomyTransaction]);

  // Buy & equip Kiosk Skin (one-time deduction via idempotent economy transaction)
  const handleBuyKioskSkin = useCallback(
    (skinId: KioskSkinId) => {
      const def = getKioskSkinDef(skinId);
      if (ownedKioskSkins.includes(skinId) || def.price === 0) {
        setActiveKioskSkin(skinId);
        syncIfInRoom({ activeKioskSkin: skinId });
        return;
      }
      if (balance < def.price) {
        playGameSound("error", muted);
        pushToast(`ينقصك ${def.price - balance} ريال لشراء ثيم ${def.name}`, "warn");
        return;
      }
      const nextOwned = Array.from(new Set<KioskSkinId>([...ownedKioskSkins, skinId]));
      setOwnedKioskSkins(nextOwned);
      setActiveKioskSkin(skinId);
      commitEconomyTransaction({
        transactionId: `skin-${skinId}-${Date.now()}`,
        balanceDelta: -def.price,
        ownedKioskSkins: nextOwned,
        activeKioskSkin: skinId,
      });
      playGameSound("buy", muted);
      pushToast(`🎨 تم شراء وتطبيق ثيم ${def.name}!`, "gold");
    },
    [ownedKioskSkins, balance, muted, pushToast, commitEconomyTransaction, syncIfInRoom]
  );

  // Switch between already-owned Kiosk Skins in 1 click (synced to Firestore room)
  const handleSelectKioskSkin = useCallback(
    (skinId: KioskSkinId) => {
      const def = getKioskSkinDef(skinId);
      if (!ownedKioskSkins.includes(skinId) && def.price > 0) {
        playGameSound("error", muted);
        pushToast(`🔒 اشترِ ثيم ${def.name} أولاً (${def.price} ريال)`, "warn");
        return;
      }
      setActiveKioskSkin(skinId);
      syncIfInRoom({ activeKioskSkin: skinId });
      playGameSound("pick", muted);
      pushToast(`🎨 تم تطبيق ثيم ${def.name}`, "gold");
    },
    [ownedKioskSkins, muted, pushToast, syncIfInRoom]
  );

  // Select active Saudi regional branch (only unlocked branches can be activated; synced to Firestore without scene reload)
  const handleSelectBranch = useCallback(
    (branchId: BranchId) => {
      const def = getBranchDef(branchId);
      if (!branches[branchId]?.unlocked) {
        playGameSound("error", muted);
        pushToast(`🔒 اشترِ فرع ${def.name} أولاً (${def.openCost} ريال)`, "warn");
        return;
      }
      setActiveBranchId(branchId);
      syncIfInRoom({ activeBranchId: branchId });
      playGameSound("pick", muted);
      pushToast(
        `${def.icon} ${def.name} — السعر ×${def.priceMultiplier} • الزبائن ×${def.customerRate}`,
        "gold"
      );
    },
    [branches, muted, pushToast, syncIfInRoom]
  );

  // Desktop drop keybind customization (persisted in localStorage, applied immediately)
  const handleDropKeyCodeChange = useCallback(
    (code: string) => {
      const clean = (code ?? "").trim() || DEFAULT_DROP_KEY_CODE;
      setDropKeyCode(clean);
      writeDropKeyCode(clean);
      playGameSound("pick", muted);
      pushToast(`⌨️ تم تعيين زر الإسقاط إلى (${formatKeyCodeLabel(clean)})`, "info");
    },
    [muted, pushToast]
  );

  const handleResetDropKeyCode = useCallback(() => {
    setDropKeyCode(DEFAULT_DROP_KEY_CODE);
    writeDropKeyCode(DEFAULT_DROP_KEY_CODE);
    playGameSound("pick", muted);
    pushToast("⌨️ تمت إعادة زر الإسقاط إلى الافتراضي (Q)", "info");
  }, [muted, pushToast]);

  // Mobile touch icon scale handlers (immediate visual apply + localStorage persistence)
  const handleMoveIconScaleChange = useCallback(
    (scale: number) => {
      const clamped = clampIconScale(scale);
      setMoveIconScale(clamped);
      writeTouchScaleSettings({ moveIconScale: clamped, pickIconScale });
    },
    [pickIconScale]
  );

  const handlePickIconScaleChange = useCallback(
    (scale: number) => {
      const clamped = clampIconScale(scale);
      setPickIconScale(clamped);
      writeTouchScaleSettings({ moveIconScale, pickIconScale: clamped });
    },
    [moveIconScale]
  );

  // Branch handlers
  const handleUnlockBranch = useCallback(
    (branchId: BranchId) => {
      const def = getBranchDef(branchId);
      const curr = branches[branchId];
      if (curr.unlocked) return;
      if (balance < def.openCost) {
        playGameSound("error", muted);
        pushToast(`ينقصك ${def.openCost - balance} ريال لفتح ${def.name}`, "warn");
        return;
      }

      const nextBranches: BranchesMap = {
        ...branches,
        [branchId]: { unlocked: true, level: 1, hasWorker: false },
      };
      setBranches(nextBranches);
      commitEconomyTransaction({
        transactionId: `branch-unlock-${branchId}-${Date.now()}`,
        balanceDelta: -def.openCost,
        branches: nextBranches,
        unlockedBranches: getUnlockedBranchIds(nextBranches),
      });

      playGameSound("buy", muted);
      pushToast(`🗺️ تم شراء وفتح ${def.name}! يمكنك اختياره الآن`, "gold");
    },
    [branches, balance, muted, pushToast, commitEconomyTransaction]
  );

  const handleUpgradeBranch = useCallback(
    (branchId: BranchId) => {
      const def = getBranchDef(branchId);
      const curr = branches[branchId];
      if (!curr.unlocked || curr.level >= MAX_BRANCH_LEVEL) return;
      const cost = getBranchUpgradeCost(branchId, curr.level);
      if (balance < cost) {
        playGameSound("error", muted);
        pushToast(`ينقصك ${cost - balance} ريال لترقية ${def.name}`, "warn");
        return;
      }

      const nextBranches: BranchesMap = {
        ...branches,
        [branchId]: { ...curr, level: curr.level + 1 },
      };
      setBranches(nextBranches);
      commitEconomyTransaction({
        transactionId: `branch-lvl-${branchId}-${curr.level + 1}-${Date.now()}`,
        balanceDelta: -cost,
        branches: nextBranches,
      });

      playGameSound("buy", muted);
      pushToast(`⬆️ تمت ترقية ${def.name} للمستوى ${curr.level + 1}!`, "gold");
    },
    [branches, balance, muted, pushToast, commitEconomyTransaction]
  );

  // Reset local progress back to fresh 0 SAR start
  const handleResetSave = useCallback(() => {
    clearLocalSave();
    localProcessedTxRef.current.clear();
    servedCustomerIdsRef.current.clear();
    for (const s of SEATING_SLOTS) {
      seatOccupancyRef.current[s.seatId] = null;
    }
    const freshBranches = createInitialBranches();
    const freshStock = createInitialAddonStock();
    const freshQuests = createShiftQuests(1);
    const freshRush = createInitialRushHourState();
    setBalance(0);
    setCupsServed(0);
    setLemonPileCount(INITIAL_LEMON_PILE);
    setOwnedUpgrades([]);
    setPurchasedGear({});
    setAddonStock(freshStock);
    addonStockRef.current = freshStock;
    setKioskLevel(1);
    setTimeOfDay("day");
    timeOfDayRef.current = "day";
    setReputation(4.2);
    reputationRef.current = 4.2;
    setShiftNumber(1);
    shiftNumberRef.current = 1;
    setShiftQuests(freshQuests);
    shiftQuestsRef.current = freshQuests;
    setRushHour(freshRush);
    rushHourRef.current = freshRush;
    setRushCountdownSec(0);
    nextRushAtRef.current = Date.now() + 65_000;
    setOwnedKioskSkins(["classic"]);
    setActiveKioskSkin("classic");
    setActiveBranchId(DEFAULT_ACTIVE_BRANCH_ID);
    setBranches(freshBranches);
    setHeldItem({ type: "none", count: 0 });
    setDroppedItems([]);
    setRoundEnded(false);
    setEndModalOpen(false);
    setRoundSummary(null);
    roundStartedAtRef.current = Date.now();
    setCustomers(INITIAL_CUSTOMERS);
    for (const tid of juicerTimersRef.current) {
      window.clearTimeout(tid);
    }
    juicerTimersRef.current = [];
    const freshStations = createInitialStationsMap();
    stationsRef.current = freshStations;
    setStations(freshStations);
    setPrep({
      boardWholeLemons: 0,
      boardChopProgress: 0,
      boardCutHalves: 0,
      pitcherJuiceMl: 0,
      readyCupsOnCounter: 0,
    });
    const activeResetRoom = roomRef.current;
    if (activeResetRoom && !activeResetRoom.closed) {
      Object.values(freshStations).forEach((st) => {
        void upsertRoomStation(activeResetRoom.code, activeResetRoom.mode, {
          ...st,
          updatedByPlayerId: getPlayerId(),
          updatedAt: Date.now(),
        });
      });
    }
    syncIfInRoom({
      sharedBalance: 0,
      cupsServed: 0,
      lemonPileCount: INITIAL_LEMON_PILE,
      ownedUpgrades: [],
      purchasedGear: {},
      kioskLevel: 1,
      timeOfDay: "day",
      addonStock: freshStock,
      reputation: 4.2,
      shiftNumber: 1,
      shiftQuests: freshQuests,
      rushHour: freshRush,
      ownedKioskSkins: ["classic"],
      activeKioskSkin: "classic",
      activeBranchId: DEFAULT_ACTIVE_BRANCH_ID,
      unlockedBranches: getUnlockedBranchIds(freshBranches),
      branches: freshBranches,
    });
    pushToast("🔄 تمت إعادة الضبط إلى البداية (0 ريال)", "info");
  }, [getPlayerId, pushToast, syncIfInRoom]);

  // Room handlers (attach & confirm live onSnapshot listener BEFORE declaring join/create success)
  const handleCreateRoom = useCallback(async (): Promise<string | null> => {
    voluntaryLeaveRef.current = false;
    setRoomExitNotice(null);
    const res = await createRoom(getPlayerId(), playerName, {
      balance,
      cupsServed,
      lemonPileCount,
      ownedUpgrades,
      purchasedGear,
      kioskLevel,
      activeBranchId,
      timeOfDay,
      addonStock,
      reputation,
      shiftNumber,
      shiftQuests,
      rushHour,
      ownedKioskSkins,
      activeKioskSkin,
      stations: stationsRef.current,
      branches,
    });
    if (!res.ok || !res.room) {
      return res.error ?? "تعذّر إنشاء الغرفة.";
    }

    const subRes = await connectRoomListener(
      res.room.code,
      res.room.mode,
      (updated) => applyIncomingRoomSnapshotRef.current(updated)
    );
    if (!subRes.ok) {
      return subRes.error;
    }

    if (activeRoomSubRef.current) {
      activeRoomSubRef.current.unsubscribe();
    }
    activeRoomSubRef.current = {
      code: subRes.room.code,
      mode: subRes.room.mode,
      unsubscribe: subRes.unsubscribe,
    };
    setRoom(subRes.room);
    pushToast(`👥 تم إنشاء الغرفة #${subRes.room.code}`, "info");
    return null;
  }, [
    getPlayerId,
    playerName,
    balance,
    cupsServed,
    lemonPileCount,
    ownedUpgrades,
    purchasedGear,
    kioskLevel,
    activeBranchId,
    timeOfDay,
    addonStock,
    reputation,
    shiftNumber,
    shiftQuests,
    rushHour,
    ownedKioskSkins,
    activeKioskSkin,
    branches,
    pushToast,
  ]);

  const handleJoinRoom = useCallback(
    async (code: string): Promise<string | null> => {
      voluntaryLeaveRef.current = false;
      setRoomExitNotice(null);
      const normalized = normalizeRoomCode(code);
      const res = await joinRoom(normalized, getPlayerId(), playerName);
      if (!res.ok || !res.room) {
        return res.error ?? "تعذّر الانضمام للغرفة.";
      }

      // Attach live onSnapshot listener & confirm initial room snapshot BEFORE announcing join success
      const subRes = await connectRoomListener(
        res.room.code,
        res.room.mode,
        (updated) => applyIncomingRoomSnapshotRef.current(updated)
      );
      if (!subRes.ok) {
        return subRes.error;
      }

      if (activeRoomSubRef.current) {
        activeRoomSubRef.current.unsubscribe();
      }
      activeRoomSubRef.current = {
        code: subRes.room.code,
        mode: subRes.room.mode,
        unsubscribe: subRes.unsubscribe,
      };

      const liveRoom = subRes.room;
      setRoom(liveRoom);
      setBalance(liveRoom.sharedBalance);
      setCupsServed(liveRoom.cupsServed);
      setLemonPileCount(liveRoom.lemonPileCount);
      setOwnedUpgrades(liveRoom.ownedUpgrades);
      setPurchasedGear(liveRoom.purchasedGear);
      setKioskLevel(liveRoom.kioskLevel);
      setActiveBranchId(liveRoom.activeBranchId);
      setTimeOfDay(liveRoom.timeOfDay);
      setAddonStock(liveRoom.addonStock);
      setReputation(liveRoom.reputation);
      setShiftNumber(liveRoom.shiftNumber);
      setShiftQuests(liveRoom.shiftQuests);
      setRushHour(liveRoom.rushHour);
      setOwnedKioskSkins(liveRoom.ownedKioskSkins);
      setActiveKioskSkin(liveRoom.activeKioskSkin);
      setBranches(liveRoom.branches);
      if (liveRoom.stations) {
        Object.values(liveRoom.stations).forEach((st) => applyIncomingStation(st));
      }
      pushToast(`👥 انضممت إلى الغرفة #${liveRoom.code}`, "info");
      return null;
    },
    [getPlayerId, playerName, pushToast, applyIncomingStation]
  );

  const handleLeaveRoom = useCallback(async () => {
    if (!room) return;
    voluntaryLeaveRef.current = true;
    if (activeRoomSubRef.current) {
      activeRoomSubRef.current.unsubscribe();
      activeRoomSubRef.current = null;
    }
    stopLocalMicStream();
    await leaveRoom(room.code, getPlayerId(), room.mode);
    setRoom(null);
    pushToast("غادرت الغرفة الجماعية", "info");
  }, [room, getPlayerId, pushToast, stopLocalMicStream]);

  const handleKickPlayer = useCallback(
    async (targetPlayerId: string) => {
      const currentRoom = roomRef.current;
      const myId = getPlayerId();
      if (!currentRoom || currentRoom.hostId !== myId || targetPlayerId === myId) {
        return;
      }
      const targetName =
        currentRoom.players.find((p) => p.id === targetPlayerId)?.name ?? "اللاعب";
      const ok = await kickPlayerFromRoom(
        currentRoom.code,
        currentRoom.mode,
        myId,
        targetPlayerId
      );
      if (ok) {
        playGameSound("angry", muted);
        pushToast(`🚫 تم طرد ${targetName} من الغرفة`, "warn");
      }
    },
    [getPlayerId, muted, pushToast]
  );

  const handleToggleMicMute = useCallback(() => {
    void voiceManagerRef.current?.resumeAudio().then((ok) => {
      if (ok) setAudioBlocked(false);
    });
    if (
      voiceStatus === "denied" ||
      voiceStatus === "unavailable" ||
      voiceStatus === "idle" ||
      !localStreamRef.current
    ) {
      if (voiceManagerRef.current) {
        setMicMuted(false);
        void voiceManagerRef.current.start();
        return;
      }
      setRoomModalOpen(true);
      return;
    }
    setMicMuted((prev) => {
      const next = !prev;
      pushToast(next ? "🔇 تم كتم الميكروفون" : "🎙️ الميكروفون مفتوح", "info");
      return next;
    });
  }, [voiceStatus, pushToast]);

  const handleRetryMic = useCallback(() => {
    void voiceManagerRef.current?.resumeAudio().then((ok) => {
      if (ok) setAudioBlocked(false);
    });
    void voiceManagerRef.current?.start();
  }, []);

  const handleToggleLoopbackTest = useCallback(() => {
    setLoopbackTest((prev) => {
      const next = !prev;
      voiceManagerRef.current?.setLoopbackTest(next);
      return next;
    });
  }, []);

  // Start a brand-new 100,000-lemon round from the End Screen
  const handleStartNewRound = useCallback(() => {
    setLemonPileCount(INITIAL_LEMON_PILE);
    setRoundEnded(false);
    setEndModalOpen(false);
    setRoundSummary(null);
    roundStartedAtRef.current = Date.now();
    setHeldItem({ type: "none", count: 0 });
    setDroppedItems([]);
    for (const s of SEATING_SLOTS) {
      seatOccupancyRef.current[s.seatId] = null;
    }
    setCustomers(INITIAL_CUSTOMERS);
    syncIfInRoom({ lemonPileCount: INITIAL_LEMON_PILE });
    pushToast("🍋 بدأت جولة جديدة بـ 100,000 ليمونة!", "gold");
  }, [pushToast, syncIfInRoom]);

  const aimedCustomer = useMemo(() => {
    if (aimHit?.station !== "customer" || !aimHit.customerId) return null;
    return customers.find((c) => c.id === aimHit.customerId) ?? null;
  }, [aimHit, customers]);

  const handleSeatSound = useCallback((kind: "seat_sit" | "seat_stand") => {
    playGameSound(kind, mutedRef.current);
  }, []);

  const handleToggleSfxMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      writeSfxMuted(next);
      return next;
    });
  }, []);

  const displayRushCountdown = rushHour.phase === "idle" ? 0 : rushCountdownSec;

  const uiModalOpen =
    shopOpen || workshopOpen || roomModalOpen || endModalOpen || portraitBlocked;

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-sky-400">
      <GameScene
        lemonPileCount={lemonPileCount}
        pickBurstNonce={pickBurstNonce}
        pickBurstCount={pickBurstCount}
        prep={prep}
        stations={stations}
        stationsRef={stationsRef}
        maxPitcherMl={maxPitcherMl}
        kioskLevel={kioskLevel}
        activeKioskSkin={activeKioskSkin}
        ownedUpgrades={ownedUpgrades}
        purchasedGear={purchasedGear}
        equippedGearId={equippedGearId}
        addonStock={addonStock}
        tableLightingOwned={tableLightingOwned}
        seatingLevel={seatingLevel}
        timeOfDay={timeOfDay}
        branches={branches}
        customers={customers}
        droppedItems={droppedItems}
        heldItem={heldItem}
        activeTool={activeTool}
        pickAnimNonce={pickAnimNonce}
        moveSpeed={moveSpeed}
        dropKeyCode={dropKeyCode}
        aimHit={aimHit}
        uiModalOpen={uiModalOpen}
        chopAnimNonce={chopAnimNonce}
        squeezeAnimNonce={squeezeAnimNonce}
        pourAnimNonce={pourAnimNonce}
        servedNonce={servedNonce}
        mobileInputRef={mobileInputRef}
        dropPosRef={dropPosRef}
        placementPreviewRef={placementPreviewRef}
        placementRotationRef={placementRotationRef}
        playerPoseRef={playerPoseRef}
        roomPlayers={room?.players ?? []}
        localPlayerId={localPlayerId}
        nearbyVoicePeers={nearbyVoicePeers}
        remotePresenceRef={remotePresenceRef}
        seatOccupancyRef={seatOccupancyRef}
        onAimChange={setAimHit}
        onTriggerInteract={handleTriggerInteract}
        onTriggerDrop={handleTriggerDrop}
        onRotatePlacement={handleRotatePlacement}
        onCustomerArrived={handleCustomerArrived}
        onCustomerFinished={handleCustomerFinished}
        onSeatSound={handleSeatSound}
      />

      <GameHUD
        balance={balance}
        cupsServed={cupsServed}
        lemonPileCount={lemonPileCount}
        pitcherJuiceMl={prep.pitcherJuiceMl}
        maxPitcherMl={maxPitcherMl}
        kioskLevel={kioskLevel}
        activeBranchId={activeBranchId}
        branches={branches}
        timeOfDay={timeOfDay}
        reputation={reputation}
        shiftNumber={shiftNumber}
        shiftQuests={shiftQuests}
        rushHour={rushHour}
        rushCountdownSec={displayRushCountdown}
        activeCustomersCount={customers.filter((c) => c.status === "waiting").length}
        maxActiveCustomers={maxQueueSize}
        cupSellPrice={effectiveCupSellPrice}
        openBranchesCount={openBranchesCount}
        heldItem={heldItem}
        addonStock={addonStock}
        aimedCustomer={aimedCustomer}
        equippedGearId={equippedGearId}
        carryLimit={carryLimit}
        interactTarget={interactTarget}
        uiModalOpen={uiModalOpen}
        room={room}
        localPlayerId={localPlayerId}
        muted={muted}
        micMuted={micMuted}
        localSpeaking={localSpeaking}
        audioBlocked={audioBlocked}
        voiceStatus={voiceStatus}
        nearbyVoicePeers={nearbyVoicePeers}
        showMobileControls={showMobileControls}
        moveIconScale={moveIconScale}
        pickIconScale={pickIconScale}
        dropKeyCode={dropKeyCode}
        roundEnded={roundEnded}
        toasts={toasts}
        mobileInputRef={mobileInputRef}
        onSelectBranch={handleSelectBranch}
        onUnlockBranch={handleUnlockBranch}
        onToggleCupAddon={handleToggleCupAddon}
        onMoveIconScaleChange={handleMoveIconScaleChange}
        onPickIconScaleChange={handlePickIconScaleChange}
        onDropKeyCodeChange={handleDropKeyCodeChange}
        onResetDropKeyCode={handleResetDropKeyCode}
        onKickPlayer={(targetId) => {
          void handleKickPlayer(targetId);
        }}
        onOpenShop={() => {
          setRoomModalOpen(false);
          setWorkshopOpen(false);
          setShopOpen(true);
        }}
        onOpenWorkshop={() => {
          setRoomModalOpen(false);
          setShopOpen(false);
          setWorkshopOpen(true);
        }}
        onOpenRoom={() => {
          setShopOpen(false);
          setWorkshopOpen(false);
          setRoomModalOpen(true);
        }}
        onOpenRoundEnd={() => setEndModalOpen(true)}
        onToggleMute={handleToggleSfxMute}
        onToggleMicMute={handleToggleMicMute}
        onResumeVoiceAudio={() => {
          void handleResumeVoiceAudio();
        }}
        onToggleMobileControls={() => setShowMobileControls((v) => !v)}
        onTriggerInteract={handleTriggerInteract}
        onTriggerDrop={handleTriggerDrop}
        onRotatePlacement={handleRotatePlacement}
      />

      <ShopModal
        open={shopOpen}
        balance={balance}
        cupSellPrice={effectiveCupSellPrice}
        ownedUpgrades={ownedUpgrades}
        kioskLevel={kioskLevel}
        ownedKioskSkins={ownedKioskSkins}
        activeKioskSkin={activeKioskSkin}
        activeBranchId={activeBranchId}
        branches={branches}
        addonStock={addonStock}
        roomCode={room?.code ?? null}
        onSelectBranch={handleSelectBranch}
        onBuyItem={handleBuyItem}
        onRefillAddon={handleRefillAddon}
        onUpgradeKiosk={handleUpgradeKiosk}
        onBuyKioskSkin={handleBuyKioskSkin}
        onSelectKioskSkin={handleSelectKioskSkin}
        onUnlockBranch={handleUnlockBranch}
        onUpgradeBranch={handleUpgradeBranch}
        onResetSave={handleResetSave}
        onOpenWorkshop={() => {
          setShopOpen(false);
          setWorkshopOpen(true);
        }}
        onClose={() => setShopOpen(false)}
      />

      <WorkshopModal
        open={workshopOpen}
        balance={balance}
        ownedUpgrades={ownedUpgrades}
        purchasedGear={purchasedGear}
        kioskLevel={kioskLevel}
        onBuyItem={handleBuyItem}
        onClose={() => setWorkshopOpen(false)}
      />

      <RoomModal
        open={roomModalOpen}
        room={room}
        localPlayerId={localPlayerId}
        playerName={playerName}
        micMuted={micMuted}
        localSpeaking={localSpeaking}
        localAudioLevel={localAudioLevel}
        audioBlocked={audioBlocked}
        voiceStatus={voiceStatus}
        proximityRange={proximityRange}
        loopbackTest={loopbackTest}
        nearbyVoicePeers={nearbyVoicePeers}
        exitNotice={roomExitNotice}
        onDismissExitNotice={() => setRoomExitNotice(null)}
        onPlayerNameChange={setPlayerName}
        onToggleMicMute={handleToggleMicMute}
        onRetryMic={handleRetryMic}
        onResumeAudio={() => {
          void handleResumeVoiceAudio();
        }}
        onProximityRangeChange={setProximityRange}
        onToggleLoopbackTest={handleToggleLoopbackTest}
        onCreateRoom={handleCreateRoom}
        onJoinRoom={handleJoinRoom}
        onLeaveRoom={handleLeaveRoom}
        onKickPlayer={handleKickPlayer}
        onClose={() => setRoomModalOpen(false)}
      />

      <RoundEndModal
        open={endModalOpen}
        summary={roundSummary}
        onStartNewRound={handleStartNewRound}
        onClosePreview={() => setEndModalOpen(false)}
      />

      <MobileLandscapeGuard onBlockedChange={setPortraitBlocked} />
    </main>
  );
}
