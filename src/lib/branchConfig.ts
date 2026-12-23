import type { BranchDefinition, BranchId, BranchesMap } from "@/types/game";

export const DEFAULT_ACTIVE_BRANCH_ID: BranchId = "al_awali";

interface RawBranchSeed {
  id: BranchId;
  name: string;
  tierLabel: string;
  description: string;
  openCost: number;
  icon: string;
  accent: string;
}

const SAUDI_BRANCH_SEEDS: ReadonlyArray<RawBranchSeed> = [
  {
    id: "al_awali",
    name: "مكة المكرمة - العوالي",
    tierLabel: "الفرع الأساسي",
    description: "فرع البداية المفتوح تلقائياً — سعر أساسي وتدفق زبائن مريح للتأسيس.",
    openCost: 0,
    icon: "🌿",
    accent: "#10b981",
  },
  {
    id: "al_aziziyah",
    name: "مكة المكرمة - العزيزية",
    tierLabel: "المستوى 2",
    description: "شارع حيوي في مكة بسعر بيع أعلى وحركة زبائن متزايدة.",
    openCost: 1500,
    icon: "🏙️",
    accent: "#3b82f6",
  },
  {
    id: "batha_quraish",
    name: "مكة المكرمة - بطحاء قريش",
    tierLabel: "المستوى 3",
    description: "منطقة مزدحمة بطلب مستمر وسعر كوب مجزٍ.",
    openCost: 1600,
    icon: "🕌",
    accent: "#ef4444",
  },
  {
    id: "jeddah_obhur",
    name: "جدة - أبحر الشمالية",
    tierLabel: "المستوى 4",
    description: "إقبال مرتفع على العصير البارد قرب الواجهة الساحلية.",
    openCost: 1700,
    icon: "🌊",
    accent: "#0ea5e9",
  },
  {
    id: "jeddah_tahlia",
    name: "جدة - التحلية",
    tierLabel: "المستوى 5",
    description: "أشهر شوارع جدة الحيوية بعائد قوي وطابور نشيط.",
    openCost: 1800,
    icon: "✨",
    accent: "#6366f1",
  },
  {
    id: "taif_shafa",
    name: "الطائف - الشفا",
    tierLabel: "المستوى 6",
    description: "مصيف جبلي مزدحم بالزوار والعائلات على مدار اليوم.",
    openCost: 1900,
    icon: "⛰️",
    accent: "#22c55e",
  },
  {
    id: "madinah_central",
    name: "المدينة المنورة - المنطقة المركزية",
    tierLabel: "المستوى 7",
    description: "كثافة عالية جداً من الزوار وطلب متواصل على العصير المنعش.",
    openCost: 2000,
    icon: "🌴",
    accent: "#059669",
  },
  {
    id: "madinah_awali",
    name: "المدينة المنورة - العوالي",
    tierLabel: "المستوى 8",
    description: "حي راقٍ ونشيط يرفع قيمة البيع وسرعة الإقبال.",
    openCost: 2100,
    icon: "🏡",
    accent: "#14b8a6",
  },
  {
    id: "yanbu_royal",
    name: "ينبع - الهيئة الملكية",
    tierLabel: "المستوى 9",
    description: "واجهة بحرية منظمة وإقبال ثابت بسعر كوب مميز.",
    openCost: 2200,
    icon: "⚓",
    accent: "#0284c7",
  },
  {
    id: "riyadh_olaya",
    name: "الرياض - العليا",
    tierLabel: "المستوى 10",
    description: "قلب الأعمال في الرياض بأسعار مرتفعة وتدفق زبائن سريع.",
    openCost: 2300,
    icon: "🏢",
    accent: "#2563eb",
  },
  {
    id: "riyadh_boulevard",
    name: "الرياض - البوليفارد",
    tierLabel: "المستوى 11",
    description: "زحام ترفيهي ضخم يضاعف مبيعاتك وقيمة كل كوب.",
    openCost: 2400,
    icon: "🎡",
    accent: "#a855f7",
  },
  {
    id: "dammam_waterfront",
    name: "الدمام - الواجهة البحرية",
    tierLabel: "المستوى 12",
    description: "متنزه بحري واسع يجذب طوابير مستمرة طوال المساء.",
    openCost: 2500,
    icon: "🌅",
    accent: "#06b6d4",
  },
  {
    id: "khobar_corniche",
    name: "الخبر - الكورنيش",
    tierLabel: "المستوى 13",
    description: "كورنيش حيوي بقدرة شرائية عالية وإقبال متسارع.",
    openCost: 2600,
    icon: "🏖️",
    accent: "#f59e0b",
  },
  {
    id: "ahsa_hofuf",
    name: "الأحساء - الهفوف",
    tierLabel: "المستوى 14",
    description: "واحة النخيل والأسواق الشعبية النشيطة بطلب مرتفع.",
    openCost: 2700,
    icon: "🌴",
    accent: "#84cc16",
  },
  {
    id: "abha_soudah",
    name: "أبها - السودة",
    tierLabel: "المستوى 15",
    description: "وجهة سياحية مرتفعة تجلب زواراً كثيرين بأسعار مميزة.",
    openCost: 2800,
    icon: "☁️",
    accent: "#10b981",
  },
  {
    id: "khamis_waha",
    name: "خميس مشيط - الواحة",
    tierLabel: "المستوى 16",
    description: "مركز تجاري نشيط بكثافة زبائن عالية وعائد كبير.",
    openCost: 2900,
    icon: "🛍️",
    accent: "#f97316",
  },
  {
    id: "baha_raghadan",
    name: "الباحة - رغدان",
    tierLabel: "المستوى 17",
    description: "غابة رغدان السياحية بطلب قوي ومضاعف سعر مرتفع.",
    openCost: 3000,
    icon: "🌲",
    accent: "#16a34a",
  },
  {
    id: "tabuk_murooj",
    name: "تبوك - المروج",
    tierLabel: "المستوى 18",
    description: "حي حيوي متنامٍ يمنحك هامش ربح مرتفع جداً.",
    openCost: 3100,
    icon: "🏔️",
    accent: "#0ea5e9",
  },
  {
    id: "hail_muntazah",
    name: "حائل - المنتزه",
    tierLabel: "المستوى 19",
    description: "منطقة تجمع رئيسية بزحام قوي وأعلى وتيرة زبائن.",
    openCost: 3200,
    icon: "⭐",
    accent: "#eab308",
  },
  {
    id: "qassim_buraidah",
    name: "القصيم - بريدة",
    tierLabel: "القمة (20)",
    description: "فرع القمة الأعلى عائداً وزحاماً في جميع مناطق المملكة!",
    openCost: 3300,
    icon: "👑",
    accent: "#dc2626",
  },
];

// Spread all 20 branch mini-kiosks neatly along the outer neighborhood perimeter (no overlap)
function computeBranchWorldPlacement(index: number): {
  worldPosition: [number, number, number];
  rotationY: number;
} {
  const row = Math.floor(index / 10); // 0 = south/front side, 1 = west/east avenues
  const col = index % 10;
  if (row === 0) {
    const x = -27 + col * 6.0;
    return { worldPosition: [x, 0, 18.6], rotationY: Math.PI };
  }
  const side = col % 2 === 0 ? -1 : 1;
  const depthIdx = Math.floor(col / 2);
  const x = side < 0 ? -24.5 : 31.5;
  const z = -2.0 - depthIdx * 5.2;
  return { worldPosition: [x, 0, z], rotationY: side < 0 ? Math.PI / 2 : -Math.PI / 2 };
}

export const BRANCH_DEFINITIONS: BranchDefinition[] = SAUDI_BRANCH_SEEDS.map(
  (seed, index) => {
    const priceMultiplier =
      index === 0 ? 1.0 : Math.round((1.2 + index * 0.14) * 100) / 100;
    const customerRate =
      index === 0 ? 0.85 : Math.round((1.0 + index * 0.1) * 100) / 100;
    const maxActiveCustomers = Math.min(9, 3 + Math.floor((index + 1) / 3));
    const placement = computeBranchWorldPlacement(index);

    return {
      id: seed.id,
      name: seed.name,
      tierLabel: seed.tierLabel,
      description: seed.description,
      priceMultiplier,
      customerRate,
      maxQueueSize: maxActiveCustomers,
      maxActiveCustomers,
      openCost: seed.openCost,
      baseUpgradeCost: 240 + index * 70,
      workerCost: 0,
      baseIncomePerTick: 12 + index * 4,
      icon: seed.icon,
      accent: seed.accent,
      worldPosition: placement.worldPosition,
      rotationY: placement.rotationY,
    };
  }
);

const VALID_BRANCH_IDS = new Set<string>(BRANCH_DEFINITIONS.map((b) => b.id));

export function isValidBranchId(value: unknown): value is BranchId {
  return typeof value === "string" && VALID_BRANCH_IDS.has(value);
}

export function normalizeActiveBranchId(value: unknown): BranchId {
  return isValidBranchId(value) ? value : DEFAULT_ACTIVE_BRANCH_ID;
}

export function createInitialBranches(): BranchesMap {
  const map = {} as BranchesMap;
  for (const def of BRANCH_DEFINITIONS) {
    map[def.id] = {
      unlocked: def.id === DEFAULT_ACTIVE_BRANCH_ID,
      level: 1,
      hasWorker: false,
    };
  }
  return map;
}

export function getUnlockedBranchIds(branches: BranchesMap): BranchId[] {
  return BRANCH_DEFINITIONS.filter((def) => Boolean(branches[def.id]?.unlocked)).map(
    (def) => def.id
  );
}

export function getBranchDef(id: BranchId): BranchDefinition {
  const found = BRANCH_DEFINITIONS.find((b) => b.id === id);
  return found ?? BRANCH_DEFINITIONS[0];
}
