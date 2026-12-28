// Runs the ezcdm page script against a small DOM stub and checks that no attribute the drawings write holds NaN,
// undefined or Infinity (a browser rejects such a coordinate and logs a script error), in several states.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

class El {
  constructor(tag) {
    Object.assign(this, { tag, attrs: {}, children: [], dataset: {}, value: "", hidden: false, checked: false, listeners: {}, text: "",
      classList: { toggle() {}, contains: () => false, add() {}, remove() {} }, style: {}, options: [] });
  }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  hasAttribute(k) { return k in this.attrs; }
  appendChild(c) { this.children.push(c); return c; }
  removeChild(c) { this.children = this.children.filter(x => x !== c); }
  get firstChild() { return this.children[0] ?? null; }
  prepend(...c) { this.children.unshift(...c); }
  addEventListener(t, f) { (this.listeners[t] ??= []).push(f); }
  querySelector() { return null; }
  querySelectorAll() { return []; }
  closest() { return null; }
  get id() { return this.attrs.id ?? ""; }
  set textContent(v) { this.text = v; }
  get textContent() { return this.text; }
  all() { return this.children.flatMap(c => [c, ...c.all()]); }
}

const page = fs.readFileSync(new URL("../../models/ezcdm.qmd", import.meta.url), "utf8");
const ids = Object.fromEntries([...page.matchAll(/id="([^"]+)"/g)].map(m => [m[1], Object.assign(new El("x"), { attrs: { id: m[1] } })]));
const versions = [Object.assign(new El("input"), { checked: true, value: "3par" }), Object.assign(new El("input"), { value: "4par" })];
globalThis.document = {
  getElementById: id => ids[id] ?? null, createElement: t => new El(t), createElementNS: (ns, t) => new El(t), body: new El("body"),
  querySelectorAll: s => (s.includes("ezcdm-version") ? versions : []), querySelector: () => null, addEventListener() {}
};
globalThis.window = { addEventListener() {}, visualViewport: null };
globalThis.requestAnimationFrame = () => 0;
globalThis.matchMedia = () => ({ matches: true });
await import("../../js/pages/ezcdm.js");

const bad = () => ["ezcdm-task", "ezcdm-stats", "ezcdm-across"].flatMap(id => ids[id].all().flatMap(n =>
  Object.entries(n.attrs).filter(([, v]) => /NaN|undefined|Infinity/.test(v)).map(([k, v]) => `${id} <${n.tag}> ${k}="${v.slice(0, 40)}"`)));
const set = (id, v) => { ids[id].value = String(v); (ids[id].listeners.input ?? []).forEach(f => f()); };
const pick = v => { versions[0].checked = v === "3par"; versions[1].checked = v === "4par"; versions.forEach(i => (i.listeners.change ?? []).forEach(f => f())); };

const STATES = [
  ["default", "3par", {}],
  ["4par, driftangle 3", "4par", { driftangle: 3 }],
  ["4par, driftangle -3", "4par", { driftangle: -3 }],
  ["3 trials", "3par", { n: 3 }],
  ["large corner", "3par", { drift: 33.1, bound: 20.1, n: 500 }],
  ["small corner", "4par", { drift: 0.0821, bound: 0.0498, ndt: 1, n: 3 }],
  ["drift 0.0821, bound 20.1", "3par", { drift: 0.0821, bound: 20.1 }]
];
for (const [name, v, vals] of STATES) {
  test(`ezcdm page writes no NaN or undefined attribute: ${name}`, () => {
    const d = { drift: 1.65, bound: 1.65, ndt: 0.223, driftangle: 0, n: 100, ...vals };
    for (const [k, x] of Object.entries(d)) set(k === "n" ? "ezcdm-n-num" : `ezcdm-${k}-num`, x);
    pick(v);
    assert.equal(ids["ezcdm-stats"].all().length > 10, true, "the stats panel was drawn");
    assert.deepEqual(bad(), []);
  });
}

// The two kinds of reference mark are told apart: dashed lines in the statistics panel (the prediction at the starting
// values, one for mean_angle and one for mean_rt), a dotted vertical line in the trial-count panel (current n_trials).
test("reference marks: dashed in the statistics panel, dotted in the trial-count panel", () => {
  set("ezcdm-n-num", 100); pick("3par");
  const dashes = svg => ids[svg].all().filter(n => n.tag === "line").map(n => n.attrs["stroke-dasharray"]).filter(Boolean);
  assert.deepEqual(dashes("ezcdm-stats"), ["5 4", "5 4"]);
  assert.deepEqual(dashes("ezcdm-across"), ["2 4"]);
});
