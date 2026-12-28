import { test } from "node:test";
import assert from "node:assert/strict";
import { loadFixtureSince, assertClose, closeError } from "./helpers.mjs";
import { besselI01Scaled, logI0 } from "../../js/lib/math.js";
import { ezcdmMoments, ezcdmAngleMoments, dezcdm } from "../../js/models/ezcdm.js";

// ezcdm.json is written by bmm 1.5.0 and later (dezcdm()); for an older bmm the fixture tests are skipped, for a
// newer one a missing file fails (loadFixtureSince).
const fx = loadFixtureSince("ezcdm");
if (!fx) {
  test("ezcdm fixtures", { skip: "ezcdm.json absent: the bmm that wrote the fixtures predates dezcdm()" }, () => {});
} else {
  const cells = fn => {
    const out = fx.cells.filter(c => c.fn === fn);
    if (!out.length) throw new Error(`ezcdm.json: no ${fn} cells`);
    return out;
  };
  const relErr = (g, r) => closeError(g, r, r === 0 ? 1 : Math.abs(r));

  // The scaled Bessel functions against besselI(expon.scaled = TRUE), relative: they span 1e-6 to 1 and, scaled,
  // never overflow. R's own routine is good to a few 1e-16; the port is held to 1e-13.
  test(`besselI01Scaled matches besselI(expon.scaled = TRUE) of bmm ${fx.bmm_version}'s R`, () => {
    const c = cells("ezcdm_bessel")[0];
    c.args.kappa.forEach((k, j) => {
      const { i0, i1 } = besselI01Scaled(k);
      assert.ok(relErr(i0, c.i0[j]) <= 1e-13, `I0 at ${k}: ${i0}, R ${c.i0[j]}`);
      assert.ok(relErr(i1, c.i1[j]) <= 1e-13, `I1 at ${k}: ${i1}, R ${c.i1[j]}`);
    });
  });

  // The angle summaries' variances rest on A2 = I2 / I0 and R = I1 / I0 (relative 1e-10; A2 is small at small kappa).
  test("ezcdmAngleMoments: R and A2 match besselI", () => {
    const c = cells("ezcdm_bessel")[0];
    c.args.kappa.forEach((k, j) => {
      const m = ezcdmAngleMoments({ drift: k, bound: 1 }, 1);
      assert.ok(relErr(m.R, c.i1[j] / c.i0[j]) <= 1e-10, `R at ${k}`);
      assert.ok(relErr(m.A2, c.i2[j] / c.i0[j]) <= 1e-10, `A2 at ${k}: ${m.A2}, R ${c.i2[j] / c.i0[j]}`);
    });
  });

  // The moments: kappa, log I0, R, MRT on the absolute 1e-10 scale (log I0 reaches 1e4 at kappa 1e4, so it is held
  // relative above 1 like the other large values); VRT, k3 and k4 relative to |value|, as for ezdm, because they run
  // from 1e-30 to 1e5 and bmm's own closed forms lose digits to cancellation just below the switch at kappa 100.
  for (const cell of cells("ezcdm_moments")) {
    test(`ezcdm moments(${JSON.stringify({ bound: cell.args.bound, ndt: cell.args.ndt, n: cell.args.drift.length })}, drift ${cell.args.drift[0]}...) match bmm ${fx.bmm_version}`, () => {
      const got = cell.args.drift.map(drift => ezcdmMoments({ ...cell.args, drift }));
      for (const [k, ref] of Object.entries(cell.moments)) {
        assert.equal(got.length, ref.length, `${k}: length`);
        got.forEach((g, i) => {
          const e = ["VRT", "k3", "k4"].includes(k) ? relErr(g[k === "kappa" ? "kappa" : k], ref[i])
            : closeError(g[k === "log_I0" ? "logI0" : k], ref[i], Math.max(1, Math.abs(ref[i])));
          assert.ok(e <= 1e-10, `${k} at drift ${cell.args.drift[i]}, bound ${cell.args.bound}: ${g[k === "log_I0" ? "logI0" : k]}, bmm ${ref[i]}, error ${e.toExponential(2)}`);
        });
      }
    });
  }

  // dezcdm(): 1e-10 on the log scale where the observed statistics are within 3 SE of the expected ones (|z| of the
  // variance on its log scale, sqrt(2 / (n - 1)), and of the mean, sqrt(VRT / n)). Farther out the log density is
  // ill-conditioned in VRT: bmm's R-based VRT = (bound / drift)^2 (R^2 - 1 + 2 R / kappa) cancels by a factor of 30 at
  // kappa 0.4 and carries a relative error of 5e-15 (bmm 6.8e-15, the port 4.4e-15, opposite signs, against a 50-digit
  // reference), which the Gamma term multiplies by d log f / d log VRT, up to 3e4 at 8 SE (n = 500). Those points are
  // held to 1e-9 (the largest error measured is 3.1e-10) instead of 1e-10, and are listed in the failure message.
  for (const cell of cells("dezcdm")) {
    test(`dezcdm(${cell.args.version}, drift ${cell.args.drift}, bound ${cell.args.bound}, ndt ${cell.args.ndt}, driftangle ${cell.args.driftangle}) matches bmm ${fx.bmm_version}`, () => {
      const a = cell.args, m = ezcdmMoments(a);
      a.n_trials.forEach((n, i) => {
        const got = dezcdm({ ...a, mean_angle: a.mean_angle[i], var_angle: a.var_angle[i], mean_rt: a.mean_rt[i], var_rt: a.var_rt[i], n_trials: n });
        const z = Math.max(Math.abs(Math.log(a.var_rt[i] / m.VRT)) / Math.sqrt(2 / (n - 1)), Math.abs(a.mean_rt[i] - m.MRT) / Math.sqrt(m.VRT / n));
        const tol = z <= 3 ? 1e-10 : 1e-9;
        assert.ok(closeError(got, cell.logd[i]) <= tol, `observation ${i} (${z.toFixed(1)} SE out): ${got}, bmm ${cell.logd[i]}, error ${Math.abs(got - cell.logd[i]).toExponential(2)} > ${tol}`);
      });
    });
  }
}

// The variances behind the page's mean-cosine band, independent of any bmm function: Var cos and Var sin of one von Mises
// angle by Simpson's rule over the circle (smooth and periodic, so 4000 steps are exact to rounding), divided by n.
test("ezcdmAngleMoments: varCos and varSin match quadrature of the von Mises density", () => {
  const N = 4000, h = 2 * Math.PI / N, w = i => (i === 0 || i === N ? 1 : i % 2 ? 4 : 2) * h / 3;
  for (const [drift, bound] of [[0.01, 1], [0.5, 1], [1.65, 1.65], [3, 3.3], [10, 5]]) {
    const k = drift * bound, E = f => Array.from({ length: N + 1 }, (_, i) => {
      const x = -Math.PI + i * h;
      return w(i) * f(x) * Math.exp(k * Math.cos(x) - Math.log(2 * Math.PI) - logI0(k));
    }).reduce((a, b) => a + b, 0);
    const Ec = E(Math.cos), varCos = E(x => Math.cos(x) ** 2) - Ec * Ec, varSin = E(x => Math.sin(x) ** 2);
    for (const n of [1, 7]) {
      const m = ezcdmAngleMoments({ drift, bound }, n);
      assert.ok(Math.abs(m.varCos - varCos / n) <= 1e-9 && Math.abs(m.varSin - varSin / n) <= 1e-9, `kappa ${k}, n ${n}: ${m.varCos}, ${m.varSin} vs ${varCos / n}, ${varSin / n}`);
    }
  }
});
