import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import { install } from "./mock.mjs";
import { load } from "./data.mjs";

const root = path.resolve(import.meta.dirname, "..");
install(globalThis, load(root, process.env.FIST_COMPENDIUM));
await import("../module/scripts/main.mjs");
Hooks.callAll("init");
const { api } = game.modules.get("fist-dossier-generator");
const parse = await import("../module/scripts/parse.mjs");
const gen = await import("../module/scripts/generator.mjs");
const sources = await import("../module/scripts/sources.mjs");
const { CATEGORIES } = await import("../module/scripts/config.mjs");

/** The shapes that the system's data models and damage button accept. */
function checkActor(a) {
  assert.equal(a.type, "character");
  assert.ok(a.name);
  for (const v of [a.system.hp.value, a.system.hp.max, a.system.armor, a.system.warDice]) assert.ok(Number.isInteger(v) && v >= 0, `${a.name}: ${JSON.stringify(a.system)}`);
  for (const i of a.items) {
    assert.ok(["skill", "gear", "weapon", "armor"].includes(i.type), i.type);
    assert.ok(i.name && !/undefined|null/.test(i.name), i.name);
    assert.equal(typeof (i.system.description ?? ""), "string");
    assert.doesNotMatch(i.system.description ?? "", /undefined|â€|Ã/);
    if (i.type === "weapon") assert.match(i.system.damage ?? "", /^(\d+|\d+d\d+([+-]\d+)?)?$/, `${i.name}: ${i.system.damage}`);
    if (i.type === "armor") assert.ok(Number.isInteger(i.system.armor));
  }
}

test("every default slot has tables that can be rolled", async () => {
  for (const slot of sources.getSlots()) {
    const list = await sources.listSlot(slot.id);
    assert.ok(list.length >= 6, slot.id);
    assert.ok(await sources.rollSlot(slot.id), slot.id);
    for (const e of list) assert.ok(e.text && !/^\d+\./.test(e.text), `${slot.id}: ${e.text}`);
  }
});

test("all 216 core traits resolve to a skill, gear, and a stat change", async () => {
  const list = await sources.listSlot("op.traits");
  assert.equal(list.length, 216);
  for (const entry of list) {
    const trait = await gen.readTrait(entry);
    assert.ok(trait.complete && trait.items.length >= 2, trait.name);
    assert.equal(trait.items[0].type, "skill");
    assert.notEqual(gen.modSummary(trait), "No stat change", trait.name);
  }
});

test("rulebook example: ZERO has INTERROGATE and VETERAN", async () => {
  const list = await sources.listSlot("op.traits");
  const draft = gen.newOperative();
  draft.traits = [await gen.readTrait(list.find((e) => e.name === "Interrogation")), await gen.readTrait(list.find((e) => e.name === "Veteran"))];
  draft.issue = (await sources.listSlot("op.issue"))[0];
  const zero = await gen.buildOperative(draft);
  assert.deepEqual([zero.system.armor, zero.system.hp.max, zero.system.warDice], [1, 6, 0]);
  assert.deepEqual(Object.values(zero.system.attributes).map((a) => a.value), [1, 0, 0, 0]);
  assert.deepEqual(zero.items.filter((i) => i.type !== "skill").map((i) => i.name), ["Combat knife", "Assault rifle", "Balaclava"]);
});

test("traits with another form carry an extra trait that leaves the stats alone", async () => {
  const list = await sources.listSlot("op.traits");
  const find = (name) => list.find((e) => e.name.toLowerCase() === name);
  const total = { henshin: 1, lycanthrope: 1, sleeper: 2, stand: 1, volatile: 1 };
  for (const [name, count] of Object.entries(total)) {
    for (let i = 0; i < 60; i++) {
      const draft = gen.newOperative();
      await gen.setTrait(draft, 0, find(name));
      await gen.rollTrait(draft, 1);
      const [trait, other] = draft.traits;
      assert.equal(trait.forms.length, count);
      const names = [trait, other, ...trait.forms].map((t) => t.name);
      assert.equal(new Set(names).size, names.length, names.join());
      if (name === "stand") trait.details.bonus = "Works <twice>";
      draft.issueMode = "hp";
      const withForms = await gen.buildOperative(draft);
      checkActor(withForms);
      const skills = withForms.items.filter((x) => x.name.startsWith(`${trait.name}: `));
      assert.equal(skills.length, count);
      const marked = withForms.items.filter((x) => x.name.endsWith(`[${trait.name.toUpperCase()}]`));
      assert.equal(marked.length > 0, name !== "lycanthrope");
      if (name === "lycanthrope") assert.equal(trait.forms[0].name, "Hybrid");
      if (name === "stand") assert.match(withForms.items[0].system.description, /Bonus: Works &lt;twice&gt;/);
      delete trait.forms;
      assert.deepEqual((await gen.buildOperative(draft)).system, withForms.system);
    }
  }
  const draft = gen.newOperative();
  await gen.setTrait(draft, 0, find("ace"));
  assert.equal(draft.traits[0].forms, undefined);
});

test("500 random operatives are valid and never repeat a trait", async () => {
  for (let i = 0; i < 500; i++) {
    const data = await api.generateOperative({ create: false });
    checkActor(data);
    const skills = data.items.filter((x) => x.type === "skill").map((x) => x.name);
    assert.equal(new Set(skills).size, skills.length);
  }
});

test("a role that is taken is not rolled again", async () => {
  const roles = await sources.listSlot("op.roles");
  for (const r of roles.slice(1)) await Actor.create({ name: "x", type: "character", system: { role: gen.readRole(r).name }, items: [], flags: { "fist-dossier-generator": { operative: true } } });
  const draft = gen.newOperative();
  for (let i = 0; i < 10; i++) { await gen.rollRole(draft); assert.equal(draft.role.name, gen.readRole(roles[0]).name); }
  game.actors.clear();
});

test("every archetype makes valid files", async () => {
  for (const id of [...CATEGORIES.map((c) => c.id), "enemies", "contacts"]) {
    for (let i = 0; i < 60; i++) {
      const data = await api.generateNpc({ category: id, threat: i % 2 ? "random" : undefined, boss: i % 5 === 0, create: false });
      checkActor(data);
      assert.ok(data.flags["fist-dossier-generator"].count >= 1);
      if (!["enemies", "contacts"].includes(id)) assert.ok(data.system.hp.max >= 1);
    }
  }
});

test("table effects change the numbers", async () => {
  const draft = gen.newNpc("animals");
  await gen.setSource(draft, "animals");
  const amounts = await sources.listSlot("cat.animals.aux");
  await gen.pickColumn(draft, "aux", amounts[5].key);
  assert.ok(draft.rolls.armor >= 3 && draft.rolls.armor <= 6 && draft.rolls.hp >= 6);
  await gen.pickColumn(draft, "aux", amounts[0].key);
  assert.ok(draft.rolls.hp >= 4 && draft.rolls.hp <= 9 && draft.rolls.damageBonus >= 1);
  await gen.setSource(draft, "monsters");
  await gen.rollColumn(draft, "detail");
  await gen.pickColumn(draft, "aux", (await sources.listSlot("cat.monsters.aux"))[5].key);
  assert.equal(draft.columns.detail.length, 2);
});

test("item lines parse", () => {
  const p = (s) => { const i = parse.parseItem(s); return [i.name, i.type, i.system.damage ?? i.system.armor, i.system.uses?.max, i.system.description, i.chance]; };
  assert.deepEqual(p("2-in-1D6: Wrist rockets (1D6 DAMAGE, REMOTE, six uses)"), ["Wrist rockets", "weapon", "1d6", 6, "REMOTE.", 2]);
  assert.deepEqual(p("Riot helmet (1 ARMOR, accessory)"), ["Riot helmet", "armor", 1, undefined, "", null]);
  assert.deepEqual(p("Chevrolet Impala car (8 HP, 1 ARMOR)"), ["Chevrolet Impala car", "gear", undefined, undefined, "8 HP, 1 ARMOR.", null]);
  assert.equal(parse.addDamage("3", 1), "4");
  assert.equal(parse.addDamage("1d6+2", -2), "1d6");
  assert.equal(parse.repairEncoding("raison d'Ãªtreâ€”no"), "raison d'être—no");
  assert.equal(parse.repairEncoding("café, naïve, Ångström, “ok”"), "café, naïve, Ångström, “ok”");
});

test("a pasted add-on trait table works from end to end", async () => {
  const { formula, rows, problems } = parse.parseTableText(`1. CRYPTID: You are hard to photograph. Cameras
always blur.
• Blurry photo (proof of nothing, one use), +2 REFLEXIVE
2. MOLE: You dig fast. Drill (1D6 DAMAGE), -1 CREATIVE, +2 MAX HP
3. BLANK: You have no notable features.`);
  assert.equal(formula, "1d3");
  assert.equal(problems.length, 0);
  const table = await RollTable.create({ name: "Add-on", formula, results: rows.map((r) => ({ type: "text", description: r.text.replace(/\n/g, "<br>"), range: r.range, weight: 1 })) });
  await sources.saveSource("op.traits", table.uuid, { custom: true });
  const [core] = await sources.getSources("op.traits");
  await sources.saveSource("op.traits", core.uuid, { enabled: false });
  const traits = await Promise.all((await sources.listSlot("op.traits")).map(gen.readTrait));
  assert.deepEqual(traits.map((t) => t.name), ["Cryptid", "Mole", "Blank"]);
  assert.equal(traits[0].description, "You are hard to photograph. Cameras always blur.");
  assert.equal(traits[0].mods.attributes.reflexive, 2);
  assert.equal(traits[0].items[1].system.uses.max, 1);
  assert.equal(traits[1].items[1].system.damage, "1d6");
  assert.deepEqual([traits[1].mods.attributes.creative, traits[1].mods.maxHp], [-1, 2]);
  assert.equal(traits[2].complete, false);
  checkActor(await api.generateOperative({ create: false }));
  await sources.saveSource("op.traits", table.uuid, null);
  await sources.saveSource("op.traits", core.uuid, { enabled: true });
  assert.equal((await sources.listSlot("op.traits")).length, 216);
});

test("dice are read from pasted row numbers", () => {
  const rows = (ns) => parse.parseTableText(ns.map((n) => `${n}. x`).join("\n"));
  const six = [1, 2, 3, 4, 5, 6];
  assert.equal(rows(six.flatMap((a) => six.map((b) => a * 10 + b))).formula, "(1d6 * 10) + 1d6");
  assert.equal(rows([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]).formula, "2d6");
  assert.equal(rows([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]).formula, "1d12");
  assert.match(rows([1, 2, 4]).problems[0], /No entry for 3/);
  assert.equal(parse.parseTableText("alpha\nbeta").formula, "1d2");
});

test("tagged tables and API tables are found without setup", async () => {
  await RollTable.create({ name: "t", formula: "1d1", results: [{ type: "text", description: "Chupacabra", range: [1, 1] }] });
  const table = [...game.tables].at(-1);
  table.flags = { "fist-dossier-generator": { slot: "cat.monsters.description" } };
  sources.clearCache();
  assert.ok((await sources.listSlot("cat.monsters.description")).some((e) => e.text === "Chupacabra"));
  api.registerCategory({ id: "cryptids", label: "Cryptid", plural: "Cryptids" });
  api.registerTables({ slot: "cat.cryptids.description", uuid: table.uuid });
  const data = await api.generateNpc({ category: "cryptids", create: false });
  checkActor(data);
  assert.equal(data.name, "Chupacabra");
});

test("filing creates an actor, and filing to an owned character keeps or replaces its items", async () => {
  const actor = await api.generateOperative();
  assert.ok(!actor.items.some((i) => /feature|anecdote|personnel/i.test(i.name)));
  assert.ok(actor.folder && log.messages.at(-1).content.includes(actor.name.slice(0, 3)));
  const { fileActor } = await import("../module/scripts/file.mjs");
  const before = actor.items.size;
  const data = await api.generateOperative({ create: false });
  globalThis.dialogAnswer = "cancel";
  assert.equal(await fileActor(data, { targetId: actor.id }), null);
  assert.equal(actor.items.size, before);
  globalThis.dialogAnswer = "replace";
  await fileActor(data, { targetId: actor.id });
  assert.equal(actor.items.size, data.items.length);
  assert.equal(actor.name, data.name);
  const npc = await api.generateNpc({ category: "monsters" });
  assert.deepEqual(log.messages.at(-1).whisper, ["gm"]);
  assert.equal(npc.prototypeToken.actorLink, false);
});
