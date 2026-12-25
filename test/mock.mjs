/** A small stand-in for the parts of Foundry that the module calls. Runs in Node and in a browser. */
export function install(g, { tables, actors, items }) {
  class Collection2 extends Map {
    get size2() { return this.size; }
    [Symbol.iterator]() { return this.values(); }
    filter(f) { return [...this.values()].filter(f); }
    find(f) { return [...this.values()].find(f); }
    map(f) { return [...this.values()].map(f); }
    some(f) { return [...this.values()].some(f); }
  }
  const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
  const merge = (a, b) => { for (const [k, v] of Object.entries(b)) a[k] = v && typeof v === "object" && !Array.isArray(v) ? merge(a[k] && typeof a[k] === "object" ? a[k] : {}, v) : v; return a; };
  let n = 0;
  const randomID = (l = 16) => `mock${String(++n).padStart(l, "0")}`.slice(-l);
  const uuids = new Map();

  g.CONFIG = { Dice: { randomUniform: () => Math.random() } };
  const die = (s) => Math.floor(Math.random() * s) + 1;
  g.Roll = class {
    constructor(f) { this.formula = f; }
    async evaluate() {
      const expr = this.formula.replace(/(\d+)d(\d+)(kh|kl)?/g, (_, c, s, k) => {
        const r = Array.from({ length: Number(c) }, () => die(Number(s)));
        return k === "kh" ? Math.max(...r) : k === "kl" ? Math.min(...r) : r.reduce((a, b) => a + b, 0);
      });
      if (!/^[\d\s+*()-]+$/.test(expr)) throw new Error(`Bad formula ${this.formula}`);
      this.total = Function(`return (${expr})`)();
      return this;
    }
  };

  class RollTable2 {
    documentName = "RollTable";
    constructor(data, uuid, pack) {
      Object.assign(this, clone(data)); this.id = data._id; this.uuid = uuid; this.pack = pack;
      this.results = new Collection2(data.results.map((r) => {
        const id = r._id ?? randomID();
        // Foundry's own migration of results saved before version 13.
        const doc = r.type === "pack" ? `Compendium.${r.documentCollection}.Item.${r.documentId}` : r.documentUuid;
        return [id, { ...r, id, documentUuid: doc, name: r.type === "pack" ? r.text : r.name ?? "", description: r.type === "text" ? r.description ?? r.text : "", flags: r.flags ?? {}, parent: this }];
      }));
      uuids.set(uuid, this);
    }
    async roll() {
      for (let i = 0; i < 1000; i++) {
        const roll = await new g.Roll(this.formula).evaluate();
        const results = this.results.filter((r) => r.range[0] <= roll.total && r.range[1] >= roll.total);
        if (results.length) return { roll, results };
      }
      return { roll: null, results: [] };
    }
  }
  const pack = (collection, documentName, title, docs) => ({
    collection, documentName, title, metadata: { label: title, packageName: collection.split(".")[0] },
    getIndex: async () => new Collection2(docs.map((d) => [d.id, { _id: d.id, uuid: d.uuid, name: d.name, flags: d.flags }])),
  });
  const packs = new Collection2();
  for (const [collection, { title, docs }] of Object.entries(tables)) packs.set(collection, pack(collection, "RollTable", title, docs.map((d) => new RollTable2(d, `Compendium.${collection}.RollTable.${d._id}`, collection))));
  const plainDoc = (d, documentName, uuid) => { const doc = { ...d, id: d._id, documentName, uuid, toObject: () => clone(d) }; uuids.set(uuid, doc); return doc; };
  for (const [collection, docs] of Object.entries(items)) docs.forEach((d) => plainDoc(d, "Item", `Compendium.${collection}.Item.${d._id}`));
  for (const [collection, docs] of Object.entries(actors)) docs.forEach((d) => plainDoc(d, "Actor", `Compendium.${collection}.Actor.${d._id}`));
  g.fromUuid = async (uuid) => uuids.get(uuid) ?? null;

  const settings = new Map();
  const hooks = {};
  g.Hooks = {
    on: (k, f) => (hooks[k] ??= []).push(f), once: (k, f) => (hooks[k] ??= []).push(f),
    callAll: (k, ...a) => (hooks[k] ?? []).forEach((f) => f(...a)),
  };
  g.log = { actors: [], messages: [], notices: [] };
  g.game = {
    user: { isGM: true, can: () => true, id: "gm" }, users: new Collection2([["gm", { id: "gm", isGM: true }]]),
    actors: new Collection2(), tables: new Collection2(), folders: new Collection2(), packs,
    modules: new Map([["fist-dossier-generator", {}]]),
    settings: {
      register: (m, k, d) => settings.set(k, { ...d, value: clone(d.default) }), registerMenu() {},
      get: (m, k) => clone(settings.get(k).value),
      set: async (m, k, v) => { const s = settings.get(k); s.value = clone(v); s.onChange?.(v); return v; },
    },
  };
  g.ui = { notifications: { info: (t) => log.notices.push(t), warn: (t) => log.notices.push(t), error: (t) => log.notices.push(`ERROR ${t}`) } };
  const impl = (create) => { const C = class {}; C.create = create; C.implementation = C; return C; };
  g.Folder = impl(async (d) => { const f = { ...d, id: randomID() }; game.folders.set(f.id, f); return f; });
  g.ChatMessage = impl(async (d) => { log.messages.push(d); return d; });
  g.RollTable = impl(async (d) => { const id = randomID(); const t = new RollTable2({ ...d, _id: id, flags: {} }, `RollTable.${id}`); game.tables.set(id, t); hooks.createRollTable?.forEach((f) => f(t)); return t; });
  g.Actor = impl(async (d) => {
    const id = randomID();
    const a = { ...clone(d), id, uuid: `Actor.${id}`, isOwner: true, hasPlayerOwner: false, items: new Collection2(d.items.map((i) => [randomID(), i])), sheet: { render() { a.opened = true; } } };
    a.update = async (u) => merge(a, clone(u));
    a.createEmbeddedDocuments = async (_, list) => list.forEach((i) => { const iid = randomID(); a.items.set(iid, { ...i, id: iid }); });
    a.deleteEmbeddedDocuments = async (_, ids) => ids.forEach((i) => a.items.delete(i));
    for (const [k, i] of a.items.entries()) i.id = k;
    game.actors.set(id, a); uuids.set(a.uuid, a); log.actors.push(a); return a;
  });

  class ApplicationV2 {
    static DEFAULT_OPTIONS = {};
    get options() { return this.constructor.DEFAULT_OPTIONS; }
    _onFirstRender() {}
    async render() {
      const context = await this._prepareContext();
      if (typeof document === "undefined") return (this.context = context, this);
      const { id, classes, position, window: w, actions } = this.options;
      const first = !this.element;
      if (first) {
        this.element = document.createElement("div");
        this.element.id = id; this.element.className = `application ${classes.join(" ")}`;
        Object.assign(this.element.style, { width: `${g.mockWidth ?? position.width}px`, height: `${position.height}px` });
        this.element.innerHTML = `<header class="window-header"><h1 class="window-title">${w.title}</h1></header><section class="window-content"></section>`;
        document.body.append(this.element);
        this.element.addEventListener("click", (event) => {
          const target = event.target.closest("[data-action]");
          if (target && !target.disabled) actions[target.dataset.action]?.call(this, event, target);
        });
      }
      const { template, scrollable = [] } = this.constructor.PARTS.main;
      const content = this.element.querySelector(".window-content");
      const scroll = scrollable.map((s) => content.querySelector(s)?.scrollTop ?? 0);
      const source = await (await fetch(`/${template}`)).text();
      content.innerHTML = `<div data-application-part="main">${Handlebars.compile(source, { strict: false })(context, { allowProtoPropertiesByDefault: true })}</div>`;
      scrollable.forEach((s, i) => { const el = content.querySelector(s); if (el) el.scrollTop = scroll[i]; });
      if (first) this._onFirstRender(context, {});
      return this;
    }
  }
  g.foundry = {
    applications: { api: { ApplicationV2, HandlebarsApplicationMixin: (B) => class extends B {}, DialogV2: { wait: async () => g.dialogAnswer, prompt: async () => g.dialogAnswer, confirm: async () => true } }, ux: { TextEditor: { implementation: { getDragEventData: () => g.dragData } } } },
    utils: { deepClone: clone, mergeObject: merge, randomID },
    data: { fields: { NumberField: class {} } },
  };
}
