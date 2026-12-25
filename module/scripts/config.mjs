export const MODULE_ID = "fist-dossier-generator";
export const COMPENDIUM_ID = "fist-ultra-edition-compendium";

const D = "threat"; // HP comes from the threat rating instead of a category formula.

/**
 * Every NPC archetype. Each column is one table slot. `role` tells the
 * generator what to do with the result:
 *   name     used in the actor's name
 *   subject  the thing itself (wolf, vampire), used in the actor's name
 *   feature  becomes its own entry on the sheet
 *   detail   becomes its own entry on the sheet
 *   note     listed on the file, and may change the numbers
 */
export const CATEGORIES = [
  {
    id: "animals", label: "Animal", plural: "Animals", threat: 1, hp: D, arms: "natural",
    columns: [
      { key: "aux", label: "Amount", role: "note" },
      { key: "description", label: "Description", role: "subject" },
      { key: "feature", label: "Feature", role: "feature" },
      { key: "detail", label: "Malady", role: "detail" },
    ],
  },
  {
    id: "anomalies", label: "Anomaly", plural: "Anomalies", threat: 4, hp: D, arms: "natural",
    columns: [
      { key: "aux", label: "Signature", role: "note" },
      { key: "description", label: "Description", role: "subject" },
      { key: "feature", label: "Feature", role: "feature" },
      { key: "detail", label: "Sighting", role: "detail" },
    ],
  },
  {
    id: "experiments", label: "Experiment", plural: "Experiments", threat: 4, hp: D, arms: "natural",
    columns: [
      { key: "aux", label: "Creation", role: "note" },
      { key: "description", label: "Description", role: "subject" },
      { key: "feature", label: "Feature", role: "feature" },
      { key: "detail", label: "Mistake", role: "detail" },
    ],
  },
  {
    id: "monsters", label: "Monster", plural: "Monsters", threat: 4, hp: D, arms: "natural",
    columns: [
      { key: "aux", label: "Amount", role: "note" },
      { key: "description", label: "Description", role: "subject" },
      { key: "feature", label: "Feature", role: "feature" },
      { key: "detail", label: "Horror", role: "detail" },
    ],
  },
  {
    id: "robots", label: "Robot", plural: "Robots", threat: 3, hp: D, arms: "weapon",
    columns: [
      { key: "aux", label: "Budget", role: "note" },
      { key: "description", label: "Description", role: "subject" },
      { key: "feature", label: "Feature", role: "feature" },
      { key: "detail", label: "Programming", role: "detail" },
    ],
  },
  {
    id: "squads", label: "Squad member", plural: "Squads", threat: 2, hp: D, arms: "weapon", choke: true, count: "1d6",
    columns: [
      { key: "name", label: "Unit name", role: "name" },
      { key: "aux", label: "Reputation", role: "note" },
      { key: "aux2", label: "Command", role: "note" },
      { key: "feature", label: "Feature", role: "feature" },
      { key: "detail", label: "Theme", role: "detail" },
    ],
  },
  {
    id: "aliens", label: "Alien", plural: "Aliens", threat: 4, hp: D, arms: "natural",
    columns: [
      { key: "aux", label: "Origin", role: "note" },
      { key: "aux2", label: "Mission", role: "note" },
      { key: "description", label: "Description", role: "subject" },
      { key: "feature", label: "Feature", role: "feature" },
      { key: "detail", label: "Truth", role: "detail" },
    ],
  },
  {
    id: "soldiers", label: "Soldier", plural: "Soldiers", threat: 2, hp: "2d6kh", arms: "weapon", choke: true, person: true, issue: true,
    columns: [
      { key: "name", label: "Name", role: "name" },
      { key: "aux", label: "Rank", role: "note", prefix: true },
      { key: "feature", label: "Feature", role: "feature" },
      { key: "detail", label: "Anecdote", role: "detail" },
    ],
  },
  {
    id: "spies", label: "Spy", plural: "Spies", threat: 2, hp: "2d6kh", arms: "weapon", armor: "Bulletproof vest (1 ARMOR)", choke: true, person: true, gadget: true,
    columns: [
      { key: "name", label: "Name", role: "name" },
      { key: "aux", label: "Codename style", role: "note" },
      { key: "aux2", label: "Clearance", role: "note" },
      { key: "feature", label: "Feature", role: "feature" },
      { key: "detail", label: "Modus", role: "detail" },
    ],
  },
  {
    id: "civilians", label: "Civilian", plural: "Civilians", threat: 1, hp: "1d6", arms: "weapon", armor: "none", choke: true, person: true, items: "1d6",
    columns: [
      { key: "name", label: "Name", role: "name" },
      { key: "aux", label: "Job", role: "note" },
      { key: "feature", label: "Feature", role: "feature" },
      { key: "detail", label: "Hobby", role: "detail" },
    ],
  },
  {
    id: "scientists", label: "Scientist", plural: "Scientists", threat: 1, hp: "2d6kl", arms: "none", armor: "none", choke: true, person: true,
    columns: [
      { key: "name", label: "Name", role: "name" },
      { key: "aux", label: "Allegiance", role: "note" },
      { key: "aux2", label: "Career", role: "note" },
      { key: "feature", label: "Feature", role: "feature" },
      { key: "detail", label: "Discovery", role: "detail" },
    ],
  },
  {
    id: "politicians", label: "Politician", plural: "Politicians", threat: 1, hp: "2d6kl", arms: "none", armor: "Bulletproof vest (1 ARMOR)", choke: true, person: true,
    columns: [
      { key: "name", label: "Name", role: "name" },
      { key: "aux", label: "Position", role: "note" },
      { key: "aux2", label: "Vice", role: "note" },
      { key: "feature", label: "Feature", role: "feature" },
      { key: "detail", label: "Secret", role: "detail" },
    ],
  },
  {
    id: "celebrities", label: "Celebrity", plural: "Celebrities", threat: 1, hp: "1d6", arms: "none", armor: "none", choke: true, person: true,
    columns: [
      { key: "name", label: "Name", role: "name" },
      { key: "aux", label: "Profession", role: "note" },
      { key: "feature", label: "Feature", role: "feature" },
      { key: "detail", label: "Story", role: "detail" },
    ],
  },
];

/** Columns given to an archetype that the referee adds in Table Sources. */
export const CUSTOM_COLUMNS = [
  { key: "name", label: "Name", role: "name" },
  { key: "description", label: "Description", role: "subject" },
  { key: "aux", label: "Amount or note", role: "note" },
  { key: "feature", label: "Feature", role: "feature" },
  { key: "detail", label: "Detail", role: "detail" },
];

/**
 * Core traits that come with another trait in a different form, by lowercase name.
 *   label  heading for the extra field
 *   note   a rule to show beside it
 *   count  how many extra traits; "all" means as many as a new operative has
 *   fixed  the extra trait is always this one
 *   gear   false when the extra trait comes without its item
 *   ask    details that the table decides, as [key, label]
 */
export const TRAIT_FORMS = {
  henshin: { label: "Alternate form", note: "1D6 HP", count: 1 },
  lycanthrope: { label: "Night form", count: 1, fixed: "Hybrid", gear: false },
  sleeper: { label: "Sleeper persona", count: "all", ask: [["phrase", "Phrase"]] },
  stand: { label: "Trait of the stand", count: 1, ask: [["bonus", "Bonus"], ["condition", "Condition"]] },
  volatile: { label: "Current power", note: "Reroll each mission", count: 1 },
};

// Slot IDs are saved in worlds and used by add-ons, so they stay the same when labels change.
export const BASE_SLOTS = [
  { id: "op.traits", group: "Operatives", label: "Traits", hint: "Items, or text as printed in the rulebook" },
  { id: "op.roles", group: "Operatives", label: "Roles", hint: "Text, as Role: description" },
  { id: "op.issue", group: "Operatives", label: "Standard issue items", hint: "Items, or text such as Knife (1D6 DAMAGE)" },
  { id: "op.codename1", group: "Operatives", label: "Codename, first word" },
  { id: "op.codename2", group: "Operatives", label: "Codename, second word" },
  { id: "op.name", group: "Operatives", label: "Real name" },
  { id: "hostile.premade", group: "NPCs", label: "Pre-made enemies", hint: "Actors only" },
  { id: "hostile.npc", group: "NPCs", label: "Pre-made contacts", hint: "Actors only" },
  { id: "hostile.threat", group: "NPCs", label: "Threat rating" },
  { id: "hostile.boss", group: "NPCs", label: "Boss rating" },
  { id: "hostile.choke", group: "NPCs", label: "CHOKE scores" },
  { id: "gear.weapon", group: "Gear", label: "Weapons", hint: "Items, or text such as Pistol (1D6 DAMAGE)" },
  { id: "gear.tag", group: "Gear", label: "Weapon tags" },
  { id: "gear.armor", group: "Gear", label: "Armor", hint: "Items, or text such as Helmet (1 ARMOR, accessory)" },
  { id: "gear.gadget", group: "Gear", label: "CYCLOPS gadgets" },
  { id: "gear.item", group: "Gear", label: "Common items" },
];
