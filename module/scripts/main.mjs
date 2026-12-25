import { MODULE_ID } from "./config.mjs";
import { buildHostile, buildOperative, getCategory, isPremade, newHostile, newOperative, rollHostile, rollOperative, rollThreat, setSource } from "./generator.mjs";
import { fileActor } from "./file.mjs";
import { clearCache, getSlots, registerCategory, registerTables } from "./sources.mjs";
import { TableSources } from "./sources-app.mjs";
import { DossierWizard } from "./wizard.mjs";

let wizard;
let sources;

const api = {
  /** Open the wizard. kind is "operative", "hostile", or nothing for the cover page. */
  async open(kind) {
    if (!game.user.isGM && !game.settings.get(MODULE_ID, "playerAccess")) {
      return void ui.notifications.warn("Your referee has not opened the Dossier Generator to players.");
    }
    wizard ??= new DossierWizard();
    if (kind) await wizard.start(kind);
    else await wizard.render({ force: true });
    return wizard;
  },

  openSources() {
    if (!game.user.isGM) return;
    sources ??= new TableSources();
    return sources.render({ force: true });
  },

  /** Roll an operative without the wizard. Returns an actor, or actor data if create is false. */
  async generateOperative({ create = true } = {}) {
    const data = await buildOperative(await rollOperative(newOperative()));
    return create ? fileActor(data) : data;
  },

  /** Roll a hostile without the wizard, for example { category: "monsters", threat: "random" }. */
  async generateHostile({ category = "premade", threat, boss = false, create = true } = {}) {
    const draft = newHostile(category);
    if (!isPremade(draft)) {
      if (!getCategory(category)) throw new Error(`${MODULE_ID} | unknown category "${category}"`);
      await setSource(draft, category);
      draft.boss = boss;
      await rollThreat(draft, { random: threat === "random" });
    }
    const data = await buildHostile(await rollHostile(draft));
    return create ? fileActor(data) : data;
  },

  registerTables,
  registerCategory,
  getSlots,
};

Hooks.once("init", () => {
  const setting = (key, data) => game.settings.register(MODULE_ID, key, { scope: "world", ...data });
  setting("sources", { type: Object, default: {}, config: false, onChange: clearCache });
  setting("customCategories", { type: Array, default: [], config: false });
  game.settings.registerMenu(MODULE_ID, "sourcesMenu", {
    name: "Table sources", label: "Open table sources", icon: "fa-solid fa-table-list", restricted: true, type: TableSources,
    hint: "Choose and add roll tables.",
  });
  setting("traitCount", {
    name: "Traits for a new operative", config: true,
    type: new foundry.data.fields.NumberField({ required: true, nullable: false, integer: true, min: 1, max: 6, initial: 2 }), default: 2,
  });
  setting("uniqueRoles", {
    name: "Skip roles that are taken", hint: "Applies to random rolls.",
    type: Boolean, default: true, config: true,
  });
  setting("playerAccess", {
    name: "Players can use the generator", hint: "Operatives only.",
    type: Boolean, default: true, config: true, onChange: () => ui.actors?.render(),
  });
  setting("useFolders", {
    name: "Sort files into folders", type: Boolean, default: true, config: true,
  });
  setting("chatCard", {
    name: "Announce new files in chat", hint: "Hostiles are whispered to the GM.",
    type: Boolean, default: true, config: true,
  });
  game.modules.get(MODULE_ID).api = api;
  Hooks.callAll("fistDossierGeneratorInit", api);
});

for (const hook of ["createRollTable", "updateRollTable", "deleteRollTable", "createTableResult", "updateTableResult", "deleteTableResult"]) {
  Hooks.on(hook, clearCache);
}

Hooks.on("renderActorDirectory", (app, html) => {
  if (!game.user.isGM && !game.settings.get(MODULE_ID, "playerAccess")) return;
  const element = html instanceof HTMLElement ? html : html[0];
  if (!element || element.querySelector(".fdg-launch")) return;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "fdg-launch";
  button.innerHTML = '<i class="fa-solid fa-folder-open"></i> <span>Dossier Generator</span>';
  button.addEventListener("click", () => api.open());
  const header = element.querySelector(".directory-header") ?? element;
  header.append(button);
});
