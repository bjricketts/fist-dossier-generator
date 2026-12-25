/** Table sources: which roll tables fill each slot, and how to roll on them. */
import { BASE_SLOTS, CATEGORIES, CUSTOM_COLUMNS, MODULE_ID } from "./config.mjs";
import { DEFAULT_TABLES } from "./generated.mjs";
import { plain, repairEncoding, stripNumber } from "./parse.mjs";

const registeredTables = []; // { slot, uuid } from other modules
const registeredCategories = [];
let flaggedTables = null; // slot -> [uuid], tables that name their own slot
const documents = new Map(); // uuid -> Promise<RollTable|null>

export function clearCache() {
  documents.clear();
  flaggedTables = null;
}

/* ------------------------------ Slots and types ----------------------------- */

export function getCategories() {
  const custom = game.settings.get(MODULE_ID, "customCategories") ?? [];
  return [
    ...CATEGORIES,
    ...registeredCategories,
    ...custom.map((c) => ({ threat: 2, hp: "threat", arms: "natural", choke: true, custom: true, columns: CUSTOM_COLUMNS, plural: c.label, ...c })),
  ];
}

export function getSlots() {
  const slots = [...BASE_SLOTS];
  for (const category of getCategories()) {
    for (const column of category.columns) {
      slots.push({ id: `cat.${category.id}.${column.key}`, group: category.plural, label: column.label, category: category.id });
    }
  }
  return slots;
}

/** API: let an add-on supply a table for a slot. */
export function registerTables(entries) {
  for (const { slot, uuid } of [entries].flat()) {
    if (!slot || !uuid) throw new Error(`${MODULE_ID} | registerTables needs a slot and a uuid`);
    if (!registeredTables.some((t) => t.slot === slot && t.uuid === uuid)) registeredTables.push({ slot, uuid });
  }
}

/** API: let an add-on supply a new hostile file type. */
export function registerCategory(category) {
  if (!category?.id || !category?.label) throw new Error(`${MODULE_ID} | registerCategory needs an id and a label`);
  if (getCategories().some((c) => c.id === category.id)) throw new Error(`${MODULE_ID} | category "${category.id}" already exists`);
  registeredCategories.push({ threat: 2, hp: "threat", arms: "natural", choke: true, columns: CUSTOM_COLUMNS, plural: category.label, ...category });
}

/* ------------------------------- Which tables ------------------------------- */

/** Find tables that carry flags.fist-dossier-generator.slot, in the world and in every pack. */
async function getFlaggedTables() {
  if (flaggedTables) return flaggedTables;
  const found = {};
  const add = (slot, uuid) => slot && (found[slot] ??= []).push(uuid);
  for (const table of game.tables) add(table.flags?.[MODULE_ID]?.slot, table.uuid);
  for (const pack of game.packs) {
    if (pack.documentName !== "RollTable" || pack.metadata.packageName === MODULE_ID) continue;
    try {
      const index = await pack.getIndex({ fields: [`flags.${MODULE_ID}.slot`] });
      for (const entry of index) add(entry.flags?.[MODULE_ID]?.slot, entry.uuid);
    } catch (error) {
      console.warn(`${MODULE_ID} | Could not index ${pack.collection}`, error);
    }
  }
  return (flaggedTables = found);
}

/** Every table for a slot, with the referee's changes applied. */
export async function getSources(slot) {
  const flagged = await getFlaggedTables();
  const saved = (game.settings.get(MODULE_ID, "sources") ?? {})[slot] ?? [];
  const sources = new Map();
  const add = (uuid, origin) => sources.has(uuid) || sources.set(uuid, { uuid, origin, enabled: true, weight: 1 });
  for (const uuid of DEFAULT_TABLES[slot] ?? []) add(uuid, "default");
  for (const table of registeredTables) if (table.slot === slot) add(table.uuid, "add-on");
  for (const uuid of flagged[slot] ?? []) add(uuid, "tagged");
  for (const change of saved) {
    if (change.custom) add(change.uuid, "custom");
    const source = sources.get(change.uuid);
    if (source) Object.assign(source, { enabled: change.enabled !== false, weight: Math.max(1, Number(change.weight) || 1) });
  }
  return [...sources.values()];
}

/** Save one change to a slot. Pass null to forget a custom table. */
export async function saveSource(slot, uuid, change) {
  const all = foundry.utils.deepClone(game.settings.get(MODULE_ID, "sources") ?? {});
  const list = (all[slot] ??= []);
  const index = list.findIndex((s) => s.uuid === uuid);
  if (change === null) {
    if (index >= 0) list.splice(index, 1);
  } else if (index >= 0) Object.assign(list[index], change);
  else list.push({ uuid, enabled: true, weight: 1, ...change });
  if (!list.length) delete all[slot];
  await game.settings.set(MODULE_ID, "sources", all);
}

export function getTable(uuid) {
  if (!documents.has(uuid)) {
    documents.set(uuid, Promise.resolve(fromUuid(uuid)).then((doc) => (doc?.documentName === "RollTable" ? doc : null)).catch(() => null));
  }
  return documents.get(uuid);
}

async function getActive(slot) {
  const active = [];
  for (const source of await getSources(slot)) {
    if (!source.enabled) continue;
    const table = await getTable(source.uuid);
    if (table?.results?.size) active.push({ ...source, table });
  }
  return active;
}

/* ---------------------------------- Entries ---------------------------------- */

/** Reduce a table result to what the generator needs. */
export function toEntry(result, table, slot) {
  const html = repairEncoding(result.description || "");
  const text = stripNumber(plain(html)) || repairEncoding(result.name || "");
  return {
    slot,
    key: `${table.uuid}|${result.id}`,
    name: repairEncoding(result.name || "") || text.split("\n")[0],
    text,
    uuid: result.documentUuid || null,
    effect: result.flags?.[MODULE_ID]?.effect ?? null,
    table: table.name,
    range: result.range?.[0] === result.range?.[1] ? `${result.range?.[0]}` : `${result.range?.[0]}-${result.range?.[1]}`,
  };
}

const pick = (list) => list[Math.floor(CONFIG.Dice.randomUniform() * list.length)];

function pickTable(active) {
  let point = CONFIG.Dice.randomUniform() * active.reduce((sum, s) => sum + s.weight, 0);
  for (const source of active) {
    point -= source.weight;
    if (point < 0) return source.table;
  }
  return active.at(-1).table;
}

/**
 * Roll one entry for a slot. `accept` can refuse a result, for example a trait
 * that the operative already has. Returns null if no table is available.
 */
export async function rollSlot(slot, { accept = () => true } = {}) {
  const active = await getActive(slot);
  if (!active.length) return null;
  for (let attempt = 0; attempt < 20; attempt++) {
    const table = pickTable(active);
    const { results, roll } = await table.roll();
    if (!results?.length) continue;
    // A result can come from a nested table, so read its own parent.
    const entry = toEntry(results[0], results[0].parent ?? table, slot);
    entry.total = roll?.total;
    if (accept(entry)) return entry;
  }
  const rest = (await listSlot(slot)).filter(accept);
  return rest.length ? pick(rest) : null;
}

/** All entries that a slot can produce, for the manual pickers. */
export async function listSlot(slot) {
  const entries = [];
  for (const { table } of await getActive(slot)) {
    for (const result of table.results) entries.push({ ...toEntry(result, table, slot), order: result.range?.[0] ?? 0 });
  }
  return entries;
}

export async function findEntry(slot, key) {
  return (await listSlot(slot)).find((entry) => entry.key === key) ?? null;
}
