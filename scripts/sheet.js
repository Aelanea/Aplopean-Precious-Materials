import { MODULE_ID, FLAG, OPTION_PREFIX } from "./constants.js";
import { getMaterials, getApplied, defaultGrade } from "./registry.js";

const INTERNAL = "internalUpdate";
const reported = new Set();

export function registerSheetHooks() {
  // Cover ApplicationV1 and ApplicationV2 item sheets; the handler is idempotent.
  for (const name of [
    "renderItemSheet",
    "renderItemSheetPF2e",
    "renderItemSheetV2",
    "renderDocumentSheetV2",
    "renderApplicationV2",
    "renderApplication",
  ]) {
    Hooks.on(name, onRenderSheet);
  }
  Hooks.on("preUpdateItem", onPreUpdateItem);
}

const makeValue = (slug, grade) => `${OPTION_PREFIX}${slug}:${grade}`;
function parseValue(value) {
  if (typeof value !== "string" || !value.startsWith(OPTION_PREFIX)) return null;
  const [slug, grade] = value.slice(OPTION_PREFIX.length).split(":");
  return slug ? { slug, grade } : null;
}

function rootElement(app, html) {
  const candidate = html instanceof HTMLElement ? html : (html?.[0] ?? app.element);
  if (candidate instanceof HTMLElement) return candidate;
  return candidate?.[0] instanceof HTMLElement ? candidate[0] : null;
}

const NATIVE_MATERIAL_WORDS = ["adamantine", "cold iron", "silver", "dawnsilver", "djezet", "duskwood"];

/** Find the material dropdown, tolerating differences in field naming between system versions. */
function findMaterialSelect(root) {
  const selects = [...root.querySelectorAll("select")];
  const named = selects.find((s) => /^system\.(material\.type|preciousMaterial(\.value)?)$/.test(s.name));
  if (named) return named;
  const byName = selects.find((s) => /material/i.test(s.name) && !/grade/i.test(s.name));
  if (byName) return byName;
  // Fall back to content: the select that lists the system's materials.
  return selects.find((s) => {
    const labels = [...s.querySelectorAll("optgroup")].map((g) => g.label.toLowerCase());
    const values = [...s.options].map((o) => o.value.toLowerCase());
    return (
      NATIVE_MATERIAL_WORDS.filter((w) => labels.includes(w)).length >= 2 ||
      values.some((v) => /^(silver|cold-iron|adamantine)/.test(v))
    );
  });
}

function onRenderSheet(app, html) {
  try {
    const item = app.document ?? app.item ?? app.object;
    if (item?.documentName !== "Item" || !item.isOwner) return;
    if (!item.isOfType?.("physical")) return;
    const root = rootElement(app, html);
    if (!root) return;
    if (!tryInject(root, item, app)) watchForSelect(root, item, app);
  } catch (err) {
    console.error(`${MODULE_ID} | Failed to extend item sheet`, err);
  }
}

function report(item, app, root, select) {
  if (reported.has(item.type)) return;
  reported.add(item.type);
  console.info(`${MODULE_ID} | ${item.type} sheet`, {
    sheetClass: app.constructor?.name,
    materialSelectFound: !!select,
    selectName: select?.name ?? null,
    customMaterialsForType: [...getMaterials().values()].filter((m) => m.itemTypes.includes(item.type)).length,
    customMaterialsTotal: getMaterials().size,
    selectsOnSheet: [...root.querySelectorAll("select")].map((s) => s.name || "(unnamed)"),
  });
}

function tryInject(root, item, app) {
  const select = findMaterialSelect(root);
  if (!select) return false;
  injectDropdown(select, item);
  report(item, app, root, select);
  return true;
}

/** Some sheets build their tabs after the first render; wait briefly for the dropdown. */
function watchForSelect(root, item, app) {
  if (root.__pxmObserver) return;
  const finish = (observer) => {
    observer.disconnect();
    root.__pxmObserver = null;
  };
  const observer = new MutationObserver(() => {
    try {
      if (tryInject(root, item, app)) finish(observer);
    } catch (err) {
      console.error(`${MODULE_ID} | Failed to extend item sheet`, err);
      finish(observer);
    }
  });
  root.__pxmObserver = observer;
  observer.observe(root, { childList: true, subtree: true });
  setTimeout(() => {
    if (root.__pxmObserver !== observer) return;
    finish(observer);
    report(item, app, root, null);
  }, 4000);
}

/** A disabled, non-selectable entry used as a heading / separator inside the dropdown. */
function divider(text) {
  const option = document.createElement("option");
  option.disabled = true;
  option.dataset.pxm = "1";
  option.textContent = `\u2500\u2500 ${text} \u2500\u2500`;
  return option;
}

function injectDropdown(select, item) {
  // Rebuild our options each render so they always match the current registry.
  select.querySelectorAll("[data-pxm]").forEach((el) => el.remove());

  const materials = [...getMaterials().values()].filter((m) => m.itemTypes.includes(item.type));
  if (materials.length) {
    const block = [];
    block.push(divider(game.i18n.localize("PF2EXM.Sheet.CustomHeader")));
    for (const material of materials) {
      // One group per material with one entry per grade, like the system's own entries.
      const group = document.createElement("optgroup");
      group.label = material.label;
      group.dataset.pxm = "1";
      for (const gradeKey of Object.keys(material.grades)) {
        const option = document.createElement("option");
        option.value = makeValue(material.id, gradeKey);
        option.textContent = `${material.label} (${game.i18n.localize(`PF2EXM.Grade.${gradeKey}`)})`;
        if (material.description) option.title = material.description;
        group.append(option);
      }
      block.push(group);
    }
    block.push(divider(game.i18n.localize("PF2EXM.Sheet.DefaultHeader")));

    // Place the block at the very top, right after the empty "none" entry if there is one.
    const first = select.options[0];
    if (first && first.value === "") first.after(...block);
    else select.prepend(...block);
  }

  // While a custom material is applied the select must not post into the system's data fields,
  // so take its name off; it is restored the moment a normal value is chosen.
  const applied = getApplied(item);
  if (select.name) select.dataset.pxmName = select.name;
  if (applied) {
    select.value = makeValue(applied.material.id, applied.gradeKey);
    select.removeAttribute("name");
  } else if (!select.name && select.dataset.pxmName) {
    select.name = select.dataset.pxmName;
  }

  if (!select.dataset.pxmBound) {
    select.dataset.pxmBound = "1";
    // Capture phase on the target so we run before the system's own change handling.
    select.addEventListener("change", (event) => onMaterialChange(event, item), true);
  }
}

/** Updates that empty the system's own material fields (only those that exist on this item). */
function nativeMaterialNulls(item) {
  const nulls = {};
  const source = item._source?.system?.material;
  if (source && typeof source === "object") {
    if ("type" in source) nulls["system.material.type"] = null;
    if ("grade" in source) nulls["system.material.grade"] = null;
  }
  return nulls;
}

async function onMaterialChange(event, item) {
  const select = event.currentTarget;
  const picked = parseValue(select.value);

  if (!picked) {
    // A normal value: give the select its name back.
    if (!select.name && select.dataset.pxmName) select.name = select.dataset.pxmName;
    const hasCustom = !!item.flags?.[MODULE_ID]?.[FLAG];
    if (!hasCustom) return;

    if (select.value === "") {
      // "None": the system sees no change (its value is already empty), so remove the custom
      // material ourselves in one update.
      event.stopPropagation();
      event.stopImmediatePropagation();
      event.preventDefault();
      await item.update(
        { [`flags.${MODULE_ID}.-=${FLAG}`]: null, ...nativeMaterialNulls(item) },
        { [MODULE_ID]: { [INTERNAL]: true } },
      );
      return;
    }

    // A default material: drop ours and let the system apply the choice.
    item.update({ [`flags.${MODULE_ID}.-=${FLAG}`]: null }, { [MODULE_ID]: { [INTERNAL]: true } });
    return;
  }

  event.stopPropagation();
  event.stopImmediatePropagation();
  event.preventDefault();

  const material = getMaterials().get(picked.slug);
  if (!material) return;
  const grade = material.grades[picked.grade] ? picked.grade : defaultGrade(material);
  const update = { [`flags.${MODULE_ID}.${FLAG}`]: { slug: material.id, grade } };
  // Clear the system's own material so the two never stack.
  Object.assign(update, nativeMaterialNulls(item));
  await item.update(update, { [MODULE_ID]: { [INTERNAL]: true } });
}

/**
 * Safety net: if one of our option values still ends up in a form submission, strip it from the
 * update (it would fail the system's validation) and store it as our flag instead.
 */
function onPreUpdateItem(item, changes, options) {
  if (options?.[MODULE_ID]?.[INTERNAL]) return;
  const flat = foundry.utils.flattenObject(changes);
  for (const [path, value] of Object.entries(flat)) {
    const picked = parseValue(value);
    if (!picked) continue;
    foundry.utils.setProperty(changes, path, null);
    delete changes[path];
    if (path.endsWith(".type")) foundry.utils.setProperty(changes, path, null);
    const material = getMaterials().get(picked.slug);
    if (material) {
      const grade = material.grades[picked.grade] ? picked.grade : defaultGrade(material);
      foundry.utils.setProperty(changes, `flags.${MODULE_ID}.${FLAG}.slug`, picked.slug);
      foundry.utils.setProperty(changes, `flags.${MODULE_ID}.${FLAG}.grade`, grade);
    }
  }
}
