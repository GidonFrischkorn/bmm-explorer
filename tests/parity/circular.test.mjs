import { test } from "node:test";
import { loadFixture, assertClose } from "./helpers.mjs";
import { dmixture2p, dmixture3p, dimm, dsdm, c_bessel2sqrtexp, c_sqrtexp2bessel } from "../../js/models/circular.js";
import { integrateExp } from "../../js/lib/math.js";

const fx = loadFixture("circular");
const impl = { dmixture2p, dmixture3p, dimm, dsdm };
const tol = { dmixture2p: 1e-10, dmixture3p: 1e-10, dimm: 1e-10, dsdm: 1e-9 };   // dsdm: quadrature vs integrate()

for (const cell of fx.cells.filter(c => c.fn in impl)) {
  test(`${cell.fn}(${JSON.stringify(cell.args)}) matches bmm ${fx.bmm_version}`, () => {
    assertClose(impl[cell.fn](cell.x, cell.args), cell.logd, tol[cell.fn], cell.fn);
  });
}

// P(lo < x < hi) under dimm, the IMM page's across-set-size measure, against integrate() over bmm's dimm().
for (const cell of fx.cells.filter(c => c.fn === "dimm_mass")) {
  const { lo, hi, ...pars } = cell.args;
  test(`dimm mass on [${lo.toFixed(3)}, ${hi.toFixed(3)}] (${JSON.stringify(pars)}) matches bmm ${fx.bmm_version}`, () => {
    assertClose([integrateExp(x => dimm(x, pars), lo, hi)], [cell.mass], 1e-9, "dimm_mass");
  });
}

// The SDM's c converted between parametrizations over kappa (x), on the log scale.
const convert = { c_bessel2sqrtexp, c_sqrtexp2bessel };
for (const cell of fx.cells.filter(c => c.fn in convert)) {
  test(`${cell.fn}(c = ${cell.args.c}) over kappa ${cell.x[0]} to ${cell.x.at(-1)} matches bmm ${fx.bmm_version}`, () => {
    assertClose(cell.x.map(k => Math.log(convert[cell.fn](cell.args.c, k))), cell.value.map(Math.log), 1e-10, cell.fn);
  });
}

test("circular.json holds no cell the tests above skip", () => {
  const unknown = fx.cells.map(c => c.fn).filter(fn => !(fn in impl) && !(fn in convert) && fn !== "dimm_mass");
  if (unknown.length) throw new Error(`untested cells: ${[...new Set(unknown)].join(", ")}`);
});
