/** Writes a finished file to the world as an actor. */
import { MODULE_ID } from "./config.mjs";
import { isNpc } from "./generator.mjs";
import { escapeHTML } from "./parse.mjs";

/** Where the current user can put this file: a new actor, or one they own. */
export function getTargets(draft) {
  if (draft.kind !== "operative") return [];
  return game.actors
    .filter((a) => a.type === "character" && a.isOwner && !isNpc(a))
    .map((a) => ({ id: a.id, name: a.name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function canFile(draft, targetId) {
  if (targetId) return Boolean(game.actors.get(targetId)?.isOwner);
  return game.user.can("ACTOR_CREATE");
}

async function getFolder(name) {
  if (!game.settings.get(MODULE_ID, "useFolders") || !game.user.isGM) return null;
  const folder = game.folders.find((f) => f.type === "Actor" && f.flags?.[MODULE_ID]?.auto === name)
    ?? (await Folder.implementation.create({ name, type: "Actor", flags: { [MODULE_ID]: { auto: name } } }));
  return folder?.id ?? null;
}

export async function fileActor(data, { targetId = "", draft = {} } = {}) {
  if (!data) throw new Error("There is nothing to file yet.");
  const operative = Boolean(data.flags?.[MODULE_ID]?.operative);
  let actor;
  if (targetId) {
    actor = game.actors.get(targetId);
    if (!actor?.isOwner) throw new Error("You do not own that character.");
    let replace = false;
    if (actor.items.size) {
      const choice = await foundry.applications.api.DialogV2.wait({
        window: { title: `Overwrite ${actor.name}?` },
        content: `<p>${escapeHTML(actor.name)} already has ${actor.items.size} skills and items. Its name, role and stats will be overwritten.</p>`,
        buttons: [
          { action: "keep", label: "Keep old items", icon: "fa-solid fa-plus", default: true },
          { action: "replace", label: "Delete old items", icon: "fa-solid fa-trash" },
          { action: "cancel", label: "Cancel", icon: "fa-solid fa-xmark" },
        ],
        rejectClose: false,
      });
      if (!choice || choice === "cancel") return null;
      replace = choice === "replace";
    }
    const old = actor.items.map((i) => i.id);
    await actor.update({ name: data.name, system: data.system, prototypeToken: { name: data.name }, flags: data.flags });
    // Add first, so that a failure part way through never leaves the sheet empty.
    await actor.createEmbeddedDocuments("Item", data.items);
    if (replace) await actor.deleteEmbeddedDocuments("Item", old);
  } else {
    if (!game.user.can("ACTOR_CREATE")) throw new Error("You need permission to create actors, or a character to file this to.");
    const folder = await getFolder(operative ? "FIST Operatives" : "FIST NPCs");
    actor = await Actor.implementation.create({ ...data, folder });
  }
  if (actor && game.settings.get(MODULE_ID, "chatCard")) await postCard(actor, operative, draft);
  return actor;
}

async function postCard(actor, operative) {
  const { hp, armor, role } = actor.system;
  const count = actor.flags?.[MODULE_ID]?.count ?? 1;
  const content = `<div class="fdg-chat"><header>${operative ? "Operative on file" : "NPC on file"}</header>
    <h3>${escapeHTML(actor.name)}</h3><p>${escapeHTML(role)}</p>
    <p>${hp.max} HP, ${armor} ARMOR${count > 1 ? `, ${count} appearing` : ""}</p>
    <p>@UUID[${actor.uuid}]{Open file}</p></div>`;
  const message = { content, speaker: { alias: "FIST Records" } };
  if (!operative) message.whisper = game.users.filter((u) => u.isGM).map((u) => u.id);
  await ChatMessage.implementation.create(message);
}
