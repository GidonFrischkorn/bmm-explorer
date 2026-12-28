// Port of bmm's target confusability competition model (tcc_similarity(), dtcc(), R/model_tcc.R, bmm 1.5.0).
// Every option on the wheel draws a unit-variance Gaussian memory-match signal with mean d * f(x), f the similarity
// of the option to the target at distance x, and the response is the option with the strongest signal (independent
// normal noise: d is not the d' Schurgin et al. (2020) report, which comes from their correlated-noise model).
// Log probabilities of an option, bmm's argument names, x in radians. Held to bmm by tests/parity/tcc.test.mjs.
// Noise lives in tccLogpByDistance() alone: another noise model changes that function and nothing else.
import { logPnorm } from "../lib/math.js";

const LN_SQRT_2PI = 0.918938533204672741780329736406;   // M_LN_SQRT_2PI of R's dnorm(log = TRUE)

// bmm's .gl_rule(n): Gauss-Legendre nodes (ascending) and weights on [-1, 1]. bmm gets them from Golub-Welsch; Newton
// on the Legendre polynomial returns the same rule to 1e-15, so the page needs no fixture to read.
export function glRule(n) {
  const nodes = new Array(n), weights = new Array(n);
  for (let i = 0; i < Math.ceil(n / 2); i++) {
    let x = Math.cos(Math.PI * (i + 0.75) / (n + 0.5)), dp = 1;
    for (let it = 0; it < 100; it++) {
      let p0 = 1, p1 = x;
      for (let k = 2; k <= n; k++) { const p2 = ((2 * k - 1) * x * p1 - (k - 1) * p0) / k; p0 = p1; p1 = p2; }
      dp = n * (x * p1 - p0) / (x * x - 1);
      const dx = p1 / dp;
      x -= dx;
      if (Math.abs(dx) < 1e-16) break;
    }
    // recompute at the converged x for the weight
    let p0 = 1, p1 = x;
    for (let k = 2; k <= n; k++) { const p2 = ((2 * k - 1) * x * p1 - (k - 1) * p0) / k; p0 = p1; p1 = p2; }
    dp = n * (x * p1 - p0) / (x * x - 1);
    const w = 2 / ((1 - x * x) * dp * dp);
    nodes[n - 1 - i] = x; weights[n - 1 - i] = w;
    nodes[i] = -x; weights[i] = w;
  }
  if (n % 2) nodes[(n - 1) / 2] = 0;
  return { nodes, weights };
}

// The largest d the page accepts. bmm's 120-node rule sums the class probabilities to 1 within 1e-8 at d up to 2 and
// within 5e-7 at 40 for the similarities the page offers; the error grows with d (4e-11 at d 300 for a sharp
// similarity, 3.6e-6 at 500, a probability above 1 at 1000, all zero at 1e6), and bmm's dtcc() does the same.
export const TCC_D_VALID_MAX = 40;
export const TCC_GL_NODES = 120;   // bmm's .tcc_gl_nodes
let rule120;
const tccRule = () => rule120 ??= glRule(TCC_GL_NODES);

// bmm's tcc_similarity(shape, kappa, n_options): the shape at the distances 0, 1, ..., n_options / 2 options,
// scaled to 1 at the target and 0 opposite it.
export function tccSimilarity(shape, kappa, nOptions = 360) {
  const m = nOptions / 2, by = Math.PI / m;
  return Array.from({ length: m + 1 }, (_, k) => {
    const delta = k === m ? Math.PI : k * by;
    if (shape === "laplace") return Math.exp(-kappa * delta) * Math.expm1(-kappa * (Math.PI - delta)) / Math.expm1(-kappa * Math.PI);
    const s = Math.sin(delta / 2) ** 2;
    return Math.exp(-2 * kappa * s) * Math.expm1(-2 * kappa * (1 - s)) / Math.expm1(-2 * kappa);
  });
}

// bmm's .tcc_bin(x, n_options, "radians"): the signed offset in options of the option a response error falls on,
// in (-n_options / 2, n_options / 2]; +-pi share an option, errors beyond are wrapped modulo n_options.
export function tccBin(x, nOptions = 360) {
  const half = nOptions / 2, steps = Math.floor(x * nOptions / (2 * Math.PI) + 0.5);
  const r = (half - steps) % nOptions;
  return half - (r < 0 ? r + nOptions : r);
}
// the same for a count of options (units = "bins")
export const tccBinUnits = (steps, nOptions = 360) => {
  const half = nOptions / 2, r = (half - steps) % nOptions;
  return half - (r < 0 ? r + nOptions : r);
};

// bmm's .tcc_logp(d, similarity): log P of responding one particular option at each distance 0, ..., n / 2 from the
// target. With z_i = x - d f_i, P(r) = int phi(z_r) / Phi(z_r) G(x) dx, G = prod_i Phi(z_i) shared by all options, on
// the window [lo, top + 8] of a 120-node Gauss-Legendre rule (nodes mapped as bmm does).
export function tccLogpByDistance(d, similarity) {
  const nDist = similarity.length, last = nDist - 1;
  const means = Float64Array.from(similarity, f => d * f);
  let top = -Infinity, bottom = Infinity;
  for (const m of means) { if (m > top) top = m; if (m < bottom) bottom = m; }
  const half = (top + 8 - Math.min(top - 8, (bottom + top) / 2 - 6)) / 2;
  const { nodes, weights } = tccRule(), J = nodes.length;
  // terms[i * J + j]: the log integrand of class i at node j; z and log Phi(z) are reused between the two passes
  const terms = new Float64Array(nDist * J), z = new Float64Array(nDist), lphi = new Float64Array(nDist);
  for (let j = 0; j < J; j++) {
    const x = top + 8 - half + half * nodes[j], lw = Math.log(half * weights[j]);
    let logG = 0;
    for (let i = 0; i < nDist; i++) {
      z[i] = x - means[i]; lphi[i] = logPnorm(z[i]);
      logG += (i === 0 || i === last ? 1 : 2) * lphi[i];
    }
    for (let i = 0; i < nDist; i++) terms[i * J + j] = lw + logG - LN_SQRT_2PI - 0.5 * z[i] * z[i] - lphi[i];
  }
  const out = new Array(nDist);
  for (let i = 0; i < nDist; i++) {
    let m = -Infinity;
    for (let j = 0; j < J; j++) if (terms[i * J + j] > m) m = terms[i * J + j];
    if (m === -Infinity) { out[i] = -Infinity; continue; }
    let sum = 0;
    for (let j = 0; j < J; j++) sum += Math.exp(terms[i * J + j] - m);
    out[i] = m + Math.log(sum);
  }
  return out;
}

// bmm's dtcc(x, d, similarity, n_options, log = TRUE): the log probability mass of the option each error x falls on.
// x and d may each be an array (recycled to the longer, as bmm does) or a number.
export function dtcc(x, d, similarity, nOptions = 360, log = true) {
  const xs = [].concat(x), ds = [].concat(d), n = xs.length && ds.length ? Math.max(xs.length, ds.length) : 0;
  const cache = new Map();
  const out = Array.from({ length: n }, (_, i) => {
    const dv = ds[i % ds.length];
    if (Number.isNaN(dv)) return NaN;
    if (!cache.has(dv)) cache.set(dv, tccLogpByDistance(dv, similarity));
    return cache.get(dv)[Math.abs(tccBin(xs[i % xs.length], nOptions))];
  });
  const res = log ? out : out.map(Math.exp);
  return Array.isArray(x) || Array.isArray(d) ? res : res[0];
}

// Probability of each distance class 0, ..., n / 2 from the log probabilities of one option, as the response
// distribution: a class strictly between the two ends has an option on each side of the target.
export const tccClassProbs = logp => logp.map((v, k) => Math.exp(v) * (k === 0 || k === logp.length - 1 ? 1 : 2));

// A sample of signed option offsets, one per uniform: a trial falls on the first option, in the order
// -n/2 + 1, ..., n/2, whose cumulative probability exceeds its uniform (the count-sampler pattern: bmm's rtcc() draws
// the offsets from these probabilities). A slider move shifts the boundaries under the same uniforms. The
// probabilities are renormalised, as sample(prob = ) does.
export function tccSample(logp, nOptions, us) {
  const half = nOptions / 2, cum = [];
  let total = 0;
  for (let off = -half + 1; off <= half; off++) { total += Math.exp(logp[Math.abs(off)]); cum.push(total); }
  return us.map(u => {
    const r = u * total;
    let lo = 0, hi = cum.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] > r) hi = mid; else lo = mid + 1; }
    return lo - half + 1;
  });
}

// Exact statistics of the response error under logp (degrees): mean |error| and the share within +-window degrees
// (an option counts when its centre is within the window), and the same for a sample of offsets.
export function tccStats(logp, nOptions) {
  const step = 360 / nOptions, half = nOptions / 2;
  let meanAbs = 0, within = 0;
  logp.forEach((v, k) => {
    const p = Math.exp(v) * (k === 0 || k === half ? 1 : 2);
    meanAbs += p * k * step;
    if (k * step <= 20 + 1e-9) within += p;
  });
  return { meanAbs, within };
}
export function tccSampleStats(offsets, nOptions) {
  const step = 360 / nOptions, n = offsets.length;
  return {
    meanAbs: offsets.reduce((s, o) => s + Math.abs(o) * step, 0) / n,
    within: offsets.filter(o => Math.abs(o) * step <= 20 + 1e-9).length / n
  };
}
