// The R code the TCC page prints at its current values: tcc_similarity(), dtcc(), tcc() and bmm(), every argument by
// name. Pure, so a test can run each call against bmm.
// p: { d, kappa, shape, n_options }; sim: null or { n } (trials to simulate); window in degrees.
export function tccCode(p, sim = null, window = 20) {
  const { d, kappa, shape, n_options: n } = p, half = n / 2;
  const dMax = d > 30 ? `, d_max = ${Math.ceil(2 * d / 10) * 10}` : "";
  return `library(bmm)
# the similarity of an option to the target at each distance 0, 1, ..., ${half} options: fixed, not estimated
similarity <- tcc_similarity(shape = "${shape}", kappa = ${kappa}, n_options = ${n})
# probability of the option each response error falls on, one error per option (radians)
x <- 2 * pi * (${-half + 1}:${half}) / ${n}
p <- dtcc(x = x, d = ${d}, similarity = similarity, n_options = ${n}, log = FALSE)
plot(x * 180 / pi, p, type = "h", xlab = "response error (degrees)", ylab = "probability of the option")
${sim ? `
# simulate ${sim.n} trials and summarise their response errors (radians): mean |error| and the share within +-${window} deg
n <- ${sim.n}
y <- rtcc(n = n, d = ${d}, similarity = similarity, n_options = ${n})
c(mean_abs = mean(abs(y)), within_${window} = mean(abs(y) <= ${window} * pi / 180))
` : ""}
# fit: one row per trial; resp_error is the response error in radians
model <- tcc(resp_error = "resp_error", similarity = similarity, n_options = ${n}, units = "radians"${dMax})
fit <- bmm(formula = bmf(d ~ 1), data = my_data, model = model)
# bmm estimates d on the log scale: the value above is log(d) = ${d > 0 ? Math.log(d).toFixed(2) : "-Inf"}.
# Take kappa from other data or from theory, not from this fit: a model that estimates the width of the similarity is sdm().`;
}
