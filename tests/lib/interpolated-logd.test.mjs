// The pages draw variable-precision curves with bmm's 81 integration nodes, as the printed calls do, and tabulate each
// component's integral over cos(y - mu) at Chebyshev points. The 361-point plot evaluates every point; the 4097-point
// simulation grid every 32nd, 16th or 8th point, whichever the narrowest peak allows, and interpolates the rest. How far
// that moves the drawn curve is measured here over a dense grid of the slider ranges, as a share of the curve's peak (the
// plot is 250 px high, so 1e-3 is a quarter pixel). The share within +-20 degrees that the pages print is held to a
// quadrature of the same density with many more intervals. Beyond tau 30 the pages use the direct integral.
import { test } from "node:test";
import assert from "node:assert/strict";
import { dmixture2p, dmixture3p, dimm } from "../../js/models/circular.js";
import { fastLogd, interpolatedLogd, symmetricLogd, warmCircmix, circmixKappaMax, circmixWithin, plotStride, vpTable, vpComponent, kappaTable, PAGE_NODES } from "../../js/models/circmix.js";
import { linspace, integrateExp } from "../../js/lib/math.js";

const mu8 = [0, 0.79, 1.57, 2.36, 3.14, -0.79, -1.57, -2.36], d8 = [0, 0.79, 1.57, 2.36, 3.14, 0.79, 1.57, 2.36];
// the density as a page calls it (the table route); `ref` is bmm's 81-node integral, direct
const page = (fn, o) => (x, nodes = PAGE_NODES) => fn(x, { ...o, vp_nodes: nodes, vp_fast: true });
const direct = (fn, o) => x => fn(x, { ...o, vp_nodes: 81 });
// kappa 0.37 to 148 with the bands where the simulation grid changes stride, tau 0.05 to 20, every version
const KAPPAS = [0.37, 1, 2.7, 7.4, 15, 22, 30.7, 34.6, 40, 55, 70, 85, 100, 115, 130, 148], TAUS = [0.05, 0.1, 0.3, 0.5, 1, 5, 11, 15, 20];
const cells = [];
for (const kappa of KAPPAS) for (const tau of TAUS) {
  cells.push({ version: "simple", kappa, tau, p_mem: 0.7 });
  for (const [K, set_size] of [[0.61, 8], [2.7, 4], [12.2, 1], [12.2, 8]]) for (const version of ["slot", "slot_averaging"])
    cells.push({ version, kappa, tau, K, set_size, p_mem: 0.7 });
}
const states = cells.map(c => ({ f: page(dmixture2p, c), ref: direct(dmixture2p, c), kmax: circmixKappaMax(c.version, c.kappa, c.K, c.set_size) }));
for (const kappa of KAPPAS) for (const tau of TAUS) {
  const a = { mu: mu8.slice(0, 4), kappa, p_mem: 0.5, p_nt: 0.3, tau }, b = { mu: mu8, dist: d8, kappa, tau, c: 1, a: 1, s: 1 };
  const s = { mu: mu8.slice(0, 2), version: "slot_averaging", K: 0.95, ptarget: 0.75, kappa, tau };
  states.push({ f: page(dmixture3p, a), ref: direct(dmixture3p, a), kmax: kappa }, { f: page(dimm, b), ref: direct(dimm, b), kmax: kappa },
    { f: page(dmixture3p, s), ref: direct(dmixture3p, s), kmax: circmixKappaMax("slot_averaging", kappa, 0.95, 2) });
}
// the reference on the simulation grid: the table route at 81 nodes (held to the direct integral on the plot grid below)
const worst = n => {
  const xs = linspace(-Math.PI, Math.PI, n);
  return Math.max(...states.map(({ f, ref, kmax }) => {
    const exact = (n === 361 ? ref(xs) : f(xs, 81)).map(Math.exp), got = fastLogd(f, kmax)(xs).map(Math.exp), peak = Math.max(...exact);
    return Math.max(...exact.map((v, i) => Math.abs(v - got[i]))) / peak;
  }));
};

test("361-point curves: within 1e-5 of the peak over the slider ranges (measured 6.4e-7)", () => assert.ok(worst(361) < 1e-5));
test("4097-point simulation grid: within 3e-4 of the peak over the slider ranges, tau from 0.05 and kappa 22 to 130 included, imm and mixture3p too (measured 2.1e-4)", () => assert.ok(worst(4097) < 3e-4));
test("the stride shrinks as the peak narrows, and never goes below the finest stride of the grid", () => {
  assert.equal(plotStride(361, 7), 1);
  assert.equal(plotStride(361, 1000), 1);
  assert.equal(plotStride(4097, 7), 32);
  assert.equal(plotStride(4097, 55), 16);
  assert.equal(plotStride(4097, 1000), 4);
  assert.equal(plotStride(4097, 1e8), 1);
  assert.equal(plotStride(161, 1e6), 1);
});
test("share within 20 degrees: the page's quadrature matches a 4000-interval one to 1e-4 at the slider corners and typed kappa 1000", () => {
  const W = 20 * Math.PI / 180;
  let worstErr = 0;
  for (const kappa of [0.37, 148, 1000]) for (const c of cells.filter(c => c.kappa === 0.37 || c.kappa === 148)) {
    const cell = { ...c, kappa, vp_nodes: PAGE_NODES, vp_fast: true };
    const got = circmixWithin(x => dmixture2p(x, cell), W, circmixKappaMax(c.version, kappa, c.K, c.set_size), 20);
    const ref = integrateExp(x => dmixture2p(x, { ...cell, vp_nodes: 81, vp_fast: false }), -W, W, 4000);
    worstErr = Math.max(worstErr, Math.abs(got - ref));
  }
  assert.ok(worstErr < 1e-4, `worst ${worstErr}`);
  // the case that read 0.93 for 1.00 with 20 intervals
  const hard = { version: "slot_averaging", kappa: 148, K: 12.2, set_size: 1, tau: 1, vp_nodes: PAGE_NODES, vp_fast: true };
  assert.ok(Math.abs(circmixWithin(x => dmixture2p(x, hard), W, circmixKappaMax("slot_averaging", 148, 12.2, 1), 20) - 1) < 1e-3);
});
test("share within 20 degrees over the dense slider grid: within 1e-4 of a 3000-interval quadrature of the 81-node density (measured 4e-6)", () => {
  const W = 20 * Math.PI / 180;
  let worstErr = 0;
  for (const c of cells) {
    const cell = { ...c, vp_nodes: PAGE_NODES, vp_fast: true }, kmax = circmixKappaMax(c.version, c.kappa, c.K, c.set_size);
    worstErr = Math.max(worstErr, Math.abs(circmixWithin(x => dmixture2p(x, cell), W, kmax, 20) - integrateExp(x => dmixture2p(x, cell), -W, W, 3000)));
  }
  assert.ok(worstErr < 1e-4, `worst ${worstErr}`);
});
test("imm: the share within 20 degrees matches a 4000-interval quadrature to 1e-4 at kappa 148 and 1000", () => {
  const W = 20 * Math.PI / 180;
  for (const kappa of [148, 1000]) for (const tau of [0.05, 20]) {
    const cell = { mu: mu8, dist: d8, kappa, tau, c: 3, a: 0.5, s: 3, vp_nodes: PAGE_NODES, vp_fast: true };
    const got = circmixWithin(x => dimm(x, cell), W, kappa, 20);
    const ref = integrateExp(x => dimm(x, { ...cell, vp_nodes: 81, vp_fast: false }), -W, W, 4000);
    assert.ok(Math.abs(got - ref) < 1e-4, `kappa ${kappa} tau ${tau}: ${got} vs ${ref}`);
  }
});
test("typed tau 30 to 1e4 at kappa 1, 100 and 1e5: the curve matches the 81-node density, and the share lies in [0, 1]", () => {
  const W = 20 * Math.PI / 180, xs = linspace(-Math.PI, Math.PI, 361);
  for (const kappa of [1, 100, 1e5]) for (const tau of [30, 100, 1000, 1e4]) {
    const c = { kappa, tau, p_mem: 0.7 };
    const ex = dmixture2p(xs, { ...c, vp_nodes: 81 }).map(Math.exp), got = dmixture2p(xs, { ...c, vp_nodes: PAGE_NODES, vp_fast: true }).map(Math.exp);
    const peak = Math.max(...ex), err = Math.max(...ex.map((v, i) => Math.abs(v - got[i]))) / peak;
    assert.ok(err < 1e-5, `kappa ${kappa} tau ${tau}: curve ${err}`);
    const share = circmixWithin(x => dmixture2p(x, { ...c, vp_nodes: PAGE_NODES, vp_fast: true }), W, kappa, 20);
    assert.ok(share >= 0 && share <= 1, `kappa ${kappa} tau ${tau}: share ${share}`);
  }
});
test("typed kappa 1e3, 1e4 and 1e5 at tau 0.004, 0.1 and 1: the 4097-point grid matches the 81-node direct density within 3e-4 of the peak", () => {
  const xs = linspace(-Math.PI, Math.PI, 4097);
  for (const kappa of [1e3, 1e4, 1e5]) for (const tau of [0.004, 0.1, 1]) {
    const c = { kappa, tau, p_mem: 0.7 };
    const ex = dmixture2p(xs, { ...c, vp_nodes: 81 }).map(Math.exp);
    const got = fastLogd(page(dmixture2p, c), kappa)(xs).map(Math.exp), peak = Math.max(...ex);
    const err = Math.max(...ex.map((v, i) => Math.abs(v - got[i]))) / peak;
    assert.ok(err < 3e-4, `kappa ${kappa} tau ${tau}: ${err}`);
  }
});
test("share within 20 degrees at typed tau 600: within 1e-4 of the direct 81-node integral", () => {
  const W = 20 * Math.PI / 180;
  for (const [kappa, tau] of [[38.36, 593.8], [100, 1000], [1, 1e4]]) {
    const c = { kappa, tau, p_mem: 0.7, vp_nodes: 81, vp_fast: true };
    const got = circmixWithin(x => dmixture2p(x, c), W, kappa, 20, tau);
    const ref = integrateExp(x => dmixture2p(x, { ...c, vp_fast: false }), -W, W, 3000);
    assert.ok(Math.abs(got - ref) < 1e-4, `kappa ${kappa} tau ${tau}: ${got} vs ${ref}`);
  }
});
test("the component table keeps one entry for each (shape, tau): two taus with the same shape do not share a table", () => {
  const tab = kappaTable(), a = vpTable(3, 1, 81, tab), b = vpTable(3, 2, 81, tab);
  for (const c of [-0.5, 0.3, 0.9]) {
    assert.ok(Math.abs(a(c) - vpComponent(c, 3, 1, 81, tab)) < 1e-6);
    assert.ok(Math.abs(b(c) - vpComponent(c, 3, 2, 81, tab)) < 1e-6);
  }
  assert.ok(Math.abs(a(0.9) - b(0.9)) > 1e-3);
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
