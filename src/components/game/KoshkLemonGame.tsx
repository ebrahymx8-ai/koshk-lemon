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
  doAddonsMatchOrder,
  getAddonsOrderBonusPrice,
  getAvailableSeatCount,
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
  getMaxPitcherJuiceMl,
  getPlayerMoveSpeed,
  getSeatingLevel,
  getShopItem,
  normalizeAddonList,
} from "@/lib/shopCatalog";
import {
  HEARTBEAT_INTERVAL_MS,
  applyRoomEconomyTransaction,
  clampIconScale,
  clearLocalSave,
  connectRoomListener,
  createLocalPlayerId,
  createRoom,
  joinRoom,
  kickPlayerFromRoom,
  leaveRoom,
  normalizePurchasedGear,
  normalizeRoomCode,
  pruneStalePlayers,
  readLocalSave,
  readTouchScaleSettings,
  sendPlayerHeartbeat,
  signalImmediateExit,
  subscribeCarrierWorkerState,
  subscribeRoomPresence,
  subscribeToRoom,
  syncRoomProgress,
  updateCarrierWorkerState,
  updatePlayerPresence,
  writeLocalSave,
  writeTouchScaleSettings,
  type EconomyTransactionInput,
  type PlayerPresencePayload,
} from "@/lib/roomService";
import {
  DEFAULT_PROXIMITY_DISTANCE,
  ProximityVoiceManager,
  computeDistance3D,
  computeProximityGain,
} from "@/lib/proximityVoice";
import { PLAYER_SPAWN } from "@/lib/worldLayout";
import { playGameSound } from "@/lib/sound";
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
  CarrierWorkerSyncPayload,
  CustomerOrderInfo,
  DayPhase,
  DroppedItem,
  FloatingToast,
  HeldItem,
  InteractTarget,
  JuiceAddonId,
  MobileInputState,
  NearbyVoicePeer,
  PrepStationState,
  PurchasedGearMap,
  RoomState,
  RoundSummary,
  ShopItemId,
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

export function KoshkLemonGame() {
  // Economy & progression (starts at 0 SAR with manual tools only; saved locally once played)
  const [balance, setBalance] = useState<number>(0);
  const [cupsServed, setCupsServed] = useState<number>(0);
  const [lemonPileCount, setLemonPileCount] = useState<number>(INITIAL_LEMON_PILE);
  const [ownedUpgrades, setOwnedUpgrades] = useState<ShopItemId[]>([]);
  const [purchasedGear, setPurchasedGear] = useState<PurchasedGearMap>({});
  const [kioskLevel, setKioskLevel] = useState<number>(1);
  const [carrierEnabled, setCarrierEnabled] = useState<boolean>(false);
  const [timeOfDay, setTimeOfDay] = useState<DayPhase>("day");
  const [activeBranchId, setActiveBranchId] = useState<BranchId>(
    DEFAULT_ACTIVE_BRANCH_ID
  );
  const [branches, setBranches] = useState<BranchesMap>(() => createInitialBranches());
  const [addonStock, setAddonStock] = useState<AddonStockMap>(() =>
    createInitialAddonStock()
  );
  const hydratedRef = useRef<boolean>(false);

  // Persisted mobile touch icon scale settings (0.75..1.5)
  const [moveIconScale, setMoveIconScale] = useState<number>(1);
  const [pickIconScale, setPickIconScale] = useState<number>(1);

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
  const customersRef = useRef<CustomerOrderInfo[]>(customers);
  const lemonPileRef = useRef<number>(lemonPileCount);
  const addonStockRef = useRef<AddonStockMap>(addonStock);
  const carrierSyncRef = useRef<CarrierWorkerSyncPayload>({
    enabled: false,
    phase: "idle",
    position: [-1.45, 0, -0.22],
    rotationY: 0,
    carryingCount: 0,
    pickNonce: 0,
    updatedAt: 0,
  });

  const [micMuted, setMicMuted] = useState<boolean>(false);
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus>("idle");
  const [localSpeaking, setLocalSpeaking] = useState<boolean>(false);
  const [audioBlocked, setAudioBlocked] = useState<boolean>(false);
  const [proximityRange, setProximityRange] = useState<number>(
    DEFAULT_PROXIMITY_DISTANCE
  );
  const [loopbackTest, setLoopbackTest] = useState<boolean>(false);
  const [nearbyVoicePeers, setNearbyVoicePeers] = useState<NearbyVoicePeer[]>([]);
  const voiceManagerRef = useRef<ProximityVoiceManager | null>(null);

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
      const saved = readLocalSave();
      if (saved) {
        setBalance(saved.balance);
        setCupsServed(saved.cupsServed);
        setLemonPileCount(saved.lemonPileCount);
        setOwnedUpgrades(saved.ownedUpgrades);
        setPurchasedGear(
          normalizePurchasedGear(saved.ownedUpgrades, saved.purchasedGear)
        );
        if (saved.ownedUpgrades.includes("worker_gatherer")) {
          setCarrierEnabled(true);
        }
        setKioskLevel(saved.kioskLevel);
        setActiveBranchId(saved.activeBranchId);
        if (saved.timeOfDay) {
          setTimeOfDay(saved.timeOfDay);
        }
        if (saved.addonStock) {
          setAddonStock(saved.addonStock);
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
      branches,
      tableLightingOwned: ownedUpgrades.includes("table_lighting"),
      seatingOwned: getSeatingLevel(ownedUpgrades) > 0,
      seatingLevel: getSeatingLevel(ownedUpgrades),
      addonStock,
      timeOfDay,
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
    roundSummary,
  ]);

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
    customersRef.current = customers;
  }, [customers]);

  useEffect(() => {
    lemonPileRef.current = lemonPileCount;
  }, [lemonPileCount]);

  useEffect(() => {
    addonStockRef.current = addonStock;
  }, [addonStock]);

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

  const forceExitRoom = useCallback(
    (notice: RoomExitNotice) => {
      if (!roomRef.current) return;
      if (activeRoomSubRef.current) {
        activeRoomSubRef.current.unsubscribe();
        activeRoomSubRef.current = null;
      }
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
    [muted, pushToast]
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
      setCarrierEnabled(Boolean(updated.carrierEnabled));
      setTimeOfDay(updated.timeOfDay);
      setAddonStock(updated.addonStock);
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
      onStatusChange: (nextStatus) => {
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
      setAudioBlocked(false);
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
        syncMeta.equippedGearId
      ).finally(() => {
        inFlight = false;
        if (queuedSend) {
          queuedSend = false;
          sendIfNeeded(false);
        }
      });
    };

    sendIfNeeded(true);
    const timer = window.setInterval(() => sendIfNeeded(false), 75);
    return () => window.clearInterval(timer);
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
          audioBlocked: false,
        };

        peers.push({
          playerId: p.id,
          name: p.name,
          color: p.color,
          distance,
          gain: effectiveGain,
          inRange,
          audible: inRange && effectiveGain > 0.02,
          micMuted: peerMuted,
          speaking: !peerMuted && diag.speaking,
          connected: diag.connected,
          connectionState: diag.connectionState,
          audioBlocked: diag.audioBlocked,
        });
      }

      setLocalSpeaking(manager?.isLocalSpeaking() ?? false);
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
          | "carrierEnabled"
          | "timeOfDay"
          | "addonStock"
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
  const patienceBonusSec = useMemo(
    () => getCustomerPatienceBonusSec(ownedUpgrades, kioskLevel),
    [ownedUpgrades, kioskLevel]
  );
  const customerSpawnMs = useMemo(
    () => getCustomerSpawnIntervalMs(ownedUpgrades, activeBranchId),
    [ownedUpgrades, activeBranchId]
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
  const availableSeatCount = useMemo(
    () => getAvailableSeatCount(seatingLevel),
    [seatingLevel]
  );

  const handleCustomerArrived = useCallback((customerId: string) => {
    setCustomers((prev) =>
      prev.map((c) =>
        c.id === customerId && !c.arrived ? { ...c, arrived: true } : c
      )
    );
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

  // Periodically ensure customers arrive up to the active district's maxActiveCustomers (no mesh overlap + paid patio seating)
  useEffect(() => {
    if (roundEnded) return;
    const interval = window.setInterval(() => {
      setCustomers((prev) => {
        if (prev.length >= maxQueueSize) return prev;

        // If paid customer seating is owned and has free chairs, seat incoming customers after first 2 at counter
        const usedSeats = new Set(
          prev
            .filter((c) => c.seated && typeof c.seatIndex === "number")
            .map((c) => c.seatIndex as number)
        );
        let assignedSeat: number | null = null;
        if (availableSeatCount > 0 && prev.length >= 2) {
          for (let s = 0; s < availableSeatCount; s++) {
            if (!usedSeats.has(s)) {
              assignedSeat = s;
              break;
            }
          }
        }

        const usedSlots = new Set(prev.map((c) => c.slotIndex));
        const freeSlot = [1, 2, 0, 3, 5, 6, 4, 7, 8].find((s) => !usedSlots.has(s));
        if (freeSlot === undefined && assignedSeat === null) return prev;

        const seq = customerSeqRef.current++;
        const template = CUSTOMER_PALETTE[seq % CUSTOMER_PALETTE.length];
        const patienceSec = 36 + (seq % 8) + patienceBonusSec;
        const requestedAddons = generateRequestedAddons(seq, addonStockRef.current);
        return [
          ...prev,
          {
            id: `cust-${seq}`,
            name: template.name,
            shirtColor: template.color,
            slotIndex: freeSlot ?? seq % 9,
            seatIndex: assignedSeat,
            seated: assignedSeat !== null,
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
  }, [customerSpawnMs, maxQueueSize, availableSeatCount, patienceBonusSec, roundEnded]);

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

  // Handle angry customer side effects (annoyed sound, toast, and despawn after storm-off)
  const handledAngryIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (roundEnded) return;
    for (const c of customers) {
      if (c.status === "leaving_angry" && !handledAngryIdsRef.current.has(c.id)) {
        handledAngryIdsRef.current.add(c.id);
        playGameSound("angry", muted);
        pushToast("😠 غادر الزبون غاضباً!", "warn");
        window.setTimeout(() => {
          setCustomers((curr) => curr.filter((x) => x.id !== c.id));
          handledAngryIdsRef.current.delete(c.id);
        }, 2200);
      }
    }
  }, [customers, muted, pushToast, roundEnded]);

  // Staff automation (solo or Host ONLY; gatherer is now the slow physical LemonCarrierWorker, NEVER cuts/squeezes/adds money!)
  const isHostOrSolo = !room || room.hostId === localPlayerId;

  // Day -> Sunset -> Night atmospheric cycle (driven by Solo or Room Host and synced across Firestore room)
  useEffect(() => {
    if (roundEnded || !isHostOrSolo) return;
    const order: DayPhase[] = ["day", "sunset", "night"];
    const timer = window.setInterval(() => {
      setTimeOfDay((prev) => {
        const next = order[(order.indexOf(prev) + 1) % order.length];
        syncIfInRoom({ timeOfDay: next });
        pushToast(
          next === "sunset"
            ? "🌇 حلّ وقت العصر — إضاءة دافئة وظلال طويلة"
            : next === "night"
              ? "🌙 حلّ الليل — سماء هادئة وإضاءة مسائية"
              : "☀️ أشرق النهار من جديد!",
          "info"
        );
        return next;
      });
    }, 55000);
    return () => window.clearInterval(timer);
  }, [isHostOrSolo, roundEnded, syncIfInRoom, pushToast]);

  // Sync Lemon Carrier Worker position & phase across online room (pure ref updates; zero setState in useFrame)
  useEffect(() => {
    if (!room?.code || room.closed) return;
    const code = room.code;
    const mode = room.mode;

    if (!isHostOrSolo) {
      return subscribeCarrierWorkerState(code, mode, (payload) => {
        carrierSyncRef.current = payload;
      });
    }

    let lastKey = "";
    const timer = window.setInterval(() => {
      if (roomRef.current?.closed) return;
      const s = carrierSyncRef.current;
      const key = `${s.enabled ? 1 : 0}:${s.phase}:${Math.round(s.position[0] * 10)}:${Math.round(s.position[2] * 10)}:${s.carryingCount}:${s.pickNonce}`;
      if (key === lastKey) return;
      lastKey = key;
      void updateCarrierWorkerState(code, mode, s);
    }, 120);

    return () => window.clearInterval(timer);
  }, [room?.code, room?.mode, room?.closed, isHostOrSolo]);

  // Lemon Carrier Worker callbacks: raw lemon transfer ONLY (strictly NO cutting, NO squeezing, NO balance changes)
  const handleCarrierPickup = useCallback(
    (requestedCount: number): number => {
      if (roundEnded) return 0;
      const currentPile = lemonPileRef.current;
      if (currentPile <= 0) return 0;
      const taken = Math.min(requestedCount, currentPile);
      const nextPile = Math.max(0, currentPile - taken);
      lemonPileRef.current = nextPile;
      setLemonPileCount(nextPile);
      setPickBurstCount(taken);
      setPickBurstNonce((n) => n + 1);
      syncIfInRoom({ lemonPileCount: nextPile });
      return taken;
    },
    [roundEnded, syncIfInRoom]
  );

  const handleCarrierPlace = useCallback(
    (carriedCount: number) => {
      if (carriedCount <= 0 || roundEnded) return;
      // Place raw whole lemons at kiosk cutting board only — never cut, never squeeze, never touch balance
      setPrep((prev) => ({
        ...prev,
        boardWholeLemons: prev.boardWholeLemons + carriedCount,
      }));
      playGameSound("pick", muted);
      pushToast(`🚶 عامل النقل وضع ${carriedCount} ليمونات خام عند الكشك`, "lemon");
    },
    [roundEnded, muted, pushToast]
  );

  const handleToggleCarrier = useCallback(() => {
    setCarrierEnabled((prev) => {
      const next = !prev;
      carrierSyncRef.current.enabled = next;
      syncIfInRoom({ carrierEnabled: next });
      pushToast(
        next
          ? "🚶 تم تشغيل عامل نقل الليمون (نقل خام من الجبل للكشك فقط)"
          : "⏸️ تم إيقاف عامل نقل الليمون",
        "info"
      );
      return next;
    });
  }, [pushToast, syncIfInRoom]);

  useEffect(() => {
    if (roundEnded || !isHostOrSolo) return;
    const hasPrep = ownedUpgrades.includes("worker_prep");
    const hasCashier = ownedUpgrades.includes("worker_cashier");
    const hasManager = ownedUpgrades.includes("worker_manager");
    if (!hasPrep && !hasCashier) return;

    const timer = window.setInterval(() => {
      const currentPile = lemonPileRef.current;

      // 1. Prep worker squeezes real lemons from the mountain into juice
      if (hasPrep && currentPile > 0) {
        const actualUsed = Math.min(currentPile, 1);
        if (actualUsed > 0) {
          const nextPile = Math.max(0, currentPile - actualUsed);
          lemonPileRef.current = nextPile;
          setLemonPileCount(nextPile);
          syncIfInRoom({ lemonPileCount: nextPile });
          const mlAdded = Math.round(
            actualUsed * juicePerLemonMl * (hasManager ? 1.25 : 1)
          );
          setPrep((prev) => ({
            ...prev,
            pitcherJuiceMl: Math.min(maxPitcherMl, prev.pitcherJuiceMl + mlAdded),
          }));
        }
      }

      // 2. Cashier ONLY sells to an actual arrived waiting customer when real juice & requested add-on stock exist!
      if (hasCashier && prepRef.current.pitcherJuiceMl >= CUP_JUICE_COST_ML) {
        const currStock = addonStockRef.current;
        const waitingCustomer = customersRef.current.find(
          (c) =>
            c.status === "waiting" &&
            c.arrived &&
            !servedCustomerIdsRef.current.has(c.id) &&
            c.requestedAddons.every((a) => (currStock[a] ?? 0) >= 1)
        );
        if (waitingCustomer) {
          servedCustomerIdsRef.current.add(waitingCustomer.id);
          const nextStock: AddonStockMap = { ...currStock };
          for (const a of waitingCustomer.requestedAddons) {
            nextStock[a] = Math.max(0, (nextStock[a] ?? 0) - 1);
          }
          addonStockRef.current = nextStock;
          setAddonStock(nextStock);

          const addonsBonus = getAddonsOrderBonusPrice(
            waitingCustomer.requestedAddons,
            activeBranchId
          );
          const earned = Math.round(
            (cupSellPrice + addonsBonus) * (hasManager ? 1.25 : 1)
          );
          const txId = `cashier-sale-${waitingCustomer.id}`;

          setPrep((prev) => ({
            ...prev,
            pitcherJuiceMl: Math.max(0, prev.pitcherJuiceMl - CUP_JUICE_COST_ML),
          }));
          setCustomers((prev) => prev.filter((c) => c.id !== waitingCustomer.id));
          setServedNonce((n) => n + 1);

          if (
            commitEconomyTransaction({
              transactionId: txId,
              balanceDelta: earned,
              cupsServedDelta: 1,
              addonStock: nextStock,
            })
          ) {
            pushToast(`💵 الكاشير سلّم طلباً مطابقاً إلى ${waitingCustomer.name} (+${earned} ريال)`, "gold");
            playGameSound("coin", muted);
          }
        }
      }
    }, 6500);

    return () => window.clearInterval(timer);
  }, [
    isHostOrSolo,
    ownedUpgrades,
    activeBranchId,
    juicePerLemonMl,
    maxPitcherMl,
    cupSellPrice,
    muted,
    pushToast,
    syncIfInRoom,
    commitEconomyTransaction,
    roundEnded,
  ]);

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
      playGameSound("pick", muted);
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
        if (prep.boardWholeLemons > 0) {
          return {
            station: "cutting_board",
            label: `تقطيع الليمون (${prep.boardChopProgress}/${chopsRequired})`,
            sublabel: `يوجد ${prep.boardWholeLemons} ليمونة على اللوح`,
            canInteract: true,
          };
        }
        if (heldItem.type === "whole_lemon" && heldItem.count > 0) {
          return {
            station: "cutting_board",
            label: "وضع الليمون على لوح التقطيع",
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
        if (heldItem.type === "cut_lemon" && heldItem.count > 0) {
          if (prep.pitcherJuiceMl >= maxPitcherMl) {
            return {
              station: "juicer",
              label: "وعاء العصير ممتلئ!",
              sublabel: "صب العصير في الأكواب الجاهزة بجانبك",
              canInteract: false,
            };
          }
          return {
            station: "juicer",
            label: "عصر الليمون في الوعاء",
            sublabel: `+${juicePerLemonMl} مل عصير • الوعاء: ${prep.pitcherJuiceMl}/${maxPitcherMl} مل`,
            canInteract: true,
          };
        }
        return {
          station: "juicer",
          label: `وعاء القياس والعصر (${prep.pitcherJuiceMl}/${maxPitcherMl} مل)`,
          sublabel:
            prep.pitcherJuiceMl >= CUP_JUICE_COST_ML
              ? "العصير جاهز — توجه إلى الأكواب للصب"
              : "قطّع الليمون على اللوح ثم اعصره هنا",
          canInteract: false,
        };
      }

      case "cups_station": {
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
        if (prep.pitcherJuiceMl >= CUP_JUICE_COST_ML) {
          return {
            station: "cups_station",
            label: "صب عصير الليمون في كوب جاهز",
            sublabel: `متبقي بالوعاء ${prep.pitcherJuiceMl} مل • قيمة البيع ${cupSellPrice} ريال`,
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
            label: `تسليم كوب العصير إلى ${custName} (+${cupSellPrice} ريال)`,
            sublabel: isImpatient
              ? "⚠️ الزبون على وشك المغادرة غاضباً — أسرع!"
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
        if (!entry || entry.location !== "table") return null;
        const item = getShopItem(gearId);
        const canPick = heldItem.type === "none" && !equippedGearId;
        return {
          station: "gear_table_item",
          gearItemId: gearId,
          label: `حمل ${item.name} ${item.icon}`,
          sublabel: canPick
            ? "غرض مشترى على طاولة الأغراض — اضغط E للحمل"
            : "أفرغ يدك أولاً قبل حمل غرض آخر من الطاولة",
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
    chopsRequired,
    maxPitcherMl,
    juicePerLemonMl,
    cupSellPrice,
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
      roundEnded ||
      !interactTarget
    ) {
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
        if (prep.boardWholeLemons === 0 && heldItem.type === "whole_lemon") {
          const placed = heldItem.count;
          setHeldItem({ type: "none", count: 0 });
          setPrep((prev) => ({
            ...prev,
            boardWholeLemons: placed,
            boardChopProgress: 0,
          }));
          playGameSound("pick", muted);
          pushToast("تم وضع الليمون على اللوح — اضغط مجدداً للتقطيع!", "info");
          return;
        }

        if (prep.boardWholeLemons > 0) {
          setChopAnimNonce((n) => n + 1);
          playGameSound("chop", muted);
          const nextProgress = prep.boardChopProgress + 1;
          if (nextProgress >= chopsRequired) {
            const cutBatch = prep.boardWholeLemons;
            setPrep((prev) => ({
              ...prev,
              boardWholeLemons: 0,
              boardChopProgress: 0,
            }));
            setHeldItem({ type: "cut_lemon", count: cutBatch });
            pushToast("🔪 تم التقطيع! اعصره الآن في الوعاء", "lemon");
          } else {
            setPrep((prev) => ({
              ...prev,
              boardChopProgress: nextProgress,
            }));
          }
        }
        break;
      }

      case "juicer": {
        if (heldItem.type !== "cut_lemon" || heldItem.count <= 0) return;
        // Batch size strictly follows owned juicer tier (1 by default until upgraded via purchase)
        const batch = Math.min(heldItem.count, juicerBatchSize);
        const addedJuice = batch * juicePerLemonMl;
        const nextJuice = Math.min(maxPitcherMl, prep.pitcherJuiceMl + addedJuice);
        const remainingCut = heldItem.count - batch;
        setPrep((prev) => ({
          ...prev,
          pitcherJuiceMl: nextJuice,
        }));
        setHeldItem(
          remainingCut > 0
            ? { type: "cut_lemon", count: remainingCut }
            : { type: "none", count: 0 }
        );
        setSqueezeAnimNonce((n) => n + 1);
        playGameSound("squeeze", muted);
        pushToast(
          batch > 1
            ? `🫗 كبس ${batch} حبات دفعة واحدة (+${addedJuice} مل عصير)`
            : `🫗 تم العصر (+${addedJuice} مل عصير طازج)`,
          "lemon"
        );
        break;
      }

      case "cups_station": {
        if (prep.pitcherJuiceMl < CUP_JUICE_COST_ML) return;
        setPrep((prev) => ({
          ...prev,
          pitcherJuiceMl: Math.max(0, prev.pitcherJuiceMl - CUP_JUICE_COST_ML),
        }));
        setHeldItem({ type: "lemonade_cup", count: 1, addons: [] });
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
                ? { ...c, patience: Math.max(1, c.patience - 6) }
                : c
            )
          );
          if (validation.missing.length > 0) {
            const missingLabels = validation.missing
              .map((id) => {
                const d = getJuiceAddonDef(id);
                return `${d.icon} ${d.name}`;
              })
              .join(" + ");
            pushToast(`❌ الطلب ناقص! الزبون يطلب: ${missingLabels}`, "warn");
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
        const finalPrice = cupSellPrice + addonsBonus;

        servedCustomerIdsRef.current.add(servedId);
        const txId = `sale-${servedId}-${getPlayerId()}`;

        setHeldItem({ type: "none", count: 0 });
        setServedNonce((n) => n + 1);
        setCustomers((prev) => prev.filter((c) => c.id !== servedId));
        commitEconomyTransaction({
          transactionId: txId,
          balanceDelta: finalPrice,
          cupsServedDelta: 1,
          addonStock: nextStock,
        });

        playGameSound("coin", muted);
        pushToast(`💰 طلب مطابق تماماً! +${finalPrice} ريال`, "gold");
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
        if (!entry || entry.location !== "table") return;
        const myId = getPlayerId();
        const item = getShopItem(gearId);
        const nextGear: PurchasedGearMap = {
          ...purchasedGear,
          [gearId]: {
            ...entry,
            owned: true,
            placedOnTable: false,
            location: "held",
            heldByPlayerId: myId,
          },
        };
        setPurchasedGear(nextGear);
        setPickAnimNonce((n) => n + 1);
        syncIfInRoom({ purchasedGear: nextGear });
        playGameSound("pick", muted);
        pushToast(`${item.icon} حملت ${item.name} في يدك!`, "gold");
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
    activeBranchId,
    cupSellPrice,
    handleToggleCupAddon,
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

      if (itemId === "worker_gatherer") {
        setCarrierEnabled(true);
        syncIfInRoom({ carrierEnabled: true });
      }
      commitEconomyTransaction({
        transactionId: `buy-${itemId}-${Date.now()}`,
        balanceDelta: -item.price,
        ownedUpgrades: nextUpgrades,
        purchasedGear: nextGear,
        addonStock: nextStock,
      });

      playGameSound("buy", muted);
      pushToast(`🎉 تم شراء ${item.name} — ظهر على طاولة الأغراض!`, "gold");
    },
    [
      balance,
      ownedUpgrades,
      purchasedGear,
      muted,
      pushToast,
      syncIfInRoom,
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

  // Select active district branch (updates cup pricing & customer queue rate immediately and syncs to Firestore)
  const handleSelectBranch = useCallback(
    (branchId: BranchId) => {
      const def = getBranchDef(branchId);
      setActiveBranchId(branchId);
      syncIfInRoom({ activeBranchId: branchId });
      playGameSound("pick", muted);
      pushToast(
        `${def.icon} فرع ${def.name} (${def.tierLabel}) — السعر ×${def.priceMultiplier} • الزبائن ×${def.customerRate}`,
        "gold"
      );
    },
    [muted, pushToast, syncIfInRoom]
  );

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
      });

      playGameSound("buy", muted);
      pushToast(`🗺️ تم فتح ${def.name} في الحي!`, "gold");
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

  const handleHireBranchWorker = useCallback(
    (branchId: BranchId) => {
      const def = getBranchDef(branchId);
      const curr = branches[branchId];
      if (!curr.unlocked || curr.hasWorker) return;
      if (balance < def.workerCost) {
        playGameSound("error", muted);
        pushToast(`ينقصك ${def.workerCost - balance} ريال لتعيين عامل`, "warn");
        return;
      }

      const nextBranches: BranchesMap = {
        ...branches,
        [branchId]: { ...curr, hasWorker: true },
      };
      setBranches(nextBranches);
      commitEconomyTransaction({
        transactionId: `branch-worker-${branchId}-${Date.now()}`,
        balanceDelta: -def.workerCost,
        branches: nextBranches,
      });

      playGameSound("buy", muted);
      pushToast(`🧑‍🍳 تم تعيين عامل في ${def.name}!`, "gold");
    },
    [branches, balance, muted, pushToast, commitEconomyTransaction]
  );

  // Reset local progress back to fresh 0 SAR start
  const handleResetSave = useCallback(() => {
    clearLocalSave();
    localProcessedTxRef.current.clear();
    servedCustomerIdsRef.current.clear();
    const freshBranches = createInitialBranches();
    const freshStock = createInitialAddonStock();
    setBalance(0);
    setCupsServed(0);
    setLemonPileCount(INITIAL_LEMON_PILE);
    setOwnedUpgrades([]);
    setPurchasedGear({});
    setAddonStock(freshStock);
    addonStockRef.current = freshStock;
    setKioskLevel(1);
    setCarrierEnabled(false);
    setTimeOfDay("day");
    setActiveBranchId(DEFAULT_ACTIVE_BRANCH_ID);
    setBranches(freshBranches);
    setHeldItem({ type: "none", count: 0 });
    setDroppedItems([]);
    setRoundEnded(false);
    setEndModalOpen(false);
    setRoundSummary(null);
    roundStartedAtRef.current = Date.now();
    setCustomers(INITIAL_CUSTOMERS);
    setPrep({
      boardWholeLemons: 0,
      boardChopProgress: 0,
      boardCutHalves: 0,
      pitcherJuiceMl: 0,
      readyCupsOnCounter: 0,
    });
    syncIfInRoom({
      sharedBalance: 0,
      cupsServed: 0,
      lemonPileCount: INITIAL_LEMON_PILE,
      ownedUpgrades: [],
      purchasedGear: {},
      kioskLevel: 1,
      carrierEnabled: false,
      timeOfDay: "day",
      addonStock: freshStock,
      activeBranchId: DEFAULT_ACTIVE_BRANCH_ID,
      branches: freshBranches,
    });
    pushToast("🔄 تمت إعادة الضبط إلى البداية (0 ريال)", "info");
  }, [pushToast, syncIfInRoom]);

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
      carrierEnabled,
      timeOfDay,
      addonStock,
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
    carrierEnabled,
    timeOfDay,
    addonStock,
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
      setCarrierEnabled(Boolean(liveRoom.carrierEnabled));
      setTimeOfDay(liveRoom.timeOfDay);
      setAddonStock(liveRoom.addonStock);
      setBranches(liveRoom.branches);
      pushToast(`👥 انضممت إلى الغرفة #${liveRoom.code}`, "info");
      return null;
    },
    [getPlayerId, playerName, pushToast]
  );

  const handleLeaveRoom = useCallback(async () => {
    if (!room) return;
    voluntaryLeaveRef.current = true;
    if (activeRoomSubRef.current) {
      activeRoomSubRef.current.unsubscribe();
      activeRoomSubRef.current = null;
    }
    await leaveRoom(room.code, getPlayerId(), room.mode);
    setRoom(null);
    pushToast("غادرت الغرفة الجماعية", "info");
  }, [room, getPlayerId, pushToast]);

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
    if (voiceStatus === "denied" || voiceStatus === "unavailable") {
      if (voiceManagerRef.current) {
        void voiceManagerRef.current.start();
      } else {
        setRoomModalOpen(true);
      }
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
    setCustomers(INITIAL_CUSTOMERS);
    syncIfInRoom({ lemonPileCount: INITIAL_LEMON_PILE });
    pushToast("🍋 بدأت جولة جديدة بـ 100,000 ليمونة!", "gold");
  }, [pushToast, syncIfInRoom]);

  const aimedCustomer = useMemo(() => {
    if (aimHit?.station !== "customer" || !aimHit.customerId) return null;
    return customers.find((c) => c.id === aimHit.customerId) ?? null;
  }, [aimHit, customers]);

  const uiModalOpen =
    shopOpen || workshopOpen || roomModalOpen || endModalOpen || portraitBlocked;

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-sky-400">
      <GameScene
        lemonPileCount={lemonPileCount}
        lemonPileRef={lemonPileRef}
        pickBurstNonce={pickBurstNonce}
        pickBurstCount={pickBurstCount}
        prep={prep}
        maxPitcherMl={maxPitcherMl}
        kioskLevel={kioskLevel}
        ownedUpgrades={ownedUpgrades}
        purchasedGear={purchasedGear}
        equippedGearId={equippedGearId}
        addonStock={addonStock}
        tableLightingOwned={tableLightingOwned}
        seatingLevel={seatingLevel}
        timeOfDay={timeOfDay}
        branches={branches}
        carrierEnabled={carrierEnabled}
        roundEnded={roundEnded}
        carrierIsAuthority={isHostOrSolo}
        carrierSyncRef={carrierSyncRef}
        onCarrierPickup={handleCarrierPickup}
        onCarrierPlace={handleCarrierPlace}
        customers={customers}
        droppedItems={droppedItems}
        heldItem={heldItem}
        activeTool={activeTool}
        pickAnimNonce={pickAnimNonce}
        moveSpeed={moveSpeed}
        aimHit={aimHit}
        uiModalOpen={uiModalOpen}
        chopAnimNonce={chopAnimNonce}
        squeezeAnimNonce={squeezeAnimNonce}
        pourAnimNonce={pourAnimNonce}
        servedNonce={servedNonce}
        mobileInputRef={mobileInputRef}
        dropPosRef={dropPosRef}
        playerPoseRef={playerPoseRef}
        roomPlayers={room?.players ?? []}
        localPlayerId={localPlayerId}
        nearbyVoicePeers={nearbyVoicePeers}
        remotePresenceRef={remotePresenceRef}
        onAimChange={setAimHit}
        onTriggerInteract={handleTriggerInteract}
        onTriggerDrop={handleTriggerDrop}
        onCustomerArrived={handleCustomerArrived}
      />

      <GameHUD
        balance={balance}
        cupsServed={cupsServed}
        lemonPileCount={lemonPileCount}
        pitcherJuiceMl={prep.pitcherJuiceMl}
        maxPitcherMl={maxPitcherMl}
        kioskLevel={kioskLevel}
        activeBranchId={activeBranchId}
        timeOfDay={timeOfDay}
        activeCustomersCount={customers.length}
        maxActiveCustomers={maxQueueSize}
        cupSellPrice={cupSellPrice}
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
        carrierEnabled={carrierEnabled}
        moveIconScale={moveIconScale}
        pickIconScale={pickIconScale}
        roundEnded={roundEnded}
        toasts={toasts}
        mobileInputRef={mobileInputRef}
        onSelectBranch={handleSelectBranch}
        onToggleCarrier={handleToggleCarrier}
        onToggleCupAddon={handleToggleCupAddon}
        onMoveIconScaleChange={handleMoveIconScaleChange}
        onPickIconScaleChange={handlePickIconScaleChange}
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
        onToggleMute={() => setMuted((m) => !m)}
        onToggleMicMute={handleToggleMicMute}
        onResumeVoiceAudio={() => {
          void handleResumeVoiceAudio();
        }}
        onToggleMobileControls={() => setShowMobileControls((v) => !v)}
        onTriggerInteract={handleTriggerInteract}
        onTriggerDrop={handleTriggerDrop}
      />

      <ShopModal
        open={shopOpen}
        balance={balance}
        cupSellPrice={cupSellPrice}
        ownedUpgrades={ownedUpgrades}
        kioskLevel={kioskLevel}
        activeBranchId={activeBranchId}
        branches={branches}
        addonStock={addonStock}
        roomCode={room?.code ?? null}
        onSelectBranch={handleSelectBranch}
        onBuyItem={handleBuyItem}
        onRefillAddon={handleRefillAddon}
        onUpgradeKiosk={handleUpgradeKiosk}
        onUnlockBranch={handleUnlockBranch}
        onUpgradeBranch={handleUpgradeBranch}
        onHireBranchWorker={handleHireBranchWorker}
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
