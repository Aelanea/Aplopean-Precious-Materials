# Aplopean Precious Materials

Adds your own precious materials to the **material dropdown** on Pathfinder 2e item sheets.

- Foundry VTT **v14 (verified on 14.467) and newer**, PF2e system **8.5.0+**

## Usage
1. Enable the module, then open **Game Settings → Configure Settings → Aplopean Precious Materials → Manage Materials** (GM only).
2. Add a material: name, which item types it applies to, and up to three grades (low / standard / high), each with level, price, per-Bulk price, rarity and (for shields) hardness / HP.
3. Open a matching item. Your materials are listed at the top, under an **Aplopean Materials** heading, in the system's material dropdown. If the material has several grades, a grade selector appears underneath.
4. Choosing a normal PF2e material (or "None") removes the custom one.

## What a material changes on an item
- Rarity: the item becomes the grade's rarity (a Common grade leaves the item's own rarity alone).
- Level is raised to at least the grade's value (never lowered).
- Price: flat gp + gp per Bulk is added to the item's price (items under 1 Bulk count as 1 Bulk).
- Hardness / max HP are raised to at least the grade's values.
- Roll options `item:material:<slug>` and `item:material:<slug>:<grade>` are added, so rule elements and predicates can react to the material.

## Known limits
- Custom materials are stored in an item flag, not in `system.material`, because the system validates that field against its own list. As a result they are not understood by the system's built-in logic: automatic resistance bypass (like silver/cold iron), compendium browser material filters, and material-based damage effects. Use the roll options above in rule elements for those.
- The dropdown is extended by editing the sheet's HTML, so it depends on the select being named `system.material.type`.
