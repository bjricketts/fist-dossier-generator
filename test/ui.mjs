/** Drives the wizard in Chrome against the mock and saves screenshots. */
import { createServer } from "node:http";
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { load } from "./data.mjs";

const root = path.resolve(import.meta.dirname, "..");
const require = createRequire(import.meta.url);
const puppeteer = require("puppeteer-core");
const out = path.join(root, "build/shots");
mkdirSync(out, { recursive: true });
const types = { ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".hbs": "text/plain", ".woff2": "font/woff2" };
const page = readFileSync(path.join(root, "test/page.html"), "utf8");
const server = createServer((req, res) => {
  const url = req.url.split("?")[0];
  const send = (body, type = "text/html") => {
    res.writeHead(200, { "content-type": type });
    res.end(body);
  };
  if (url === "/") return send(page);
  if (url === "/data.json") return send(JSON.stringify(load(root, process.env.FIST_COMPENDIUM)), "application/json");
  if (url === "/handlebars.js") return send(readFileSync(path.join(root, "node_modules/handlebars/dist/handlebars.js")), "text/javascript");
  if (url.startsWith("/fa/")) return send(readFileSync(path.join(root, "node_modules/@fortawesome/fontawesome-free", url.slice(4))), types[path.extname(url)]);
  const prefix = "/modules/fist-dossier-generator/";
  const file = url.startsWith(prefix) ? path.join(root, "module", url.slice(prefix.length)) : path.join(root, url);
  if (!existsSync(file)) {
    res.writeHead(404);
    return res.end();
  }
  return send(readFileSync(file), types[path.extname(file)]);
}).listen(0);

const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const tab = await browser.newPage();
await tab.setViewport({ width: 900, height: 730 });
const errors = [];
tab.on("pageerror", (e) => errors.push(e.message));
tab.on("console", (m) => m.type() === "error" && errors.push(`${m.text()} ${m.location().url ?? ""}`));
await tab.goto(`http://localhost:${server.address().port}/`);
await tab.waitForFunction("window.ready");

const settle = async () => {
  await tab.waitForFunction("!document.querySelector('.fdg-busy')");
  await new Promise((r) => setTimeout(r, 250));
};
const click = async (selector) => {
  await tab.click(selector);
  await settle();
};
const shot = async (name) => {
  await tab.evaluate("document.fonts.ready.then(() => 1)");
  await tab.screenshot({ path: path.join(out, `${name}.png`) });
};
const text = (selector) => tab.$eval(selector, (e) => e.textContent.trim());
const change = async (selector, value) => {
  await tab.$eval(selector, (e, v) => {
    e.value = v;
    e.dispatchEvent(new Event("change", { bubbles: true }));
  }, value);
  await settle();
};
const check = (ok, what) => {
  console.log(ok ? "ok  " : "FAIL", what);
  if (!ok) process.exitCode = 1;
};

await tab.evaluate("api.open().then(() => 1)");
await settle();
await shot("01-cover");
await click('[data-kind="operative"]');
await click('[data-action="roll"][data-index="0"]');
await click('[data-action="roll"][data-index="1"]');
check((await tab.$$(".fdg-card > .fdg-result")).length === 2, "two traits rolled");
await shot("02-traits");
await tab.evaluate(() => {
  const select = document.querySelector("[data-type=trait]");
  select.value = [...select.options].find((o) => /Stand$/i.test(o.text)).value;
  select.dispatchEvent(new Event("change", { bubbles: true }));
});
await settle();
await change('[data-detail="bonus"]', "Double DAMAGE if the target is left-handed");
await click('[data-action="roll"][data-form="0"]');
check((await tab.$$(".fdg-extra-trait .fdg-result")).length === 1, "Stand has an extra trait");
check((await tab.$eval('[data-detail="bonus"]', (e) => e.value)).startsWith("Double"), "details are kept when the extra trait is rolled");
await shot("18-stand");
const kept = await text(".fdg-result h3");
await click('[data-action="lock"][data-field="trait0"]');
await click('[data-action="next"]');
await shot("03-issue");
await click('[data-action="next"]');
await shot("04-role");
await click('[data-action="next"]');
check((await tab.$eval("#fdg-codename", (e) => e.value)).length > 2, "codename rolled");
await shot("05-identity");
await click('[data-action="next"]');
await click('.fdg-foot [data-action="rollAll"]');
check((await text(".fdg-lists")).includes(kept), "locked trait survives a reroll");
await change('[data-field="armor"]', "7");
await shot("06-review");
// Type a value and press the button at once, as a person would.
await tab.click("#fdg-review-name", { count: 3 });
await tab.keyboard.type("BROKEN WORM");
await click('[data-action="file"]');
check(await tab.evaluate("log.actors[0]?.name === 'BROKEN WORM'"), "a typed name is kept when File it is pressed straight after");
await shot("07-filed");
check(await tab.evaluate("log.actors.length === 1 && log.actors[0].system.armor === 7 && log.actors[0].opened"), "operative filed with the edited armor");

await click('[data-action="home"]');
await click('[data-kind="npc"]');
await shot("08-source");
await click('[data-action="next"]');
check((await text(".fdg-page")).includes("Anecdote"), "a soldier rolls the soldier tables");
await shot("09-soldier");
await click('[data-action="back"]');
await click('[data-source="enemies"]');
await click('[data-action="next"]');
await shot("09-premade");
await click('[data-action="back"]');
await click('[data-source="monsters"]');
await click('[data-action="next"]');
await shot("10-profile");
await click('[data-action="next"]');
await click("[data-type=boss]");
await shot("11-threat");
check((await text(".fdg-numbers")).length > 10, "boss numbers");
await click("[data-type=boss]");
await click('[data-action="next"]');
await click('.fdg-radios input[value="weapon"]');
await click('[data-field="useTag"]');
await click('.fdg-radios input[value="table"]');
await click('[data-field="useChoke"]');
await shot("12-equipment");
await click('[data-action="next"]');
await shot("13-review-npc");
await click('[data-action="file"]');
check(await tab.evaluate("log.actors.length === 2 && log.actors[1].items.some((i) => i.name.includes('['))"), "NPC filed with a tagged weapon");

await tab.evaluate("document.querySelector('.application').hidden = true; document.querySelector('.application').style.display = 'none'; api.openSources().then(() => 1)");
await settle();
await shot("14-sources");
await change("[data-type=pasteText]", "1. CRYPTID: You are hard to photograph.\n- Blurry photo (one use), +2 REFLEXIVE\n2. MOLE: You dig fast.\n- Drill (1D6 DAMAGE), -1 CREATIVE\n4. GHOUL: You eat what you find.");
await shot("15-paste");
await click('[data-action="importTable"]');
await click('#fist-dossier-sources [data-action="test"]');
await shot("16-sources-custom");
check((await tab.$$(".fdg-source")).length === 2, "pasted table is in use");
await tab.evaluate("window.dialogAnswer = 'Cryptids'");
await click('[data-action="addCategory"]');
await shot("17-new-type");
check((await text(".fdg-title")).includes("Cryptids"), "new archetype");
console.log(await tab.evaluate("log.notices"), errors);
check(!errors.length, "no page errors");
await browser.close();
server.close();
