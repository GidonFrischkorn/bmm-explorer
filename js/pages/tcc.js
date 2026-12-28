// Page script for models/tcc.qmd: tcc(), the target confusability competition model (Schurgin et al., 2020) with independent
// normal noise, continuous report. The likelihood is the probability of the option a response falls on, among n_options.
import { TCC_D_VALID_MAX, tccSimilarity, tccLogpByDistance, tccBin, tccSample, tccStats, tccSampleStats } from "../models/tcc.js";
import { tccCode } from "../lib/tcc-code.js";
import { bindPair, readParams, setParams, fmt, LOG } from "../lib/widget.js";
import { circularPlot, CIRC_X, DEG } from "../lib/circular-plot.js";
import { barPlot, el, clear } from "../lib/plot.js";
import { autoAxis } from "../lib/axis.js";
import { simControls } from "../lib/sim-panel.js";
import { hue, TAU } from "../lib/wheel.js";
import { WEIGHT_COLOR } from "../lib/weights-bar.js";
import { initInfo } from "../lib/info.js";
import { describePlot, initA11y } from "../lib/a11y.js";
import { tccSummaries } from "../lib/summaries.js";

// d has bmm's default prior normal(0.5, 1) on the log link: the slider spans the mean +- 3 SD, the start is its median.
// kappa is fixed in tcc() and has no prior: the page's own range, 0.1 to 100 on a log slider; the start is bmm's example,
// a Laplace similarity that falls by a factor e over 20 degrees, 1 / deg2rad(20) = 2.86.
const D = [0.5, 1];
const KAPPA = { min: Math.log(0.1), max: Math.log(100) };
const START = { d: LOG.fromRange(D[0]), kappa: 2.86, shape: "laplace" };
const WINDOW = 20;
const NS = [12, 36, 72, 180, 360];   // the wheels of the across panel and the select

const $ = id => document.getElementById(id);
const pairs = { d: bindPair("tcc-d", "tcc-d-num", draw, LOG), kappa: bindPair("tcc-kappa", "tcc-kappa-num", draw, LOG) };
const inRange = (v, lo, hi) => Number.isFinite(v) && v >= lo && v <= hi;
const shapeOf = () => document.querySelector('input[name="tcc-shape"]:checked').value;
const nOf = () => +$("tcc-n_options").value;

// log P of one option per distance, from d, shape, kappa and the number of options; kept for the last handful of states,
// so the starting curve and the unchanged wheels of the across panel cost nothing.
const cache = new Map();
function logp(d, shape, kappa, n) {
  const key = `${d}|${shape}|${kappa}|${n}`;
  if (!cache.has(key)) {
    if (cache.size > 64) cache.delete(cache.keys().next().value);
    cache.set(key, tccLogpByDistance(d, tccSimilarity(shape, kappa, n)));
  }
  return cache.get(key);
}
const within = (lp, n) => tccStats(lp, n).within;

function problems(p) {
  const out = [];
  if (!inRange(p.d, 0, TCC_D_VALID_MAX)) out.push([["d"], `d must be a number from 0 to ${TCC_D_VALID_MAX}: above that the quadrature no longer sums the probabilities to 1.`]);
  if (!(p.kappa > 0 && Number.isFinite(p.kappa))) out.push([["kappa"], "kappa must be a number > 0."]);
  return out;
}

// The task: the colour wheel with the target at the top, and outside it the similarity of each option to the target
// (1 at the target, 0 opposite), drawn as a curve with a dot on every option where there are few enough to count.
const G = { cx: 220, cy: 192, R: 74, base: 96, rise: 70, W: 440, H: 384 };
const at = (r, a) => [G.cx + r * Math.sin(a), G.cy - r * Math.cos(a)];
function drawWheel(shape, kappa, n) {
  const svg = $("tcc-wheel"), f = tccSimilarity(shape, kappa, n);
  clear(svg);
  svg.setAttribute("viewBox", `0 0 ${G.W} ${G.H}`);
  el("text", { x: G.cx, y: 18, "text-anchor": "middle", class: "task-note" }, svg).textContent = "similarity to the target, outside the wheel";
  for (let k = 0; k < 90; k++) {
    const [x0, y0] = at(G.R, TAU * (k - 0.5) / 90), [x1, y1] = at(G.R, TAU * (k + 0.6) / 90);
    el("path", { d: `M${x0},${y0}A${G.R},${G.R} 0 0 1 ${x1},${y1}`, stroke: hue(TAU * k / 90), "stroke-width": 20, fill: "none" }, svg);
  }
  el("circle", { cx: G.cx, cy: G.cy, r: G.base, fill: "none", stroke: "#ccc", "stroke-width": 1.5 }, svg);
  const radius = a => G.base + G.rise * f[Math.abs(tccBin(a, n))];
  const pts = CIRC_X.map(a => at(radius(a), a));
  el("path", { d: pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join("") + "Z", fill: WEIGHT_COLOR.target, "fill-opacity": 0.18,
    stroke: WEIGHT_COLOR.target, "stroke-width": 3 }, svg);
  if (n <= 72) for (let o = -n / 2 + 1; o <= n / 2; o++) {
    const a = TAU * o / n, [x, y] = at(radius(a), a);
    el("circle", { cx: x, cy: y, r: n <= 36 ? 5 : 3, fill: WEIGHT_COLOR.target, stroke: "#fff", "stroke-width": 1 }, svg);
  }
  const [x0, y0] = at(G.R + 10, 0), [x1, y1] = at(G.base + G.rise + 8, 0);
  el("line", { x1: x0, y1: y0, x2: x1, y2: y1, stroke: "#222", "stroke-width": 3 }, svg);
  el("circle", { cx: x0, cy: y0 + 10, r: 15, fill: hue(0), stroke: "#222", "stroke-width": 4 }, svg);
  el("text", { x: G.cx, y: G.H - 6, "text-anchor": "middle", class: "task-note" }, svg).textContent =
    `${n} options, ${fmt(360 / n, n === 360 ? 0 : 1)}° apart; error = response − target`;
}

// The distribution over the options on a degree grid: the probability of the option each degree falls on.
const curve = (lp, n) => CIRC_X.map(x => Math.exp(lp[Math.abs(tccBin(x, n))]));

// Sample bars: the share of trials in bins of 10 degrees (the options themselves where they are further apart), per option.
function simBars(offsets, n) {
  const B = Math.min(36, n), m = n / B, count = new Array(B).fill(0), options = new Array(B).fill(0);
  const bin = o => (((Math.round(o / m) + B / 2) % B) + B) % B;
  for (let o = -n / 2 + 1; o <= n / 2; o++) options[bin(o)]++;
  for (const o of offsets) count[bin(o)]++;
  return count.map((k, i) => k / offsets.length / options[i]);
}

let wheelDrawn = null;
const densityAxis = autoAxis(draw), sim = simControls("tcc", draw);
function drawDensity(p, n, lp, lp0) {
  let bars;
  sim.text.hidden = !sim.on;
  if (sim.on) {
    const draws = tccSample(lp, n, sim.us), e = tccStats(lp, n), got = tccSampleStats(draws, n);
    bars = simBars(draws, n);
    sim.text.textContent = `Expected vs this sample of ${sim.n}: mean |error| ${fmt(e.meanAbs, 0)}° vs ${fmt(got.meanAbs, 0)}°, ` +
      `within ±${WINDOW}° ${fmt(e.within)} vs ${fmt(got.within)}.`;
  }
  circularPlot($("tcc-density"), {
    W: 500, H: 250, margin: { l: 64, r: 14, t: 10, b: 50 }, window: WINDOW / DEG, ylab: "Probability of the option", axis: densityAxis,
    series: [{ y: curve(lp0, n), color: WEIGHT_COLOR.target, dashed: true }, { y: curve(lp, n), color: WEIGHT_COLOR.target }],
    bars, marks: [{ at: 0, color: hue(0), label: 1 }]
  });
}

// The share within +-20 degrees across the wheels, now and at the starting values.
function drawAcross(p, nNow) {
  const now = NS.map(n => within(logp(p.d, p.shape, p.kappa, n), n)), start = NS.map(n => within(logp(START.d, START.shape, START.kappa, n), n));
  barPlot($("tcc-across"), {
    W: 500, H: 250, margin: { l: 64, r: 14, t: 10, b: 50 }, ylim: [0, 1], yticks: [0, 0.25, 0.5, 0.75, 1],
    categories: NS.map(String), xlab: "Options on the wheel (n_options)", ylab: `Share within ±${WINDOW}°`,
    groups: [{ values: now, color: WEIGHT_COLOR.target, label: "now" }, { values: start, color: WEIGHT_COLOR.guess, hatch: true, label: "start" }]
  });
  return { now, start };
}

function draw() {
  const t0 = performance.now();
  const p = { ...readParams(pairs), shape: shapeOf() }, bad = problems(p), n = nOf();
  const flagged = new Set(bad.flatMap(([fields]) => fields));
  for (const [k, pair] of Object.entries(pairs)) {
    pair.num.classList.toggle("ex-invalid", flagged.has(k));
    pair.num.setAttribute("aria-invalid", flagged.has(k));
  }
  for (const id of ["tcc-widget", "tcc-code"]) $(id).classList.toggle("ex-stale", bad.length > 0);
  $("tcc-par-hint").textContent = bad.map(([, msg]) => msg).join(" ") ||
    (p.d > 30 ? "d is above bmm's default d_max = 30: tcc() needs a larger d_max to fit it (see In bmm)." : "d and kappa: the sliders move in log units.");
  if (bad.length) return;
  const lp = logp(p.d, p.shape, p.kappa, n), lp0 = logp(START.d, START.shape, START.kappa, n);
  // The wheel depends on the similarity and the number of options alone: a drag of d leaves it, summary included, as it is.
  const wheelKey = `${p.shape}|${p.kappa}|${n}`;
  if (wheelKey !== wheelDrawn) {
    drawWheel(p.shape, p.kappa, n);
    describePlot($("tcc-wheel"), tccSummaries({ q: { d: p.d, kappa: p.kappa, shape: p.shape, n }, target: 0, within: 0, deg: WINDOW, ns: NS, across: [0, 0] })["tcc-wheel"]);
    wheelDrawn = wheelKey;
  }
  drawDensity(p, n, lp, lp0);
  const across = drawAcross(p, n), e = tccStats(lp, n);
  $("tcc-readout").textContent = `Now: the target's own option ${fmt(Math.exp(lp[0]), 3)}, ${fmt(e.within)} of responses within ±${WINDOW}° of the target ` +
    `(start: ${fmt(tccStats(lp0, n).within)}), mean |error| ${fmt(e.meanAbs, 0)}°. ` +
    `At d ${p.d} and this similarity, ${NS.map((m, i) => `${m} options: ${fmt(across.now[i])}`).join(", ")}.`;
  $("tcc-code").textContent = tccCode({ d: p.d, kappa: p.kappa, shape: p.shape, n_options: n }, sim.on ? { n: sim.n } : null, WINDOW);
  for (const [id, text] of Object.entries(tccSummaries({ q: { d: p.d, kappa: p.kappa, shape: p.shape, n }, target: Math.exp(lp[0]),
    within: e.within, deg: WINDOW, ns: NS, across: across.now }))) if (id !== "tcc-wheel") describePlot($(id), text);
  $("tcc-widget").dataset.redrawMs = (performance.now() - t0).toFixed(2);
}

$("tcc-reset").addEventListener("click", () => {
  setParams(pairs, START);
  for (const r of document.querySelectorAll('input[name="tcc-shape"]')) r.checked = r.value === START.shape;
  $("tcc-n_options").value = "360";
  sim.reset();
  draw();
});
$("tcc-copy").addEventListener("click", () => navigator.clipboard?.writeText($("tcc-code").textContent));
$("tcc-n_options").addEventListener("change", () => { densityAxis.reset(); draw(); });
for (const r of document.querySelectorAll('input[name="tcc-shape"]')) r.addEventListener("change", draw);

pairs.d.setBounds({ min: D[0] - 3 * D[1], max: D[0] + 3 * D[1], step: 0.05, scale: LOG });
pairs.kappa.setBounds({ min: KAPPA.min, max: KAPPA.max, step: 0.05, scale: LOG });
setParams(pairs, START);
// The starting curves of every wheel are computed once at load (and cached), so the first redraw and the dashed curves cost nothing.
for (const n of NS) logp(START.d, START.shape, START.kappa, n);
draw();
initInfo();
initA11y();
