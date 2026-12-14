import { MODULE_ID, GRADES, ITEM_TYPES } from "./constants.js";
import { getRarityChoices } from "./rarity.js";
import { getStoredMaterials, sanitizeMaterial, saveMaterials } from "./registry.js";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const t = (key) => game.i18n.localize(key);

function toFormModel(material) {
  const types = Array.isArray(material.itemTypes)
    ? material.itemTypes
    : Object.entries(material.itemTypes ?? {})
        .filter(([, on]) => on)
        .map(([type]) => type);
  const grades = {};
  for (const key of GRADES) {
    const src = material.grades?.[key];
    grades[key] = {
      enabled: !!src?.enabled,
      level: src?.level ?? 0,
      price: src?.price ?? 0,
      pricePerBulk: src?.pricePerBulk ?? 0,
      rarity: src?.rarity ?? "common",
      hardness: src?.hardness ?? 0,
      hp: src?.hp ?? 0,
    };
  }
  return {
    id: material.id ?? "",
    label: material.label ?? "",
    description: material.description ?? "",
    types,
    grades,
  };
}

function blankMaterial() {
  return {
    id: "",
    label: "",
    description: "",
    itemTypes: ["weapon", "armor", "shield"],
    grades: { standard: { enabled: true, level: 8, price: 0, pricePerBulk: 0, rarity: "uncommon" } },
  };
}

export class MaterialsConfig extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: `${MODULE_ID}-config`,
    tag: "form",
    classes: ["pxm-config-app"],
    window: { title: "PF2EXM.Config.Title", icon: "fa-solid fa-gem", resizable: true },
    position: { width: 880, height: 720 },
    form: {
      handler: MaterialsConfig.onSubmit,
      submitOnChange: false,
      closeOnSubmit: true,
    },
    actions: {
      add: MaterialsConfig.onAdd,
      remove: MaterialsConfig.onRemove,
    },
  };

  static PARTS = {
    form: { template: `modules/${MODULE_ID}/templates/config.hbs`, scrollable: [".pxm-list"] },
  };

  constructor(...args) {
    super(...args);
    this.draft = structuredClone(getStoredMaterials().list);
  }

  /** Copy whatever is currently typed into the form back into the draft. */
  syncDraft() {
    if (!(this.element instanceof HTMLFormElement)) return;
    const data = foundry.utils.expandObject(new foundry.applications.ux.FormDataExtended(this.element).object);
    this.draft = Object.values(data.materials ?? {});
  }

  async _prepareContext() {
    const materials = this.draft.map((raw, index) => {
      const m = toFormModel(raw);
      const prefix = `materials.${index}`;
      const typeLabels = ITEM_TYPES.filter((key) => m.types.includes(key)).map((key) => t(`PF2EXM.ItemType.${key}`));
      return {
        index,
        typeLabels,
        gradeCount: GRADES.filter((key) => m.grades[key].enabled).length,
        id: m.id,
        label: m.label,
        description: m.description,
        prefix,
        types: ITEM_TYPES.map((key) => ({
          key,
          name: `${prefix}.itemTypes.${key}`,
          label: t(`PF2EXM.ItemType.${key}`),
          checked: m.types.includes(key),
        })),
        grades: GRADES.map((key) => {
          const g = m.grades[key];
          return {
            key,
            label: t(`PF2EXM.Grade.${key}`),
            prefix: `${prefix}.grades.${key}`,
            ...g,
            rarities: getRarityChoices(g.rarity).map(({ value, label }) => ({
              value,
              label,
              selected: g.rarity === value,
            })),
          };
        }),
      };
    });
    return { materials };
  }

  static onAdd() {
    this.syncDraft();
    this.draft.push(blankMaterial());
    this.render();
  }

  static onRemove(event, target) {
    this.syncDraft();
    this.draft.splice(Number(target.dataset.index), 1);
    this.render();
  }

  static async onSubmit(event, form, formData) {
    const data = foundry.utils.expandObject(formData.object);
    const entries = Object.values(data.materials ?? {});
    const clean = [];
    const used = new Set();
    let dropped = 0;
    for (const raw of entries) {
      // Unchecked boxes may be missing from the form data: treat anything but `true` as off.
      for (const key of GRADES) {
        if (raw.grades?.[key]) raw.grades[key].enabled = raw.grades[key].enabled === true;
      }
      const material = sanitizeMaterial(raw);
      if (!material) {
        // Fully blank cards are just discarded; partially filled ones are worth a warning.
        if (String(raw?.label ?? "").trim()) dropped++;
        continue;
      }
      let id = material.id;
      for (let n = 2; used.has(id); n++) id = `${material.id}-${n}`;
      material.id = id;
      used.add(id);
      clean.push(material);
    }
    await saveMaterials(clean);
    if (dropped) {
      ui.notifications.warn(game.i18n.format("PF2EXM.Config.Dropped", { count: dropped }));
    } else {
      ui.notifications.info(t("PF2EXM.Config.Saved"));
    }
  }
}
