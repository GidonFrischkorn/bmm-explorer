// Port of bmm's psychometric function model (R/distributions.R, "PSYCHOMETRIC FUNCTION DISTRIBUTION FUNCTIONS",
// and R/model_psychometric_function.R): dpsychometric_function() and the closed form behind
// psychometric_threshold(). Parameters on the natural scale, as the d*() function takes them.
// Held to bmm by tests/parity/psychometric.test.mjs.
import { logFactorial } from "../lib/math.js";
import { DISTS } from "./sdt.js";

// Each sigmoid is a standard cdf from the SDT evidence distributions read on the linear or on the log intensity axis;
// weibull is gumbel_min on log intensity. The order is the order of bmm's `sigmoid` argument.
export const PSYCHOMETRIC_SIGMOIDS = {
  normal: { dist: "normal", logX: false },
  logistic: { dist: "logistic", logX: false },
  gumbel_min: { dist: "gumbel_min", logX: false },
  gumbel_max: { dist: "gumbel_max", logX: false },
  weibull: { dist: "gumbel_min", logX: true },
  lognormal: { dist: "normal", logX: true },
  loglogistic: { dist: "logistic", logX: true }
};
const spec = sigmoid => {
  const s = PSYCHOMETRIC_SIGMOIDS[sigmoid];
  if (!s) throw new Error(`unknown sigmoid "${sigmoid}"`);
  return s;
};

// Standard-axis location of the midpoint (F = 0.5) and the standard-axis span from F = 0.05 to F = 0.95, which
// `width` covers on the intensity axis: .psychometric_z_constants().
export function zConstants(sigmoid) {
  const qf = DISTS[spec(sigmoid).dist].qf;
  return { zmid: qf(0.5), zspan: qf(0.95) - qf(0.05) };
}

// z of an intensity, .psychometric_z(); the log-scale sigmoids read intensity and midpoint on the log axis.
export function psychometricZ(intensity, midpoint, width, sigmoid) {
  const k = zConstants(sigmoid);
  const dx = spec(sigmoid).logX ? Math.log(intensity) - Math.log(midpoint) : intensity - midpoint;
  return k.zmid + k.zspan * dx / width;
}

// Intensity at which the sigmoid F reaches f, .psychometric_x_at().
export function xAt(f, midpoint, width, sigmoid) {
  const k = zConstants(sigmoid);
  const dx = (DISTS[spec(sigmoid).dist].qf(f) - k.zmid) * width / k.zspan;
  return spec(sigmoid).logX ? midpoint * Math.exp(dx) : midpoint + dx;
}

// log(exp(a) + exp(b)), both possibly -Inf (bmm's log_sum_exp(a, b)).
const lse2 = (a, b) => {
  const m = Math.max(a, b);
  return m === -Infinity ? -Infinity : m + Math.log(Math.exp(a - m) + Math.exp(b - m));
};

// log P(1) and log P(0) of one trial, .psychometric_log_probs():
//   psi     = guess + (1 - guess) (1 - lapse) F(z)
//   1 - psi = (1 - guess) (lapse + (1 - lapse) (1 - F(z)))
// on the log scale, so the tails stay finite where psi rounds to 0 or 1; a guess or lapse of 0 gives log(0) = -Inf.
export function psychometricLogProbs(intensity, midpoint, width, guess, lapse, sigmoid) {
  const dist = DISTS[spec(sigmoid).dist];
  const z = psychometricZ(intensity, midpoint, width, sigmoid);
  return {
    one: lse2(Math.log(guess), Math.log1p(-guess) + Math.log1p(-lapse) + dist.lcdf(z)),
    zero: Math.log1p(-guess) + lse2(Math.log(lapse), Math.log1p(-lapse) + dist.lccdf(z))
  };
}

const lchoose = (n, k) => logFactorial(n) - logFactorial(k) - logFactorial(n - k);
// bmm's times_nonzero(): a zero count contributes nothing even where its log probability is -Inf.
const timesNonzero = (count, lp) => (count === 0 ? 0 : count * lp);

// dpsychometric_function(x, intensity, midpoint, width, guess, lapse, n_trials, sigmoid, log = TRUE)
export function dpsychometric(x, nTrials, intensity, midpoint, width, guess, lapse, sigmoid) {
  const lp = psychometricLogProbs(intensity, midpoint, width, guess, lapse, sigmoid);
  return lchoose(nTrials, x) + timesNonzero(x, lp.one) + timesNonzero(nTrials - x, lp.zero);
}

// P(positive response) at an intensity: exp(log P(1)).
export const psychometricProb = (intensity, midpoint, width, guess, lapse, sigmoid) =>
  Math.exp(psychometricLogProbs(intensity, midpoint, width, guess, lapse, sigmoid).one);

// The Wichmann-Hill lapse rate of bmm's lapse: the upper asymptote is 1 - lapse * (1 - guess).
export const lapseWH = (guess, lapse) => lapse * (1 - guess);

// Intensity at which psi reaches p, and the slope of psi there; null where the asymptotes do not enclose p
// (.psychometric_threshold_at(), NA there).
export function thresholdAt(p, { midpoint, width, guess, lapse }, sigmoid) {
  const s = spec(sigmoid), dist = DISTS[s.dist];
  const gain = (1 - guess) * (1 - lapse);
  const f = (p - guess) / gain;
  if (!(f > 0 && f < 1)) return { threshold: null, slope: null };
  const threshold = xAt(f, midpoint, width, sigmoid);
  let dzdx = zConstants(sigmoid).zspan / width;
  if (s.logX) dzdx /= threshold;
  return { threshold, slope: gain * dist.pdf(dist.qf(f)) * dzdx };
}
