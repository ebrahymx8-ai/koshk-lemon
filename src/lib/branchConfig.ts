import type { BranchDefinition, BranchId, BranchesMap } from "@/types/game";

export const DEFAULT_ACTIVE_BRANCH_ID: BranchId = "al_awali";

/**
 * إعدادات الأحياء والفروع (مكة المكرمة):
 * - العوالي (فرع البداية): أقل سعر + كثافة زبائن أقل.
 * - العزيزية (فرع الوسط): سعر متوسط + كثافة زبائن متوسطة.
 * - بطحاء قريش (فرع القمة): أعلى سعر + أعلى كثافة زبائن.
 */
export const BRANCH_DEFINITIONS: BranchDefinition[] = [
  {
    id: "al_awali",
    name: "العوالي",
    tierLabel: "فرع البداية",
    description: "حي هادئ ومناسب للبداية بسعر أساسي وتدفق زبائن مريح.",
    priceMultiplier: 1.0,
    customerRate: 0.85,
    maxQueueSize: 3,
    maxActiveCustomers: 3,
    openCost: 0,
    baseUpgradeCost: 220,
    workerCost: 250,
    baseIncomePerTick: 12,
    icon: "🌿",
    accent: "#10b981",
    worldPosition: [-15, 0, 18.2],
    rotationY: Math.PI,
  },
  {
    id: "al_aziziyah",
    name: "العزيزية",
    tierLabel: "فرع الوسط",
    description: "حي حيوي بسعر بيع أعلى (+45%) وكثافة زبائن متوسطة ونشيطة.",
    priceMultiplier: 1.45,
    customerRate: 1.4,
    maxQueueSize: 6,
    maxActiveCustomers: 6,
    openCost: 450,
    baseUpgradeCost: 360,
    workerCost: 380,
    baseIncomePerTick: 24,
    icon: "🏙️",
    accent: "#3b82f6",
    worldPosition: [16.5, 0, 1.4],
    rotationY: 0,
  },
  {
    id: "batha_quraish",
    name: "بطحاء قريش",
    tierLabel: "فرع القمة",
    description: "أقوى أحياء المدينة — أعلى سعر بيع (×2) وأعلى كثافة وطوابير زبائن!",
    priceMultiplier: 2.0,
    customerRate: 2.15,
    maxQueueSize: 9,
    maxActiveCustomers: 9,
    openCost: 900,
    baseUpgradeCost: 540,
    workerCost: 560,
    baseIncomePerTick: 40,
    icon: "👑",
    accent: "#ef4444",
    worldPosition: [-18.5, 0, 1.4],
    rotationY: 0,
  },
];

export function isValidBranchId(value: unknown): value is BranchId {
  return (
    value === "al_awali" ||
    value === "al_aziziyah" ||
    value === "batha_quraish"
  );
}

export function normalizeActiveBranchId(value: unknown): BranchId {
  return isValidBranchId(value) ? value : DEFAULT_ACTIVE_BRANCH_ID;
}

export function createInitialBranches(): BranchesMap {
  return {
    al_awali: { unlocked: true, level: 1, hasWorker: false },
    al_aziziyah: { unlocked: false, level: 1, hasWorker: false },
    batha_quraish: { unlocked: false, level: 1, hasWorker: false },
  };
}

export function getBranchDef(id: BranchId): BranchDefinition {
  const found = BRANCH_DEFINITIONS.find((b) => b.id === id);
  return found ?? BRANCH_DEFINITIONS[0];
}
