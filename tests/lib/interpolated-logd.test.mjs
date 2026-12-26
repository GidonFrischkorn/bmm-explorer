// The pages draw variable-precision curves from every second point (361-point plot) or sixteenth point (4097-point
// simulation grid) of the exact log density and interpolate the rest. How far that moves the drawn curve is measured here
// against the exact density, as a share of the curve's peak: the plot's height is 250 px, so 1e-3 is a quarter pixel.
import { test } from "node:test";
import assert from "node:assert/strict";
import { dmixture2p, dmixture3p, dimm } from "../../js/models/circular.js";
import { fastLogd, interpolatedLogd } from "../../js/models/circmix.js";
import { linspace } from "../../js/lib/math.js";

const mu8 = [0, 0.79, 1.57, 2.36, 3.14, -0.79, -1.57, -2.36], d8 = [0, 0.79, 1.57, 2.36, 3.14, 0.79, 1.57, 2.36];
const states = [];
for (const kappa of [0.37, 3, 8, 20, 60, 148]) for (const tau of [0.05, 1, 20]) {
  states.push(x => dmixture2p(x, { kappa, p_mem: 0.7, tau }));
  states.push(x => dmixture2p(x, { kappa, K: 4, set_size: 3, tau, version: "slot_averaging" }));
  states.push(x => dmixture3p(x, { mu: mu8, kappa, p_mem: 0.5, p_nt: 0.3, tau }));
  states.push(x => dimm(x, { mu: mu8, dist: d8, kappa, tau, c: 3, a: 0.5, s: 3 }));
}
const worst = n => {
  const xs = linspace(-Math.PI, Math.PI, n);
  return Math.max(...states.map(f => {
    const exact = f(xs).map(Math.exp), got = fastLogd(f)(xs).map(Math.exp), peak = Math.max(...exact);
    return Math.max(...exact.map((v, i) => Math.abs(v - got[i]))) / peak;
  }));
};

test("361-point curves: interpolated from every second point within 2e-3 of the peak", () => assert.ok(worst(361) < 2e-3));
test("4097-point simulation grid: interpolated from every sixteenth point within 5e-4 of the peak", () => assert.ok(worst(4097) < 5e-4));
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
