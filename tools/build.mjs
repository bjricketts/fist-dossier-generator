/** Build the compendium packs and scripts/generated.mjs from the extracted rulebook data. */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { MODULE_ID, COMPENDIUM_ID, CATEGORIES } from "../module/scripts/config.mjs";
import { parseItem, parseLoadout, wornArmor, titleCase, escapeHTML } from "../module/scripts/parse.mjs";

const root = path.resolve(import.meta.dirname, "..");
const require = createRequire(import.meta.url);
const { compilePack } = require("@foundryvtt/foundryvtt-cli");
const read = (f) => JSON.parse(readFileSync(path.join(root, "tools", f), "utf8"));
const tabs = read("tabs.json");
const stats = read("stat.json");
const compendium = process.env.FIST_COMPENDIUM; // Checkout of fist-ultra-edition-compendium.

const id = (seed) => {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  return [...createHash("sha256").update(seed).digest()].slice(0, 16).map((b) => alphabet[b % 62]).join("");
};
const stamp = { coreVersion: "14.364", systemId: "fist-ultra-edition", systemVersion: "1.16.0" };
const tidy = (t) => t.replace(/\s+/g, " ").replace("micro- motor", "micro-motor").replace("fingerpints", "fingerprints")
  .replace("CYCLOPS- issued", "CYCLOPS-issued").replace(/(telescoping|briefcase)- (?!and)/g, "$1-").trim();

/* ------------------------------- Rollable tables ------------------------------- */

const D66 = "(1d6 * 10) + 1d6";
const tables = [];
const folders = new Map();
const uuids = {};

function folder(pack, name, type) {
  const key = `${pack}/${name}`;
  if (!folders.has(key)) {
    const _id = id(`folder:${key}`);
    folders.set(key, { pack, doc: { _id, name, type, sorting: "m", sort: folders.size * 1000, color: null, description: "", folder: null, flags: {}, _stats: stamp, _key: `!folders!${_id}` } });
  }
  return folders.get(key).doc._id;
}

/** rows: [low, high, text or { text, html, uuid, img }, effect] */
function table(slot, name, group, formula, rows, description = "") {
  const _id = id(`table:${slot}`);
  const doc = {
    _id, name, formula, description, img: "icons/svg/d20-black.svg", replacement: true, displayRoll: true,
    folder: folder("tables", group, "RollTable"), sort: tables.length * 1000, ownership: { default: 0 },
    flags: { [MODULE_ID]: { slot } }, _stats: stamp, _key: `!tables!${_id}`,
    results: rows.map(([low, high, value, effect]) => {
      const entry = typeof value === "string" ? { text: value } : value;
      const rid = id(`result:${slot}:${low}`);
      return {
        _id: rid, type: entry.uuid ? "document" : "text", name: entry.uuid ? entry.text : "",
        description: entry.uuid ? "" : entry.html ?? escapeHTML(tidy(entry.text)),
        documentUuid: entry.uuid ?? null, img: entry.img ?? null, weight: 1, range: [low, high], drawn: false,
        flags: effect ? { [MODULE_ID]: { effect } } : {}, _stats: stamp, _key: `!tables.results!${_id}.${rid}`,
      };
    }),
  };
  tables.push(doc);
  (uuids[slot] ??= []).push(`Compendium.${MODULE_ID}.tables.RollTable.${_id}`);
  return doc;
}
const d66 = (map, make = (v) => v) => Object.keys(map).map(Number).sort((a, b) => a - b).map((n) => [n, n, make(map[n], n)]);
const list = (start, entries) => entries.map((e, i) => (Array.isArray(e) ? [start + i, start + i, e[0], e[1]] : [start + i, start + i, e]));
const dice = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => `${from + i}d6`);

table("op.issue", "Standard Issue Items", "Operatives", "1d6", list(1, [
  "Balaclava (hides identity)", "Flashlight (can be used as a weapon attachment)", "Knife (1D6 DAMAGE)",
  "MRE field rations (+1D6 HP, one use)", "Pistol (1D6 DAMAGE)", "Riot shield (1 ARMOR, equip as weapon)",
]));
const NOT_BOOK = "<p>Written for this module. Not from the rulebook.</p>";
const grid = (words) => {
  if (words.length !== 36 || new Set(words).size !== 36) throw new Error(`Expected 36 unique words, got ${words.length}`);
  return words.map((w, i) => { const n = (Math.floor(i / 6) + 1) * 10 + (i % 6) + 1; return [n, n, w]; });
};
table("op.codename1", "Codenames: First Word", "Operatives", D66, grid(
  "Atomic Black Blind Broken Burning Cold Concrete Crooked Dead Electric Final Ghost Glass Hollow Iron Last Little Lonesome Midnight Neon Numb Paper Plastic Quiet Rusted Sacred Second Silent Static Third Velvet Violent Wicked Winter Wired Zero".split(" ")), NOT_BOOK);
table("op.codename2", "Codenames: Second Word", "Operatives", D66, grid(
  "Antenna Bishop Cinder Cobra Coyote Curfew Decoy Echo Engine Fuse Gospel Hammer Hound Jackal Lullaby Magpie Marrow Mercy Mirror Moth Needle Oracle Orchid Payload Pilgrim Rook Saint Shrike Signal Splinter Thunder Trigger Vector Viper Wraith Zenith".split(" ")), NOT_BOOK);

const threat = (hp, armor, damage) => ({ hp, armor, damage });
table("hostile.threat", "Threat Rating", "Hostiles", "1d6", list(1, [
  ["EASY: civilians, animals, federal agents", threat("3", "0", "3")],
  ["MEDIUM: soldiers, cops, security guards", threat("3", "1", "1d6")],
  ["HARD: combat androids, elite soldiers", threat("6", "1", "1d6+1")],
  ["EXTREME: evil spirits, alien monsters", threat("9", "2", "1d6+2")],
  ["IMPOSSIBLE: cyborg agents, demigods", threat("12", "2", "2d6")],
  ["NIGHTMARE: mutant hulks, arch-demons", threat("18", "3", "3d6")],
]));
table("hostile.boss", "Boss Rating", "Hostiles", "1d6", list(1, [
  ["EASY BOSS: a mutated bear, a haunted car", threat("9", "1", "1d6")],
  ["MEDIUM BOSS: a baby dragon, a gun truck", threat("12", "2", "1d6+1")],
  ["HARD BOSS: a powerful cyborg, an old wizard", threat("24", "3", "1d6+2")],
  ["EXTREME BOSS: a kraken, an alien superhero", threat("32", "4", "2d6")],
  ["IMPOSSIBLE BOSS: a nuclear mech, a kaiju", threat("45", "5", "4d6")],
  ["NIGHTMARE BOSS: an elder god's final form", threat("60", "6", "6d6")],
]));
Object.assign(tabs.choke, { 11: "CHOKE 1: Battle fugue state", 12: "CHOKE 1: Bribe anyone in charge" });
table("hostile.choke", "CHOKE Scores", "Hostiles", D66, d66(tabs.choke));

Object.assign(tabs.items, { 11: "1D6 crates", 12: "10 foot chain" });
table("gear.weapon", "Weapons", "Gear", D66, d66(tabs.weapons, ([name, damage]) => `${name} (${damage} DAMAGE)`));
table("gear.tag", "Weapon Tags", "Gear", D66, d66(tabs.tags, ([name, text]) => ({ html: `<strong>${name}:</strong> ${escapeHTML(tidy(text))}` }))
  .map((row) => (row[0] === 22 ? [...row, { damageBonus: "1" }] : row)));
table("gear.armor", "Armor", "Gear", "2d6", list(2, [
  "Combat shield (0 ARMOR, accessory)", "Riot shield (1 ARMOR, equip as weapon)", "Heavy riot shield (2 ARMOR, equip as weapon)",
  "Helmet (1 ARMOR, accessory)", "Civilian clothing (0 ARMOR)", "Standard fatigues (0 ARMOR)", "Tactical clothing (1 ARMOR)",
  "Bulletproof vest (1 ARMOR)", "Exoskeleton frame (1 ARMOR)", "Ceramic plate (2 ARMOR)", "Power armor (2 ARMOR)",
]));
table("gear.gadget", "CYCLOPS Gadgets", "Gear", "2d6", d66(tabs.gadgets, ([name, text]) => ({ html: `<strong>${name}:</strong> ${escapeHTML(tidy(text))}` })));
table("gear.item", "Common Items", "Gear", D66, d66(tabs.items));

const bonus = ["1", "2"];
const AUX = {
  "animals.aux": [1, [
    ["Solitary (add +1D6 HP, add +1 or +2 DAMAGE)", { count: "1", hpBonus: "1d6", damageBonus: bonus }],
    ["Pairs (add +1 or +2 DAMAGE)", { count: "2", damageBonus: bonus }],
    ["Packs (1D6 appear)", { count: "1d6" }],
    ["Herds (2D6 or 3D6 appear)", { count: dice(2, 3) }],
    ["Swarms (4D6-10D6 appear)", { count: dice(4, 10) }],
    ["Kaiju (3-6 ARMOR, 6D6-10D6 HP)", { count: "1", armor: ["3", "4", "5", "6"], hp: dice(6, 10) }],
  ]],
  "anomalies.aux": [1, ["None (reason unknown)", "Blip (briefly sighted)", "Pulse (causing isolated disturbances)", "Wave (multiple civilians agitated)", "Spike (large-scale anomalous zone)", "Breach (time-space sinkhole)"]],
  "experiments.aux": [1, [
    "Planned: someone fully understands its workings", "Projected: general information about it exists", "Hypothesized: one concrete fact is known",
    ["Uncontrolled: roll 1D6 extra features", { extra: { feature: "1d6" } }],
    ["Accidental: roll 1D6 extra mistakes", { extra: { detail: "1d6" } }],
    "Freak: openly violating the laws of physics",
  ]],
  "monsters.aux": [1, [
    ["Solitary (add +1D6 HP, add +1 or +2 DAMAGE)", { count: "1", hpBonus: "1d6", damageBonus: bonus }],
    ["Pairs (add +1 or +2 DAMAGE)", { count: "2", damageBonus: bonus }],
    ["Group (1D6 appear)", { count: "1d6" }],
    ["Mob (2D6 or 3D6 appear)", { count: dice(2, 3) }],
    ["Swarm (4D6-10D6 appear)", { count: dice(4, 10) }],
    ["Dire (3-6 ARMOR, 6D6-10D6 HP, roll another horror)", { count: "1", armor: ["3", "4", "5", "6"], hp: dice(6, 10), extra: { detail: "1" } }],
  ]],
  "robots.aux": [1, [
    ["Amateur: no more than 1D6 HP and 1 ARMOR", { hpMax: "1d6", armorMax: "1" }],
    "Hobbyist: explodes for 2D6 DAMAGE upon death",
    ["Academic: no more than 2D6 HP and 2 ARMOR", { hpMax: "2d6", armorMax: "2" }],
    ["Corporate: mash together 1D6 descriptions", { extra: { description: "1d6 - 1" } }],
    ["Federal: roll again for conflicting programming", { extra: { detail: "1" } }],
    ["CYCLOPS: add 1D6 additional features", { extra: { feature: "1d6" } }],
  ]],
  "squads.aux": [1, ["Laughable", "Rookie", "Respected", "Elite", "Feared", "None (too stealthy)"]],
  "squads.aux2": [1, ["Agency (p. 108)", "Corporation (p. 109)", "Criminals (p. 110)", "Insurgents (p. 112)", "CYCLOPS", "Mercenaries"]],
  "aliens.aux": [1, ["Our solar system", "Planet beyond Pluto", "Galactic backwater", "Galactic core", "Another galaxy", "Higher plane"]],
  "aliens.aux2": [1, ["Conquer", "Escape", "Manipulate", "Observe", "Uplift", "Warn"]],
  "celebrities.aux": [2, ["Royalty", "Politician (p. 97)", "Millionaire", "Activist", "Athlete", "Actor", "Musician", "Artist", "Designer", "Scientist (p. 98)", ["Roll twice, ignoring duplicates", { reroll: 2 }]]],
  "civilians.aux": [2, ["Agriculture", "Supply chain", "Public works", "Childcare", "Manufacturing", "Service industry", "Data entry", "Teaching", "Finance", "Medical", "Media and communications"]],
  "politicians.aux": [1, ["Public servant", "Bureaucrat", "Diplomat", "Lawmaker", "Advisor", "Leader"]],
  "politicians.aux2": [1, ["Money", "Image", "Power", "Romance", "Sadism", "Thrills"]],
  "scientists.aux": [1, ["Curiosity", "Ethics", "Nation", "Protocol", "Self", "Superiors"]],
  "scientists.aux2": [1, ["Amateur", "Student", "Technician", "Doctor", "Professor", "Nobel Prize winner"]],
  "soldiers.aux": [2, ["General", "Colonel", "Major", "Captain", "Sergeant", "Private", "Corporal", "Warrant officer", "Lieutenant", "Commander", "Lieutenant commander"]],
  "spies.aux": [1, ["Adjective + animal", "Adjective + title", "Three digit code", "Mythological figure", "“John Doe”-type", "Uses real name"]],
  "spies.aux2": [1, ["RED (need-to-know)", "ORANGE (the basics)", "YELLOW (extra facts)", "GREEN (half-redacted)", "BLUE (key redactions)", "PURPLE (everything)"]],
};
for (const category of CATEGORIES) {
  const source = tabs[category.id];
  const first = category.columns.some((c) => c.key === "name") ? "name" : "description";
  const letters = { [first]: "a", feature: "b", detail: "c" };
  for (const column of category.columns) {
    const slot = `cat.${category.id}.${column.key}`;
    const name = `${category.plural}: ${column.label}`;
    const aux = AUX[`${category.id}.${column.key}`];
    if (aux) table(slot, name, category.plural, aux[0] === 2 ? "2d6" : "1d6", list(aux[0], aux[1]));
    else {
      const rows = d66(source[letters[column.key]]);
      if (category.id === "soldiers" && column.key === "detail") rows.find((r) => r[0] === 44).push({ hpBonus: "1d6" });
      table(slot, name, category.plural, D66, rows);
    }
  }
}

/* ------------------------------- Pre-made actors ------------------------------- */

const actors = [];
function actor(block, n) {
  const npc = block.page >= 133;
  const slot = npc ? "hostile.npc" : "hostile.premade";
  const _id = id(`actor:${block.name}`);
  const hp = /^(\d+) HP\b/.exec(block.head);
  const appear = /([\dD]+(?:(?:-| or )\d+)?) appear/.exec(block.head)?.[1] ?? "";
  const between = /^(\d+)(?:-| or )(\d+)$/.exec(appear);
  const count = between ? `1d${between[2]}` : appear.toLowerCase();
  const choke = /CHOKE (\d): (.+)$/.exec(block.head);
  const flags = { hostile: true, page: block.page, boss: block.boss, count, book: true };
  const items = [];
  const add = (name, type, system, extra = {}) => {
    const iid = id(`item:${block.name}:${items.length}`);
    items.push({ _id: iid, name, type, img: ICONS[type], system, effects: [], folder: null, sort: items.length * 1000, flags: extra, _stats: stamp, _key: `!actors.items!${_id}.${iid}` });
  };
  if (choke) add(`CHOKE ${choke[1]}`, "skill", { description: `<p>${escapeHTML(choke[2])}</p>` });
  for (const [label, text] of block.abil) add(titleCase(label).replace("(Boss Move)", "(BOSS MOVE)"), "skill", { description: `<p>${escapeHTML(text)}</p>` });
  for (const line of block.gear) {
    const { name, type, system, chance } = parseItem(line);
    if (system.description) system.description = `<p>${escapeHTML(system.description)}</p>`;
    add(name, type, system, chance ? { [MODULE_ID]: { chance } } : {});
  }
  const max = hp ? Number(hp[1]) : 0;
  if (!hp) add("No HP", "skill", { description: "<p>The rulebook gives this file no HP score.</p>" });
  const keep = new Set(["CYCLOPS", "ESP", "CQC", "MULE", "ARPANET", "ATF", "AI", "K-9", "CANTICLE"]);
  const name = block.name.split(" ").map((w) => (keep.has(w) ? w : titleCase(w))).join(" ").replace(" Of ", " of ").replace(" The ", " the ").replace(" In ", " in ").replace(" From ", " from ").replace("Alpha-Class", "Alpha-class").replace("Esper", "ESPer");
  const img = `modules/${MODULE_ID}/assets/${npc ? "contact" : "hostile"}.svg`;
  const doc = {
    _id, name, type: "character", img,
    system: { pronouns: "", role: `${npc ? "NPC" : block.boss ? "Boss" : "Enemy"}, p. ${block.page}`, armor: wornArmor(items), warDice: 0, hp: { value: max, min: 0, max } },
    prototypeToken: { name, displayName: 20, displayBars: 20, bar1: { attribute: "hp" }, actorLink: false, appendNumber: true, disposition: npc ? 0 : -1, texture: { src: img } },
    items, effects: [], folder: folder("files", npc ? "Pre-made NPCs" : "Pre-made Enemies", "Actor"), sort: n * 1000, ownership: { default: 0 },
    flags: { [MODULE_ID]: flags }, _stats: stamp, _key: `!actors!${_id}`,
  };
  actors.push(doc);
  return { slot, entry: { text: name, uuid: `Compendium.${MODULE_ID}.files.Actor.${_id}`, img }, page: block.page, boss: block.boss, name: block.name };
}
const ICONS = { skill: "icons/svg/book.svg", weapon: "icons/svg/sword.svg", armor: "icons/svg/shield.svg", gear: "icons/svg/item-bag.svg" };
const files = stats.map(actor);

// The rulebook's D66 order, by rulebook name.
const order = {
  "hostile.premade": "Amateur terrorist|Antarean warpriest|Beat cop|Bio-botflies|Bounty hunter|Bughog|CYCLOPS goon|CYCLOPS heavy trooper|CYCLOPS specialist|Closet fascist|Cyborg ninja|Demon cur|Enhanced supersoldier|Federal agent|Gamma stain|Giant snake|Grey observer|Hit-droid|Ikara, Queen of the Sea|International spy|Kandahar giant|Local guerilla|MULE frame|Marian apparition|Mechagator|Mobile Platform CANTICLE|Nightwalker|Pacific Theater ghost|Pirate Hind|Runaway ESPer|Scorpion mine|Security contractor|Serial killer|Sewer beast|Unfrozen osteomorph|Writhing mass of flesh",
  "hostile.npc": "ARPANET expert|ATF magnet|Alpha-class AI|Arms dealer|Bounty clerk|CQC expert|CYCLOPS archivist|CYCLOPS plant|CYCLOPS scientist|Corrupt accountant|Doctor Stigmata|Galt|Info broker|K-9 unit|Libra Sun|Living prophecy|Lost angel|Man from Taured|Man in black|Masterless robot|Murder victim|Narco-submarine|Private escort|Public servant|Puppet sensei|Rebuilt survivor|Scurvy dog|Serum inventor|Starchild|Street racer|Talking motorcycle|Test subject|Transhumanist|Transport manager|Ultrahuman liberationist|Whistleblower",
};
for (const [slot, names] of Object.entries(order)) {
  const entries = names.split("|").map((name) => {
    const file = files.find((f) => f.slot === slot && f.name === name.toUpperCase());
    if (!file) throw new Error(`Missing pre-made file: ${name}`);
    return file.entry;
  });
  table(slot, slot.endsWith("npc") ? "Pre-Made NPCs" : "Pre-Made Enemies", "Hostiles", D66, grid(entries.map((e) => e.text)).map((row, i) => [row[0], row[1], entries[i]]));
}

/* --------------------------------- Trait data ---------------------------------- */

const packDocs = (name) => readdirSync(path.join(compendium, "src/packs", name)).map((f) => JSON.parse(readFileSync(path.join(compendium, "src/packs", name, f), "utf8")));
const gearDocs = new Map(packDocs("core_traits_gear").map((d) => [d.name.toLowerCase().replaceAll("’", "'"), d]));
const skillDocs = new Map(packDocs("core_traits_skills").map((d) => [d.name.toLowerCase(), d]));
// These lines use a different bullet in the PDF, so they were read separately.
const LINES = {
  112: "Fuzzy dice (gives any vehicle +2 MAX HP), +1 REFLEXIVE", 113: "Substance detector (pings on proximity), +6 MAX HP",
  114: "Hand cannon (1D6+1 DAMAGE), -1 TACTICAL", 115: "Two SMGs (1D6 DAMAGE each), +1 FORCEFUL",
  116: "Civilian outfit (0 ARMOR, blend into crowds), -1 FORCEFUL", 124: "Power armor (2 ARMOR, cannot be unequipped), -2 REFLEXIVE",
  125: "Art supplies (one use), +2 CREATIVE", 132: "Lightning grenade (1D6 DAMAGE, one use), -1 TACTICAL",
  134: "Minigun (1D6+2 DAMAGE), -2 TACTICAL", 532: "Performing accoutrement (e.g. instrument, baton, mic), +1 CREATIVE",
};
const traits = {};
for (const [number, raw] of Object.entries(read("traits_raw.json"))) {
  const line = LINES[number] ?? raw.g;
  const { gear, mods, hasMods } = parseLoadout(line);
  if (!hasMods || gear.length !== 1) throw new Error(`Trait ${number} ${raw.n}: could not read "${line}"`);
  const skill = skillDocs.get(raw.n.trim().toLowerCase());
  const name = gear[0].name.toLowerCase().replaceAll("’", "'").replace("two smgs", "smg");
  const item = gearDocs.get(name);
  if (!skill || !item) throw new Error(`Trait ${number} ${raw.n}: no compendium match for "${name}"`);
  gearDocs.delete(name);
  const modText = line.slice(line.lastIndexOf(", ", line.search(/[+-]\d+(?:D6)?\s+(?:to |when |FORCEFUL|TACTICAL|CREATIVE|REFLEXIVE|MAX HP|ARMOR|WAR|DAMAGE)[^()]*$/)) + 2);
  traits[skill._id] = { number: Number(number), name: skill.name, gear: item._id, quantity: number === "115" ? 2 : 1, line, mods: modText };
  if (JSON.stringify(mods) !== JSON.stringify(parseLoadout(`X, ${modText}`).mods)) throw new Error(`Trait ${number}: "${modText}"`);
}
if (gearDocs.size) throw new Error(`Unused gear: ${[...gearDocs.keys()]}`);

uuids["op.traits"] = [`Compendium.${COMPENDIUM_ID}.rollable_tables.RollTable.JtVKXqNyYze2gsRd`];
uuids["op.roles"] = [`Compendium.${COMPENDIUM_ID}.rollable_tables.RollTable.1k4jJNoQbzowT0ry`];
uuids["op.name"] = ["soldiers", "spies"].flatMap((c) => uuids[`cat.${c}.name`]);
uuids["op.feature"] = ["soldiers", "spies"].flatMap((c) => uuids[`cat.${c}.feature`]);
uuids["op.anecdote"] = uuids["cat.soldiers.detail"];

writeFileSync(path.join(root, "module/scripts/generated.mjs"), `// Written by tools/build.mjs. Do not edit.
/** The tables that fill each slot when nothing has been changed in Table Sources. */
export const DEFAULT_TABLES = ${JSON.stringify(uuids, null, 2)};

/** Rulebook gear and stat changes for each core trait, by the trait's compendium ID. */
export const CORE_TRAITS = ${JSON.stringify(traits, null, 1)};
`);

/* ------------------------------------ Packs ------------------------------------- */

for (const [pack, docs] of [["tables", tables], ["files", actors]]) {
  const src = path.join(root, "build", pack);
  const out = path.join(root, "module/packs", pack);
  rmSync(src, { recursive: true, force: true });
  rmSync(out, { recursive: true, force: true });
  mkdirSync(src, { recursive: true });
  const all = [...docs, ...[...folders.values()].filter((f) => f.pack === pack).map((f) => f.doc)];
  for (const doc of all) writeFileSync(path.join(src, `${doc._id}.json`), JSON.stringify(doc, null, 2));
  await compilePack(src, out, { log: false });
  console.log(`${pack}: ${docs.length} documents`);
}
console.log(`traits: ${Object.keys(traits).length}`);
