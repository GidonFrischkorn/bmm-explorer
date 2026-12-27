// Shared numerics of bmm's circular mixture models (R/helpers-circmix.R, bmm 1.5.0): capacity weights, slot averaging
// and variable precision for dmixture2p(), dmixture3p() and dimm(). Log densities, one response at a time.
//
// Variable precision integrates the von Mises components over the Fisher information J of a trial, J ~ gamma(
// shape = J(kappa) / tau, scale = tau), on bmm's own composite Simpson grid in log J: the same nodes, the same
// split into a mode scheme (gamma shape from 2) and a tail scheme (below 2), the same kappa(J) table. The names of
// the helpers follow bmm's (.circmix_*). Held to bmm by tests/parity/circmix.test.mjs.
import { LOG2PI, logSumExp, integrateExp } from "../lib/math.js";

// ---- special functions --------------------------------------------------------------------------------------------

// Stirling's series for log Gamma(z), z >= 15 (the first omitted term is 2e-14 there).
const stirling = z => {
  const u = 1 / (z * z);
  return (z - 0.5) * Math.log(z) - z + 0.5 * LOG2PI +
    (1 / 12 - u * (1 / 360 - u * (1 / 1260 - u * (1 / 1680 - u / 1188)))) / z;
};
// log Gamma(x), x > 0, by recurrence up to 15 and Stirling's series above.
export function lgamma(x) {
  if (x >= 15) return stirling(x);
  let shift = 0, z = x;
  while (z < 15) { shift += Math.log(z); z += 1; }
  return stirling(z) - shift;
}

// trigamma(x), x >= 1: recurrence up to 10, then the asymptotic series.
export function trigamma(x) {
  let s = 0;
  while (x < 10) { s += 1 / (x * x); x += 1; }
  const u = 1 / (x * x);
  return s + 1 / x + u / 2 + u / x * (1 / 6 - u * (1 / 30 - u * (1 / 42 - u * (1 / 30 - u * (5 / 66 - u * (691 / 2730 - u * 7 / 6))))));
}

// P(a, x), the regularised lower incomplete gamma function (R's pgamma(x, a)): series below a + 1, Lentz's
// continued fraction for the upper tail above.
export function pgamma(x, a) {
  if (x <= 0) return 0;
  if (x === Infinity) return 1;
  const lead = a * Math.log(x) - x;
  if (x < a + 1) {
    let term = 1, sum = 1;
    for (let n = 1; n < 10000; n++) {
      term *= x / (a + n);
      sum += term;
      if (term < sum * 1e-17) break;
    }
    return Math.exp(lead - lgamma(a + 1)) * sum;
  }
  const tiny = 1e-300;
  let b = x + 1 - a, c = 1 / tiny, d = 1 / b, h = d;
  for (let i = 1; i < 10000; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b; if (Math.abs(d) < tiny) d = tiny;
    c = b + an / c; if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-16) break;
  }
  return 1 - Math.exp(lead - lgamma(a)) * h;
}

// besselI(kappa, nu, expon.scaled = TRUE) for nu 0 and 1: the power series below 25, Hankel's asymptotic series above.
function besselScaled(nu, k) {
  if (k < 25) {
    let term = nu === 0 ? 1 : k / 2, sum = term;
    const q = k * k / 4;
    for (let j = 1; j < 1000; j++) {
      term *= q / (j * (j + nu));
      sum += term;
      if (term < sum * 1e-17) break;
    }
    return sum * Math.exp(-k);
  }
  const mu = 4 * nu * nu;
  let term = 1, sum = 1;
  for (let m = 1; m < 60; m++) {
    const next = -term * (mu - (2 * m - 1) ** 2) / (m * 8 * k);
    if (Math.abs(next) >= Math.abs(term)) break;
    term = next;
    sum += term;
    if (Math.abs(term) < 1e-17 * Math.abs(sum)) break;
  }
  return sum / Math.sqrt(2 * Math.PI * k);
}

// ---- Fisher information of a von Mises and its inverse --------------------------------------------------------------

// the series of 1 - A in 1 / kappa
const oneMinusASeries = k => { const u = 1 / k; return u * (1 / 2 + u * (1 / 8 + u * (1 / 8 + u * (25 / 128 + u * 13 / 32)))); };

// I1(kappa) / I0(kappa)
export function circmixA(k) {
  if (k > 1e3) return 1 - oneMinusASeries(k);
  return besselScaled(1, k) / besselScaled(0, k);
}

// log(I0(kappa) e^-kappa), with the three-term series from kappa 2000 on, as bmm
export function circmixLogI0Scaled(k) {
  if (k >= 2000) return -0.5 * (LOG2PI + Math.log(k)) + Math.log1p(1 / (8 * k) + 9 / (128 * k * k) + 225 / (3072 * k ** 3));
  return Math.log(besselScaled(0, k));
}

// log(I0(kappa) e^-kappa) for the integrand nodes, by cubic Hermite interpolation of the exact function on a table of
// 20001 nodes from 0 to 100 (spacing 0.005, where the interpolation error is below 2e-12), exact above. The integrand
// evaluates it at 81 nodes for every component of every response, which the series cannot afford at the redraw budget.
const I0_H = 0.005, I0_N = 20001;
let i0Table = null;
// the Hermite cubic of each interval as a polynomial in s = (k - k_i) / h: coefficients c0 to c3 in one array
function buildI0Table() {
  const c = new Float64Array(4 * (I0_N - 1));
  let f0 = circmixLogI0Scaled(0), d0 = 0;
  for (let i = 0; i < I0_N - 1; i++) {
    const k1 = (i + 1) * I0_H, f1 = circmixLogI0Scaled(k1), d1 = circmixA(k1) - 1, m0 = I0_H * d0, m1 = I0_H * d1;
    c[4 * i] = f0; c[4 * i + 1] = m0; c[4 * i + 2] = -3 * f0 + 3 * f1 - 2 * m0 - m1; c[4 * i + 3] = 2 * f0 - 2 * f1 + m0 + m1;
    f0 = f1; d0 = d1;
  }
  return c;
}
function logI0Fast(k) {
  if (k >= (I0_N - 1) * I0_H) return circmixLogI0Scaled(k);
  i0Table ??= buildI0Table();
  const pos = k / I0_H, i = Math.floor(pos), s = pos - i, j = 4 * i;
  return i0Table[j] + s * (i0Table[j + 1] + s * (i0Table[j + 2] + s * i0Table[j + 3]));
}

// Fisher information of a von Mises about its location
export const circmixJ = k => k * circmixA(k);
const dlogkappaDlogJ = k => { const a = circmixA(k); return a / (k * (1 - a * a)); };

// Newton on log kappa, the step clamped to 1, all elements together until the largest step is below tol (bmm's loop).
function invertJ(logJ, tol = 1e-13, maxit = 40) {
  const n = logJ.length, u = new Array(n), step = new Array(n);
  for (let i = 0; i < n; i++) { const J = Math.exp(logJ[i]); u[i] = J > 2 ? Math.log(J + 0.5) : 0.5 * Math.log(2 * J); }
  for (let it = 0; it < maxit; it++) {
    let worst = 0;
    for (let i = 0; i < n; i++) {
      const k = Math.exp(u[i]);
      step[i] = (Math.log(circmixJ(k)) - logJ[i]) * dlogkappaDlogJ(k);
      u[i] -= Math.max(Math.min(step[i], 1), -1);
      worst = Math.max(worst, Math.abs(step[i]));
    }
    if (worst < tol) break;
  }
  return u;
}

// bmm's table of log kappa against log J: 2001 points from log(1e-5) to log(1e5), with the slopes the Hermite
// interpolation needs. Built on first use (a few ms).
export function buildKappaTable(n = 2001, logJmin = Math.log(1e-5), logJmax = Math.log(1e5)) {
  const logJ = Array.from({ length: n }, (_, i) => logJmin + (logJmax - logJmin) * i / (n - 1));
  const logkappa = invertJ(logJ), dlogkappa = logkappa.map(u => dlogkappaDlogJ(Math.exp(u))), dlogJ = (logJmax - logJmin) / (n - 1);
  // the Hermite cubic of each interval as a polynomial in s, for the redraw's inner loop
  const coef = new Float64Array(4 * (n - 1));
  for (let i = 0; i < n - 1; i++) {
    const y0 = logkappa[i], y1 = logkappa[i + 1], m0 = dlogJ * dlogkappa[i], m1 = dlogJ * dlogkappa[i + 1];
    coef[4 * i] = y0; coef[4 * i + 1] = m0; coef[4 * i + 2] = -3 * y0 + 3 * y1 - 2 * m0 - m1; coef[4 * i + 3] = 2 * y0 - 2 * y1 + m0 + m1;
  }
  return { logkappa, dlogkappa, coef, logJmin, dlogJ };
}
let cachedTable = null;
export const kappaTable = () => (cachedTable ??= buildKappaTable());

// kappa(J): cubic Hermite interpolation of log kappa against log J, the asymptotics outside the table.
export const circmixKappa = (J, tab = kappaTable()) => kappaOfLog(Math.log(J), J, tab);
// the same from t = log J, with J = exp(t) computed only where the asymptotics need it
function kappaOfLog(t, J, tab) {
  const n = tab.logkappa.length;
  if (t <= tab.logJmin) { J ??= Math.exp(t); return Math.sqrt(2 * J) * (1 + J / 8); }
  if (!(t < tab.logJmin + (n - 1) * tab.dlogJ)) return (J ?? Math.exp(t)) + 0.5;
  const pos = (t - tab.logJmin) / tab.dlogJ, i = Math.floor(pos), s = pos - i, c = tab.coef, j = 4 * i;
  return Math.exp(c[j] + s * (c[j + 1] + s * (c[j + 2] + s * c[j + 3])));
}

// ---- constant precision ---------------------------------------------------------------------------------------------

// log density of one response: cosd and logw hold cos(y - mu_k) and the log weight of each memory component.
export function circmixLd(cosd, logw, logwGuess, kappa) {
  const memory = logSumExp(logw.map((w, k) => w + kappa * (cosd[k] - 1))) - circmixLogI0Scaled(kappa);
  return logSumExp([memory, logwGuess]) - LOG2PI;
}

// ---- variable precision ---------------------------------------------------------------------------------------------

// Memory is uniform to double precision once J(kappa) / sqrt(tau) < 1e-17.
const vpUniform = (J, tau) => J < 1e-17 * Math.sqrt(tau);

// shape log(shape) - shape - lgamma(shape); from shape 10 on, 0.5 log(shape / (2 pi)) minus Stirling's series
function gammaLogNorm(shape) {
  if (shape < 10) return shape * Math.log(shape) - shape - lgamma(shape);
  const u = 1 / shape, u2 = u * u;
  return 0.5 * (Math.log(shape) - LOG2PI) - u * (1 / 12 - u2 * (1 / 360 - u2 * (1 / 1260 - u2 * (1 / 1680 - u2 / 1188))));
}

// g holds what depends on the gamma only: shape, tau, log(shape tau) and the normaliser of its log density
const gammaTerms = (shape, tau) => ({ shape, tau, logMean: Math.log(shape) + Math.log(tau), norm: gammaLogNorm(shape) });
function vpLogIntegrand(t, cosd, g, tab) {
  const kappa = kappaOfLog(t, undefined, tab);
  const delta = t - g.logMean;
  return g.norm - g.shape * (Math.expm1(delta) - delta) + kappa * (cosd - 1) - logI0Fast(kappa) - LOG2PI;
}

// first and second derivative of the log integrand in t
function vpSlopes(t, cosd, shape, tau, tab) {
  const J = Math.exp(t), kappa = circmixKappa(J, tab), A = J / kappa;
  let oneMinus = 1 - A, curvature = (1 - A / kappa - A * A) / (oneMinus * oneMinus);
  if (kappa > 1e3) {
    const u = 1 / kappa;
    oneMinus = oneMinusASeries(kappa);
    curvature = (1 / 2 + u * (1 / 4 + u * (3 / 8 + u * (25 / 32 + u * 65 / 32)))) / (kappa * oneMinus) ** 2;
  }
  const drift = ((cosd - 1) + oneMinus) * A / (oneMinus * (1 + A));
  return {
    d1: shape - J / tau + drift,
    d2: -J / tau - curvature * (A / (1 + A)) ** 2 + drift * curvature * (1 + A * A) / (1 + A) ** 2
  };
}

// log of the sum of exp(terms), a loop in place of math.js's spread and reduce (the integrals' inner step)
function lseLoop(v) {
  let m = -Infinity;
  for (let i = 0; i < v.length; i++) if (v[i] > m) m = v[i];
  if (m === -Infinity) return -Infinity;
  let sum = 0;
  for (let i = 0; i < v.length; i++) sum += Math.exp(v[i] - m);
  return m + Math.log(sum);
}

// Composite Simpson weights on the log scale: 1, 4, 2, 4, ..., 4, 1
const simpsonCache = new Map();
const simpsonLog = nodes => {
  if (!simpsonCache.has(nodes)) simpsonCache.set(nodes, Array.from({ length: nodes }, (_, j) => Math.log(j === 0 || j === nodes - 1 ? 1 : j % 2 ? 4 : 2)));
  return simpsonCache.get(nodes);
};


// Mode scheme (gamma shape from 2): a grid of -12 to +6 curvature scales around the mode of the integrand.
function vpComponentMode(cosd, shape, tau, nodes, tab) {
  let t = Math.log((shape + 0.5) / (1 / tau + (1 - cosd)));
  for (let i = 0; i < 4; i++) {
    const { d1, d2 } = vpSlopes(t, cosd, shape, tau, tab);
    const step = d2 < 0 ? -d1 / d2 : d1 > 0 ? 1 : -1;
    t += Math.min(Math.max(step, -1), 1);
  }
  const { d2 } = vpSlopes(t, cosd, shape, tau, tab);
  const scale = Math.max(1 / Math.sqrt(d2 < 0 ? -d2 : Infinity), Math.sqrt(trigamma(shape)));
  const w = simpsonLog(nodes), terms = new Float64Array(nodes), g = gammaTerms(shape, tau);
  for (let j = 0; j < nodes; j++) terms[j] = vpLogIntegrand(t + scale * (-12 + 18 * j / (nodes - 1)), cosd, g, tab) + w[j];
  return lseLoop(terms) + Math.log(6 * scale / (nodes - 1));
}

// Tail scheme (gamma shape below 2): the part below J0 = 1e-4 in closed form, a grid over [J0, J_hi] above.
function vpComponentTail(cosd, shape, tau, nodes, tab) {
  const J0 = 1e-4, z = J0 / tau;
  const tail = pgamma(z, shape) +
    cosd * Math.sqrt(2) * Math.sqrt(tau) * Math.exp(lgamma(shape + 0.5) - lgamma(shape)) * pgamma(z, shape + 0.5) +
    (cosd * cosd - 0.5) * shape * tau * pgamma(z, shape + 1);
  const lo = Math.log(J0);
  const hi = Math.max(Math.min(Math.log(tau) + Math.log(Math.max(shape * (1 - 1 / (9 * shape) + 8.5 / (3 * Math.sqrt(shape))) ** 3, 40)), 709), lo + 1);
  const step = (hi - lo) / (nodes - 1), w = simpsonLog(nodes), terms = new Float64Array(nodes), g = gammaTerms(shape, tau);
  for (let j = 0; j < nodes; j++) terms[j] = vpLogIntegrand(lo + step * j, cosd, g, tab) + w[j];
  return logSumExp([lseLoop(terms) + Math.log(step / 3), Math.log(tail) - LOG2PI]);
}

// The integral of one component depends on the response only through cos(y - mu), so the pages tabulate it once for each
// (shape, tau) at the Chebyshev points of [-1, 1] and interpolate (barycentric), which costs the same for any number
// of components and points. Held to the direct integral by tests/lib/interpolated-logd.test.mjs.
const CHEB_N = 40, chebC = Array.from({ length: CHEB_N + 1 }, (_, j) => Math.cos(Math.PI * j / CHEB_N));
const chebW = chebC.map((_, j) => (j % 2 ? -1 : 1) * (j === 0 || j === CHEB_N ? 0.5 : 1));
// Beyond tau 30 (the sliders end at 20) the component is no longer smooth in cos(y - mu) near 1, and the direct integral is used.
const TABLE_MAX_TAU = 30;
const tables = new Map();
export function vpTable(shape, tau, nodes, tab = kappaTable()) {
  const key = `${shape}|${tau}|${nodes}`;
  let f = tables.get(key);
  if (!f) {
    const vals = chebC.map(c => vpComponent(c, shape, tau, nodes, tab));
    f = c => {
      let num = 0, den = 0;
      for (let j = 0; j <= CHEB_N; j++) {
        const d = c - chebC[j];
        if (d === 0) return vals[j];
        const t = chebW[j] / d;
        num += t * vals[j];
        den += t;
      }
      return num / den;
    };
    if (tables.size >= 64) tables.clear();
    tables.set(key, f);
  }
  return f;
}

// log of the integral over J of one von Mises component with cos(y - mu) = cosd, density 1 / (2 pi) included
export const vpComponent = (cosd, shape, tau, nodes, tab) =>
  (shape < 2 ? vpComponentTail : vpComponentMode)(cosd, shape, tau, nodes, tab);

// log density of one response under variable precision: components with weights exp(logw), guessing with
// exp(logwGuess). tau = 0 is constant precision, tau = Infinity uniform memory.
export function circmixVpLd(cosd, logw, logwGuess, kappa, tau, nodes = 81, tab = kappaTable(), fast = false) {
  if (Number.isNaN(tau) || Number.isNaN(kappa)) return NaN;
  if (tau === 0) return circmixLd(cosd, logw, logwGuess, kappa);
  if (tau === Infinity || vpUniform(circmixJ(kappa), tau)) kappa = Math.min(kappa, 0);
  const J = circmixJ(kappa), shape = J / tau;
  if (!(tau > 0 && !vpUniform(J, tau) && 8 * Math.sqrt(trigamma(Math.max(shape, 1))) >= 1e-6)) return circmixLd(cosd, logw, logwGuess, kappa);
  const component = fast && tau <= TABLE_MAX_TAU ? vpTable(shape, tau, nodes, tab) : c => vpComponent(c, shape, tau, nodes, tab);
  const memory = logSumExp(logw.map((w, k) => w + component(cosd[k])));
  return logSumExp([memory, logwGuess - LOG2PI]);
}

// ---- capacity versions ----------------------------------------------------------------------------------------------

// An item receives floor(K / set_size) slots with probability 1 - extra and one more with probability extra.
export function circmixSlots(K, setSize) {
  const q = K / setSize, slots = Math.floor(q);
  return { slots, extra: q - slots };
}

// Slot averaging (Zhang & Luck, 2008): the reported item holds floor(K / set_size) or one more slot, and averaging
// adds Fisher information, J_j = j J(kappa). logw holds the item weights given that the item is held; an item with no
// slot is guessed. Under variable precision the sum of j gamma draws is gamma(j J(kappa) / tau, tau), so kappa_j
// goes in with the same tau.
export function circmixSlotAveragingLd(cosd, logw, K, setSize, kappa, tau, nodes = 81, fast = false) {
  const { slots, extra } = circmixSlots(K, setSize), single = circmixJ(kappa);
  const held = slots >= 0.5;
  const high = extra > 0
    ? Math.log(extra) + circmixVpLd(cosd, logw, -Infinity, circmixKappa((slots + 1) * single), tau, nodes, undefined, fast)
    : -Infinity;
  const low = held
    ? Math.log1p(-extra) + circmixVpLd(cosd, logw, -Infinity, circmixKappa(slots * single), tau, nodes, undefined, fast)
    : Math.log1p(-extra) - LOG2PI;
  return logSumExp([low, high]);
}

// ---- weights of the models --------------------------------------------------------------------------------------------

// mixture3p, simple: p_mem for the target, p_nt shared equally by the set_size - 1 non-targets
export function mixture3pMarginalWeights(pMem, pNt, setSize) {
  const logw = [Math.log(pMem)];
  for (let i = 1; i < setSize; i++) logw.push(Math.log(pNt) - Math.log(setSize - 1));
  return { logw, logwGuess: Math.log1p(-pMem - pNt) };
}
// which stored item is reported: the target with ptarget, each non-target with an equal share of the rest
export function mixture3pSwapWeights(pTarget, setSize) {
  if (setSize === 1) return [0];
  const logw = [Math.log(pTarget)];
  for (let i = 1; i < setSize; i++) logw.push(Math.log1p(-pTarget) - Math.log(setSize - 1));
  return logw;
}
// mixture3p, slot: p_mem = min(1, K / set_size) says how often a response comes from memory, ptarget which item
export function mixture3pNestedWeights(pMem, pTarget, setSize) {
  return { logw: mixture3pSwapWeights(pTarget, setSize).map(w => Math.log(pMem) + w), logwGuess: Math.log1p(-pMem) };
}

const logSum2 = (x, y) => Math.max(x, y) + Math.log1p(Math.exp(-Math.abs(x - y)));
// dimm(): activation of every item against the background b on the log scale
export function immLogWeights({ dist, c, a, b, s }) {
  const logw = dist.map(d => logSum2(Math.log(c) - s * d, Math.log(a)));
  const total = logSumExp([...logw, Math.log(b)]);
  return { logw: logw.map(w => w - total), logwGuess: Math.log(b) - total };
}

// ---- redraw budget -------------------------------------------------------------------------------------------------
// A response under variable precision costs about 2 us per component and node set, which a page's 361 points and
// 4097 simulation points would spend several times over. The pages therefore evaluate every stride-th point and fill
// the rest by cubic Lagrange interpolation of the log density, which is smooth where the density is not (a von Mises
// log density is a cosine). Held to the exact density by tests/lib/interpolated-logd.test.mjs.
const lagrange4 = (t, a, b, c, d) =>
  -t * (t - 1) * (t - 2) / 6 * a + (t + 1) * (t - 1) * (t - 2) / 2 * b - (t + 1) * t * (t - 2) / 2 * c + (t + 1) * t * (t - 1) / 6 * d;
export function interpolatedLogd(logd, stride, nodes) {
  return xs => {
    const n = xs.length - 1;
    if (stride <= 1 || n % stride !== 0) return logd(xs);
    const m = n / stride, coarse = logd(xs.filter((_, i) => i % stride === 0), nodes), out = new Array(xs.length);
    for (let k = 0; k < m; k++) {
      const c0 = coarse[(k - 1 + m) % m], c1 = coarse[k], c2 = coarse[k + 1], c3 = coarse[(k + 2) % m];
      const smooth = [c0, c1, c2, c3].every(Number.isFinite);
      for (let j = 0; j < stride; j++) out[k * stride + j] = j === 0 ? c1 : smooth ? lagrange4(j / stride, c0, c1, c2, c3) : c1 + (c2 - c1) * j / stride;
    }
    out[n] = coarse[m];
    return out;
  };
}
// The pages' two grids, both periodic on [-pi, pi]; other point sets, such as the window of the share within +-20 degrees, are exact.
// The plot's 361 points are all evaluated. The simulation grid, which only draws samples, takes every 32nd point, or
// every 16th or 8th where the peak is narrow: the grid step times the stride may not exceed 0.2 of the peak's SD, the SD
// being 1 / sqrt(kappa) in radians with kappa the largest precision of any slot count. Where even the finest stride is
// too coarse (kappa above about 1e5 per slot) the grid is evaluated at every point. Measured against the 81-node density over a dense
// grid of the slider ranges (kappa 0.37 to 148, tau 0.05 to 20, every version, K 0.61 to 12.2, set size 1 to 8;
// tests/lib/interpolated-logd.test.mjs): the plot is within 6.4e-7 of the peak, the simulation grid within 2.1e-4.
const STRIDES = { 361: [1], 4097: [32, 16, 8, 4, 2, 1] }, STEP_PER_SD = { 361: 0.5, 4097: 0.2 };
export function plotStride(length, kappaMax = 0) {
  const ladder = STRIDES[length];
  if (!ladder) return 1;
  const step = 360 / (length - 1), sd = 180 / Math.PI / Math.sqrt(Math.max(kappaMax, 1e-9));
  return ladder.find(s => step * s <= STEP_PER_SD[length] * sd) ?? ladder.at(-1);
}
export const fastLogd = (logd, kappaMax = 0) => xs => {
  const stride = plotStride(xs.length, kappaMax);
  return STRIDES[xs.length] ? interpolatedLogd(logd, stride, PAGE_NODES)(xs) : logd(xs);
};

// The largest precision a component can have: kappa, or under slot_averaging that of the most slots an item can hold.
export function circmixKappaMax(version, kappa, K, setSize) {
  if (version !== "slot_averaging") return kappa;
  const { slots, extra } = circmixSlots(K, setSize), most = Math.max(1, slots + (extra > 0 ? 1 : 0));
  return circmixKappa(most * circmixJ(kappa));
}

// Simpson intervals for the share within +-window of a narrow-peaked density: a step of a quarter of the narrowest
// peak's SD, at least `least`, at most 2000.
export const withinIntervals = (kappaMax, window, least = 20) => {
  const sd = 1 / Math.sqrt(Math.max(kappaMax, 1e-9));
  return Math.min(2000, Math.max(least, 2 * Math.ceil(window / (sd / 4))));
};
// The share of responses within +-window: logd takes the points (and the nodes of the page's integration).
// Beyond tau 30 the integrand over precision has a heavy tail of narrow peaks, and at least 160 intervals are taken.
export const circmixWithin = (logd, window, kappaMax, least = 20, tau = 0) =>
  integrateExp(logd, -window, window, withinIntervals(kappaMax, window, tau > TABLE_MAX_TAU ? Math.max(least, 160) : least));

// The pages integrate over J on bmm's default 81 nodes, like the printed calls; what differs from them is the tabulation of
// each component (above) and the interpolation of the simulation grid.
export const PAGE_NODES = 81;

// A density that is even in x (the target alone, centred on 0) needs only |x|.
export const symmetricLogd = logd => (xs, nodes) => {
  const key = x => Math.abs(x).toFixed(10), slot = new Map(), u = [];
  for (const x of xs) if (!slot.has(key(x))) { slot.set(key(x), u.length); u.push(Math.abs(x)); }
  const v = logd(u, nodes);
  return xs.map(x => v[slot.get(key(x))]);
};

// Builds the tables the first variable-precision redraw would otherwise build (the kappa table, the Bessel table, the
// Simpson weights) and runs the integrand once so that it is compiled. Pages call it when the browser is idle.
export function warmCircmix() {
  kappaTable();
  logI0Fast(1);
  for (const n of [81, PAGE_NODES]) simpsonLog(n);
  // a few hundred integrals of both schemes (mode and tail), so that the engine has compiled them before a redraw needs them
  const lw = [Math.log(0.5), Math.log(0.3)], lg = Math.log(0.2);
  for (const tau of [0.1, 0.5, 2, 10]) for (const kappa of [1, 6, 40]) for (let i = 0; i <= 12; i++) {
    const c = Math.cos(Math.PI * i / 12);
    circmixVpLd([c, -c], lw, lg, kappa, tau, PAGE_NODES);
    circmixVpLd([c, -c], lw, lg, kappa, tau, PAGE_NODES, undefined, true);
    if (i % 4 === 0) circmixSlotAveragingLd([c, -c], [0, 0], 2.5, 4, kappa, tau, PAGE_NODES, true);
  }
}
