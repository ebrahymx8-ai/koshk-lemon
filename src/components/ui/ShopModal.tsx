"use client";

import { useState } from "react";
import {
  BRANCH_DEFINITIONS,
  JUICE_ADDONS,
  KIOSK_LEVELS,
  KIOSK_SKINS,
  MAX_BRANCH_LEVEL,
  MAX_KIOSK_LEVEL,
  SHOP_CATEGORY_LABELS,
  SHOP_ITEMS,
  getBranchDef,
  getBranchPerSaleBonus,
  getBranchUpgradeCost,
} from "@/lib/shopCatalog";
import type {
  AddonStockMap,
  BranchId,
  BranchesMap,
  JuiceAddonId,
  KioskSkinId,
  ShopCategory,
  ShopItemId,
} from "@/types/game";

type ShopTab = ShopCategory | "kiosk" | "skins" | "branches";

interface ShopModalProps {
  open: boolean;
  balance: number;
  cupSellPrice: number;
  ownedUpgrades: ShopItemId[];
  kioskLevel: number;
  ownedKioskSkins: KioskSkinId[];
  activeKioskSkin: KioskSkinId;
  activeBranchId: BranchId;
  branches: BranchesMap;
  addonStock: AddonStockMap;
  roomCode: string | null;
  onSelectBranch: (branchId: BranchId) => void;
  onBuyItem: (itemId: ShopItemId) => void;
  onRefillAddon: (addonId: JuiceAddonId) => void;
  onUpgradeKiosk: () => void;
  onBuyKioskSkin: (skinId: KioskSkinId) => void;
  onSelectKioskSkin: (skinId: KioskSkinId) => void;
  onUnlockBranch: (branchId: BranchId) => void;
  onUpgradeBranch: (branchId: BranchId) => void;
  onResetSave: () => void;
  onOpenWorkshop: () => void;
  onClose: () => void;
}

const SHOP_TABS: Array<{ id: ShopTab; label: string; icon: string }> = [
  { id: "gathering", ...SHOP_CATEGORY_LABELS.gathering },
  { id: "prep", ...SHOP_CATEGORY_LABELS.prep },
  { id: "addons", ...SHOP_CATEGORY_LABELS.addons },
  { id: "marketing", ...SHOP_CATEGORY_LABELS.marketing },
  { id: "kiosk", label: "ترقيات الكشك", icon: "⛺" },
  { id: "skins", label: "الثيمات", icon: "🎨" },
  { id: "branches", label: "الفروع", icon: "🗺️" },
];

export function ShopModal({
  open,
  balance,
  cupSellPrice,
  ownedUpgrades,
  kioskLevel,
  ownedKioskSkins,
  activeKioskSkin,
  activeBranchId,
  branches,
  addonStock,
  roomCode,
  onSelectBranch,
  onBuyItem,
  onRefillAddon,
  onUpgradeKiosk,
  onBuyKioskSkin,
  onSelectKioskSkin,
  onUnlockBranch,
  onUpgradeBranch,
  onResetSave,
  onOpenWorkshop,
  onClose,
}: ShopModalProps) {
  const [activeTab, setActiveTab] = useState<ShopTab>("gathering");

  if (!open) return null;

  const activeBranch = getBranchDef(activeBranchId);

  const visibleItems =
    activeTab !== "kiosk" && activeTab !== "skins" && activeTab !== "branches"
      ? SHOP_ITEMS.filter((item) => item.category === activeTab)
      : [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-sm sm:p-4"
      dir="rtl"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border-4 border-amber-400 bg-gradient-to-b from-amber-50 to-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Red & white striped cartoon header */}
        <div
          className="flex flex-wrap items-center justify-between gap-3 border-b-4 border-red-600 px-5 py-3.5 text-white"
          style={{
            backgroundImage:
              "repeating-linear-gradient(90deg, #ef4444 0px, #ef4444 26px, #dc2626 26px, #dc2626 52px)",
          }}
        >
          <div>
            <h2 className="text-xl font-black tracking-tight drop-shadow sm:text-2xl">
              🛒 متجر كشك الليمون
            </h2>
            <p className="text-xs font-bold text-amber-100 sm:text-sm">
              الحي النشط:{" "}
              <span className="font-black text-white">
                {activeBranch.icon} {activeBranch.name} ({activeBranch.tierLabel})
              </span>{" "}
              • سعر الكوب:{" "}
              <span className="font-black text-yellow-200">{cupSellPrice} ريال</span>
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            <div className="rounded-2xl border-2 border-amber-300 bg-amber-400 px-3.5 py-1.5 text-center text-slate-950 shadow">
              <div className="text-[11px] font-extrabold leading-tight">
                {roomCode ? `رصيد الغرفة #${roomCode}` : "رصيدك الحالي"}
              </div>
              <div className="text-lg font-black leading-tight">{balance} ريال</div>
            </div>
            <button
              type="button"
              onClick={onOpenWorkshop}
              className="cursor-pointer rounded-2xl border-2 border-yellow-200 bg-slate-900 px-3 py-2 text-xs font-black text-yellow-300 shadow transition hover:bg-slate-800 active:scale-95"
            >
              🔧 ورشة 3D
            </button>
            <button
              type="button"
              onClick={onClose}
              className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border-2 border-white/80 bg-white/20 text-xl font-black text-white transition hover:bg-white/30"
              aria-label="إغلاق المتجر"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Category Tabs */}
        <div className="flex flex-wrap gap-1.5 border-b border-amber-200 bg-amber-100/70 px-4 py-2.5">
          {SHOP_TABS.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex cursor-pointer items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-black transition sm:text-sm ${
                  isActive
                    ? "bg-red-500 text-white shadow"
                    : "bg-white/90 text-slate-700 hover:bg-white"
                }`}
              >
                <span>{tab.icon}</span>
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Scrollable Content Body */}
        <div className="flex-1 space-y-3 overflow-y-auto p-4 sm:p-5">
          {/* === ADD-ON SUPPLY REFILL PACKS (inside Add-ons Tab) === */}
          {activeTab === "addons" && (
            <div className="space-y-2 rounded-2xl border-2 border-sky-300 bg-sky-50/85 p-3.5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-black text-sky-950">
                  🧊 تعبئة مخزون إضافات الطلبات المخصصة
                </h3>
                <span className="text-[11px] font-bold text-sky-700">
                  تُخصم الحصة فقط عند تسليم طلب مطابق للزبون
                </span>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {JUICE_ADDONS.map((addon) => {
                  const stock = addonStock[addon.id] ?? 0;
                  const canAfford = balance >= addon.refillCost;
                  const missing = Math.max(0, addon.refillCost - balance);
                  return (
                    <div
                      key={addon.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-sky-200 bg-white px-3 py-2"
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-xl">{addon.icon}</span>
                        <div>
                          <div className="text-xs font-black text-slate-900">
                            {addon.name}{" "}
                            <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] text-amber-900">
                              المخزون: {stock}
                            </span>
                          </div>
                          <div className="text-[10px] font-bold text-emerald-700">
                            +{addon.orderPriceBonus} ريال إضافي عند الطلب
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={!canAfford}
                        onClick={() => onRefillAddon(addon.id)}
                        className={`shrink-0 rounded-xl px-3 py-1.5 text-[11px] font-black shadow transition ${
                          canAfford
                            ? "cursor-pointer bg-sky-600 text-white hover:bg-sky-500 active:scale-95"
                            : "cursor-not-allowed bg-slate-200 text-slate-500"
                        }`}
                        title={
                          canAfford
                            ? `تعبئة +${addon.refillAmount} حصة`
                            : `ينقصك ${missing} ريال`
                        }
                      >
                        +{addon.refillAmount} ({addon.refillCost} ر)
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* === STANDARD SHOP CATEGORIES === */}
          {activeTab !== "kiosk" &&
            activeTab !== "skins" &&
            activeTab !== "branches" &&
            visibleItems.map((item) => {
              const isOwned = ownedUpgrades.includes(item.id);
              const missing = Math.max(0, item.price - balance);
              const canAfford = !isOwned && balance >= item.price;

              return (
                <div
                  key={item.id}
                  className={`flex flex-col justify-between gap-3 rounded-2xl border-2 p-3.5 transition sm:flex-row sm:items-center ${
                    isOwned
                      ? "border-emerald-400 bg-emerald-50/90"
                      : canAfford
                        ? "border-amber-300 bg-white shadow-sm hover:border-amber-400"
                        : "border-slate-200 bg-slate-50/90"
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div
                      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-2xl shadow-inner"
                      style={{ backgroundColor: `${item.accent}22` }}
                    >
                      {item.icon}
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-black text-slate-900">
                          {item.name}
                        </h3>
                        <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-extrabold text-amber-800">
                          {item.effectLabel}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs font-medium text-slate-600 sm:text-sm">
                        {item.description}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-col items-stretch sm:items-end">
                    {isOwned ? (
                      <span className="inline-flex items-center justify-center rounded-xl bg-emerald-500 px-4 py-2 text-xs font-black text-white shadow sm:text-sm">
                        ✓ تم الشراء
                      </span>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={!canAfford}
                          onClick={() => onBuyItem(item.id)}
                          className={`rounded-xl px-4 py-2 text-xs font-black shadow transition sm:text-sm ${
                            canAfford
                              ? "cursor-pointer bg-gradient-to-b from-emerald-400 to-emerald-600 text-white hover:brightness-105 active:scale-95"
                              : "cursor-not-allowed bg-slate-300 text-slate-600"
                          }`}
                        >
                          {canAfford
                            ? `شراء بـ ${item.price} ريال`
                            : `غير قابل للشراء (${item.price} ريال)`}
                        </button>
                        {!canAfford && (
                          <span className="mt-1 text-center text-[11px] font-extrabold text-red-600 sm:text-left">
                            المطلوب {item.price} ريال • ينقصك {missing} ريال
                          </span>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}

          {/* === KIOSK UPGRADES TAB (Levels 1 -> 5) === */}
          {activeTab === "kiosk" && (
            <div className="space-y-3">
              <div className="rounded-2xl border-2 border-amber-300 bg-amber-50 p-3.5 text-sm font-extrabold text-amber-950">
                ⛺ مستوى الكشك الحالي:{" "}
                <span className="text-red-600">
                  المستوى {kioskLevel} / {MAX_KIOSK_LEVEL}
                </span>{" "}
                — كل ترقية تطور شكل الكشك ثلاثي الأبعاد وترفع السعة وقيمة البيع!
              </div>

              {KIOSK_LEVELS.map((lvl) => {
                const isUnlocked = kioskLevel >= lvl.level;
                const isNext = lvl.level === kioskLevel + 1;
                const missing = Math.max(0, lvl.cost - balance);
                const canUpgrade = isNext && balance >= lvl.cost;

                return (
                  <div
                    key={lvl.level}
                    className={`flex flex-col justify-between gap-3 rounded-2xl border-2 p-4 sm:flex-row sm:items-center ${
                      isUnlocked
                        ? "border-emerald-400 bg-emerald-50/90"
                        : isNext
                          ? "border-amber-400 bg-white shadow-sm"
                          : "border-slate-200 bg-slate-50/80 opacity-85"
                    }`}
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-black text-slate-900">
                          {lvl.name}
                        </h3>
                        <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-extrabold text-amber-800">
                          {lvl.effectLabel}
                        </span>
                      </div>
                      <p className="mt-1 text-xs font-medium text-slate-600 sm:text-sm">
                        {lvl.description}
                      </p>
                    </div>

                    <div className="flex shrink-0 flex-col items-stretch sm:items-end">
                      {isUnlocked ? (
                        <span className="inline-flex items-center justify-center rounded-xl bg-emerald-500 px-4 py-2 text-xs font-black text-white shadow sm:text-sm">
                          ✓ مفتوح
                        </span>
                      ) : isNext ? (
                        <>
                          <button
                            type="button"
                            disabled={!canUpgrade}
                            onClick={onUpgradeKiosk}
                            className={`rounded-xl px-4 py-2 text-xs font-black shadow transition sm:text-sm ${
                              canUpgrade
                                ? "cursor-pointer bg-gradient-to-b from-amber-400 to-orange-500 text-slate-950 hover:brightness-105 active:scale-95"
                                : "cursor-not-allowed bg-slate-300 text-slate-600"
                            }`}
                          >
                            {canUpgrade
                              ? `ترقية بـ ${lvl.cost} ريال`
                              : `غير كافٍ (${lvl.cost} ريال)`}
                          </button>
                          {!canUpgrade && (
                            <span className="mt-1 text-center text-[11px] font-extrabold text-red-600 sm:text-left">
                              ينقصك {missing} ريال للترقية
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="rounded-xl bg-slate-200 px-3.5 py-2 text-center text-xs font-black text-slate-500">
                          يتطلب المستوى {lvl.level - 1} ({lvl.cost} ريال)
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* === KIOSK SKINS & ILLUMINATED THEMES TAB === */}
          {activeTab === "skins" && (
            <div className="space-y-3">
              <div className="rounded-2xl border-2 border-purple-300 bg-purple-50 p-3.5 text-xs font-extrabold text-purple-950 sm:text-sm">
                🎨 خصّص ألوان مظلة الكشك واللافتة المضيئة (تتوهّج بشكل أجمل في وقت العصر والليل وتُزامن مع الغرفة).
              </div>

              {KIOSK_SKINS.map((skin) => {
                const isOwned = ownedKioskSkins.includes(skin.id) || skin.price === 0;
                const isActive = activeKioskSkin === skin.id;
                const canAfford = !isOwned && balance >= skin.price;
                const missing = Math.max(0, skin.price - balance);

                return (
                  <div
                    key={skin.id}
                    className={`flex flex-col justify-between gap-3 rounded-2xl border-2 p-4 transition sm:flex-row sm:items-center ${
                      isActive
                        ? "border-purple-500 bg-purple-50/90 shadow-md"
                        : isOwned
                          ? "border-emerald-400 bg-emerald-50/75"
                          : canAfford
                            ? "border-amber-300 bg-white shadow-sm"
                            : "border-slate-200 bg-slate-50/90"
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <div className="flex h-12 w-12 shrink-0 flex-col overflow-hidden rounded-2xl border-2 border-white shadow">
                        <div className="flex flex-1">
                          <span
                            className="flex-1"
                            style={{ backgroundColor: skin.stripePrimary }}
                          />
                          <span
                            className="flex-1"
                            style={{ backgroundColor: skin.stripeSecondary }}
                          />
                        </div>
                        <div className="flex flex-1">
                          <span
                            className="flex-1"
                            style={{ backgroundColor: skin.counterColor }}
                          />
                          <span
                            className="flex-1"
                            style={{ backgroundColor: skin.signEmissive }}
                          />
                        </div>
                      </div>

                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-black text-slate-900">
                            {skin.icon} {skin.name}
                          </h3>
                          {skin.price === 0 && (
                            <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-black text-slate-700">
                              مجاني
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs font-medium text-slate-600 sm:text-sm">
                          {skin.description}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-col items-stretch sm:items-end">
                      {isActive ? (
                        <span className="inline-flex items-center justify-center rounded-xl bg-purple-600 px-4 py-2 text-xs font-black text-white shadow sm:text-sm">
                          ✓ مُطبّق حالياً
                        </span>
                      ) : isOwned ? (
                        <button
                          type="button"
                          onClick={() => onSelectKioskSkin(skin.id)}
                          className="cursor-pointer rounded-xl bg-gradient-to-b from-sky-500 to-indigo-600 px-4 py-2 text-xs font-black text-white shadow transition hover:brightness-110 active:scale-95 sm:text-sm"
                        >
                          🎨 تطبيق الثيم
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={!canAfford}
                            onClick={() => onBuyKioskSkin(skin.id)}
                            className={`rounded-xl px-4 py-2 text-xs font-black shadow transition sm:text-sm ${
                              canAfford
                                ? "cursor-pointer bg-gradient-to-b from-emerald-400 to-emerald-600 text-white hover:brightness-105 active:scale-95"
                                : "cursor-not-allowed bg-slate-300 text-slate-600"
                            }`}
                          >
                            {canAfford
                              ? `شراء بـ ${skin.price} ريال`
                              : `مقفل (${skin.price} ريال)`}
                          </button>
                          {!canAfford && (
                            <span className="mt-1 text-center text-[11px] font-extrabold text-red-600 sm:text-left">
                              ينقصك {missing} ريال للشراء
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* === BRANCHES & DISTRICTS TAB === */}
          {activeTab === "branches" && (
            <div className="space-y-3">
              <div className="rounded-2xl border-2 border-sky-300 bg-sky-50 p-3.5 text-xs font-extrabold text-sky-950 sm:text-sm">
                🗺️ اختر الحي النشط لتغيير التسعير وسرعة الطوابير فوراً (ومتزامن مع
                الغرفة)، أو افتح وطوّر فروع الأحياء لرفع مكافأة كل كوب يُباع فعلياً!
              </div>

              {BRANCH_DEFINITIONS.map((def) => {
                const bState = branches[def.id];
                const isSelectedBranch = activeBranchId === def.id;
                const saleBonus = getBranchPerSaleBonus(def.id, bState);
                const missingOpen = Math.max(0, def.openCost - balance);
                const canOpen = !bState.unlocked && balance >= def.openCost;
                const upgradeCost = getBranchUpgradeCost(def.id, bState.level);
                const canUpgrade =
                  bState.unlocked &&
                  bState.level < MAX_BRANCH_LEVEL &&
                  balance >= upgradeCost;

                return (
                  <div
                    key={def.id}
                    className={`rounded-2xl border-2 p-4 ${
                      isSelectedBranch
                        ? "border-amber-500 bg-amber-50/80 shadow-md"
                        : bState.unlocked
                          ? "border-emerald-400 bg-emerald-50/75"
                          : "border-slate-200 bg-white"
                    }`}
                  >
                    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                      <div className="flex items-start gap-3">
                        <div
                          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-2xl shadow-inner"
                          style={{ backgroundColor: `${def.accent}22` }}
                        >
                          {def.icon}
                        </div>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-base font-black text-slate-900">
                              {def.name}
                            </h3>
                            <span className="rounded-full bg-slate-900 px-2.5 py-0.5 text-[11px] font-black text-amber-300">
                              {def.tierLabel}
                            </span>
                            <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-extrabold text-amber-900">
                              السعر ×{def.priceMultiplier}
                            </span>
                            <span className="rounded-full bg-sky-100 px-2.5 py-0.5 text-[11px] font-extrabold text-sky-900">
                              الزبائن ×{def.customerRate} (طابور {def.maxQueueSize})
                            </span>
                            {bState.unlocked && (
                              <span className="rounded-full bg-emerald-500 px-2.5 py-0.5 text-[11px] font-black text-white">
                                مستوى {bState.level}/{MAX_BRANCH_LEVEL}
                                {saleBonus > 0 ? ` • +${saleBonus} ريال/كوب` : ""}
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-xs font-medium text-slate-600 sm:text-sm">
                            {def.description}
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-col items-stretch gap-1.5 sm:items-end">
                        {isSelectedBranch ? (
                          <span className="inline-flex items-center justify-center rounded-xl bg-amber-500 px-4 py-2 text-xs font-black text-slate-950 shadow sm:text-sm">
                            ✓ الفرع النشط حالياً
                          </span>
                        ) : bState.unlocked ? (
                          <button
                            type="button"
                            onClick={() => onSelectBranch(def.id)}
                            className="cursor-pointer rounded-xl bg-gradient-to-b from-sky-500 to-blue-600 px-4 py-2 text-xs font-black text-white shadow transition hover:brightness-110 active:scale-95 sm:text-sm"
                          >
                            📍 اختيار هذا الفرع
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              disabled={!canOpen}
                              onClick={() => onUnlockBranch(def.id)}
                              className={`rounded-xl px-4 py-2 text-xs font-black shadow transition sm:text-sm ${
                                canOpen
                                  ? "cursor-pointer bg-gradient-to-b from-emerald-400 to-emerald-600 text-white hover:brightness-105 active:scale-95"
                                  : "cursor-not-allowed bg-slate-300 text-slate-600"
                              }`}
                            >
                              {canOpen
                                ? `🔓 شراء وفتح (${def.openCost} ريال)`
                                : `🔒 مقفل (${def.openCost} ريال)`}
                            </button>
                            {!canOpen && (
                              <span className="text-center text-[11px] font-extrabold text-red-600 sm:text-left">
                                ينقصك {missingOpen} ريال للفتح
                              </span>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    {/* Branch Management Controls when Unlocked */}
                    {bState.unlocked && (
                      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-emerald-200 pt-3">
                        {bState.level < MAX_BRANCH_LEVEL ? (
                          <button
                            type="button"
                            disabled={!canUpgrade}
                            onClick={() => onUpgradeBranch(def.id)}
                            className={`rounded-xl px-3.5 py-1.5 text-xs font-black shadow transition ${
                              canUpgrade
                                ? "cursor-pointer bg-amber-400 text-slate-950 hover:bg-amber-300"
                                : "cursor-not-allowed bg-slate-200 text-slate-500"
                            }`}
                          >
                            {canUpgrade
                              ? `⬆️ ترقية للمستوى ${bState.level + 1} (${upgradeCost} ريال)`
                              : `ترقية (${upgradeCost} ريال • ينقصك ${Math.max(0, upgradeCost - balance)} ريال)`}
                          </button>
                        ) : (
                          <span className="rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-black text-white">
                            ★ أقصى مستوى
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-amber-200 bg-amber-50/80 px-5 py-3 text-xs font-bold text-slate-600">
          <span>💾 يتم حفظ رصيدك ومشترياتك ومستوى الكشك والفروع محلياً تلقائياً</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onResetSave}
              className="cursor-pointer rounded-xl bg-red-100 px-3 py-1.5 font-extrabold text-red-700 hover:bg-red-200"
            >
              إعادة ضبط (0 ريال)
            </button>
            <button
              type="button"
              onClick={onClose}
              className="cursor-pointer rounded-xl bg-slate-900 px-4 py-1.5 font-extrabold text-white hover:bg-slate-800"
            >
              عودة للعب
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
