import { MODULE_ID, SETTING_KEY, FLAG, GRADES, ITEM_TYPES } from "./constants.js";

/** Materials registered at runtime through the module API (not persisted). */
const runtimeMaterials = new Map();
let cache = null;

export function slugify(text) {
  return String(text ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const num = (value, fallback = 0) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

/** Validate and normalise a material definition. Returns null if it is unusable. */
export function sanitizeMaterial(raw) {
  if (!raw || typeof raw !== "object") return null;
  const label = String(raw.label ?? "").trim();
  const id = slugify(raw.id || label);
  if (!label || !id) return null;

  const grades = {};
  for (const key of GRADES) {
    const src = raw.grades?.[key];
    if (!src || src.enabled === false) continue;
    grades[key] = {
      enabled: true,
      level: Math.max(0, Math.trunc(num(src.level))),
      price: Math.max(0, num(src.price)),
      pricePerBulk: Math.max(0, num(src.pricePerBulk)),
      rarity: typeof src.rarity === "string" && src.rarity.trim() ? src.rarity.trim() : "common",
      hardness: Math.max(0, Math.trunc(num(src.hardness))),
      hp: Math.max(0, Math.trunc(num(src.hp))),
    };
  }
  if (!Object.keys(grades).length) return null;

  const rawTypes = Array.isArray(raw.itemTypes)
    ? raw.itemTypes
    : Object.entries(raw.itemTypes ?? {})
        .filter(([, on]) => on)
        .map(([type]) => type);
  const itemTypes = ITEM_TYPES.filter((type) => rawTypes.includes(type));
  if (!itemTypes.length) return null;

  return { id, label, description: String(raw.description ?? "").trim(), itemTypes, grades };
}

/** Materials saved in the world setting (sanitised). */
export function getStoredMaterials() {
  let stored = [];
  try {
    stored = game.settings.get(MODULE_ID, SETTING_KEY)?.list ?? [];
  } catch {
    return { ok: false, list: [] };
  }
  const list = stored.map(sanitizeMaterial).filter(Boolean);
  return { ok: true, list };
}

/** All materials (stored + runtime), keyed by id. */
export function getMaterials() {
  if (cache) return cache;
  const { ok, list } = getStoredMaterials();
  const map = new Map(list.map((m) => [m.id, m]));
  for (const [id, material] of runtimeMaterials) if (!map.has(id)) map.set(id, material);
  if (ok) cache = map; // don't cache a failed early read
  return map;
}

export function invalidateCache() {
  cache = null;
}

export async function saveMaterials(list) {
  await game.settings.set(MODULE_ID, SETTING_KEY, { list });
}

export function registerRuntimeMaterial(raw) {
  const material = sanitizeMaterial(raw);
  if (!material) throw new Error(`${MODULE_ID} | Invalid material definition`);
  runtimeMaterials.set(material.id, material);
  invalidateCache();
  return material;
}

/** The custom material currently applied to an item, if any (and still valid for it). */
export function getApplied(item) {
  const flag = item?.flags?.[MODULE_ID]?.[FLAG];
  if (!flag?.slug) return null;
  const material = getMaterials().get(flag.slug);
  if (!material || !material.itemTypes.includes(item.type)) return null;
  const gradeKeys = Object.keys(material.grades);
  const gradeKey = material.grades[flag.grade] ? flag.grade : gradeKeys[0];
  return { material, gradeKey, grade: material.grades[gradeKey] };
}

/** Default grade when first applying a material. */
export function defaultGrade(material) {
  return material.grades.standard ? "standard" : Object.keys(material.grades)[0];
}
