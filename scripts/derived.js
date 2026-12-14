import { MODULE_ID } from "./constants.js";
import { getApplied } from "./registry.js";

const PATCH_TYPES = ["weapon", "armor", "shield", "equipment", "consumable"];
const ACTIVE = Symbol(`${MODULE_ID}.active`);

const patched = new WeakSet();

/**
 * Wrap prepareDerivedData / getRollOptions of the PF2e physical item classes.
 * PF2e keeps its classes in CONFIG.PF2E.Item.documentClasses (CONFIG.Item.documentClass is a proxy).
 * Returns how many classes were newly patched.
 */
export function installDerivedPatches() {
  const registries = [CONFIG.PF2E?.Item?.documentClasses, CONFIG.Item?.documentClasses].filter(Boolean);
  let count = 0;
  for (const type of PATCH_TYPES) {
    const cls = registries.map((r) => r[type]).find(Boolean);
    if (!cls || patched.has(cls)) continue;
    patched.add(cls);
    patchClass(cls);
    count++;
  }
  return count;
}

function patchClass(cls) {
  const proto = cls.prototype;
  Object.defineProperty(proto, "__pxmPatched", { value: true, configurable: true });

  const originalDerived = proto.prepareDerivedData;
  if (typeof originalDerived === "function") {
    proto.prepareDerivedData = function (...args) {
      const outermost = !this[ACTIVE];
      this[ACTIVE] = true;
      let result;
      try {
        result = originalDerived.apply(this, args);
      } finally {
        if (outermost) this[ACTIVE] = false;
      }
      if (outermost) {
        try {
          applyMaterial(this);
        } catch (err) {
          console.error(`${MODULE_ID} | Failed to apply material to ${this.name}`, err);
        }
      }
      return result;
    };
  }

  const originalRollOptions = proto.getRollOptions;
  if (typeof originalRollOptions === "function") {
    proto.getRollOptions = function (...args) {
      const options = originalRollOptions.apply(this, args);
      try {
        const applied = getApplied(this);
        if (applied && Array.isArray(options)) {
          const prefix = typeof args[0] === "string" ? args[0] : "item";
          options.push(`${prefix}:material:${applied.material.id}`);
          options.push(`${prefix}:material:${applied.material.id}:${applied.gradeKey}`);
        }
      } catch (err) {
        console.error(`${MODULE_ID} | Failed to add roll options`, err);
      }
      return options;
    };
  }
}

function applyMaterial(item) {
  const applied = getApplied(item);
  if (!applied) return;
  const { grade } = applied;
  const system = item.system;

  // Level: floor, never lowers
  if (system.level && Number.isFinite(system.level.value)) {
    system.level.value = Math.max(system.level.value, grade.level);
  }

  // Rarity: the item takes the material's rarity (Common means "leave the item's own rarity alone")
  const traits = system.traits;
  if (traits && typeof traits.rarity === "string" && grade.rarity && grade.rarity !== "common") {
    traits.rarity = grade.rarity;
  }

  // Price: flat + per Bulk (items under 1 Bulk count as 1 Bulk)
  const bulk = Number(system.bulk?.value) || 0;
  const gp = grade.price + grade.pricePerBulk * Math.max(1, bulk);
  if (gp > 0 && system.price) addGold(system.price, gp);

  // Hardness / HP (shields, and anything else that has them)
  if (grade.hardness > 0 && typeof system.hardness === "number") {
    system.hardness = Math.max(system.hardness, grade.hardness);
  }
  if (grade.hp > 0 && system.hp && typeof system.hp.max === "number") {
    system.hp.max = Math.max(system.hp.max, grade.hp);
    if ("brokenThreshold" in system.hp) system.hp.brokenThreshold = Math.floor(system.hp.max / 2);
    if (typeof system.hp.value === "number") system.hp.value = Math.min(system.hp.value, system.hp.max);
  }
}

function addGold(price, gp) {
  const Coins = game.pf2e?.Coins;
  const current = price.value;
  if (current && typeof current.plus === "function") {
    price.value = current.plus(Coins ? new Coins({ gp }) : { gp });
  } else if (current && typeof current === "object") {
    current.gp = (Number(current.gp) || 0) + gp;
  }
}
