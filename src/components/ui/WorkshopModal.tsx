"use client";

import { useState } from "react";
import { Canvas } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import {
  WORKSHOP_PARTS,
  getJuicerBatchSize,
  getJuicePerLemonMl,
  getMaxPitcherJuiceMl,
  getShopItem,
} from "@/lib/shopCatalog";
import { GearItemMesh } from "@/components/game/world/GearItemVisuals";
import type { PurchasedGearMap, ShopItemId } from "@/types/game";

interface WorkshopModalProps {
  open: boolean;
  balance: number;
  ownedUpgrades: ShopItemId[];
  purchasedGear: PurchasedGearMap;
  kioskLevel: number;
  onBuyItem: (itemId: ShopItemId) => void;
  onClose: () => void;
}

export function WorkshopModal({
  open,
  balance,
  ownedUpgrades,
  purchasedGear,
  kioskLevel,
  onBuyItem,
  onClose,
}: WorkshopModalProps) {
  const [selectedId, setSelectedId] = useState<ShopItemId>("hand_juicer");
  const [animatePreview, setAnimatePreview] = useState<boolean>(true);

  if (!open) return null;

  const partMeta =
    WORKSHOP_PARTS.find((p) => p.id === selectedId) ?? WORKSHOP_PARTS[0];
  const item = getShopItem(partMeta.id);
  const isOwned = ownedUpgrades.includes(partMeta.id);
  const gearEntry = purchasedGear[partMeta.id];
  const canAfford = !isOwned && balance >= item.price;
  const missing = Math.max(0, item.price - balance);

  // Live stat delta comparison against player's current setup
  const currentMaxMl = getMaxPitcherJuiceMl(ownedUpgrades, kioskLevel);
  const currentBatch = getJuicerBatchSize(ownedUpgrades);
  const currentYieldMl = getJuicePerLemonMl(ownedUpgrades);

  const simulatedOwned = isOwned
    ? ownedUpgrades
    : ([...ownedUpgrades, partMeta.id] as ShopItemId[]);
  const projectedMaxMl = getMaxPitcherJuiceMl(simulatedOwned, kioskLevel);
  const projectedBatch = getJuicerBatchSize(simulatedOwned);
  const projectedYieldMl = getJuicePerLemonMl(simulatedOwned);

  const capDelta = projectedMaxMl - currentMaxMl;
  const batchDelta = projectedBatch - currentBatch;
  const yieldDelta = projectedYieldMl - currentYieldMl;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 backdrop-blur-sm sm:p-4"
      dir="rtl"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border-4 border-amber-400 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 bg-gradient-to-l from-amber-500 to-orange-600 px-5 py-3.5 text-white">
          <div>
            <h2 className="text-lg font-black sm:text-xl">
              🔧 ورشة العصارات والقطع 3D (معاينة حرة)
            </h2>
            <p className="text-xs font-bold text-amber-100">
              اسحب لتدوير المجسم 360° — كل قطعة مقفلة افتراضياً وتظهر على طاولة
              الأغراض فور شرائها
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <div className="rounded-2xl border-2 border-yellow-200 bg-amber-300 px-3.5 py-1 text-center text-slate-950 shadow">
              <div className="text-[10px] font-extrabold">رصيدك الحالي</div>
              <div className="text-base font-black">{balance} ريال</div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق الورشة"
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-white/20 text-lg font-black text-white hover:bg-white/30"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Main Split Body */}
        <div className="grid flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 md:grid-cols-12">
          {/* RIGHT COLUMN (Parts Selector List) */}
          <div className="space-y-3 md:col-span-5">
            <div className="text-xs font-black text-slate-500">
              🍋 فئات العصارات (4 مستويات)
            </div>
            <div className="space-y-1.5">
              {WORKSHOP_PARTS.filter((p) => p.group === "juicer").map((p) => {
                const sItem = getShopItem(p.id);
                const owned = ownedUpgrades.includes(p.id);
                const active = selectedId === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedId(p.id)}
                    className={`flex w-full cursor-pointer items-center justify-between rounded-2xl border-2 px-3 py-2 text-right transition ${
                      active
                        ? "border-amber-500 bg-amber-50 shadow-sm"
                        : "border-slate-200 bg-white hover:border-amber-300"
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="text-xl">{sItem.icon}</span>
                      <div>
                        <div className="text-xs font-black text-slate-900">
                          {sItem.name}
                        </div>
                        <div className="text-[10px] font-bold text-slate-500">
                          {sItem.effectLabel}
                        </div>
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-black ${
                        owned
                          ? "bg-emerald-500 text-white"
                          : balance >= sItem.price
                            ? "bg-amber-400 text-slate-950"
                            : "bg-slate-200 text-slate-600"
                      }`}
                    >
                      {owned ? "✓ مملوك" : `🔒 ${sItem.price} ر`}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="pt-1 text-xs font-black text-slate-500">
              🪣 مكمّلات السعة والتوزيع (3 قطع)
            </div>
            <div className="space-y-1.5">
              {WORKSHOP_PARTS.filter((p) => p.group === "accessory").map((p) => {
                const sItem = getShopItem(p.id);
                const owned = ownedUpgrades.includes(p.id);
                const active = selectedId === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedId(p.id)}
                    className={`flex w-full cursor-pointer items-center justify-between rounded-2xl border-2 px-3 py-2 text-right transition ${
                      active
                        ? "border-sky-500 bg-sky-50 shadow-sm"
                        : "border-slate-200 bg-white hover:border-sky-300"
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="text-xl">{sItem.icon}</span>
                      <div>
                        <div className="text-xs font-black text-slate-900">
                          {sItem.name}
                        </div>
                        <div className="text-[10px] font-bold text-slate-500">
                          {sItem.effectLabel}
                        </div>
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-black ${
                        owned
                          ? "bg-emerald-500 text-white"
                          : balance >= sItem.price
                            ? "bg-sky-500 text-white"
                            : "bg-slate-200 text-slate-600"
                      }`}
                    >
                      {owned ? "✓ مملوك" : `🔒 ${sItem.price} ر`}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* LEFT COLUMN (Interactive 3D Orbit Preview + Specs + Purchase Button) */}
          <div className="flex flex-col gap-3 md:col-span-7">
            {/* Free 3D Orbit Stage */}
            <div className="relative h-56 w-full overflow-hidden rounded-3xl border-3 border-amber-300 bg-gradient-to-b from-sky-200 via-amber-50 to-amber-100 shadow-inner sm:h-64">
              <Canvas camera={{ position: [0.85, 0.72, 1.15], fov: 42 }} dpr={[1, 1.5]}>
                <ambientLight intensity={0.95} />
                <directionalLight position={[3, 5, 4]} intensity={1.5} color="#fffbeb" />
                <directionalLight position={[-3, 2, -2]} intensity={0.45} color="#bae6fd" />
                {/* Turntable Pedestal */}
                <mesh position={[0, -0.28, 0]}>
                  <cylinderGeometry args={[0.52, 0.58, 0.1, 24]} />
                  <meshStandardMaterial color="#b45309" roughness={0.65} />
                </mesh>
                <mesh position={[0, -0.22, 0]}>
                  <cylinderGeometry args={[0.48, 0.48, 0.03, 24]} />
                  <meshStandardMaterial color="#fef3c7" roughness={0.5} />
                </mesh>
                <group position={[0, -0.19, 0]}>
                  <GearItemMesh
                    itemId={partMeta.id}
                    scale={1.85}
                    animatePreview={animatePreview}
                  />
                </group>
                <OrbitControls
                  enablePan={false}
                  enableDamping
                  minDistance={0.65}
                  maxDistance={2.2}
                />
              </Canvas>

              <div className="pointer-events-none absolute right-3 top-3 rounded-full bg-slate-900/75 px-3 py-1 text-[11px] font-black text-white">
                🔄 اسحب للتدوير الحر 3D
              </div>
              <button
                type="button"
                onClick={() => setAnimatePreview((v) => !v)}
                className="absolute bottom-3 left-3 cursor-pointer rounded-full bg-white/90 px-3 py-1 text-[11px] font-black text-slate-900 shadow hover:bg-white"
              >
                {animatePreview ? "⏸ إيقاف الأنميشن" : "▶ تشغيل الأنميشن"}
              </button>
            </div>

            {/* Part Details & Stat Delta Comparison */}
            <div className="rounded-2xl border-2 border-slate-200 bg-slate-50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-black text-slate-900">
                    {item.icon} {item.name}
                  </h3>
                  <p className="text-xs font-bold text-slate-600">
                    {partMeta.subtitle}
                  </p>
                </div>
                <span
                  className={`rounded-full px-3 py-1 text-xs font-black ${
                    isOwned
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-red-100 text-red-700"
                  }`}
                >
                  {isOwned
                    ? gearEntry?.location === "held"
                      ? "✓ مملوك (في يد لاعب)"
                      : "✓ مملوك (على طاولة الأغراض)"
                    : "🔒 مقفل (owned: false)"}
                </span>
              </div>

              <p className="mt-2 text-xs font-medium text-slate-700">
                {item.description}
              </p>

              {/* Capacity & Speed Delta Cards */}
              <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl border border-amber-200 bg-white p-2">
                  <div className="text-[10px] font-extrabold text-slate-500">
                    فارق السعة
                  </div>
                  <div className="text-sm font-black text-amber-600">
                    +{partMeta.capacityBonusMl} مل
                  </div>
                  {!isOwned && capDelta > 0 && (
                    <div className="text-[10px] font-bold text-emerald-700">
                      {currentMaxMl} ← {projectedMaxMl}
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-sky-200 bg-white p-2">
                  <div className="text-[10px] font-extrabold text-slate-500">
                    السرعة / الكبس
                  </div>
                  <div className="text-sm font-black text-sky-700">
                    {"★".repeat(partMeta.speedRating)}
                  </div>
                  {partMeta.batchSize > 0 && (
                    <div className="text-[10px] font-bold text-slate-600">
                      {partMeta.batchSize} حبات/ضغطة
                      {!isOwned && batchDelta > 0 ? ` (+${batchDelta})` : ""}
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-emerald-200 bg-white p-2">
                  <div className="text-[10px] font-extrabold text-slate-500">
                    عائد العصير
                  </div>
                  <div className="text-sm font-black text-emerald-700">
                    {partMeta.yieldBonusMl > 0
                      ? `+${partMeta.yieldBonusMl} مل`
                      : "سعة وتوزيع"}
                  </div>
                  {!isOwned && yieldDelta > 0 && (
                    <div className="text-[10px] font-bold text-emerald-700">
                      {currentYieldMl} ← {projectedYieldMl}
                    </div>
                  )}
                </div>
              </div>

              {/* Purchase CTA */}
              <div className="mt-4 flex flex-col items-stretch gap-1.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-xs font-extrabold text-slate-600">
                  السعر: <span className="text-base font-black text-amber-600">{item.price} ريال</span>
                  {!isOwned && !canAfford && (
                    <span className="mr-2 text-red-600">
                      (ينقصك {missing} ريال)
                    </span>
                  )}
                </div>

                {isOwned ? (
                  <span className="inline-flex items-center justify-center rounded-xl bg-emerald-500 px-5 py-2.5 text-xs font-black text-white shadow">
                    ✓ تم الشراء — متاح على طاولة الأغراض
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={!canAfford}
                    onClick={() => onBuyItem(partMeta.id)}
                    className={`rounded-xl px-5 py-2.5 text-sm font-black shadow transition ${
                      canAfford
                        ? "cursor-pointer bg-gradient-to-b from-emerald-400 to-emerald-600 text-white hover:brightness-105 active:scale-95"
                        : "cursor-not-allowed bg-slate-300 text-slate-600"
                    }`}
                  >
                    {canAfford
                      ? `شراء الآن بـ ${item.price} ريال`
                      : `الرصيد غير كافٍ (${item.price} ريال)`}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
