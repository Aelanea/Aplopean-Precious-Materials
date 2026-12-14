/**
 * Optional rarity integration. Nothing here requires another module: it simply understands any
 * rarity registered in CONFIG.PF2E.rarityTraits (for example by Aplopean Rarities) and, when
 * Aplopean Rarities is active, uses its ordering to decide which rarity is "rarer".
 */
const RARITIES_MODULE = "aplopean-rarities";
const CORE_ORDER = { common: 13, uncommon: 6, rare: 5, unique: 4 }; // lower = rarer
const CORE_SLUGS = Object.keys(CORE_ORDER);

let orderCache = null;

/** slug -> order (lower number = rarer). */
function rarityOrders() {
  if (orderCache) return orderCache;
  const orders = { ...CORE_ORDER };
  let usable = true;
  if (game.modules?.get(RARITIES_MODULE)?.active) {
    try {
      const defaults = game.settings.get(RARITIES_MODULE, "defaultRarities") ?? {};
      const customs = game.settings.get(RARITIES_MODULE, "customRarities") ?? {};
      for (const [slug, data] of Object.entries({ ...defaults, ...customs })) {
        const order = Number(data?.order);
        if (Number.isFinite(order)) orders[slug] = order;
      }
    } catch {
      usable = false; // settings not ready yet: don't cache
    }
  }
  if (usable && game.ready) orderCache = orders;
  return orders;
}

export function invalidateRarityCache() {
  orderCache = null;
}

/** Should an item currently at `current` be raised to `wanted`? Never lowers. */
export function shouldRaiseRarity(current, wanted) {
  if (!wanted || wanted === current) return false;
  const orders = rarityOrders();
  const a = orders[current];
  const b = orders[wanted];
  if (a !== undefined && b !== undefined) return b < a;
  // A rarity we cannot rank (registered by some other module): anything beats Common.
  return current === "common";
}

/** Rarities that can be chosen for a grade: everything registered, plus the current value. */
export function getRarityChoices(current) {
  const registered = Object.entries(CONFIG.PF2E?.rarityTraits ?? {});
  const entries = registered.length
    ? registered.map(([value, label]) => ({ value, label: game.i18n.localize(String(label)) }))
    : CORE_SLUGS.map((value) => ({ value, label: value.charAt(0).toUpperCase() + value.slice(1) }));

  const orders = rarityOrders();
  entries.sort((x, y) => (orders[y.value] ?? -Infinity) - (orders[x.value] ?? -Infinity)); // common first
  if (current && !entries.some((e) => e.value === current)) {
    entries.push({ value: current, label: current });
  }
  return entries;
}
