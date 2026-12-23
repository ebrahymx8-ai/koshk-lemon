"use client";

import { useState } from "react";
import { isFirebaseConfigured } from "@/lib/firebase";
import { MAX_ROOM_PLAYERS } from "@/lib/shopCatalog";
import type { RoomState } from "@/types/game";

interface RoomModalProps {
  open: boolean;
  room: RoomState | null;
  playerName: string;
  onPlayerNameChange: (name: string) => void;
  onCreateRoom: () => Promise<void>;
  onJoinRoom: (code: string) => Promise<string | null>;
  onLeaveRoom: () => Promise<void>;
  onClose: () => void;
}

export function RoomModal({
  open,
  room,
  playerName,
  onPlayerNameChange,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onClose,
}: RoomModalProps) {
  const [joinCode, setJoinCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleCreate = async () => {
    setError(null);
    setBusy(true);
    try {
      await onCreateRoom();
    } finally {
      setBusy(false);
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const errMsg = await onJoinRoom(joinCode);
      if (errMsg) setError(errMsg);
      else setJoinCode("");
    } finally {
      setBusy(false);
    }
  };

  const handleLeave = async () => {
    setBusy(true);
    try {
      await onLeaveRoom();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      dir="rtl"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-3xl border-4 border-sky-400 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between bg-gradient-to-l from-sky-500 to-blue-600 px-6 py-4 text-white">
          <div>
            <h2 className="text-xl font-black">👥 اللعب الجماعي (2–3 لاعبين)</h2>
            <p className="text-xs font-bold text-sky-100">
              {isFirebaseConfigured
                ? "متصل بخدمة Firebase لمزامنة الغرفة والرصيد المشترك"
                : "وضع تجريبي محلي فوري (بدون الحاجة لمفاتيح Firebase)"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-white/20 text-lg font-black text-white hover:bg-white/30"
            aria-label="إغلاق"
          >
            ✕
          </button>
        </div>

        <div className="space-y-4 p-6">
          {/* Status chip */}
          <div
            className={`rounded-2xl border px-4 py-3 text-xs font-bold ${
              isFirebaseConfigured
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-amber-200 bg-amber-50 text-amber-900"
            }`}
          >
            {isFirebaseConfigured ? (
              <span>
                🟢 Firebase مُعدّ وجاهز! شارك رمز الغرفة (4 أرقام) مع أصدقائك
                للعب معاً برصيد مشترك.
              </span>
            ) : (
              <span>
                🟡 الوضع التجريبي المحلي نشط تلقائياً — يمكنك إنشاء غرفة أو
                الانضمام برمز من 4 أرقام ومشاركة الرصيد حتى بين نافذتين في نفس
                المتصفح! أضف مفاتيح{" "}
                <code className="rounded bg-amber-200/70 px-1 font-mono">
                  NEXT_PUBLIC_FIREBASE_*
                </code>{" "}
                لاحقاً للربط السحابي.
              </span>
            )}
          </div>

          {room ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between rounded-2xl border-2 border-sky-200 bg-sky-50 p-4">
                <div>
                  <div className="text-xs font-bold text-sky-700">
                    رمز الغرفة (Room Code)
                  </div>
                  <div className="font-mono text-3xl font-black tracking-[0.25em] text-slate-900">
                    {room.code}
                  </div>
                </div>
                <div className="text-left">
                  <div className="text-xs font-bold text-amber-700">
                    الرصيد المشترك للغرفة
                  </div>
                  <div className="text-2xl font-black text-amber-600">
                    {room.sharedBalance} ريال
                  </div>
                </div>
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between text-sm font-extrabold text-slate-700">
                  <span>اللاعبون في الغرفة</span>
                  <span className="rounded-full bg-sky-100 px-2.5 py-0.5 text-xs font-black text-sky-800">
                    {room.players.length} / {MAX_ROOM_PLAYERS}
                  </span>
                </div>
                <div className="space-y-2">
                  {room.players.map((p, idx) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5"
                    >
                      <div className="flex items-center gap-2.5">
                        <span
                          className="h-3.5 w-3.5 rounded-full"
                          style={{ backgroundColor: p.color }}
                        />
                        <span className="font-bold text-slate-900">{p.name}</span>
                      </div>
                      <span className="text-xs font-bold text-slate-500">
                        {idx === 0 ? "مضيف الغرفة" : "شريك"}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleLeave}
                  className="cursor-pointer rounded-xl bg-red-100 px-4 py-2 text-sm font-black text-red-700 hover:bg-red-200 disabled:opacity-50"
                >
                  مغادرة الغرفة
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="cursor-pointer rounded-xl bg-sky-600 px-5 py-2 text-sm font-black text-white hover:bg-sky-700"
                >
                  متابعة اللعب
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <label className="mb-1.5 block text-sm font-extrabold text-slate-700">
                  اسمك في الغرفة
                </label>
                <input
                  type="text"
                  value={playerName}
                  onChange={(e) => onPlayerNameChange(e.target.value)}
                  maxLength={20}
                  placeholder="مثال: أبو ليمون"
                  className="w-full rounded-xl border-2 border-slate-200 px-3.5 py-2.5 text-sm font-bold text-slate-900 outline-none focus:border-sky-500"
                />
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={handleCreate}
                className="w-full cursor-pointer rounded-2xl bg-gradient-to-l from-emerald-500 to-green-600 px-5 py-3 text-base font-black text-white shadow-md transition hover:brightness-105 active:scale-[0.99] disabled:opacity-50"
              >
                {busy ? "جاري إنشاء الغرفة..." : "✨ إنشاء غرفة جديدة (رمز 4 أرقام)"}
              </button>

              <div className="relative flex items-center py-1">
                <div className="flex-grow border-t border-slate-200" />
                <span className="mx-3 text-xs font-extrabold text-slate-400">
                  أو انضم لغرفة صديقك
                </span>
                <div className="flex-grow border-t border-slate-200" />
              </div>

              <form onSubmit={handleJoin} className="flex gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  value={joinCode}
                  onChange={(e) =>
                    setJoinCode(e.target.value.replace(/\D/g, "").slice(0, 4))
                  }
                  placeholder="رمز من 4 أرقام (مثلاً 4821)"
                  className="flex-1 rounded-xl border-2 border-slate-200 px-3.5 py-2.5 text-center font-mono text-base font-black tracking-widest text-slate-900 outline-none focus:border-sky-500"
                />
                <button
                  type="submit"
                  disabled={busy || joinCode.length !== 4}
                  className="cursor-pointer rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-black text-white hover:bg-sky-700 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500"
                >
                  انضمام
                </button>
              </form>

              {error && (
                <div className="rounded-xl bg-red-50 px-3.5 py-2 text-xs font-extrabold text-red-600">
                  {error}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
