/**
 * Pure text helpers. Nothing in this file touches Foundry, so it can be unit
 * tested in Node and reused by the pack build script.
 */

export const ATTRIBUTES = ["forceful", "tactical", "creative", "reflexive"];

const ATTRIBUTE_ALIASES = {
  forceful: "forceful", frc: "forceful",
  tactical: "tactical", tac: "tactical",
  creative: "creative", cre: "creative",
  reflexive: "reflexive", rfx: "reflexive",
};

const NUMBER_WORDS = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6,
  seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12,
};

/* ------------------------------ Generic text ----------------------------- */

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** Strip markup from an HTML string, keeping block and line breaks as newlines. */
export function plain(html) {
  return String(html ?? "")
    .replace(/<br\s*\/?>|<\/?(p|li|div|h\d)\b[^>]*>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&(\w+);/g, (m, n) => ENTITIES[n] ?? m)
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
}

export function escapeHTML(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Tables often repeat the die result in the text, as in "11. Wolf". Remove it. */
export function stripNumber(text) {
  return text.replace(/^\s*\d{1,3}(\s*[-–]\s*\d{1,3})?\s*[.:)]\s+/, "");
}

export function titleCase(text) {
  return text.toLowerCase().replace(/(^|[\s(\-/])(\p{L})/gu, (_, a, b) => a + b.toUpperCase());
}

/** Split "CRUSADER: Describe an ideal" into a label and a body. */
export function splitLabel(text) {
  const match = /^([^:\n.]{1,60}):\s+([\s\S]+)$/.exec(text.trim());
  if (!match) return { label: text.trim(), body: "" };
  return { label: match[1].trim(), body: match[2].trim() };
}

const CP1252 = {
  "€": 0x80, "‚": 0x82, "ƒ": 0x83, "„": 0x84, "…": 0x85, "†": 0x86, "‡": 0x87, "ˆ": 0x88,
  "‰": 0x89, "Š": 0x8a, "‹": 0x8b, "Œ": 0x8c, "Ž": 0x8e, "‘": 0x91, "’": 0x92, "“": 0x93,
  "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97, "˜": 0x98, "™": 0x99, "š": 0x9a, "›": 0x9b,
  "œ": 0x9c, "ž": 0x9e, "Ÿ": 0x9f,
};

/**
 * Some compendium entries were saved with a broken encoding, so a dash shows as
 * "â€”". Decode each damaged run and leave everything else untouched.
 */
export function repairEncoding(text) {
  return String(text ?? "").replace(/[ÂÃ][\u0080-\u00bf€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]|â[\u0080-\u00bf€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]{2}/g, (run) => {
    const bytes = Uint8Array.from(run, (c) => CP1252[c] ?? c.codePointAt(0));
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      return run;
    }
  });
}

/** Split on commas that are not inside parentheses. */
export function splitTop(text) {
  const out = [];
  let depth = 0;
  let current = "";
  for (const char of text) {
    if (char === "(") depth++;
    if (char === ")") depth--;
    if (char === "," && depth === 0) {
      out.push(current.trim());
      current = "";
    } else current += char;
  }
  if (current.trim()) out.push(current.trim());
  return out;
}

function sentence(text) {
  if (!text) return "";
  const out = text[0].toUpperCase() + text.slice(1);
  return /[.!?"”)]$/.test(out) ? out : `${out}.`;
}

/* --------------------------------- Damage -------------------------------- */

/** Add a flat bonus to a damage string while keeping the system's NdX+N shape. */
export function addDamage(damage, bonus) {
  if (!bonus || !damage) return damage;
  const match = /^(?:(\d+d\d+)(?:\s*([+-])\s*(\d+))?|(\d+))$/i.exec(damage.trim());
  if (!match) return damage;
  if (match[4]) return String(Math.max(0, Number(match[4]) + bonus));
  const flat = (match[3] ? Number(match[3]) * (match[2] === "-" ? -1 : 1) : 0) + bonus;
  if (!flat) return match[1];
  return `${match[1]}${flat > 0 ? "+" : "-"}${Math.abs(flat)}`;
}

/**
 * The system only rolls damage shaped like 3, 1d6 or 1d6+1. Resolve a formula
 * such as 1d6+RFX against the operative's attributes so that the button works.
 */
export function resolveAttributeDamage(damage, attributes) {
  const match = /^(\d+d\d+)\+(FRC|TAC|CRE|RFX)$/i.exec(damage ?? "");
  if (!match) return { damage, note: "" };
  const attribute = ATTRIBUTE_ALIASES[match[2].toLowerCase()];
  return {
    damage: addDamage(match[1], attributes[attribute] ?? 0),
    note: `Damage is ${match[1].toUpperCase()}+${match[2].toUpperCase()}. Update it when ${attribute.toUpperCase()} changes.`,
  };
}

/* --------------------------------- Items --------------------------------- */

const DAMAGE = /^(?:explodes for )?((?:\d+D6(?:\+(?:\d+|FRC|TAC|CRE|RFX))?)|\d+|any|varying) DAMAGE\b\s*(.*)$/i;

/**
 * Turn a rulebook inventory line into item data, for example
 * "Homemade pipe bomb (1D6+2 DAMAGE, one use)" or "3-in-1D6: Wrist rockets (...)".
 */
export function parseItem(line) {
  let text = String(line).trim().replace(/\.$/, "");
  let chance = null;
  const odds = /^([1-5])[- ]in[- ]1D6:\s*/i.exec(text);
  if (odds) {
    chance = Number(odds[1]);
    text = text.slice(odds[0].length);
  }

  // The details are the last top-level group, and only if it ends the line.
  let name = text;
  let details = "";
  if (text.endsWith(")")) {
    let depth = 0;
    for (let i = text.length - 1; i >= 0; i--) {
      if (text[i] === ")") depth++;
      if (text[i] === "(") depth--;
      if (depth === 0) {
        if (i > 0) {
          name = text.slice(0, i).trim();
          details = text.slice(i + 1, -1).trim();
        }
        break;
      }
    }
  }

  const system = { description: "", isLimitedUses: false };
  let type = "gear";
  let segments = splitTop(details);

  const damage = segments.length ? DAMAGE.exec(segments[0]) : null;
  const armor = segments.length ? /^\+?(\d+) ARMOR$/i.exec(segments[0]) : null;
  const accessory = segments.some((s) => /^accessory$/i.test(s));
  if (damage) {
    type = "weapon";
    system.damage = /^\d/.test(damage[1]) ? damage[1].replace(/D/, "d") : "";
    const keep = /^explodes/i.test(segments[0]) || !system.damage ? segments[0] : damage[2];
    segments = [keep, ...segments.slice(1)].filter(Boolean);
  } else if (armor || accessory) {
    type = "armor";
    system.armor = armor ? Number(armor[1]) : 0;
    system.isAccessory = accessory;
    if (armor) segments = segments.slice(1);
    segments = segments.filter((s) => !/^accessory$/i.test(s));
  }

  segments = segments.filter((segment) => {
    const uses = /^(\w+)(?: syringes' worth)? uses?$/i.exec(segment);
    const count = uses && (NUMBER_WORDS[uses[1].toLowerCase()] ?? (/^\d+$/.test(uses[1]) ? Number(uses[1]) : 0));
    if (!count) return true;
    system.isLimitedUses = true;
    system.uses = { value: count, min: 0, max: count };
    return false;
  });

  system.description = segments.length ? sentence(segments.join(", ")) : "";
  return { name, type, system, chance };
}

/**
 * Worn armor for a list of items: the best body-sized piece, plus every
 * accessory. Shields that must be equipped as a weapon are not counted.
 */
export function wornArmor(items) {
  let body = 0;
  let accessories = 0;
  for (const item of items) {
    if (item.type !== "armor") continue;
    const value = Number(item.system?.armor) || 0;
    if (/equip(ped)? as (a )?weapon/i.test(plain(item.system?.description))) continue;
    if (item.system?.isAccessory) accessories += value;
    else body = Math.max(body, value);
  }
  return body + accessories;
}

/* ---------------------------------- Traits ------------------------------- */

export function emptyMods() {
  return {
    attributes: { forceful: 0, tactical: 0, creative: 0, reflexive: 0 },
    maxHp: 0, maxHpFormula: "", armor: 0, warDice: 0, choice: 0, notes: [],
  };
}

const MOD = /([+-]\s*\d+(?:D6)?)\s+(?:to\s+)?(FORCEFUL|TACTICAL|CREATIVE|REFLEXIVE|FRC|TAC|CRE|RFX|MAX HP|ARMOR|WAR DI(?:E|CE)|chosen attribute|DAMAGE|when)\b\s*(.*)$/i;

/** Read a trait's stat change, such as "+1 REFLEXIVE" or "+1 WAR DIE per mission". */
export function parseMods(text) {
  const mods = emptyMods();
  for (const part of splitTop(text ?? "")) {
    const match = MOD.exec(part);
    if (!match) {
      if (part) mods.notes.push(part);
      continue;
    }
    const raw = match[1].replace(/\s/g, "");
    const value = /D6/i.test(raw) ? 0 : Number(raw);
    const kind = match[2].toLowerCase();
    const rest = match[3].trim();
    // A condition such as "in animal form" means the bonus is not always on.
    const always = !rest || /^(at all times|per mission|in normal form)$/i.test(rest);
    if (ATTRIBUTE_ALIASES[kind] && always) mods.attributes[ATTRIBUTE_ALIASES[kind]] += value;
    else if (kind === "max hp" && always) {
      if (/D6/i.test(raw)) mods.maxHpFormula = raw.replace("+", "").toLowerCase();
      else mods.maxHp += value;
    } else if (kind === "armor" && always) mods.armor += value;
    else if (kind.startsWith("war di") && always) mods.warDice += value;
    else if (kind === "chosen attribute") mods.choice += value;
    else {
      mods.notes.push(part);
      continue;
    }
    if (rest) mods.notes.push(part);
  }
  return mods;
}

const MOD_TAIL = /,\s*([+-]\s*\d+(?:D6)?\s+(?:to\s+)?(?:FORCEFUL|TACTICAL|CREATIVE|REFLEXIVE|MAX HP|ARMOR|WAR DI(?:E|CE)|chosen attribute|DAMAGE|when)\b[^,]*)$/i;

/** Read "Katana (1D6+1 DAMAGE), +1 REFLEXIVE" into items and stat changes. */
export function parseLoadout(line) {
  let rest = line.trim().replace(/\.$/, "");
  const parts = [];
  let match;
  while ((match = MOD_TAIL.exec(rest))) {
    parts.unshift(match[1].trim());
    rest = rest.slice(0, match.index).trim();
  }
  return { gear: rest ? [parseItem(rest)] : [], mods: parseMods(parts.join(", ")), hasMods: parts.length > 0 };
}

/**
 * Read a whole trait written the way the rulebook prints it: a name, a colon,
 * the skill, then the item and stat change. Any of the last parts can be absent.
 */
export function parseTrait(text) {
  const { label, body } = splitLabel(stripNumber(plain(text)));
  const lines = body.split(/\n|\s*(?:ƬƬ|[•‣▪►])\s*/).map((l) => l.trim()).filter(Boolean);
  let description = lines;
  let loadout = null;
  if (lines.length > 1) {
    const last = parseLoadout(lines.at(-1).replace(/^[-–*]\s+/, ""));
    if (last.hasMods) {
      loadout = last;
      description = lines.slice(0, -1);
    }
  }
  if (!loadout) {
    // The item can also follow the skill on the same line.
    const joined = lines.join(" ");
    const cut = [...joined.matchAll(/[.!?)”"]\s+(?=[A-Z0-9])/g)].at(-1);
    const tail = cut ? joined.slice(cut.index + cut[0].length) : "";
    const last = tail ? parseLoadout(tail) : null;
    if (last?.hasMods) {
      loadout = last;
      description = [joined.slice(0, cut.index + 1)];
    }
  }
  return {
    name: label === label.toUpperCase() ? titleCase(label) : label,
    description: description.join("\n"),
    gear: loadout?.gear ?? [],
    mods: loadout?.mods ?? emptyMods(),
    complete: Boolean(loadout),
  };
}

/* ------------------------------ Pasted tables ---------------------------- */

const D66 = "(1d6 * 10) + 1d6";
const D666 = "(1d6 * 100) + (1d6 * 10) + 1d6";

/**
 * Convert pasted text into table rows. Numbered lines keep their numbers;
 * unnumbered lines that follow a numbered one are treated as wrapped text.
 */
export function parseTableText(text) {
  const lines = String(text).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const numbered = /^(\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?\s*[.:)\t]\s*(.+)$/;
  const rows = [];
  if (lines.some((l) => numbered.test(l))) {
    for (const line of lines) {
      const match = numbered.exec(line);
      if (match) rows.push({ range: [Number(match[1]), Number(match[2] ?? match[1])], text: match[3].trim() });
      else if (rows.length) {
        const row = rows.at(-1);
        const newItem = /^(?:ƬƬ|[•‣▪►*-])\s*/.test(line);
        row.text += (newItem ? "\n" : " ") + line;
      }
    }
  } else lines.forEach((line, i) => rows.push({ range: [i + 1, i + 1], text: line }));

  if (!rows.length) return { formula: "", rows, problems: ["No rows found."] };

  const min = Math.min(...rows.map((r) => r.range[0]));
  const max = Math.max(...rows.map((r) => r.range[1]));
  const sixes = (digits) => rows.every((r) => r.range.every((n) => new RegExp(`^[1-6]{${digits}}$`).test(String(n))));
  let formula;
  let expected;
  const dice = [1, 2, 3, 4, 5, 6];
  if (min >= 111 && sixes(3)) {
    formula = D666;
    expected = dice.flatMap((a) => dice.flatMap((b) => dice.map((c) => a * 100 + b * 10 + c)));
  } else if (min >= 11 && sixes(2)) {
    formula = D66;
    expected = dice.flatMap((a) => dice.map((b) => a * 10 + b));
  } else {
    if (min === 2 && max === 12) formula = "2d6";
    else if (min === 3 && max === 18) formula = "3d6";
    else formula = `1d${max}`;
    const start = /^1d/.test(formula) ? 1 : min;
    expected = Array.from({ length: max - start + 1 }, (_, i) => i + start);
  }

  const problems = [];
  const covered = new Map();
  for (const row of rows) for (let n = row.range[0]; n <= row.range[1]; n++) covered.set(n, (covered.get(n) ?? 0) + 1);
  const missing = expected.filter((n) => !covered.has(n));
  const doubled = [...covered].filter(([, count]) => count > 1).map(([n]) => n);
  if (missing.length) problems.push(`No entry for ${summarize(missing)}. Those rolls will be rerolled.`);
  if (doubled.length) problems.push(`More than one entry for ${summarize(doubled)}.`);
  return { formula, rows, problems };
}

function summarize(numbers) {
  return numbers.length > 8 ? `${numbers.slice(0, 8).join(", ")} and ${numbers.length - 8} more` : numbers.join(", ");
}
