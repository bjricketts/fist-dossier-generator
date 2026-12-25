/** Table Sources: the referee chooses which roll tables fill each slot, and adds their own. */
import { MODULE_ID } from "./config.mjs";
import { parseTableText, escapeHTML } from "./parse.mjs";
import { clearCache, getSlots, getSources, getTable, rollSlot, saveSource } from "./sources.mjs";

const { ApplicationV2, DialogV2, HandlebarsApplicationMixin } = foundry.applications.api;

export class TableSources extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "fist-dossier-sources",
    classes: ["fdg", "fdg-sources-app"],
    position: { width: 900, height: 680 },
    window: { title: "FIST: Table Sources", icon: "fa-solid fa-table-list", resizable: true },
    actions: {
      slot: TableSources.#onSlot,
      remove: TableSources.#onRemove,
      open: TableSources.#onOpen,
      test: TableSources.#onTest,
      importTable: TableSources.#onImport,
      addCategory: TableSources.#onAddCategory,
      deleteCategory: TableSources.#onDeleteCategory,
    },
  };

  static PARTS = {
    main: { template: `modules/${MODULE_ID}/templates/sources.hbs`, scrollable: [".fdg-index", ".fdg-page"] },
  };

  slot = "op.traits";
  sample = null;
  paste = { name: "", text: "" };

  async _prepareContext() {
    const slots = getSlots();
    const current = slots.find((s) => s.id === this.slot) ?? slots[0];
    this.slot = current.id;
    const groups = [];
    for (const slot of slots) {
      let group = groups.find((g) => g.label === slot.group);
      if (!group) groups.push((group = { label: slot.group, slots: [] }));
      group.slots.push({ ...slot, active: slot.id === current.id });
    }
    const origins = { default: "Included", "add-on": "Add-on", tagged: "Tagged", custom: "Added by you" };
    const sources = [];
    for (const source of await getSources(current.id)) {
      const table = await getTable(source.uuid);
      const pack = table?.pack && game.packs.get(table.pack);
      sources.push({
        ...source, missing: !table, name: table?.name ?? "Table not found",
        where: table ? pack?.title ?? pack?.metadata?.label ?? "World" : source.uuid,
        size: table?.results.size ?? 0, originLabel: origins[source.origin], removable: source.origin === "custom",
      });
    }
    const custom = (game.settings.get(MODULE_ID, "customCategories") ?? []).find((c) => c.id === current.category);
    const preview = this.paste.text ? parseTableText(this.paste.text) : null;
    return {
      groups, current, sources, custom, sample: this.sample, paste: this.paste,
      several: sources.filter((s) => s.enabled && !s.missing).length > 1,
      preview: preview && { ...preview, count: preview.rows.length, first: preview.rows.slice(0, 3) },
      available: await this.#available(new Set(sources.map((s) => s.uuid))),
    };
  }

  /** Every roll table in the world and in the visible packs, minus those in use. */
  async #available(used) {
    const groups = [];
    const world = game.tables.filter((t) => !used.has(t.uuid)).map((t) => ({ uuid: t.uuid, name: t.name }));
    if (world.length) groups.push({ label: "World", tables: world });
    for (const pack of game.packs) {
      if (pack.documentName !== "RollTable") continue;
      const index = await pack.getIndex();
      const tables = [...index].filter((t) => !used.has(t.uuid)).map((t) => ({ uuid: t.uuid, name: t.name }));
      if (tables.length) groups.push({ label: pack.title ?? pack.metadata.label, tables });
    }
    for (const group of groups) group.tables.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    return groups;
  }

  _onFirstRender(context, options) {
    super._onFirstRender(context, options);
    this.element.addEventListener("change", (event) => this.#onChange(event));
    this.element.addEventListener("dragover", (event) => event.preventDefault());
    this.element.addEventListener("drop", (event) => this.#onDrop(event));
  }

  async #onChange({ target }) {
    const { type, uuid } = target.dataset;
    if (type === "enabled") await saveSource(this.slot, uuid, { enabled: target.checked });
    else if (type === "weight") return void (await saveSource(this.slot, uuid, { weight: Math.max(1, Number(target.value) || 1) }));
    else if (type === "add" && target.value) return this.#add(target.value);
    else if (type === "pasteName") return void (this.paste.name = target.value);
    else if (type === "pasteText") this.paste.text = target.value;
    else return;
    return this.render();
  }

  async #add(uuid) {
    const table = await getTable(uuid);
    if (!table) return ui.notifications.warn("That is not a roll table.");
    const sources = await getSources(this.slot);
    if (!sources.some((s) => s.uuid === uuid)) await saveSource(this.slot, uuid, { custom: true });
    this.sample = null;
    return this.render();
  }

  async #onDrop(event) {
    event.preventDefault();
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    if (data?.type !== "RollTable" || !data.uuid) return ui.notifications.warn("Drop a roll table here.");
    return this.#add(data.uuid);
  }

  static #onSlot(event, target) {
    this.slot = target.dataset.slot;
    this.sample = null;
    return this.render();
  }

  static async #onRemove(event, target) {
    await saveSource(this.slot, target.dataset.uuid, null);
    return this.render();
  }

  static async #onOpen(event, target) {
    (await getTable(target.dataset.uuid))?.sheet?.render(true);
  }

  static async #onTest() {
    const entry = await rollSlot(this.slot);
    this.sample = entry ? { text: entry.uuid ? entry.name : entry.text, table: entry.table } : { text: "No table in use." };
    return this.render();
  }

  static async #onImport() {
    const { formula, rows } = parseTableText(this.paste.text);
    if (!rows.length) return ui.notifications.warn("Paste at least one row first.");
    const slot = getSlots().find((s) => s.id === this.slot);
    const name = this.paste.name.trim() || `${slot.group}: ${slot.label} (custom)`;
    const html = (text) => escapeHTML(text).replace(/\n/g, "<br>");
    const table = await RollTable.implementation.create({
      name, formula, replacement: true, displayRoll: true,
      results: rows.map((r) => ({ type: "text", description: html(r.text), range: r.range, weight: 1 })),
    });
    if (!table) return;
    clearCache();
    await saveSource(this.slot, table.uuid, { custom: true });
    this.paste = { name: "", text: "" };
    ui.notifications.info(`${name} has ${rows.length} rows and is switched on.`);
    return this.render();
  }

  static async #onAddCategory() {
    const label = await DialogV2.prompt({
      window: { title: "New archetype" },
      content: `<div class="form-group"><label>Name</label><input type="text" name="label" placeholder="Cryptids" autofocus required></div>`,
      ok: { label: "Add", callback: (event, button) => button.form.elements.label.value.trim() },
      rejectClose: false,
    });
    if (!label) return;
    const id = `custom-${foundry.utils.randomID(8)}`;
    const custom = [...(game.settings.get(MODULE_ID, "customCategories") ?? []), { id, label }];
    await game.settings.set(MODULE_ID, "customCategories", custom);
    this.slot = `cat.${id}.description`;
    this.sample = null;
    return this.render();
  }

  static async #onDeleteCategory(event, target) {
    const { id } = target.dataset;
    const all = game.settings.get(MODULE_ID, "customCategories") ?? [];
    const category = all.find((c) => c.id === id);
    const yes = await DialogV2.confirm({
      window: { title: `Delete ${category.label}?` },
      content: "<p>Roll tables and actors are kept.</p>",
      rejectClose: false,
    });
    if (!yes) return;
    await game.settings.set(MODULE_ID, "customCategories", all.filter((c) => c.id !== id));
    const sources = foundry.utils.deepClone(game.settings.get(MODULE_ID, "sources") ?? {});
    for (const slot of Object.keys(sources)) if (slot.startsWith(`cat.${id}.`)) delete sources[slot];
    await game.settings.set(MODULE_ID, "sources", sources);
    this.slot = "op.traits";
    return this.render();
  }
}
