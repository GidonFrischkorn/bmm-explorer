// Ports of bmm's circular densities (R/distributions.R): dmixture2p, dmixture3p, dimm, dsdm, and the
// conversion of the SDM's c between its parametrizations (R/helpers-parameters.R).
// Log densities, bmm's argument names, x in radians. Held to bmm by tests/parity/circular.test.mjs.
import { LOG2PI, dvonmises, logSumExp, mapX, logI0 } from "../lib/math.js";
import {
  circmixVpLd, circmixSlotAveragingLd, mixture3pMarginalWeights, mixture3pNestedWeights, mixture3pSwapWeights, immLogWeights
} from "./circmix.js";

const LOG_UNIF = -LOG2PI;   // dunif(x, -pi, pi, log = TRUE)

// Since bmm 1.5.0: tau (variable precision; 0 is constant precision), version = "simple" | "slot" | "slot_averaging"
// with K and set_size, vp_nodes, vp_fast (the pages' tabulated components, circmix.js). With the defaults this is the constant-precision density of bmm 1.4.
export function dmixture2p(x, { mu = 0, kappa = 5, p_mem = 0.6, tau = 0, K = 3, set_size, version = "simple", vp_nodes = 81, vp_fast = false } = {}) {
  if (version !== "simple" || tau !== 0) {
    return mapX(x, xi => {
      const cosd = [Math.cos(xi - mu)];
      if (version === "slot_averaging") return circmixSlotAveragingLd(cosd, [0], K, set_size, kappa, tau, vp_nodes, vp_fast);
      const pm = version === "slot" ? Math.min(1, K / set_size) : p_mem;
      return circmixVpLd(cosd, [Math.log(pm)], Math.log1p(-pm), kappa, tau, vp_nodes, undefined, vp_fast);
    });
  }
  return mapX(x, xi => logSumExp([Math.log(p_mem) + dvonmises(xi, mu, kappa), Math.log(1 - p_mem) + LOG_UNIF]));
}

// mu[0] is the target, mu[1..] the non-targets, which share p_nt equally (bmm: p_nt / (length(mu) - 1)).
// Since bmm 1.5.0: tau, version, K, ptarget (the capacity versions read the set size from the length of mu and
// ignore p_mem and p_nt), vp_nodes.
export function dmixture3p(x, { mu = [0, 2, -1.5], kappa = 5, p_mem = 0.6, p_nt = 0.2, tau = 0, K = 3, ptarget = 0.75, version = "simple", vp_nodes = 81, vp_fast = false } = {}) {
  mu = [].concat(mu);
  if (version !== "simple" || tau !== 0) {
    const setSize = mu.length;
    return mapX(x, xi => {
      const cosd = mu.map(m => Math.cos(xi - m));
      if (version === "slot_averaging") return circmixSlotAveragingLd(cosd, mixture3pSwapWeights(ptarget, setSize), K, setSize, kappa, tau, vp_nodes, vp_fast);
      const w = version === "slot" ? mixture3pNestedWeights(Math.min(1, K / setSize), ptarget, setSize) : mixture3pMarginalWeights(p_mem, p_nt, setSize);
      return circmixVpLd(cosd, w.logw, w.logwGuess, kappa, tau, vp_nodes, undefined, vp_fast);
    });
  }
  const nNt = mu.length - 1;
  const logPnt = Math.log(p_nt / nNt);
  return mapX(x, xi => logSumExp([
    Math.log(p_mem) + dvonmises(xi, mu[0], kappa),
    ...mu.slice(1).map(m => logPnt + dvonmises(xi, m, kappa)),
    Math.log(1 - p_mem - p_nt) + LOG_UNIF
  ]));
}

// Activation weights as in dimm(): c * exp(-s * dist) + a per item, b for the background.
export function immWeights({ dist, c, a, b, s }) {
  const w = dist.map(d => c * Math.exp(-s * d) + a).concat([b]);
  const total = w.reduce((p, q) => p + q, 0);
  return w.map(v => v / total);
}

// mu and dist may be scalars, as in bmm (set size 1).
// Since bmm 1.5.0: tau (variable precision) and vp_nodes.
export function dimm(x, { mu = [0, 2, -1.5], dist = [0, 0.5, 2], c = 5, a = 2, b = 1, s = 2, kappa = 5, tau = 0, vp_nodes = 81, vp_fast = false } = {}) {
  mu = [].concat(mu); dist = [].concat(dist);
  if (tau !== 0) {
    const w = immLogWeights({ dist, c, a, b, s });
    return mapX(x, xi => circmixVpLd(mu.map(m => Math.cos(xi - m)), w.logw, w.logwGuess, kappa, tau, vp_nodes, undefined, vp_fast));
  }
  const p = immWeights({ dist, c, a, b, s });
  const logP = p.map(Math.log);
  return mapX(x, xi => logSumExp([
    ...mu.map((m, i) => logP[i] + dvonmises(xi, m, kappa)),
    logP[mu.length] + LOG_UNIF
  ]));
}

// SDM numerator on the log scale, bmm's two parametrisations (.dsdm_numer_sqrtexp, .dsdm_numer_bessel).
export function sdmLogNumer(x, mu, c, kappa, parametrization = "sqrtexp") {
  const shape = Math.exp(kappa * (Math.cos(x - mu) - 1));
  if (parametrization === "bessel") return c * shape / (2 * Math.PI * Math.exp(logI0scaled(kappa)));
  return c * shape * Math.sqrt(kappa) / Math.sqrt(2 * Math.PI);
}
// besselI(kappa, 0, expon.scaled = TRUE) on the log scale
const logI0scaled = k => logI0(k) - k;

// bmm's c_bessel2sqrtexp() and c_sqrtexp2bessel(): the c that gives the same density in the other
// parametrization, the ratio of the two numerators at c = 1. Infinite or 0 at kappa = 0, as in bmm, where
// the density is uniform for every c.
const besselToSqrtexp = kappa => Math.exp(logI0scaled(kappa)) * Math.sqrt(2 * Math.PI * kappa);
export const c_bessel2sqrtexp = (c, kappa) => c / besselToSqrtexp(kappa);
export const c_sqrtexp2bessel = (c, kappa) => c * besselToSqrtexp(kappa);

// The normaliser is the integral of exp(numerator) over the circle. bmm uses stats::integrate on a
// half period; the integrand is smooth and periodic, so an equispaced sum over the full period
// converges exponentially in n. n = 1024 gives 5e-13 against bmm's quadrature (spike, 2026-10-25).
export function sdmLogDenom(mu, c, kappa, parametrization = "sqrtexp", n = 1024) {
  let s = 0;
  for (let i = 0; i < n; i++) s += Math.exp(sdmLogNumer(-Math.PI + 2 * Math.PI * i / n, mu, c, kappa, parametrization));
  return Math.log(s * 2 * Math.PI / n);
}

export function dsdm(x, { mu = 0, c = 3, kappa = 3.5, parametrization = "sqrtexp" } = {}) {
  const logDenom = sdmLogDenom(mu, c, kappa, parametrization);
  return mapX(x, xi => sdmLogNumer(xi, mu, c, kappa, parametrization) - logDenom);
}
