// Page script for models/mixture2p.qmd: mixture2p(), the Zhang and Luck (2008) two-parameter mixture.
import { dmixture2p } from "../models/circular.js";
import { fastLogd, symmetricLogd, circmixSlots, circmixKappaMax, circmixWithin, PAGE_NODES, warmCircmix } from "../models/circmix.js";
import { linePlot } from "../lib/plot.js";
import { bindPair, readParams, setParams, fmt, LOG } from "../lib/widget.js";
import { link } from "../lib/links.js";
import { circularPlot, CIRC_X, DEG } from "../lib/circular-plot.js";
import { autoAxis } from "../lib/axis.js";
import { simControls, circularSimulation, simCode } from "../lib/sim-panel.js";
import { colourWheel, hue } from "../lib/wheel.js";
import { weightBars, WEIGHT_COLOR } from "../lib/weights-bar.js";
import { initInfo } from "../lib/info.js";
import { describePlot, initA11y } from "../lib/a11y.js";
import { mixture2pSummaries } from "../lib/summaries.js";

// kappa, tau and K have bmm's default priors normal(2, 1), normal(0, 1) and normal(1, 0.5) on the log link; their sliders
// span the mean +- 3 SD. p_mem has the whole probability range; its start is the median of the logistic(0, 1) prior
// on thetat. The capacity versions (K, set_size) replace p_mem, variable precision adds tau.
const KAPPA = [2, 1], TAU = [0, 1], K = [1, 0.5];
const MAX_N = 8, START_N = 4;
const START = { p_mem: 0.5, kappa: LOG.fromRange(KAPPA[0]), tau: LOG.fromRange(TAU[0]), K: LOG.fromRange(K[0]), set_size: START_N };
const WINDOW = 20 / DEG;

const $ = id => document.getElementById(id);
const pairs = {
  p_mem: bindPair("mix2-p_mem", "mix2-p_mem-num", draw),
  kappa: bindPair("mix2-kappa", "mix2-kappa-num", draw, LOG),
  tau: bindPair("mix2-tau", "mix2-tau-num", draw, LOG),
  K: bindPair("mix2-K", "mix2-K-num", draw, LOG),
  set_size: bindPair("mix2-set-size", "mix2-set-size-num", draw)
};
const inRange = (v, lo, hi) => Number.isFinite(v) && v >= lo && v <= hi;
const version = () => $("mix2-version").value, vpOn = () => $("mix2-vp").checked;

// The arguments of dmixture2p() at these values: simple takes p_mem, the capacity versions K and set_size; tau 0 is
// constant precision.
const args = (p, v = version(), n = p.set_size) => ({
  kappa: p.kappa, tau: vpOn() ? p.tau : 0, vp_nodes: PAGE_NODES, vp_fast: true, version: v, ...(v === "simple" ? { p_mem: p.p_mem } : { K: p.K, set_size: n })
});
// The weight of memory: p_mem, min(1, K / set_size) for slot, and for slot averaging the probability that the item holds
// at least one slot (an item without a slot is guessed).
function pMem(p, v = version(), n = p.set_size) {
  if (v === "simple") return p.p_mem;
  if (v === "slot") return Math.min(1, p.K / n);
  const { slots, extra } = circmixSlots(p.K, n);
  return slots >= 1 ? 1 : extra;
}
// Under variable precision the simulation grid is evaluated at every 8th to 32nd point and interpolated (js/models/circmix.js).
const logdOf = q => { const f = (x, nodes = PAGE_NODES) => dmixture2p(x, { ...args(q), vp_nodes: nodes }); return vpOn() && q.tau > 0 ? fastLogd(symmetricLogd(f), circmixKappaMax(version(), q.kappa, q.K, q.set_size)) : f; };
const floor = p => (1 - pMem(p)) / (2 * Math.PI);
// Simpson intervals follow the narrowest peak (circmix.js), which slot_averaging with many slots makes narrow.
const within = (p, v = version(), n = p.set_size) => circmixWithin(x => dmixture2p(x, args(p, v, n)), WINDOW, circmixKappaMax(v, p.kappa, p.K, n), vpOn() ? 20 : 160, vpOn() ? p.tau : 0);
const inf = v => (v === Infinity ? "Inf" : v === -Infinity ? "-Inf" : v.toFixed(2));

function problems(p) {
  const out = [];
  const cap = version() !== "simple";
  if (!cap && !inRange(p.p_mem, 0, 1)) out.push([["p_mem"], "p_mem must be a number from 0 to 1."]);
  if (!inRange(p.kappa, 0, Infinity)) out.push([["kappa"], "kappa must be a number ≥ 0."]);
  if (cap && !(Number.isFinite(p.K) && p.K > 0)) out.push([["K"], "K must be a number > 0."]);
  if (cap && (!Number.isInteger(p.set_size) || !inRange(p.set_size, 1, MAX_N))) out.push([["set_size"], `set_size must be a whole number from 1 to ${MAX_N}.`]);
  if (vpOn() && !inRange(p.tau, 0, Infinity)) out.push([["tau"], "tau must be a number ≥ 0."]);
  return out;
}

// Which controls the chosen version and the variable-precision switch show.
function syncControls() {
  const cap = version() !== "simple";
  $("mix2-grp-p_mem").hidden = cap;
  $("mix2-grp-K").hidden = !cap;
  $("mix2-grp-set-size").hidden = !cap;
  $("mix2-grp-tau").hidden = !vpOn();
  $("mix2-task-simple").hidden = cap;
  $("mix2-task-cap").hidden = !cap;
  $("mix2-across-simple").hidden = cap;
  $("mix2-across-cap").hidden = !cap;
  $("mix2-across-simple-text").hidden = cap;
  $("mix2-across-cap-text").hidden = !cap;
}

const wheel = colourWheel($("mix2-wheel"), () => {});

const densityAxis = autoAxis(draw), sim = simControls("mix2", draw);
// The starting values of the chosen model: p_mem or K at set size 4, and tau at its prior median when variable precision is on.
const startOf = () => START;
// The starting curves depend on the version and the precision switch only, so they are computed once for each.
const memo = new Map();
const cached = (key, make) => { const k = `${version()}|${vpOn()}|${key}`; if (!memo.has(k)) memo.set(k, make()); return memo.get(k); };
function drawDensity(p) {
  const total = q => logdOf(q)(CIRC_X).map(Math.exp);
  const now = total(p), fl = CIRC_X.map(() => floor(p));
  circularPlot($("mix2-density"), {
    W: 500, H: 250, margin: { l: 64, r: 14, t: 10, b: 50 }, window: WINDOW, ylab: "Density (per radian)", axis: densityAxis,
    series: [{ y: cached("density", () => total(startOf())), color: WEIGHT_COLOR.target, dashed: true }, { y: now, color: WEIGHT_COLOR.target }],
    bars: circularSimulation(sim, logdOf(p), WINDOW),
    areas: [{ lo: CIRC_X.map(() => 0), hi: fl, color: WEIGHT_COLOR.guess, opacity: 0.3 }, { lo: fl, hi: now, color: WEIGHT_COLOR.target, opacity: 0.3 }],
    marks: [{ at: 0, color: hue(0), label: 1 }]
  });
}

// Simple: the weights of memory and guessing as bars. Capacity versions: the weight of memory and the share within
// +-20 degrees of the target against set size, with the parameters fixed (the one place a capacity model predicts a
// set-size effect).
function drawAcross(p) {
  const v = version(), m = pMem(p), start = startOf(), ns = Array.from({ length: MAX_N }, (_, i) => i + 1);
  if (v === "simple") {
    weightBars($("mix2-weights"), [
      { label: "now", weights: [m, 1 - m], opacity: 1 },
      { label: "start", weights: [start.p_mem, 1 - start.p_mem], opacity: 0.45 }
    ], "M");
    $("mix2-readout").textContent = `Now: M ${fmt(m)}, G ${fmt(1 - m)}. ` +
      `Share of responses within ±20° of the target: ${fmt(within(p))} (start: ${fmt(cached("within", () => within(start)))}).`;
    return;
  }
  const curves = q => [
    { x: ns, y: ns.map(n => pMem(q, v, n)), color: WEIGHT_COLOR.target, width: 4, marker: "circle" },
    { x: ns, y: ns.map(n => within(q, v, n)), color: "#009E73", width: 3, marker: "diamond" }
  ];
  const now = curves(p), base = cached("across", () => curves(start)).map(s => ({ ...s, dashed: true, marker: undefined }));
  const svg = $("mix2-across-plot");
  linePlot(svg, {
    W: 500, H: 250, margin: { l: 64, r: 14, t: 10, b: 50 }, xlim: [0.7, 8.3], ylim: [0, 1],
    xticks: ns, yticks: [0, 0.25, 0.5, 0.75, 1], xlab: "Set size", ylab: "Weight, share", series: [...base, ...now]
  });
  const at = now.map(s => s.y[p.set_size - 1]);
  $("mix2-readout").textContent = `At set size ${p.set_size}: weight of memory ${fmt(at[0])}, share of responses within ±20° of the target ${fmt(at[1])}.`;
  return { svg, now, at };
}

function drawCode(p) {
  const v = version(), cap = v !== "simple", vp = vpOn();
  const dpars = `mu = 0, kappa = ${p.kappa}` + (cap ? "" : `, p_mem = ${p.p_mem}`) + (vp ? `, tau = ${p.tau}` : "") +
    (cap ? `, K = ${p.K}, set_size = ${p.set_size}, version = "${v}"` : "");
  const links = [cap ? `log(K) = ${link("log", p.K).toFixed(2)}` : `thetat = qlogis(${p.p_mem}) = ${inf(link("logit", p.p_mem))}`,
    `log(kappa) = ${p.kappa > 0 ? link("log", p.kappa).toFixed(2) : "-Inf"}`, ...(vp ? [`log(tau) = ${p.tau > 0 ? link("log", p.tau).toFixed(2) : "-Inf"}`] : [])];
  // R code: plain ASCII digits and minus, so the snippet pastes into R unchanged.
  $("mix2-code").textContent =
`library(bmm)
# density over the response error (radians); bmm fixes mu, the location, at 0 unless the formula includes mu
x <- seq(-pi, pi, length.out = 361)
d <- dmixture2p(x = x, ${dpars}, log = FALSE)
plot(x * 180 / pi, d, type = "l", xlab = "response error (degrees)", ylab = "density")
${sim.on ? simCode(sim.n, `rmixture2p(n = n, ${dpars})`, WINDOW) + "\n" : ""}
# fit: one row per trial; resp_error is the response error in radians${cap ? ", set_size the number of items" : ""}
model <- mixture2p(resp_error = "resp_error"${cap ? `, set_size = "set_size", version = "${v}"` : ""}${vp ? ", variable_precision = TRUE" : ""})
fit <- bmm(formula = bmf(${cap ? "K" : "thetat"} ~ 1, kappa ~ 1${vp ? ", tau ~ 1" : ""}), data = my_data, model = model)
# bmm estimates ${cap ? "K" : "thetat (p_mem) on the logit scale; kappa"}${cap ? ", kappa" : ""}${vp ? ", tau" : ""} on the log scale. The values above are
# ${links.join(", ")}.`;
}

function draw() {
  const t0 = performance.now();
  syncControls();
  const p = readParams(pairs), bad = problems(p);
  const flagged = new Set(bad.flatMap(([fields]) => fields));
  for (const [k, pair] of Object.entries(pairs)) {
    pair.num.classList.toggle("ex-invalid", flagged.has(k));
    pair.num.setAttribute("aria-invalid", flagged.has(k));
  }
  for (const id of ["mix2-widget", "mix2-code"]) $(id).classList.toggle("ex-stale", bad.length > 0);
  $("mix2-par-hint").textContent = bad.map(([, msg]) => msg).join(" ") || "kappa, K and tau: the sliders move in log units.";
  if (bad.length) return;
  wheel([0], "target colour; error = response − target");
  drawDensity(p);
  const across = drawAcross(p);
  drawCode(p);
  const m = pMem(p), sums = mixture2pSummaries({ p_mem: m, within: within(p), deg: Math.round(WINDOW * DEG), version: version(), across: across && across.at });
  for (const [id, text] of Object.entries(sums)) describePlot($(id), text);
  $("mix2-widget").dataset.redrawMs = (performance.now() - t0).toFixed(2);
}

$("mix2-reset").addEventListener("click", () => {
  setParams(pairs, START);
  $("mix2-version").value = "simple";
  $("mix2-vp").checked = false;
  sim.reset();
  draw();
});
$("mix2-copy").addEventListener("click", () => navigator.clipboard?.writeText($("mix2-code").textContent));
$("mix2-version").addEventListener("change", draw);
$("mix2-vp").addEventListener("change", draw);

pairs.p_mem.setBounds({ min: 0, max: 1, step: 0.01 });
pairs.kappa.setBounds({ min: KAPPA[0] - 3 * KAPPA[1], max: KAPPA[0] + 3 * KAPPA[1], step: 0.05, scale: LOG });
pairs.tau.setBounds({ min: TAU[0] - 3 * TAU[1], max: TAU[0] + 3 * TAU[1], step: 0.05, scale: LOG });
pairs.K.setBounds({ min: K[0] - 3 * K[1], max: K[0] + 3 * K[1], step: 0.05, scale: LOG });
pairs.set_size.setBounds({ min: 1, max: MAX_N, step: 1 });
setParams(pairs, START);
draw();
initInfo();
initA11y();
// The across plot is drawn only for the capacity versions, but an entry the page cannot draw (a K out of range) leaves
// it as it is, so it carries its name and a summary from the start.
describePlot($("mix2-across-plot"), "Weight of memory and share of responses within 20 degrees of the target against set size, for the capacity versions; not drawn until a valid K is set.");
// the tables the first variable-precision redraw would build (a few ms), built here instead
warmCircmix();
