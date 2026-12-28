// Reads the "In bmm" snippets a reader copies from the rendered pages: for every page in tests/a11y/states.json, in its
// default state and in every state listed there, the text of the page's pre.ex-code. The states are brought about with
// the step player of the accessibility run (tests/a11y/steps.mjs). Test-time only; nothing here reaches a reader.
//   node tests/snippets/extract.mjs [--site _site] [--out snippets.json]
// A state whose code is marked ex-stale (the values are out of range, so the code is the last valid one) is skipped
// and listed under "skipped". A code that appears in several states is listed once, with all its states. A page that
// has no pre.ex-code (the landing and about pages) is listed under "noCode". Fails (exit 1) on a step that finds nothing
// to act on, on a page that states.json lists but the site does not hold, and on a page that has the code element twice.
import fs from "node:fs";
import path from "node:path";
import { serve, launch } from "../a11y/browser.mjs";
import { playStep } from "../a11y/steps.mjs";

const here = path.dirname(new URL(import.meta.url).pathname);
const arg = (name, dflt) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : dflt; };
const siteDir = path.resolve(arg("site", "_site")), outFile = path.resolve(arg("out", "snippets.json"));
const spec = JSON.parse(fs.readFileSync(path.join(here, "../a11y/states.json"), "utf8"));

const READ = `(() => {
  const els = [...document.querySelectorAll("pre.ex-code")];
  return { n: els.length, text: els[0]?.textContent ?? null, stale: els[0]?.classList.contains("ex-stale") ?? false };
})()`;

const site = await serve(siteDir);
const { page, close } = await launch();
const byCode = new Map(), skipped = [], noCode = [], errors = [];
let states = 0;
try {
  const [w, h] = spec.viewport;
  await page.viewport(w, h, { reducedMotion: true });
  for (const [name, entry] of Object.entries(spec.pages)) {
    if (!fs.existsSync(path.join(siteDir, `${name}.html`))) { errors.push(`${name}: listed in states.json but not rendered`); continue; }
    let sawCode = false;
    for (const state of [{ name: "default", steps: [] }, ...(entry.states ?? [])]) {
      await page.goto(`${site.url}/${name}.html`);
      let ok = true;
      for (const step of state.steps) {
        try { await playStep(page, step); }
        catch (e) { errors.push(`${name} [${state.name}]: step ${JSON.stringify(step)}: ${e.message}`); ok = false; break; }
        await page.sleep(60);
      }
      if (!ok) continue;
      await page.sleep(250);
      const r = await page.eval(READ);
      if (r.n > 1) { errors.push(`${name} [${state.name}]: ${r.n} pre.ex-code elements`); continue; }
      if (r.n === 0) continue;
      sawCode = true; states++;
      if (r.stale) { skipped.push({ page: name, state: state.name, reason: "ex-stale" }); continue; }
      const key = `${name}\u0000${r.text}`;
      if (!byCode.has(key)) byCode.set(key, { page: name, states: [], code: r.text });
      byCode.get(key).states.push(state.name);
    }
    if (!sawCode) noCode.push(name);
  }
} finally { close(); site.close(); }

const snippets = [...byCode.values()];
const pages = [...new Set(snippets.map(s => s.page))];
fs.writeFileSync(outFile, JSON.stringify({ pages: pages.length, states, snippets, skipped, noCode }, null, 1) + "\n");
for (const e of errors) console.error(`::error::${e}`);
console.log(`pages with code ${pages.length}, states read ${states}, unique snippets ${snippets.length}, skipped (stale) ${skipped.length}, pages without code ${noCode.length}`);
for (const s of skipped) console.log(`  skipped ${s.page} [${s.state}]: ${s.reason}`);
process.exit(errors.length ? 1 : 0);
