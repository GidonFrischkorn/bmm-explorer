// The pages draw variable-precision curves with 41 integration nodes, the least bmm accepts, and tabulate each
// component's integral over cos(y - mu) at Chebyshev points. The 361-point plot evaluates every point; the 4097-point
// simulation grid every 32nd, 16th or 8th point, whichever the narrowest peak allows, and interpolates the rest. How far that moves the drawn curve is measured here against the 81-node density over the
// sliders' ranges, as a share of the curve's peak (the plot is 250 px high, so 1e-3 is a quarter pixel). The share within
// +-20 degrees that the pages print is held to a 4000-interval quadrature of the same density to 1e-4.
import { test } from "node:test";
import assert from "node:assert/strict";
import { dmixture2p, dmixture3p, dimm } from "../../js/models/circular.js";
import { fastLogd, interpolatedLogd, symmetricLogd, warmCircmix, circmixKappaMax, circmixWithin, plotStride, PAGE_NODES } from "../../js/models/circmix.js";
import { linspace, integrateExp } from "../../js/lib/math.js";

const mu8 = [0, 0.79, 1.57, 2.36, 3.14, -0.79, -1.57, -2.36], d8 = [0, 0.79, 1.57, 2.36, 3.14, 0.79, 1.57, 2.36];
// the density as the pages call it: the integration nodes come from the grid (fastLogd), PAGE_NODES elsewhere
const page = (fn, o) => (x, nodes = PAGE_NODES) => fn(x, nodes === 81 ? { ...o, vp_nodes: 81 } : { ...o, vp_nodes: nodes, vp_fast: true });
// the slider corners: kappa 0.37 and 148 (e^-1, e^5), tau 0.05 and 20, K 0.61 and 12.2, set size 1 and 8, every version
const corners = [];
for (const version of ["simple", "slot", "slot_averaging"]) for (const kappa of [0.37, 148]) for (const tau of [0.05, 20])
  for (const K of version === "simple" ? [3] : [0.61, 12.2]) for (const set_size of [1, 8])
    corners.push({ version, kappa, tau, K, set_size, p_mem: 0.7 });
const states = corners.map(c => ({ f: page(dmixture2p, c), kmax: circmixKappaMax(c.version, c.kappa, c.K, c.set_size) }));
for (const kappa of [0.37, 8, 148]) for (const tau of [0.05, 1, 20]) {
  states.push({ f: page(dmixture3p, { mu: mu8, kappa, p_mem: 0.5, p_nt: 0.3, tau }), kmax: kappa });
  states.push({ f: page(dimm, { mu: mu8, dist: d8, kappa, tau, c: 3, a: 0.5, s: 3 }), kmax: kappa });
}
const worst = n => {
  const xs = linspace(-Math.PI, Math.PI, n);
  return Math.max(...states.map(({ f, kmax }) => {
    const exact = f(xs, 81).map(Math.exp), got = fastLogd(f, kmax)(xs).map(Math.exp), peak = Math.max(...exact);
    return Math.max(...exact.map((v, i) => Math.abs(v - got[i]))) / peak;
  }));
};

test("361-point curves: within 2e-4 of the peak over the slider ranges (measured 6.4e-5)", () => assert.ok(worst(361) < 2e-4));
test("4097-point simulation grid: within 3e-4 of the peak over the slider ranges (measured 2.5e-4)", () => assert.ok(worst(4097) < 3e-4));
test("the stride shrinks as the peak narrows, and never goes below the finest stride of the grid", () => {
  assert.equal(plotStride(361, 7), 1);
  assert.equal(plotStride(361, 1000), 1);
  assert.equal(plotStride(4097, 7), 32);
  assert.equal(plotStride(4097, 148), 16);
  assert.equal(plotStride(4097, 1e6), 8);
  assert.equal(plotStride(161, 1e6), 1);
});
test("share within 20 degrees: the page's quadrature matches a 4000-interval one to 1e-4 at the slider corners and typed values", () => {
  const W = 20 * Math.PI / 180;
  let worstErr = 0;
  for (const kappa of [0.37, 148, 1000]) for (const c of corners.filter(c => c.kappa === 0.37 || c.kappa === 148)) {
    const cell = { ...c, kappa, vp_nodes: PAGE_NODES, vp_fast: true };
    const got = circmixWithin(x => dmixture2p(x, cell), W, circmixKappaMax(c.version, kappa, c.K, c.set_size), 20);
    const ref = integrateExp(x => dmixture2p(x, { ...cell, vp_nodes: 81 }), -W, W, 4000);
    worstErr = Math.max(worstErr, Math.abs(got - ref));
  }
  assert.ok(worstErr < 1e-4, `worst ${worstErr}`);
  // the case that read 0.93 for 1.00 with 20 intervals
  const hard = { version: "slot_averaging", kappa: 148, K: 12.2, set_size: 1, tau: 1, vp_nodes: PAGE_NODES, vp_fast: true };
  assert.ok(Math.abs(circmixWithin(x => dmixture2p(x, hard), W, circmixKappaMax("slot_averaging", 148, 12.2, 1), 20) - 1) < 1e-3);
});
test("imm: the share within 20 degrees matches a 4000-interval quadrature to 1e-4 at kappa 148 and 1000", () => {
  const W = 20 * Math.PI / 180;
  for (const kappa of [148, 1000]) for (const tau of [0.05, 20]) {
    const cell = { mu: mu8, dist: d8, kappa, tau, c: 3, a: 0.5, s: 3, vp_nodes: PAGE_NODES, vp_fast: true };
    const got = circmixWithin(x => dimm(x, cell), W, kappa, 20);
    const ref = integrateExp(x => dimm(x, { ...cell, vp_nodes: 81 }), -W, W, 4000);
    assert.ok(Math.abs(got - ref) < 1e-4, `kappa ${kappa} tau ${tau}: ${got} vs ${ref}`);
  }
});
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
