import { test } from "node:test";
import assert from "node:assert/strict";
import { loadFixtureSince, assertCloseRel, assertClose } from "./helpers.mjs";
import { glRule, TCC_GL_NODES, tccSimilarity, tccBin, tccBinUnits, tccLogpByDistance, dtcc, tccClassProbs, tccSample, tccStats, tccSampleStats } from "../../js/models/tcc.js";
import { uniforms } from "../../js/lib/random.js";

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

// The count sampler of the page against bmm's rtcc(). Per cell: the probabilities of the distance classes the page
// computes against those bmm's rtcc() samples from (TOL), bmm's sample of 1e5 trials against them (one random side,
// 4 SE of the exact binomial), the page's sample, drawn by tccSample() from the cell's seed, against the same probabilities
// (4 SE) and against bmm's sample (two random samples, 4 sqrt(2) SE).
const cx = loadFixtureSince("tcc_counts");
if (cx) {
  for (const cell of cx.cells) {
    const { shape, kappa, n_options, d } = cell.args, half = n_options / 2;
    test(`tcc sampler, ${shape} kappa ${kappa}, ${n_options} options, d ${d.toPrecision(3)}, matches bmm ${cx.bmm_version}'s rtcc()`, () => {
      const logp = tccLogpByDistance(d, tccSimilarity(shape, kappa, n_options));
      const probs = tccClassProbs(logp);
      // bmm's probabilities are those of one option per distance class (dtcc), the page's class probabilities add the sides
      const bmmClass = [].concat(cell.probs).map((p, k) => p * (k === 0 || k === half ? 1 : 2));
      assertCloseRel(probs, bmmClass, TOL, "class probabilities");
      const draws = tccSample(logp, n_options, uniforms(cell.n, cell.seed));
      const got = new Array(half + 1).fill(0);
      draws.forEach(o => got[Math.abs(o)]++);
      const theirs = [].concat(cell.p);
      probs.forEach((pr, k) => {
        const se = Math.sqrt(pr * (1 - pr) / cell.n), mine = got[k] / cell.n;
        assert.ok(Math.abs(theirs[k] - pr) <= 4 * se + 1e-12, `bmm's class ${k}: ${theirs[k]} vs ${pr}`);
        assert.ok(Math.abs(mine - pr) <= 4 * se + 1e-12, `page's class ${k}: ${mine} vs ${pr}`);
        assert.ok(Math.abs(mine - theirs[k]) <= 4 * Math.SQRT2 * se + 1e-12, `page's class ${k} against bmm's: ${mine} vs ${theirs[k]}`);
      });
      // the statistics the page prints
      const e = tccStats(logp, n_options), s = tccSampleStats(draws, n_options);
      const meanAbsSd = Math.sqrt(probs.reduce((t, p, k) => t + p * (k * 360 / n_options) ** 2, 0) - e.meanAbs ** 2);
      assert.ok(Math.abs(s.meanAbs - e.meanAbs) <= 4 * meanAbsSd / Math.sqrt(cell.n), `mean |error| ${s.meanAbs} vs ${e.meanAbs}`);
      assert.ok(Math.abs(s.within - e.within) <= 4 * Math.sqrt(e.within * (1 - e.within) / cell.n) + 1e-12, `within ${s.within} vs ${e.within}`);
    });
  }
  test("tccSample puts a uniform near 0 on the first option and one near 1 on the last, and the class probabilities sum to 1", () => {
    const f = tccSimilarity("laplace", 3, 12), lp = tccLogpByDistance(2, f);
    assert.deepEqual(tccSample(lp, 12, [0, 0.9999999999]).map(o => o), [-5, 6]);
    assert.ok(Math.abs(tccClassProbs(lp).reduce((a, b) => a + b, 0) - 1) < 1e-7);
  });
}

// The closed forms the page's shape note prints (scaled to 1 at the target and 0 opposite, x in radians) against bmm's
// similarity vectors from the fixture, and the two values its example quotes.
if (fx) {
  const closed = {
    laplace: (k, x) => (Math.exp(-k * x) - Math.exp(-k * Math.PI)) / (1 - Math.exp(-k * Math.PI)),
    vonmises: (k, x) => (Math.exp(k * (Math.cos(x) - 1)) - Math.exp(-2 * k)) / (1 - Math.exp(-2 * k))
  };
  test("the closed forms in the page's shape note match bmm's tcc_similarity()", () => {
    for (const cell of cells("tcc_similarity")) {
      const { shape, kappa, n_options } = cell.args;
      if (kappa < 1e-3) continue;   // the closed form loses its digits where bmm uses expm1() (kappa 1e-9)
      const sim = [].concat(cell.similarity), got = sim.map((_, k) => closed[shape](kappa, Math.PI * k / (n_options / 2)));
      assertClose(got, sim, 1e-10, `${shape} kappa ${kappa} n ${n_options}`);
      assert.ok(Math.abs(sim[0] - 1) < 1e-12 && Math.abs(sim.at(-1)) < 1e-12);
    }
    assert.equal(tccSimilarity("laplace", 2.86)[20].toFixed(2), "0.37");
    assert.equal(tccSimilarity("vonmises", 2.86)[20].toFixed(2), "0.84");
  });
}
