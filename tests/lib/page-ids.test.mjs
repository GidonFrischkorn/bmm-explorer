// The circular mixture pages find their controls by id. A control the script asks for and the page does not have breaks
// the page at load (getElementById returns null), and no test renders it, so the ids are matched statically: every id a
// page script names, directly or through bindPair() and simControls(), is an id of its .qmd, and every control group
// the script shows or hides exists.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

// ids of the page: in html attributes, and in Pandoc divs written ::: {#id}
const idsOf = qmd => new Set([...qmd.matchAll(/\bid="([^"]+)"|\{#([^}\s]+)\}/g)].map(m => m[1] ?? m[2]));
const read = f => fs.readFileSync(new URL(`../../${f}`, import.meta.url), "utf8");
const PAGES = [["mixture2p", "mix2"], ["mixture3p", "mix3"], ["imm", "imm"]];
const SIM = ["sim", "sim-n", "sim-new", "sim-text"];

for (const [page, prefix] of PAGES) {
  test(`${page}: every id the script names is in the page`, () => {
    const js = read(`js/pages/${page}.js`), qmd = read(`models/${page}.qmd`);
    const have = idsOf(qmd);
    const used = new Set([...js.matchAll(/\$\("([^"]+)"\)/g)].map(m => m[1]));
    for (const m of js.matchAll(/bindPair\("([^"]+)", "([^"]+)"/g)) { used.add(m[1]); used.add(m[2]); }
    for (const m of js.matchAll(/bindPair\(`([^`]+)`, `([^`]+)`/g)) for (const k of ["c", "a", "s", "kappa", "tau"]) { used.add(m[1].replace("${k}", k)); used.add(m[2].replace("${k}", k)); }
    for (const m of js.matchAll(/\["(p_mem|p_nt|K|ptarget|tau)", /g)) used.add(`${prefix}-grp-${m[1]}`);
    for (const s of SIM) if (js.includes("simControls")) used.add(`${prefix}-${s}`);
    const missing = [...used].filter(id => !have.has(id));
    assert.deepEqual(missing, []);
  });
}

test("every (i) button names a note that exists, on the three pages", () => {
  for (const [page] of PAGES) {
    const qmd = read(`models/${page}.qmd`), ids = idsOf(qmd);
    const cited = [...qmd.matchAll(/aria-controls="([^"]+)"/g)].map(m => m[1]);
    assert.deepEqual(cited.filter(id => !ids.has(id)), [], page);
  }
});
