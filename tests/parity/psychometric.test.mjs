// The psychometric function model against bmm (develop, since 1.5.0): dpsychometric_function() on all seven sigmoids,
// the standard-axis constants, z, the inverse x_at, the threshold and slope behind psychometric_threshold(), and
// rpsychometric_function() against the probabilities it samples from.
import { test } from "node:test";
import fs from "node:fs";
import assert from "node:assert/strict";
import { loadFixtureSince, assertClose, assertCloseRel, closeError, relScale, SAMPLE_LIMIT } from "./helpers.mjs";
import {
  PSYCHOMETRIC_SIGMOIDS, zConstants, psychometricZ, xAt, psychometricLogProbs, dpsychometric, psychometricProb, lapseWH, thresholdAt,
  shapePriors, RATE_PRIOR, designLevels, bandHalf
} from "../../js/models/psychometric.js";
import { DISTS } from "../../js/models/sdt.js";
import { levelSample } from "../../js/lib/simulate.js";
import { uniforms } from "../../js/lib/random.js";

// Log densities: 1e-10 absolute up to |value| 1e3 and relative beyond (assertCloseRel, the SDT convention): the tail
// cells at z = -200 reach log P near -1e87 under Gumbel noise. Thresholds and slopes are on the natural scale and are
// held to 1e-10 relative to their size.
const TOL = 1e-10;
const fx = loadFixtureSince("psychometric");
const sim = loadFixtureSince("simulate_psychometric");
if (!fx !== !sim) throw new Error("psychometric.json and simulate_psychometric.json must come together");
const skip = fx ? false : "bmm older than 1.5.0 has no psychometric_function()";
const cells = fn => fx.cells.filter(c => c.fn === fn);
const SIGMOIDS = ["normal", "logistic", "gumbel_min", "gumbel_max", "weibull", "lognormal", "loglogistic"];
const rel = (g, r) => closeError(g, r, Math.max(1, Math.abs(r)));
const nullOf = v => (Number.isNaN(v) ? null : v);

test("the sigmoid table is bmm's, in the order of its sigmoid argument", { skip }, () => {
  assert.deepEqual(Object.keys(PSYCHOMETRIC_SIGMOIDS), SIGMOIDS);
  const sg = new Set(cells("dpsychometric_function").map(c => c.sigmoid));
  assert.deepEqual([...sg].sort(), [...SIGMOIDS].sort());
  assert.equal(PSYCHOMETRIC_SIGMOIDS.weibull.dist, "gumbel_min");
  assert.ok(PSYCHOMETRIC_SIGMOIDS.weibull.logX && PSYCHOMETRIC_SIGMOIDS.lognormal.logX && PSYCHOMETRIC_SIGMOIDS.loglogistic.logX);
  assert.ok(!PSYCHOMETRIC_SIGMOIDS.normal.logX);
});

test("the fixture covers the cells the port is held to", { skip }, () => {
  const d = cells("dpsychometric_function");
  for (const sg of SIGMOIDS) {
    const mine = d.filter(c => c.sigmoid === sg);
    for (const g of [0, 0.01, 0.25, 0.5, 0.9]) assert.ok(mine.some(c => c.args.guess === g), `${sg}: guess ${g}`);
    for (const l of [0, 0.02, 0.2, 0.5]) assert.ok(mine.some(c => c.args.lapse === l), `${sg}: lapse ${l}`);
    for (const n of [1, 10, 100, 1000]) assert.ok(mine.some(c => c.args.n_trials === n), `${sg}: n_trials ${n}`);
    for (const w of [0.01, 100]) assert.ok(mine.some(c => c.args.width === w), `${sg}: width ${w}`);
    assert.ok(mine.some(c => c.tag === "tails"), `${sg}: tail cells`);
  }
  // deep tails: log P of a response within the tails of the cdf is finite where the probability rounds to 0 or 1
  assert.ok(d.some(c => c.logd.some(v => v < -1e3 && Number.isFinite(v))), "no deep-tail cell with a finite log density");
});

for (const sg of SIGMOIDS) {
  test(`dpsychometric_function, ${sg}, log scale`, { skip }, () => {
    const mine = cells("dpsychometric_function").filter(c => c.sigmoid === sg);
    let worst = 0;
    for (const c of mine) {
      const a = c.args;
      const got = c.intensity.map((x, i) => dpsychometric(c.x[i], a.n_trials, x, a.midpoint, a.width, a.guess, a.lapse, sg));
      worst = Math.max(worst, assertCloseRel(got, c.logd, TOL, `${sg} ${c.tag} guess ${a.guess} lapse ${a.lapse} n ${a.n_trials} width ${a.width}`));
    }
    assert.ok(worst <= TOL);
  });
}

test("dpsychometric_function: a zero count contributes nothing, and the log tails stay finite or are exactly -Inf, never NaN", { skip }, () => {
  // normal at z = -1e6: log P(1) is finite (-5e11) where P(1) rounds to 0
  assert.ok(Number.isFinite(dpsychometric(1, 1, -1e6, 0, 1, 0, 0, "normal")));
  assert.equal(dpsychometric(0, 1, -1e6, 0, 1, 0, 0, "normal"), 0);
  // gumbel_max at z = -800: exp(800) overflows, log P(1) is exactly -Inf; a zero count still contributes 0
  const zspan = zConstants("gumbel_max").zspan, zmid = zConstants("gumbel_max").zmid;
  assert.equal(dpsychometric(1, 1, -800 - zmid, 0, zspan, 0, 0, "gumbel_max"), -Infinity);
  assert.equal(dpsychometric(0, 1, -800 - zmid, 0, zspan, 0, 0, "gumbel_max"), 0);
  assert.equal(dpsychometric(1, 1, -800 - zmid, 0, zspan, 0.5, 0, "gumbel_max"), Math.log(0.5));
  for (const sg of ["normal", "gumbel_min", "gumbel_max", "logistic"])
    for (const z of [-5, 30, 800]) for (const x of [0, 1])
      assert.ok(!Number.isNaN(dpsychometric(x, 1, z, 0, 1, 0, 0, sg)), `${sg} z ${z} x ${x}`);
});

test(".psychometric_z_constants()", { skip }, () => {
  for (const c of cells(".psychometric_z_constants")) {
    const k = zConstants(c.sigmoid);
    assert.ok(closeError(k.zmid, c.zmid) <= TOL, `${c.sigmoid} zmid ${k.zmid} vs ${c.zmid}`);
    assert.ok(closeError(k.zspan, c.zspan) <= TOL, `${c.sigmoid} zspan ${k.zspan} vs ${c.zspan}`);
  }
  assert.equal(cells(".psychometric_z_constants").length, 7);
});

test(".psychometric_z() and .psychometric_x_at()", { skip }, () => {
  for (const c of cells(".psychometric_z")) {
    const got = c.intensity.map(x => psychometricZ(x, c.args.midpoint, c.args.width, c.sigmoid));
    assertCloseRel(got, c.z, TOL, `z ${c.sigmoid}`);
  }
  for (const c of cells(".psychometric_x_at")) {
    c.f.forEach((f, i) => {
      const got = xAt(f, c.args.midpoint, c.args.width, c.sigmoid);
      assert.ok(rel(got, c.x[i]) <= TOL, `x_at ${c.sigmoid} f ${f}: ${got} vs ${c.x[i]}`);
    });
  }
  assert.ok(cells(".psychometric_z").length >= 21 && cells(".psychometric_x_at").length >= 14);
});

test("thresholdAt() against .psychometric_threshold_at(): threshold, slope, and null where p is not enclosed", { skip }, () => {
  let undef = 0, defined = 0;
  for (const c of cells(".psychometric_threshold_at")) {
    c.p.forEach((p, i) => {
      const got = thresholdAt(p, c.args, c.sigmoid), label = `${c.sigmoid} p ${p} ${JSON.stringify(c.args)}`;
      assert.equal(got.threshold === null, nullOf(c.threshold[i]) === null, `${label}: threshold ${got.threshold} vs ${c.threshold[i]}`);
      assert.equal(got.slope === null, Number.isNaN(c.slope[i]), `${label}: slope definedness`);
      if (got.threshold === null) { undef++; return; }
      defined++;
      assert.ok(rel(got.threshold, c.threshold[i]) <= TOL, `${label}: threshold ${got.threshold} vs ${c.threshold[i]}`);
      assert.ok(rel(got.slope, c.slope[i]) <= TOL, `${label}: slope ${got.slope} vs ${c.slope[i]}`);
    });
  }
  // the fixture holds both kinds of cell, so neither branch passes by absence
  assert.ok(undef > 100 && defined > 300, `undefined ${undef}, defined ${defined}`);
});

test("lapseWH() is bmm's lapse * (1 - guess)", () => {
  assert.ok(Math.abs(lapseWH(0.5, 0.04) - 0.02) < 1e-15);
  assert.equal(lapseWH(0, 0.2), 0.2);
  assert.ok(Math.abs(lapseWH(0.9, 0.5) - 0.05) < 1e-15);
});

test("a threshold maps back to its p: psi at thresholdAt(p) is p", { skip }, () => {
  for (const sg of SIGMOIDS) {
    const lg = PSYCHOMETRIC_SIGMOIDS[sg].logX;
    const par = { midpoint: lg ? 0.1 : 0.5, width: lg ? 1 : 0.3, guess: 0.25, lapse: 0.1 };
    for (const p of [0.3, 0.5, 0.75, 0.9]) {
      const t = thresholdAt(p, par, sg).threshold;
      assert.ok(Math.abs(psychometricProb(t, par.midpoint, par.width, par.guess, par.lapse, sg) - p) < 1e-12, `${sg} p ${p}`);
    }
  }
});

// rpsychometric_function(): bmm's sample of 1e5 trials against the exact probability it samples from, one sample against
// a fixed value (never sample against sample): within SAMPLE_LIMIT SE of sqrt(p (1 - p) / n) of the exact p; where that
// limit is below one trial, the exact p is 0 or 1 and the share has to equal it.
test("simulate_psychometric: the probabilities, and bmm's samples against them", { skip }, () => {
  assert.ok(sim.cells.length >= 20);
  for (const c of sim.cells) {
    const a = c.args, label = `${c.sigmoid} ${JSON.stringify(a)}`;
    const lp = psychometricLogProbs(a.intensity, a.midpoint, a.width, a.guess, a.lapse, c.sigmoid);
    assert.ok(closeError(lp.one, c.log_p_one, relScale(c.log_p_one)) <= TOL, `${label}: log P(1) ${lp.one} vs ${c.log_p_one}`);
    assert.ok(closeError(lp.zero, c.log_p_zero, relScale(c.log_p_zero)) <= TOL, `${label}: log P(0)`);
    const p = Math.exp(lp.one), se = Math.sqrt(p * (1 - p) / c.n);
    if (SAMPLE_LIMIT * se < 1 / c.n) assert.equal(c.p, Math.round(p), `${label}: share ${c.p}, exact ${p}`);
    else assert.ok(Math.abs(c.p - p) <= SAMPLE_LIMIT * se, `${label}: share ${c.p}, exact ${p}, ${((c.p - p) / se).toFixed(2)} SE`);
  }
});

// The page's sampler against the exact probability: one sample against a fixed value. The cell's seed gives 1e5 uniforms, the
// page's one-level sample is the share below the probability, within SAMPLE_LIMIT SE (or equal to round(p) where that limit is below
// one trial).
test("levelSample() draws shares at the exact probabilities of bmm's cells (one sample against a fixed value)", { skip }, () => {
  for (const c of sim.cells) {
    const a = c.args, p = psychometricProb(a.intensity, a.midpoint, a.width, a.guess, a.lapse, c.sigmoid), se = Math.sqrt(p * (1 - p) / c.n);
    const got = levelSample([p], uniforms(c.n, c.seed))[0];
    if (SAMPLE_LIMIT * se < 1 / c.n) assert.equal(got, Math.round(p), `${c.sigmoid}: ${got} vs ${p}`);
    else assert.ok(Math.abs(got - p) <= SAMPLE_LIMIT * se, `${c.sigmoid} ${JSON.stringify(a)}: share ${got}, exact ${p}, ${((got - p) / se).toFixed(2)} SE`);
  }
});

test("levelSample() deals the uniforms to the levels in turn, and a larger sample keeps the smaller one's trials", () => {
  const us = uniforms(7 * 160, 296), probs = [0.1, 0.3, 0.5, 0.7, 0.9, 0.2, 0.8];
  const big = levelSample(probs, us), small = levelSample(probs, us.slice(0, 7 * 40));
  assert.equal(big.length, 7);
  probs.forEach((p, k) => {
    const mine = us.filter((_, i) => i % 7 === k);
    assert.equal(big[k], mine.filter(u => u < p).length / 160);
    assert.equal(small[k], mine.slice(0, 40).filter(u => u < p).length / 40);
    assert.ok(Math.abs(big[k] - p) <= SAMPLE_LIMIT * Math.sqrt(p * (1 - p) / 160), `level ${k}: ${big[k]} vs ${p}`);
  });
});

// The slider ranges: bmm's default priors for data spanning 0 to 1 (and 0.01 to 1 on the log axis), as printed by
// default_prior(bmf(midpoint ~ 1, width ~ 1, lapse ~ 1), ...) on bmm develop for those data.
test("shapePriors() reproduces bmm's default priors for the page's intensity ranges", () => {
  assert.deepEqual(shapePriors([0, 1], false), { midpoint: [0.5, 0.5], width: [-0.693, 1] });
  assert.deepEqual(shapePriors([0.01, 1], true), { midpoint: [-2.3, 2.3], width: [0.834, 1] });
  assert.deepEqual(RATE_PRIOR, [-3, 1.3]);
});

test("the constant-stimuli design: seven levels over the range, evenly or in log steps, and the +-2 SD band", () => {
  const lin = designLevels([0, 1], false), log = designLevels([0.01, 1], true);
  assert.equal(lin.length, 7);
  assert.ok(Math.abs(lin[3] - 0.5) < 1e-15 && lin[0] === 0 && lin[6] === 1);
  assert.ok(Math.abs(log[0] - 0.01) < 1e-15 && Math.abs(log[3] - 0.1) < 1e-15 && Math.abs(log[6] - 1) < 1e-15);
  assert.ok(Math.abs(bandHalf(0.5, 100) - 0.1) < 1e-15);
  assert.equal(bandHalf(0, 40), 0);
  assert.equal(bandHalf(1, 40), 0);
});

// The table of z_mid and z_span on the page is the one the port uses: every row of models/psychometric_function.qmd, four
// decimals, against zConstants() (which parity-tests against bmm's .psychometric_z_constants()), and the way each sigmoid
// reads the intensity.
test("the page's table of z_mid and z_span equals the port's constants", () => {
  const qmd = fs.readFileSync(new URL("../../models/psychometric_function.qmd", import.meta.url), "utf8");
  for (const sg of SIGMOIDS) {
    const row = qmd.split("\n").find(l => l.startsWith(`| \`${sg}\` |`));
    assert.ok(row, `no table row for ${sg}`);
    const cells = row.split("|").map(c => c.trim()).filter(Boolean);
    const [zmid, zspan] = cells.slice(-2).map(c => +c.replace("−", "-"));
    const k = zConstants(sg);
    assert.ok(Math.abs(zmid - k.zmid) < 5e-5, `${sg} z_mid ${zmid} vs ${k.zmid}`);
    assert.ok(Math.abs(zspan - k.zspan) < 5e-5, `${sg} z_span ${zspan} vs ${k.zspan}`);
    assert.equal(/log x/.test(cells[2]), PSYCHOMETRIC_SIGMOIDS[sg].logX, `${sg}: axis column`);
  }
  // the worked example in the text: normal, midpoint 0.5, width 0.5, intensity 0.75
  assert.ok(Math.abs(psychometricZ(0.75, 0.5, 0.5, "normal") - 1.645) < 1e-3);
  assert.ok(Math.abs(Math.exp(DISTS.normal.lcdf(psychometricZ(0.75, 0.5, 0.5, "normal"))) - 0.95) < 1e-4);
  // the closed forms named under the table
  assert.ok(Math.abs(zConstants("logistic").zspan - 2 * Math.log(19)) < 1e-12);
  assert.ok(Math.abs(zConstants("gumbel_min").zmid - Math.log(Math.log(2))) < 1e-12);
  assert.ok(Math.abs(zConstants("gumbel_max").zmid + Math.log(Math.log(2))) < 1e-12);
  assert.ok(Math.abs(zConstants("gumbel_min").zspan - (Math.log(-Math.log(0.05)) - Math.log(-Math.log(0.95)))) < 1e-12);
});
