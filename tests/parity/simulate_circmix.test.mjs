// Simulated data with variable precision and the capacity versions (bmm 1.5.0), as simulate.test.mjs does for the
// constant-precision pages: the expected statistics against integrate() over bmm's d*(), and the statistics of a seeded
// sample and of bmm's r*() sample against those values, each within 5 SE (one sample against a fixed value).
// Two routes to the density are held: the exact port, and the page's route, which evaluates every 8th to 32nd point of the
// 4097-point grid (41 integration nodes) and interpolates (fastLogd), whose expected statistics may differ by the interpolation error.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadFixtureSince, assertClose, sampleError, SAMPLE_LIMIT } from "./helpers.mjs";
import { dmixture2p, dmixture3p, dimm } from "../../js/models/circular.js";
import { fastLogd, circmixKappaMax, PAGE_NODES } from "../../js/models/circmix.js";
import { circularSim, circularStats } from "../../js/lib/simulate.js";
import { uniforms } from "../../js/lib/random.js";

const fx = loadFixtureSince("simulate_circmix");
const kappaMaxOf = a => circmixKappaMax(a.version ?? "simple", a.kappa ?? a.c ?? 5, a.K, a.set_size ?? (a.mu?.length ?? 1));
const D = { mixture2p: dmixture2p, mixture3p: dmixture3p, imm: dimm };
const W20 = 20 * Math.PI / 180;
const KEYS = [["mean_abs", "meanAbs"], ["mean_cos", "meanCos"], ["mean_sin", "meanSin"], ["within", "within"]];
const TOL_EXACT = 2e-8, TOL_PAGE = 1e-3;

if (fx === null) test("simulate_circmix.json: written by bmm 1.5.0 on, skipped for an older bmm", { skip: true }, () => {});
else for (const cell of fx.cells) {
  const label = `${cell.fn}(${JSON.stringify(cell.args)})`;
  const exact = circularSim(x => D[cell.fn](x, cell.args), W20);
  const page = circularSim(fastLogd((x, nodes = PAGE_NODES) => D[cell.fn](x, cell.args.tau > 0 ? { ...cell.args, vp_nodes: nodes, vp_fast: true } : cell.args), kappaMaxOf(cell.args)), W20);

  test(`${label}: expected statistics match integrate() over bmm ${fx.bmm_version}`, () => {
    assertClose(KEYS.map(([, k]) => exact.expected[k]), KEYS.map(([r]) => cell.expected[r]), TOL_EXACT, cell.fn);
  });
  test(`${label}: the page's interpolated density gives the same expected statistics within ${TOL_PAGE}`, () => {
    assertClose(KEYS.map(([, k]) => page.expected[k]), KEYS.map(([r]) => cell.expected[r]), TOL_PAGE, cell.fn);
  });
  for (const [name, sim] of [["exact", exact], ["page", page]]) {
    test(`${label}: a ${name} sample of ${cell.n} draws is within ${SAMPLE_LIMIT} SE of the expected statistics`, () => {
      const got = circularStats(sim.draw(uniforms(cell.n, cell.seed)), W20);
      const errs = KEYS.map(([r, k]) => sampleError(cell, r, got[k])).filter(e => e);
      assert.ok(errs.length === 0, `explorer: ${errs.join("; ")}`);
    });
  }
  test(`${label}: r${cell.fn}()'s sample is within ${SAMPLE_LIMIT} SE of the expected statistics`, () => {
    const errs = KEYS.map(([r]) => sampleError(cell, r, cell.sample.mean[r])).filter(e => e);
    assert.ok(errs.length === 0, `bmm: ${errs.join("; ")}`);
  });
}
