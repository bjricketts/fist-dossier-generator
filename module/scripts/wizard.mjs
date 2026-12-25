import { MODULE_ID, TRAIT_FORMS } from "./config.mjs";
import * as gen from "./generator.mjs";
import { ATTRIBUTES, plain } from "./parse.mjs";
import { findEntry, getCategories, listSlot } from "./sources.mjs";
import { canFile, fileActor, getTargets } from "./file.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

const STEPS = {
  operative: [
    { id: "traits", label: "Traits" }, { id: "issue", label: "Standard issue" }, { id: "role", label: "Role" },
    { id: "identity", label: "Identity" }, { id: "review", label: "File" },
  ],
  npc: [
    { id: "source", label: "Archetype" }, { id: "profile", label: "Profile" }, { id: "threat", label: "Threat" },
    { id: "equipment", label: "Equipment" }, { id: "review", label: "File" },
  ],
  premade: [{ id: "source", label: "Archetype" }, { id: "premade", label: "Selection" }, { id: "review", label: "File" }],
};

export class DossierWizard extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "fist-dossier-wizard",
    classes: ["fdg", "fdg-wizard"],
    position: { width: 880, height: 720 },
    window: { title: "FIST: Dossier Generator", icon: "fa-solid fa-folder-open", resizable: true },
    actions: {
      start: DossierWizard.#onStart,
      home: DossierWizard.#onHome,
      step: DossierWizard.#onStep,
      next: DossierWizard.#onNext,
      back: DossierWizard.#onBack,
      roll: DossierWizard.#onRoll,
      rollAll: DossierWizard.#onRollAll,
      lock: DossierWizard.#onLock,
      source: DossierWizard.#onSource,
      reveal: DossierWizard.#onReveal,
      file: DossierWizard.#onFile,
      open: DossierWizard.#onOpen,
      again: DossierWizard.#onAgain,
      sources: () => game.modules.get(MODULE_ID).api.openSources(),
    },
  };

  static PARTS = {
    main: { template: `modules/${MODULE_ID}/templates/wizard.hbs`, scrollable: [".fdg-page"] },
  };

  draft = null;
  step = null;
  targetId = "";
  filed = null;
  #queue = Promise.resolve();

  get steps() {
    if (!this.draft) return [];
    if (this.draft.kind === "operative") return STEPS.operative;
    return gen.isPremade(this.draft) ? STEPS.premade : STEPS.npc;
  }

  /* --------------------------------- Context --------------------------------- */

  async _prepareContext() {
    const draft = this.draft;
    const context = { isGM: game.user.isGM, draft, step: this.step, date: stampDate(), filed: this.filed };
    if (!draft) return context;

    const steps = this.steps;
    const at = steps.findIndex((s) => s.id === this.step);
    context.steps = steps.map((s, i) => ({ ...s, number: i + 1, active: i === at, done: i < at }));
    context.stepLabel = steps[at].label;
    context.stepNumber = at + 1;
    context.stepCount = steps.length;
    context.first = at === 0;
    context.last = at === steps.length - 1;
    context.operative = draft.kind === "operative";
    context.is = { [this.step]: true };
    context.locks = draft.locks;
    await this[`_prepare${this.step[0].toUpperCase()}${this.step.slice(1)}`]?.(context);
    return context;
  }

  async #options(slot, selected) {
    const entries = await listSlot(slot);
    entries.sort((a, b) => a.table.localeCompare(b.table) || a.order - b.order);
    const tables = new Set(entries.map((e) => e.table));
    return entries.map((e) => {
      const text = plain(e.uuid ? e.name : e.text).split("\n")[0];
      const label = `${e.range}. ${text.length > 80 ? `${text.slice(0, 78)}...` : text}`;
      return { key: e.key, label: tables.size > 1 ? `${label} [${e.table}]` : label, selected: e.key === selected };
    });
  }

  async _prepareTraits(context) {
    const entries = await this.#options("op.traits");
    context.noTraits = !entries.length;
    const describe = (trait, index, form) => ({
      index, form, trait,
      options: entries.map((e) => ({ ...e, selected: e.key === trait?.key })),
      summary: trait && gen.modSummary(trait),
      gear: trait?.items.slice(1).map(describeItem),
      choices: trait?.mods.choice ? ATTRIBUTES.map((a) => ({ value: a, label: a.toUpperCase(), selected: a === trait.choice })) : null,
    });
    context.traits = this.draft.traits.map((trait, index) => {
      const rules = trait?.forms && TRAIT_FORMS[trait.name.toLowerCase()];
      return {
        ...describe(trait, index), number: index + 1, field: `trait${index}`, locked: this.draft.locks[`trait${index}`],
        extra: rules && {
          label: rules.label, note: rules.note, fixed: rules.fixed,
          forms: trait.forms.map((form, i) => describe(form, index, i)),
          details: rules.ask?.map(([key, label]) => ({ key, label, index, value: trait.details[key] ?? "" })),
        },
      };
    });
  }

  async _prepareIssue(context) {
    const { draft } = this;
    context.modes = [
      { value: "item", label: "Standard issue item", active: draft.issueMode === "item" },
      { value: "hp", label: "+1D6 MAX HP", active: draft.issueMode === "hp" },
      { value: "warDice", label: "+1D6 WAR DICE", active: draft.issueMode === "warDice" },
    ];
    if (draft.issueMode === "item") {
      context.options = await this.#options("op.issue", draft.issue?.key);
      context.result = draft.issue?.text;
    } else {
      const value = draft.issueMode === "hp" ? draft.hpBonus : draft.warDice;
      context.result = value ? `+${value} ${draft.issueMode === "hp" ? "MAX HP" : "WAR DICE"}` : "";
    }
  }

  async _prepareRole(context) {
    const { role } = this.draft;
    context.options = await this.#options("op.roles", role?.key);
    const holder = role && gen.rolesInUse(this.targetId).get(role.name.toLowerCase());
    if (holder) context.conflict = holder;
  }

  async _prepareSource(context) {
    const { source } = this.draft;
    const card = (id, label, note) => ({ id, label, note, active: id === source });
    const categories = getCategories();
    context.groups = [
      { label: "People", cards: categories.filter((c) => c.person && !c.custom).map((c) => card(c.id, c.label)) },
      { label: "Threats", cards: categories.filter((c) => !c.person && !c.custom).map((c) => card(c.id, c.label)) },
    ];
    const custom = categories.filter((c) => c.custom);
    if (custom.length) context.groups.push({ label: "Custom", cards: custom.map((c) => card(c.id, c.label)) });
    context.groups.push({ label: "Pre-made", cards: [card("enemies", "Enemies", "p. 125-132"), card("contacts", "Contacts", "p. 133-140")] });
  }

  async _preparePremade(context) {
    context.options = await this.#options(gen.premadeSlot(this.draft), this.draft.premade?.key);
    context.sheet = await this.#sheet();
  }

  async _prepareProfile(context) {
    const category = gen.getCategory(this.draft.source);
    context.category = category;
    context.columns = await Promise.all(category.columns.map(async (column) => {
      const entries = this.draft.columns[column.key] ?? [];
      const options = await this.#options(`cat.${category.id}.${column.key}`, entries[0]?.key);
      return { ...column, options, extra: entries.slice(1).map((e) => e.text), locked: this.draft.locks[column.key], empty: !options.length };
    }));
    context.suggestedName = gen.suggestName(this.draft);
  }

  async _prepareThreat(context) {
    const { draft } = this;
    const category = gen.getCategory(draft.source);
    context.options = await this.#options(draft.boss ? "hostile.boss" : "hostile.threat", draft.threat?.key);
    context.numbers = [
      { label: "HP", value: draft.rolls.hp }, { label: "ARMOR", value: draft.rolls.armor },
      { label: "DAMAGE", value: `${draft.rolls.damage ?? ""}${draft.rolls.damageBonus ? `, +${draft.rolls.damageBonus}` : ""}`.toUpperCase() },
      { label: "APPEARING", value: draft.rolls.count },
    ];
  }

  async _prepareEquipment(context) {
    const { draft } = this;
    const category = gen.getCategory(draft.source);
    const choice = (value, label, current) => ({ value, label, active: value === current });
    context.arms = [choice("natural", "Natural attack", draft.arms), choice("weapon", "Weapons table", draft.arms), choice("none", "Unarmed", draft.arms)];
    context.armorModes = [
      choice("threat", "From threat rating", draft.armorMode), choice("table", "Armor table", draft.armorMode),
      ...(category.armor && category.armor !== "none" ? [choice("standard", category.armor.replace(/ \(.*/, ""), draft.armorMode)] : []),
      choice("none", "None", draft.armorMode),
    ];
    context.weaponOptions = await this.#options("gear.weapon", draft.weapon?.key);
    context.tagOptions = await this.#options("gear.tag", draft.tag?.key);
    context.armorOptions = await this.#options("gear.armor", draft.armor?.key);
    context.chokeOptions = await this.#options("hostile.choke", draft.choke?.key);
    context.armed = draft.arms === "weapon";
    context.armorTable = draft.armorMode === "table";
    context.extras = [
      category.issue && { field: "issue", label: "Standard issue item", text: draft.issue?.text },
      category.gadget && { field: "gadget", label: "CYCLOPS gadget", text: draft.gadget?.text },
      category.items && { field: "items", label: `Common items (${category.items.toUpperCase()})`, text: draft.items.map((e) => e.text).join(", ") },
    ].filter(Boolean);
  }

  async _prepareReview(context) {
    context.sheet = await this.#sheet();
    const targets = getTargets(this.draft);
    context.targets = targets.map((t) => ({ ...t, selected: t.id === this.targetId }));
    context.canFile = canFile(this.draft, this.targetId);
    context.canCreate = game.user.can("ACTOR_CREATE");
    context.nameField = this.draft.kind === "operative" ? "codename" : "name";
  }

  async #sheet() {
    const data = await gen.build(this.draft);
    if (!data) return null;
    const { system } = data;
    const operative = this.draft.kind === "operative";
    return {
      name: data.name, img: data.img, role: system.role, pronouns: system.pronouns, operative,
      attributes: operative ? ATTRIBUTES.map((a) => ({ key: a, label: a, value: system.attributes[a].value })) : [],
      armor: system.armor, warDice: system.warDice, hp: system.hp.max, count: data.flags?.[MODULE_ID]?.count ?? 1,
      skills: data.items.filter((i) => i.type === "skill").map((i) => ({ name: i.name, text: plain(i.system.description) })),
      gear: data.items.filter((i) => i.type !== "skill").map(describeItem),
    };
  }

  /* ---------------------------------- Input ---------------------------------- */

  _onFirstRender(context, options) {
    super._onFirstRender(context, options);
    this.element.addEventListener("change", (event) => this.#onChange(event));
  }

  /** Run changes one at a time, in the order they were made, then redraw. */
  #run(task) {
    this.#queue = this.#queue.then(async () => {
      this.element?.classList.add("fdg-busy");
      try {
        await task();
        await this.render();
      } catch (error) {
        console.error(`${MODULE_ID} |`, error);
        ui.notifications.error(`Dossier Generator: ${error.message}`);
      } finally {
        this.element?.classList.remove("fdg-busy");
      }
    });
    return this.#queue;
  }

  #onChange(event) {
    const input = event.target;
    const { field, type } = input.dataset;
    if (!field || !this.draft) return;
    const { draft } = this;
    const value = input.type === "checkbox" ? input.checked : input.value;

    // Typed values are stored without a redraw. A redraw here would replace the
    // button that the person is already pressing, and the click would be lost.
    if (!type) {
      draft[field] = value;
      return;
    }
    if (type === "detail") {
      draft.traits[Number(field)].details[input.dataset.detail] = value;
      return;
    }
    if (type === "number") {
      const number = Math.trunc(Number(value));
      if (value === "" || !Number.isFinite(number)) {
        delete draft.overrides[field];
        return this.#run(() => {});
      }
      draft.overrides[field] = ATTRIBUTES.includes(field) ? number : Math.max(field === "count" ? 1 : 0, number);
      return;
    }

    return this.#run(async () => {
      switch (type) {
        case "trait": {
          await gen.setTrait(draft, Number(field), await findEntry("op.traits", value));
          draft.overrides = {};
          return;
        }
        case "form": {
          const entry = await findEntry("op.traits", value);
          draft.traits[Number(field)].forms[Number(input.dataset.form)] = entry ? await gen.readTrait(entry) : null;
          return;
        }
        case "traitChoice": {
          const trait = draft.traits[Number(field)];
          const { form } = input.dataset;
          (form ? trait.forms[Number(form)] : trait).choice = value;
          draft.overrides = {};
          return;
        }
        case "entry": {
          const slot = input.dataset.slot;
          const entry = value ? await findEntry(slot, value) : null;
          draft[field] = field === "role" && entry ? gen.readRole(entry) : entry;
          if (["threat", "tag"].includes(field)) await gen.rollNumbers(draft);
          return;
        }
        case "column": return gen.pickColumn(draft, field, value);
        case "premade": return gen.pickPremade(draft, value);
        case "mode":
          if (field === "issueMode") return gen.rollIssue(draft, value);
          draft[field] = value;
          if (field === "arms") await gen.rollNumbers(draft);
          return;
        case "boss": draft.boss = value; return gen.rollThreat(draft);
        case "toggle":
          draft[field] = value;
          if (field === "useTag") await gen.rollNumbers(draft);
          return;
        case "target": this.targetId = value; draft.targetId = value; return;
      }
    });
  }

  static #onStart(event, target) {
    return this.start(target.dataset.kind);
  }

  async start(kind) {
    this.filed = null;
    this.targetId = "";
    if (kind === "npc" && !game.user.isGM) return;
    if (kind === "operative") {
      this.draft = gen.newOperative();
      this.step = "traits";
    } else {
      this.draft = gen.newNpc();
      await gen.setSource(this.draft, this.draft.source);
      this.step = "source";
    }
    await this.render({ force: true });
  }

  static #onHome() {
    this.draft = this.step = this.filed = null;
    return this.render();
  }

  static #onStep(event, target) {
    return this.#go(this.steps.findIndex((s) => s.id === target.dataset.step));
  }

  static #onNext() {
    return this.#go(this.steps.findIndex((s) => s.id === this.step) + 1);
  }

  static #onBack() {
    return this.#go(this.steps.findIndex((s) => s.id === this.step) - 1);
  }

  #go(index) {
    return this.#run(async () => {
      const next = this.steps[index];
      if (!next || this.filed) return;
      this.step = next.id;
      // Open each page with something on it, so the first visit is a roll.
      const { draft } = this;
      if (next.id === "issue" && draft.issueMode === "item" && !draft.issue) await gen.rollIssue(draft);
      if (next.id === "role" && !draft.role) await gen.rollRole(draft);
      if (next.id === "identity" && !draft.codename) for (const f of ["codename", "realName"]) await gen.rollField(draft, f);
      if (next.id === "premade" && !draft.premade) await gen.pickPremade(draft);
      if (next.id === "profile" && !Object.keys(draft.columns).length) await gen.rollNpc(draft);
    });
  }

  static #onRoll(event, target) {
    const { field, index, column, form } = target.dataset;
    const { draft } = this;
    return this.#run(async () => {
      if (form) return gen.rollForm(draft, draft.traits[Number(index)], Number(form));
      if (index !== undefined) {
        draft.overrides = {};
        return gen.rollTrait(draft, Number(index));
      }
      if (column) return gen.rollColumn(draft, column);
      if (field === "premade") return gen.pickPremade(draft);
      if (field === "threat") return gen.rollThreat(draft, { random: true });
      if (field === "numbers") return gen.rollNumbers(draft);
      if (draft.kind === "operative") return gen.rollField(draft, field);
      return gen.rollGear(draft, field);
    });
  }

  static #onRollAll() {
    const { draft } = this;
    return this.#run(async () => {
      if (draft.kind === "operative") await gen.rollOperative(draft);
      else await gen.rollNpc(draft);
      this.step = "review";
    });
  }

  static #onLock(event, target) {
    const { field } = target.dataset;
    this.draft.locks[field] = !this.draft.locks[field];
    return this.render();
  }

  static #onSource(event, target) {
    return this.#run(() => gen.setSource(this.draft, target.dataset.source));
  }

  static #onReveal() {
    this.draft.showRealName = !this.draft.showRealName;
    return this.render();
  }

  static #onFile() {
    return this.#run(async () => {
      if (this.filed) return;
      const actor = await fileActor(await gen.build(this.draft), { targetId: this.targetId, draft: this.draft });
      if (!actor) return;
      this.filed = { uuid: actor.uuid, name: actor.name };
      actor.sheet?.render(true);
    });
  }

  static async #onOpen() {
    (await fromUuid(this.filed.uuid))?.sheet?.render(true);
  }

  static #onAgain() {
    const { draft } = this;
    this.filed = null;
    this.targetId = "";
    return this.#run(async () => {
      if (draft.kind === "operative") {
        this.draft = gen.newOperative();
        this.step = "traits";
      } else {
        this.draft = gen.newNpc();
        await gen.setSource(this.draft, draft.source);
        this.step = "source";
      }
    });
  }
}

function describeItem(item) {
  const { system } = item;
  const tags = [];
  if (item.type === "weapon") tags.push(system.damage ? `${system.damage.toUpperCase()} DAMAGE` : "DAMAGE VARIES");
  if (item.type === "armor") tags.push(`${system.armor ?? 0} ARMOR`);
  if (system.isAccessory) tags.push("ACCESSORY");
  if (system.isLimitedUses && system.uses?.max) tags.push(`${system.uses.max} ${system.uses.max === 1 ? "USE" : "USES"}`);
  return { name: item.name, tags: tags.join(", "), text: plain(system.description) };
}

/** Today's day and month, forty-odd years ago. */
function stampDate() {
  const now = new Date();
  const month = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"][now.getMonth()];
  return `${String(now.getDate()).padStart(2, "0")} ${month} 1983`;
}
