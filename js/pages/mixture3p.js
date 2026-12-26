// Page script for models/mixture3p.qmd: mixture3p(), the Bays et al. (2009) three-parameter mixture.
import { dmixture3p } from "../models/circular.js";
import { fastLogd, symmetricLogd, circmixKappaMax, circmixSlots, circmixVpLd, circmixSlotAveragingLd, PAGE_NODES, warmCircmix } from "../models/circmix.js";
import { dvonmises } from "../lib/math.js";
import { bindPair, readParams, setParams, fmt, LOG } from "../lib/widget.js";
import { linePlot, el } from "../lib/plot.js";
import { circularPlot, CIRC_X, DEG, wrap } from "../lib/circular-plot.js";
import { link } from "../lib/links.js";
import { autoAxis } from "../lib/axis.js";
import { simControls, circularSimulation, simCode } from "../lib/sim-panel.js";
import { colourWheel, hue, TAU } from "../lib/wheel.js";
import { weightBars, WEIGHT_COLOR } from "../lib/weights-bar.js";
import { initInfo } from "../lib/info.js";
import { describePlot, initA11y } from "../lib/a11y.js";
import { mixture3pSummaries } from "../lib/summaries.js";

// kappa has bmm's default prior normal(2, 1) on the log link; its slider spans the mean +- 3 SD.
// thetat = thetant = 0 (the medians of their logistic(0, 1) priors) give weights of 1/3 each, which
// the sliders' step of 0.01 rounds to 0.33.
// tau and K have bmm's default priors normal(0, 1) and normal(1, 0.5) on the log link, ptarget logistic(1, 1) on the
// logit link (median 0.73, started at 0.75, bmm's default argument of dmixture3p()).
const KAPPA = [2, 1], TAU_PRIOR = [0, 1], K = [1, 0.5];
const MAX_N = 8, START_N = 4;
const START = { p_mem: 0.33, p_nt: 0.33, kappa: LOG.fromRange(KAPPA[0]), tau: LOG.fromRange(TAU_PRIOR[0]), K: LOG.fromRange(K[0]), ptarget: 0.75 };
const PAR = ["p_mem", "p_nt", "kappa"];

const $ = id => document.getElementById(id);
const r2 = v => Math.round(v * 100) / 100;
const pairs = {
  p_mem: bindPair("mix3-p_mem", "mix3-p_mem-num", draw),
  p_nt: bindPair("mix3-p_nt", "mix3-p_nt-num", draw),
  kappa: bindPair("mix3-kappa", "mix3-kappa-num", draw, LOG),
  tau: bindPair("mix3-tau", "mix3-tau-num", draw, LOG),
  K: bindPair("mix3-K", "mix3-K-num", draw, LOG),
  ptarget: bindPair("mix3-ptarget", "mix3-ptarget-num", draw),
  set_size: bindPair("mix3-set-size", "mix3-set-size-num", onSetSize)
};
const inRange = (v, lo, hi) => Number.isFinite(v) && v >= lo && v <= hi;

// The non-targets' colours after a drag; null: spread evenly around the wheel. Values are rounded to
// what the page prints, so the bmm code reproduces the curves.
let colours = null, lastN = START_N;
const evenColours = n => Array.from({ length: n - 1 }, (_, i) => r2(wrap(TAU * (i + 1) / n)));
const colourSet = n => [0, ...(colours ?? evenColours(n))];

const version = () => $("mix3-version").value, vpOn = () => $("mix3-vp").checked, capacity = () => version() !== "simple";
const minN = () => (capacity() ? 1 : 2);
// The weights the three kinds of response get at set size n. Simple: p_mem and p_nt. Capacity versions: the weight of
// memory M (min(1, K / n) for slot, the chance of holding a slot for slot_averaging) is shared between the target
// (ptarget) and the non-targets, and at set size 1 there is nothing to swap to.
function eff(p, n = p.set_size, v = version()) {
  if (v === "simple") return { p_mem: p.p_mem, p_nt: p.p_nt };
  let M = Math.min(1, p.K / n);
  if (v === "slot_averaging") { const { slots, extra } = circmixSlots(p.K, n); M = slots >= 1 ? 1 : extra; }
  return n === 1 ? { p_mem: M, p_nt: 0 } : { p_mem: M * p.ptarget, p_nt: M * (1 - p.ptarget) };
}
const guess = (p, n, v) => { const e = eff(p, n, v); return 1 - e.p_mem - e.p_nt; };
const weights = (n, p, v) => { const e = eff(p, n, v); return [e.p_mem, ...Array(n - 1).fill(n > 1 ? e.p_nt / (n - 1) : 0), guess(p, n, v)]; };

function problems(p) {
  const out = [], lo = minN();
  if (!Number.isInteger(p.set_size) || !inRange(p.set_size, lo, MAX_N)) out.push([["set_size"], "mix3-task-hint", `Set size must be a whole number from ${lo} to ${MAX_N}` + (p.set_size === 1 && !capacity() ? ": at set size 1 there is no non-target for p_nt. The capacity versions allow 1." : ".")]);
  const bad = (capacity() ? ["kappa"] : PAR).filter(k => !inRange(p[k], 0, k === "kappa" ? Infinity : 1));
  if (bad.length) out.push([bad, "mix3-par-hint", capacity() ? "kappa must be a number ≥ 0." : "p_mem and p_nt must be numbers from 0 to 1, kappa a number ≥ 0."]);
  else if (!capacity() && p.p_mem + p.p_nt > 1 + 1e-9) out.push([["p_mem", "p_nt"], "mix3-par-hint", "p_mem + p_nt cannot exceed 1: guessing gets what remains."]);
  if (capacity() && !(Number.isFinite(p.K) && p.K > 0)) out.push([["K"], "mix3-par-hint", "K must be a number > 0."]);
  if (capacity() && !inRange(p.ptarget, 0, 1)) out.push([["ptarget"], "mix3-par-hint", "ptarget must be a number from 0 to 1."]);
  if (vpOn() && !inRange(p.tau, 0, Infinity)) out.push([["tau"], "mix3-par-hint", "tau must be a number ≥ 0."]);
  return out;
}

// The sliders cannot leave the limit: each one's upper end is 1 minus the other's value.
function limitSliders(p) {
  const room = other => (inRange(other, 0, 1) ? Math.round((1 - other) * 1e6) / 1e6 : 1);
  pairs.p_mem.setBounds({ max: room(p.p_nt) });
  pairs.p_nt.setBounds({ max: room(p.p_mem) });
}

// Which controls the chosen version and the variable-precision switch show; the capacity versions allow set size 1.
function syncControls() {
  const cap = capacity();
  for (const [id, on] of [["p_mem", !cap], ["p_nt", !cap], ["K", cap], ["ptarget", cap], ["tau", vpOn()]]) $(`mix3-grp-${id}`).hidden = !on;
  pairs.set_size.setBounds({ min: minN(), max: MAX_N, step: 1 });
  $("mix3-task-simple").hidden = cap;
  $("mix3-task-cap").hidden = !cap;
  $("mix3-across-simple-text").hidden = cap;
  $("mix3-across-cap-text").hidden = !cap;
}

// A new set size spreads the colours evenly again; an empty or out-of-range one leaves them alone.
function onSetSize() {
  const n = pairs.set_size.value;
  if (Number.isInteger(n) && inRange(n, minN(), MAX_N) && n !== lastN) { colours = null; lastN = n; }
  draw();
}

const wheel = colourWheel($("mix3-wheel"), (i, mu) => {
  colours = (colours ?? evenColours(lastN)).slice();
  colours[i - 1] = mu;
  draw();
});

// The model's arguments at these values and item locations. The capacity versions read the set size from the length of mu.
const args = (mu, p, v = version()) => ({
  mu, kappa: p.kappa, tau: vpOn() ? p.tau : 0, vp_nodes: PAGE_NODES, vp_fast: true, version: v, ...(v === "simple" ? { p_mem: p.p_mem, p_nt: p.p_nt } : { K: p.K, ptarget: p.ptarget })
});
const constant = () => !capacity() && !vpOn();
// Under variable precision the simulation grid is evaluated at every 8th to 32nd point and interpolated (js/models/circmix.js).
const kmax = (p, n) => circmixKappaMax(version(), p.kappa, p.K, n);
const logdOf = (mu, p) => { const f = (x, nodes = PAGE_NODES) => dmixture3p(x, { ...args(mu, p), vp_nodes: nodes }); return vpOn() && p.tau > 0 ? fastLogd(f, kmax(p, mu.length)) : f; };

// The components on CIRC_X, stacked in this order: guessing floor, non-targets, target. At constant precision with the
// simple version they are von Mises densities. Otherwise the target's part comes from a model with the target alone and
// the same weight of memory (the density is linear in the components), and the non-targets are what remains.
function components(mu, p, now, n = mu.length) {
  const e = eff(p, n), floor = (1 - e.p_mem - e.p_nt) / TAU;
  if (constant()) {
    const nNt = mu.length - 1;
    const nt = CIRC_X.map(x => mu.slice(1).reduce((s, m) => s + p.p_nt / nNt * Math.exp(dvonmises(x, m, p.kappa)), 0));
    const tgt = CIRC_X.map(x => p.p_mem * Math.exp(dvonmises(x, 0, p.kappa)));
    const base = CIRC_X.map(() => floor), top1 = base.map((f, i) => f + nt[i]);
    return { base, top1, top2: top1.map((v, i) => v + tgt[i]) };
  }
  const M = e.p_mem + e.p_nt, tau = vpOn() ? p.tau : 0;
  const one = x => (version() === "slot_averaging"
    ? circmixSlotAveragingLd([Math.cos(x)], [0], p.K, n, p.kappa, tau, PAGE_NODES, true)
    : circmixVpLd([Math.cos(x)], [Math.log(M)], Math.log1p(-M), p.kappa, tau, PAGE_NODES, undefined, true));
  const total = now;
  const oneComp = M > 0 ? (tau > 0 ? fastLogd(symmetricLogd(xs => xs.map(one)), kmax(p, n)) : xs => xs.map(one))(CIRC_X).map(Math.exp) : CIRC_X.map(() => 0);
  const base = CIRC_X.map(() => floor);
  const top1 = total.map((t, i) => Math.max(base[i], t - (M > 0 ? e.p_mem / M * (oneComp[i] - (1 - M) / TAU) : 0)));
  return { base, top1, top2: total };
}

// The band and the simulated sample's share within it: +-20 deg around the target, as on the other circular pages.
const WINDOW = 20 / DEG;
const densityAxis = autoAxis(draw), sim = simControls("mix3", draw);
// The starting curves depend on the version, the precision switch and the number of items, so they are computed once for each.
const memo = new Map();
const cached = (key, make) => { const k = `${version()}|${vpOn()}|${key}`; if (!memo.has(k)) memo.set(k, make()); return memo.get(k); };
function drawDensity(mu, p) {
  const total = (m, q) => logdOf(m, q)(CIRC_X).map(Math.exp);
  const now = total(mu, p), c = components(mu, p, now);
  circularPlot($("mix3-density"), {
    W: 500, H: 250, margin: { l: 64, r: 14, t: 10, b: 50 }, ylab: "Density (per radian)", axis: densityAxis,
    series: [{ y: cached(`density${mu.join()}`, () => total(mu, START)), color: WEIGHT_COLOR.target, dashed: true }, { y: now, color: WEIGHT_COLOR.target }],
    window: WINDOW, bars: circularSimulation(sim, logdOf(mu, p), WINDOW),
    areas: [
      { lo: CIRC_X.map(() => 0), hi: c.base, color: WEIGHT_COLOR.guess, opacity: 0.3 },
      { lo: c.base, hi: c.top1, color: WEIGHT_COLOR.nt, opacity: 0.3 },
      { lo: c.top1, hi: c.top2, color: WEIGHT_COLOR.target, opacity: 0.3 }],
    marks: mu.map((m, i) => ({ at: m, color: hue(m), label: i + 1 }))
  });
}

function drawWeights(n, p) {
  const e = eff(p, n);
  weightBars($("mix3-weights"), [
    { label: "now", weights: weights(n, p), opacity: 1 },
    { label: "start", weights: weights(n, START), opacity: 0.45 }
  ], "T");
  $("mix3-weights-text").textContent = `Now: target ${fmt(e.p_mem)}, ` + (n > 1 ? `non-targets ${fmt(e.p_nt)} (${fmt(e.p_nt / (n - 1))} each), ` : "") + `G ${fmt(guess(p, n))}.`;
}

// Weights against set size with the parameters fixed. Simple: p_mem and p_nt do not depend on it, and one non-target's
// share falls. Capacity versions: the weight of memory follows K and the set size.
function drawAcross(p, n) {
  const lo = minN(), ns = Array.from({ length: MAX_N - lo + 1 }, (_, i) => i + lo);
  const curves = q => [
    { y: ns.map(k => eff(q, k).p_mem), color: WEIGHT_COLOR.target, width: 6, marker: "circle" },
    { y: ns.map(k => eff(q, k).p_nt), color: WEIGHT_COLOR.nt, width: 3, marker: "square" },
    { y: ns.map(k => (k > 1 ? eff(q, k).p_nt / (k - 1) : 0)), color: WEIGHT_COLOR.nt, width: 1.5, marker: "diamond" },
    { y: ns.map(k => guess(q, k)), color: WEIGHT_COLOR.guess, width: 3, marker: "triangle" }
  ].map(s => ({ ...s, x: ns }));
  const series = [...cached("across", () => curves(START)).map(s => ({ ...s, dashed: true, marker: undefined })), ...curves(p)];
  const svg = $("mix3-across");
  const { sx, sy } = linePlot(svg, {
    W: 500, H: 250, margin: { l: 64, r: 14, t: 10, b: 50 }, xlim: [lo - 0.3, 8.3], ylim: [0, 1],
    xticks: ns, yticks: [0, 0.25, 0.5, 0.75, 1], xlab: "Set size (target + non-targets)", ylab: "Weight", series
  });
  svg.insertBefore(el("line", { x1: sx(n), x2: sx(n), y1: sy(0), y2: sy(1), stroke: "#9aa3ad", "stroke-width": 2, "stroke-dasharray": "3 4" }), svg.querySelector(".series"));
  for (const s of series.slice(4)) {
    const k = ns.indexOf(n);
    el("circle", { cx: sx(n), cy: sy(s.y[k]), r: 7, fill: "#fff", stroke: s.color, "stroke-width": 2.5 }, svg);
  }
  const e = eff(p, n), last = eff(p, MAX_N), first = eff(p, 2);
  $("mix3-across-now").textContent = capacity()
    ? `With the current parameters, memory gets ${fmt(eff(p, lo).p_mem + eff(p, lo).p_nt)} at set size ${lo} and ${fmt(last.p_mem + last.p_nt)} at set size ${MAX_N}, ` +
      `shared between the target (${fmt(p.ptarget)} of it) and the non-targets.`
    : `With the current parameters, all non-targets together get ${fmt(p.p_nt)} at every set size, ` +
      `while one non-target gets ${fmt(first.p_nt)} at set size 2 and ${fmt(last.p_nt / (MAX_N - 1))} at set size ${MAX_N}.`;
}

const rvec = v => `c(${v.join(", ")})`;
// log(a / b) for the softmax link, written the way R prints it.
const logRatio = (a, b) => (a === 0 ? "-Inf" : b === 0 ? "Inf" : Math.log(a / b).toFixed(2));

function drawCode(mu, p, atLimit) {
  const nt = mu.length - 1, cols = nt <= 1 ? '"nt_col1"' : `paste0("nt_col", 1:${nt})`;
  const cap = capacity(), v = version(), vp = vpOn(), g = guess(p, mu.length);
  const weightArgs = cap ? `K = ${p.K}, ptarget = ${p.ptarget}` : `p_mem = ${p.p_mem}, p_nt = ${atLimit ? `1 - ${p.p_mem}` : p.p_nt}`;
  const dpars = `mu = ${rvec(mu)}, kappa = ${p.kappa}, ${weightArgs}` + (vp ? `, tau = ${p.tau}` : "") + (cap ? `, version = "${v}"` : "");
  const links = cap
    ? [`log(K) = ${link("log", p.K).toFixed(2)}`, `ptarget = qlogis(${p.ptarget}) = ${link("logit", p.ptarget).toFixed(2)}`]
    : [`thetat = ${logRatio(p.p_mem, g)}`, `thetant = ${logRatio(p.p_nt, g)}`];
  // R code: plain ASCII digits and minus, so the snippet pastes into R unchanged.
  $("mix3-code").textContent =
`library(bmm)
# density over the response error (radians) for one trial; mu = colours in radians from the target${cap ? ", its length is the set size" : ""}
x <- seq(-pi, pi, length.out = 361)
d <- dmixture3p(x = x, ${dpars}, log = FALSE)
plot(x * 180 / pi, d, type = "l", xlab = "response error (degrees)", ylab = "density")
${sim.on ? simCode(sim.n, `rmixture3p(n = n, ${dpars})`, WINDOW) + "\n" : ""}
# fit: one row per trial; resp_error and nt_col* (non-target colours) in radians${cap ? "; set_size is a column that should vary across trials" : ""}${nt === 0 ? "\n# a trial with one item has no non-target: its nt_col1 is NA" : ""}
model <- mixture3p(resp_error = "resp_error",
                   nt_features = ${cols},
                   set_size = ${cap ? '"set_size"' : mu.length}${cap ? `,
                   version = "${v}"` : ""}${vp ? `,
                   variable_precision = TRUE` : ""})
fit <- bmm(formula = bmf(${cap ? "K ~ 1, ptarget ~ 1" : "thetat ~ 1, thetant ~ 1"}, kappa ~ 1${vp ? ", tau ~ 1" : ""}), data = my_data, model = model)
# ${cap ? "bmm estimates K on the log scale, ptarget on the logit scale" : "bmm estimates thetat and thetant on a softmax link with guessing as the reference at 0"}, and kappa${vp ? " and tau" : ""} on
# the log scale. The values above are ${links.join(", ")} and log(kappa) = ${p.kappa > 0 ? Math.log(p.kappa).toFixed(2) : "-Inf"}${vp ? ` and log(tau) = ${p.tau > 0 ? Math.log(p.tau).toFixed(2) : "-Inf"}` : ""}.${!cap && g === 0
  ? `
# Guessing has weight 0 here, which no finite thetat and thetant reach.` : ""}`;
}

function draw() {
  const t0 = performance.now();
  syncControls();
  const v = readParams(pairs), bad = problems(v);
  const flagged = new Set(bad.flatMap(([fields]) => fields));
  for (const [k, pair] of Object.entries(pairs)) {
    pair.num.classList.toggle("ex-invalid", flagged.has(k));
    pair.num.setAttribute("aria-invalid", flagged.has(k));
  }
  for (const id of ["mix3-widget", "mix3-code", "mix3-across-now"]) $(id).classList.toggle("ex-stale", bad.length > 0);
  $("mix3-task-hint").textContent = "";
  $("mix3-par-hint").textContent = capacity()
    ? "kappa, K and tau: the sliders move in log units."
    : "kappa and tau: the sliders move in log units. p_mem + p_nt ≤ 1: each slider stops where the other leaves no room.";
  for (const [, hint, msg] of bad) $(hint).textContent = msg;
  if (!capacity()) limitSliders(v);
  if (bad.length) return;
  // 1 - p_mem - p_nt can come out as -5e-17 for values that sum to 1 (0.67 + 0.33), where bmm's
  // dmixture3p() returns NaN; at the limit p_nt is taken as 1 - p_mem, and the code shows that.
  const atLimit = !capacity() && 1 - v.p_mem - v.p_nt < 0;
  const p = { ...v, p_nt: atLimit ? 1 - v.p_mem : v.p_nt }, n = v.set_size, mu = colourSet(n);
  wheel(mu, "drag a dot, or click it + arrows");
  drawDensity(mu, p);
  drawWeights(n, p);
  drawAcross(p, n);
  drawCode(mu, p, atLimit);
  const e = eff(p, n);
  for (const [id, text] of Object.entries(mixture3pSummaries({ mu, p_mem: e.p_mem, p_nt: e.p_nt, maxN: MAX_N, minN: minN(), version: version() }))) describePlot($(id), text);
  $("mix3-widget").dataset.redrawMs = (performance.now() - t0).toFixed(2);
}

$("mix3-spread").addEventListener("click", () => { colours = null; draw(); });
$("mix3-reset").addEventListener("click", () => {
  colours = null;
  lastN = START_N;
  $("mix3-version").value = "simple";
  $("mix3-vp").checked = false;
  setParams(pairs, { ...START, set_size: START_N });
  sim.reset();
  draw();
});
$("mix3-copy").addEventListener("click", () => navigator.clipboard?.writeText($("mix3-code").textContent));
// Switching to simple from a capacity version at set size 1 moves to 2; typing 1 into the simple version is flagged instead.
$("mix3-version").addEventListener("change", () => {
  if (!capacity() && pairs.set_size.value === 1) { pairs.set_size.value = 2; lastN = 2; colours = null; }
  draw();
});
$("mix3-vp").addEventListener("change", draw);

for (const k of ["p_mem", "p_nt", "ptarget"]) pairs[k].setBounds({ min: 0, max: 1, step: 0.01 });
pairs.kappa.setBounds({ min: KAPPA[0] - 3 * KAPPA[1], max: KAPPA[0] + 3 * KAPPA[1], step: 0.05, scale: LOG });
pairs.tau.setBounds({ min: TAU_PRIOR[0] - 3 * TAU_PRIOR[1], max: TAU_PRIOR[0] + 3 * TAU_PRIOR[1], step: 0.05, scale: LOG });
pairs.K.setBounds({ min: K[0] - 3 * K[1], max: K[0] + 3 * K[1], step: 0.05, scale: LOG });
pairs.set_size.setBounds({ min: 2, max: MAX_N, step: 1 });
setParams(pairs, { ...START, set_size: START_N });
draw();
initInfo();
initA11y();
// the tables the first variable-precision redraw would build (a few ms), built here instead
warmCircmix();
