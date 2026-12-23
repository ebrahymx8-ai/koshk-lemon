"use client";

import { Canvas } from "@react-three/fiber";
import { CartoonEnvironment } from "@/components/game/world/CartoonEnvironment";
import { LemonadeKiosk } from "@/components/game/world/LemonadeKiosk";
import { LemonCarrierWorker } from "@/components/game/world/LemonCarrierWorker";
import { ShopBarnWarehouse } from "@/components/game/world/ShopBarnWarehouse";
import { GearTable } from "@/components/game/world/GearTable";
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
  BranchesMap,
  CarrierWorkerSyncPayload,
  CustomerOrderInfo,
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
        {/* High-saturation sunny cartoon sky */}
        <color attach="background" args={["#52c8ff"]} />
        <fog attach="fog" args={["#7ed8ff", 78, 185]} />

        {/* Bright sunny cartoon lighting */}
        <hemisphereLight args={["#ffffff", "#4ade80", 1.05]} />
        <directionalLight
          position={[32, 46, 28]}
          intensity={1.75}
          color="#fffbeb"
          castShadow
          shadow-mapSize-width={1024}
          shadow-mapSize-height={1024}
          shadow-camera-left={-36}
          shadow-camera-right={36}
          shadow-camera-top={36}
          shadow-camera-bottom={-36}
          shadow-camera-near={4}
          shadow-camera-far={130}
        />
        <directionalLight position={[-24, 18, -20]} intensity={0.45} color="#bae6fd" />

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

        {/* Kiosk Gear Table right beside the kiosk displaying all purchased items for Pick Up & Place */}
        <GearTable
          purchasedGear={purchasedGear}
          highlightedTable={aimHit?.station === "gear_table"}
          highlightedItemId={
            aimHit?.station === "gear_table_item" ? (aimHit.gearItemId ?? null) : null
          }
        />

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
