import { MODULE_ID, SETTING_KEY } from "./constants.js";
import { MaterialsConfig } from "./config-app.js";
import { installDerivedPatches } from "./derived.js";
import { registerSheetHooks } from "./sheet.js";
import { getMaterials, invalidateCache, registerRuntimeMaterial } from "./registry.js";
import { invalidateRarityCache } from "./rarity.js";

/** Re-prepare documents and re-render open sheets after the material list changes. */
function refreshEverything() {
  invalidateCache();
  invalidateRarityCache();
  try {
    game.items?.forEach((item) => item.reset?.());
    game.actors?.forEach((actor) => actor.reset?.());
    for (const token of canvas?.scene?.tokens ?? []) token.actor?.reset?.();

    const apps = [
      ...(foundry.applications?.instances?.values?.() ?? []),
      ...Object.values(ui.windows ?? {}),
    ];
    for (const app of apps) {
      const doc = app.document ?? app.item ?? app.object;
      if (doc?.documentName === "Item" || doc?.documentName === "Actor") app.render?.();
    }
  } catch (err) {
    console.error(`${MODULE_ID} | Refresh failed`, err);
  }
}

Hooks.once("init", () => {
  if (game.system.id !== "pf2e") return;

  game.settings.register(MODULE_ID, SETTING_KEY, {
    scope: "world",
    config: false,
    type: Object,
    default: { list: [] },
    onChange: refreshEverything,
  });

  game.settings.registerMenu(MODULE_ID, "manage", {
    name: "PF2EXM.Menu.Name",
    label: "PF2EXM.Menu.Label",
    hint: "PF2EXM.Menu.Hint",
    icon: "fa-solid fa-gem",
    type: MaterialsConfig,
    restricted: true,
  });

  installDerivedPatches();
  registerSheetHooks();

  const module = game.modules.get(MODULE_ID);
  if (module) {
    module.api = {
      /** Map of material id -> definition (stored + runtime). */
      getMaterials: () => new Map(getMaterials()),
      /** Register a non-persisted material from another module/macro. */
      registerMaterial: (definition) => {
        const material = registerRuntimeMaterial(definition);
        refreshEverything();
        return material;
      },
    };
  }
});

// If the system registered its classes late, patch them as soon as they exist and re-prepare documents.
for (const hook of ["setup", "ready"]) {
  Hooks.once(hook, () => {
    if (game.system.id !== "pf2e") return;
    const added = installDerivedPatches();
    if (added) refreshEverything();
    if (hook === "ready" && !added && !patchedAnything()) {
      console.warn(`${MODULE_ID} | Could not find PF2e item classes; price/level changes will not apply.`);
    }
  });
}

function patchedAnything() {
  return !!(CONFIG.PF2E?.Item?.documentClasses?.weapon?.prototype?.__pxmPatched);
}
