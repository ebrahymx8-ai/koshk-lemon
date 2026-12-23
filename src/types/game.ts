export type ShopCategory =
  | "gathering"
  | "prep"
  | "addons"
  | "marketing";

export type ShopItemId =
  // Gathering tools
  | "scoop"
  | "medium_basket"
  | "transport_cart"
  | "double_scoop"
  // Prep equipment & Paid Juicer Tiers (all start owned: false)
  | "cutting_board"
  | "fast_knives"
  | "hand_juicer"
  | "lever_press"
  | "chopping_lever"
  | "twin_press"
  | "manual_juicer"
  | "electric_juicer"
  | "ice_mint_blender"
  | "auto_cup_dispenser"
  // Capacity & Distribution Accessories (all start owned: false)
  | "lemonade_pail"
  | "barrel_cart"
  | "gravity_pipe"
  // Paid Kiosk Table Lighting & Customer Seating (all start owned: false)
  | "table_lighting"
  | "seating_basic"
  | "seating_deluxe"
  // Juice add-ons
  | "addon_ice"
  | "addon_mint"
  | "addon_honey"
  | "addon_luxury_bottles"
  // Marketing & Reputation
  | "neon_sign"
  | "loudspeaker"
  | "promo_campaign"
  | "vip_billboard"
  | "influencer_ads";

export type KioskSkinId =
  | "classic"
  | "royal_saudi"
  | "coastal_jeddah"
  | "desert_sunset"
  | "neon_boulevard";

export interface KioskSkinDefinition {
  id: KioskSkinId;
  name: string;
  description: string;
  price: number;
  icon: string;
  stripePrimary: string;
  stripeSecondary: string;
  counterColor: string;
  pillarColor: string;
  signColor: string;
  signEmissive: string;
}

export type ShiftQuestKind = "clean_sales" | "addon_sales" | "vip_serve";

export interface ShiftQuestState {
  id: string;
  kind: ShiftQuestKind;
  title: string;
  progress: number;
  target: number;
  reward: number;
  completed: boolean;
  rewardClaimed: boolean;
}

export type RushHourPhase = "idle" | "warning" | "active";

export interface RushHourState {
  phase: RushHourPhase;
  priceMultiplier: number; // 1 | 1.5 | 2
  endsAt: number; // epoch ms when current warning/active phase ends
}

export interface ShopItem {
  id: ShopItemId;
  category: ShopCategory;
  name: string;
  description: string;
  price: number;
  icon: string;
  accent: string;
  effectLabel: string;
}

export type BranchId =
  | "al_awali"
  | "al_aziziyah"
  | "batha_quraish"
  | "jeddah_obhur"
  | "jeddah_tahlia"
  | "taif_shafa"
  | "madinah_central"
  | "madinah_awali"
  | "yanbu_royal"
  | "riyadh_olaya"
  | "riyadh_boulevard"
  | "dammam_waterfront"
  | "khobar_corniche"
  | "ahsa_hofuf"
  | "abha_soudah"
  | "khamis_waha"
  | "baha_raghadan"
  | "tabuk_murooj"
  | "hail_muntazah"
  | "qassim_buraidah";

export type DayPhase = "day" | "sunset" | "night";

export interface BranchDefinition {
  id: BranchId;
  name: string;
  tierLabel: string;
  description: string;
  priceMultiplier: number;
  customerRate: number;
  maxQueueSize: number;
  maxActiveCustomers: number;
  openCost: number;
  baseUpgradeCost: number;
  workerCost: number;
  baseIncomePerTick: number;
  icon: string;
  accent: string;
  worldPosition: [number, number, number];
  rotationY: number;
}

export interface BranchRuntimeState {
  unlocked: boolean;
  level: number; // 1..5 when unlocked
  hasWorker: boolean;
}

export type BranchesMap = Record<BranchId, BranchRuntimeState>;

export interface KioskLevelDefinition {
  level: number;
  name: string;
  description: string;
  cost: number;
  priceBonus: number;
  pitcherBonusMl: number;
  carryBonus: number;
  patienceBonusSec: number;
  effectLabel: string;
}

export type HeldItemType = "none" | "whole_lemon" | "cut_lemon" | "lemonade_cup";

export type JuiceAddonId = "ice" | "mint" | "extra_sugar" | "lemon_slice";

export type AddonStockMap = Record<JuiceAddonId, number>;

export interface JuiceAddonDefinition {
  id: JuiceAddonId;
  name: string;
  icon: string;
  keyHint: string;
  refillCost: number;
  refillAmount: number;
  orderPriceBonus: number;
  accent: string;
}

export interface HeldItem {
  type: HeldItemType;
  count: number;
  addons?: JuiceAddonId[];
}

export interface DroppedItem {
  id: string;
  itemType: Exclude<HeldItemType, "none">;
  count: number;
  position: [number, number, number];
  droppedAt: number;
}

export type StationId =
  | "lemon_pile"
  | "cutting_board"
  | "juicer"
  | "cups_station"
  | "addons_station"
  | "customer"
  | "shop_corner"
  | "gear_table"
  | "gear_table_item"
  | "dropped_item";

export interface PurchasedGearState {
  itemId: ShopItemId;
  owned: boolean;
  placedOnTable: boolean;
  placed: boolean;
  location: "table" | "world" | "held";
  position?: [number, number, number];
  rotation?: number;
  heldByPlayerId: string | null;
  slotIndex: number;
}

export type PurchasedGearMap = Partial<Record<ShopItemId, PurchasedGearState>>;

export interface InteractTarget {
  station: StationId;
  label: string;
  sublabel?: string;
  canInteract: boolean;
  customerId?: string;
  droppedItemId?: string;
  gearItemId?: ShopItemId;
  addonId?: JuiceAddonId;
}

export interface PrepStationState {
  boardWholeLemons: number;
  boardChopProgress: number;
  boardCutHalves: number;
  pitcherJuiceMl: number;
  readyCupsOnCounter: number;
}

export type SyncedStationType = "cutter" | "juicer";
export type SyncedStationStatus = "idle" | "processing" | "ready";
export type SyncedStationOutput = "none" | "cut_lemon" | "juice_cup";

export interface SyncedStationState {
  stationId: string;
  type: SyncedStationType;
  hasLemon: boolean;
  inputCount: number;
  chopSteps: number;
  juiceMl: number;
  progress: number; // 0..1
  status: SyncedStationStatus;
  outputItem: SyncedStationOutput;
  outputCount: number;
  actionNonce: number;
  updatedByPlayerId: string;
  updatedAt: number;
}

export type SyncedStationsMap = Record<string, SyncedStationState>;

export interface RoomPlayer {
  id: string;
  name: string;
  color: string;
  joinedAt: number;
  position?: [number, number, number];
  rotationY?: number;
  micMuted?: boolean;
  lastSeen: number;
  online: boolean;
  kicked?: boolean;
}

export type VoiceStatus =
  | "idle"
  | "connecting"
  | "active"
  | "denied"
  | "unavailable";

export interface NearbyVoicePeer {
  playerId: string;
  name: string;
  color: string;
  distance: number;
  gain: number; // 0..1
  inRange: boolean;
  audible: boolean;
  micMuted: boolean;
  micStatus: VoiceStatus;
  speaking: boolean;
  audioLevel: number; // 0..100 live VAD meter
  connected: boolean;
  connectionState: RTCPeerConnectionState;
  audioBlocked: boolean;
}

export interface VoiceSignalMessage {
  id: string;
  pairId: string;
  channelKey: string;
  from: string;
  to: string;
  kind: "offer" | "answer" | "ice" | "hangup";
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
  createdAt: number;
}

export interface RoomState {
  code: string;
  mode: "firebase" | "local";
  hostId: string;
  closed?: boolean;
  closedReason?: string;
  kickedPlayerIds?: string[];
  processedTxIds?: string[];
  activeBranchId: BranchId;
  unlockedBranches?: BranchId[];
  timeOfDay: DayPhase;
  reputation: number; // 1.0..5.0
  shiftNumber: number;
  shiftQuests: ShiftQuestState[];
  rushHour: RushHourState;
  ownedKioskSkins: KioskSkinId[];
  activeKioskSkin: KioskSkinId;
  tableLightingOwned: boolean;
  seatingOwned: boolean;
  seatingLevel: number;
  addonStock: AddonStockMap;
  sharedBalance: number;
  cupsServed: number;
  lemonPileCount: number;
  ownedUpgrades: ShopItemId[];
  purchasedGear: PurchasedGearMap;
  kioskLevel: number;
  branches: BranchesMap;
  stations?: SyncedStationsMap;
  players: RoomPlayer[];
  updatedAt: number;
}

export interface TouchScaleSettings {
  moveIconScale: number;
  pickIconScale: number;
}

export interface RoundSummary {
  finalBalance: number;
  cupsServed: number;
  openBranchesCount: number;
  kioskLevel: number;
  durationSec: number;
  completedAt: number;
}

export interface LocalSaveSnapshot {
  balance: number;
  cupsServed: number;
  lemonPileCount: number;
  ownedUpgrades: ShopItemId[];
  purchasedGear?: PurchasedGearMap;
  kioskLevel: number;
  activeBranchId: BranchId;
  unlockedBranches?: BranchId[];
  branches: BranchesMap;
  tableLightingOwned?: boolean;
  seatingOwned?: boolean;
  seatingLevel?: number;
  addonStock?: AddonStockMap;
  timeOfDay?: DayPhase;
  reputation?: number;
  shiftNumber?: number;
  shiftQuests?: ShiftQuestState[];
  ownedKioskSkins?: KioskSkinId[];
  activeKioskSkin?: KioskSkinId;
  roundStartedAt?: number;
  lastRoundSummary?: RoundSummary | null;
}

export interface FloatingToast {
  id: number;
  text: string;
  tone: "gold" | "lemon" | "info" | "warn";
}

export interface CustomerSeatState {
  seatId: string;
  position: [number, number, number];
  rotation: number;
  occupiedByCustomerId: string | null;
}

export interface CustomerOrderInfo {
  id: string;
  name: string;
  shirtColor: string;
  slotIndex: number;
  seatId?: string | null;
  seatIndex?: number | null;
  seated?: boolean;
  requestedAddons: JuiceAddonId[];
  isVip?: boolean;
  drinkDurationSec?: number;
  patience: number; // 0..100
  maxPatienceSec: number;
  arrived: boolean;
  status: "waiting" | "leaving_angry" | "drinking_at_seat" | "leaving_happy";
  tipBonus: number;
}

export interface MobileInputState {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  lookDeltaX: number;
  lookDeltaY: number;
}
