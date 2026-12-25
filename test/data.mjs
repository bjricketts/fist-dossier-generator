import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
const dir = (d) => readdirSync(d).map((f) => JSON.parse(readFileSync(path.join(d, f), "utf8")));
export function load(root, compendium) {
  const C = "fist-ultra-edition-compendium"; const M = "fist-dossier-generator"; const packs = path.join(compendium, "src/packs");
  return {
    tables: {
      [`${M}.tables`]: { title: "FIST Dossier Tables", docs: dir(path.join(root, "build/tables")).filter((d) => d.results) },
      [`${C}.rollable_tables`]: { title: "Rollable Tables", docs: dir(path.join(packs, "rollable_tables")).filter((d) => d.results) },
    },
    actors: { [`${M}.files`]: dir(path.join(root, "build/files")).filter((d) => d.items) },
    items: { [`${C}.core_traits_gear`]: dir(path.join(packs, "core_traits_gear")), [`${C}.core_traits_skills`]: dir(path.join(packs, "core_traits_skills")) },
  };
}
