// Shared numerics of bmm's circular mixture models (R/helpers-circmix.R, bmm 1.5.0): capacity weights, slot averaging
// and variable precision for dmixture2p(), dmixture3p() and dimm(). Log densities, one response at a time.
//
// Variable precision integrates the von Mises components over the Fisher information J of a trial, J ~ gamma(
// shape = J(kappa) / tau, scale = tau), on bmm's own composite Simpson grid in log J: the same nodes, the same
// split into a mode scheme (gamma shape from 2) and a tail scheme (below 2), the same kappa(J) table. The names of
// the helpers follow bmm's (.circmix_*). Held to bmm by tests/parity/circmix.test.mjs.
import { LOG2PI, logSumExp } from "../lib/math.js";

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
  const logkappa = invertJ(logJ);
  return { logkappa, dlogkappa: logkappa.map(u => dlogkappaDlogJ(Math.exp(u))), logJmin, dlogJ: (logJmax - logJmin) / (n - 1) };
}
let cachedTable = null;
export const kappaTable = () => (cachedTable ??= buildKappaTable());

// kappa(J): cubic Hermite interpolation of log kappa against log J, the asymptotics outside the table.
export function circmixKappa(J, tab = kappaTable()) {
  const n = tab.logkappa.length, t = Math.log(J);
  if (t <= tab.logJmin) return Math.sqrt(2 * J) * (1 + J / 8);
  if (!(t < tab.logJmin + (n - 1) * tab.dlogJ)) return J + 0.5;
  const pos = (t - tab.logJmin) / tab.dlogJ, i = Math.floor(pos), s = pos - i, s2 = s * s, s3 = s2 * s;
  return Math.exp(
    (2 * s3 - 3 * s2 + 1) * tab.logkappa[i] + (-2 * s3 + 3 * s2) * tab.logkappa[i + 1] +
    tab.dlogJ * ((s3 - 2 * s2 + s) * tab.dlogkappa[i] + (s3 - s2) * tab.dlogkappa[i + 1])
  );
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

// log density of t = log J for J ~ gamma(shape, scale = tau), written in delta = t - log E[J]
function vpLogGamma(t, shape, tau) {
  const delta = t - Math.log(shape) - Math.log(tau);
  return gammaLogNorm(shape) - shape * (Math.expm1(delta) - delta);
}

function vpLogIntegrand(t, cosd, shape, tau, tab) {
  const kappa = circmixKappa(Math.exp(t), tab);
  return vpLogGamma(t, shape, tau) + kappa * (cosd - 1) - circmixLogI0Scaled(kappa) - LOG2PI;
}

// first and second derivative of the log integrand in t
function vpSlopes(t, cosd, shape, tau, tab) {
  const J = Math.exp(t), kappa = circmixKappa(J, tab), A = circmixA(kappa);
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

// Composite Simpson weights on the log scale: 1, 4, 2, 4, ..., 4, 1
const simpsonLog = nodes => Array.from({ length: nodes }, (_, j) => Math.log(j === 0 || j === nodes - 1 ? 1 : j % 2 ? 4 : 2));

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
  const w = simpsonLog(nodes), terms = new Array(nodes);
  for (let j = 0; j < nodes; j++) terms[j] = vpLogIntegrand(t + scale * (-12 + 18 * j / (nodes - 1)), cosd, shape, tau, tab) + w[j];
  return logSumExp(terms) + Math.log(6 * scale / (nodes - 1));
}

// Tail scheme (gamma shape below 2): the part below J0 = 1e-4 in closed form, a grid over [J0, J_hi] above.
function vpComponentTail(cosd, shape, tau, nodes, tab) {
  const J0 = 1e-4, z = J0 / tau;
  const tail = pgamma(z, shape) +
    cosd * Math.sqrt(2) * Math.sqrt(tau) * Math.exp(lgamma(shape + 0.5) - lgamma(shape)) * pgamma(z, shape + 0.5) +
    (cosd * cosd - 0.5) * shape * tau * pgamma(z, shape + 1);
  const lo = Math.log(J0);
  const hi = Math.max(Math.min(Math.log(tau) + Math.log(Math.max(shape * (1 - 1 / (9 * shape) + 8.5 / (3 * Math.sqrt(shape))) ** 3, 40)), 709), lo + 1);
  const step = (hi - lo) / (nodes - 1), w = simpsonLog(nodes), terms = new Array(nodes);
  for (let j = 0; j < nodes; j++) terms[j] = vpLogIntegrand(lo + step * j, cosd, shape, tau, tab) + w[j];
  return logSumExp([logSumExp(terms) + Math.log(step / 3), Math.log(tail) - LOG2PI]);
}

// log of the integral over J of one von Mises component with cos(y - mu) = cosd, density 1 / (2 pi) included
export const vpComponent = (cosd, shape, tau, nodes, tab) =>
  (shape < 2 ? vpComponentTail : vpComponentMode)(cosd, shape, tau, nodes, tab);

// log density of one response under variable precision: components with weights exp(logw), guessing with
// exp(logwGuess). tau = 0 is constant precision, tau = Infinity uniform memory.
export function circmixVpLd(cosd, logw, logwGuess, kappa, tau, nodes = 81, tab = kappaTable()) {
  if (Number.isNaN(tau) || Number.isNaN(kappa)) return NaN;
  if (tau === 0) return circmixLd(cosd, logw, logwGuess, kappa);
  if (tau === Infinity || vpUniform(circmixJ(kappa), tau)) kappa = Math.min(kappa, 0);
  const J = circmixJ(kappa), shape = J / tau;
  if (!(tau > 0 && !vpUniform(J, tau) && 8 * Math.sqrt(trigamma(Math.max(shape, 1))) >= 1e-6)) return circmixLd(cosd, logw, logwGuess, kappa);
  const memory = logSumExp(logw.map((w, k) => w + vpComponent(cosd[k], shape, tau, nodes, tab)));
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
export function circmixSlotAveragingLd(cosd, logw, K, setSize, kappa, tau, nodes = 81) {
  const { slots, extra } = circmixSlots(K, setSize), single = circmixJ(kappa);
  const held = slots >= 0.5;
  const high = extra > 0
    ? Math.log(extra) + circmixVpLd(cosd, logw, -Infinity, circmixKappa((slots + 1) * single), tau, nodes)
    : -Infinity;
  const low = held
    ? Math.log1p(-extra) + circmixVpLd(cosd, logw, -Infinity, circmixKappa(slots * single), tau, nodes)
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
