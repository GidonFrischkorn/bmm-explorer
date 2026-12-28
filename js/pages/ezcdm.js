// Page script for models/ezcdm.qmd: the EZ circular diffusion model, versions "3par" and "4par". The page shows the
// disk of the circular diffusion model (the parameters as lengths and an angle), the four summary statistics the
// parameters predict, how far the observed ones scatter with the number of trials, and dezcdm() for the call in the
// In bmm section.
import { ezcdmMoments, ezcdmAngleMoments, dezcdm } from "../models/ezcdm.js";
import { dvonmises, linspace } from "../lib/math.js";
import { bindParams, readParams, setParams, fmt, rValue, LINEAR, LOG } from "../lib/widget.js";
import { el, clear, scales } from "../lib/plot.js";
import { timeAxis, BLUE, GREY } from "../lib/rt-plot.js";
import { niceAxis } from "../lib/axis.js";
import { initInfo } from "../lib/info.js";
import { describePlot, initA11y } from "../lib/a11y.js";

// bmm's default priors for ezcdm(), [mean, sd, scale, step] on the link scale; the sliders span mean +- 3 SD and start
// at the means. driftangle has the identity link and a normal(0, 1) prior: -3 to 3 radians.
const PRIOR = { drift: [0.5, 1, LOG, 0.02], bound: [0.5, 1, LOG, 0.02], ndt: [-1.5, 0.5, LOG, 0.02], driftangle: [0, 1, LINEAR, 0.05] };
const START = { ...Object.fromEntries(Object.entries(PRIOR).map(([k, [m, , sc]]) => [k, sc.fromRange(m)])), n_trials: 100 };
const N_MAX = 500, N_GRID = Array.from({ length: 41 }, (_, i) => Math.round(3 * (N_MAX / 3) ** (i / 40)));

const $ = id => document.getElementById(id);
const pairs = bindParams({ ...Object.fromEntries(Object.keys(PRIOR).map(k => [k, [`ezcdm-${k}`, `ezcdm-${k}-num`]])),
  n_trials: ["ezcdm-n", "ezcdm-n-num"] }, draw);
for (const [k, [m, sd, scale, step]] of Object.entries(PRIOR)) pairs[k].setBounds({ min: m - 3 * sd, max: m + 3 * sd, step, scale });
const versionInputs = [...document.querySelectorAll('input[name="ezcdm-version"]')];
const version = () => versionInputs.find(r => r.checked).value;

// [field, message] for each value the model is not defined at. dezcdm() needs n_trials > 2.
const problems = (p, v) => [
  ["drift", p.drift > 0, "drift positive"], ["bound", p.bound > 0, "bound positive"], ["ndt", p.ndt > 0, "ndt positive"],
  ["driftangle", v === "3par" || Number.isFinite(p.driftangle), "driftangle a number"],
  ["n_trials", Number.isInteger(p.n_trials) && p.n_trials >= 3 && p.n_trials <= N_MAX, `n_trials a whole number 3–${N_MAX}`]
].filter(([, ok]) => !ok).map(([k, , msg]) => [k, msg]);

// The four statistics the parameters predict: mean_angle = driftangle, var_angle = 1 - R (the resultant length R of
// the von Mises angles), mean_rt = MRT, var_rt = VRT.
const stats = p => {
  const m = ezcdmMoments(p);
  return { ...m, mean_angle: p.driftangle, var_angle: 1 - m.R, mean_rt: m.MRT, var_rt: m.VRT, sd_rt: Math.sqrt(m.VRT) };
};

const W = 500, H = 300, TAU = 2 * Math.PI;
const at = (cx, cy, r, th) => [cx + r * Math.cos(th), cy - r * Math.sin(th)];

// The disk: the start at the centre, the boundary a circle of radius bound, the drift a vector of length drift (the
// same units as the radius) at the angle driftangle from the target direction (to the right). Nothing is simulated.
function drawDisk(p) {
  const svg = $("ezcdm-task");
  clear(svg);
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  const cx = W / 2, cy = H / 2 + 4, ext = Math.max(p.bound, p.drift) * 1.12, u = 118 / ext, R = p.bound * u, L = p.drift * u;
  el("circle", { cx, cy, r: R, fill: "#f6f8fa", stroke: "#222", "stroke-width": 3 }, svg);
  el("line", { x1: cx, y1: cy, x2: cx + R + 12, y2: cy, stroke: "#999", "stroke-width": 2, "stroke-dasharray": "3 5" }, svg);
  el("text", { x: cx + R + 14, y: cy + 6, class: "task-note" }, svg).textContent = "target";
  // drift vector with an arrow head
  const [x1, y1] = at(cx, cy, L, p.driftangle), th = p.driftangle, head = Math.min(16, L * 0.5);
  el("line", { x1: cx, y1: cy, x2: x1, y2: y1, stroke: BLUE, "stroke-width": 4.5 }, svg);
  const side = s => at(x1, y1, head, th + Math.PI + s * 0.45);
  el("path", { d: `M${x1},${y1}L${side(1).join(",")}L${side(-1).join(",")}Z`, fill: BLUE }, svg);
  el("circle", { cx, cy, r: 4.5, fill: "#222" }, svg);
  // the angle between target and drift
  if (Math.abs(p.driftangle) > 0.02) {
    const r = Math.min(34, Math.max(14, 0.4 * Math.min(R, L))), [ax, ay] = at(cx, cy, r, th), sweep = th > 0 ? 0 : 1;
    el("path", { d: `M${cx + r},${cy}A${r},${r} 0 ${Math.abs(th) > Math.PI ? 1 : 0} ${sweep} ${ax},${ay}`, fill: "none", stroke: "#222", "stroke-width": 2 }, svg);
  }
  el("text", { x: 12, y: 24, class: "task-note" }, svg).textContent = `bound ${fmt(p.bound, 2)} (radius)`;
  el("text", { x: 12, y: 48, class: "task-note" }, svg).textContent = `drift ${fmt(p.drift, 2)} (length)`;
  el("text", { x: 12, y: 72, class: "task-note" }, svg).textContent = `driftangle ${fmt(p.driftangle, 2)} rad`;
}

// Panel 1: the von Mises density of the response angle (mean driftangle, concentration kappa = bound * drift); panel 2:
// the response time as in the ezdm page: ndt in grey, the mean decision time coloured, +-1 SD around the mean rt.
function drawStats(p, s, ref, axis) {
  const svg = $("ezcdm-stats");
  clear(svg);
  const m = { l: 110, r: 16 };
  const ax = scales({ W, H, margin: { ...m, t: 0, b: 0 }, xlim: [-Math.PI, Math.PI], ylim: [0, 1] }).sx;
  const top = 22, hgt = 92, base = top + 14 + hgt;
  const xs = linspace(-Math.PI, Math.PI, 181), dens = x => Math.exp(dvonmises(x, 0, s.kappa));
  const peak = Math.max(...xs.map(x => dens(x - p.driftangle))), refPeak = Math.max(...xs.map(x => dens(x)));
  const top1 = Math.max(peak, refPeak, 1 / TAU * 1.0001);
  const sy = d => base - (d / (top1 * 1.05)) * hgt;
  el("text", { x: m.l - 10, y: top + 56, "text-anchor": "end", class: "tick" }, svg).textContent = "angle";
  const wrapD = x => Math.atan2(Math.sin(x), Math.cos(x));
  el("path", { d: xs.map((x, i) => `${i ? "L" : "M"}${ax(x).toFixed(1)},${sy(dens(wrapD(x - p.driftangle))).toFixed(1)}`).join(""),
    fill: "none", stroke: BLUE, "stroke-width": 3 }, svg);
  const dash = x => el("line", { x1: ax(x), x2: ax(x), y1: base - hgt - 6, y2: base, stroke: "#222", "stroke-width": 2.5, "stroke-dasharray": "5 4" }, svg);
  dash(ref.mean_angle);
  el("line", { x1: ax(wrapD(p.driftangle)), x2: ax(wrapD(p.driftangle)), y1: base - hgt - 6, y2: base, stroke: "#222", "stroke-width": 2.5 }, svg);
  el("line", { x1: ax(-Math.PI), x2: ax(Math.PI), y1: base, y2: base, stroke: "#999", "stroke-width": 1.5 }, svg);
  [[-Math.PI, "−π"], [-Math.PI / 2, "−π/2"], [0, "0"], [Math.PI / 2, "π/2"], [Math.PI, "π"]].forEach(([v, t]) => {
    el("line", { x1: ax(v), x2: ax(v), y1: base, y2: base + 6, stroke: "#999", "stroke-width": 1.5 }, svg);
    el("text", { x: ax(v), y: base + 24, "text-anchor": "middle", class: "tick" }, svg).textContent = t;
  });
  el("text", { x: ax(Math.PI), y: top - 2, "text-anchor": "end", class: "tick" }, svg).textContent =
    `mean_angle ${fmt(wrapD(p.driftangle), 2)} rad, var_angle ${fmt(s.var_angle, 2)}`;
  // response time
  const tx = scales({ W, H, margin: { ...m, t: 0, b: 0 }, xlim: axis.xlim, ylim: [0, 1] }).sx;
  const y = base + 52, sd = s.sd_rt;
  el("text", { x: m.l - 10, y: y + 24, "text-anchor": "end", class: "tick" }, svg).textContent = "rt";
  el("rect", { x: tx(0), y: y + 8, width: tx(p.ndt) - tx(0), height: 24, class: "rt-ndt" }, svg);
  el("rect", { x: tx(p.ndt), y: y + 8, width: Math.max(0, tx(s.mean_rt) - tx(p.ndt)), height: 24, fill: BLUE, "fill-opacity": 0.85 }, svg);
  const left = Math.max(0, s.mean_rt - sd);
  el("path", { d: `M${tx(left)},${y + 20}H${tx(s.mean_rt + sd)}${left > 0 ? `M${tx(left)},${y + 12}V${y + 28}` : ""}M${tx(s.mean_rt + sd)},${y + 12}V${y + 28}`,
    stroke: "#222", "stroke-width": 2.5, fill: "none" }, svg);
  el("line", { x1: tx(ref.mean_rt), x2: tx(ref.mean_rt), y1: y + 2, y2: y + 38, stroke: "#222", "stroke-width": 2.5, "stroke-dasharray": "5 4" }, svg);
  el("text", { x: tx(axis.xlim[1]), y: y + 2, "text-anchor": "end", class: "tick" }, svg).textContent =
    `mean_rt ${fmt(s.mean_rt, 2)} s, SD ${fmt(sd, 2)} s`;
  const yAxis = y + 46;
  el("line", { x1: tx(axis.xlim[0]), x2: tx(axis.xlim[1]), y1: yAxis, y2: yAxis, stroke: "#999", "stroke-width": 1.5 }, svg);
  axis.xticks.forEach(v => {
    el("line", { x1: tx(v), x2: tx(v), y1: yAxis, y2: yAxis + 6, stroke: "#999", "stroke-width": 1.5 }, svg);
    el("text", { x: tx(v), y: yAxis + 26, "text-anchor": "middle", class: "tick" }, svg).textContent = String(v);
  });
  el("text", { x: (m.l + W - m.r) / 2, y: yAxis + 52, "text-anchor": "middle", class: "axis-label" }, svg).textContent = "rt (s)";
  svg.setAttribute("viewBox", `0 0 ${W} ${yAxis + 60}`);
}

// Round ticks for [lo, hi] (about 3 to 5 of them); the limits are the outer ticks.
function ticksFor(lo, hi) {
  const raw = (hi - lo) / 3.5, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(k => k * mag).find(k => k >= raw);
  const a = Math.floor(lo / step + 1e-9), b = Math.ceil(hi / step - 1e-9);
  const dig = Math.max(0, -Math.floor(Math.log10(step) + 1e-9) + (step / mag === 2.5 ? 1 : 0));
  return { ylim: [a * step, b * step], yticks: Array.from({ length: b - a + 1 }, (_, i) => +((a + i) * step).toFixed(dig)) };
}

// The bands of what one cell of n_trials trials would show, +-2 SD around the prediction: the mean cosine of the
// angles about driftangle, (1 - var_angle) cos(mean_angle - driftangle), mean R and variance varCos / n; and the mean rt,
// mean MRT and variance VRT / n. Both are exact moments of the sampling distributions dezcdm() scores.
const bandsOf = (p, s) => {
  const a = ezcdmAngleMoments(p, 1);
  return {
    cos: { centre: s.R, half: N_GRID.map(n => 2 * Math.sqrt(a.varCos / n)), now: 2 * Math.sqrt(a.varCos / p.n_trials) },
    rt: { centre: s.MRT, half: N_GRID.map(n => 2 * Math.sqrt(s.VRT / n)), now: 2 * Math.sqrt(s.VRT / p.n_trials) }
  };
};

function drawAcross(p, s, b) {
  const svg = $("ezcdm-across");
  clear(svg);
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  const m = { l: 64, r: 12 }, lx = n => Math.log(n);
  const panel = (t, bm, ylim, yticks, ylab) => {
    const sc = scales({ W, H, margin: { ...m, t, b: bm }, xlim: [lx(3), lx(N_MAX)], ylim });
    yticks.forEach(v => {
      el("line", { x1: sc.sx(lx(3)), x2: sc.sx(lx(N_MAX)), y1: sc.sy(v), y2: sc.sy(v), class: "grid" }, svg);
      el("text", { x: m.l - 8, y: sc.sy(v) + 6, "text-anchor": "end", class: "tick" }, svg).textContent = String(+v.toFixed(3)).replace("-", "−");
    });
    el("text", { x: 16, y: (sc.sy(ylim[0]) + sc.sy(ylim[1])) / 2, "text-anchor": "middle", class: "axis-label",
      transform: `rotate(-90 16 ${(sc.sy(ylim[0]) + sc.sy(ylim[1])) / 2})` }, svg).textContent = ylab;
    return sc;
  };
  const band = (sc, { centre, half }, [ymin, ymax], color) => {
    const pt = (n, y) => sc.sx(lx(n)).toFixed(1) + "," + sc.sy(Math.min(ymax, Math.max(ymin, y))).toFixed(1);
    const up = N_GRID.map((n, i) => pt(n, centre + half[i])), lo = N_GRID.map((n, i) => pt(n, centre - half[i])).reverse();
    el("path", { d: "M" + up.join("L") + "L" + lo.join("L") + "Z", fill: color, "fill-opacity": 0.22, stroke: color, "stroke-width": 1.5 }, svg);
    el("line", { x1: sc.sx(lx(3)), x2: sc.sx(lx(N_MAX)), y1: sc.sy(centre), y2: sc.sy(centre), stroke: color, "stroke-width": 2.5 }, svg);
  };
  // The cosine's panel: the limits keep to the band's extremes at n_trials 3 and to [-1, 1], the range of a mean cosine.
  const c = ticksFor(Math.max(-1, b.cos.centre - b.cos.half[0]), Math.min(1, b.cos.centre + b.cos.half[0]));
  const cSc = panel(14, 178, [Math.max(-1, c.ylim[0]), Math.min(1, c.ylim[1])], c.yticks.filter(v => v >= -1 && v <= 1), "mean cosine");
  band(cSc, b.cos, [Math.max(-1, c.ylim[0]), Math.min(1, c.ylim[1])], GREY);
  const r = ticksFor(Math.max(0, b.rt.centre - b.rt.half[0]), b.rt.centre + b.rt.half[0]);
  const rSc = panel(146, 50, r.ylim, r.yticks, "mean rt (s)");
  band(rSc, b.rt, r.ylim, BLUE);
  [3, 10, 30, 100, 300].forEach(n => {
    el("text", { x: rSc.sx(lx(n)), y: H - 26, "text-anchor": "middle", class: "tick" }, svg).textContent = String(n);
  });
  el("text", { x: (m.l + W - m.r) / 2, y: H - 2, "text-anchor": "middle", class: "axis-label" }, svg).textContent = "n_trials (log scale)";
  el("line", { x1: rSc.sx(lx(p.n_trials)), x2: rSc.sx(lx(p.n_trials)), y1: 10, y2: H - 46, stroke: "#222", "stroke-width": 2, "stroke-dasharray": "2 4", "stroke-linecap": "round" }, svg);
}

// R code: plain ASCII digits and minus, so the snippet pastes into R unchanged. The statistics are rounded as printed
// before dezcdm() runs, so the comment is what R returns for the printed call. The log density of the page's own
// computation is also in data-logd, for the checks that compare it with R.
function drawCode(p, s, v) {
  const n = p.n_trials, four = v === "4par";
  const pr = { drift: rValue(p.drift), bound: rValue(p.bound), ndt: rValue(p.ndt), driftangle: rValue(p.driftangle) };
  const obs = { mean_angle: rValue(s.mean_angle), var_angle: rValue(Math.min(1, Math.max(0, s.var_angle))), mean_rt: +s.mean_rt.toFixed(3), var_rt: rValue(s.var_rt) };
  const ll = dezcdm({ ...obs, n_trials: n, ...pr, driftangle: four ? pr.driftangle : 0 });
  $("ezcdm-code").dataset.logd = ll;
  const da = four ? `, driftangle = ${pr.driftangle}` : "";
  $("ezcdm-code").textContent =
`library(bmm)
model <- ezcdm(mean_angle = "mean_angle", var_angle = "var_angle", mean_rt = "mean_rt", var_rt = "var_rt",
               n_trials = "n_trials", version = "${v}")

# the four statistics of one cell from trial-level data (angle in radians, rt in seconds; target optional)
stats <- ezcdm_summary_stats(angle = my_trials$angle, rt = my_trials$rt, target = my_trials$target, radians = TRUE, method = "simple")

# log likelihood of one cell's summary statistics; here the predicted values (var_angle: 1 - R) for ${n} trials
dezcdm(mean_angle = ${obs.mean_angle}, var_angle = ${obs.var_angle}, mean_rt = ${obs.mean_rt}, var_rt = ${obs.var_rt}, n_trials = ${n},
       drift = ${pr.drift}, bound = ${pr.bound}, ndt = ${pr.ndt}${da}, log = TRUE)
# ${ll.toFixed(4)}

# fit: one row per participant and condition with the summary statistics
fit <- bmm(formula = bmf(drift ~ 1, bound ~ 1, ndt ~ 1${four ? ", driftangle ~ 1" : ""}), data = my_data, model = model)`;
}

function summaries(p, s, b, v) {
  const f = (x, d = 2) => fmt(x, d);
  return {
    "ezcdm-task": `The disk of the circular diffusion model: the start at the centre, the boundary a circle of radius ${f(p.bound)}, the drift a vector of length ${f(p.drift)} at ${f(p.driftangle)} radians from the target direction.`,
    "ezcdm-stats": `Predicted summary statistics: mean_angle ${f(p.driftangle)} radians, var_angle ${f(s.var_angle)} (von Mises concentration ${f(s.kappa)}), mean_rt ${f(s.mean_rt)} s with SD ${f(s.sd_rt)} s, of which ndt ${f(p.ndt)} s.`,
    "ezcdm-across": `Across trial counts, 3 to ${N_MAX} trials. At ${p.n_trials} trials the observed mean cosine of the angles is ${f(s.R, 3)} plus or minus ${f(b.cos.now, 3)}, and the observed mean response time ${f(s.mean_rt, 3)} s plus or minus ${f(b.rt.now, 3)} s (two standard deviations). Both bands narrow with the square root of the number of trials.`
  };
}

function draw() {
  const t0 = performance.now();
  const v = version(), p = readParams(pairs), bad = problems(p, v);
  for (const e of document.querySelectorAll(".ezcdm-4par-only")) e.hidden = v !== "4par";
  for (const [k, pair] of Object.entries(pairs)) {
    const off = bad.some(([f]) => f === k);
    pair.num.classList.toggle("ex-invalid", off);
    pair.num.setAttribute("aria-invalid", off);
  }
  for (const id of ["ezcdm-widget", "ezcdm-code"]) $(id).classList.toggle("ex-stale", bad.length > 0);
  $("ezcdm-hint").textContent = bad.length ? `Needed: ${bad.map(([, msg]) => msg).join(", ")}.`
    : `drift, bound, ndt: log scale${v === "4par" ? "; driftangle: radians" : ""}. The boxes show the values.`;
  if (bad.length) return;
  const q = v === "3par" ? { ...p, driftangle: 0 } : p;
  const s = stats(q), ref = stats({ ...START, n_trials: p.n_trials });
  const axis = timeAxis(Math.max(s.mean_rt + 2 * s.sd_rt, ref.mean_rt + 2 * ref.sd_rt), null);
  drawDisk(q);
  drawStats(q, s, ref, axis);
  const b = bandsOf(q, s);
  drawAcross(q, s, b);
  drawCode(q, s, v);
  for (const [id, text] of Object.entries(summaries(q, s, b, v))) describePlot($(id), text);
  $("ezcdm-widget").dataset.redrawMs = (performance.now() - t0).toFixed(2);
}

versionInputs.forEach(i => i.addEventListener("change", draw));
$("ezcdm-reset").addEventListener("click", () => { setParams(pairs, START); draw(); });
$("ezcdm-copy").addEventListener("click", () => navigator.clipboard?.writeText($("ezcdm-code").textContent));
pairs.n_trials.setBounds({ min: 3, max: N_MAX, step: 1 });
setParams(pairs, START);
draw();
initInfo();
initA11y();
