// The EZ circular diffusion model (bmm's ezcdm, from bmm 1.5.0): the expected summary statistics of continuous-report
// data and the sampling distribution dezcdm() scores. Ported from bmm's .ezcdm_moments() and dezcdm(); every function
// here has fixture cells in tests/parity/fixtures/ezcdm.json.
import { LOG2PI, besselI01Scaled, lgamma } from "../lib/math.js";
import { ezRtTerms } from "./rt.js";

// The moments of the circular diffusion model with noise sigma = 1, as bmm's .ezcdm_moments(): von Mises
// concentration kappa = bound * drift, R = I1(kappa) / I0(kappa) (the expected resultant length of the angles),
// log I0(kappa), and the mean MRT, the variance VRT and the third and fourth cumulants k3, k4 of the response time.
// bmm's regimes: power series of the cumulants below kappa 0.25 (with a second, kappa-free scaling below 0.01, where
// the closed forms cancel), Bessel closed forms between 0.25 and 100, an asymptotic series above 100.
export function ezcdmMoments({ drift, bound, ndt }) {
  const kappa = bound * drift, k2 = kappa * kappa, u = 1 / kappa;
  const tiny = kappa < 1e-2, series = kappa < 0.25, asymptotic = kappa > 100;
  const { i0, R: R0 } = besselI01Scaled(kappa);
  let R = R0;
  const logI0 = kappa + Math.log(i0);
  let L = bound / drift, r = R, v = R * R - 1 + 2 * R * u;
  if (tiny) {
    L = bound * bound;
    r = 0.5 - k2 / 16 + k2 * k2 / 96;
    v = 1 / 8 - k2 / 24 + 11 * k2 * k2 / 1024;
    R = kappa * r;
  }
  let c3 = R * R * (2 * R + 6 * u) + R * (8 * u * u - 2) - 4 * u;
  let c4 = R * R * (6 * R * R + 24 * R * u + 44 * u * u - 8) + R * u * (48 * u * u - 20) + 2 - 24 * u * u;
  if (asymptotic) {
    c3 = u * u * (3 - u * (4 + u * (15 / 8 + u * (3 + u * (875 / 128 + u * (39 / 2 + u * (67599 / 1024 + u * 515 / 2)))))));
    c4 = u ** 3 * (15 - u * (24 + u * (105 / 8 + u * (24 + u * (7875 / 128 + u * (195 + u * 743589 / 1024))))));
  }
  if (series) {
    c3 = (tiny ? 1 : kappa * k2) * (1 / 12 - k2 * (11 / 256 - k2 * (19 / 1280 - k2 * (473 / 110592 -
      k2 * (1145 / 1032192 - k2 * (101369 / 377487360 - k2 * 946523 / 15288238080))))));
    c4 = (tiny ? 1 : k2 * k2) * (11 / 128 - k2 * (19 / 320 - k2 * (473 / 18432 - k2 * (1145 / 129024 -
      k2 * (101369 / 37748736 - k2 * 946523 / 1274019840)))));
  }
  return { kappa, logI0, R, MRT: ndt + L * r, VRT: L ** 2 * v, k3: L ** 3 * c3, k4: L ** 4 * c4 };
}

// The angle summaries' sampling distribution, from the von Mises law of the angles (exact, no bmm function behind
// it besides besselI): one angle has E cos(x - driftangle) = R, Var cos = (1 + A2) / 2 - R^2, Var sin = (1 - A2) / 2,
// Cov = 0, with A2 = I2 / I0 = 1 - 2 R / kappa. The mean of n angles divides the variances by n.
export function ezcdmAngleMoments({ drift, bound }, n) {
  const kappa = bound * drift, { R } = besselI01Scaled(kappa);
  // 1 - 2 R / kappa cancels below kappa 0.25 (it loses up to 2 digits there and all by kappa 1e-8): power series
  let A2 = 1 - 2 * R / kappa;
  if (kappa < 0.25) {
    const q = kappa * kappa / 4;
    let a = 1, b = 1 / 2, s0 = 1, s2 = 1 / 2;
    for (let j = 1; j < 30; j++) { a *= q / (j * j); b *= q / (j * (j + 2)); s0 += a; s2 += b; }
    A2 = q * s2 / s0;
  }
  return { R, A2, varCos: ((1 + A2) / 2 - R * R) / n, varSin: ((1 - A2) / 2) / n };
}

const logDgamma = (x, shape, rate) => shape * Math.log(rate) + (shape - 1) * Math.log(x) - rate * x - lgamma(shape);
const logDnorm = (x, mean, sd) => -0.5 * LOG2PI - Math.log(sd) - 0.5 * ((x - mean) / sd) ** 2;

// Log likelihood of one set of summary statistics, bmm's dezcdm(log = TRUE). The angle term is the von Mises
// log-likelihood of the n angles at their sufficient statistic, n (kappa (1 - var_angle) cos(mean_angle - driftangle)
// - log I0(kappa)), without the constant -n log(2 pi); then the gamma density of var_rt and the normal density of
// mean_rt given var_rt, the terms of ezdm's RT summaries.
export function dezcdm({ mean_angle, var_angle, mean_rt, var_rt, n_trials, drift, bound, ndt, driftangle = 0 }) {
  const m = ezcdmMoments({ drift, bound, ndt }), t = ezRtTerms(m.VRT, m.k3, m.k4, n_trials);
  return n_trials * (m.kappa * (1 - var_angle) * Math.cos(mean_angle - driftangle) - m.logI0) +
    logDgamma(var_rt, t.shape, t.rate) +
    logDnorm(mean_rt, m.MRT + t.slope * (var_rt - m.VRT), t.sd);
}
