import { test } from "node:test";
import assert from "node:assert/strict";
import { loadFixtureSince, assertCloseRel, assertClose } from "./helpers.mjs";
import { glRule, TCC_GL_NODES, tccSimilarity, tccBin, tccBinUnits, tccLogpByDistance, dtcc } from "../../js/models/tcc.js";

// Log probability masses, 1e-10 absolute up to |value| 1e3 and 1e-13 relative beyond (assertCloseRel). The port runs on
// bmm's own 120-node Gauss-Legendre rule with bmm's window and sums, so this is arithmetic agreement, not a
// quadrature allowance.
const TOL = 1e-10;
const fx = loadFixtureSince("tcc");
const cells = fn => {
  const out = fx.cells.filter(c => c.fn === fn);
  if (!out.length) throw new Error(`tcc.json has no ${fn} cells`);
  return out;
};

if (fx) {
  test(`the Gauss-Legendre rule matches bmm ${fx.bmm_version}'s .gl_rule(120)`, () => {
    const [cell] = cells(".gl_rule");
    assert.equal(cell.args.n, TCC_GL_NODES);
    const rule = glRule(cell.args.n);
    assertClose(rule.nodes, cell.nodes, 1e-14, "nodes");
    assertClose(rule.weights, cell.weights, 1e-14, "weights");
  });

  test("tcc_similarity matches bmm for both shapes, kappa from 1e-9 to 500 and wheels of 4 to 360 options", () => {
    let worst = 0;
    for (const cell of cells("tcc_similarity")) {
      const { shape, kappa, n_options } = cell.args;
      worst = Math.max(worst, assertClose(tccSimilarity(shape, kappa, n_options), [].concat(cell.similarity), TOL, `${shape} kappa ${kappa} n ${n_options}`));
    }
    console.log(`tcc_similarity worst error ${worst.toExponential(2)}`);
  });

  test("dtcc matches bmm at every distance class, over d from -1.5 to 40 and bmm's edge similarities", () => {
    let worst = 0;
    for (const cell of cells("dtcc")) {
      const { similarity, d, n_options, shape, kappa, label } = cell.args;
      const sim = [].concat(similarity), ds = [].concat(d);
      // a parametric cell: the port's own similarity gives the same density
      const own = shape ? tccSimilarity(shape, kappa, n_options) : sim;
      ds.forEach((dv, j) => {
        const ref = [].concat(cell.logp[j]);
        worst = Math.max(worst, assertCloseRel(tccLogpByDistance(dv, sim), ref, TOL, `${label ?? shape} kappa ${kappa} n ${n_options} d ${dv}`));
        assertCloseRel(tccLogpByDistance(dv, own), ref, TOL, `${shape} kappa ${kappa} n ${n_options} d ${dv} on tccSimilarity()`);
      });
    }
    console.log(`dtcc worst error ${worst.toExponential(2)}`);
  });

  test("dtcc maps response errors to distance classes as bmm does, with vectorised d", () => {
    for (const cell of cells("dtcc_x")) {
      const { x, d, n_options, similarity } = cell.args;
      const xs = [].concat(x);
      assert.deepEqual(xs.map(v => tccBin(v, n_options)), [].concat(cell.bin));
      assertCloseRel(dtcc(xs, [].concat(d), [].concat(similarity), n_options), [].concat(cell.logd), TOL, `dtcc n ${n_options}`);
    }
  });

  test("dtcc with log = false is the exponential, and a scalar in gives a scalar out", () => {
    const f = tccSimilarity("laplace", 1 / (20 * Math.PI / 180));
    assert.equal(dtcc(0, 2, f), tccLogpByDistance(2, f)[0]);
    assert.equal(dtcc(0.01, 2, f, 360, false), Math.exp(dtcc(0.01, 2, f)));
    assert.deepEqual(dtcc([], 2, f), []);
    assert.ok(Number.isNaN(dtcc(0, NaN, f)));
  });

  test("the response probabilities of the options sum to 1 and d = 0 is uniform", () => {
    const f = tccSimilarity("laplace", 1 / (20 * Math.PI / 180));
    for (const d of [0.37, 2, 8, 30]) {
      const lp = tccLogpByDistance(d, f), total = lp.reduce((s, v, k) => s + Math.exp(v) * (k === 0 || k === 180 ? 1 : 2), 0);
      assert.ok(Math.abs(total - 1) < 1e-7, `d ${d}: sum ${total}`);
    }
    tccLogpByDistance(0, f).forEach(v => assert.ok(Math.abs(v - Math.log(1 / 360)) < 1e-6));
  });

  test("tcc_bin with units = 'bins' reduces modulo n_options as bmm does", () => {
    const [cell] = cells(".tcc_bin_units");
    assert.deepEqual([].concat(cell.args.x).map(v => tccBinUnits(v, cell.args.n_options)), [].concat(cell.bin));
  });
}
