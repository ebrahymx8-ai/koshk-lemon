import {
  BRANCH_DEFINITIONS,
  DEFAULT_ACTIVE_BRANCH_ID,
  createInitialBranches,
  getBranchDef,
  normalizeActiveBranchId,
} from "@/lib/branchConfig";
import type {
  AddonStockMap,
  BranchId,
  JuiceAddonDefinition,
  JuiceAddonId,
  KioskLevelDefinition,
  KioskSkinDefinition,
  KioskSkinId,
  RushHourState,
  ShiftQuestState,
  ShopCategory,
  ShopItem,
  ShopItemId,
} from "@/types/game";

export {
  BRANCH_DEFINITIONS,
  DEFAULT_ACTIVE_BRANCH_ID,
  createInitialBranches,
  getBranchDef,
  normalizeActiveBranchId,
};

export const INITIAL_LEMON_PILE = 100000;
export const CUP_JUICE_COST_ML = 100;
export const BASE_PITCHER_JUICE_ML = 500;
export const BASE_CUP_PRICE_SAR = 10;
export const MAX_ROOM_PLAYERS = 3;
export const MAX_KIOSK_LEVEL = 5;
export const MAX_BRANCH_LEVEL = 5;

export const JUICE_ADDONS: JuiceAddonDefinition[] = [
  {
    id: "ice",
    name: "ثلج",
    icon: "🧊",
    keyHint: "1",
    refillCost: 15,
    refillAmount: 12,
    orderPriceBonus: 3,
    accent: "#38bdf8",
  },
  {
    id: "mint",
    name: "نعناع",
    icon: "🌿",
    keyHint: "2",
    refillCost: 20,
    refillAmount: 12,
    orderPriceBonus: 4,
    accent: "#22c55e",
  },
  {
    id: "extra_sugar",
    name: "سكر إضافي",
    icon: "🍯",
    keyHint: "3",
    refillCost: 15,
    refillAmount: 12,
    orderPriceBonus: 3,
    accent: "#f59e0b",
  },
  {
    id: "lemon_slice",
    name: "شريحة ليمون",
    icon: "🍋",
    keyHint: "4",
    refillCost: 10,
    refillAmount: 12,
    orderPriceBonus: 2,
    accent: "#eab308",
  },
];

export function createInitialAddonStock(): AddonStockMap {
  return {
    ice: 6,
    mint: 5,
    extra_sugar: 5,
    lemon_slice: 8,
  };
}

export function getJuiceAddonDef(id: JuiceAddonId): JuiceAddonDefinition {
  return JUICE_ADDONS.find((a) => a.id === id) ?? JUICE_ADDONS[0];
}

export function normalizeAddonList(addons?: JuiceAddonId[]): JuiceAddonId[] {
  if (!Array.isArray(addons)) return [];
  const valid = new Set<JuiceAddonId>();
  for (const a of addons) {
    if (a === "ice" || a === "mint" || a === "extra_sugar" || a === "lemon_slice") {
      valid.add(a);
    }
  }
  return JUICE_ADDONS.map((d) => d.id).filter((id) => valid.has(id));
}

export function doAddonsMatchOrder(
  cupAddons: JuiceAddonId[] | undefined,
  requestedAddons: JuiceAddonId[]
): { matches: boolean; missing: JuiceAddonId[]; extra: JuiceAddonId[] } {
  const cupSet = new Set(normalizeAddonList(cupAddons));
  const reqSet = new Set(normalizeAddonList(requestedAddons));
  const missing: JuiceAddonId[] = [];
  const extra: JuiceAddonId[] = [];

  for (const r of reqSet) {
    if (!cupSet.has(r)) missing.push(r);
  }
  for (const c of cupSet) {
    if (!reqSet.has(c)) extra.push(c);
  }
  return { matches: missing.length === 0 && extra.length === 0, missing, extra };
}

export function getAddonsOrderBonusPrice(
  addons: JuiceAddonId[],
  activeBranchId: BranchId = DEFAULT_ACTIVE_BRANCH_ID
): number {
  const baseSum = normalizeAddonList(addons).reduce(
    (sum, id) => sum + getJuiceAddonDef(id).orderPriceBonus,
    0
  );
  if (baseSum <= 0) return 0;
  const branch = getBranchDef(activeBranchId);
  return Math.round(baseSum * branch.priceMultiplier);
}

export function formatLemonCount(count: number): string {
  return Math.max(0, Math.floor(count)).toLocaleString("en-US");
}

export function formatCompactLemonCount(count: number): string {
  const n = Math.max(0, Math.floor(count));
  if (n >= 1000) {
    const k = n / 1000;
    return `${Number.isInteger(k) ? k.toFixed(0) : k.toFixed(1)}K`;
  }
  return String(n);
}

export const SHOP_CATEGORY_LABELS: Record<
  ShopCategory,
  { label: string; icon: string }
> = {
  gathering: { label: "أدوات الجمع", icon: "🧺" },
  prep: { label: "أجهزة التحضير", icon: "⚙️" },
  addons: { label: "إضافات العصير", icon: "🧊" },
  marketing: { label: "التسويق والجذب", icon: "📢" },
};

export const SHOP_ITEMS: ShopItem[] = [
  // === 1. أدوات الجمع ===
  {
    id: "scoop",
    category: "gathering",
    name: "مغرفة يدوية",
    description: "التقط حتى 5 حبات ليمون دفعة واحدة من جبل الليمون.",
    price: 25,
    icon: "🥄",
    accent: "#f59e0b",
    effectLabel: "سعة الحمل: 5 ليمونات",
  },
  {
    id: "medium_basket",
    category: "gathering",
    name: "سلة متوسطة",
    description: "سلة خوص عملية تقلل عدد المشاوير إلى جبل الليمون.",
    price: 75,
    icon: "🧺",
    accent: "#d97706",
    effectLabel: "سعة الحمل: 9 ليمونات",
  },
  {
    id: "transport_cart",
    category: "gathering",
    name: "عربة نقل",
    description: "عربة خفيفة تحمل 15 ليمونة وتزيد سرعة مشيك بين الجبل والكشك.",
    price: 180,
    icon: "🛒",
    accent: "#ea580c",
    effectLabel: "حمل 15 + سرعة +18%",
  },
  {
    id: "double_scoop",
    category: "gathering",
    name: "مغرفة مزدوجة احترافية",
    description: "أكبر سعة جمع يدوية لحمل 24 ليمونة في مشوار واحد!",
    price: 320,
    icon: "⚡",
    accent: "#b45309",
    effectLabel: "سعة الحمل: 24 ليمونة",
  },

  // === 2. العصارات ومكمّلات السعة وأجهزة التحضير (كلها مقفلة افتراضياً owned: false) ===
  {
    id: "hand_juicer",
    category: "prep",
    name: "عصارة يدوية (Hand Juicer)",
    description: "مخروط عصر بسيط للبداية بسرعة هادئة وسعة صغيرة (+50 مل/ليمونة، سعة +150 مل).",
    price: 35,
    icon: "🍋",
    accent: "#eab308",
    effectLabel: "كبس 1 حبة • +50 مل • سعة +150 مل",
  },
  {
    id: "lever_press",
    category: "prep",
    name: "عصارة رافعة (Lever Press)",
    description: "ذراع علوي ينزل على الليمون مع أسطوانة شفافة يتناقص العصير فيها أثناء الصب.",
    price: 120,
    icon: "🔧",
    accent: "#f59e0b",
    effectLabel: "كبس 2 حبة • +90 مل • سعة +350 مل",
  },
  {
    id: "chopping_lever",
    category: "prep",
    name: "عصارة تقطيع وكبس (Chopping Lever)",
    description: "ضغط متعدد النقاط يعصر ويكبس 4 حبات دفعة واحدة بقوة عالية.",
    price: 260,
    icon: "⚙️",
    accent: "#10b981",
    effectLabel: "كبس 4 حبات • +130 مل • سعة +600 مل",
  },
  {
    id: "twin_press",
    category: "prep",
    name: "عصارة مزدوجة (Twin Press)",
    description: "عصارة صناعية مزدوجة عالية السرعة بأعلى إنتاجية لطلبات الذروة!",
    price: 480,
    icon: "🏭",
    accent: "#2563eb",
    effectLabel: "كبس 6 حبات • +180 مل • سعة +1000 مل",
  },
  {
    id: "lemonade_pail",
    category: "prep",
    name: "سطل الليمون (Lemonade Pail)",
    description: "سطل حفظ وتعبئة واسع يرفع سعة العصير +450 مل ويسرّع التعبئة.",
    price: 95,
    icon: "🪣",
    accent: "#facc15",
    effectLabel: "سعة +450 مل • تعبئة أسرع",
  },
  {
    id: "barrel_cart",
    category: "prep",
    name: "عربة البرميل (Barrel Cart)",
    description: "برميل خشبي متنقل على عجلات يزيد السعة +900 مل وسرعة الحركة +12%.",
    price: 240,
    icon: "🛢️",
    accent: "#b45309",
    effectLabel: "سعة +900 مل • حركة +12%",
  },
  {
    id: "gravity_pipe",
    category: "prep",
    name: "أنبوب الجاذبية (Gravity Pipe)",
    description: "أنبوب توزيع علوي شفاف يربط العصارة بالأكواب لرفع السعة +1200 مل وسرعة التوزيع.",
    price: 420,
    icon: "🧪",
    accent: "#06b6d4",
    effectLabel: "سعة +1200 مل • توزيع فوري",
  },
  {
    id: "table_lighting",
    category: "marketing",
    name: "إضاءة طاولة الأغراض",
    description: "مصابيح علوية دافئة فوق طاولة الأغراض تنير أدواتك بوضوح في العصر والليل.",
    price: 80,
    icon: "💡",
    accent: "#facc15",
    effectLabel: "إنارة دافئة لطاولة الأغراض",
  },
  {
    id: "seating_basic",
    category: "marketing",
    name: "جلسات الزبائن (مستوى 1)",
    description: "طاولة وكراسي مريحة بجانب الكشك يجلس عليها 3 زبائن فتبطئ نفاد صبرهم بنسبة 45%.",
    price: 140,
    icon: "🪑",
    accent: "#10b981",
    effectLabel: "3 مقاعد • صبر أبطأ 45%",
  },
  {
    id: "seating_deluxe",
    category: "marketing",
    name: "جلسات الزبائن الفاخرة (مستوى 2)",
    description: "توسيع الجلسات إلى 6 مقاعد بمظلات مضيئة فتبطئ نفاد صبر الجالسين بنسبة 58%!",
    price: 320,
    icon: "⛱️",
    accent: "#0ea5e9",
    effectLabel: "6 مقاعد • صبر أبطأ 58%",
  },
  {
    id: "cutting_board",
    category: "prep",
    name: "لوح تقطيع خشبي مطوّر",
    description: "لوح خشبي فاخر يقطّع الليمون بضغطة واحدة فقط.",
    price: 50,
    icon: "🪵",
    accent: "#10b981",
    effectLabel: "تقطيع فوري بضغطة",
  },
  {
    id: "fast_knives",
    category: "prep",
    name: "سكاكين سريعة",
    description: "شفرات حادة تقطّع بنظافة وتستخرج +30 مل عصير إضافي لكل ليمونة.",
    price: 110,
    icon: "🔪",
    accent: "#059669",
    effectLabel: "عصير +30 مل إضافي",
  },
  {
    id: "manual_juicer",
    category: "prep",
    name: "مخروط عصر إضافي",
    description: "قطعة عصر مساعدة تضيف +40 مل إضافي من كل ليمونة مقطّعة.",
    price: 85,
    icon: "🍋",
    accent: "#eab308",
    effectLabel: "عصير +40 مل إضافي",
  },
  {
    id: "electric_juicer",
    category: "prep",
    name: "محرك عصر كهربائي",
    description: "محرك كهربائي مساند يضاعف كفاءة العصر ويضيف +80 مل لكل حبة.",
    price: 160,
    icon: "🔌",
    accent: "#3b82f6",
    effectLabel: "عصير +80 مل إضافي",
  },
  {
    id: "ice_mint_blender",
    category: "prep",
    name: "خلاط ثلج ونعناع",
    description: "يخلط العصير بالثلج والنعناع لرفع سعة الوعاء وسعر الكوب.",
    price: 260,
    icon: "🌪️",
    accent: "#06b6d4",
    effectLabel: "وعاء +350 مل • +4 ريال/كوب",
  },
  {
    id: "auto_cup_dispenser",
    category: "prep",
    name: "موزع أكواب تلقائي",
    description: "يجهّز الأكواب باستمرار ويرفع سعة الوعاء إلى أقصاها.",
    price: 340,
    icon: "🥤",
    accent: "#0284c7",
    effectLabel: "وعاء +450 مل • خدمة أسرع",
  },

  // === 3. إضافات العصير (رفع سعر البيع) ===
  {
    id: "addon_ice",
    category: "addons",
    name: "مكعبات ثلج منعشة",
    description: "عصير بارد ومنعش يرفع سعر بيع كل كوب بمقدار 3 ريال.",
    price: 40,
    icon: "🧊",
    accent: "#38bdf8",
    effectLabel: "+3 ريال لكل كوب",
  },
  {
    id: "addon_mint",
    category: "addons",
    name: "أوراق نعناع طازج",
    description: "نكهة ليمون بالنعناع الأصلي تزيد سعر الكوب +5 ريال.",
    price: 90,
    icon: "🌿",
    accent: "#22c55e",
    effectLabel: "+5 ريال لكل كوب",
  },
  {
    id: "addon_honey",
    category: "addons",
    name: "سكر وعسل طبيعي",
    description: "تحلية طبيعية فاخرة تضيف +8 ريال لقيمة كل كوب.",
    price: 150,
    icon: "🍯",
    accent: "#f59e0b",
    effectLabel: "+8 ريال لكل كوب",
  },
  {
    id: "addon_luxury_bottles",
    category: "addons",
    name: "زجاجات فاخرة",
    description: "تقديم فاخر بزجاجات مميزة يرفع سعر البيع +14 ريال للكوب!",
    price: 280,
    icon: "🍾",
    accent: "#a855f7",
    effectLabel: "+14 ريال لكل كوب",
  },

  // === 4. التسويق والجذب ===
  {
    id: "neon_sign",
    category: "marketing",
    name: "لافتة مضيئة",
    description: "لافتة نيون مشرقة فوق الكشك تجذب الزبائن بشكل أسرع.",
    price: 120,
    icon: "✨",
    accent: "#eab308",
    effectLabel: "قدوم زبائن أسرع",
  },
  {
    id: "loudspeaker",
    category: "marketing",
    name: "مكبر صوت ترويجي",
    description: "نداءات ممتعة تجلب الزبائن وتزيد صبرهم أثناء الانتظار.",
    price: 220,
    icon: "📢",
    accent: "#ec4899",
    effectLabel: "صبر +8ث • جذب أسرع",
  },
  {
    id: "promo_campaign",
    category: "marketing",
    name: "عرض ترويجي للحي",
    description: "حملة دعائية ترفع الإقبال وتزيد صبر الزبائن (+12ث) وسعر البيع (+4 ريال).",
    price: 360,
    icon: "🎉",
    accent: "#f43f5e",
    effectLabel: "صبر +12ث • +4 ريال/كوب",
  },
  {
    id: "vip_billboard",
    category: "marketing",
    name: "لوحة إعلانية ليلية فاخرة",
    description: "لوحة مضيئة تجذب مفتّش البلدية (VIP) وترفع الإقبال الليلي (+12% فرصة VIP).",
    price: 260,
    icon: "🌟",
    accent: "#eab308",
    effectLabel: "فرصة VIP +12% • إقبال أعلى",
  },
  {
    id: "influencer_ads",
    category: "marketing",
    name: "حملة إعلانات المشاهير",
    description: "تغطية إعلامية واسعة تضاعف قدوم زبائن VIP (+16%) وتزيد البقشيش (+15%).",
    price: 450,
    icon: "📣",
    accent: "#8b5cf6",
    effectLabel: "فرصة VIP +16% • بقشيش +15%",
  },
];

export const KIOSK_SKINS: KioskSkinDefinition[] = [
  {
    id: "classic",
    name: "الكلاسيكي الأحمر",
    description: "مظلة حمراء وبيضاء تقليدية وطاولة خشبية دافئة.",
    price: 0,
    icon: "🎪",
    stripePrimary: "#ff2a3a",
    stripeSecondary: "#ffffff",
    counterColor: "#f59e0b",
    pillarColor: "#b45309",
    signColor: "#facc15",
    signEmissive: "#fde047",
  },
  {
    id: "royal_saudi",
    name: "الأخضر الملكي التراثي",
    description: "مظلة خضراء زمردية مع شرائط ذهبية ولافتة مضيئة فخمة.",
    price: 180,
    icon: "🌴",
    stripePrimary: "#059669",
    stripeSecondary: "#fef3c7",
    counterColor: "#047857",
    pillarColor: "#ca8a04",
    signColor: "#34d399",
    signEmissive: "#10b981",
  },
  {
    id: "coastal_jeddah",
    name: "ساحل جدة الأزرق",
    description: "ثيم بحري منعش بألوان الفيروز والأبيض ولافتة سماوية مضيئة.",
    price: 240,
    icon: "🌊",
    stripePrimary: "#0284c7",
    stripeSecondary: "#f0f9ff",
    counterColor: "#0369a1",
    pillarColor: "#0ea5e9",
    signColor: "#38bdf8",
    signEmissive: "#0ea5e9",
  },
  {
    id: "desert_sunset",
    name: "غروب العصر الذهبي",
    description: "ألوان دافئة متناغمة مع وقت العصر وإضاءة كهرمانية جذابة.",
    price: 300,
    icon: "🌇",
    stripePrimary: "#ea580c",
    stripeSecondary: "#ffedd5",
    counterColor: "#c2410c",
    pillarColor: "#9a3412",
    signColor: "#fb923c",
    signEmissive: "#f97316",
  },
  {
    id: "neon_boulevard",
    name: "بوليفارد النيون الليلي",
    description: "مظهر ليلي عصري بمظلة داكنة وإضاءة نيون بنفسجية وسماوية ساطعة.",
    price: 420,
    icon: "🎡",
    stripePrimary: "#7c3aed",
    stripeSecondary: "#1e1b4b",
    counterColor: "#312e81",
    pillarColor: "#4338ca",
    signColor: "#e879f9",
    signEmissive: "#d946ef",
  },
];

const VALID_SKIN_IDS = new Set<string>(KIOSK_SKINS.map((s) => s.id));

export function isValidKioskSkinId(value: unknown): value is KioskSkinId {
  return typeof value === "string" && VALID_SKIN_IDS.has(value);
}

export function getKioskSkinDef(id?: KioskSkinId | null): KioskSkinDefinition {
  const found = KIOSK_SKINS.find((s) => s.id === id);
  return found ?? KIOSK_SKINS[0];
}

export function createInitialRushHourState(): RushHourState {
  return {
    phase: "idle",
    priceMultiplier: 1,
    endsAt: 0,
  };
}

export function createShiftQuests(shiftNumber = 1): ShiftQuestState[] {
  const s = Math.max(1, Math.floor(shiftNumber));
  const cleanTarget = 4 + ((s - 1) % 3); // 4..6 cups with no angry walkouts
  const addonTarget = 3 + ((s - 1) % 2); // 3..4 custom add-on cups
  return [
    {
      id: `s${s}-clean`,
      kind: "clean_sales",
      title: `بع ${cleanTarget} أكواب بدون مغادرة غاضبة`,
      progress: 0,
      target: cleanTarget,
      reward: 65 + Math.min(45, (s - 1) * 10),
      completed: false,
      rewardClaimed: false,
    },
    {
      id: `s${s}-addons`,
      kind: "addon_sales",
      title: `سلّم ${addonTarget} طلبات بإضافات مخصصة`,
      progress: 0,
      target: addonTarget,
      reward: 80 + Math.min(50, (s - 1) * 10),
      completed: false,
      rewardClaimed: false,
    },
    {
      id: `s${s}-vip`,
      kind: "vip_serve",
      title: "أرضِ مفتّش البلدية (VIP) بطلب مطابق",
      progress: 0,
      target: 1,
      reward: 120 + Math.min(60, (s - 1) * 15),
      completed: false,
      rewardClaimed: false,
    },
  ];
}

export function getVipSpawnChance(
  owned: ShopItemId[],
  reputation: number,
  activeBranchId: BranchId = DEFAULT_ACTIVE_BRANCH_ID
): number {
  let chance = 0.12;
  if (owned.includes("neon_sign")) chance += 0.04;
  if (owned.includes("promo_campaign")) chance += 0.06;
  if (owned.includes("vip_billboard")) chance += 0.12;
  if (owned.includes("influencer_ads")) chance += 0.16;
  if (reputation >= 4.5) chance += 0.05;
  const branch = getBranchDef(activeBranchId);
  if (branch.priceMultiplier >= 2.0) chance += 0.04;
  return Math.max(0.08, Math.min(0.55, chance));
}

export const KIOSK_LEVELS: KioskLevelDefinition[] = [
  {
    level: 1,
    name: "المستوى 1 — كشك البداية",
    description: "مظلة مخططة كلاسيكية وطاولة تحضير يدوية.",
    cost: 0,
    priceBonus: 0,
    pitcherBonusMl: 0,
    carryBonus: 0,
    patienceBonusSec: 0,
    effectLabel: "المستوى الأساسي",
  },
  {
    level: 2,
    name: "المستوى 2 — كشك مضيء",
    description: "مظلة أعرض مع حبل إضاءة دافئة وسعة وعاء أكبر.",
    cost: 120,
    priceBonus: 3,
    pitcherBonusMl: 150,
    carryBonus: 1,
    patienceBonusSec: 3,
    effectLabel: "+3 ريال/كوب • إضاءة دافئة",
  },
  {
    level: 3,
    name: "المستوى 3 — واجهة عرض واسعة",
    description: "طاولة أوسع مع صناديق عرض ليمون طازج أمام الكشك.",
    cost: 280,
    priceBonus: 6,
    pitcherBonusMl: 300,
    carryBonus: 2,
    patienceBonusSec: 5,
    effectLabel: "+6 ريال/كوب • صناديق عرض",
  },
  {
    level: 4,
    name: "المستوى 4 — كشك الحي الفاخر",
    description: "مظلة مزدوجة بإضاءة ساطعة ورفوف عرض جانبية وجاذبية عالية.",
    cost: 520,
    priceBonus: 11,
    pitcherBonusMl: 500,
    carryBonus: 3,
    patienceBonusSec: 8,
    effectLabel: "+11 ريال/كوب • صبر +8ث",
  },
  {
    level: 5,
    name: "المستوى 5 — إمبراطورية الليمون",
    description: "تاج ذهبي مضيء ومظلة ضخمة وطاولة ملكية بأعلى عائد في الحي!",
    cost: 900,
    priceBonus: 18,
    pitcherBonusMl: 750,
    carryBonus: 5,
    patienceBonusSec: 12,
    effectLabel: "+18 ريال/كوب • التصميم الملكي",
  },
];

const VALID_SHOP_ITEM_IDS = new Set<string>(SHOP_ITEMS.map((item) => item.id));

export function isValidShopItemId(id: unknown): id is ShopItemId {
  return typeof id === "string" && VALID_SHOP_ITEM_IDS.has(id);
}

export function sanitizeOwnedUpgrades(input?: unknown[]): ShopItemId[] {
  if (!Array.isArray(input)) return [];
  const unique = new Set<ShopItemId>();
  for (const id of input) {
    if (isValidShopItemId(id)) {
      unique.add(id);
    }
  }
  return Array.from(unique);
}

/**
 * Prominent world scale for purchased machines & equipment when placed freely on the ground/plaza.
 */
export function getMachineWorldScale(itemId: ShopItemId): number {
  switch (itemId) {
    case "twin_press":
      return 2.85;
    case "chopping_lever":
    case "lever_press":
    case "gravity_pipe":
      return 2.65;
    case "barrel_cart":
    case "lemonade_pail":
    case "hand_juicer":
    case "electric_juicer":
    case "manual_juicer":
    case "ice_mint_blender":
    case "auto_cup_dispenser":
      return 2.45;
    default:
      return 2.0;
  }
}

export function getShopItem(id: ShopItemId): ShopItem {
  const found = SHOP_ITEMS.find((item) => item.id === id);
  if (!found) {
    throw new Error(`Unknown shop item: ${id}`);
  }
  return found;
}

export function getKioskLevelDef(level: number): KioskLevelDefinition {
  const clamped = Math.max(1, Math.min(MAX_KIOSK_LEVEL, Math.floor(level)));
  return KIOSK_LEVELS[clamped - 1] ?? KIOSK_LEVELS[0];
}

export function getBranchUpgradeCost(id: BranchId, currentLevel: number): number {
  const def = getBranchDef(id);
  return Math.round(def.baseUpgradeCost * Math.pow(1.65, Math.max(0, currentLevel - 1)));
}

/**
 * Bonus SAR added ONLY when a real cup is actually sold to a served customer.
 * Starter branch at level 1 without a worker gives +0 bonus so starting balance never changes passively.
 */
export function getBranchPerSaleBonus(
  id: BranchId,
  state: { unlocked: boolean; level: number; hasWorker?: boolean }
): number {
  if (!state.unlocked) return 0;
  const def = getBranchDef(id);
  const baseUnit =
    id === "al_awali" ? 0 : Math.max(2, Math.round(def.baseIncomePerTick / 6));
  const levelBonus = Math.max(0, state.level - 1) * 2;
  return baseUnit + levelBonus;
}

export function getTotalBranchesSaleBonus(
  branches?: Record<BranchId, { unlocked: boolean; level: number; hasWorker?: boolean }>
): number {
  if (!branches) return 0;
  return BRANCH_DEFINITIONS.reduce(
    (sum, def) => sum + getBranchPerSaleBonus(def.id, branches[def.id]),
    0
  );
}

export function getCarryLimit(owned: ShopItemId[], kioskLevel = 1): number {
  let base = 2;
  if (owned.includes("double_scoop")) base = 24;
  else if (owned.includes("transport_cart")) base = 15;
  else if (owned.includes("medium_basket")) base = 9;
  else if (owned.includes("scoop")) base = 5;
  return base + getKioskLevelDef(kioskLevel).carryBonus;
}

export type JuicerTierId =
  | "none"
  | "hand_juicer"
  | "lever_press"
  | "chopping_lever"
  | "twin_press";

export interface WorkshopPartMeta {
  id: ShopItemId;
  group: "juicer" | "accessory";
  subtitle: string;
  capacityBonusMl: number;
  batchSize: number;
  yieldBonusMl: number;
  speedRating: number; // 1..5 visual rating
}

export const WORKSHOP_PARTS: WorkshopPartMeta[] = [
  {
    id: "hand_juicer",
    group: "juicer",
    subtitle: "Hand Juicer — مخروط عصر يدوي للبداية",
    capacityBonusMl: 150,
    batchSize: 1,
    yieldBonusMl: 50,
    speedRating: 2,
  },
  {
    id: "lever_press",
    group: "juicer",
    subtitle: "Lever Press — ذراع كبس علوي + أسطوانة شفافة",
    capacityBonusMl: 350,
    batchSize: 2,
    yieldBonusMl: 90,
    speedRating: 3,
  },
  {
    id: "chopping_lever",
    group: "juicer",
    subtitle: "Chopping Lever — كبس وتقطيع متعدد النقاط",
    capacityBonusMl: 600,
    batchSize: 4,
    yieldBonusMl: 130,
    speedRating: 4,
  },
  {
    id: "twin_press",
    group: "juicer",
    subtitle: "Industrial Twin Press — عصارة مزدوجة عالية السرعة",
    capacityBonusMl: 1000,
    batchSize: 6,
    yieldBonusMl: 180,
    speedRating: 5,
  },
  {
    id: "lemonade_pail",
    group: "accessory",
    subtitle: "Lemonade Pail — سطل سعة إضافية وتعبئة سريعة",
    capacityBonusMl: 450,
    batchSize: 0,
    yieldBonusMl: 0,
    speedRating: 3,
  },
  {
    id: "barrel_cart",
    group: "accessory",
    subtitle: "Barrel Cart — برميل متنقل بسعة كبيرة وسرعة حركة",
    capacityBonusMl: 900,
    batchSize: 0,
    yieldBonusMl: 0,
    speedRating: 4,
  },
  {
    id: "gravity_pipe",
    group: "accessory",
    subtitle: "Gravity Pipe — أنبوب جاذبية للتعبئة والتوزيع السريع",
    capacityBonusMl: 1200,
    batchSize: 0,
    yieldBonusMl: 0,
    speedRating: 5,
  },
];

export function getActiveJuicerTier(owned: ShopItemId[]): JuicerTierId {
  if (owned.includes("twin_press")) return "twin_press";
  if (owned.includes("chopping_lever")) return "chopping_lever";
  if (owned.includes("lever_press")) return "lever_press";
  if (owned.includes("hand_juicer")) return "hand_juicer";
  return "none";
}

/**
 * Maximum cut lemons pressed in a single squeeze action.
 * Strictly 1 unless an advanced juicer tier is genuinely owned (`owned: true`).
 */
export function getJuicerBatchSize(owned: ShopItemId[]): number {
  const tier = getActiveJuicerTier(owned);
  switch (tier) {
    case "twin_press":
      return 6;
    case "chopping_lever":
      return 4;
    case "lever_press":
      return 2;
    case "hand_juicer":
    case "none":
      return 1;
  }
}

export function getPlayerMoveSpeed(owned: ShopItemId[]): number {
  let speed = 7.6;
  if (owned.includes("transport_cart")) speed += 1.6;
  if (owned.includes("barrel_cart")) speed += 0.9;
  return speed;
}

export function getChopsRequired(owned: ShopItemId[]): number {
  return owned.includes("cutting_board") ||
    owned.includes("fast_knives") ||
    owned.includes("chopping_lever") ||
    owned.includes("twin_press")
    ? 1
    : 2;
}

export function getJuicePerLemonMl(owned: ShopItemId[]): number {
  let ml = 100;
  const tier = getActiveJuicerTier(owned);
  if (tier === "twin_press") ml += 180;
  else if (tier === "chopping_lever") ml += 130;
  else if (tier === "lever_press") ml += 90;
  else if (tier === "hand_juicer") ml += 50;

  if (owned.includes("electric_juicer")) ml += 80;
  else if (owned.includes("manual_juicer")) ml += 40;
  if (owned.includes("fast_knives")) ml += 30;
  return ml;
}

export function getMaxPitcherJuiceMl(owned: ShopItemId[], kioskLevel = 1): number {
  let cap = BASE_PITCHER_JUICE_ML + getKioskLevelDef(kioskLevel).pitcherBonusMl;
  if (owned.includes("hand_juicer")) cap += 150;
  if (owned.includes("lever_press")) cap += 350;
  if (owned.includes("chopping_lever")) cap += 600;
  if (owned.includes("twin_press")) cap += 1000;
  if (owned.includes("lemonade_pail")) cap += 450;
  if (owned.includes("barrel_cart")) cap += 900;
  if (owned.includes("gravity_pipe")) cap += 1200;
  if (owned.includes("ice_mint_blender")) cap += 350;
  if (owned.includes("auto_cup_dispenser")) cap += 450;
  return cap;
}

export function getCupSellPrice(
  owned: ShopItemId[],
  kioskLevel = 1,
  activeBranchId: BranchId = DEFAULT_ACTIVE_BRANCH_ID,
  branches?: Record<BranchId, { unlocked: boolean; level: number; hasWorker: boolean }>
): number {
  let price = BASE_CUP_PRICE_SAR + getKioskLevelDef(kioskLevel).priceBonus;
  if (owned.includes("addon_ice")) price += 3;
  if (owned.includes("addon_mint")) price += 5;
  if (owned.includes("addon_honey")) price += 8;
  if (owned.includes("addon_luxury_bottles")) price += 14;
  if (owned.includes("ice_mint_blender")) price += 4;
  if (owned.includes("promo_campaign")) price += 4;
  price += getTotalBranchesSaleBonus(branches);
  const branch = getBranchDef(activeBranchId);
  return Math.max(1, Math.round(price * branch.priceMultiplier));
}

export function getCustomerPatienceBonusSec(
  owned: ShopItemId[],
  kioskLevel = 1
): number {
  let bonus = getKioskLevelDef(kioskLevel).patienceBonusSec;
  if (owned.includes("loudspeaker")) bonus += 8;
  if (owned.includes("promo_campaign")) bonus += 12;
  return bonus;
}

export function getCustomerSpawnIntervalMs(
  owned: ShopItemId[],
  activeBranchId: BranchId = DEFAULT_ACTIVE_BRANCH_ID,
  rushActive = false
): number {
  let ms = 5000;
  if (owned.includes("neon_sign")) ms -= 650;
  if (owned.includes("loudspeaker")) ms -= 650;
  if (owned.includes("promo_campaign")) ms -= 750;
  if (owned.includes("vip_billboard")) ms -= 550;
  if (owned.includes("influencer_ads")) ms -= 650;
  const branch = getBranchDef(activeBranchId);
  const baseMs = Math.max(1200, Math.round(Math.max(2000, ms) / branch.customerRate));
  return rushActive ? Math.max(750, Math.round(baseMs / 1.85)) : baseMs;
}

export function getBranchMaxQueueSize(
  activeBranchId: BranchId = DEFAULT_ACTIVE_BRANCH_ID
): number {
  return getBranchDef(activeBranchId).maxActiveCustomers;
}

export function getSeatingLevel(owned: ShopItemId[]): number {
  if (owned.includes("seating_deluxe")) return 2;
  if (owned.includes("seating_basic")) return 1;
  return 0;
}

export function getAvailableSeatCount(seatingLevel: number): number {
  if (seatingLevel >= 2) return 6;
  if (seatingLevel >= 1) return 3;
  return 0;
}
