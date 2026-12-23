"use client";

import { useState } from "react";
import { isFirebaseConfigured } from "@/lib/firebase";
import { normalizeRoomCode } from "@/lib/roomService";
import { MAX_ROOM_PLAYERS, getBranchDef } from "@/lib/shopCatalog";
import type { NearbyVoicePeer, RoomState, VoiceStatus } from "@/types/game";

export interface RoomExitNotice {
  tone: "kicked" | "closed";
  message: string;
}

interface RoomModalProps {
  open: boolean;
  room: RoomState | null;
  localPlayerId: string;
  playerName: string;
  micMuted: boolean;
  localSpeaking: boolean;
  localAudioLevel: number;
  audioBlocked: boolean;
  voiceStatus: VoiceStatus;
  proximityRange: number;
  loopbackTest: boolean;
  nearbyVoicePeers: NearbyVoicePeer[];
  exitNotice: RoomExitNotice | null;
  onDismissExitNotice: () => void;
  onPlayerNameChange: (name: string) => void;
  onToggleMicMute: () => void;
  onRetryMic: () => void;
  onResumeAudio: () => void;
  onProximityRangeChange: (range: number) => void;
  onToggleLoopbackTest: () => void;
  onCreateRoom: () => Promise<string | null>;
  onJoinRoom: (code: string) => Promise<string | null>;
  onLeaveRoom: () => Promise<void>;
  onKickPlayer: (targetPlayerId: string) => Promise<void>;
  onClose: () => void;
}

function getVoiceStatusText(
  status: VoiceStatus,
  room: RoomState | null,
  otherCount: number
): string {
  if (!room) {
    return "انضم إلى غرفة أو أنشئ غرفة لتفعيل الدردشة الصوتية التقاربية تلقائياً.";
  }
  if (status === "denied") {
    return "تم رفض إذن الميكروفون — يمكنك اللعب بشكل طبيعي أو إعادة طلب الإذن.";
  }
  if (status === "unavailable") {
    return "لم يتم العثور على ميكروفون متاح في هذا الجهاز (اللعبة تعمل بشكل طبيعي).";
  }
  if (status === "connecting") {
    return "جاري تفعيل الميكروفون وقناة الصوت التقاربي...";
  }
  if (otherCount === 0) {
    return "الميكروفون جاهز — بانتظار انضمام لاعب آخر للغرفة لتفعيل الصوت التقاربي.";
  }
  if (room.mode === "local") {
    return "الوضع المحلي نشط — يعمل الصوت التقاربي بين تبويبات المتصفح، مع خيار اختبار المايك أدناه.";
  }
  return "الدردشة الصوتية التقاربية نشطة تلقائياً عبر WebRTC عند الاقتراب من اللاعبين.";
}

function getConnectionStateBadge(state: RTCPeerConnectionState): {
  label: string;
  className: string;
} {
  switch (state) {
    case "connected":
      return { label: "🟢 connected", className: "bg-emerald-100 text-emerald-800" };
    case "connecting":
      return { label: "🟡 connecting", className: "bg-amber-100 text-amber-800" };
    case "failed":
      return { label: "🔴 failed", className: "bg-red-100 text-red-700" };
    case "disconnected":
      return { label: "🔴 disconnected", className: "bg-red-100 text-red-700" };
    case "closed":
      return { label: "⚫ closed", className: "bg-slate-200 text-slate-600" };
    default:
      return { label: "🟡 connecting", className: "bg-slate-100 text-slate-600" };
  }
}

function getMicStatusBadge(
  status: VoiceStatus,
  muted: boolean
): { label: string; className: string } {
  if (status === "denied") {
    return { label: "🚫 مرفوض من المتصفح", className: "bg-red-100 text-red-700" };
  }
  if (status === "unavailable") {
    return { label: "⚠️ لا يوجد مايك", className: "bg-amber-100 text-amber-800" };
  }
  if (muted) {
    return { label: "🔇 مكتوم", className: "bg-slate-200 text-slate-700" };
  }
  if (status === "active") {
    return { label: "🎙️ مفعّل", className: "bg-emerald-100 text-emerald-800" };
  }
  if (status === "connecting") {
    return { label: "🟡 جاري تفعيل المايك", className: "bg-amber-100 text-amber-800" };
  }
  return { label: "⚪ غير مفعّل", className: "bg-slate-100 text-slate-600" };
}

function VoiceLevelMeter({ level, active }: { level: number; active: boolean }) {
  const pct = Math.max(0, Math.min(100, Math.round(level)));
  return (
    <div
      className="flex items-center gap-1 rounded-full bg-slate-200/80 px-1.5 py-0.5"
      title={`مستوى التقاط الصوت: ${pct}%`}
    >
      <span className="text-[10px] leading-none">{active ? "🗣️" : "🎚️"}</span>
      <div className="h-2 w-12 overflow-hidden rounded-full bg-slate-300">
        <div
          className={`h-full rounded-full transition-all duration-100 ${
            pct >= 60
              ? "bg-emerald-500"
              : pct >= 14
                ? "bg-green-500"
                : "bg-slate-400"
          }`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="w-6 text-left font-mono text-[9px] font-black text-slate-700">
        {pct}%
      </span>
    </div>
  );
}

export function RoomModal({
  open,
  room,
  localPlayerId,
  playerName,
  micMuted,
  localSpeaking,
  localAudioLevel,
  audioBlocked,
  voiceStatus,
  proximityRange,
  loopbackTest,
  nearbyVoicePeers,
  exitNotice,
  onDismissExitNotice,
  onPlayerNameChange,
  onToggleMicMute,
  onRetryMic,
  onResumeAudio,
  onProximityRangeChange,
  onToggleLoopbackTest,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onKickPlayer,
  onClose,
}: RoomModalProps) {
  const [joinCode, setJoinCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [kickingId, setKickingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const isHost = Boolean(room && room.hostId === localPlayerId);
  const roomBranch = room ? getBranchDef(room.activeBranchId) : null;
  const otherPlayersCount = room
    ? room.players.filter((p) => p.id !== localPlayerId).length
    : 0;

  const handleCreate = async () => {
    setError(null);
    onDismissExitNotice();
    setBusy(true);
    try {
      const errMsg = await onCreateRoom();
      if (errMsg) setError(errMsg);
    } finally {
      setBusy(false);
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    onDismissExitNotice();
    const normalized = normalizeRoomCode(joinCode);
    if (normalized.length < 4) {
      setError("أدخل رمز غرفة صحيح (4 خانات على الأقل).");
      return;
    }
    setBusy(true);
    try {
      const errMsg = await onJoinRoom(normalized);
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

  const handleKick = async (targetId: string) => {
    setKickingId(targetId);
    try {
      await onKickPlayer(targetId);
    } finally {
      setKickingId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      dir="rtl"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border-4 border-sky-400 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between bg-gradient-to-l from-sky-500 to-blue-600 px-6 py-4 text-white">
          <div>
            <h2 className="text-xl font-black">👥 اللعب الجماعي والصوت التقاربي</h2>
            <p className="text-xs font-bold text-sky-100">
              {isFirebaseConfigured
                ? "متصل بخدمة Firebase لمزامنة الغرفة والصوت (2–3 لاعبين)"
                : "وضع تجريبي محلي فوري (بدون مفاتيح Firebase)"}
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

        <div className="space-y-4 overflow-y-auto p-6">
          {/* Exit Notice Banner (Kicked or Host Closed Room) */}
          {!room && exitNotice && (
            <div
              className={`flex items-start justify-between gap-3 rounded-2xl border-2 px-4 py-3 text-sm font-black shadow-sm ${
                exitNotice.tone === "kicked"
                  ? "border-red-400 bg-red-50 text-red-800"
                  : "border-amber-400 bg-amber-50 text-amber-950"
              }`}
            >
              <div className="flex items-center gap-2">
                <span className="text-lg">
                  {exitNotice.tone === "kicked" ? "🚫" : "🚪"}
                </span>
                <span>{exitNotice.message}</span>
              </div>
              <button
                type="button"
                onClick={onDismissExitNotice}
                className="cursor-pointer rounded-lg px-2 py-0.5 text-xs font-black opacity-75 hover:opacity-100"
                aria-label="إخفاء الإشعار"
              >
                ✕
              </button>
            </div>
          )}

          {/* Mode Status Chip */}
          <div
            className={`rounded-2xl border px-4 py-2.5 text-xs font-bold ${
              isFirebaseConfigured
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-amber-200 bg-amber-50 text-amber-900"
            }`}
          >
            {isFirebaseConfigured ? (
              <span>
                🟢 Firebase جاهز — شارك رمز الغرفة (4 أرقام) مع أصدقائك للعب
                برصيد مشترك وصوت تقاربي تلقائي.
              </span>
            ) : (
              <span>
                🟡 الوضع المحلي نشط تلقائياً بدون إعدادات Firebase — يمكنك فتح
                تبويب ثانٍ والانضمام بنفس رمز الغرفة لتجربة المزامنة والصوت
                التقاربي مباشرة.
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
                  {roomBranch && (
                    <div className="mt-1 text-xs font-extrabold text-sky-800">
                      {roomBranch.icon} الحي النشط: {roomBranch.name} ({roomBranch.tierLabel})
                    </div>
                  )}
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

              {/* Proximity Voice Status Card (inside RoomModal only) */}
              <div className="space-y-2.5 rounded-2xl border-2 border-emerald-200 bg-emerald-50/70 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-black text-emerald-950">
                    🎙️ الدردشة الصوتية التقاربية
                  </span>
                  <div className="flex items-center gap-1.5">
                    {(voiceStatus === "denied" || voiceStatus === "unavailable") && (
                      <button
                        type="button"
                        onClick={onRetryMic}
                        className="cursor-pointer rounded-lg bg-amber-400 px-2.5 py-1 text-[11px] font-black text-slate-950 hover:bg-amber-300"
                      >
                        إعادة المحاولة
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={onToggleMicMute}
                      className={`cursor-pointer rounded-lg px-3 py-1 text-xs font-black text-white ${
                        micMuted
                          ? "bg-red-500 hover:bg-red-600"
                          : "bg-emerald-600 hover:bg-emerald-700"
                      }`}
                    >
                      {micMuted ? "🔇 المايك مكتوم" : "🎙️ المايك مفتوح"}
                    </button>
                  </div>
                </div>

                <p className="text-xs font-bold text-slate-700">
                  {getVoiceStatusText(voiceStatus, room, otherPlayersCount)}
                </p>

                {/* Explicit Audio Unlock Trigger for Mobile / Browser Autoplay Policy */}
                {(audioBlocked || otherPlayersCount > 0) && (
                  <button
                    type="button"
                    onClick={onResumeAudio}
                    className={`w-full cursor-pointer rounded-xl px-3 py-1.5 text-xs font-black transition active:scale-[0.99] ${
                      audioBlocked
                        ? "animate-pulse bg-amber-400 text-slate-950 shadow hover:bg-amber-300"
                        : "bg-white text-emerald-800 ring-1 ring-emerald-300 hover:bg-emerald-50"
                    }`}
                  >
                    {audioBlocked
                      ? "🔊 المتصفح حجب الصوت تلقائياً — اضغط هنا لتفعيل سماع اللاعبين"
                      : "🔊 تنشيط سماعة الغرفة (فك حظر الصوت)"}
                  </button>
                )}

                <div className="flex items-center justify-between gap-3 pt-1 text-xs font-extrabold text-slate-700">
                  <span>مدى سماع الصوت: {proximityRange} وحدة</span>
                  <input
                    type="range"
                    min={6}
                    max={24}
                    step={1}
                    value={proximityRange}
                    onChange={(e) => onProximityRangeChange(Number(e.target.value))}
                    className="w-32 accent-emerald-600"
                  />
                </div>

                {room.mode === "local" && voiceStatus === "active" && (
                  <div className="flex items-center justify-between border-t border-emerald-200 pt-2">
                    <span className="text-[11px] font-bold text-slate-600">
                      اختبار صوت الميكروفون محلياً (Loopback):
                    </span>
                    <button
                      type="button"
                      onClick={onToggleLoopbackTest}
                      className={`cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-black ${
                        loopbackTest
                          ? "bg-amber-400 text-slate-950"
                          : "bg-white text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50"
                      }`}
                    >
                      {loopbackTest ? "إيقاف الاختبار" : "تجربة الصوت"}
                    </button>
                  </div>
                )}
              </div>

              {/* Player Roster with Live Proximity Voice Indicator */}
              <div>
                <div className="mb-2 flex items-center justify-between text-sm font-extrabold text-slate-700">
                  <span>اللاعبون في الغرفة</span>
                  <span className="rounded-full bg-sky-100 px-2.5 py-0.5 text-xs font-black text-sky-800">
                    {room.players.length} / {MAX_ROOM_PLAYERS}
                  </span>
                </div>
                <div className="space-y-2">
                  {room.players.map((p) => {
                    const isSelf = p.id === localPlayerId;
                    const isPlayerHost = p.id === room.hostId;
                    const peer = nearbyVoicePeers.find((n) => n.playerId === p.id);
                    return (
                      <div
                        key={p.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5"
                      >
                        <div className="flex items-center gap-2.5">
                          <span
                            className="relative h-3.5 w-3.5 rounded-full"
                            style={{ backgroundColor: p.color }}
                          >
                            <span
                              className={`absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full border border-white ${
                                p.online ? "bg-emerald-500" : "bg-slate-400"
                              }`}
                            />
                          </span>
                          <span className="font-bold text-slate-900">
                            {p.name} {isSelf ? "(أنت)" : ""}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {isSelf ? (
                            <>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[11px] font-black ${
                                  getMicStatusBadge(voiceStatus, micMuted).className
                                }`}
                              >
                                {getMicStatusBadge(voiceStatus, micMuted).label}
                              </span>
                              <VoiceLevelMeter
                                level={micMuted ? 0 : localAudioLevel}
                                active={localSpeaking}
                              />
                              {(voiceStatus === "denied" ||
                                voiceStatus === "unavailable" ||
                                voiceStatus === "idle") && (
                                <button
                                  type="button"
                                  onClick={onRetryMic}
                                  className="cursor-pointer rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-black text-slate-950 hover:bg-amber-300"
                                >
                                  تفعيل المايك
                                </button>
                              )}
                            </>
                          ) : peer ? (
                            <>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[11px] font-black ${
                                  getMicStatusBadge(peer.micStatus, peer.micMuted).className
                                }`}
                              >
                                {getMicStatusBadge(peer.micStatus, peer.micMuted).label}
                              </span>
                              <VoiceLevelMeter
                                level={peer.micMuted ? 0 : peer.audioLevel}
                                active={peer.speaking}
                              />
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
                                  getConnectionStateBadge(peer.connectionState).className
                                }`}
                              >
                                {getConnectionStateBadge(peer.connectionState).label}
                              </span>
                              <span className="text-[10px] font-bold text-slate-500">
                                ({peer.distance.toFixed(1)}م)
                              </span>
                              {peer.audioBlocked && (
                                <button
                                  type="button"
                                  onClick={onResumeAudio}
                                  className="cursor-pointer rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-black text-slate-950 hover:bg-amber-300"
                                >
                                  🔇 اضغط للتشغيل
                                </button>
                              )}
                            </>
                          ) : (
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-black text-slate-500">
                              🟡 connecting
                            </span>
                          )}
                          <span className="text-[11px] font-bold text-slate-500">
                            {isPlayerHost ? "مضيف" : "شريك"}
                          </span>
                          {isHost && !isSelf && (
                            <button
                              type="button"
                              disabled={kickingId === p.id}
                              onClick={() => handleKick(p.id)}
                              className="cursor-pointer rounded-lg bg-red-500 px-2.5 py-1 text-xs font-black text-white transition hover:bg-red-600 active:scale-95 disabled:opacity-50"
                            >
                              {kickingId === p.id ? "جاري الطرد..." : "طرد"}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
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
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                  maxLength={8}
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="أدخل رمز الغرفة (مثلاً 4821)"
                  className="flex-1 rounded-xl border-2 border-slate-200 px-3.5 py-2.5 text-center font-mono text-base font-black tracking-widest text-slate-900 uppercase outline-none focus:border-sky-500"
                />
                <button
                  type="submit"
                  disabled={busy || normalizeRoomCode(joinCode).length < 4}
                  className="cursor-pointer rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-black text-white hover:bg-sky-700 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500"
                >
                  {busy ? "جاري..." : "انضمام"}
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
