"use client";

import type { RoundSummary } from "@/types/game";

interface RoundEndModalProps {
  open: boolean;
  summary: RoundSummary | null;
  onStartNewRound: () => void;
  onClosePreview: () => void;
}

function formatDuration(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function RoundEndModal({
  open,
  summary,
  onStartNewRound,
  onClosePreview,
}: RoundEndModalProps) {
  if (!open || !summary) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm"
      dir="rtl"
    >
      <div className="w-full max-w-lg overflow-hidden rounded-3xl border-4 border-amber-400 bg-gradient-to-b from-amber-50 to-white shadow-2xl">
        {/* Celebratory Striped Header */}
        <div
          className="border-b-4 border-amber-500 px-6 py-5 text-center text-white"
          style={{
            backgroundImage:
              "repeating-linear-gradient(90deg, #ef4444 0px, #ef4444 26px, #dc2626 26px, #dc2626 52px)",
          }}
        >
          <div className="text-5xl drop-shadow">🏆🍋</div>
          <h2 className="mt-2 text-2xl font-black tracking-tight drop-shadow">
            اكتملت الجولة بنجاح!
          </h2>
          <p className="mt-1 text-sm font-bold text-amber-100">
            تم قطف واستهلاك جبل الليمون بالكامل (100,000 حبة)
          </p>
        </div>

        {/* Round Summary Grid */}
        <div className="space-y-4 p-6">
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-2xl border-2 border-amber-300 bg-amber-50 p-3.5 text-center">
              <div className="text-xs font-extrabold text-amber-800">
                💰 الرصيد النهائي
              </div>
              <div className="mt-1 text-2xl font-black text-amber-600">
                {summary.finalBalance.toLocaleString("en-US")} ريال
              </div>
            </div>

            <div className="rounded-2xl border-2 border-yellow-300 bg-yellow-50 p-3.5 text-center">
              <div className="text-xs font-extrabold text-yellow-800">
                🥤 الأكواب المباعة
              </div>
              <div className="mt-1 text-2xl font-black text-slate-900">
                {summary.cupsServed.toLocaleString("en-US")}
              </div>
            </div>

            <div className="rounded-2xl border-2 border-emerald-300 bg-emerald-50 p-3.5 text-center">
              <div className="text-xs font-extrabold text-emerald-800">
                🗺️ الفروع المفتوحة
              </div>
              <div className="mt-1 text-2xl font-black text-emerald-700">
                {summary.openBranchesCount} / 3
              </div>
            </div>

            <div className="rounded-2xl border-2 border-sky-300 bg-sky-50 p-3.5 text-center">
              <div className="text-xs font-extrabold text-sky-800">
                ⏱️ مدة الجولة
              </div>
              <div className="mt-1 font-mono text-2xl font-black text-sky-700">
                {formatDuration(summary.durationSec)}
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-center text-xs font-extrabold text-slate-600">
            ⛺ مستوى الكشك الختامي: المستوى {summary.kioskLevel} • 💾 تم حفظ ملخص
            الجولة محلياً
          </div>

          <div className="flex flex-col gap-2.5 pt-1 sm:flex-row">
            <button
              type="button"
              onClick={onStartNewRound}
              className="flex-1 cursor-pointer rounded-2xl border-2 border-emerald-300 bg-gradient-to-b from-emerald-400 to-emerald-600 px-5 py-3 text-base font-black text-white shadow-lg transition hover:brightness-105 active:scale-95"
            >
              🔄 بدء جولة جديدة (100,000 ليمونة)
            </button>
            <button
              type="button"
              onClick={onClosePreview}
              className="cursor-pointer rounded-2xl border-2 border-slate-300 bg-slate-100 px-4 py-3 text-sm font-black text-slate-700 transition hover:bg-slate-200 active:scale-95"
            >
              👁️ إغلاق / معاينة
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
