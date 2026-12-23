"use client";

import { useEffect, useRef, useState } from "react";
import {
  BRANCH_DEFINITIONS,
  INITIAL_LEMON_PILE,
  JUICE_ADDONS,
  MAX_ROOM_PLAYERS,
  doAddonsMatchOrder,
  formatCompactLemonCount,
  formatLemonCount,
  getBranchDef,
  getJuiceAddonDef,
  getShopItem,
} from "@/lib/shopCatalog";
import { formatKeyCodeLabel } from "@/lib/roomService";
import { requestLandscapeFullscreen } from "@/components/ui/MobileLandscapeGuard";
import type {
  AddonStockMap,
  BranchId,
  BranchesMap,
  CustomerOrderInfo,
  DayPhase,
  FloatingToast,
  HeldItem,
  InteractTarget,
  JuiceAddonId,
  MobileInputState,
  NearbyVoicePeer,
  RoomState,
  RushHourState,
  ShiftQuestState,
  ShopItemId,
  VoiceStatus,
} from "@/types/game";

interface GameHUDProps {
  balance: number;
  cupsServed: number;
  lemonPileCount: number;
  pitcherJuiceMl: number;
  maxPitcherMl: number;
  kioskLevel: number;
  activeBranchId: BranchId;
  branches: BranchesMap;
  timeOfDay: DayPhase;
  reputation: number;
  shiftNumber: number;
  shiftQuests: ShiftQuestState[];
  rushHour: RushHourState;
  rushCountdownSec: number;
  activeCustomersCount: number;
  maxActiveCustomers: number;
  cupSellPrice: number;
  openBranchesCount: number;
  heldItem: HeldItem;
  addonStock: AddonStockMap;
  aimedCustomer: CustomerOrderInfo | null;
  equippedGearId: ShopItemId | null;
  carryLimit: number;
  interactTarget: InteractTarget | null;
  uiModalOpen: boolean;
  room: RoomState | null;
  localPlayerId: string;
  muted: boolean;
  micMuted: boolean;
  localSpeaking: boolean;
  audioBlocked: boolean;
  voiceStatus: VoiceStatus;
  nearbyVoicePeers: NearbyVoicePeer[];
  showMobileControls: boolean;
  moveIconScale: number;
  pickIconScale: number;
  dropKeyCode: string;
  roundEnded: boolean;
  toasts: FloatingToast[];
  mobileInputRef: React.MutableRefObject<MobileInputState>;
  onSelectBranch: (branchId: BranchId) => void;
  onUnlockBranch: (branchId: BranchId) => void;
  onToggleCupAddon: (addonId: JuiceAddonId) => void;
  onMoveIconScaleChange: (scale: number) => void;
  onPickIconScaleChange: (scale: number) => void;
  onDropKeyCodeChange: (code: string) => void;
  onResetDropKeyCode: () => void;
  onKickPlayer: (playerId: string) => void;
  onOpenShop: () => void;
  onOpenWorkshop: () => void;
  onOpenRoom: () => void;
  onOpenRoundEnd: () => void;
  onToggleMute: () => void;
  onToggleMicMute: () => void;
  onResumeVoiceAudio: () => void;
  onToggleMobileControls: () => void;
  onTriggerInteract: () => void;
  onTriggerDrop: () => void;
  onRotatePlacement: () => void;
}

interface TrackedPointer {
  role: "joystick" | "look" | "action";
  lastX: number;
  lastY: number;
}

function getTouchInteractLabel(
  target: InteractTarget | null,
  equippedGearId: ShopItemId | null
): {
  icon: string;
  text: string;
} {
  if (equippedGearId && (!target || target.station === "gear_table")) {
    return { icon: "📦", text: "تثبيت" };
  }
  if (!target || !target.canInteract) {
    return { icon: "✋", text: "تفاعل" };
  }
  switch (target.station) {
    case "lemon_pile":
    case "dropped_item":
      return { icon: "🍋", text: "التقاط" };
    case "cutting_board":
      return { icon: "🔪", text: "تقطيع" };
    case "juicer":
      return { icon: "🫗", text: "عصر" };
    case "cups_station":
      return { icon: "🥤", text: "صب" };
    case "addons_station": {
      const icon = target.addonId ? getJuiceAddonDef(target.addonId).icon : "🧊";
      return { icon, text: "إضافة" };
    }
    case "customer":
      return { icon: "🤝", text: "تسليم" };
    case "shop_corner":
      return { icon: "🏚️", text: "المستودع" };
    case "gear_table_item":
      return { icon: "🤲", text: "حمل" };
    case "gear_table":
      return { icon: "📦", text: "وضع" };
  }
}

function getHeldLabel(
  held: HeldItem,
  carryLimit: number,
  equippedGearId: ShopItemId | null
): string {
  switch (held.type) {
    case "whole_lemon":
      return `🍋 ليمون طازج (${held.count}/${carryLimit})`;
    case "cut_lemon":
      return `🔪 أنصاف ليمون مقطّع (${held.count})`;
    case "lemonade_cup": {
      const icons = (held.addons ?? []).map((id) => getJuiceAddonDef(id).icon).join(" ");
      return icons
        ? `🥤 كوب عصير ليمون (${icons})`
        : `🥤 كوب عصير ليمون سادة`;
    }
    default:
      if (equippedGearId) {
        const gear = getShopItem(equippedGearId);
        return `${gear.icon} تحمل: ${gear.name}`;
      }
      return "✋ اليد فارغة";
  }
}

export function GameHUD({
  balance,
  cupsServed,
  lemonPileCount,
  pitcherJuiceMl,
  maxPitcherMl,
  kioskLevel,
  activeBranchId,
  branches,
  timeOfDay,
  reputation,
  shiftNumber,
  shiftQuests,
  rushHour,
  rushCountdownSec,
  activeCustomersCount,
  maxActiveCustomers,
  cupSellPrice,
  openBranchesCount,
  heldItem,
  addonStock,
  aimedCustomer,
  equippedGearId,
  carryLimit,
  interactTarget,
  uiModalOpen,
  room,
  localPlayerId,
  muted,
  micMuted,
  localSpeaking,
  audioBlocked,
  voiceStatus,
  nearbyVoicePeers,
  showMobileControls,
  moveIconScale,
  pickIconScale,
  dropKeyCode,
  roundEnded,
  toasts,
  mobileInputRef,
  onSelectBranch,
  onUnlockBranch,
  onToggleCupAddon,
  onMoveIconScaleChange,
  onPickIconScaleChange,
  onDropKeyCodeChange,
  onResetDropKeyCode,
  onKickPlayer,
  onOpenShop,
  onOpenWorkshop,
  onOpenRoom,
  onOpenRoundEnd,
  onToggleMute,
  onToggleMicMute,
  onResumeVoiceAudio,
  onToggleMobileControls,
  onTriggerInteract,
  onTriggerDrop,
  onRotatePlacement,
}: GameHUDProps) {
  // Independent multi-touch pointer tracking by pointerId
  const activePointersRef = useRef<Map<number, TrackedPointer>>(new Map());
  const joystickPointerIdRef = useRef<number | null>(null);
  const lookPointerIdRef = useRef<number | null>(null);
  const joystickCenterRef = useRef<{ x: number; y: number } | null>(null);
  const [knobOffset, setKnobOffset] = useState<{ x: number; y: number }>({
    x: 0,
    y: 0,
  });
  const [menuOpen, setMenuOpen] = useState<boolean>(false);
  const [capturingDropKey, setCapturingDropKey] = useState<boolean>(false);
  const isMenuVisible = menuOpen && !uiModalOpen;
  const dropKeyLabel = formatKeyCodeLabel(dropKeyCode);

  const activeBranch = getBranchDef(activeBranchId);
  const isHost = Boolean(room && room.hostId === localPlayerId);

  const joystickSizePx = Math.round(128 * moveIconScale);
  const knobSizePx = Math.round(52 * moveIconScale);
  const pickBtnSizePx = Math.round(80 * pickIconScale);
  const dropBtnSizePx = Math.round(64 * pickIconScale);

  const updateJoystickFromPoint = (clientX: number, clientY: number) => {
    const center = joystickCenterRef.current;
    if (!center) return;
    const maxRadius = 38 * moveIconScale;
    const rawDx = clientX - center.x;
    const rawDy = clientY - center.y;
    const dist = Math.hypot(rawDx, rawDy);
    const clamped = Math.min(maxRadius, dist);
    const angle = Math.atan2(rawDy, rawDx);
    const nx = dist > 0.001 ? Math.cos(angle) * clamped : 0;
    const ny = dist > 0.001 ? Math.sin(angle) * clamped : 0;

    setKnobOffset({ x: nx, y: ny });

    const deadzone = 12 * moveIconScale;
    mobileInputRef.current.forward = ny < -deadzone;
    mobileInputRef.current.backward = ny > deadzone;
    mobileInputRef.current.left = nx < -deadzone;
    mobileInputRef.current.right = nx > deadzone;
  };

  const resetJoystick = () => {
    if (joystickPointerIdRef.current !== null) {
      activePointersRef.current.delete(joystickPointerIdRef.current);
      joystickPointerIdRef.current = null;
    }
    joystickCenterRef.current = null;
    setKnobOffset({ x: 0, y: 0 });
    mobileInputRef.current.forward = false;
    mobileInputRef.current.backward = false;
    mobileInputRef.current.left = false;
    mobileInputRef.current.right = false;
  };

  // Close menu with Escape key on desktop (or capture custom drop keybind when listening)
  useEffect(() => {
    if (!isMenuVisible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (capturingDropKey) {
        e.preventDefault();
        e.stopPropagation();
        if (e.code === "Escape") {
          setCapturingDropKey(false);
          return;
        }
        // Ignore modifier-only keys
        if (
          e.code === "ShiftLeft" ||
          e.code === "ShiftRight" ||
          e.code === "ControlLeft" ||
          e.code === "ControlRight" ||
          e.code === "AltLeft" ||
          e.code === "AltRight" ||
          e.code === "MetaLeft" ||
          e.code === "MetaRight"
        ) {
          return;
        }
        onDropKeyCodeChange(e.code);
        setCapturingDropKey(false);
        return;
      }
      if (e.code === "Escape") {
        setMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [isMenuVisible, capturingDropKey, onDropKeyCodeChange]);

  // Clear active touch inputs safely when modals/menu open or touch controls hide
  useEffect(() => {
    if (!showMobileControls || uiModalOpen || isMenuVisible) {
      activePointersRef.current.clear();
      joystickPointerIdRef.current = null;
      lookPointerIdRef.current = null;
      joystickCenterRef.current = null;
      mobileInputRef.current.forward = false;
      mobileInputRef.current.backward = false;
      mobileInputRef.current.left = false;
      mobileInputRef.current.right = false;
      mobileInputRef.current.lookDeltaX = 0;
      mobileInputRef.current.lookDeltaY = 0;
    }
  }, [showMobileControls, uiModalOpen, isMenuVisible, mobileInputRef]);

  const touchInteract = getTouchInteractLabel(interactTarget, equippedGearId);

  return (
    <div
      className="pointer-events-none fixed inset-0 z-30 flex flex-col justify-between"
      style={{
        paddingTop: "max(0.75rem, env(safe-area-inset-top))",
        paddingRight: "max(0.75rem, env(safe-area-inset-right))",
        paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))",
        paddingLeft: "max(0.75rem, env(safe-area-inset-left))",
      }}
      dir="rtl"
    >
      {/* === MINIMAL TOP BAR: Only Menu (☰) Left & Balance Card Right === */}
      <div dir="ltr" className="flex items-start justify-between gap-3">
        {/* TOP-LEFT CORNER: Touch-Friendly Hamburger Menu Button (☰) + Audio Unlock Pill if blocked */}
        <div className="pointer-events-auto relative flex items-center gap-2">
          <button
            type="button"
            style={{ touchAction: "none" }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-label="فتح القائمة"
            aria-expanded={isMenuVisible}
            title="القائمة"
            className={`relative flex h-11 w-11 cursor-pointer items-center justify-center rounded-2xl border-3 text-xl font-black shadow-lg transition active:scale-95 sm:h-12 sm:w-12 ${
              isMenuVisible
                ? "border-amber-300 bg-red-500 text-white"
                : "border-amber-300 bg-white/95 text-slate-800 hover:bg-white"
            }`}
          >
            <span>{isMenuVisible ? "✕" : "☰"}</span>
            {room && !isMenuVisible && (
              <span
                className={`absolute -right-1 -top-1 h-3 w-3 rounded-full border-2 border-white ${
                  localSpeaking
                    ? "animate-ping bg-emerald-400"
                    : room.mode === "firebase"
                      ? "bg-emerald-500"
                      : "bg-amber-400"
                }`}
              />
            )}
          </button>

          {room && audioBlocked && !isMenuVisible && !uiModalOpen && (
            <button
              type="button"
              style={{ touchAction: "none" }}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={onResumeVoiceAudio}
              className="animate-pulse cursor-pointer rounded-2xl border-2 border-amber-300 bg-amber-400 px-3 py-2 text-xs font-black text-slate-950 shadow-lg transition hover:bg-amber-300 active:scale-95"
            >
              🔊 تفعيل صوت الغرفة
            </button>
          )}
        </div>

        {/* TOP-RIGHT CORNER: Balance Card Only */}
        <div
          dir="rtl"
          className="pointer-events-auto flex shrink-0 items-center gap-2 rounded-2xl border-3 border-amber-400 bg-white/95 px-3.5 py-1.5 shadow-lg sm:gap-2.5 sm:px-4 sm:py-2"
        >
          <span className="text-xl sm:text-2xl">💰</span>
          <div>
            <div className="text-[10px] font-extrabold text-slate-500 sm:text-[11px]">
              {room ? `رصيد الغرفة #${room.code}` : "الرصيد"}
            </div>
            <div className="text-lg font-black leading-none text-amber-600 sm:text-xl">
              {balance} ريال
            </div>
          </div>
        </div>
      </div>

      {/* === COMPACT RUSH HOUR ALERT PILL (Top-center, never blocks crosshair or corner HUD) === */}
      {!uiModalOpen && !isMenuVisible && rushHour.phase !== "idle" && (
        <div
          style={{ top: "max(0.75rem, env(safe-area-inset-top))" }}
          className="pointer-events-none fixed left-1/2 z-30 -translate-x-1/2"
        >
          <div
            className={`flex items-center gap-1.5 rounded-full border-2 px-3.5 py-1 text-xs font-black shadow-lg backdrop-blur-xs sm:text-sm ${
              rushHour.phase === "active"
                ? "animate-pulse border-yellow-300 bg-gradient-to-r from-red-600 to-orange-500 text-white"
                : "border-amber-300 bg-amber-400/95 text-slate-950"
            }`}
          >
            {rushHour.phase === "active" ? (
              <span>
                🔥 ساعة الذروة! السعر ×{rushHour.priceMultiplier} ({rushCountdownSec}ث)
              </span>
            ) : (
              <span>
                ⚡ ساعة الذروة خلال {rushCountdownSec}ث! (×{rushHour.priceMultiplier})
              </span>
            )}
          </div>
        </div>
      )}

      {/* === SLIDE-OUT / DROPDOWN MENU DRAWER (Touch-Scrollable with Pinned Header & Quick Actions Footer) === */}
      {isMenuVisible && (
        <div
          dir="ltr"
          className="pointer-events-auto fixed inset-0 z-40 bg-slate-950/40 backdrop-blur-[1px]"
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) {
              e.stopPropagation();
              setMenuOpen(false);
            }
          }}
        >
          <div
            dir="rtl"
            style={{
              top: "max(0.75rem, env(safe-area-inset-top))",
              left: "max(0.75rem, env(safe-area-inset-left))",
            }}
            className="fixed z-50 flex max-h-[calc(100dvh-1.5rem)] min-h-0 w-[min(21.5rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-3xl border-3 border-amber-300 bg-white/96 text-slate-900 shadow-2xl backdrop-blur-md"
            onPointerDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            onTouchMove={(e) => e.stopPropagation()}
          >
            {/* Pinned Menu Header (never scrolls out of view) */}
            <div className="flex shrink-0 items-center justify-between border-b border-amber-200 bg-amber-50/90 px-4 py-2.5 [@media(max-height:500px)]:py-2">
              <span className="text-sm font-black text-slate-900 sm:text-base">
                🍋 قائمة كشك الليمون
              </span>
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                aria-label="إغلاق القائمة"
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-white text-sm font-black text-slate-700 shadow-xs transition hover:bg-slate-100 active:scale-95"
              >
                ✕
              </button>
            </div>

            {/* Smooth Vertically Scrollable Middle Content (touch-pan-y + overscroll-contain + min-h-0) */}
            <div
              style={{
                touchAction: "pan-y",
                WebkitOverflowScrolling: "touch",
              }}
              className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto overscroll-contain px-3.5 py-2.5 pb-4 touch-pan-y [@media(max-height:500px)]:gap-2 [@media(max-height:500px)]:py-2 [@media(max-height:500px)]:pb-5"
            >
              {/* Compact Status Bar inside Menu */}
              <div className="grid shrink-0 grid-cols-2 gap-1 rounded-2xl border-2 border-yellow-200 bg-amber-50/90 p-2 text-[11px] font-extrabold text-slate-700 [@media(max-height:500px)]:gap-0.5 [@media(max-height:500px)]:p-1.5">
                <span className="col-span-2 flex items-center justify-between text-amber-950">
                  <span>
                    {activeBranch.icon} الحي: {activeBranch.name} ({activeBranch.tierLabel})
                  </span>
                  <span className="rounded-full bg-amber-200 px-2 py-0.5 text-[10px] font-black">
                    {cupSellPrice} ريال/كوب
                  </span>
                </span>
                <span className="col-span-2">
                  🍋 الجبل: {formatLemonCount(lemonPileCount)} /{" "}
                  {formatCompactLemonCount(INITIAL_LEMON_PILE)}
                </span>
                <span>
                  🫗 الوعاء: {pitcherJuiceMl}/{maxPitcherMl} مل
                </span>
                <span>⛺ كشك {kioskLevel}</span>
                <span>🥤 مباع: {cupsServed}</span>
                <span>
                  👥 الزبائن: {activeCustomersCount}/{maxActiveCustomers}
                </span>
                <span>
                  {timeOfDay === "day"
                    ? "☀️ النهار"
                    : timeOfDay === "sunset"
                      ? "🌇 العصر"
                      : "🌙 الليل"}
                </span>
                <span className="text-amber-700">
                  ⭐ التقييم: {reputation.toFixed(1)}/5
                </span>
                {openBranchesCount > 0 && (
                  <span className="col-span-2 text-emerald-700">
                    🗺️ الفروع المفتوحة: {openBranchesCount}
                  </span>
                )}
              </div>

              {/* Daily Shift Quests Card */}
              <div className="shrink-0 space-y-1.5 rounded-2xl border-2 border-amber-300 bg-gradient-to-b from-amber-50 to-yellow-50/70 p-2 [@media(max-height:500px)]:p-1.5">
                <div className="flex items-center justify-between text-[11px] font-black text-amber-950">
                  <span>📋 مهمات الوردية #{shiftNumber}</span>
                  <span className="text-[10px] font-bold text-amber-700">
                    {shiftQuests.filter((q) => q.completed).length}/{shiftQuests.length} مكتملة
                  </span>
                </div>
                <div className="space-y-1">
                  {shiftQuests.map((q) => {
                    const pct = Math.min(100, Math.round((q.progress / q.target) * 100));
                    return (
                      <div
                        key={q.id}
                        className={`rounded-xl border px-2 py-1.5 text-[10px] ${
                          q.completed
                            ? "border-emerald-300 bg-emerald-50/90 text-emerald-950"
                            : "border-amber-200 bg-white text-slate-800"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 font-black">
                          <span className="truncate">{q.title}</span>
                          <span
                            className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-black ${
                              q.completed
                                ? "bg-emerald-500 text-white"
                                : "bg-amber-200 text-amber-950"
                            }`}
                          >
                            {q.completed ? "✓ مكتملة" : `+${q.reward} ر`}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center gap-1.5">
                          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200">
                            <div
                              className={`h-full rounded-full transition-all ${
                                q.completed ? "bg-emerald-500" : "bg-amber-400"
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="font-mono text-[9px] font-extrabold text-slate-500">
                            {q.progress}/{q.target}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Scrollable 20 Saudi Regional Branches List (touch-pan-y, buy locked with real balance, switch unlocked) */}
              <div className="shrink-0 space-y-1.5 rounded-2xl border-2 border-emerald-200 bg-emerald-50/70 p-2 [@media(max-height:500px)]:p-1.5">
                <div className="flex items-center justify-between text-[11px] font-black text-emerald-950">
                  <span>🗺️ فروع المملكة ({openBranchesCount}/{BRANCH_DEFINITIONS.length})</span>
                  <span className="text-[10px] font-bold text-emerald-700">
                    سعر ×{activeBranch.priceMultiplier} • زبائن ×{activeBranch.customerRate}
                  </span>
                </div>
                <div
                  style={{ touchAction: "pan-y", WebkitOverflowScrolling: "touch" }}
                  className="max-h-52 space-y-1 overflow-y-auto overscroll-contain pr-0.5 touch-pan-y [@media(max-height:500px)]:max-h-36"
                >
                  {BRANCH_DEFINITIONS.map((b, idx) => {
                    const bState = branches[b.id];
                    const unlocked = Boolean(bState?.unlocked);
                    const selected = b.id === activeBranchId;
                    const canBuy = !unlocked && balance >= b.openCost;
                    return (
                      <div
                        key={b.id}
                        className={`flex items-center justify-between gap-2 rounded-xl border px-2 py-1.5 text-[11px] transition ${
                          selected
                            ? "border-emerald-500 bg-emerald-600 text-white shadow-xs"
                            : unlocked
                              ? "border-emerald-200 bg-white text-slate-900"
                              : "border-slate-200 bg-slate-50/95 text-slate-700"
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1 font-black leading-tight">
                            <span className="text-[10px] opacity-75">{idx + 1}.</span>
                            <span>{b.icon}</span>
                            <span className="truncate">{b.name}</span>
                          </div>
                          <div
                            className={`mt-0.5 text-[9px] font-bold ${
                              selected ? "text-emerald-100" : "text-slate-500"
                            }`}
                          >
                            سعر ×{b.priceMultiplier} • زبائن ×{b.customerRate} (طابور{" "}
                            {b.maxActiveCustomers})
                          </div>
                        </div>

                        {selected ? (
                          <span className="shrink-0 rounded-lg bg-white/25 px-2 py-1 text-[10px] font-black text-white">
                            ✓ نشط
                          </span>
                        ) : unlocked ? (
                          <button
                            type="button"
                            onClick={() => onSelectBranch(b.id)}
                            className="shrink-0 cursor-pointer rounded-lg bg-sky-600 px-2.5 py-1 text-[10px] font-black text-white transition hover:bg-sky-500 active:scale-95"
                          >
                            اختيار
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={!canBuy}
                            onClick={() => onUnlockBranch(b.id)}
                            className={`shrink-0 rounded-lg px-2 py-1 text-[10px] font-black transition ${
                              canBuy
                                ? "cursor-pointer bg-amber-400 text-slate-950 shadow-xs hover:bg-amber-300 active:scale-95"
                                : "cursor-not-allowed bg-slate-200 text-slate-500"
                            }`}
                            title={
                              canBuy
                                ? `شراء وفتح ${b.name}`
                                : `ينقصك ${Math.max(0, b.openCost - balance)} ريال`
                            }
                          >
                            {canBuy ? `🔓 شراء (${b.openCost})` : `🔒 ${b.openCost} ر`}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Scroll Indicator Cue on Short Landscape Screens */}
              <div className="hidden shrink-0 items-center justify-center gap-1 text-[10px] font-extrabold text-slate-400 [@media(max-height:500px)]:flex">
                <span>⌄</span>
                <span>اسحب للأسفل للمايك والغرفة وحجم الأزرار</span>
                <span>⌄</span>
              </div>

              {/* Controls: Proximity Voice Mic */}
              <div className="flex shrink-0 flex-col gap-1.5">
                {/* Proximity Voice Mic Toggle */}
                <button
                  type="button"
                  onClick={onToggleMicMute}
                  className={`flex w-full cursor-pointer items-center justify-between rounded-2xl border-2 px-3.5 py-2 text-xs font-black shadow transition active:scale-98 sm:text-sm ${
                    voiceStatus === "denied" || voiceStatus === "unavailable"
                      ? "border-amber-300 bg-amber-100 text-amber-900"
                      : micMuted
                        ? "border-red-300 bg-red-500 text-white"
                        : room && voiceStatus === "active"
                          ? "border-emerald-300 bg-emerald-500 text-white"
                          : "border-slate-200 bg-slate-100 text-slate-800 hover:bg-slate-200"
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <span>{micMuted ? "🔇" : "🎙️"}</span>
                    <span>
                      {voiceStatus === "denied"
                        ? "المايك: مرفوض (إعادة المحاولة)"
                        : voiceStatus === "unavailable"
                          ? "المايك: غير متاح"
                          : micMuted
                            ? "المايك: مكتوم"
                            : "المايك: مفتوح"}
                    </span>
                  </span>
                  <kbd className="rounded bg-black/15 px-1.5 py-0.5 text-[10px] font-bold">
                    V
                  </kbd>
                </button>

                {/* Room Players Roster inside Menu (with Host Kick button) */}
                {room && room.players.length > 0 && (
                  <div className="space-y-1.5 rounded-2xl border-2 border-sky-200 bg-sky-50/70 p-2.5">
                    <div className="flex items-center justify-between text-[11px] font-black text-sky-950">
                      <span>👥 لاعبو الغرفة #{room.code}</span>
                      <span>
                        {room.players.length}/{MAX_ROOM_PLAYERS}
                      </span>
                    </div>
                    <div className="space-y-1">
                      {room.players.map((p) => {
                        const isSelf = p.id === localPlayerId;
                        const isPlayerHost = p.id === room.hostId;
                        return (
                          <div
                            key={p.id}
                            className="flex items-center justify-between gap-2 rounded-xl bg-white px-2.5 py-1.5 text-xs font-bold text-slate-800 shadow-2xs"
                          >
                            <div className="flex min-w-0 items-center gap-1.5">
                              <span
                                className={`h-2 w-2 shrink-0 rounded-full ${
                                  p.online ? "bg-emerald-500" : "bg-slate-400"
                                }`}
                              />
                              <span className="truncate">
                                {p.name} {isSelf ? "(أنت)" : ""}
                              </span>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <span className="text-[10px] font-extrabold text-slate-500">
                                {isPlayerHost ? "مضيف" : "شريك"}
                              </span>
                              {isHost && !isSelf && (
                                <button
                                  type="button"
                                  onClick={() => onKickPlayer(p.id)}
                                  className="cursor-pointer rounded-lg bg-red-500 px-2 py-0.5 text-[10px] font-black text-white transition hover:bg-red-600 active:scale-95"
                                >
                                  طرد
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Nearby Voice Peers Diagnostics (muted / speaking / connectionState) */}
                {room && nearbyVoicePeers.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {nearbyVoicePeers.map((peer) => (
                      <div
                        key={peer.playerId}
                        className={`flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-black ${
                          peer.speaking && !peer.micMuted
                            ? "border-emerald-400 bg-emerald-500 text-white"
                            : peer.audible && !peer.micMuted
                              ? "border-emerald-300 bg-emerald-100 text-emerald-900"
                              : "border-slate-200 bg-slate-100 text-slate-700"
                        }`}
                      >
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: peer.color }}
                        />
                        <span>{peer.name}</span>
                        <span>
                          {peer.micMuted
                            ? "🔇"
                            : peer.speaking
                              ? "🗣️"
                              : peer.audible
                                ? `🔊 ${Math.round(peer.gain * 100)}%`
                                : "بعيد"}
                        </span>
                        <span className="text-[10px] opacity-85">
                          {peer.connectionState === "connected"
                            ? "🟢"
                            : peer.connectionState === "connecting"
                              ? "🟡"
                              : peer.connectionState === "failed" ||
                                  peer.connectionState === "disconnected"
                                ? "🔴"
                                : "⚪"}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {room && audioBlocked && (
                  <button
                    type="button"
                    onClick={onResumeVoiceAudio}
                    className="w-full cursor-pointer rounded-xl border-2 border-amber-300 bg-amber-400 px-3 py-1.5 text-xs font-black text-slate-950 shadow transition hover:bg-amber-300 active:scale-98"
                  >
                    🔊 تفعيل صوت اللاعبين (فك الحظر)
                  </button>
                )}
              </div>

              {/* Settings: Desktop Drop Keybind Customization (PC) */}
              <div className="shrink-0 space-y-1.5 rounded-2xl border-2 border-indigo-200 bg-indigo-50/70 p-2.5">
                <div className="flex items-center justify-between text-xs font-black text-indigo-950">
                  <span>⌨️ زر الإسقاط (للكمبيوتر)</span>
                  <kbd className="rounded-lg border border-indigo-300 bg-white px-2 py-0.5 font-mono text-xs font-black text-indigo-800 shadow-2xs">
                    {dropKeyLabel}
                  </kbd>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCapturingDropKey((prev) => !prev)}
                    className={`flex-1 cursor-pointer rounded-xl px-2.5 py-1.5 text-[11px] font-black transition active:scale-95 ${
                      capturingDropKey
                        ? "animate-pulse bg-amber-400 text-slate-950 shadow"
                        : "bg-indigo-600 text-white hover:bg-indigo-500"
                    }`}
                  >
                    {capturingDropKey
                      ? "اضغط أي حرف الآن... (Esc للإلغاء)"
                      : `تغيير حرف الإسقاط (الحالي: ${dropKeyLabel})`}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCapturingDropKey(false);
                      onResetDropKeyCode();
                    }}
                    className="shrink-0 cursor-pointer rounded-xl bg-slate-200 px-2.5 py-1.5 text-[10px] font-black text-slate-700 hover:bg-slate-300"
                  >
                    إعادة ضبط
                  </button>
                </div>
              </div>

              {/* Settings: Mobile Touch Icon Sizes (Move Joystick & Pick/Interact) */}
              <div className="shrink-0 space-y-2 rounded-2xl border-2 border-slate-200 bg-slate-50/90 p-2.5">
                <div className="text-xs font-black text-slate-900">
                  ⚙️ إعدادات حجم أزرار الجوال
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-extrabold text-slate-700">
                    <span>🕹️ أيقونة المشي: {Math.round(moveIconScale * 100)}%</span>
                    <button
                      type="button"
                      onClick={() => onMoveIconScaleChange(1)}
                      className="cursor-pointer rounded-lg bg-slate-200 px-2 py-0.5 text-[10px] font-black text-slate-700 hover:bg-slate-300"
                    >
                      إعادة ضبط
                    </button>
                  </div>
                  <input
                    type="range"
                    min={0.75}
                    max={1.5}
                    step={0.05}
                    value={moveIconScale}
                    onChange={(e) => onMoveIconScaleChange(Number(e.target.value))}
                    aria-label="حجم أيقونة المشي"
                    className="w-full cursor-pointer accent-amber-500"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-extrabold text-slate-700">
                    <span>✋ أيقونة الالتقاط: {Math.round(pickIconScale * 100)}%</span>
                    <button
                      type="button"
                      onClick={() => onPickIconScaleChange(1)}
                      className="cursor-pointer rounded-lg bg-slate-200 px-2 py-0.5 text-[10px] font-black text-slate-700 hover:bg-slate-300"
                    >
                      إعادة ضبط
                    </button>
                  </div>
                  <input
                    type="range"
                    min={0.75}
                    max={1.5}
                    step={0.05}
                    value={pickIconScale}
                    onChange={(e) => onPickIconScaleChange(Number(e.target.value))}
                    aria-label="حجم أيقونة الالتقاط"
                    className="w-full cursor-pointer accent-emerald-600"
                  />
                </div>
              </div>

              {/* Utility Controls Row: Sound, Fullscreen, Mobile Mode */}
              <div className="grid shrink-0 grid-cols-3 gap-2 border-t border-slate-200 pt-2">
                <button
                  type="button"
                  onClick={onToggleMute}
                  className="flex cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl border-2 border-slate-200 bg-slate-50 py-1.5 text-xs font-black text-slate-700 transition hover:bg-slate-100 active:scale-95"
                >
                  <span className="text-base">{muted ? "🔈" : "🔊"}</span>
                  <span>{muted ? "المؤثرات: كتم" : "المؤثرات"}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    void requestLandscapeFullscreen();
                  }}
                  className="flex cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl border-2 border-amber-300 bg-amber-100 py-1.5 text-xs font-black text-amber-950 transition hover:bg-amber-200 active:scale-95"
                >
                  <span className="text-base">⛶</span>
                  <span>ملء الشاشة</span>
                </button>

                <button
                  type="button"
                  onClick={onToggleMobileControls}
                  className={`flex cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl border-2 py-1.5 text-xs font-black transition active:scale-95 ${
                    showMobileControls
                      ? "border-emerald-400 bg-emerald-500 text-white"
                      : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  <span className="text-base">📱</span>
                  <span>{showMobileControls ? "لمس: مفعل" : "وضع الجوال"}</span>
                </button>
              </div>
            </div>

            {/* Pinned Bottom Quick-Actions Bar (Store, 3D Workshop, Online Room — NEVER clipped!) */}
            <div className="grid shrink-0 grid-cols-3 gap-1.5 border-t-2 border-amber-200 bg-amber-50/95 px-3 py-2 [@media(max-height:500px)]:py-1.5">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenShop();
                }}
                className="flex cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl border-2 border-amber-300 bg-gradient-to-b from-red-500 to-red-600 px-2 py-1.5 text-[11px] font-black text-white shadow transition hover:brightness-110 active:scale-95"
              >
                <span className="text-sm leading-none">🛒</span>
                <span>المتجر</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenWorkshop();
                }}
                className="flex cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl border-2 border-amber-300 bg-gradient-to-b from-amber-500 to-orange-500 px-2 py-1.5 text-[11px] font-black text-white shadow transition hover:brightness-110 active:scale-95"
              >
                <span className="text-sm leading-none">🔧</span>
                <span>الورشة 3D</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenRoom();
                }}
                className="relative flex cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl border-2 border-sky-300 bg-sky-600 px-2 py-1.5 text-[11px] font-black text-white shadow transition hover:bg-sky-500 active:scale-95"
              >
                <span className="text-sm leading-none">👥</span>
                <span className="truncate">
                  {room ? `#${room.code}` : "الغرفة"}
                </span>
                {room && (
                  <span
                    className={`absolute left-1.5 top-1.5 h-2 w-2 rounded-full ${
                      room.mode === "firebase" ? "bg-emerald-300" : "bg-amber-300"
                    }`}
                  />
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* === CENTER CROSSHAIR === */}
      <div className="pointer-events-none fixed inset-0 flex flex-col items-center justify-center">
        {/* Crosshair */}
        <div
          className={`flex items-center justify-center rounded-full border-2 transition-all duration-150 ${
            interactTarget?.canInteract
              ? "h-7 w-7 border-yellow-300 bg-yellow-300/25 shadow-[0_0_14px_rgba(253,224,71,0.9)]"
              : interactTarget
                ? "h-5 w-5 border-white/90 bg-white/15"
                : "h-3.5 w-3.5 border-white/85 bg-black/25"
          }`}
        >
          <div
            className={`rounded-full ${
              interactTarget?.canInteract
                ? "h-2 w-2 bg-yellow-300"
                : "h-1.5 w-1.5 bg-white"
            }`}
          />
        </div>
      </div>

      {/* === FLOATING EARNINGS / ACTION TOASTS === */}
      <div className="pointer-events-none fixed left-1/2 top-20 z-40 flex -translate-x-1/2 flex-col items-center gap-1.5">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`animate-bounce rounded-full border-2 px-4 py-1 text-sm font-black shadow-lg ${
              t.tone === "gold"
                ? "border-amber-300 bg-amber-400 text-slate-950"
                : t.tone === "lemon"
                  ? "border-yellow-200 bg-yellow-300 text-slate-950"
                  : t.tone === "warn"
                    ? "border-red-300 bg-red-500 text-white"
                    : "border-sky-300 bg-sky-600 text-white"
            }`}
          >
            {t.text}
          </div>
        ))}
      </div>

      {/* === MULTI-TOUCH LANDSCAPE MOBILE CONTROLS (Independent pointerId tracking) === */}
      {showMobileControls && !uiModalOpen && !isMenuVisible && (
        <div dir="ltr" className="pointer-events-none fixed inset-0 z-20">
          {/* RIGHT HALF: Independent Camera Look-Drag Pad (starts below Balance card) */}
          <div
            style={{
              touchAction: "none",
              top: "calc(4.75rem + env(safe-area-inset-top))",
            }}
            className="pointer-events-auto fixed bottom-0 right-0 z-20 w-1/2 touch-none select-none"
            onPointerDown={(e) => {
              if (lookPointerIdRef.current !== null) return;
              if (e.pointerId === joystickPointerIdRef.current) return;
              lookPointerIdRef.current = e.pointerId;
              activePointersRef.current.set(e.pointerId, {
                role: "look",
                lastX: e.clientX,
                lastY: e.clientY,
              });
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // Ignore if capture is unsupported for synthetic events
              }
            }}
            onPointerMove={(e) => {
              if (e.pointerId !== lookPointerIdRef.current) return;
              const prev = activePointersRef.current.get(e.pointerId);
              if (!prev) return;
              mobileInputRef.current.lookDeltaX += e.clientX - prev.lastX;
              mobileInputRef.current.lookDeltaY += e.clientY - prev.lastY;
              prev.lastX = e.clientX;
              prev.lastY = e.clientY;
            }}
            onPointerUp={(e) => {
              if (e.pointerId !== lookPointerIdRef.current) return;
              activePointersRef.current.delete(e.pointerId);
              lookPointerIdRef.current = null;
            }}
            onPointerCancel={(e) => {
              if (e.pointerId !== lookPointerIdRef.current) return;
              activePointersRef.current.delete(e.pointerId);
              lookPointerIdRef.current = null;
            }}
            onLostPointerCapture={(e) => {
              if (e.pointerId !== lookPointerIdRef.current) return;
              activePointersRef.current.delete(e.pointerId);
              lookPointerIdRef.current = null;
            }}
          />

          {/* LEFT SIDE: Independent Virtual Analog Movement Joystick */}
          <div
            style={{
              touchAction: "none",
              bottom: "max(1.25rem, env(safe-area-inset-bottom))",
              left: "max(1.25rem, env(safe-area-inset-left))",
              width: `${joystickSizePx}px`,
              height: `${joystickSizePx}px`,
            }}
            className="pointer-events-auto fixed z-30 flex touch-none select-none items-center justify-center rounded-full border-3 border-white/60 bg-slate-950/45 shadow-xl backdrop-blur-xs"
            onPointerDown={(e) => {
              if (joystickPointerIdRef.current !== null) return;
              if (e.pointerId === lookPointerIdRef.current) return;
              e.stopPropagation();
              joystickPointerIdRef.current = e.pointerId;
              activePointersRef.current.set(e.pointerId, {
                role: "joystick",
                lastX: e.clientX,
                lastY: e.clientY,
              });
              const rect = e.currentTarget.getBoundingClientRect();
              joystickCenterRef.current = {
                x: rect.left + rect.width / 2,
                y: rect.top + rect.height / 2,
              };
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // Ignore if capture is unsupported
              }
              updateJoystickFromPoint(e.clientX, e.clientY);
            }}
            onPointerMove={(e) => {
              if (e.pointerId !== joystickPointerIdRef.current) return;
              const tracked = activePointersRef.current.get(e.pointerId);
              if (tracked) {
                tracked.lastX = e.clientX;
                tracked.lastY = e.clientY;
              }
              updateJoystickFromPoint(e.clientX, e.clientY);
            }}
            onPointerUp={(e) => {
              if (e.pointerId !== joystickPointerIdRef.current) return;
              resetJoystick();
            }}
            onPointerCancel={(e) => {
              if (e.pointerId !== joystickPointerIdRef.current) return;
              resetJoystick();
            }}
            onLostPointerCapture={(e) => {
              if (e.pointerId !== joystickPointerIdRef.current) return;
              resetJoystick();
            }}
            aria-label="عصا الحركة"
          >
            {/* Subtle directional guides */}
            <span className="pointer-events-none absolute top-2 text-[10px] font-black text-white/55">
              ▲
            </span>
            <span className="pointer-events-none absolute bottom-2 text-[10px] font-black text-white/55">
              ▼
            </span>
            <span className="pointer-events-none absolute left-2.5 text-[10px] font-black text-white/55">
              ◀
            </span>
            <span className="pointer-events-none absolute right-2.5 text-[10px] font-black text-white/55">
              ▶
            </span>

            {/* Draggable Joystick Knob */}
            <div
              className="pointer-events-none rounded-full border-3 border-yellow-200 bg-yellow-400/95 shadow-lg"
              style={{
                width: `${knobSizePx}px`,
                height: `${knobSizePx}px`,
                transform: `translate3d(${knobOffset.x}px, ${knobOffset.y}px, 0)`,
              }}
            />
          </div>

          {/* RIGHT SIDE: Independent Multi-Touch Thumb Action Buttons */}
          <div
            style={{
              touchAction: "none",
              bottom: "max(1.25rem, env(safe-area-inset-bottom))",
              right: "max(1.25rem, env(safe-area-inset-right))",
            }}
            className="pointer-events-auto fixed z-30 flex touch-none select-none items-end gap-3"
          >
            {Boolean(equippedGearId) && (
              <button
                type="button"
                style={{
                  touchAction: "none",
                  width: `${dropBtnSizePx}px`,
                  height: `${dropBtnSizePx}px`,
                }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                  activePointersRef.current.set(e.pointerId, {
                    role: "action",
                    lastX: e.clientX,
                    lastY: e.clientY,
                  });
                  onRotatePlacement();
                }}
                onPointerUp={(e) => {
                  e.stopPropagation();
                  activePointersRef.current.delete(e.pointerId);
                }}
                onPointerCancel={(e) => {
                  activePointersRef.current.delete(e.pointerId);
                }}
                className="flex touch-none flex-col items-center justify-center rounded-full border-3 border-sky-200 bg-sky-600/95 text-center font-black text-white shadow-xl active:scale-95"
                aria-label="تدوير الآلة"
              >
                <span
                  className="leading-none"
                  style={{ fontSize: `${Math.round(16 * pickIconScale)}px` }}
                >
                  🔄
                </span>
                <span style={{ fontSize: `${Math.round(11 * pickIconScale)}px` }}>
                  تدوير
                </span>
              </button>
            )}

            {(heldItem.type !== "none" || Boolean(equippedGearId)) && (
              <button
                type="button"
                style={{
                  touchAction: "none",
                  width: `${dropBtnSizePx}px`,
                  height: `${dropBtnSizePx}px`,
                }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                  activePointersRef.current.set(e.pointerId, {
                    role: "action",
                    lastX: e.clientX,
                    lastY: e.clientY,
                  });
                  onTriggerDrop();
                }}
                onPointerUp={(e) => {
                  e.stopPropagation();
                  activePointersRef.current.delete(e.pointerId);
                }}
                onPointerCancel={(e) => {
                  activePointersRef.current.delete(e.pointerId);
                }}
                className="flex touch-none flex-col items-center justify-center rounded-full border-3 border-amber-200 bg-orange-500/95 text-center font-black text-white shadow-xl active:scale-95"
                aria-label="ترك العنصر"
              >
                <span
                  className="leading-none"
                  style={{ fontSize: `${Math.round(16 * pickIconScale)}px` }}
                >
                  ⬇️
                </span>
                <span style={{ fontSize: `${Math.round(11 * pickIconScale)}px` }}>
                  ترك
                </span>
              </button>
            )}

            <button
              type="button"
              style={{
                touchAction: "none",
                width: `${pickBtnSizePx}px`,
                height: `${pickBtnSizePx}px`,
              }}
              onPointerDown={(e) => {
                e.stopPropagation();
                e.preventDefault();
                activePointersRef.current.set(e.pointerId, {
                  role: "action",
                  lastX: e.clientX,
                  lastY: e.clientY,
                });
                onTriggerInteract();
              }}
              onPointerUp={(e) => {
                e.stopPropagation();
                activePointersRef.current.delete(e.pointerId);
              }}
              onPointerCancel={(e) => {
                activePointersRef.current.delete(e.pointerId);
              }}
              className={`flex touch-none flex-col items-center justify-center rounded-full border-4 text-center font-black text-white shadow-xl transition active:scale-95 ${
                interactTarget?.canInteract || Boolean(equippedGearId)
                  ? "border-yellow-200 bg-emerald-500/95 ring-4 ring-yellow-300/40"
                  : "border-white/70 bg-emerald-600/85"
              }`}
              aria-label={touchInteract.text}
            >
              <span
                className="leading-none"
                style={{ fontSize: `${Math.round(20 * pickIconScale)}px` }}
              >
                {touchInteract.icon}
              </span>
              <span
                className="mt-0.5"
                style={{ fontSize: `${Math.round(12 * pickIconScale)}px` }}
              >
                {touchInteract.text}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* === BOTTOM BAR: Custom Cup Add-ons Bar, Customer Order Tag & Held Item === */}
      <div
        className={`flex flex-col gap-1.5 ${
          showMobileControls ? "items-center" : "items-start"
        }`}
      >
        {/* Free Placement Helper Pill when holding a purchased machine */}
        {!roundEnded &&
          !uiModalOpen &&
          !isMenuVisible &&
          Boolean(equippedGearId) &&
          heldItem.type === "none" && (
            <div className="pointer-events-none flex flex-wrap items-center gap-1.5 rounded-2xl border-2 border-emerald-300 bg-slate-900/85 px-3 py-1.5 text-xs font-black text-white shadow-lg backdrop-blur-xs">
              <span>📦 وضع حر: وجّه للأرض واضغط للتثبيت</span>
              {!showMobileControls && (
                <>
                  <kbd className="rounded bg-white/20 px-1.5 py-0.5 font-mono text-[10px]">
                    E
                  </kbd>
                  <span className="text-emerald-300">• تدوير</span>
                  <kbd className="rounded bg-white/20 px-1.5 py-0.5 font-mono text-[10px]">
                    R
                  </kbd>
                </>
              )}
            </div>
          )}

        {/* Aimed Add-ons Table Station Prompt (bottom-aligned, keeps center crosshair clean) */}
        {!roundEnded &&
          !uiModalOpen &&
          !isMenuVisible &&
          interactTarget?.station === "addons_station" && (
            <div className="pointer-events-none flex flex-wrap items-center gap-1.5 rounded-2xl border-2 border-sky-300 bg-slate-900/85 px-3 py-1.5 text-xs font-black text-white shadow-lg backdrop-blur-xs">
              <span>{interactTarget.label}</span>
              {interactTarget.sublabel && (
                <span className="text-[11px] font-bold text-sky-200">
                  • {interactTarget.sublabel}
                </span>
              )}
              {interactTarget.canInteract && !showMobileControls && (
                <kbd className="rounded bg-white/20 px-1.5 py-0.5 font-mono text-[10px]">
                  E
                </kbd>
              )}
            </div>
          )}

        {/* Aimed Customer's Requested Add-ons Tag (bottom-aligned, keeps center crosshair clean) */}
        {!roundEnded &&
          !uiModalOpen &&
          !isMenuVisible &&
          aimedCustomer &&
          aimedCustomer.status === "waiting" && (
            <div
              className={`pointer-events-none flex flex-wrap items-center gap-1.5 rounded-2xl border-2 px-3 py-1.5 text-xs font-black text-white shadow-lg backdrop-blur-xs ${
                aimedCustomer.isVip
                  ? "border-yellow-300 bg-amber-950/92 ring-2 ring-yellow-300/60"
                  : "border-amber-300 bg-slate-900/85"
              }`}
            >
              {aimedCustomer.isVip && (
                <span className="rounded-full bg-yellow-400 px-2 py-0.5 text-[10px] font-black text-slate-950">
                  👑 VIP (+40% بقشيش)
                </span>
              )}
              <span>طلب {aimedCustomer.name}:</span>
              {aimedCustomer.requestedAddons.length === 0 ? (
                <span className="rounded-full bg-yellow-300/20 px-2 py-0.5 text-yellow-200">
                  🥤 عصير سادة
                </span>
              ) : (
                aimedCustomer.requestedAddons.map((addonId) => {
                  const def = getJuiceAddonDef(addonId);
                  const hasOnCup = Boolean(heldItem.addons?.includes(addonId));
                  return (
                    <span
                      key={addonId}
                      className={`rounded-full px-2 py-0.5 text-[11px] font-black ${
                        heldItem.type === "lemonade_cup"
                          ? hasOnCup
                            ? "bg-emerald-500 text-white"
                            : "bg-red-500/90 text-white"
                          : "bg-white/15 text-amber-100"
                      }`}
                    >
                      {def.icon} {def.name}
                    </span>
                  );
                })
              )}
              {heldItem.type === "lemonade_cup" && (
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
                    doAddonsMatchOrder(heldItem.addons, aimedCustomer.requestedAddons)
                      .matches
                      ? "bg-emerald-400 text-slate-950"
                      : "bg-red-500 text-white"
                  }`}
                >
                  {doAddonsMatchOrder(heldItem.addons, aimedCustomer.requestedAddons)
                    .matches
                    ? "✓ مطابق"
                    : "✕ غير مطابق"}
                </span>
              )}
            </div>
          )}

        {/* Quick Add-ons Selector Bar when holding a Lemonade Cup (Keys 1-4 or Tap) */}
        {!roundEnded &&
          !uiModalOpen &&
          !isMenuVisible &&
          heldItem.type === "lemonade_cup" && (
            <div
              style={{ touchAction: "none" }}
              className="pointer-events-auto flex flex-wrap items-center gap-1.5 rounded-2xl border-2 border-yellow-300 bg-white/95 p-1.5 shadow-xl"
            >
              {JUICE_ADDONS.map((addon) => {
                const active = Boolean(heldItem.addons?.includes(addon.id));
                const stock = addonStock[addon.id] ?? 0;
                const depleted = stock <= 0 && !active;
                return (
                  <button
                    key={addon.id}
                    type="button"
                    style={{ touchAction: "none" }}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      e.preventDefault();
                      onToggleCupAddon(addon.id);
                    }}
                    className={`flex cursor-pointer items-center gap-1 rounded-xl border-2 px-2.5 py-1 text-[11px] font-black transition active:scale-95 ${
                      active
                        ? "border-emerald-500 bg-emerald-500 text-white shadow"
                        : depleted
                          ? "border-red-200 bg-red-50 text-red-500"
                          : "border-amber-200 bg-amber-50 text-slate-900 hover:bg-amber-100"
                    }`}
                    title={`إضافة/إزالة ${addon.name} (زر ${addon.keyHint})`}
                  >
                    <span>{addon.icon}</span>
                    <span>{addon.name}</span>
                    <span
                      className={`rounded-full px-1 text-[10px] ${
                        active
                          ? "bg-black/20 text-white"
                          : depleted
                            ? "bg-red-200 text-red-700"
                            : "bg-amber-200 text-amber-950"
                      }`}
                    >
                      {stock}
                    </span>
                    {!showMobileControls && (
                      <kbd className="rounded bg-black/15 px-1 font-mono text-[9px]">
                        {addon.keyHint}
                      </kbd>
                    )}
                  </button>
                );
              })}
            </div>
          )}

        <div className="pointer-events-auto flex items-center gap-2">
          {roundEnded ? (
            <button
              type="button"
              onClick={onOpenRoundEnd}
              className="cursor-pointer rounded-2xl border-3 border-amber-300 bg-gradient-to-b from-amber-400 to-orange-500 px-4 py-2 text-xs font-black text-slate-950 shadow-xl transition hover:brightness-105 active:scale-95 sm:text-sm"
            >
              🏆 اكتملت الجولة — عرض الملخص / بدء جولة جديدة
            </button>
          ) : (
            <>
              <div className="rounded-2xl border-3 border-yellow-300 bg-white/95 px-3.5 py-1.5 text-xs font-black text-slate-900 shadow-lg sm:px-4 sm:py-2 sm:text-sm">
                {getHeldLabel(heldItem, carryLimit, equippedGearId)}
              </div>
              {Boolean(equippedGearId) && !showMobileControls && (
                <button
                  type="button"
                  onClick={onRotatePlacement}
                  className="cursor-pointer rounded-2xl border-2 border-sky-300 bg-sky-600/95 px-3 py-2 text-xs font-black text-white shadow-lg transition hover:bg-sky-500 active:scale-95"
                  title="تدوير الآلة قبل التثبيت (R)"
                >
                  🔄 تدوير <kbd className="rounded bg-black/20 px-1 font-mono">R</kbd>
                </button>
              )}
              {(heldItem.type !== "none" || Boolean(equippedGearId)) &&
                !showMobileControls && (
                  <button
                    type="button"
                    onClick={onTriggerDrop}
                    className="cursor-pointer rounded-2xl border-2 border-orange-300 bg-orange-500/95 px-3 py-2 text-xs font-black text-white shadow-lg transition hover:bg-orange-600 active:scale-95"
                    title={
                      heldItem.type !== "none"
                        ? `ترك العنصر على الأرض (${dropKeyLabel})`
                        : `إرجاع الغرض إلى طاولة الأغراض (${dropKeyLabel})`
                    }
                  >
                    ⬇️ {heldItem.type !== "none" ? "ترك" : "إرجاع"}{" "}
                    <kbd className="rounded bg-black/20 px-1 font-mono">
                      {dropKeyLabel}
                    </kbd>
                  </button>
                )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
