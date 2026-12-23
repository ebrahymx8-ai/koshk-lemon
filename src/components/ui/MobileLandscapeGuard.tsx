"use client";

import { useEffect, useSyncExternalStore } from "react";

type OrientationWithLock = ScreenOrientation & {
  lock?: (orientation: string) => Promise<void>;
};

export async function requestLandscapeFullscreen(): Promise<void> {
  if (typeof window === "undefined") return;
  try {
    const docEl = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    if (!document.fullscreenElement) {
      if (docEl.requestFullscreen) {
        await docEl.requestFullscreen();
      } else if (docEl.webkitRequestFullscreen) {
        await docEl.webkitRequestFullscreen();
      }
    }
  } catch {
    // Fullscreen may be blocked on some mobile browsers (e.g., iOS Safari)
  }

  try {
    const orientation = window.screen?.orientation as
      | OrientationWithLock
      | undefined;
    await orientation?.lock?.("landscape");
  } catch {
    // Orientation lock is not supported on all browsers; the portrait overlay guarantees landscape play
  }
}

function subscribeOrientation(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("resize", callback);
  window.addEventListener("orientationchange", callback);
  const mql = window.matchMedia("(orientation: portrait)");
  mql.addEventListener?.("change", callback);
  return () => {
    window.removeEventListener("resize", callback);
    window.removeEventListener("orientationchange", callback);
    mql.removeEventListener?.("change", callback);
  };
}

function getIsMobilePortraitSnapshot(): boolean {
  if (typeof window === "undefined") return false;
  const isCoarseOrTouch =
    window.matchMedia("(pointer: coarse)").matches ||
    "ontouchstart" in window ||
    navigator.maxTouchPoints > 0;
  const isCompactViewport = Math.min(window.innerWidth, window.innerHeight) <= 950;
  const isPortrait = window.innerHeight > window.innerWidth;
  return isCoarseOrTouch && isCompactViewport && isPortrait;
}

function getServerSnapshot(): boolean {
  return false;
}

interface MobileLandscapeGuardProps {
  onBlockedChange?: (blocked: boolean) => void;
}

export function MobileLandscapeGuard({
  onBlockedChange,
}: MobileLandscapeGuardProps) {
  const isBlocked = useSyncExternalStore(
    subscribeOrientation,
    getIsMobilePortraitSnapshot,
    getServerSnapshot
  );

  useEffect(() => {
    onBlockedChange?.(isBlocked);
  }, [isBlocked, onBlockedChange]);

  if (!isBlocked) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-gradient-to-b from-sky-500 via-sky-600 to-emerald-500 p-6 text-center text-white"
      dir="rtl"
    >
      <div className="w-full max-w-sm rounded-3xl border-4 border-yellow-300 bg-slate-950/85 p-7 shadow-2xl backdrop-blur-md">
        {/* Animated Phone Rotate Icon */}
        <div className="mx-auto mb-5 flex h-24 w-24 items-center justify-center rounded-3xl bg-yellow-400/15 ring-4 ring-yellow-300/60">
          <svg
            viewBox="0 0 64 64"
            className="h-16 w-16 text-yellow-300"
            fill="none"
            stroke="currentColor"
            strokeWidth="3.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            {/* Phone outline tilted toward landscape */}
            <rect
              x="20"
              y="10"
              width="24"
              height="40"
              rx="4"
              className="origin-center animate-pulse"
              transform="rotate(-24 32 30)"
            />
            <circle cx="32" cy="43" r="1.8" fill="currentColor" transform="rotate(-24 32 30)" />
            {/* Curved rotate arrow */}
            <path d="M48 16a18 18 0 0 1 6 16" className="text-emerald-300" stroke="#6ee7b7" />
            <polyline points="49 28 54 33 58 27" stroke="#6ee7b7" />
          </svg>
        </div>

        <h2 className="text-2xl font-black tracking-tight text-yellow-300">
          أدر الجوال بالعرض للعب
        </h2>
        <p className="mt-2 text-sm font-bold leading-relaxed text-slate-200">
          لعبة كشك ليمون ثلاثية الأبعاد مصممة للوضع الأفقي (Landscape) لتوفير
          أفضل تحكم باللمس ومجال رؤية واضح.
        </p>

        <button
          type="button"
          onClick={() => void requestLandscapeFullscreen()}
          className="mt-6 w-full cursor-pointer rounded-2xl border-2 border-yellow-200 bg-gradient-to-b from-yellow-300 to-amber-400 px-5 py-3 text-base font-black text-slate-950 shadow-lg transition active:scale-95"
        >
          🔄 بدء اللعب بالعرض / ملء الشاشة
        </button>

        <p className="mt-3 text-[11px] font-bold text-slate-400">
          إذا كان قفل التدوير مفعّلاً في جهازك، ألغِ قفل التدوير وأدر الجوال أفقياً.
        </p>
      </div>
    </div>
  );
}
