/** Builds operatives and NPCs. A draft holds the choices; build turns it into actor data. */
import { COMPENDIUM_ID, MODULE_ID, TRAIT_FORMS } from "./config.mjs";
import { CORE_TRAITS } from "./generated.mjs";
import { findEntry, getCategories, listSlot, rollSlot } from "./sources.mjs";
import {
  ATTRIBUTES, addDamage, emptyMods, escapeHTML, parseItem, parseLoadout, parseMods, parseTrait,
  plain, repairEncoding, resolveAttributeDamage, splitLabel, titleCase, wornArmor,
} from "./parse.mjs";

const ICONS = { skill: "icons/svg/book.svg", weapon: "icons/svg/sword.svg", armor: "icons/svg/shield.svg", gear: "icons/svg/item-bag.svg" };
const CORE_BY_NAME = new Map(Object.values(CORE_TRAITS).map((t) => [t.name.toLowerCase(), t]));
const GEAR_PACK = `Compendium.${COMPENDIUM_ID}.core_traits_gear.Item.`;
const SKILL_PACK = `Compendium.${COMPENDIUM_ID}.core_traits_skills.Item.`;
const PORTRAIT = (kind) => `modules/${MODULE_ID}/assets/${kind}.svg`;

/* ----------------------------------- Dice ------------------------------------ */

/** Roll a formula. A list of formulas means "use one of these at random". */
export async function dice(formula) {
  let text = Array.isArray(formula) ? formula[Math.floor(CONFIG.Dice.randomUniform() * formula.length)] : formula;
  text = String(text ?? "0").trim();
  if (/^-?\d+$/.test(text)) return Number(text);
  const roll = new Roll(text);
  await roll.evaluate();
  return roll.total;
}

/* ----------------------------------- Items ----------------------------------- */

const paragraph = (text) => (text ? text.split("\n").map((l) => `<p>${escapeHTML(l)}</p>`).join("") : "");

function makeItem({ name, type = "gear", system = {} }) {
  const description = system.description ? paragraph(system.description) : "";
  return { name, type, img: ICONS[type], system: { ...system, description } };
}

function skill(name, text) {
  return makeItem({ name, type: "skill", system: { description: text } });
}

async function itemFromUuid(uuid) {
  const doc = await fromUuid(uuid);
  if (doc?.documentName !== "Item") return null;
  const data = doc.toObject();
  for (const key of ["_id", "folder", "sort", "ownership"]) delete data[key];
  data._stats = { compendiumSource: uuid };
  if (data.system?.description) data.system.description = repairEncoding(data.system.description);
  return data;
}

/** Turn a gear, weapon or armor result into item data. */
async function itemFromEntry(entry) {
  if (!entry) return null;
  if (entry.uuid) {
    const item = await itemFromUuid(entry.uuid);
    if (item) return item;
  }
  // A lead such as "Dynamic ID: Blank plastic cards..." is a name and a description.
  const { label, body } = splitLabel(entry.text);
  if (body && !/\($/.test(label) && !label.includes("(")) return makeItem({ name: label, system: { description: body } });
  return makeItem(parseItem(entry.text));
}

/* ----------------------------------- Traits ---------------------------------- */

/**
 * Read a trait result. Core traits come with rulebook gear and stat changes.
 * Traits from other sources use, in order: flags on the item, the printed
 * "Item (details), +1 ATTRIBUTE" line, or nothing, which the wizard points out.
 */
export async function readTrait(entry) {
  const trait = { key: entry.key, items: [], mods: emptyMods(), complete: false, choice: "", line: "" };
  const document = entry.uuid ? await fromUuid(entry.uuid) : null;
  const item = document?.documentName === "Item" ? await itemFromUuid(entry.uuid) : null;
  trait.name = item?.name ?? "";

  const id = entry.uuid?.split(".").at(-1);
  const core = CORE_TRAITS[id] ?? (item && CORE_BY_NAME.get(item.name.toLowerCase()));
  const flags = document?.flags?.[MODULE_ID]?.trait;
  if (item) trait.items.push(item);

  if (flags) {
    trait.mods = parseMods(flags.mods ?? "");
    for (const gear of [flags.gear ?? []].flat()) {
      const found = /^(Compendium|Item)\./.test(gear) ? await itemFromUuid(gear) : makeItem(parseItem(gear));
      if (found) trait.items.push(found);
    }
    trait.complete = true;
  } else if (core) {
    trait.mods = parseMods(core.mods);
    const gear = (await itemFromUuid(GEAR_PACK + core.gear)) ?? parseLoadout(core.line).gear.map(makeItem)[0];
    for (let i = 0; i < core.quantity; i++) trait.items.push(foundry.utils.deepClone(gear));
    trait.line = core.line;
    trait.complete = true;
  } else {
    const parsed = parseTrait(item ? `${item.name}: ${plain(item.system?.description)}` : entry.text);
    trait.name ||= parsed.name;
    if (!item) trait.items.push(skill(parsed.name, parsed.description));
    trait.items.push(...parsed.gear.map(makeItem));
    trait.mods = parsed.mods;
    trait.complete = parsed.complete;
  }

  const [main] = trait.items;
  trait.description = plain(main?.system?.description);
  if (trait.mods.maxHpFormula) trait.mods.maxHp += await dice(trait.mods.maxHpFormula);
  if (trait.mods.choice) trait.choice = ATTRIBUTES[await dice("1d4 - 1")];
  return trait;
}

/** The trait's extra field, or undefined if it has none. */
const formRules = (name) => TRAIT_FORMS[name.toLowerCase()];
const entryName = (entry) => (entry.uuid ? entry.name : splitLabel(entry.text).label);

/** Give a trait its extra field, and fill it. */
async function addForms(draft, trait) {
  const rules = formRules(trait.name);
  if (!rules) return;
  const count = rules.count === "all" ? draft.traits.length : rules.count;
  trait.forms = Array(count).fill(null);
  trait.details = {};
  if (rules.fixed) {
    const [id] = Object.entries(CORE_TRAITS).find(([, t]) => t.name === rules.fixed);
    trait.forms[0] = await readTrait({ key: "fixed", uuid: SKILL_PACK + id });
    if (rules.gear === false) trait.forms[0].items.length = 1;
  } else for (let i = 0; i < count; i++) await rollForm(draft, trait, i);
}

/** Names of every trait in the draft, extra ones included, except the one being replaced. */
function traitNames(draft, except) {
  const all = draft.traits.filter(Boolean).flatMap((t) => [t, ...(t.forms ?? [])]);
  return new Set(all.filter((t) => t && t !== except).map((t) => t.name.toLowerCase()));
}

/** Roll an extra trait. It never repeats a trait, or needs an extra field of its own. */
export async function rollForm(draft, trait, index) {
  const names = traitNames(draft, trait.forms[index]).add(trait.name.toLowerCase());
  const entry = await rollSlot("op.traits", { accept: (e) => !names.has(entryName(e).toLowerCase()) && !formRules(entryName(e)) });
  if (entry) trait.forms[index] = await readTrait(entry);
}

/** Choose the trait in one of the draft's trait fields. */
export async function setTrait(draft, index, entry) {
  draft.traits[index] = null;
  if (!entry) return;
  const trait = await readTrait(entry);
  await addForms(draft, trait);
  draft.traits[index] = trait;
}

export function modSummary(trait) {
  const { attributes, maxHp, maxHpFormula, armor, warDice, choice, notes } = trait.mods;
  const signed = (n) => (n > 0 ? `+${n}` : `${n}`);
  const out = ATTRIBUTES.filter((a) => attributes[a]).map((a) => `${signed(attributes[a])} ${a.toUpperCase()}`);
  if (choice) out.push(`${signed(choice)} ${trait.choice.toUpperCase()} (your choice)`);
  if (maxHp) out.push(`${signed(maxHp)} MAX HP${maxHpFormula ? ` (rolled ${maxHpFormula.toUpperCase()})` : ""}`);
  if (armor && !notes.some((n) => /ARMOR/.test(n))) out.push(`${signed(armor)} ARMOR`);
  return [...out, ...notes].join(", ") || (warDice ? `${signed(warDice)} WAR DICE` : "No stat change");
}

/* --------------------------------- Operatives -------------------------------- */

export function newOperative() {
  return {
    kind: "operative",
    traits: Array.from({ length: game.settings.get(MODULE_ID, "traitCount") }, () => null),
    issueMode: "item", issue: null, hpBonus: 0, warDice: 0,
    role: null, codename: "", pronouns: "", realName: "", showRealName: false,
    locks: {}, overrides: {},
  };
}

/** Version 1.0 marked NPCs with a "hostile" flag. */
export function isNpc(actor) {
  const flags = actor.flags?.[MODULE_ID];
  return Boolean(flags?.npc || flags?.hostile);
}

/** Roles held by operatives that belong to a player or were made by this module. */
export function rolesInUse(exceptId) {
  const used = new Map();
  for (const actor of game.actors) {
    const flags = actor.flags?.[MODULE_ID] ?? {};
    if (actor.type !== "character" || actor.id === exceptId || isNpc(actor)) continue;
    if (!actor.hasPlayerOwner && !flags.operative) continue;
    const role = actor.system.role?.trim().toLowerCase();
    if (role) used.set(role, actor.name);
  }
  return used;
}

export function readRole(entry) {
  const { label, body } = splitLabel(entry.text);
  return { key: entry.key, name: titleCase(label), text: body };
}

export async function rollTrait(draft, index) {
  const replaced = draft.traits[index];
  const names = traitNames({ traits: draft.traits.filter((t) => t !== replaced) });
  const entry = await rollSlot("op.traits", { accept: (e) => !names.has(entryName(e).toLowerCase()) });
  if (entry) await setTrait(draft, index, entry);
}

export async function rollRole(draft) {
  const used = game.settings.get(MODULE_ID, "uniqueRoles") ? rolesInUse(draft.targetId) : new Map();
  const entry = await rollSlot("op.roles", { accept: (e) => !used.has(readRole(e).name.toLowerCase()) });
  if (entry) draft.role = readRole(entry);
}

export async function rollIssue(draft, mode) {
  draft.issueMode = mode ?? draft.issueMode;
  if (draft.issueMode === "item") draft.issue = await rollSlot("op.issue");
  if (draft.issueMode === "hp") draft.hpBonus = await dice("1d6");
  if (draft.issueMode === "warDice") draft.warDice = await dice("1d6");
}

export async function rollCodename(draft) {
  const first = await rollSlot("op.codename1");
  const second = await rollSlot("op.codename2");
  const pair = (await dice("1d6")) >= 3;
  const words = pair ? [first, second] : [second ?? first];
  draft.codename = words.filter(Boolean).map((w) => plain(w.text)).join(" ").toUpperCase() || draft.codename;
}

export async function rollField(draft, field) {
  switch (field) {
    case "issue": return rollIssue(draft);
    case "role": return rollRole(draft);
    case "codename": return rollCodename(draft);
    case "realName": draft.realName = (await rollSlot("op.name"))?.text ?? draft.realName; return;
  }
}

/** Fill every choice that is not locked. */
export async function rollOperative(draft) {
  draft.overrides = {};
  for (let i = 0; i < draft.traits.length; i++) if (!draft.locks[`trait${i}`]) draft.traits[i] = null;
  for (let i = 0; i < draft.traits.length; i++) if (!draft.locks[`trait${i}`]) await rollTrait(draft, i);
  if (!draft.locks.issue) {
    const modes = ["item", "hp", "warDice"];
    await rollIssue(draft, modes[await dice("1d3 - 1")]);
  }
  for (const field of ["role", "codename", "realName"]) {
    if (!draft.locks[field]) await rollField(draft, field);
  }
  return draft;
}

/**
 * An extra trait applies only in its own form, so its stat change is written on
 * the sheet instead of being added to the operative's stats.
 */
function formItems(trait) {
  const { label, note, ask = [] } = formRules(trait.name);
  const items = [];
  for (const form of trait.forms.filter(Boolean)) {
    const [main, ...gear] = foundry.utils.deepClone(form.items);
    main.name = `${trait.name}: ${form.name}`;
    const line = [label, note, modSummary(form)].filter(Boolean).join(". ");
    main.system.description = `${main.system.description ?? ""}<p><strong>${escapeHTML(line)}</strong></p>`;
    for (const item of gear) item.name = `${item.name} [${trait.name.toUpperCase()}]`;
    items.push(main, ...gear);
  }
  const details = ask.filter(([key]) => trait.details[key]?.trim()).map(([key, name]) => `${name}: ${trait.details[key].trim()}`);
  return { items, details };
}

export async function buildOperative(draft) {
  const attributes = { forceful: 0, tactical: 0, creative: 0, reflexive: 0 };
  let maxHp = 6;
  let warDice = 0;
  let armorBonus = 0;
  const items = [];
  const extra = [];
  for (const trait of draft.traits.filter(Boolean)) {
    for (const key of ATTRIBUTES) attributes[key] += trait.mods.attributes[key];
    if (trait.mods.choice) attributes[trait.choice] += trait.mods.choice;
    maxHp += trait.mods.maxHp;
    warDice += trait.mods.warDice;
    armorBonus += trait.mods.armor;
    const [main, ...gear] = foundry.utils.deepClone(trait.items);
    if (main?.type === "skill") {
      // Conditional bonuses have no field on the sheet, so keep them with the trait.
      if (trait.mods.notes.length) main.system.description = `${main.system.description ?? ""}<p><strong>${escapeHTML(trait.mods.notes.join(", "))}</strong></p>`;
    }
    if (trait.forms) {
      const forms = formItems(trait);
      extra.push(...forms.items);
      if (main) main.system.description = (main.system.description ?? "") + paragraph(forms.details.join("\n"));
    }
    if (main) items.push(main);
    items.push(...gear);
  }
  if (draft.issueMode === "item") {
    const item = await itemFromEntry(draft.issue);
    if (item) items.push(item);
  }
  if (draft.issueMode === "hp") maxHp += draft.hpBonus;
  if (draft.issueMode === "warDice") warDice += draft.warDice;

  const values = {
    ...attributes,
    armor: Math.max(0, wornArmor(items) + armorBonus),
    maxHp: Math.max(1, maxHp),
    warDice: Math.max(0, warDice),
  };
  for (const [key, value] of Object.entries(draft.overrides)) if (key in values) values[key] = value;
  items.push(...extra); // Added after ARMOR is counted, because this armor is not worn yet.

  for (const item of items) {
    if (item.type !== "weapon") continue;
    const { damage, note } = resolveAttributeDamage(item.system.damage, values);
    item.system.damage = damage;
    if (note) item.system.description = `${item.system.description ?? ""}<p>${note}</p>`;
  }
  if (draft.role) items.push(skill(`Role: ${draft.role.name}`, draft.role.text));

  const name = draft.codename.trim() || "UNNAMED OPERATIVE";
  return {
    name, type: "character", img: PORTRAIT("operative"),
    system: {
      pronouns: draft.pronouns.trim(), role: draft.role?.name ?? "",
      armor: values.armor, warDice: values.warDice, hp: { value: values.maxHp, min: 0, max: values.maxHp },
      attributes: Object.fromEntries(ATTRIBUTES.map((a) => [a, { value: values[a] }])),
    },
    items,
    prototypeToken: { name, actorLink: true, disposition: 1, texture: { src: PORTRAIT("operative") }, bar1: { attribute: "hp" } },
    flags: { [MODULE_ID]: { operative: true } },
  };
}

/* ------------------------------------ NPCs ----------------------------------- */

export function newNpc(source = "soldiers") {
  return {
    kind: "npc", source, columns: {}, premade: null,
    boss: false, threat: null, threatRandom: false,
    arms: "natural", weapon: null, tag: null, useTag: false,
    armorMode: "threat", armor: null, choke: null, useChoke: false,
    gadget: null, items: [], issue: null, rolls: {}, name: "", locks: {}, overrides: {},
  };
}

export const isPremade = (draft) => draft.source === "enemies" || draft.source === "contacts";
export const premadeSlot = (draft) => (draft.source === "contacts" ? "hostile.npc" : "hostile.premade");
export const getCategory = (id) => getCategories().find((c) => c.id === id);

/** Switch archetype and load its usual equipment. */
export async function setSource(draft, source) {
  Object.assign(draft, newNpc(source));
  const category = getCategory(source);
  if (!category) return;
  draft.arms = category.arms;
  draft.armorMode = category.armor === "none" ? "none" : category.armor ? "standard" : "threat";
  draft.useChoke = Boolean(category.choke);
  await rollThreat(draft);
}

export async function rollThreat(draft, { random = false } = {}) {
  const slot = draft.boss ? "hostile.boss" : "hostile.threat";
  if (random) draft.threat = await rollSlot(slot);
  else {
    const entries = await listSlot(slot);
    const wanted = getCategory(draft.source)?.threat ?? 2;
    draft.threat = entries.find((e) => e.order === wanted) ?? entries[0] ?? null;
  }
  await rollNumbers(draft);
}

export async function rollColumn(draft, key) {
  const slot = `cat.${draft.source}.${key}`;
  const entries = [];
  const first = await rollSlot(slot);
  if (first?.effect?.reroll) {
    // "Roll twice, ignoring duplicates."
    while (entries.length < first.effect.reroll) {
      const next = await rollSlot(slot, { accept: (e) => !e.effect?.reroll && !entries.some((x) => x.key === e.key) });
      if (!next) break;
      entries.push(next);
    }
  } else if (first) entries.push(first);
  draft.columns[key] = entries;
  await rollExtras(draft, key);
  await rollNumbers(draft);
}

/** Some results ask for more rolls in other columns, such as "add 1D6 features". */
async function rollExtras(draft, changed) {
  const wanted = {};
  for (const entry of [draft.columns.aux, draft.columns.aux2].flat().filter(Boolean)) {
    for (const [key, formula] of Object.entries(entry.effect?.extra ?? {})) (wanted[key] ??= []).push([entry.key, formula]);
  }
  for (const key of ["description", "feature", "detail"]) {
    if (changed !== key && !changed.startsWith("aux")) continue;
    const main = draft.columns[key]?.[0];
    if (!main) continue;
    const list = [main];
    for (const [, formula] of wanted[key] ?? []) {
      const total = await dice(formula);
      for (let i = 0; i < total; i++) {
        const next = await rollSlot(`cat.${draft.source}.${key}`, { accept: (e) => !list.some((x) => x.key === e.key) });
        if (next) list.push(next);
      }
    }
    draft.columns[key] = list;
  }
}

export async function pickColumn(draft, key, entryKey) {
  const entry = await findEntry(`cat.${draft.source}.${key}`, entryKey);
  draft.columns[key] = entry ? [entry] : [];
  await rollExtras(draft, key);
  await rollNumbers(draft);
}

function effects(draft) {
  const list = Object.values(draft.columns).flat().map((e) => e?.effect);
  if (draft.arms === "weapon" && draft.useTag) list.push(draft.tag?.effect);
  return list.filter(Boolean);
}

/** Roll HP, ARMOR, DAMAGE and head count from the threat rating and every effect. */
export async function rollNumbers(draft) {
  const category = getCategory(draft.source);
  if (!category) return;
  const threat = draft.threat?.effect ?? {};
  // People have their own HP dice in the rulebook. A boss always uses the boss rating.
  let hp = await dice(category.hp !== "threat" && !draft.boss ? category.hp : threat.hp ?? "3");
  let armor = await dice(threat.armor ?? "0");
  let damageBonus = 0;
  let count = category.count ? await dice(category.count) : 1;
  for (const effect of effects(draft)) {
    if (effect.hp !== undefined) hp = await dice(effect.hp);
    if (effect.armor !== undefined) armor = await dice(effect.armor);
    if (effect.count !== undefined) count = await dice(effect.count);
    if (effect.damageBonus !== undefined) damageBonus += await dice(effect.damageBonus);
  }
  for (const effect of effects(draft)) {
    if (effect.hpMax !== undefined) hp = Math.min(hp, await dice(effect.hpMax));
    if (effect.armorMax !== undefined) armor = Math.min(armor, await dice(effect.armorMax));
    if (effect.hpBonus !== undefined) hp += await dice(effect.hpBonus);
  }
  draft.rolls = { hp: Math.max(1, hp), armor, damageBonus, count: Math.max(1, count), damage: String(threat.damage ?? "3") };
  draft.overrides = {};
}

export async function rollGear(draft, field) {
  const slots = { weapon: "gear.weapon", tag: "gear.tag", armor: "gear.armor", choke: "hostile.choke", gadget: "gear.gadget", issue: "op.issue" };
  if (field === "items") {
    const category = getCategory(draft.source);
    const total = category?.items ? await dice(category.items) : 0;
    draft.items = [];
    for (let i = 0; i < total; i++) {
      const next = await rollSlot("gear.item", { accept: (e) => !draft.items.some((x) => x.key === e.key) });
      if (next) draft.items.push(next);
    }
    return;
  }
  draft[field] = await rollSlot(slots[field]);
  if (field === "tag") await rollNumbers(draft);
}

export async function pickPremade(draft, key) {
  draft.premade = key ? await findEntry(premadeSlot(draft), key) : await rollSlot(premadeSlot(draft));
  draft.overrides = {};
  draft.name = "";
  const actor = draft.premade?.uuid ? await fromUuid(draft.premade.uuid) : null;
  if (actor?.documentName !== "Actor") {
    draft.premadeData = null;
    return;
  }
  // Work out optional equipment ("3-in-1D6: Wrist rockets") once, here, so the
  // review page shows exactly what will be filed.
  const data = actor.toObject();
  const items = [];
  for (const item of data.items) {
    const chance = item.flags?.[MODULE_ID]?.chance;
    if (chance && (await dice("1d6")) > chance) continue;
    delete item._id;
    items.push(item);
  }
  const flags = data.flags?.[MODULE_ID] ?? {};
  draft.premadeData = { ...data, items };
  draft.rolls = { count: flags.count ? await dice(flags.count) : 1, hp: data.system.hp?.max ?? 0, armor: data.system.armor ?? 0 };
}

export async function rollNpc(draft) {
  if (isPremade(draft)) {
    if (!draft.locks.premade) await pickPremade(draft);
    return draft;
  }
  const category = getCategory(draft.source);
  draft.overrides = {};
  if (!draft.locks.name) draft.name = "";
  if (!draft.locks.threat && draft.threatRandom) await rollThreat(draft, { random: true });
  for (const column of category.columns) if (!draft.locks[column.key]) await rollColumn(draft, column.key);
  for (const field of ["weapon", "tag", "armor", "choke"]) if (!draft.locks[field]) await rollGear(draft, field);
  if (category.gadget && !draft.locks.gadget) await rollGear(draft, "gadget");
  if (category.issue && !draft.locks.issue) await rollGear(draft, "issue");
  if (category.items && !draft.locks.items) await rollGear(draft, "items");
  await rollNumbers(draft);
  return draft;
}

const clean = (text) => text.replace(/\s*\((?:p\.|roll )[^)]*\)/g, "").trim();

export function suggestName(draft) {
  if (isPremade(draft)) return draft.premadeData?.name ?? "";
  const category = getCategory(draft.source);
  const parts = { prefix: "", name: "", subject: "", feature: "" };
  for (const column of category.columns) {
    const list = draft.columns[column.key] ?? [];
    if (!list.length) continue;
    const text = list.map((e) => clean(e.text)).join(" / ");
    if (column.prefix) parts.prefix = text;
    else if (["name", "subject", "feature"].includes(column.role)) parts[column.role] = column.role === "feature" ? clean(list[0].text) : text;
  }
  const main = parts.name || parts.subject;
  if (!main) return category.label;
  if (category.id === "squads") return `${main} operator`;
  if (parts.prefix) return `${parts.prefix} ${main}`;
  if (parts.name && parts.subject) return `${main} (${parts.subject})`;
  if (parts.name) return `${main} (${category.label})`;
  return parts.feature ? `${main} (${parts.feature})` : main;
}

export async function buildNpc(draft) {
  const override = (key, value) => draft.overrides[key] ?? value;
  const count = override("count", draft.rolls.count ?? 1);
  if (isPremade(draft)) {
    if (!draft.premadeData) return null;
    const { _id, folder, sort, ownership, _stats, ...data } = foundry.utils.deepClone(draft.premadeData);
    const name = draft.name.trim() || data.name;
    const maxHp = override("maxHp", draft.rolls.hp);
    data.name = name;
    data.system.hp = { value: maxHp, min: 0, max: maxHp };
    data.system.armor = override("armor", data.system.armor);
    data.prototypeToken = foundry.utils.mergeObject(data.prototypeToken ?? {}, { name });
    data.flags = { ...data.flags, [MODULE_ID]: { ...data.flags?.[MODULE_ID], npc: true, count } };
    data._stats = { compendiumSource: draft.premade.uuid };
    return data;
  }

  const category = getCategory(draft.source);
  const items = [];
  const notes = [];
  for (const column of category.columns) {
    const list = draft.columns[column.key] ?? [];
    if (!list.length) continue;
    if (column.role === "note" || column.role === "name") notes.push(`${column.label}: ${list.map((e) => e.text).join(", ")}`);
    else if (column.role === "subject") notes.push(`${column.label}: ${list.map((e) => e.text).join(" + ")}`);
    else {
      for (const entry of list) {
        // Short results are the title. Long results go under the column's name.
        const short = clean(entry.text);
        if (short.length <= 32) items.push(skill(short, column.label));
        else items.push(skill(column.label, entry.text));
      }
    }
  }
  if (count > 1) notes.push(`Appearing: ${count}`);

  if (draft.arms === "natural") items.push(makeItem({ name: "Attack", type: "weapon", system: { damage: draft.rolls.damage, isLimitedUses: false } }));
  if (draft.arms === "weapon") {
    const weapon = await itemFromEntry(draft.weapon);
    if (weapon) {
      if (draft.useTag && draft.tag) {
        const { label, body } = splitLabel(draft.tag.text);
        weapon.name = `${weapon.name} [${label}]`;
        weapon.system.description = `${weapon.system.description ?? ""}<p><strong>${escapeHTML(label)}:</strong> ${escapeHTML(body)}</p>`;
      }
      items.push(weapon);
    }
  }
  for (const item of items) if (item.type === "weapon") item.system.damage = addDamage(item.system.damage, draft.rolls.damageBonus);

  let armor = 0;
  if (draft.armorMode === "threat") armor = draft.rolls.armor;
  else if (draft.armorMode !== "none") {
    const piece = draft.armorMode === "standard" ? makeItem(parseItem(category.armor)) : await itemFromEntry(draft.armor);
    if (piece) items.push(piece);
    armor = wornArmor(items);
  }
  for (const entry of [category.issue && draft.issue, category.gadget && draft.gadget, ...(category.items ? draft.items : [])]) {
    const item = entry && (await itemFromEntry(entry));
    if (item) items.push(item);
  }
  if (draft.useChoke && draft.choke) {
    const { label, body } = splitLabel(draft.choke.text);
    items.unshift(skill(label, body || label));
  }
  const rating = draft.threat ? splitLabel(draft.threat.text).label : "";
  if (rating && (category.hp === "threat" || draft.boss)) notes.unshift(`Threat: ${rating}`);
  items.unshift(skill("Field notes", notes.join("\n")));

  const name = draft.name.trim() || suggestName(draft);
  const maxHp = override("maxHp", draft.rolls.hp ?? 3);
  const portrait = PORTRAIT(category.person ? "contact" : "hostile");
  return {
    name, type: "character", img: portrait,
    system: {
      pronouns: "", role: [draft.boss ? "Boss" : "", category.label].filter(Boolean).join(" "),
      armor: override("armor", armor), warDice: 0, hp: { value: maxHp, min: 0, max: maxHp },
    },
    items,
    prototypeToken: {
      name, actorLink: false, appendNumber: count > 1, disposition: category.person && category.id !== "soldiers" ? 0 : -1,
      displayName: 20, displayBars: 20, bar1: { attribute: "hp" }, texture: { src: portrait },
    },
    flags: { [MODULE_ID]: { npc: true, category: category.id, boss: draft.boss, count } },
  };
}

export const build = (draft) => (draft.kind === "operative" ? buildOperative(draft) : buildNpc(draft));
