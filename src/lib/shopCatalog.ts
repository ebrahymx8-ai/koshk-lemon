import type {
  BranchDefinition,
  BranchId,
  BranchesMap,
  KioskLevelDefinition,
  ShopCategory,
  ShopItem,
  ShopItemId,
} from "@/types/game";

export const INITIAL_LEMON_PILE = 100000;
export const CUP_JUICE_COST_ML = 100;
export const BASE_PITCHER_JUICE_ML = 500;
export const BASE_CUP_PRICE_SAR = 10;
export const MAX_ROOM_PLAYERS = 3;
export const MAX_KIOSK_LEVEL = 5;
export const MAX_BRANCH_LEVEL = 5;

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
  staff: { label: "الموظفون", icon: "🧑‍🍳" },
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

  // === 2. أجهزة التحضير ===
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
    name: "عصارة يدوية",
    description: "تستخرج كمية عصير أكبر (+50%) من كل ليمونة مقطّعة.",
    price: 85,
    icon: "🍋",
    accent: "#eab308",
    effectLabel: "عصير +50%",
  },
  {
    id: "electric_juicer",
    category: "prep",
    name: "عصارة كهربائية",
    description: "عصر كهربائي سريع بمضاعفة كمية العصير (×2)!",
    price: 160,
    icon: "🔌",
    accent: "#3b82f6",
    effectLabel: "عصير مضاعف ×2",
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

  // === 4. الموظفون ===
  {
    id: "worker_gatherer",
    category: "staff",
    name: "عامل جلب ليمون من الجبل",
    description: "يجلب الليمون تلقائياً من الجبل ويحافظ على امتلاء المخزون والوعاء.",
    price: 200,
    icon: "🏃",
    accent: "#f97316",
    effectLabel: "توريد ليمون تلقائي",
  },
  {
    id: "worker_prep",
    category: "staff",
    name: "عامل تحضير وعصر",
    description: "يقطّع ويعصر الليمون تلقائياً ليملأ الوعاء بشكل متواصل.",
    price: 290,
    icon: "🧑‍🍳",
    accent: "#14b8a6",
    effectLabel: "تعبئة عصير تلقائية",
  },
  {
    id: "worker_cashier",
    category: "staff",
    name: "كاشير / بائع عند الكشك",
    description: "يقف عند الكشك ويبيع العصير للزبائن تلقائياً لدخل مستمر.",
    price: 380,
    icon: "💵",
    accent: "#ef4444",
    effectLabel: "بيع ودخل تلقائي",
  },
  {
    id: "worker_manager",
    category: "staff",
    name: "مدير وردية",
    description: "ينظّم الفريق ويضاعف دخل الموظفين (+50%) ويهدّئ الزبائن (+6 ثوانٍ).",
    price: 550,
    icon: "👔",
    accent: "#6366f1",
    effectLabel: "إنتاجية +50% • صبر +6ث",
  },

  // === 5. التسويق والجذب ===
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
];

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

export const BRANCH_DEFINITIONS: BranchDefinition[] = [
  {
    id: "north_street",
    name: "فرع الشارع الشمالي",
    description: "كشك فرعي نشيط على الرصيف المقابل للشارع الرئيسي.",
    openCost: 400,
    baseUpgradeCost: 220,
    workerCost: 260,
    baseIncomePerTick: 14,
    icon: "🏪",
    accent: "#ef4444",
    worldPosition: [-15, 0, 18.2],
    rotationY: Math.PI,
  },
  {
    id: "east_district",
    name: "فرع الحي الشرقي",
    description: "فرع مزدحم وسط بيوت الحي الشرقي بدخل تلقائي ممتاز.",
    openCost: 700,
    baseUpgradeCost: 360,
    workerCost: 380,
    baseIncomePerTick: 24,
    icon: "🏡",
    accent: "#3b82f6",
    worldPosition: [16.5, 0, 1.4],
    rotationY: 0,
  },
  {
    id: "station_branch",
    name: "فرع المحطة",
    description: "أكبر فروعك عند محطة الشارع الغربي بأعلى عائد دوري!",
    openCost: 1100,
    baseUpgradeCost: 520,
    workerCost: 540,
    baseIncomePerTick: 38,
    icon: "🚉",
    accent: "#10b981",
    worldPosition: [-18.5, 0, 1.4],
    rotationY: 0,
  },
];

export function createInitialBranches(): BranchesMap {
  return {
    north_street: { unlocked: false, level: 1, hasWorker: false },
    east_district: { unlocked: false, level: 1, hasWorker: false },
    station_branch: { unlocked: false, level: 1, hasWorker: false },
  };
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

export function getBranchDef(id: BranchId): BranchDefinition {
  const found = BRANCH_DEFINITIONS.find((b) => b.id === id);
  if (!found) {
    throw new Error(`Unknown branch: ${id}`);
  }
  return found;
}

export function getBranchUpgradeCost(id: BranchId, currentLevel: number): number {
  const def = getBranchDef(id);
  return Math.round(def.baseUpgradeCost * Math.pow(1.65, Math.max(0, currentLevel - 1)));
}

export function getBranchIncomePerTick(
  id: BranchId,
  state: { unlocked: boolean; level: number; hasWorker: boolean }
): number {
  if (!state.unlocked) return 0;
  const def = getBranchDef(id);
  const levelMult = 1 + (Math.max(1, state.level) - 1) * 0.6;
  const workerMult = state.hasWorker ? 1.85 : 1;
  return Math.round(def.baseIncomePerTick * levelMult * workerMult);
}

export function getCarryLimit(owned: ShopItemId[], kioskLevel = 1): number {
  let base = 2;
  if (owned.includes("double_scoop")) base = 24;
  else if (owned.includes("transport_cart")) base = 15;
  else if (owned.includes("medium_basket")) base = 9;
  else if (owned.includes("scoop")) base = 5;
  return base + getKioskLevelDef(kioskLevel).carryBonus;
}

export function getPlayerMoveSpeed(owned: ShopItemId[]): number {
  return owned.includes("transport_cart") ? 9.2 : 7.6;
}

export function getChopsRequired(owned: ShopItemId[]): number {
  return owned.includes("cutting_board") || owned.includes("fast_knives") ? 1 : 2;
}

export function getJuicePerLemonMl(owned: ShopItemId[]): number {
  let ml = 100;
  if (owned.includes("electric_juicer")) ml = 200;
  else if (owned.includes("manual_juicer")) ml = 150;
  if (owned.includes("fast_knives")) ml += 30;
  return ml;
}

export function getMaxPitcherJuiceMl(owned: ShopItemId[], kioskLevel = 1): number {
  let cap = BASE_PITCHER_JUICE_ML + getKioskLevelDef(kioskLevel).pitcherBonusMl;
  if (owned.includes("ice_mint_blender")) cap += 350;
  if (owned.includes("auto_cup_dispenser")) cap += 450;
  return cap;
}

export function getCupSellPrice(owned: ShopItemId[], kioskLevel = 1): number {
  let price = BASE_CUP_PRICE_SAR + getKioskLevelDef(kioskLevel).priceBonus;
  if (owned.includes("addon_ice")) price += 3;
  if (owned.includes("addon_mint")) price += 5;
  if (owned.includes("addon_honey")) price += 8;
  if (owned.includes("addon_luxury_bottles")) price += 14;
  if (owned.includes("ice_mint_blender")) price += 4;
  if (owned.includes("promo_campaign")) price += 4;
  return price;
}

export function getCustomerPatienceBonusSec(
  owned: ShopItemId[],
  kioskLevel = 1
): number {
  let bonus = getKioskLevelDef(kioskLevel).patienceBonusSec;
  if (owned.includes("loudspeaker")) bonus += 8;
  if (owned.includes("promo_campaign")) bonus += 12;
  if (owned.includes("worker_manager")) bonus += 6;
  return bonus;
}

export function getCustomerSpawnIntervalMs(owned: ShopItemId[]): number {
  let ms = 5000;
  if (owned.includes("neon_sign")) ms -= 800;
  if (owned.includes("loudspeaker")) ms -= 800;
  if (owned.includes("promo_campaign")) ms -= 900;
  return Math.max(2200, ms);
}
