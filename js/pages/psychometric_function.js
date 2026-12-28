// Page script for models/psychometric_function.qmd: the psychometric function under bmm's seven sigmoids, with the
// threshold and slope at a target P, and the proportions a constant-stimuli design would show.
import {
  PSYCHOMETRIC_SIGMOIDS, psychometricProb, xAt, thresholdAt, dpsychometric, lapseWH, shapePriors, RATE_PRIOR,
  designLevels, bandHalf
} from "../models/psychometric.js";
import { bindParams, readParams, setParams, fmt, rValue, LINEAR, LOG, LOGIT } from "../lib/widget.js";
import { linePlot, el, clear, marker, clipped } from "../lib/plot.js";
import { linspace } from "../lib/math.js";
import { SIGNAL } from "../lib/sdt-plot.js";
import { initInfo } from "../lib/info.js";
import { describePlot, initA11y } from "../lib/a11y.js";
import { psychometricSummaries } from "../lib/summaries.js";
import { simControls, pair } from "../lib/sim-panel.js";
import { levelSample } from "../lib/simulate.js";

// The intensity range this page assumes: bmm scales its default priors to the range of the data, so the sliders are the
// priors for these ranges (read with default_prior() on data that span them).
const RANGE = { linear: [0, 1], log: [0.01, 1] };
const NS = [10, 40, 160];            // trials per level shown as bands, and the sizes the simulate switch offers
const NS_STYLE = [{ color: "#CC79A7", shape: "diamond" }, { color: "#009E73", shape: "square" }, { color: "#D55E00", shape: "triangle" }];
const GREY = "#595959", CURVE = "#0072B2";
const TASK_NAMES = { yesno: "yes/no", "2afc": "2AFC", mafc: "m-AFC" };
const M_MIN = 3, M_MAX = 10;

const $ = id => document.getElementById(id);
const pairs = bindParams({
  midpoint: ["psy-midpoint", "psy-midpoint-num"], width: ["psy-width", "psy-width-num"],
  lapse: ["psy-lapse", "psy-lapse-num"], guess: ["psy-guess", "psy-guess-num"], m: ["psy-m", "psy-m-num"]
}, draw);
const sigmoid = () => $("psy-sigmoid").value;
const task = () => $("psy-task").value;
const logX = () => PSYCHOMETRIC_SIGMOIDS[sigmoid()].logX;
const range = () => RANGE[logX() ? "log" : "linear"];
const fam = () => (logX() ? "log" : "linear");

// Start values: the prior means for the assumed range, as 3 significant digits (what the boxes hold).
const startOf = f => {
  const pr = shapePriors(RANGE[f], f === "log"), rate = LOGIT.fromRange(RATE_PRIOR[0]);
  return { midpoint: f === "log" ? LOG.fromRange(pr.midpoint[0]) : pr.midpoint[0], width: LOG.fromRange(pr.width[0]), lapse: rate, guess: rate, m: 4 };
};

// Sliders for one family of sigmoids: the default prior's mean +- 3 SD on each parameter's link scale (bmm: midpoint
// identity, or log for the log-scale sigmoids; width log; guess and lapse logit).
function setBounds(f) {
  const pr = shapePriors(RANGE[f], f === "log"), span = (m, sd) => ({ min: m - 3 * sd, max: m + 3 * sd });
  pairs.midpoint.setBounds({ ...span(...pr.midpoint), step: f === "log" ? 0.02 : 0.01, scale: f === "log" ? LOG : LINEAR });
  pairs.width.setBounds({ ...span(...pr.width), step: 0.02, scale: LOG });
  for (const k of ["lapse", "guess"]) pairs[k].setBounds({ ...span(...RATE_PRIOR), step: 0.02, scale: LOGIT });
}

function problems(p, v) {
  const out = [];
  if (!Number.isFinite(p.midpoint) || (logX() && !(p.midpoint > 0))) out.push([["midpoint"], "psy-hint", logX() ? "midpoint must be a positive number for this sigmoid." : "midpoint must be a number."]);
  if (!(p.width > 0) || !Number.isFinite(p.width)) out.push([["width"], "psy-hint", "width must be positive."]);
  if (!(p.lapse >= 0 && p.lapse < 1)) out.push([["lapse"], "psy-hint", "lapse must be in [0, 1)."]);
  if (task() === "yesno" && !(p.guess >= 0 && p.guess < 1)) out.push([["guess"], "psy-hint", "guess must be in [0, 1)."]);
  if (task() === "mafc" && !(Number.isInteger(p.m) && p.m >= M_MIN && p.m <= M_MAX)) out.push([["m"], "psy-hint", `m must be a whole number from ${M_MIN} to ${M_MAX}.`]);
  if (!(v.p > 0 && v.p < 1)) out.push([[], "psy-p-hint", "P must be between 0 and 1."]);
  return out;
}

// The guess rate: a parameter in yes/no, a property of the task in forced choice.
const guessOf = p => (task() === "yesno" ? p.guess : task() === "2afc" ? 0.5 : 1 / p.m);

const plain3 = v => String(+v.toPrecision(3));   // for R code: ASCII digits and minus
const num3 = v => plain3(v).replace("-", "−");
const U = x => (logX() ? Math.log10(x) : x);   // the plotted axis: log10 intensity for the log-scale sigmoids
const Uinv = u => (logX() ? 10 ** u : u);

function axisSpec() {
  const [lo, hi] = range();
  return logX()
    ? { xlim: [U(lo), U(hi)], xticks: [-2, -1.5229, -1, -0.5229, 0], xtickLabels: ["0.01", "0.03", "0.1", "0.3", "1"], xlab: "Intensity (log scale)" }
    : { xlim: [lo, hi], xticks: [0, 0.25, 0.5, 0.75, 1], xtickLabels: ["0", "0.25", "0.5", "0.75", "1"], xlab: "Intensity" };
}

// One trial: a stimulus tile whose strength follows the intensity at the threshold marker (the midpoint where there is none).
function drawTiles(p, shown) {
  const svg = $("psy-tiles");
  clear(svg);
  svg.setAttribute("viewBox", "0 0 440 250");
  const [lo, hi] = range(), frac = Math.min(1, Math.max(0, (U(shown) - U(lo)) / (U(hi) - U(lo))));
  const t = task(), m = t === "yesno" ? 1 : t === "2afc" ? 2 : p.m, cols = Math.min(m, 5), size = 64, gap = 18;
  const x0 = (440 - cols * size - (cols - 1) * gap) / 2, y0 = m > 5 ? 28 : 56;
  const target = t === "yesno" ? 0 : Math.min(1, m - 1);
  for (let i = 0; i < m; i++) {
    const x = x0 + (i % 5) * (size + gap), y = y0 + Math.floor(i / 5) * (size + 40);
    const sig = i === target;
    el("rect", { x, y, width: size, height: size, rx: 10, fill: "#f3f4f7", stroke: "#a3adb7", "stroke-width": 2.5 }, svg);
    if (sig) el("rect", { x: x + 6, y: y + 6, width: size - 12, height: size - 12, rx: 6, fill: SIGNAL, "fill-opacity": (0.12 + 0.88 * frac).toFixed(2) }, svg);
    if (t !== "yesno") el("text", { x: x + size / 2, y: y + size + 22, "text-anchor": "middle", class: "task-note" }, svg).textContent = i + 1;
    if (sig) el("text", { x: x + size / 2, y: y + size + (t === "yesno" ? 22 : 44), "text-anchor": "middle", class: "sdt-note", fill: "#b04a00" }, svg).textContent = "stimulus";
  }
  const note = t === "yesno" ? "Was the stimulus there? yes / no" : t === "2afc" ? "Which interval held the stimulus?" : `Which of ${m} alternatives held the stimulus?`;
  el("text", { x: 220, y: 238, "text-anchor": "middle", class: "task-note" }, svg).textContent = note;
}

const sim = simControls("psy", draw, 7);

function drawCurve(P, thr, bracket, psiAt) {
  const svg = $("psy-curve"), ax = axisSpec(), [lo, hi] = range();
  const us = linspace(ax.xlim[0], ax.xlim[1], 161), xs = us.map(Uinv);
  const lower = P.guess, upper = 1 - P.lapse * (1 - P.guess);
  const midU = U(P.midpoint), mid = Number.isFinite(midU) && midU >= ax.xlim[0] && midU <= ax.xlim[1];
  const { sx, sy } = linePlot(svg, {
    W: 500, H: 300, margin: { l: 64, r: 10, t: 12, b: 50 }, ...ax, ylim: [0, 1], yticks: [0, 0.25, 0.5, 0.75, 1], ylab: "P(positive response)",
    series: [
      { x: ax.xlim, y: [lower, lower], color: "#9aa3ad", width: 2 },
      { x: ax.xlim, y: [upper, upper], color: "#9aa3ad", width: 2 },
      { x: us, y: xs.map(x => psychometricProb(x, P.midpoint, P.width, 0, 0, sigmoid())), color: GREY, dashed: true, width: 2.5 },
      { x: us, y: xs.map(psiAt), color: CURVE }
    ]
  });
  const paths = svg.querySelectorAll("path.series");
  paths[0].setAttribute("stroke-dasharray", "2 5"); paths[1].setAttribute("stroke-dasharray", "2 5");
  // the midpoint: F = 0.5
  if (mid) {
    el("line", { x1: sx(midU), x2: sx(midU), y1: sy(0), y2: sy(1), stroke: "#5a6472", "stroke-width": 2, "stroke-dasharray": "5 4", ...clipped(svg) }, svg);
    el("circle", { cx: sx(midU), cy: sy(psiAt(P.midpoint)), r: 6, fill: GREY, stroke: "#fff", "stroke-width": 2 }, svg);
  }
  // the width: F = 0.05 to 0.95, as a bracket along the bottom
  const [b0, b1] = bracket.map(U), y = sy(0.035);
  const clip = clipped(svg);
  el("line", { x1: sx(b0), x2: sx(b1), y1: y, y2: y, stroke: "#007353", "stroke-width": 3.5, ...clip }, svg);
  for (const b of [b0, b1]) el("line", { x1: sx(b), x2: sx(b), y1: y - 7, y2: y + 7, stroke: "#007353", "stroke-width": 3.5, ...clip }, svg);
  const lab = el("text", { x: Math.min(Math.max(sx((b0 + b1) / 2), sx(ax.xlim[0]) + 30), sx(ax.xlim[1]) - 30), y: y - 12, "text-anchor": "middle", class: "sdt-note", fill: "#007353", ...clip }, svg);
  lab.textContent = "width";
  // the threshold at P
  if (thr.threshold !== null) {
    const tu = U(thr.threshold);
    if (tu >= ax.xlim[0] && tu <= ax.xlim[1]) {
      el("line", { x1: sx(tu), x2: sx(tu), y1: sy(P.p), y2: sy(0), stroke: SIGNAL, "stroke-width": 2, "stroke-dasharray": "3 4" }, svg);
      el("line", { x1: sx(ax.xlim[0]), x2: sx(tu), y1: sy(P.p), y2: sy(P.p), stroke: SIGNAL, "stroke-width": 2, "stroke-dasharray": "3 4" }, svg);
      el("circle", { cx: sx(tu), cy: sy(P.p), r: 7, fill: "#fff", stroke: SIGNAL, "stroke-width": 3 }, svg);
    }
  }
  return { sx, sy };
}

// Sampled proportions at the design levels, marked on the curve and in the across panel (black dots).
function drawAcross(P, levels, probs, got, psiAt) {
  const svg = $("psy-across"), ax = axisSpec();
  const us = linspace(ax.xlim[0], ax.xlim[1], 121), uLevels = levels.map(U), off = (ax.xlim[1] - ax.xlim[0]) * 0.022;
  const { sx, sy } = linePlot(svg, {
    W: 500, H: 300, margin: { l: 64, r: 10, t: 12, b: 50 }, ...ax, ylim: [0, 1], yticks: [0, 0.25, 0.5, 0.75, 1], ylab: "Observed proportion",
    series: [{ x: us, y: us.map(u => psiAt(Uinv(u))), color: "#9fc9e6", width: 2.5 }]
  });
  NS.forEach((n, j) => {
    const { color, shape } = NS_STYLE[j], dx = (j - 1) * off;
    levels.forEach((_, i) => {
      const p = probs[i], h = bandHalf(p, n), x = sx(uLevels[i] + dx);
      el("line", { x1: x, x2: x, y1: sy(Math.max(0, p - h)), y2: sy(Math.min(1, p + h)), stroke: color, "stroke-width": 3.5 }, svg);
      marker(svg, shape, x, sy(p), 4.5, { fill: color, stroke: color });
    });
  });
  if (got) {
    const j = Math.max(0, NS.indexOf(sim.n)), dx = (j - 1) * off;
    levels.forEach((_, i) => el("circle", { cx: sx(uLevels[i] + dx), cy: sy(got[i]), r: 5, fill: "#000", stroke: "#fff", "stroke-width": 1.5 }, svg));
  }
  return { sx, sy };
}

function drawCode(P, v, thr, levels, shown) {
  const t = task(), m = P.m, N = sim.n;
  const pr = { midpoint: rValue(P.midpoint), width: rValue(P.width), lapse: rValue(P.lapse, true), guess: t === "yesno" ? rValue(P.guess, true) : t === "2afc" ? 0.5 : 1 / m };
  const x0 = rValue(shown), s = sigmoid();
  const k = Math.round(N * psychometricProb(x0, pr.midpoint, pr.width, pr.guess, pr.lapse, s));
  const guessArg = t === "yesno" ? "" : t === "2afc" ? ", guess = 0.5" : `, guess = 1 / ${m}`;
  const resp = t === "yesno" ? "n_yes" : "n_correct";
  const lg = logX();
  // a rate of 0 has no logit: bmm takes it fixed in the call, as `lapse = 0`, and does not estimate it
  const rateOnLogit = (name, v) => (v === 0 ? `${name} = 0 (no logit: pass ${name} = 0 in the call to fix it)` : `qlogis(${name}) = ${plain3(Math.log(v / (1 - v)))}`);
  const lines = [lg ? `log(midpoint) = ${plain3(Math.log(pr.midpoint))}` : `midpoint = ${plain3(pr.midpoint)}`, `log(width) = ${plain3(Math.log(pr.width))}`,
    rateOnLogit("lapse", pr.lapse), ...(t === "yesno" ? [rateOnLogit("guess", pr.guess)] : [])];
  const levelsR = levels.map(x => rValue(x)).join(", ");
  $("psy-code").textContent =
`library(bmm)   # psychometric_function() is available from bmm 1.5.0
model <- psychometric_function(response = "${resp}", intensity = "intensity", n_trials = "n_trials", sigmoid = "${s}"${guessArg})

# log likelihood of ${k} positive responses in ${N} trials at intensity ${x0}, the predicted count (${N} x psi, rounded)
dpsychometric_function(x = ${k}, intensity = ${x0}, midpoint = ${pr.midpoint}, width = ${pr.width},
                       guess = ${t === "yesno" ? pr.guess : t === "2afc" ? 0.5 : `1 / ${m}`}, lapse = ${pr.lapse}, n_trials = ${N}, sigmoid = "${s}", log = TRUE)

# bmm estimates ${lg ? "midpoint on the log scale, " : "midpoint as it is, "}width on the log scale and the rates on the logit scale; the values above, there:
#   ${lines.join(", ")}
${sim.on ? `
# simulate ${N} trials at each of the ${levels.length} intensities of a constant-stimuli design: the number of positive responses
rpsychometric_function(n = ${levels.length}, intensity = c(${levelsR}), midpoint = ${pr.midpoint}, width = ${pr.width},
                       guess = ${t === "yesno" ? pr.guess : t === "2afc" ? 0.5 : `1 / ${m}`}, lapse = ${pr.lapse}, n_trials = ${N}, sigmoid = "${s}")
` : ""}
# fit: one row per intensity and participant, with n_trials trials and the count of positive responses
# (or one row per trial with n_trials = 1, or no n_trials column)
fit <- bmm(formula = bmf(midpoint ~ 1, width ~ 1, lapse ~ 1${t === "yesno" ? ", guess ~ 1" : ""}), data = my_data, model = model)

# intensity at P = ${fmt(v.p, 2)} and the slope there: the page computes the closed form behind this call
psychometric_threshold(fit, p = ${rValue(v.p, true)})`;
  $("psy-code").dataset.logd = dpsychometric(k, N, x0, pr.midpoint, pr.width, pr.guess, pr.lapse, s);
}

function readout(P, thr, v, asym) {
  const u = thr.threshold === null
    ? `Threshold at P = ${fmt(v.p)}: undefined. The asymptotes are ${num3(asym[0])} and ${num3(asym[1])}, and no intensity gives ${fmt(v.p)}.`
    : `Threshold at P = ${fmt(v.p)}: intensity ${num3(thr.threshold)}; slope there ${num3(thr.slope)} per unit of intensity.`;
  $("psy-readout").innerHTML = `${u}<br>Midpoint (F = 0.5): P = ${fmt(P.psiMid)}.<br>Asymptotes ${num3(asym[0])} to ${num3(asym[1])}; ` +
    `the Wichmann–Hill lapse is ${num3(lapseWH(P.guess, P.lapse))}.`;
}

function draw() {
  const t0 = performance.now();
  const t = task(), s = sigmoid();
  for (const e of document.querySelectorAll(".psy-yesno-only")) e.hidden = t !== "yesno";
  for (const e of document.querySelectorAll(".psy-mafc-only")) e.hidden = t !== "mafc";
  const raw = readParams(pairs), v = { p: +$("psy-p").value };
  const bad = problems(raw, v);
  const flagged = new Set(bad.flatMap(([f]) => f));
  for (const [k, pr] of Object.entries(pairs)) { pr.num.classList.toggle("ex-invalid", flagged.has(k)); pr.num.setAttribute("aria-invalid", flagged.has(k)); }
  $("psy-p").classList.toggle("ex-invalid", !(v.p > 0 && v.p < 1)); $("psy-p").setAttribute("aria-invalid", !(v.p > 0 && v.p < 1));
  for (const id of ["psy-widget", "psy-code"]) $(id).classList.toggle("ex-stale", bad.length > 0);
  const lg = logX();
  $("psy-hint").textContent = `Sliders: bmm's prior mean ± 3 SD for intensities ${range().join(" to ")}. ` + (lg ? "midpoint and width: log scale. " : "width: log scale. ") + "lapse and guess: logit scale. The boxes show the values.";
  $("psy-p-hint").textContent = "";
  if (bad.length) { for (const [, hint, msg] of bad) $(hint).textContent = msg; sim.text.hidden = true; return; }
  const P = { midpoint: raw.midpoint, width: raw.width, lapse: raw.lapse, guess: guessOf(raw), m: raw.m, p: v.p };
  $("psy-guess-fixed").textContent = t === "2afc" ? "guess 0.5 (2AFC)" : t === "mafc" ? `guess 1 / ${raw.m} = ${num3(1 / raw.m)}` : "";
  $("psy-guess-fixed").hidden = t === "yesno";
  const psiAt = x => psychometricProb(x, P.midpoint, P.width, P.guess, P.lapse, s);
  P.psiMid = psiAt(P.midpoint);
  const asym = [P.guess, 1 - P.lapse * (1 - P.guess)];
  const thr = thresholdAt(v.p, P, s);
  const bracket = [xAt(0.05, P.midpoint, P.width, s), xAt(0.95, P.midpoint, P.width, s)];
  const shown = thr.threshold ?? P.midpoint;
  const levels = designLevels(range(), lg), probs = levels.map(psiAt);
  const got = sim.on ? levelSample(probs, sim.us) : null;
  drawTiles(raw, shown);
  readout(P, thr, v, asym);
  drawCurve(P, thr, bracket, psiAt);
  drawAcross(P, levels, probs, got, psiAt);
  if (got && sim.on) {
    sim.text.hidden = false;
    sim.text.textContent = `Expected (sample of ${sim.n} per level), left to right: ${levels.map((x, i) => pair(probs[i], got[i])).join(", ")}.`;
  } else sim.text.hidden = true;
  drawCode(P, v, thr, levels, shown);
  const sums = psychometricSummaries({ q: { task: t, m: raw.m, sigmoid: s }, range: range(), asym, p: v.p, thr, psiMid: P.psiMid, levels, probs, ns: NS, sampled: got });
  for (const [id, text] of Object.entries(sums)) describePlot($(id), text);
  $("psy-widget").dataset.redrawMs = (performance.now() - t0).toFixed(2);
}

// A change of family (linear to log-scale sigmoids) changes the axis and the ranges: sliders and values start again.
let family = null;
function onSigmoid() {
  if (family !== fam()) {
    family = fam();
    setBounds(family);
    const st = startOf(family);
    setParams(pairs, { midpoint: st.midpoint, width: st.width });
  }
  draw();
}
// The target P of the threshold follows the task until it is typed: 0.5 in yes/no, 0.75 in forced choice.
let pTyped = false;
function onTask() {
  if (!pTyped) $("psy-p").value = task() === "yesno" ? 0.5 : 0.75;
  draw();
}

$("psy-sigmoid").addEventListener("change", onSigmoid);
$("psy-task").addEventListener("change", onTask);
$("psy-p").addEventListener("input", () => { pTyped = true; draw(); });
$("psy-reset").addEventListener("click", () => {
  pTyped = false; sim.reset(); family = fam(); setBounds(family);
  setParams(pairs, startOf(family)); onTask();
});
$("psy-copy").addEventListener("click", () => navigator.clipboard?.writeText($("psy-code").textContent));
pairs.m.setBounds({ min: M_MIN, max: M_MAX, step: 1 });
family = fam();
setBounds(family);
setParams(pairs, startOf(family));
onTask();
initInfo();
initA11y();
