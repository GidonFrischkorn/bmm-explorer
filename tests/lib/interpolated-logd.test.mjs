// The pages draw variable-precision curves from every second point (361-point plot, 41 integration nodes) or 32nd point
// (4097-point simulation grid, 31 nodes) of the exact log density and interpolate the rest. How far that moves the drawn curve is measured here
// against the exact density, as a share of the curve's peak: the plot's height is 250 px, so 1e-3 is a quarter pixel.
import { test } from "node:test";
import assert from "node:assert/strict";
import { dmixture2p, dmixture3p, dimm } from "../../js/models/circular.js";
import { fastLogd, interpolatedLogd, symmetricLogd, warmCircmix, PAGE_NODES } from "../../js/models/circmix.js";
import { linspace } from "../../js/lib/math.js";

const mu8 = [0, 0.79, 1.57, 2.36, 3.14, -0.79, -1.57, -2.36], d8 = [0, 0.79, 1.57, 2.36, 3.14, 0.79, 1.57, 2.36];
// the density as the pages call it: the integration nodes come from the grid (fastLogd), PAGE_NODES elsewhere
const page = (fn, o) => (x, nodes = PAGE_NODES) => fn(x, { ...o, vp_nodes: nodes });
const states = [];
for (const kappa of [0.37, 3, 8, 20, 60, 148]) for (const tau of [0.05, 1, 20]) {
  states.push(page(dmixture2p, { kappa, p_mem: 0.7, tau }));
  states.push(page(dmixture2p, { kappa, K: 4, set_size: 3, tau, version: "slot_averaging" }));
  states.push(page(dmixture3p, { mu: mu8, kappa, p_mem: 0.5, p_nt: 0.3, tau }));
  states.push(page(dimm, { mu: mu8, dist: d8, kappa, tau, c: 3, a: 0.5, s: 3 }));
}
const worst = n => {
  const xs = linspace(-Math.PI, Math.PI, n);
  return Math.max(...states.map(f => {
    const exact = f(xs, 81).map(Math.exp), got = fastLogd(f)(xs).map(Math.exp), peak = Math.max(...exact);
    return Math.max(...exact.map((v, i) => Math.abs(v - got[i]))) / peak;
  }));
};

test("361-point curves: interpolated from every second point within 1.5e-3 of the peak", () => assert.ok(worst(361) < 1.5e-3));
test("4097-point simulation grid: interpolated from every 32nd point within 4e-3 of the peak", () => assert.ok(worst(4097) < 4e-3));
test("other point sets are evaluated exactly", () => {
  const xs = linspace(-0.3, 0.3, 161), f = x => dmixture2p(x, { kappa: 8, p_mem: 0.7, tau: 1 });
  assert.deepEqual(fastLogd(f)(xs), f(xs));
});
test("a stride that does not divide the grid evaluates exactly, and the grid's ends are the exact values", () => {
  const xs = linspace(-Math.PI, Math.PI, 361), f = x => dmixture2p(x, { kappa: 8, p_mem: 0.7, tau: 1 });
  assert.deepEqual(interpolatedLogd(f, 7)(xs), f(xs));
  const got = interpolatedLogd(f, 2)(xs), exact = f(xs);
  assert.equal(got[0], exact[0]);
  assert.equal(got[360], exact[360]);
});
test("a density even in x is evaluated once for each |x| and gives the same values", () => {
  const xs = linspace(-Math.PI, Math.PI, 361);
  let calls = 0;
  const f = x => { calls += x.length; return dmixture2p(x, { kappa: 8, p_mem: 0.7, tau: 1 }); };
  const got = symmetricLogd(f)(xs), exact = dmixture2p(xs, { kappa: 8, p_mem: 0.7, tau: 1 });
  assert.equal(calls, 181);
  assert.ok(Math.max(...got.map((v, i) => Math.abs(v - exact[i]))) < 1e-12);
});
test("warming the tables changes no value", () => {
  const xs = linspace(-Math.PI, Math.PI, 41), f = x => dmixture3p(x, { mu: mu8, kappa: 9, p_mem: 0.5, p_nt: 0.3, tau: 0.7 });
  const before = f(xs);
  warmCircmix();
  assert.deepEqual(f(xs), before);
});
