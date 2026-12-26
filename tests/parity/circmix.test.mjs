// bmm 1.5.0: capacity versions (mixture2p, mixture3p) and variable precision (mixture2p, mixture3p, imm).
// The port runs bmm's own integration rule (js/models/circmix.js), so every cell is held to 1e-10 on the log scale,
// the page cells and the stress cells beyond the page ranges alike. The helpers are held on their own first, so a miss
// in a density can be placed: the kappa table node for node, kappa(J), J(kappa), and each grid scheme per component.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadFixture, loadFixtureSince, assertClose, closeError } from "./helpers.mjs";
import { dmixture2p, dmixture3p, dimm } from "../../js/models/circular.js";
import { kappaTable, circmixKappa, circmixJ, circmixA, circmixLogI0Scaled, vpComponent } from "../../js/models/circmix.js";

const fx = loadFixtureSince("circmix");
const impl = { dmixture2p, dmixture3p, dimm };
const TOL = 1e-10;

if (fx === null) test("circmix.json: written by bmm 1.5.0 on, skipped for an older bmm", { skip: true }, () => {});
else {
  const one = fn => fx.cells.find(c => c.fn === fn);
  const relErr = (got, ref) => Math.max(...got.map((g, i) => closeError(g, ref[i], Math.max(1, Math.abs(ref[i])))));

  test(`kappa table: 2001 nodes of log kappa and its slope match bmm ${fx.bmm_version}`, () => {
    const cell = one("kappa_table"), tab = kappaTable();
    assert.equal(tab.logkappa.length, cell.logkappa.length);
    assert.equal(tab.logJmin, cell.logJ_min);
    assert.ok(Math.abs(tab.dlogJ - cell.dlogJ) < 1e-15, "dlogJ");
    assertClose(tab.logkappa, cell.logkappa, 1e-13, "logkappa");
    // 1 - A^2 loses digits to cancellation near kappa 100 to 1e3 (relative 1e-13 of 1 - A), so the slope differs between
    // two Bessel routines by 1e-12 there; it enters the densities through the Hermite weights, which pass at 1e-10
    assertClose(tab.dlogkappa, cell.dlogkappa, 1e-11, "dlogkappa");
  });

  test("kappa(J): Hermite interpolation inside the table, asymptotics outside", () => {
    const cell = one("circmix_kappa");
    assert.ok(relErr(cell.J.map(J => circmixKappa(J)), cell.kappa) < 1e-12);
  });

  test("J(kappa), A(kappa) and log I0 e^-kappa", () => {
    const cell = one("circmix_J");
    assert.ok(relErr(cell.kappa.map(circmixJ), cell.J) < 1e-13, "J");
    assert.ok(relErr(cell.kappa.map(circmixA), cell.A) < 1e-13, "A");
    assertClose(cell.kappa.map(circmixLogI0Scaled), cell.log_i0_scaled, 1e-13, "log I0 scaled");
  });

  test("each grid scheme per component, shapes 0.05 to 1e4 either side of the switch at 2", () => {
    const cell = one("vp_component"), tab = kappaTable();
    const got = cell.cos_d.map((c, i) => vpComponent(c, cell.shape[i], cell.tau[i], cell.args.nodes, tab));
    assertClose(got, cell.logint, TOL, "vp_component");
  });

  for (const cell of fx.cells.filter(c => impl[c.fn])) {
    test(`${cell.group} ${cell.fn}(${JSON.stringify(cell.args)}) matches bmm ${fx.bmm_version}`, () => {
      assertClose(impl[cell.fn](fx.x, cell.args), cell.logd, TOL, cell.fn);
    });
  }

  // The pages draw the default state through the new arguments (tau 0, version "simple"): the constant-precision
  // code of bmm 1.4 runs unchanged there, and every cell of circular.json, which CRAN's bmm wrote, gives bit-identical
  // values with the new arguments spelled out.
  test("tau 0 and version simple reproduce the constant-precision densities of circular.json exactly", () => {
    const old = loadFixture("circular");
    let n = 0;
    for (const cell of old.cells.filter(c => impl[c.fn])) {
      assert.deepEqual(impl[cell.fn](cell.x, { ...cell.args, tau: 0, version: "simple" }), impl[cell.fn](cell.x, cell.args), cell.fn);
      assertClose(impl[cell.fn](cell.x, { ...cell.args, tau: 0, version: "simple" }), cell.logd, 1e-10, cell.fn);
      n++;
    }
    assert.ok(n >= 15, `${n} cells`);
  });
}
