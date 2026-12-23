"use client";

import { Canvas } from "@react-three/fiber";
import { DayNightAtmosphere } from "@/components/game/world/DayNightAtmosphere";
import { CartoonEnvironment } from "@/components/game/world/CartoonEnvironment";
import { LemonadeKiosk } from "@/components/game/world/LemonadeKiosk";
import { LemonCarrierWorker } from "@/components/game/world/LemonCarrierWorker";
import { ShopBarnWarehouse } from "@/components/game/world/ShopBarnWarehouse";
import { GearTable } from "@/components/game/world/GearTable";
import { AddonsTable } from "@/components/game/world/AddonsTable";
import { CustomerSeatingArea } from "@/components/game/world/CustomerSeatingArea";
import { TrafficAndCustomers } from "@/components/game/world/TrafficAndCustomers";
import { DroppedItems } from "@/components/game/world/DroppedItems";
import { BranchKiosks } from "@/components/game/world/BranchKiosks";
import { RemotePlayers } from "@/components/game/world/RemotePlayers";
import type { PlayerToolKind } from "@/components/game/world/PlayerCharacterModel";
import type { PlayerPresencePayload } from "@/lib/roomService";
import {
  FirstPersonController,
  type LocalPlayerPose,
  type RawAimHit,
} from "@/components/game/world/FirstPersonController";
import type {
  AddonStockMap,
  BranchesMap,
  CarrierWorkerSyncPayload,
  CustomerOrderInfo,
  DayPhase,
  DroppedItem,
  HeldItem,
  MobileInputState,
  NearbyVoicePeer,
  PrepStationState,
  PurchasedGearMap,
  RoomPlayer,
  ShopItemId,
} from "@/types/game";

interface GameSceneProps {
  lemonPileCount: number;
  lemonPileRef: React.MutableRefObject<number>;
  pickBurstNonce: number;
  pickBurstCount: number;
  prep: PrepStationState;
  maxPitcherMl: number;
  kioskLevel: number;
  ownedUpgrades: ShopItemId[];
  purchasedGear: PurchasedGearMap;
  equippedGearId: ShopItemId | null;
  addonStock: AddonStockMap;
  tableLightingOwned: boolean;
  seatingLevel: number;
  timeOfDay: DayPhase;
  branches: BranchesMap;
  carrierEnabled: boolean;
  roundEnded: boolean;
  carrierIsAuthority: boolean;
  carrierSyncRef: React.MutableRefObject<CarrierWorkerSyncPayload>;
  onCarrierPickup: (requestedCount: number) => number;
  onCarrierPlace: (carriedCount: number) => void;
  customers: CustomerOrderInfo[];
  droppedItems: DroppedItem[];
  heldItem: HeldItem;
  activeTool: PlayerToolKind;
  pickAnimNonce: number;
  moveSpeed: number;
  aimHit: RawAimHit | null;
  uiModalOpen: boolean;
  chopAnimNonce: number;
  squeezeAnimNonce: number;
  pourAnimNonce: number;
  servedNonce: number;
  mobileInputRef: React.MutableRefObject<MobileInputState>;
  dropPosRef: React.MutableRefObject<[number, number, number]>;
  playerPoseRef: React.MutableRefObject<LocalPlayerPose>;
  roomPlayers: RoomPlayer[];
  localPlayerId: string;
  nearbyVoicePeers: NearbyVoicePeer[];
  remotePresenceRef: React.MutableRefObject<Map<string, PlayerPresencePayload>>;
  onAimChange: (hit: RawAimHit | null) => void;
  onPointerLockChange?: (locked: boolean) => void;
  onTriggerInteract: () => void;
  onTriggerDrop: () => void;
  onCustomerArrived: (customerId: string) => void;
}

export function GameScene({
  lemonPileCount,
  lemonPileRef,
  pickBurstNonce,
  pickBurstCount,
  prep,
  maxPitcherMl,
  kioskLevel,
  ownedUpgrades,
  purchasedGear,
  equippedGearId,
  addonStock,
  tableLightingOwned,
  seatingLevel,
  timeOfDay,
  branches,
  carrierEnabled,
  roundEnded,
  carrierIsAuthority,
  carrierSyncRef,
  onCarrierPickup,
  onCarrierPlace,
  customers,
  droppedItems,
  heldItem,
  activeTool,
  pickAnimNonce,
  moveSpeed,
  aimHit,
  uiModalOpen,
  chopAnimNonce,
  squeezeAnimNonce,
  pourAnimNonce,
  servedNonce,
  mobileInputRef,
  dropPosRef,
  playerPoseRef,
  roomPlayers,
  localPlayerId,
  nearbyVoicePeers,
  remotePresenceRef,
  onAimChange,
  onPointerLockChange,
  onTriggerInteract,
  onTriggerDrop,
  onCustomerArrived,
}: GameSceneProps) {
  return (
    <div id="koshk-canvas-lock-trigger" className="h-full w-full select-none">
      <Canvas
        shadows
        dpr={[1, 1.5]}
        camera={{ fov: 68, near: 0.1, far: 260, position: [0, 1.68, -0.65] }}
      >
        {/* Dynamic Day / Sunset / Night sky, fog, sun/moon, stars & shadows */}
        <DayNightAtmosphere timeOfDay={timeOfDay} />

        {/* 3D Cartoon World */}
        <CartoonEnvironment />

        {/* Kiosk (Level 1..5), Giant 100K Lemon Mountain, Prep Stations, Shop Corner & Staff */}
        <LemonadeKiosk
          lemonPileCount={lemonPileCount}
          pickBurstNonce={pickBurstNonce}
          pickBurstCount={pickBurstCount}
          prep={prep}
          maxPitcherMl={maxPitcherMl}
          kioskLevel={kioskLevel}
          ownedUpgrades={ownedUpgrades}
          highlightedStation={aimHit?.station ?? null}
          chopAnimNonce={chopAnimNonce}
          squeezeAnimNonce={squeezeAnimNonce}
          pourAnimNonce={pourAnimNonce}
        />

        {/* Slow Animated Lemon Carrier Worker (Mountain <-> Kiosk raw delivery only; no cut/squeeze/money) */}
        <LemonCarrierWorker
          enabled={carrierEnabled}
          roundEnded={roundEnded}
          isAuthority={carrierIsAuthority}
          lemonPileRef={lemonPileRef}
          carrierSyncRef={carrierSyncRef}
          onPickupFromMountain={onCarrierPickup}
          onPlaceAtKiosk={onCarrierPlace}
        />

        {/* Distant Large Wooden Cow-Barn Shop Warehouse with decorative wall racks */}
        <ShopBarnWarehouse highlighted={aimHit?.station === "shop_corner"} />

        {/* Kiosk Gear Table right beside the kiosk displaying all purchased items & paid table lighting */}
        <GearTable
          purchasedGear={purchasedGear}
          tableLightingOwned={tableLightingOwned}
          timeOfDay={timeOfDay}
          highlightedTable={aimHit?.station === "gear_table"}
          highlightedItemId={
            aimHit?.station === "gear_table_item" ? (aimHit.gearItemId ?? null) : null
          }
        />

        {/* Dedicated Juice Add-ons Table right behind the cups station */}
        <AddonsTable
          addonStock={addonStock}
          highlightedAddonId={
            aimHit?.station === "addons_station" ? (aimHit.addonId ?? null) : null
          }
          activeCupAddons={
            heldItem.type === "lemonade_cup" ? (heldItem.addons ?? []) : []
          }
        />

        {/* Paid Customer Patio Seating Area (strictly hidden until purchased) */}
        <CustomerSeatingArea seatingLevel={seatingLevel} timeOfDay={timeOfDay} />

        {/* Unlocked 3D Branch Kiosks along the street & neighborhood */}
        <BranchKiosks branches={branches} />

        {/* Dropped Items on the ground that can be picked up again */}
        <DroppedItems
          items={droppedItems}
          highlightedId={
            aimHit?.station === "dropped_item" ? (aimHit.droppedItemId ?? null) : null
          }
        />

        {/* Cars on Road & Pedestrians / Waiting Customers with Patience & Anger */}
        <TrafficAndCustomers
          customers={customers}
          highlightedCustomerId={
            aimHit?.station === "customer" ? (aimHit.customerId ?? null) : null
          }
          servedNonce={servedNonce}
          onCustomerArrived={onCustomerArrived}
        />

        {/* Remote Room Players (interpolated smoothly from throttled presence) */}
        <RemotePlayers
          players={roomPlayers}
          localPlayerId={localPlayerId}
          purchasedGear={purchasedGear}
          nearbyPeers={nearbyVoicePeers}
          remotePresenceRef={remotePresenceRef}
        />

        {/* First-Person Movement, Look, Crosshair Aiming, Animated Hand Socket & Drop (Q/G) */}
        <FirstPersonController
          uiModalOpen={uiModalOpen}
          customers={customers}
          droppedItems={droppedItems}
          purchasedGear={purchasedGear}
          equippedGearId={equippedGearId}
          heldItem={heldItem}
          activeTool={activeTool}
          pickAnimNonce={pickAnimNonce}
          pourAnimNonce={pourAnimNonce}
          moveSpeed={moveSpeed}
          mobileInputRef={mobileInputRef}
          dropPosRef={dropPosRef}
          playerPoseRef={playerPoseRef}
          onAimChange={onAimChange}
          onPointerLockChange={onPointerLockChange}
          onTriggerInteract={onTriggerInteract}
          onTriggerDrop={onTriggerDrop}
        />
      </Canvas>
    </div>
  );
}
