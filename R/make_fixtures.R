#!/usr/bin/env Rscript
# Writes the parity fixtures from the installed bmm. Usage: Rscript R/make_fixtures.R <out_dir> [<warnings_file>]
# The grids are literal and small; they cover the slider ranges the pages expose and the corners
# where a port is weakest (kappa near 0 and above 100, probabilities near 0 and 1, counts of 0).
args <- commandArgs(trailingOnly = TRUE)
out <- if (length(args)) args[1] else "tests/parity/fixtures"
dir.create(out, showWarnings = FALSE, recursive = TRUE)
# With a second argument, each warning that is not muffled on the way up (suppressWarnings(), also inside bmm,
# hides it) is appended to that file as it is raised, so the file holds those up to an error; empty means none.
# A line is the deparsed call (empty for call. = FALSE), a tab, the message, with tabs and line breaks folded to
# a space and trimmed at the ends. bmm announces a deprecation (and a form that becomes an error in the next minor
# release) only by the text of a warning, with no condition class: .github/workflows/oracle.yml matches the
# message field and fails the develop job on it, before the release that removes the form breaks the fixtures.
if (length(args) > 1) {
  warnings_file <- args[2]
  dir.create(dirname(warnings_file), showWarnings = FALSE, recursive = TRUE)
  invisible(file.create(warnings_file))
  one_line <- function(s)
    trimws(gsub("[ \t\r\n]*[\t\r\n][ \t\r\n]*", " ", iconv(s, "", "UTF-8", sub = "byte"), useBytes = TRUE))
  # The handler never raises: a message that is not valid UTF-8 or a file that cannot be written costs the line,
  # not the run.
  globalCallingHandlers(warning = function(w) tryCatch({
    call <- conditionCall(w)
    cat(if (is.null(call)) "" else one_line(deparse1(call)), "\t", one_line(conditionMessage(w)), "\n",
        sep = "", file = warnings_file, append = TRUE)
  }, error = function(e) NULL))
}
suppressPackageStartupMessages(library(bmm))
# R's default generators, named so that a user setting (.Rprofile, RNGversion()) cannot change the sampled cells
RNGkind("Mersenne-Twister", "Inversion", "Rejection")
version <- as.character(packageVersion("bmm"))
has <- function(fn) exists(fn, asNamespace("bmm"), inherits = FALSE)
# A function bmm ships from version `since` on. Its fixture is skipped only for an older bmm; a newer bmm
# without it stops the script, so a lost or renamed function cannot pass as a skipped fixture.
has_since <- function(fn, since) {
  if (has(fn)) return(TRUE)
  if (package_version(version) >= since) stop(sprintf("bmm %s has no %s(), which bmm ships from %s on", version, fn, since))
  FALSE
}
# 17 significant digits: a double reads back as the value bmm computed. digits = NA keeps 15, which moves
# values by up to 5e-15 relative, about 22 units in the last place near 1 (sqrt(32), a branch cut of
# pnorm(), lands below the cut).
write_fx <- function(name, cells, extra = list()) {
  jsonlite::write_json(c(list(bmm_version = version, generated = format(Sys.time(), "%Y-%m-%d")), extra, list(cells = cells)),
                       file.path(out, paste0(name, ".json")), digits = I(17), auto_unbox = TRUE)
  cat(sprintf("%-10s %3d cells\n", name, length(cells)))
}
x <- seq(-pi, pi, length.out = 61)
# c for dsdm() and rsdm() called without parametrization, deprecated in bmm 1.5.0: their default, sqrtexp,
# gives the bessel density for c converted by c_bessel2sqrtexp().
sdm_c <- function(c, kappa, parametrization) if (parametrization == "bessel") c_bessel2sqrtexp(c, kappa) else c
kappa_conv <- c(0.1, 0.5, 1, 3.5, 5.75, 20, 50, 200, 1000)
# 100 trials split as predicted, rounded so the counts sum to 100 (the pages' d*() calls do the same)
split100 <- function(p) { k <- floor(100 * p); r <- order(-(100 * p - k)); i <- r[seq_len(100 - sum(k))]; k[i] <- k[i] + 1; k }
# Quadrature rules the pages read from nodes.json, collected from the m3 and sdt sections below.
node_cells <- list()

# --- circular ---------------------------------------------------------------
cells <- list()
for (p in list(c(0, 5, .6), c(1, .5, .9), c(-2, 30, .2), c(0, .01, .5), c(2.5, 80, .7), c(0, 150, .99), c(0, 5, .001)))
  cells[[length(cells) + 1]] <- list(fn = "dmixture2p", args = list(mu = p[1], kappa = p[2], p_mem = p[3]),
    x = x, logd = dmixture2p(x, mu = p[1], kappa = p[2], p_mem = p[3], log = TRUE))
for (p in list(list(mu = c(0, 2, -1.5), kappa = 5, p_mem = .6, p_nt = .2),
               list(mu = c(0, 1), kappa = 20, p_mem = .3, p_nt = .6),
               list(mu = c(0, .5, -.5, 3, -3), kappa = 2, p_mem = .5, p_nt = .05)))
  cells[[length(cells) + 1]] <- list(fn = "dmixture3p", args = p, x = x, logd = do.call(dmixture3p, c(list(x = x, log = TRUE), p)))
for (p in list(list(mu = c(0, 2, -1.5), dist = c(0, .5, 2), c = 5, a = 2, b = 1, s = 2, kappa = 5),
               list(mu = c(0, 1, -1, 2.5, -2.5), dist = c(0, .3, .3, 1.5, 1.5), c = 8, a = .5, b = .2, s = 4, kappa = 12),
               list(mu = c(0, 3), dist = c(0, 1), c = 1, a = 1, b = 3, s = 0, kappa = .8),
               list(mu = 0, dist = 0, c = 4, a = 0, b = .5, s = 1, kappa = 120)))
  cells[[length(cells) + 1]] <- list(fn = "dimm", args = p, x = x, logd = do.call(dimm, c(list(x = x, log = TRUE), p)))
# Values the IMM page can set. Its preset places n items equidistant on the display circle and spreads
# the colours evenly around the wheel; a smaller spacing puts the non-targets at its multiples while
# the colours stay spread. Distances and colours are rounded to 2 decimals, as the page shows and
# uses them. The cells: the preset at set sizes 1 to 8; the c x a x s x kappa corners at set size 8;
# each of b, a, c, s at 0 (and b at 5); a typed kappa of 0; a spacing below the preset; the square
# layout. c, a and s move on the log scale over bmm's prior mean +- 3 SD, exp(-3) to exp(3); kappa
# from exp(-1) to exp(5); the page computes with exp(slider) at 3 significant digits. b is fixed at 1
# in bmm() and runs from 0 to 5 on the page.
equi <- function(n) {
  ang <- 2 * pi * seq_len(n - 1) / n
  list(mu = c(0, round(atan2(sin(ang), cos(ang)), 2)), dist = c(0, round(pmin(ang, 2 * pi - ang), 2)))
}
spaced <- function(n, spacing) {
  ang <- spacing * seq_len(n - 1)
  list(mu = equi(n)$mu, dist = c(0, round(abs(atan2(sin(ang), cos(ang))), 2)))
}
lo_hi <- c(.0498, 20.1)
start <- list(c = 1, a = 1, b = 1, s = 1, kappa = 7.39)
corners <- expand.grid(c = lo_hi, a = lo_hi, s = lo_hi, kappa = c(.368, 148))
corner_cells <- setNames(lapply(seq_len(nrow(corners)), function(i)
  c(equi(8), list(c = corners$c[i], a = corners$a[i], b = 1, s = corners$s[i], kappa = corners$kappa[i]))),
  do.call(paste, c(corners, sep = "_")))
imm_page <- c(
  lapply(c(1, 2, 4, 8), function(n) c(equi(n), start)),
  corner_cells,
  lapply(list(list(b = 0), list(b = 5), list(a = 0), list(c = 0), list(s = 0)), function(m)
    c(equi(8), modifyList(start, m))),
  list(c(equi(4), modifyList(start, list(kappa = 0))), c(spaced(8, .5), start)),
  # The square layout: straight-line distances in circle radii, unordered, from 0 (an item dragged
  # onto the target) to 3.11 (opposite corners, 2.2 * sqrt(2)), at both kappa ends.
  lapply(c(.368, 148), function(k) c(list(mu = c(0, 0.79, -2.36, 3.14, 1.57, -0.5, 2, -1.2),
    dist = c(0, 0.05, 3.11, 1.2, 0, 0.6, 2.4, 1.56)), modifyList(start, list(kappa = k, s = 20.1))))
)
for (p in imm_page)
  cells[[length(cells) + 1]] <- list(fn = "dimm", args = p, x = x, logd = do.call(dimm, c(list(x = x, log = TRUE), p)))
# Probability of a response within +-20 degrees of the target, the page's across-set-size measure.
# bmm has no pimm() yet (.NotYetImplemented), so the reference is integrate() over bmm's dimm().
# Three corners of the grid are selected by name (c_a_s_kappa) so added cells cannot shift them.
h <- 20 * pi / 180
mass_corners <- corner_cells[c("0.0498_0.0498_0.0498_0.368", "20.1_20.1_20.1_0.368", "20.1_20.1_20.1_148")]
stopifnot(!vapply(mass_corners, is.null, logical(1)))
for (p in c(lapply(1:8, function(n) c(equi(n), start)), mass_corners))
  cells[[length(cells) + 1]] <- list(fn = "dimm_mass", args = c(p, list(lo = -h, hi = h)),
    mass = integrate(function(x) do.call(dimm, c(list(x = x), p)), -h, h, rel.tol = 1e-12)$value)
# bmm 1.5.0 deprecates dsdm()'s parametrization argument: the reference is dsdm() in its default, sqrtexp,
# and a bessel cell is the same density with c converted by c_bessel2sqrtexp(). args keep the
# parametrization the port is called with, so its bessel branch is held to bmm's conversion.
for (p in list(c(3, 3.5), c(1, .5), c(10, 20), c(.2, 8), c(6, 60), c(2, 200), c(0.05, 1)))
  for (par in c("sqrtexp", "bessel"))
    cells[[length(cells) + 1]] <- list(fn = "dsdm", args = list(mu = 0, c = p[1], kappa = p[2], parametrization = par),
      x = x, logd = dsdm(x, mu = 0, c = sdm_c(p[1], p[2], par), kappa = p[2], log = TRUE))
# The conversions themselves, which the sdm page prints, over kappa (x) from the slider's lower end to
# typed values far beyond its upper end, 50. At kappa = 0 they are infinite and the page keeps c.
for (f in c("c_bessel2sqrtexp", "c_sqrtexp2bessel"))
  cells[[length(cells) + 1]] <- list(fn = f, args = list(c = 7.57), x = kappa_conv,
    value = get(f)(7.57, kappa_conv))
write_fx("circular", cells)

# --- m3 ----------------------------------------------------------------------
cells <- list()
# The gaussian rule needs bmm's quadrature rule (.m3_gauss_rule(), from bmm 1.4.1 on); the page reads it
# from nodes.json, so the explorer integrates on bmm's own nodes.
has_gauss <- has_since(".m3_gauss_rule", "1.4.1")
rules <- c("simple", "softmax", if (has_gauss) "gaussian")
if (has_gauss) {
  gh <- bmm:::.m3_gauss_rule()
  node_cells[[length(node_cells) + 1]] <- list(fn = ".m3_gauss_rule", args = list(n = length(gh$nodes)),
                                               nodes = gh$nodes, log_w = gh$log_w, log_Phi = gh$log_Phi)
}
grid <- expand.grid(a = c(2, .5, 0), cc = c(1, 3), n_other = c(3, 5, 1), n_npl = c(4, 0, 6), rule = rules,
                    stringsAsFactors = FALSE)
for (i in seq_len(nrow(grid))) {
  g <- grid[i, ]
  mod <- m3(resp_cats = c("corr", "other", "npl"), num_options = c(1, g$n_other, g$n_npl), choice_rule = g$rule, version = "ss")
  probs <- bmm:::.compute_m3_probability_vector(c(a = g$a, c = g$cc), mod)
  cells[[length(cells) + 1]] <- list(fn = "m3_ss", args = list(a = g$a, c = g$cc, n_other = g$n_other, n_npl = g$n_npl,
    b = mod$fixed_parameters$b, choice_rule = g$rule), probs = unname(probs))
}
# Values the M3 page can set: slider ends and midpoint at bmm's default prior mean +- 3 SD. Simple
# moves log a and log c, and the page computes with exp(slider) at 3 significant digits; softmax and
# gaussian are linear on [0, 6] and [-1, 5]. Full a x c cross at middle counts, the four extreme
# pairings at the count limits.
levels <- list(simple = list(a = c(.0498, 1, 20.1), c = c(1, 20.1, 403)), softmax = list(a = c(0, 3, 6), c = c(0, 3, 6)),
               gaussian = list(a = c(-1, 2, 5), c = c(-1, 2, 5)))[rules]
ext <- data.frame(i = c(1, 3, 1, 3), j = c(1, 3, 3, 1))
idx <- rbind(data.frame(expand.grid(i = 1:3, j = 1:3), n_other = 4, n_npl = 5),
             data.frame(ext, n_other = 0, n_npl = 0), data.frame(ext, n_other = 8, n_npl = 12))
for (rule in names(levels)) for (k in seq_len(nrow(idx))) {
  ac <- c(levels[[rule]]$a[idx$i[k]], levels[[rule]]$c[idx$j[k]]); n <- c(idx$n_other[k], idx$n_npl[k])
  mod <- m3(resp_cats = c("corr", "other", "npl"), num_options = c(1, n), choice_rule = rule, version = "ss")
  probs <- bmm:::.compute_m3_probability_vector(c(a = ac[1], c = ac[2]), mod)
  cells[[length(cells) + 1]] <- list(fn = "m3_ss", args = list(a = ac[1], c = ac[2], n_other = n[1], n_npl = n[2],
    b = mod$fixed_parameters$b, choice_rule = rule), probs = unname(probs))
}
cs_cell <- function(a, c, f, num_options, rule) {
  mod <- m3(resp_cats = c("corr", "dist_context", "other", "dist_other", "npl"), num_options = num_options,
            choice_rule = rule, version = "cs")
  probs <- bmm:::.compute_m3_probability_vector(c(a = a, c = c, f = f), mod)
  list(fn = "m3_cs", args = list(a = a, c = c, f = f, num_options = num_options, b = mod$fixed_parameters$b,
    choice_rule = rule), probs = unname(probs))
}
for (rule in rules) for (f in c(.2, .8)) cells[[length(cells) + 1]] <- cs_cell(1, 2, f, c(1, 4, 1, 4, 8), rule)
# Complex-span values the page can set: f on the logit scale over bmm's logistic(0, 1) prior, mean +- 3 SD
# rounded to +-5.44, at 3 significant digits as the page computes it. a and c at the corners above;
# counts (corr, dist_context, other, dist_other, npl) at the start values and at both limits.
f_lv <- signif(plogis(c(-5.44, 0, 5.44)), 3)
for (rule in rules) {
  lv <- levels[[rule]]
  for (k in seq_len(nrow(ext))) for (fi in c(1, 3))
    cells[[length(cells) + 1]] <- cs_cell(lv$a[ext$i[k]], lv$c[ext$j[k]], f_lv[fi], c(1, 1, 4, 3, 4), rule)
  cells[[length(cells) + 1]] <- cs_cell(lv$a[2], lv$c[2], f_lv[2], c(1, 1, 4, 3, 4), rule)
  for (n in list(c(1, 0, 0, 0, 0), c(1, 2, 5, 4, 9))) for (q in c(1, 3))
    cells[[length(cells) + 1]] <- cs_cell(lv$a[q], lv$c[q], f_lv[q], n, rule)
}
write_fx("m3", cells)

# --- mpt ---------------------------------------------------------------------
# The span tree of the MPT page (js/models/mpt-span-tree.js holds the same branches; the test compares the
# strings). Guessing rates follow from the response set and enter as covariates. dmpt() needs bmm >= 1.4.1;
# an older bmm writes no mpt.json, and the test skips it.
if (has_since("dmpt", "1.4.1")) {
  branches <- list(
    corr = "Pi * Pb + Pi * (1 - Pb) * gl_corr + (1 - Pi) * g_corr",
    other = "Pi * (1 - Pb) * gl_other + (1 - Pi) * g_other",
    npl = "(1 - Pi) * g_npl")
  mod <- mpt(mpt_tree("span", branches), covariates = c("gl_corr", "gl_other", "g_corr", "g_other", "g_npl"))
  p_lv <- signif(plogis(c(-5.44, 0, 5.44)), 3)
  cells <- list()
  for (n in list(c(4, 5), c(0, 0), c(8, 12), c(0, 6), c(3, 0))) for (p_i in p_lv) for (p_b in p_lv) {
    N <- 1 + sum(n)
    cv <- c(gl_corr = 1 / (1 + n[1]), gl_other = n[1] / (1 + n[1]), g_corr = 1 / N, g_other = n[1] / N, g_npl = n[2] / N)
    probs <- bmm:::.mpt_probability_vector(c(Pi = p_i, Pb = p_b), mod, covariates = cv)
    x <- split100(unname(probs))
    cells[[length(cells) + 1]] <- list(fn = "mpt_span", args = list(Pi = p_i, Pb = p_b, n_other = n[1], n_npl = n[2]),
      probs = unname(probs), counts = x,
      logd = dmpt(x, pars = c(Pi = p_i, Pb = p_b), mpt_model = mod, covariates = cv, log = TRUE))
  }
  write_fx("mpt", cells, list(branches = branches))
} else cat("mpt        skipped: this bmm has no dmpt()\n")

# --- rt ----------------------------------------------------------------------
# The response-time pages: ezdm, cswald, ddm. Slider ranges are bmm's default prior means +- 3 SD on the
# link scale, at 3 significant digits as the pages compute them. drift has an identity link; its cauchy(0, 1)
# prior in ezdm and ddm has no SD, so the page uses location +- 3 scale, as the normal(0, 1) of cswald crisk.
# ezdm and ddm: bound exp(+-1.5), ndt exp(-1.5 +- 1.5), zr plogis(+-1.5). cswald: drift exp(+-3) in simple,
# bound exp(+-0.9), ndt exp(-2 +- 0.9), zr plogis(+-0.9) in crisk. s is fixed at 1 in bmm(); a few cells move it.
if (has_since("dezdm", "1.4.1") && has_since("dcswald", "1.4.1") && has_since("dddm", "1.4.1")) {
  cells <- list()
  ez_bound <- c(.223, 1, 4.48)
  ez_zr <- c(.182, .5, .818)
  # The forward EZ map the ezdm page draws: P(upper) and the mean and variance of the decision time, from
  # bmm's own moment functions. The drifts reach every branch of bmm's code: no drift (|2 drift bound| < 1e-4),
  # the small-argument series (bound * |drift| < 0.7), both signs, and the saturated cgf (bound * |drift| > 30,
  # typed values only).
  ez_drift <- c(-3, -1, -.1, -2e-5, 0, 2e-5, .05, .5, 1.5, 3)
  # The series coefficients are constants in bmm; js/models/rt.js holds a copy, which the test compares.
  cells[[1]] <- list(fn = "ezdm_log_sinhc_coef", args = list(), values = bmm:::.EZDM_LOG_SINHC_COEF)
  for (b in ez_bound) for (s in c(1, .7)) {
    m <- bmm:::.ezdm_moments_3par(ez_drift, b, s)
    cells[[length(cells) + 1]] <- list(fn = "ezdm_moments_3par", args = list(drift = ez_drift, bound = b, s = s),
      moments = m[c("pC", "MDT", "VRT", "k3", "k4")])
  }
  for (b in ez_bound) for (zr in ez_zr) {
    m <- bmm:::.ezdm_moments_4par(ez_drift, b, zr, 1)
    cells[[length(cells) + 1]] <- list(fn = "ezdm_moments_4par", args = list(drift = ez_drift, bound = b, zr = zr, s = 1),
      moments = m[c("pC", "mdt_upper", "mdt_lower", "vrt_upper", "vrt_lower", "k3_upper", "k3_lower", "k4_upper", "k4_lower")])
  }
  m <- bmm:::.ezdm_moments_3par(c(10, -10), 4.48, 1)
  cells[[length(cells) + 1]] <- list(fn = "ezdm_moments_3par", args = list(drift = c(10, -10), bound = 4.48, s = 1),
    moments = m[c("pC", "MDT", "VRT", "k3", "k4")])
  # dezdm(): summary statistics near and away from the ones the parameters predict, at trial counts from 3
  # (the smallest bmm accepts) to 500, with n_upper from 0 to n_trials. The 4par cells give one boundary fewer
  # than 2 responses, so its RT terms drop out, and one boundary NA. 4par logit P(upper) has its own branches
  # (.ezdm_logit_pc): no drift (|2 drift bound| < 1e-4) at the ezdm page's starting values and at tiny drifts
  # of either sign, and a small negative drift on the falling branch.
  ez_par <- list(c(1.5, 1, .3), c(-1, 4.48, .05), c(3, .223, 1), c(0, 1, .2), c(.05, 2, .4), c(2, 4.48, .3))
  for (p in ez_par) {
    m <- bmm:::.ezdm_moments_3par(p[1], p[2], 1)
    n_trials <- c(3, 20, 100, 100, 500, 100)
    n_upper <- pmin(n_trials, round(c(m$pC * n_trials[1:3], 0, m$pC * 500, 100)))
    mean_rt <- p[3] + m$MDT * c(1, 1.1, .9, 1, 1.02, 1.3)
    var_rt <- m$VRT * c(1, .8, 1.25, 1, 1, 2)
    cells[[length(cells) + 1]] <- list(fn = "dezdm", args = list(mean_rt = mean_rt, var_rt = var_rt, n_upper = n_upper,
      n_trials = n_trials, drift = p[1], bound = p[2], ndt = p[3], s = 1, version = "3par"),
      logd = dezdm(mean_rt, var_rt, n_upper, n_trials, p[1], p[2], p[3], version = "3par", log = TRUE))
  }
  for (p in list(c(1.5, 1, .3, .5), c(-1, 4.48, .05, .182), c(3, .223, 1, .818), c(.8, 2, .2, .3),
                 c(0, 1, .223, .5), c(2e-5, 2, .2, .3), c(-1e-5, 4.48, .1, .7), c(-.05, 1.5, .3, .6))) {
    m <- bmm:::.ezdm_moments_4par(p[1], p[2], p[4], 1)
    for (k in list(c(100, .5), c(20, 1), c(100, 0), c(50, 1.2))) {
      n_upper <- min(k[1], max(0, round(m$pC * k[1] * k[2])))
      mean_rt <- c(p[3] + m$mdt_upper * (.5 + k[2]), p[3] + m$mdt_lower * (2 - k[2]))
      var_rt <- c(m$vrt_upper * (.5 + k[2]), m$vrt_lower * (2 - k[2]))
      if (k[2] == 1.2) { mean_rt[2] <- NA; var_rt[2] <- NA }
      cells[[length(cells) + 1]] <- list(fn = "dezdm", args = list(mean_rt = mean_rt, var_rt = var_rt, n_upper = n_upper,
        n_trials = k[1], drift = p[1], bound = p[2], ndt = p[3], zr = p[4], s = 1, version = "4par"),
        logd = dezdm(mean_rt, var_rt, n_upper, k[1], p[1], p[2], p[3], zr = p[4], version = "4par", log = TRUE))
    }
  }
  # Exactly one response at a boundary: its statistics are finite here, so only the count of 1 drops its RT terms.
  m <- bmm:::.ezdm_moments_4par(1.5, 1, .5, 1)
  for (n_upper in c(1, 19)) {
    mean_rt <- .3 + c(m$mdt_upper, m$mdt_lower); var_rt <- c(m$vrt_upper, m$vrt_lower)
    cells[[length(cells) + 1]] <- list(fn = "dezdm", args = list(mean_rt = mean_rt, var_rt = var_rt, n_upper = n_upper,
      n_trials = 20, drift = 1.5, bound = 1, ndt = .3, zr = .5, s = 1, version = "4par"),
      logd = dezdm(mean_rt, var_rt, n_upper, 20, 1.5, 1, .3, zr = .5, version = "4par", log = TRUE))
  }
  # dcswald(): log densities of both responses on an rt grid from just above ndt to 3 s, both versions.
  rt_after <- function(ndt) ndt + c(.002, .01, .03, .06, .1, .15, .2, .3, .4, .5, .7, 1, 1.5, 2, 3)
  cs_par <- list(
    simple = list(c(1, 1, .135, 1), c(.0498, .407, .055, 1), c(20.1, 2.46, .333, 1), c(20.1, .407, .055, 1),
                  c(.0498, 2.46, .333, 1), c(3, 1.5, .2, .6), c(5, .8, .1, 1.4)),
    crisk = list(c(1, 1, .135, .5, 1), c(-3, .407, .055, .289, 1), c(3, 2.46, .333, .711, 1), c(0, 1, .135, .5, 1),
                 c(3, .407, .055, .289, 1), c(-1, 2.46, .2, .711, 1), c(2, 1.5, .1, .5, .7)))
  for (ver in names(cs_par)) for (p in cs_par[[ver]]) for (r in 0:1) {
    rt <- rt_after(p[3]); zr <- if (ver == "crisk") p[4] else .5; s <- p[length(p)]
    cells[[length(cells) + 1]] <- list(fn = "dcswald", args = list(response = r, drift = p[1], bound = p[2], ndt = p[3],
      zr = zr, s = s, version = ver), x = rt,
      logd = dcswald(rt, rep(r, length(rt)), p[1], p[2], p[3], zr = zr, s = s, version = ver, log = TRUE))
  }
  # dddm(): through rtdists::ddiffusion. Both responses, an rt grid from just above ndt to 5 s, the slider
  # corners and middles; far tails included, where fast-dm's truncated series departs from the exact
  # density and the port has to follow it. The cswald page compares its simple version with dddm(drift,
  # 2 * bound, ndt, zr = 0.5), which reaches drift exp(+-3) and bound 2 exp(+-0.9): its start and corners.
  # Where bmm's density underflows to 0 the rt goes to zero_x, at which the port must return -Inf.
  ddm_par <- list(c(0, 1, .223, .5), c(1.5, 1, .223, .5), c(-3, .223, .0498, .182), c(3, 4.48, 1, .818),
                  c(3, 4.48, .0498, .182), c(-3, 4.48, .3, .5), c(3, .223, .3, .818), c(.5, 2, .2, .3),
                  c(-.5, 2.5, .15, .65), c(2, .6, .25, .5), c(0, 4.48, .1, .5), c(1, 1.5, .2, .7),
                  c(1, 2, .135, .5), c(20.1, 4.92, .333, .5), c(20.1, .814, .055, .5), c(.0498, 4.92, .333, .5),
                  c(.0498, .814, .055, .5),
                  # At rt = ndt + 1 fast-dm's truncated series has the wrong sign (lower response here, the
                  # upper one in the mirror cell), and rtdists returns its absolute value: bmm's log density
                  # there is log|sum|, which the port has to reproduce instead of a NaN.
                  c(2.5, 4.48, .2, .818), c(-2.5, 4.48, .2, .182))
  rt_ddm <- function(ndt) ndt + c(.001, .005, .01, .02, .05, .1, .15, .2, .3, .4, .5, .7, 1, 1.5, 2, 3, 5)
  for (p in ddm_par) for (r in 0:1) {
    rt <- rt_ddm(p[3])
    logd <- dddm(rt, rep(r, length(rt)), p[1], p[2], p[3], zr = p[4], log = TRUE)
    stopifnot(!is.na(logd), logd < Inf)
    keep <- is.finite(logd)
    cells[[length(cells) + 1]] <- list(fn = "dddm", args = list(response = r, drift = p[1], bound = p[2], ndt = p[3], zr = p[4]),
      x = rt[keep], logd = logd[keep], zero_x = I(rt[!keep]))
  }
  write_fx("rt", cells)
} else cat("rt         skipped: this bmm lacks dezdm(), dcswald() or dddm()\n")

# --- sdt ---------------------------------------------------------------------
# Yes/no, m-AFC and rating SDT under all four noise distributions. The page sliders span bmm's default priors,
# mean +- 3 SD on the link scale: d normal(1, 1) on [-2, 4], criterion normal(0.5, 1.5) on [-4, 5], bias
# normal(0, 1.5) on [-4.5, 4.5], sdratio normal(0, 0.3) on the log scale, a ratio from exp(-0.9) to exp(0.9),
# which the page computes at 3 significant digits (0.407, 2.46). The ROC panels sweep the criterion past those
# ends. Vectorised cells: one call per distribution and design, its arguments as columns.
dists <- c("normal", "gumbel_min", "gumbel_max", "logistic")
if (has_since("dsdt_yn", "1.4.1")) {
  cells <- list()
  s_lv <- c(.407, .5, 1, 2, 2.46)
  for (dist in dists) {
    g <- expand.grid(stimulus = 0:1, criterion = c(-6, -4, -1, .5, 2, 5, 8), sdratio = s_lv, d = c(-2, 0, 1, 2.5, 4, 5))
    yn <- function(n_old, n_trials) dsdt_yn(n_old, n_trials, g$stimulus, g$d, criterion = g$criterion,
                                            sdratio = g$sdratio, dist = dist, log = TRUE)
    # one "old" response in one trial: log P("old"), the hit rate on signal rows and the false-alarm rate on noise
    cells[[length(cells) + 1]] <- list(fn = "dsdt_yn", args = c(as.list(g), list(dist = dist)),
      log_p_old = yn(1, 1), log_p_new = yn(0, 1), logd_37 = yn(37, 100))
    # the same boundary given as bias, measured from the midpoint between the two means
    g <- expand.grid(stimulus = 0:1, bias = c(-4.5, 0, 1, 4.5), sdratio = c(.407, 1, 2.46), d = c(-2, 1, 4))
    cells[[length(cells) + 1]] <- list(fn = "dsdt_yn_bias", args = c(as.list(g), list(dist = dist)),
      log_p_old = dsdt_yn(1, 1, g$stimulus, g$d, bias = g$bias, sdratio = g$sdratio, dist = dist, log = TRUE))
    # A typed criterion of +-1000 sends log P("old") or log P("new") to -Inf under both Gumbel distributions
    # (exp() of the standardised criterion underflows or overflows); all old and all new responses then take
    # the zero-count branch, where the -Inf term contributes nothing.
    g <- expand.grid(stimulus = 0:1, criterion = c(-1000, 1000), sdratio = c(.407, 2.46), d = 1)
    cells[[length(cells) + 1]] <- list(fn = "dsdt_yn_tail", args = c(as.list(g), list(dist = dist)),
      log_p_old = yn(1, 1), log_p_new = yn(0, 1), logd_0 = yn(0, 10), logd_10 = yn(10, 10))
    # the equal-variance d, criterion and bias that one (hit, false-alarm) pair implies
    g <- expand.grid(fa_rate = c(1e-12, 1e-4, .2, .5, .9, 1 - 1e-12), hit_rate = c(1e-12, .05, .5, .8, .999, 1 - 1e-12))
    cells[[length(cells) + 1]] <- list(fn = "sdt_d", args = c(as.list(g), list(dist = dist)),
      d = sdt_d(g$hit_rate, g$fa_rate, dist), criterion = sdt_criterion(g$hit_rate, g$fa_rate, dist),
      bias = sdt_bias(g$hit_rate, g$fa_rate, dist))
    # m-AFC: log P(correct), log P(error) and 100 trials at the rounded expected count. The page draws, for every
    # m, the d at which each other distribution gives the same P(correct); over the sliders (d -2 to 4, m 2 to 10)
    # that matched d runs from -7.45 to 8.00, so the grid spans -8 to 8.5. A d typed beyond the sliders is matched
    # too, but is not covered here.
    g <- expand.grid(m = 2:10, d = c(-8, -6, -4.5, -3, -2, -1, 0, .5, 1, 1.5, 2.5, 4, 5, 7, 8.5))
    lp <- dsdt_mafc(1, 1, g$m, g$d, dist = dist, log = TRUE)
    k <- round(100 * exp(lp))
    cells[[length(cells) + 1]] <- list(fn = "dsdt_mafc", args = c(as.list(g), list(dist = dist, n_correct = k)),
      log_pc = lp, log_1m_pc = dsdt_mafc(0, 1, g$m, g$d, dist = dist, log = TRUE),
      logd = dsdt_mafc(k, 100, g$m, g$d, dist = dist, log = TRUE))
  }
  # Rating: K - 1 thresholds measured from the noise location. The page starts at the thresholds bmm's default
  # threshold_type ("parsimonious") places at its prior means (criterion 0.5, spacing 0); the corners at K = 3
  # and 8 add thresholds spread over the whole slider range and thresholds one slider step (0.05) apart.
  start_thr <- function(K) bmm:::.sdt_make_thresholds(.5, K, "parsimonious", spacing = 0)
  rating_cell <- function(K, thr, dist) {
    g <- expand.grid(stimulus = 0:1, sdratio = c(.407, 1, 2.46), d = c(-2, 1, 4))
    # one response in category j: the density is the probability of category j
    lp <- sapply(seq_len(K), function(j) {
      cnt <- matrix(0, nrow(g), K); cnt[, j] <- 1
      dsdt_rating(cnt, g$stimulus, g$d, thr, g$sdratio, dist = dist, log = TRUE)
    })
    # bmm gives NA, not -Inf, for a category whose bounds both underflow (log1m_exp()'s ifelse() turns the NaN of
    # -Inf - -Inf into NA, which the is.nan() guard in .sdt_category_log_probs() misses); it has no mass, so no count
    counts <- t(apply(exp(lp), 1, function(p) split100(ifelse(is.na(p), 0, p))))
    list(fn = "dsdt_rating", args = c(list(thresholds = thr, dist = dist), as.list(g),
                                      list(counts = lapply(seq_len(nrow(g)), function(i) counts[i, ]))),
      logp = as.vector(t(lp)), logd = dsdt_rating(counts, g$stimulus, g$d, thr, g$sdratio, dist = dist, log = TRUE))
  }
  for (K in 3:8) for (dist in dists) cells[[length(cells) + 1]] <- rating_cell(K, start_thr(K), dist)
  for (K in c(3, 8)) for (dist in dists) {
    cells[[length(cells) + 1]] <- rating_cell(K, seq(-4, 5, length.out = K - 1), dist)
    cells[[length(cells) + 1]] <- rating_cell(K, seq(1, by = .05, length.out = K - 1), dist)
  }
  # Thresholds typed far into the tails: under both Gumbel distributions the outer categories have both bounds
  # underflow (log cdf or log survival -Inf at both ends), the -Inf branch of the port's category log P.
  for (dist in dists) cells[[length(cells) + 1]] <- rating_cell(6, c(-1000, -800, 0, 800, 1000), dist)
  # The page's "In bmm" code gives its thresholds as threshold_type = "log_distance": the criterion (the middle
  # threshold for even K, the centre of the middle category for odd K) and the log widths of the K - 2 intervals.
  # The mapping is this script's; bmm's builder must return the thresholds from it.
  for (K in 3:8) for (thr in list(start_thr(K), seq(-4, 5, length.out = K - 1))) {
    lo <- (K - 1) %/% 2
    criterion <- if (K %% 2 == 0) thr[K / 2] else (thr[lo] + thr[lo + 1]) / 2
    deltas <- log(diff(thr))
    rebuilt <- bmm:::.sdt_make_thresholds(criterion, K, "log_distance", deltas = deltas)
    stopifnot(isTRUE(all.equal(rebuilt, thr, tolerance = 1e-12)))
    cells[[length(cells) + 1]] <- list(fn = "thresholds_log_distance", args = list(n_ratings = K, thresholds = thr),
      criterion = criterion, deltas = I(deltas), rebuilt = rebuilt, parsimonious_start = start_thr(K))
  }
  # Ranking: log P(target at rank r) for r = 1..m and the log density of 100 trials at the predicted counts. gumbel_min has a closed form; normal integrates on bmm's quadrature rules, Gauss-
  # Hermite while exp(log(sdratio)) <= 1 and Gauss-Legendre on [-6, 6] of the noise axis above, with the rule sizes
  # set by m (nodes.json below). Per m from 2 to 8, the page's range: d over its slider (-2 to 4) and to 5, sdratio
  # from 0.05 to 8, the range bmm's comments give for its rules (6e-10 below 1, 2.4e-10 above through m = 8), with the
  # switch at 1 from both sides, at 1 itself and at the next double above it. Then m 10, 16 and 20 (the larger rules),
  # |d| out to 10, where the dropped tail of the Legendre rule moves log p by up to 0.06 (bmm's comment; the port
  # repeats it), and the closed form out to d = +-800, past exp(-d)'s overflow at -709.78. Where a probability
  # underflows to 0, bmm's log density at a zero count of it is NaN (0 * log(0)); those rows are kept.
  if (has_since("dsdt_ranking", "1.4.1")) {
    # log P per rank as dsdt_ranking() takes it, log() of .ranking_all_probs_r() on log(sdratio): a one-hot count
    # through dsdt_ranking() itself would be NaN wherever another rank's probability underflows.
    ranking_cell <- function(m, g, dist) {
      lp <- log(rbind(bmm:::.ranking_all_probs_r(g$d, m, dist, log(g$sdratio))))
      # where no rank underflows, the one-hot count through the exported function gives the same values
      ok <- rowSums(is.finite(lp)) == m
      for (r in seq_len(m)) {
        cnt <- matrix(0, sum(ok), m); cnt[, r] <- 1
        stopifnot(identical(dsdt_ranking(cnt, m, g$d[ok], sdratio = g$sdratio[ok], dist = dist, log = TRUE), lp[ok, r]))
      }
      counts <- t(apply(exp(lp), 1, split100))
      list(fn = "dsdt_ranking", args = c(list(m = m, dist = dist), as.list(g),
                                         list(counts = lapply(seq_len(nrow(g)), function(i) counts[i, ]))),
           logp = as.vector(t(lp)), logd = dsdt_ranking(counts, m, g$d, sdratio = g$sdratio, dist = dist, log = TRUE))
    }
    s_rank <- c(.05, .2, .407, .7, .999999, 1, 1 + 2^-52, 1.000001, 1.43, 2.46, 4, 8)
    d_rank <- c(-2, -1, 0, .5, 1, 2.5, 4, 5)
    for (m in 2:8) {
      cells[[length(cells) + 1]] <- ranking_cell(m, expand.grid(d = d_rank, sdratio = s_rank), "normal")
      cells[[length(cells) + 1]] <- ranking_cell(m, expand.grid(d = c(-40, -5, d_rank, 10, 40), sdratio = 1), "gumbel_min")
    }
    for (m in c(10, 16, 20)) {
      cells[[length(cells) + 1]] <- ranking_cell(m, expand.grid(d = c(-1, 1, 4), sdratio = c(.05, 1, 1.000001, 8)), "normal")
      cells[[length(cells) + 1]] <- ranking_cell(m, expand.grid(d = c(-5, 1, 5), sdratio = 1), "gumbel_min")
    }
    for (m in c(4, 8)) {
      cells[[length(cells) + 1]] <- ranking_cell(m, expand.grid(d = c(-10, -6, -5.5, 5.5, 6, 10, -40, 40), sdratio = c(.407, 1, 1.000001, 2.46)), "normal")
      cells[[length(cells) + 1]] <- ranking_cell(m, expand.grid(d = c(-800, -710, -700, 700, 710, 800), sdratio = 1), "gumbel_min")
    }
  }
  write_fx("sdt", cells)
  # bmm's m-AFC quadrature: 40-point Gauss-Hermite for normal noise, 64-point Gauss-Legendre on [0, 1] for
  # logistic noise (the two Gumbel distributions have closed forms)
  node_cells[[length(node_cells) + 1]] <- list(fn = ".mafc_gh", args = list(n = 40L),
    nodes = bmm:::.mafc_gh_nodes, weights = bmm:::.mafc_gh_weights)
  node_cells[[length(node_cells) + 1]] <- list(fn = ".mafc_gl", args = list(n = 64L),
    nodes = bmm:::.mafc_gl_nodes, weights = bmm:::.mafc_gl_weights)
  # bmm's ranking rules under normal noise, which are not the m-AFC ones: per m from 2 to 20 the size of the Gauss-
  # Hermite rule (.ranking_gh_n(m, free_sdratio = TRUE), the ladder bmm's d*() and r*() functions always use) and of
  # the Gauss-Legendre rule (.ranking_gl_rule(m)), then each rule once, as bmm builds it (Golub-Welsch, symmetrised;
  # the Legendre rule already scaled to [-6, 6], its weights carrying 6 / sqrt(2 pi), cdf = pnorm(nodes)).
  if (has_since("dsdt_ranking", "1.4.1")) {
    rank_m <- 2:20
    gl_rules <- lapply(rank_m, bmm:::.ranking_gl_rule)
    gl_n <- vapply(gl_rules, function(r) length(r$nodes), 0L)
    gh_n <- bmm:::.ranking_gh_n(rank_m, free_sdratio = TRUE)
    node_cells[[length(node_cells) + 1]] <- list(fn = ".ranking_rule_sizes", args = list(m = rank_m), gh_n = gh_n, gl_n = gl_n)
    for (n in unique(gh_n)) {
      gh <- bmm:::.gh_rule(n)
      node_cells[[length(node_cells) + 1]] <- list(fn = ".ranking_gh", args = list(n = n), nodes = gh$nodes, weights = gh$weights)
    }
    for (n in unique(gl_n)) {
      gl <- gl_rules[[match(n, gl_n)]]
      node_cells[[length(node_cells) + 1]] <- list(fn = ".ranking_gl", args = list(n = n, max_m = rank_m[match(n, gl_n)]),
        nodes = gl$nodes, weights = gl$weights, cdf = gl$cdf, half_width = gl$half_width)
    }
  }
} else cat("sdt        skipped: this bmm has no dsdt_yn()\n")
if (length(node_cells)) write_fx("nodes", node_cells)

# --- math --------------------------------------------------------------------
# logPnorm() in js/lib/math.js is R's pnorm(x, log.p = TRUE), which bmm's gaussian M3 rule calls. Points on
# both sides of the branch cuts of R's algorithm (|x| = 0.67448975 and sqrt(32)), at 0 and +-1e-17, out to
# the far lower tail and to the upper tail where log Phi underflows to 0.
x <- c(-1e5, -1e3, -200, -50, -38.5, -37.5193, -20, -10, -8, -5.656854249492380195, -5.66, -5.65, -3, -1,
       -0.67448975, -0.6745, -0.674, -0.3, -1e-17, 0, 1e-17, 0.3, 0.674, 0.67448975, 0.6745, 1, 3, 5.65,
       5.656854249492380195, 5.66, 8, 8.2924, 10, 20, 37, 38.5, 40, 1e3)
# lgamma() for the gamma and binomial terms of dezdm(): below 1, around the switch to Stirling's series
# at 10, and out to the shapes of large trial counts.
xg <- c(1e-8, .1, .5, 1, 1.5, 2, 2.5, 3, 7.3, 9.99, 10, 10.01, 12.5, 30, 101, 250.7, 1e3, 5e3, 1e5)
# qnorm() in js/lib/math.js is R's qnorm(p) (Wichura's AS 241), which the SDT pages use to place an ROC and to
# find the equal-variance d of one operating point. Points on both sides of its branch cuts (p = 0.075 and 0.925,
# where |p - 0.5| = 0.425, and p = exp(-25)), out to the tails, where it is steepest.
p <- c(1e-300, 1e-100, 1e-20, 1e-12, exp(-25) * c(.999, 1.001), 1e-6, .001, .0749, .075, .0751, .2, .5 - 1e-12, .5,
       .6, .9249, .925, .9251, .999, 1 - 1e-6, 1 - 1e-12, 1 - 2^-52)
# qgamma() in js/lib/math.js draws an ezdm cell's var_rt: shape VRT^2 / W, from below 0.5 (2 rts at a boundary) to the
# hundreds (500 trials), at quantiles out to the tails a 32-bit uniform reaches (2^-33 and 1 - 2^-33) and beyond.
gq <- expand.grid(p = c(2^-33, 1e-12, 1e-6, .001, .1, .5, .9, .999, 1 - 1e-6, 1 - 2^-33),
                  shape = c(.05, .3, 1, 2.5, 10, 50, 249.5, 1000))
# Below shape 0.15 an earlier port's Newton iteration overshot from Wilson and Hilferty's start and stalled, returning
# about 1e17 for some 1e-5 of the uniforms: two such points (shapes 0.098 and 0.0588, which a 4par boundary with 2 rts
# reaches on the ezdm page), then 2000 seeded points at shapes 0.04 to 0.3 (log-uniform), p uniform for 1600 of them,
# 10^-U(1, 10) and 1 - 10^-U(1, 10) for 200 each.
set.seed(437)
gs <- data.frame(p = c(runif(1600), 10^-runif(200, 1, 10), 1 - 10^-runif(200, 1, 10)), shape = exp(runif(2000, log(.04), log(.3))))
# Last, four points where the answer is subnormal (below 2.2e-308, on a grid of 2^-1074): a Newton step there can be
# shorter than the grid and leave x where it is.
gd <- data.frame(p = c(0.00021379620895019876, 0.00003801893963205317, 0.00002691534803926727, 0.0000033884415613919373),
                   shape = c(0.011481536214968266, 0.013803842646028176, 0.01445439770745857, 0.017378008287492912))
gq <- rbind(gq, data.frame(p = c(0.5502553466940299, 0.74133601563517), shape = c(.098, .0588)), gs, gd)
write_fx("math", list(list(fn = "pnorm", args = list(log.p = TRUE), x = x, logd = pnorm(x, log.p = TRUE)),
                      list(fn = "lgamma", args = list(), x = xg, logd = lgamma(xg)),
                      list(fn = "qnorm", args = list(), x = p, q = qnorm(p)),
                      list(fn = "qgamma", args = list(rate = 1), x = gq$p, shape = gq$shape, q = qgamma(gq$p, gq$shape))))
# --- simulate ----------------------------------------------------------------
# Simulated data on the circular pages. (a) The expected statistics of the response error by integrate() over
# bmm's d*(): mean |x|, mean cos x, mean sin x (the circular SD comes from the last two) and P(|x| <= 20 deg).
# (b) The same four as sample means of n draws from bmm's r*(), each with its Monte Carlo SE, sd / sqrt(n); this
# sample and the explorer's are each held to (a) within 5 SE. Cells: page starts, a narrow and a wide memory peak, the
# IMM page's corner with the narrowest peaks, and slider ends where an inversion defect at the ends of the CDF or
# at the +-180 deg seam would show: mixture2p with p_mem 1, mixture3p with p_nt 1 and a non-target at 3.14 (its
# peak wraps the seam), imm at set size 1. Each cell draws from its own seed, 437 + its 1-based position (438 for
# the first cell), written into the cell, so the cells' sample errors are independent; the explorer's test draws
# from the same seed. The RNG kind is set, so that an .Rprofile cannot change the stream.
sim_n <- 1e5
w20 <- 20 * pi / 180
sim_stats <- function(x) {
  v <- cbind(mean_abs = abs(x), mean_cos = cos(x), mean_sin = sin(x), within = as.numeric(abs(x) <= w20))
  list(mean = as.list(colMeans(v)), se = as.list(apply(v, 2, sd) / sqrt(length(x))))
}
sim_expected <- function(d) {
  int <- function(f, lo, hi) integrate(function(x) f(x) * d(x), lo, hi, rel.tol = 1e-12, subdivisions = 2000L)$value
  list(mean_abs = int(function(x) -x, -pi, 0) + int(function(x) x, 0, pi),
       mean_cos = int(cos, -pi, 0) + int(cos, 0, pi), mean_sin = int(sin, -pi, 0) + int(sin, 0, pi),
       within = int(function(x) 1, -w20, 0) + int(function(x) 1, 0, w20))
}
sim_cell <- function(fn, args, seed) {
  # An sdm cell records the page's parametrization in args; bmm is called in its default with c converted.
  bmm_args <- if (fn == "sdm") modifyList(args, list(c = sdm_c(args$c, args$kappa, args$parametrization), parametrization = NULL)) else args
  d <- function(x) do.call(get(paste0("d", fn)), c(list(x = x), bmm_args))
  RNGkind("Mersenne-Twister", "Inversion", "Rejection")
  set.seed(seed)
  draws <- do.call(get(paste0("r", fn)), c(list(n = sim_n), bmm_args))
  list(fn = fn, args = args, expected = sim_expected(d), n = sim_n, seed = seed, sample = sim_stats(draws))
}
# kappa e^5 is 148, as the pages compute exp(slider) at 3 significant digits.
sim_specs <- c(
  lapply(list(list(mu = 0, kappa = 5, p_mem = .6), list(mu = 0, kappa = 148, p_mem = .9), list(mu = 0, kappa = .5, p_mem = .3),
              list(mu = 0, kappa = 148, p_mem = 1)),
         function(a) list("mixture2p", a)),
  lapply(list(list(mu = c(0, 2, -1.5), kappa = 5, p_mem = .6, p_nt = .2), list(mu = c(0, 1), kappa = 20, p_mem = .3, p_nt = .6),
              list(mu = c(0, .5, -.5, 3, -3), kappa = 2, p_mem = .5, p_nt = .05), list(mu = c(0, 3.14), kappa = 148, p_mem = 0, p_nt = 1)),
         function(a) list("mixture3p", a)),
  lapply(list(c(equi(4), start), c(spaced(8, .5), start),
              c(equi(8), list(c = 20.1, a = .0498, b = 1, s = 20.1, kappa = 148)),
              c(list(mu = c(0, 0.79, -2.36, 3.14), dist = c(0, 0.05, 3.11, 1.2)), modifyList(start, list(kappa = 30))),
              c(equi(1), start)),
         function(a) list("imm", a)),
  lapply(list(list(mu = 0, c = 7.39, kappa = 5.75, parametrization = "sqrtexp"), list(mu = 0, c = 1, kappa = 2, parametrization = "sqrtexp"),
              list(mu = 0, c = 15, kappa = 50, parametrization = "sqrtexp"), list(mu = 0, c = 20, kappa = 50, parametrization = "sqrtexp"),
              list(mu = 0, c = 3, kappa = 5, parametrization = "bessel")),
         function(a) list("sdm", a))
)
cells <- Map(function(s, i) sim_cell(s[[1]], s[[2]], 437 + i), sim_specs, seq_along(sim_specs))
write_fx("simulate", unname(cells))

# --- simulate_counts ---------------------------------------------------------
# Simulated data on the categorical and signal detection pages. Per cell: the probabilities bmm's r*() samples from
# (the helper it calls, rows noise then signal for rating), and one draw of n = 1e5 trials from that r*() as
# proportions per category with their SE, sqrt(p (1 - p) / n). yn and rating draw n noise and n signal trials.
# Cell i draws after set.seed(437 + i) and records the seed, so each cell is its own stream and the explorer's
# sample of the cell draws its uniforms from the same seed.
cnt_n <- 1e5
shares <- function(x) { p <- as.numeric(x) / cnt_n; list(p = p, se = sqrt(p * (1 - p) / cnt_n)) }
cells <- list()
count_cell <- function(fn, args, probs, draw) {
  seed <- 437 + length(cells) + 1
  set.seed(seed)
  x <- draw()
  cell <- if (is.matrix(probs)) list(noise = c(list(probs = probs[1, ]), shares(x[1, ])), signal = c(list(probs = probs[2, ]), shares(x[2, ])))
    else c(list(probs = unname(probs)), shares(x))
  cells[[length(cells) + 1]] <<- c(list(fn = fn, seed = seed, n = cnt_n, args = args), cell)
}
m3_count <- function(version, pars, num_options, rule) {
  cats <- if (version == "ss") c("corr", "other", "npl") else c("corr", "dist_context", "other", "dist_other", "npl")
  mod <- m3(resp_cats = cats, num_options = num_options, choice_rule = rule, version = version)
  counts <- if (version == "ss") list(n_other = num_options[2], n_npl = num_options[3]) else list(num_options = num_options)
  count_cell(paste0("m3_", version), c(as.list(pars), counts, list(choice_rule = rule, b = mod$fixed_parameters$b)),
    bmm:::.compute_m3_probability_vector(pars, mod), function() rm3(n = 1, size = cnt_n, pars = pars, m3_model = mod))
}
m3_count("ss", c(a = 1, c = 20.1), c(1, 4, 5), "simple")
m3_count("ss", c(a = 3, c = 3), c(1, 2, 6), "softmax")
if (has_gauss) m3_count("ss", c(a = 2, c = 2), c(1, 4, 5), "gaussian")
m3_count("cs", c(a = 3, c = 3, f = .5), c(1, 1, 4, 3, 5), "softmax")
if (has_gauss) m3_count("cs", c(a = 2, c = 2, f = .3), c(1, 1, 4, 3, 5), "gaussian")
if (has_since("rmpt", "1.4.1")) {
  mod <- mpt(mpt_tree("span", branches), covariates = c("gl_corr", "gl_other", "g_corr", "g_other", "g_npl"))
  for (g in list(list(Pi = .5, Pb = .5, n = c(4, 5)), list(Pi = .9, Pb = .3, n = c(1, 8)))) {
    N <- 1 + sum(g$n)
    cv <- c(gl_corr = 1 / (1 + g$n[1]), gl_other = g$n[1] / (1 + g$n[1]), g_corr = 1 / N, g_other = g$n[1] / N, g_npl = g$n[2] / N)
    pars <- c(Pi = g$Pi, Pb = g$Pb)
    count_cell("mpt_span", list(Pi = g$Pi, Pb = g$Pb, n_other = g$n[1], n_npl = g$n[2]),
      bmm:::.mpt_probability_vector(pars, mod, covariates = cv),
      function() rmpt(n = 1, size = cnt_n, pars = pars, mpt_model = mod, covariates = cv))
  }
}
if (has_since("rsdt_yn", "1.4.1")) {
  # rsdt_yn(): .sdt_resolve_criterion() -> .sdt_eta() -> exp(.sdt_log_p_old()), P("old") on noise and on signal trials
  for (g in list(list(d = 1, criterion = .5, sdratio = 1, dist = "normal"), list(d = 2, bias = .3, sdratio = 1.5, dist = "logistic"),
                 list(d = 1.5, bias = -.4, sdratio = .7, dist = "gumbel_min"), list(d = .8, criterion = 1, sdratio = 1.2, dist = "gumbel_max"))) {
    crit <- bmm:::.sdt_resolve_criterion(g$criterion, g$bias, g$d, g$sdratio)
    count_cell("sdt_yn", g, exp(bmm:::.sdt_log_p_old(bmm:::.sdt_eta(g$d, crit, c(0, 1), g$sdratio), g$dist)),
      function() do.call(rsdt_yn, c(list(n = 2, n_trials = cnt_n, stimulus = c(0, 1)), g)))
  }
  # rsdt_mafc(): plogis(.mafc_logit_pc_r()), P(correct)
  for (g in list(list(m = 4, d = 1, dist = "normal"), list(m = 2, d = 1.5, dist = "gumbel_min"), list(m = 10, d = 2, dist = "normal"),
                 list(m = 10, d = 1, dist = "logistic"), list(m = 6, d = 1.2, dist = "gumbel_max")))
    count_cell("sdt_mafc", g, plogis(bmm:::.mafc_logit_pc_r(g$d, as.integer(g$m), g$dist)),
      function() do.call(rsdt_mafc, c(list(n = 1, n_trials = cnt_n), g)))
  # rsdt_rating(): .sdt_category_probs(), one row per stimulus
  for (g in list(list(d = 1, thresholds = c(-1, 0, 1), sdratio = 1, dist = "normal"),
                 list(d = 1.2, thresholds = c(-1.11, -0.19, 0.5, 1.19, 2.11), sdratio = 1.3, dist = "gumbel_max"),
                 list(d = 1.5, thresholds = c(-.5, .3, 1, 1.8), sdratio = .8, dist = "logistic"),
                 list(d = .7, thresholds = c(0, 1), sdratio = 1.2, dist = "gumbel_min")))
    count_cell("sdt_rating", g, bmm:::.sdt_category_probs(rbind(g$thresholds), rep(g$d, 2), rep(g$sdratio, 2), c(0, 1), g$dist),
      function() do.call(rsdt_rating, c(list(n = 2, n_trials = cnt_n, stimulus = c(0, 1)), g)))
}
# rsdt_ranking(): .ranking_all_probs_r() on log(sdratio), the rank probabilities of the target. The page's start (gumbel_min,
# m 4, d 1), normal on both quadrature rules (sdratio 0.7 on Gauss-Hermite, 2 on Gauss-Legendre), and m 8, where the last
# ranks are rare. Appended after the other cells, which keep their seeds.
if (has_since("rsdt_ranking", "1.4.1")) {
  for (g in list(list(m = 4, d = 1, sdratio = 1, dist = "gumbel_min"), list(m = 5, d = 1.5, sdratio = .7, dist = "normal"),
                 list(m = 4, d = 1, sdratio = 2, dist = "normal"), list(m = 8, d = 2.5, sdratio = 1, dist = "gumbel_min")))
    count_cell("sdt_ranking", g, bmm:::.ranking_all_probs_r(g$d, as.integer(g$m), g$dist, log(g$sdratio)),
      function() do.call(rsdt_ranking, c(list(n = 1, n_trials = cnt_n), g)))
}
write_fx("simulate_counts", cells)

# --- simulate_rt -------------------------------------------------------------
# Simulated data on the response-time pages. Per cell one sample from bmm's r*() and the exact values its statistics
# estimate; the explorer's sampler and this sample are each held to the exact values within 5 SE, one sample each.
# ddm and cswald cells: n = 1e5 trials from rddm() or rcswald(), which both draw from rtdists::rdiffusion(). Expected:
# P(upper) and each response's mean and variance of rt, by integrate() over bmm's dddm() (the decision time split at
# T / 20 and at T, T the larger mean decision time plus 35 / lambda, beyond which the density falls as exp(-lambda t));
# sample: the same with their SE (binomial for P(upper), sd / sqrt(k) for a mean of k rts, the sd of the squared
# deviations / sqrt(k) for a variance). A response with P below 0.05 has no rt statistics in the cell. cswald cells
# record the page's values (version, bound) beside the rcswald() arguments, which take the simple version's bound
# twice. ezdm cells: n = 1e5 cells from rezdm(). Expected, from bmm's EZ moments: P(upper); per row (all rts in 3par,
# each boundary in 4par) the means of mean_rt and var_rt, the mean of (mean_rt - its expectation)^2, which is VRT
# times E(1 / k | k >= 2) for the k rts a row's statistics come from, and the mean of (mean_rt - expectation) (var_rt -
# VRT), k3 times E(1 / k | k >= 2). These hold whatever the gamma's variance W is, so a fifth statistic sees it: the
# mean of (var_rt - VRT)^2, W_k = k4 / k + 2 VRT^2 / (k - 1) averaged over k >= 2 (.ez_rt_terms()). Sample: the same
# over the cells that have the row, with SEs from the sample (binomial over n * n_trials trials for P(upper)). Cell i
# draws after set.seed(437 + i). The last cell holds no sample: the binomial terms of the 4par rows, P(k >= 2),
# E(1 / k | k >= 2) and E(1 / (k - 1) | k >= 2), at counts and P(upper) out to the corners. Replayed over 1000 other
# streams (set.seed(seed + 100000 K)): every sample within 5 of its own SEs, the largest |z| 4.81 (var_var_rt of the
# upper rts at n_trials 10), 4.46 for the other statistics. The mean of (var_rt - VRT)^2 catches .ez_rt_terms() with
# n instead of n - 1 in W at 7.8 to 12.7 SE (n_trials 3, 5, 10, 20), which no other statistic sees.
# rtdists::rdiffusion() inverts a distribution function it tabulates to precision = 3, which bmm does not change. At
# the narrowest bound (0.223) that puts the mean rt of a response 1.5e-4 s low, 4 to 7 SE at 1e5 trials, and at drift
# 10 or more the variance 2 to 9% off (up to 9 SE); precision 4 or 5 removes both. The cells keep away from those
# corners, so that a 5 SE check of bmm's sample is a check of the model, not of the table; the explorer's sampler is
# tested there against the exact EZ moments without bmm's sample (simulate_rt.test.mjs).
if (has_since("rddm", "1.4.1") && has_since("rcswald", "1.4.1") && has_since("rezdm", "1.4.1")) {
  rt_n <- 1e5
  cells <- list()
  stat <- function(x) list(mean = mean(x), se = sd(x) / sqrt(length(x)))
  rt_cell <- function(fn, args, page = NULL) {
    seed <- 437 + length(cells) + 1
    set.seed(seed)
    y <- do.call(get(paste0("r", fn)), c(list(n = rt_n), args))
    p <- args; zr <- if (is.null(p$zr)) .5 else p$zr
    m <- bmm:::.ezdm_moments_4par(p$drift, p$bound, zr, 1)
    T <- max(m$mdt_upper, m$mdt_lower) + 35 / (pi^2 / (2 * p$bound^2) + p$drift^2 / 2)
    pu <- mean(y$response)
    expected <- list(); smean <- list(p_upper = pu); sse <- list(p_upper = sqrt(pu * (1 - pu) / rt_n))
    for (r in c(1, 0)) {
      side <- if (r == 1) "upper" else "lower"
      f <- function(t) exp(dddm(p$ndt + t, rep(r, length(t)), p$drift, p$bound, p$ndt, zr = zr, log = TRUE))
      int <- function(g) sum(vapply(list(c(0, T / 20), c(T / 20, T), c(T, Inf)), function(lim)
        integrate(function(t) g(t) * f(t), lim[1], lim[2], rel.tol = 1e-12, subdivisions = 2000L)$value, 0))
      P <- int(function(t) 1)
      if (r == 1) expected$p_upper <- P
      if (P < .05) next
      mu <- int(identity) / P
      expected[[paste0("mean_", side)]] <- p$ndt + mu
      expected[[paste0("var_", side)]] <- int(function(t) (t - mu)^2) / P
      x <- y$rt[y$response == r]
      a <- stat(x); b <- stat((x - mean(x))^2)
      smean[[paste0("mean_", side)]] <- a$mean; sse[[paste0("mean_", side)]] <- a$se
      smean[[paste0("var_", side)]] <- var(x); sse[[paste0("var_", side)]] <- b$se
    }
    cells[[length(cells) + 1]] <<- c(list(fn = fn, args = args), if (!is.null(page)) list(page = page),
      list(n = rt_n, seed = seed, expected = expected, sample = list(mean = smean, se = sse)))
  }
  for (a in list(list(drift = 0, bound = 1, ndt = .223, zr = .5), list(drift = 1.5, bound = 1, ndt = .223, zr = .5),
                 list(drift = -1, bound = 2, ndt = .2, zr = .3), list(drift = .5, bound = 4.48, ndt = .1, zr = .7),
                 list(drift = 3, bound = .5, ndt = .3, zr = .818), list(drift = 2, bound = 1.5, ndt = .2, zr = .182)))
    rt_cell("ddm", a)
  # cswald: the page's start in crisk and in simple, a crisk cell with negative drift and bias, a fast simple cell,
  # and simple at drift 20.1, where rcswald() draws no lower response (P(lower) 8e-8).
  for (g in list(list(v = "crisk", drift = 1, bound = 1, ndt = .135, zr = .5), list(v = "crisk", drift = -1, bound = 2.46, ndt = .2, zr = .711),
                 list(v = "simple", drift = 1, bound = 1, ndt = .135), list(v = "simple", drift = 3, bound = .407, ndt = .055),
                 list(v = "simple", drift = 20.1, bound = .407, ndt = .055))) {
    if (g$v == "simple") rt_cell("cswald", list(drift = g$drift, bound = 2 * g$bound, ndt = g$ndt), page = list(version = "simple", bound = g$bound))
    else rt_cell("cswald", list(drift = g$drift, bound = g$bound, ndt = g$ndt, zr = g$zr), page = list(version = "crisk", bound = g$bound))
  }
  ez_cell <- function(args) {
    seed <- 437 + length(cells) + 1
    set.seed(seed)
    y <- do.call(rezdm, c(list(n = rt_n), args))
    n <- args$n_trials; four <- args$version == "4par"
    m <- if (four) bmm:::.ezdm_moments_4par(args$drift, args$bound, args$zr, 1) else bmm:::.ezdm_moments_3par(args$drift, args$bound, 1)
    ph <- y$n_upper / n
    expected <- list(p_upper = m$pC); smean <- list(p_upper = mean(ph)); sse <- list(p_upper = sqrt(mean(ph) * (1 - mean(ph)) / (rt_n * n)))
    rows <- if (four) list(list("_upper", m$mdt_upper, m$vrt_upper, m$k3_upper, 0:n, m$k4_upper),
                           list("_lower", m$mdt_lower, m$vrt_lower, m$k3_lower, n - 0:n, m$k4_lower))
      else list(list("", m$MDT, m$VRT, m$k3, rep(n, n + 1), m$k4))
    w <- dbinom(0:n, n, m$pC)
    for (r in rows) {
      k <- r[[5]]; ok <- k >= 2
      inv <- sum(w[ok] / k[ok]) / sum(w[ok]); inv1 <- sum(w[ok] / (k[ok] - 1)) / sum(w[ok])
      e <- list(mean_rt = args$ndt + r[[2]], var_rt = r[[3]], var_mean_rt = r[[3]] * inv, cov_mean_var = r[[4]] * inv,
                var_var_rt = r[[6]] * inv + 2 * r[[3]]^2 * inv1)
      mr <- y[[paste0("mean_rt", r[[1]])]]; vr <- y[[paste0("var_rt", r[[1]])]]
      keep <- !is.na(mr)
      dm <- mr[keep] - e$mean_rt; dv <- vr[keep] - e$var_rt
      xs <- list(mean_rt = mr[keep], var_rt = vr[keep], var_mean_rt = dm^2, cov_mean_var = dm * dv, var_var_rt = dv^2)
      for (key in names(e)) {
        s <- stat(xs[[key]])
        expected[[paste0(key, r[[1]])]] <- e[[key]]; smean[[paste0(key, r[[1]])]] <- s$mean; sse[[paste0(key, r[[1]])]] <- s$se
      }
    }
    # The draw itself at fixed uniforms: for counts k of 2, 3 and n_trials (3par: n_trials), var_rt = qgamma(u_var) and
    # mean_rt = ndt + mdt + slope (var_rt - VRT) + sd qnorm(u_mean) with .ez_rt_terms(), each u shifted by 2^-33 as
    # ezdmCells() shifts its uniforms. u_var 0.536323 is where the earlier qgamma() port failed at the last cell's lower
    # boundary with 2 rts (shape 0.101); a sample of 1e5 cells holds about 0.2 such draws there (measured, 9e-6 per draw).
    uv <- c(1e-9, .001, .1, .536323, .9, .999, 1 - 1e-9); um <- rev(uv)
    at <- lapply(rows, function(r) lapply(if (four) unique(c(2, 3, n)) else n, function(k) {
      t <- bmm:::.ez_rt_terms(r[[3]], r[[4]], r[[6]], k); v <- qgamma(uv + 2^-33, t$shape, t$rate)
      list(row = r[[1]], k = k, var_rt = v, mean_rt = args$ndt + r[[2]] + t$slope * (v - r[[3]]) + t$sd * qnorm(um + 2^-33))
    }))
    cells[[length(cells) + 1]] <<- list(fn = "ezdm", args = args, n = rt_n, seed = seed, expected = expected, sample = list(mean = smean, se = sse),
                                        u_var = uv, u_mean = um, at_uniforms = do.call(c, at))
  }
  # ezdm: the page's start, the smallest trial count bmm accepts (gamma shapes below 1), the largest the page offers,
  # and 4par cells where a boundary often has fewer than 2 responses (n_trials 20, P(lower) 0.09; n_trials 10). The last
  # cell, added after the others so that they keep their seeds, has 2 lower rts in 19.9% of cells (78% of the cells
  # with a lower row), gamma shape 0.101 (P(upper) 0.80), where the earlier qgamma() port failed (math.json).
  for (a in list(list(n_trials = 100, drift = 0, bound = 1, ndt = .223, version = "3par"),
                 list(n_trials = 3, drift = 1.5, bound = 2, ndt = .3, version = "3par"),
                 list(n_trials = 500, drift = -1, bound = 4.48, ndt = .1, version = "3par"),
                 list(n_trials = 100, drift = 1, bound = 1.5, ndt = .2, zr = .6, version = "4par"),
                 list(n_trials = 20, drift = 2, bound = 1, ndt = .2, zr = .7, version = "4par"),
                 list(n_trials = 10, drift = 0, bound = .223, ndt = .3, zr = .3, version = "4par"),
                 list(n_trials = 5, drift = 1, bound = 4.48, ndt = .223, zr = .182, version = "4par")))
    ez_cell(a)
  # ezdmCountTerms() in js/lib/simulate-rt.js against dbinom(): n_trials 2 to 500 by P(upper) from 1e-12 to 1, where a
  # row is certain, rare or (P(upper) 1, lower) absent (NaN).
  ct <- expand.grid(pC = c(1e-12, .001, .09, .3, .5, .804, .999, 1 - 1e-9, 1), n = c(2, 3, 5, 10, 20, 100, 500))
  terms <- lapply(seq_len(nrow(ct)), function(i) {
    n <- ct$n[i]; w <- dbinom(0:n, n, ct$pC[i])
    vapply(list(0:n, n - 0:n), function(k) { ok <- k >= 2
      c(sum(w[ok]), sum(w[ok] / k[ok]) / sum(w[ok]), sum(w[ok] / (k[ok] - 1)) / sum(w[ok])) }, numeric(3))
  })
  pick <- function(j, b) vapply(terms, function(t) t[j, b], 0)
  cells[[length(cells) + 1]] <- list(fn = "ezdm_count_terms", args = list(), pC = ct$pC, n_trials = ct$n,
    share_upper = pick(1, 1), inv_upper = pick(2, 1), inv1_upper = pick(3, 1),
    share_lower = pick(1, 2), inv_lower = pick(2, 2), inv1_lower = pick(3, 2))
  write_fx("simulate_rt", cells)
} else cat("simulate_rt skipped: this bmm lacks rddm(), rcswald() or rezdm()\n")

# --- links -------------------------------------------------------------------
# js/lib/links.js is bmm's link table: link_transform(), internal on CRAN, exported on develop under the same name
# and signature, hence get(). For each link a forward cell (x native, y on the parameter scale) and an inverse cell
# (x on the parameter scale, y native), with the edges where a naive form loses digits or overflows: x near 0 and
# 1e-300 (log1p, softplus), 1e300 and 148 (softplus returns x where log(expm1(x)) overflows), 0 and 1 and 1e-12
# from them (the unit-interval links), angles beyond -pi..pi (tan_half wraps them), and on the way back -745, -40,
# 1e-8 and 710 (exp() under- and overflows, log(1 + exp(-40)) and exp(1e-8) - 1 lose every or half the digits).
# Values outside a link's range (-1 for the positive links) give NaN, NA for softplus, with a warning, muffled
# here. Last, one cell with a NULL link, which bmm reads as identity.
# CRAN 1.4.x returns the cloglog inverse as 1 - exp(-exp(eta)), which is 0 at eta = -40, where develop's
# -expm1(-exp(eta)) and the explorer return exp(-40) = 4.2e-18; below eta ~ -15 the CRAN form is more than 1e-10
# off relative, and 0 below ~ -37.5. Its inverse grid leaves out -40; at -745 both underflow (0 or 5e-324).
if (has_since("link_transform", "1.4.1")) {
  link_transform <- get("link_transform", asNamespace("bmm"))
  unbounded <- c(-50, -3, -1, -0.5, 0, 1e-8, 0.5, 1, 3, 50)
  positive <- c(-1, 0, 1e-300, 1e-8, 0.5, 1, 2, 148, 1e300)
  unit <- c(0, 1e-12, 1e-3, 0.075, 0.5, 0.925, 0.999, 1 - 1e-12, 1)
  native <- list(identity = unbounded, log = positive, softplus = positive, log1p = c(-1, -0.999, positive[-1]),
                 logm1 = c(1, 1 + 1e-10, 1.5, 2, 10, 1e6), inverse = positive, sqrt = positive,
                 logit = unit, probit = unit, tan_half = c(-7, -3.5, -3.14, -1, 0, 1, 3.14, 3.5, 7),
                 loglog = unit, cloglog = unit)
  eta <- c(-745, -40, -3, -0.5, 0, 1e-8, 0.5, 3, 40, 710)
  cells <- list()
  for (l in names(native)) {
    e <- if (l == "cloglog") setdiff(eta, -40) else eta
    cells[[length(cells) + 1]] <- list(fn = "link_transform", link = l, inverse = FALSE, x = native[[l]],
      y = suppressWarnings(link_transform(values = native[[l]], link = l, inverse = FALSE)))
    cells[[length(cells) + 1]] <- list(fn = "link_transform", link = l, inverse = TRUE, x = e,
      y = suppressWarnings(link_transform(values = e, link = l, inverse = TRUE)))
  }
  # NA is written as null: the cell's link
  cells[[length(cells) + 1]] <- list(fn = "link_transform", link = NA, inverse = FALSE, x = unbounded,
    y = link_transform(values = unbounded, link = NULL, inverse = FALSE))
  write_fx("links", cells)
} else cat("links skipped: this bmm lacks link_transform()\n")

# --- circmix: capacity versions and variable precision (bmm 1.5.0) ----------------------------------------------------
# dmixture2p(), dmixture3p() and dimm() with tau, version, K, set_size and ptarget, and the helpers they are built on
# (R/helpers-circmix.R), written to circmix.json only, so that CRAN's circular.json keeps its cells. Page ranges are
# bmm's default priors on the link scale, location +- 3 scale: kappa exp(-1) to exp(5), tau exp(-3) to exp(3), K exp(-0.5)
# to exp(2.5); the cells marked "stress" go beyond them (kappa to 1e4, tau 1e-6 to 1e4, the limits tau Inf and kappa 0)
# where bmm's grids change scheme or its own tests probe it. bmm's kappa table (2001 nodes) is written out whole, so a
# port that builds its own table is compared node for node, and kappa(J), J(kappa) and the two grid schemes are
# compared on their own before any density is.
if (has_since(".circmix_vp_ld", "1.5.0")) {
  ns <- asNamespace("bmm")
  circ <- function(nm) get(nm, ns)
  src <- basename(find.package("bmm"))
  xc <- sort(unique(c(seq(-pi, pi, length.out = 33), 0, 2, -1.5, 0.5, 1, -2.5)))
  cells <- list()
  add <- function(group, fn, args) {
    logd <- do.call(get(fn, ns), c(list(x = xc), args, list(log = TRUE)))
    cells[[length(cells) + 1]] <<- list(fn = fn, group = group, args = args, logd = logd)
  }
  # helpers on their own
  tab <- circ(".circmix_kappa_table")()
  cells[[1]] <- list(fn = "kappa_table", group = "table", args = list(), logkappa = tab$logkappa, dlogkappa = tab$dlogkappa,
                     logJ_min = tab$logJ_min, dlogJ = tab$dlogJ)
  Jv <- c(1e-300, 1e-12, 1e-9, 1e-6, 1e-5, 1.0000001e-5, 1e-3, 0.01, 0.1, 0.5, 1, 1.9999, 2, 2.0001, 3.7, 10, 40, 100, 1e3, 1e4, 9.9999e4,
          1e5, 1.0001e5, 1e6, 1e9)
  cells[[length(cells) + 1]] <- list(fn = "circmix_kappa", group = "table", args = list(), J = Jv, kappa = circ(".circmix_kappa")(Jv))
  kv <- c(1e-6, 0.01, 0.1, 0.37, 1, 2.5, 5, 10, 24.9, 25.1, 50, 100, 148, 500, 999, 1001, 1999, 2001, 1e4, 1e5, 1e6)
  cells[[length(cells) + 1]] <- list(fn = "circmix_J", group = "table", args = list(), kappa = kv, J = circ(".circmix_J")(kv),
                                     A = circ(".circmix_A")(kv), log_i0_scaled = circ(".circmix_log_besselI0_scaled")(kv))
  # the two grid schemes, one component at a time: cos_d from the item to the far side, shapes either side of 2
  nodes <- 81L
  comp <- expand.grid(cos_d = c(1, 0.8, 0, -0.5, -1), shape = c(0.05, 0.5, 1.5, 1.9999, 2, 2.0001, 3, 7, 25, 100, 1e3, 1e4),
                      tau = c(0.05, 0.5, 3, 20))
  comp$logint <- circ(".circmix_vp_component")(comp$cos_d, comp$shape, comp$tau, nodes, tab)
  cells[[length(cells) + 1]] <- list(fn = "vp_component", group = "table", args = list(nodes = nodes), cos_d = comp$cos_d,
                                     shape = comp$shape, tau = comp$tau, logint = comp$logint)

  # a kappa whose gamma shape is `shape` at this tau: J(kappa) = shape * tau
  kappa_at_shape <- function(shape, tau) circ(".circmix_kappa")(shape * tau)

  # --- mixture2p ---
  taus <- c(0, 0.05, 0.5, 3, 20)
  for (tau in taus) for (kappa in c(0.37, 5, 20, 148)) for (p_mem in c(0.6, 1)) if (!(p_mem == 1 && kappa %in% c(0.37, 20)))
    add("page", "dmixture2p", list(mu = 0.3, kappa = kappa, p_mem = p_mem, tau = tau))
  for (ver in c("slot", "slot_averaging")) for (tau in c(0, 0.3, 4)) for (kappa in c(1, 8, 60))
    for (cfg in list(c(K = 3, set_size = 1), c(K = 3, set_size = 2), c(K = 3, set_size = 3), c(K = 3, set_size = 4), c(K = 3, set_size = 6),
                     c(K = 3, set_size = 8), c(K = 0.6, set_size = 1), c(K = 0.6, set_size = 4), c(K = 2.5, set_size = 3),
                     c(K = 12.2, set_size = 2), c(K = 12.2, set_size = 5), c(K = 4, set_size = 2), c(K = 4, set_size = 4), c(K = 4, set_size = 8),
                     c(K = 5, set_size = 8), c(K = 1.5, set_size = 8)))
      if (tau == 0.3 || kappa == 8 || cfg[["set_size"]] %in% c(1, 3, 8))
        add("page", "dmixture2p", list(mu = -0.4, kappa = kappa, tau = tau, K = cfg[["K"]], set_size = cfg[["set_size"]], version = ver))
  # shapes at the switch (J(kappa) = 2 tau, either side), the simple version
  for (tau in c(0.05, 0.5, 3, 20)) for (f in c(1 - 1e-7, 1, 1 + 1e-7))
    add("page", "dmixture2p", list(mu = 0, kappa = kappa_at_shape(2 * f, tau), p_mem = 0.7, tau = tau))
  # a smaller number of nodes
  for (nd in c(41L, 121L)) add("page", "dmixture2p", list(mu = 0, kappa = 6, p_mem = 0.7, tau = 1.2, vp_nodes = nd))
  # stress
  for (tau in c(1e-6, 1e-3, 100, 1e4, 1e6, 1e300, Inf)) for (kappa in c(0.37, 5, 148, 1000, 1e4))
    add("stress", "dmixture2p", list(mu = 0, kappa = kappa, p_mem = 0.7, tau = tau))
  for (kappa in c(0, 1e-8, 1e-3)) for (tau in c(0.05, 1, 20))
    add("stress", "dmixture2p", list(mu = 0, kappa = kappa, p_mem = 0.7, tau = tau))
  for (ver in c("slot", "slot_averaging")) for (tau in c(1e-3, 50)) for (kappa in c(3, 500))
    add("stress", "dmixture2p", list(mu = 0, kappa = kappa, tau = tau, K = 4, set_size = 3, version = ver))
  add("stress", "dmixture2p", list(mu = 0, kappa = 5, p_mem = 0, tau = 1))
  add("stress", "dmixture2p", list(mu = 0, kappa = 5, tau = 1, K = 4, set_size = 4, version = "slot"))

  # --- mixture3p ---
  mus <- list(`1` = 0, `2` = c(0, 1), `3` = c(0, 2, -1.5), `5` = c(0, .5, -.5, 3, -3), `8` = equi(8)$mu)
  mu4 <- c(0, 1, 2, -2)
  for (tau in c(0, 0.3, 4)) for (kappa in c(1, 8, 60)) for (m in mus)
    add("page", "dmixture3p", list(mu = m, kappa = kappa, p_mem = 0.6, p_nt = 0.25, tau = tau))
  add("page", "dmixture3p", list(mu = mus[["3"]], kappa = 8, p_mem = 0.9, p_nt = 0.1, tau = 2))      # no guessing
  add("page", "dmixture3p", list(mu = mus[["3"]], kappa = 8, p_mem = 0, p_nt = 0, tau = 2))          # guessing only
  for (ver in c("slot", "slot_averaging")) for (tau in c(0, 0.3, 4)) for (kappa in c(1, 8, 60)) for (m in mus)
    for (pt in c(0.2, 0.75, 1)) if (pt == 0.75 || tau == 0.3 && kappa == 8)
      for (K in c(1.5, 3, 6)) if (K == 3 || (pt == 0.75 && tau == 0.3))
        add("page", "dmixture3p", list(mu = m, kappa = kappa, tau = tau, K = K, ptarget = pt, version = ver))
  add("page", "dmixture3p", list(mu = mus[["8"]], kappa = 8, tau = 1, K = 4, ptarget = 0.75, version = "slot_averaging"))
  add("page", "dmixture3p", list(mu = mu4, kappa = 8, tau = 1, K = 4, ptarget = 0.75, version = "slot_averaging"))
  for (tau in c(1e-3, 100, Inf)) for (kappa in c(0.37, 148, 1000))
    add("stress", "dmixture3p", list(mu = mus[["3"]], kappa = kappa, p_mem = 0.6, p_nt = 0.2, tau = tau))

  # --- imm ---
  istart <- list(c = 1, a = 1, b = 1, s = 1)
  for (n in c(1, 2, 4, 8)) for (tau in c(0, 0.05, 0.5, 5)) for (kappa in c(0.37, 7.39, 148))
    add("page", "dimm", c(equi(n), istart, list(kappa = kappa, tau = tau)))
  for (tau in c(0.3, 4)) {
    add("page", "dimm", c(spaced(8, .5), istart, list(kappa = 8, tau = tau)))
    for (p in list(list(c = 20.1, a = .0498, s = 20.1), list(c = .0498, a = 20.1, s = .0498), list(c = 5, a = 2, s = 2), list(c = 0, a = 1, s = 1),
                   list(c = 1, a = 0, s = 1), list(c = 1, a = 1, s = 0), list(b = 0), list(b = 5)))
      add("page", "dimm", c(equi(8), modifyList(c(istart, list(kappa = 8, tau = tau)), p)))
  }
  for (tau in c(1e-3, 100, Inf)) for (kappa in c(0.37, 148, 1000))
    add("stress", "dimm", c(equi(4), istart, list(kappa = kappa, tau = tau)))

  write_fx("circmix", cells, extra = list(x = xc, bmm_source = paste0("origin/develop@", sub("^develop-", "", src))))

  # Simulated data on the same pages (E9) with variable precision and the capacity versions: the expected statistics by
  # integrate() over develop's d*() and the statistics of 1e5 draws from its r*(), as simulate.json does, cells numbered
  # from seed 537 (simulate.json uses 438 to 462).
  sim_specs <- list(
    list("mixture2p", list(mu = 0, kappa = 8, p_mem = .7, tau = 1)),
    list("mixture2p", list(mu = 0, kappa = 148, p_mem = .9, tau = 20)),
    list("mixture2p", list(mu = 0, kappa = .5, p_mem = .6, tau = .05)),
    list("mixture2p", list(mu = 0, kappa = 8, K = 2.7, set_size = 4, tau = 0, version = "slot")),
    list("mixture2p", list(mu = 0, kappa = 8, K = 2.7, set_size = 2, tau = 1, version = "slot_averaging")),
    list("mixture2p", list(mu = 0, kappa = 20, K = 6, set_size = 8, tau = 0, version = "slot_averaging")),
    list("mixture3p", list(mu = c(0, 2, -1.5), kappa = 8, p_mem = .5, p_nt = .3, tau = 1)),
    list("mixture3p", list(mu = c(0, 1, 2, -2), kappa = 8, K = 3, ptarget = .75, tau = .3, version = "slot")),
    list("mixture3p", list(mu = c(0, .5, -.5, 3, -3), kappa = 20, K = 4, ptarget = .6, tau = 1, version = "slot_averaging")),
    list("imm", c(equi(4), istart, list(kappa = 8, tau = 1))),
    list("imm", c(equi(8), list(c = 5, a = 2, b = 1, s = 2, kappa = 30, tau = 5)))
  )
  sim_cells <- Map(function(sp, i) sim_cell(sp[[1]], sp[[2]], 537 + i), sim_specs, seq_along(sim_specs))
  write_fx("simulate_circmix", unname(sim_cells), extra = list(bmm_source = paste0("origin/develop@", sub("^develop-", "", src))))
} else cat("circmix skipped: this bmm lacks the capacity versions and variable precision\n")

# --- tcc ---------------------------------------------------------------------
# Target confusability competition (tcc(), from bmm 1.5.0): tcc_similarity() and dtcc(). Every cell carries the
# similarity vector bmm built (the density cells are tested on it, so a miss in the shape does not hide a miss in the
# density) plus shape, kappa and n_options to rebuild it in JS. logp[[j]] is dtcc(log = TRUE) at the distance classes
# 0, 1, ..., n_options / 2 for d[j]: the density depends on the error only through its distance class, so this holds
# every value dtcc() can return for the cell. bmm integrates on a 120-node Gauss-Legendre rule (.gl_rule(120)); the
# JS port runs on the same rule, whose nodes are written once as the first cell. bmm_source names the branch and
# commit the cells come from (set BMM_FIXTURE_SOURCE; the dev runner leaves it empty).
if (has_since("dtcc", "1.5.0")) {
  cells <- list()
  gl <- bmm:::.gl_rule(bmm:::.tcc_gl_nodes)
  cells[[1]] <- list(fn = ".gl_rule", args = list(n = bmm:::.tcc_gl_nodes), nodes = gl$nodes, weights = gl$weights)
  # tcc_similarity(): both shapes, kappa from near 0 to far past the default prior's range, several wheel sizes
  for (shape in c("vonmises", "laplace")) for (n_opt in c(360, 180, 60, 12, 4)) {
    kappas <- if (n_opt == 360) c(1e-9, 0.01, 0.3, 1, 2.5, 8, 20, 1 / deg2rad(20), 1 / deg2rad(1), 148, 500) else c(0.01, 1, 8, 60)
    for (k in kappas)
      cells[[length(cells) + 1]] <- list(fn = "tcc_similarity", args = list(shape = shape, kappa = k, n_options = n_opt),
        similarity = tcc_similarity(shape, kappa = k, n_options = n_opt))
  }
  # dtcc() at every distance class
  d_grid <- c(-1.5, 0, 0.05, 0.37, 1, 2, 4, 8, 12, 30, 40)
  dens_cell <- function(sim, d, n_opt, shape = NULL, kappa = NULL, label = NULL) {
    x <- 2 * pi * (0:(n_opt / 2)) / n_opt
    lp <- lapply(d, function(v) dtcc(x, d = v, similarity = sim, n_options = n_opt, log = TRUE))
    # the density is symmetric in the error: the left side agrees with the right
    stopifnot(identical(dtcc(-x[-1], d = d[2], similarity = sim, n_options = n_opt, log = TRUE), lp[[2]][-1]))
    list(fn = "dtcc", args = list(shape = if (is.null(shape)) NA else shape, kappa = if (is.null(kappa)) NA else kappa,
                          n_options = n_opt, similarity = sim, d = d, label = if (is.null(label)) NA else label),
         logp = lp)
  }
  for (shape in c("vonmises", "laplace")) {
    for (k in c(0.3, 2.5, 8, 20, 60)) {
      f <- tcc_similarity(shape, kappa = k)
      cells[[length(cells) + 1]] <- dens_cell(f, d_grid, 360, shape, k)
    }
    for (n_opt in c(180, 60, 12, 4)) for (k in c(1, 8)) {
      f <- tcc_similarity(shape, kappa = k, n_options = n_opt)
      cells[[length(cells) + 1]] <- dens_cell(f, d_grid, n_opt, shape, k)
    }
  }
  # the example similarity of bmm's help page, and sharp ones: kappa 1/deg2rad(1) (a 1-degree Laplace) and
  # exp(-(0:180)) - exp(-180), where a far option's integrand peaks below the window's former lower end
  cells[[length(cells) + 1]] <- dens_cell(tcc_similarity("laplace", kappa = 1 / deg2rad(20)), d_grid, 360, "laplace", 1 / deg2rad(20))
  cells[[length(cells) + 1]] <- dens_cell(tcc_similarity("laplace", kappa = 1 / deg2rad(1)), d_grid, 360, "laplace", 1 / deg2rad(1))
  cells[[length(cells) + 1]] <- dens_cell(exp(-(0:180)) - exp(-180), c(0.37, 2, 12, 30), 360, label = "sharp")
  cells[[length(cells) + 1]] <- dens_cell(tcc_similarity("vonmises", kappa = 500), c(0.37, 2, 12, 30), 360, "vonmises", 500)
  # measured-looking similarities that are not a parametric shape: non-monotone, with a plateau, with zeros
  cells[[length(cells) + 1]] <- dens_cell(pmax(0, cos(pi * (0:180) / 180 * 1.5)) * exp(-(0:180) / 90) / 1, d_grid, 360, label = "cos ripple")
  cells[[length(cells) + 1]] <- dens_cell(c(1, 0.5, 0), d_grid, 4, label = "n_options 4")
  cells[[length(cells) + 1]] <- dens_cell(c(1, 0.8, 0.8, 0.1), d_grid, 6, label = "plateau")
  cells[[length(cells) + 1]] <- dens_cell(c(1, rep(0, 180)), d_grid, 360, label = "similarity 0 away from the target")
  cells[[length(cells) + 1]] <- dens_cell(rep(1, 181), c(0, 1, 5), 360, label = "similarity 1 everywhere")
  # the response error to distance class mapping, in radians: the edges of a bin (half-way values), +-pi in one bin,
  # errors beyond +-pi (bmm bins them modulo n_options), 0.4 bins, and the vectorised d of dtcc()
  f <- tcc_similarity("laplace", kappa = 1 / deg2rad(20))
  bin <- 2 * pi / 360
  xe <- c(0, 0.4 * bin, 0.5 * bin, 0.5000001 * bin, -0.5 * bin, -0.5000001 * bin, 1, -1, pi, -pi, pi - 0.4 * bin, pi - 0.6 * bin,
          -pi + 0.4 * bin, 2 * pi, -2 * pi, 3 * pi / 2, 90.4 * bin, -179.5 * bin, 179.5 * bin, 179.5000001 * bin)
  ed <- c(2, 0.5, 8, 2, 2, 0, 1, 3, 2, 2, 2, 2, 2, 0.37, 2, 12, 4, 4, 4, 4)
  cells[[length(cells) + 1]] <- list(fn = "dtcc_x", args = list(x = xe, d = ed, n_options = 360, similarity = f),
    logd = dtcc(xe, d = ed, similarity = f, n_options = 360, log = TRUE),
    bin = bmm:::.tcc_bin(xe, 360, "radians"))
  xe2 <- c(0, 0.3 * 2 * pi / 12, 0.5 * 2 * pi / 12, 2 * pi * 5 / 12, 2 * pi * 6 / 12, -2 * pi * 6 / 12)
  f12 <- tcc_similarity("vonmises", kappa = 2, n_options = 12)
  cells[[length(cells) + 1]] <- list(fn = "dtcc_x", args = list(x = xe2, d = 1.5, n_options = 12, similarity = f12),
    logd = dtcc(xe2, d = 1.5, similarity = f12, n_options = 12, log = TRUE), bin = bmm:::.tcc_bin(xe2, 12, "radians"))
  # integer units: .tcc_bin(units = "bins") reduces modulo n_options onto (-n_options / 2, n_options / 2]
  bi <- c(0, 1, -1, 179, 180, 181, -180, -181, 360, 541, -540, 3600)
  cells[[length(cells) + 1]] <- list(fn = ".tcc_bin_units", args = list(x = bi, n_options = 360),
    bin = bmm:::.tcc_bin(bi, 360, "bins"))
  write_fx("tcc", cells, extra = list(bmm_source = Sys.getenv("BMM_FIXTURE_SOURCE", "")))
} else cat("tcc skipped: this bmm lacks dtcc()\n")

# --- tcc_counts --------------------------------------------------------------
# The count sampler of the tcc page held to rtcc(): per cell the probability of each distance class 0, ..., n_options / 2
# (dtcc(), exp of the log probability of one option) and bmm's sample of 1e5 trials as shares of each class (|offset| in
# options, a trial at distance k, 0 < k < n_options / 2, falls on either side). seed is set before rtcc().
if (has_since("rtcc", "1.5.0")) {
  cnt_n <- 1e5
  cells <- list()
  for (g in list(list(shape = "laplace", kappa = 1 / deg2rad(20), n_options = 360, d = 2),
                 list(shape = "vonmises", kappa = 8, n_options = 360, d = exp(.5)),
                 list(shape = "laplace", kappa = 2.86, n_options = 180, d = 0.5),
                 list(shape = "vonmises", kappa = 3, n_options = 72, d = 5),
                 list(shape = "laplace", kappa = 1, n_options = 36, d = 12),
                 list(shape = "vonmises", kappa = 2, n_options = 12, d = 1.5))) {
    seed <- 5900 + length(cells) + 1
    f <- tcc_similarity(g$shape, kappa = g$kappa, n_options = g$n_options)
    half <- g$n_options / 2
    x <- 2 * pi * (0:half) / g$n_options
    probs <- dtcc(x, d = g$d, similarity = f, n_options = g$n_options)
    set.seed(seed)
    y <- rtcc(cnt_n, d = g$d, similarity = f, n_options = g$n_options)
    k <- abs(round(y * g$n_options / (2 * pi)))
    p <- tabulate(k + 1, nbins = half + 1) / cnt_n
    cells[[length(cells) + 1]] <- list(fn = "tcc", seed = seed, n = cnt_n, args = g, probs = probs, p = p)
  }
  write_fx("tcc_counts", cells, extra = list(bmm_source = Sys.getenv("BMM_FIXTURE_SOURCE", "")))
} else cat("tcc_counts skipped: this bmm lacks rtcc()\n")

# --- ezcdm -------------------------------------------------------------------
# The EZ circular diffusion model (bmm 1.5.0): .ezcdm_moments() (the von Mises concentration, log I0, R = I1 / I0 and the
# moments of the response time, in bmm's four regimes: kappa below 0.01, below 0.25, 0.25 to 100, above 100, and the
# switch to bmm's own large-kappa expansion above 1000), the Bessel functions the port rebuilds
# (besselI(expon.scaled = TRUE)), the angle summaries' variances through I2 / I0, and dezcdm(). Sliders: drift
# exp(0.5 +- 3), bound exp(0.5 +- 3), ndt exp(-1.5 +- 1.5) from bmm's default priors; the grids reach beyond them.
if (has_since("dezcdm", "1.5.0")) {
  cells <- list()
  ezcdm_kappa <- c(1e-6, 1e-4, .005, .0099, .0101, .1, .2499, .2501, .5, 1, 2, 5, 10, 30, 31, 99.9, 100.1, 150, 500, 999, 1001,
                   1100, 1e4)
  for (b in c(.0498, .5, 1.65, 20.1)) for (ndt in c(.0498, .3, 1)) {
    m <- bmm:::.ezcdm_moments(ezcdm_kappa / b, b, ndt)
    cells[[length(cells) + 1]] <- list(fn = "ezcdm_moments", args = list(drift = ezcdm_kappa / b, bound = b, ndt = ndt),
      moments = m[c("kappa", "log_I0", "R", "MRT", "VRT", "k3", "k4")])
  }
  # drifts of the page's own range at three bounds, the slider corners included
  ezcdm_drift <- c(.0821, .2, .5, 1, 1.65, 3, 10, 33.1)
  for (b in c(.0498, 1, 20.1)) {
    m <- bmm:::.ezcdm_moments(ezcdm_drift, b, .3)
    cells[[length(cells) + 1]] <- list(fn = "ezcdm_moments", args = list(drift = ezcdm_drift, bound = b, ndt = .3),
      moments = m[c("kappa", "log_I0", "R", "MRT", "VRT", "k3", "k4")])
  }
  # the scaled Bessel functions at and around the port's switch (k = 30), up to 1e4 (besselI() returns 0 from 1e5 on, which
  # is why bmm switches to its own expansion above 1000)
  bk <- c(1e-10, 1e-3, .1, .5, 1, 2, 5, 10, 20, 29.99, 30, 30.01, 31, 50, 100, 300, 700, 1e3, 1e4)
  cells[[length(cells) + 1]] <- list(fn = "ezcdm_bessel", args = list(kappa = bk),
    i0 = besselI(bk, 0, expon.scaled = TRUE), i1 = besselI(bk, 1, expon.scaled = TRUE), i2 = besselI(bk, 2, expon.scaled = TRUE))
  # dezcdm(): both versions (they differ in the drift angle only: 3par fixes it at 0), trial counts from 3 to 500,
  # observed statistics at the expected values and away from them, var_angle at 0 and 1, mean_angle on both sides of
  # the drift angle and at +-pi, observed var_rt and mean_rt far from the expected ones.
  ezcdm_par <- list(c(.5, 1, .3, 0), c(.0821, 20.1, .0498, 0), c(33.1, .0498, 1, 0), c(1.65, 1.65, .3, 0),
                    c(.2, .5, .1, 0), c(3, 1, .2, 0), c(10, 3, .3, 0), c(.0821, .0498, .05, 0), c(33.1, 20.1, 1, 0))
  ezcdm_par4 <- list(c(.5, 1, .3, 1.2), c(2, 1.5, .3, -2.9), c(.0821, 5, .1, 2.5), c(1.65, 1.65, .3, .3), c(10, 3, .5, -.7))
  n_trials <- c(3, 3, 20, 100, 100, 500, 500, 100)
  var_angle <- function(R) c(1 - R, 0, 1, .5, 1 - R, 1 - R * .9, 1 - R, .02)
  for (ver in c("3par", "4par")) for (p in if (ver == "3par") ezcdm_par else ezcdm_par4) {
    m <- bmm:::.ezcdm_moments(p[1], p[2], p[3])
    mean_angle <- p[4] + c(0, .5, -.3, pi - p[4], 0, .1, -.05, 3)
    mean_angle <- ifelse(mean_angle > pi, mean_angle - 2 * pi, mean_angle)
    mean_rt <- m$MRT + sqrt(m$VRT / n_trials) * c(0, 1, -1, 0, 3, .5, 0, -6)
    var_rt <- m$VRT * c(1, .8, 1.3, 1, 2.5, 1, .5, 1)
    va <- var_angle(m$R)
    cells[[length(cells) + 1]] <- list(fn = "dezcdm", args = list(mean_angle = mean_angle, var_angle = va, mean_rt = mean_rt,
      var_rt = var_rt, n_trials = n_trials, drift = p[1], bound = p[2], ndt = p[3], driftangle = p[4], version = ver),
      logd = dezcdm(mean_angle, va, mean_rt, var_rt, n_trials, p[1], p[2], p[3], driftangle = p[4], log = TRUE))
  }
  write_fx("ezcdm", cells, extra = list(bmm_source = Sys.getenv("BMM_FIXTURE_SOURCE", "bmm develop")))
} else cat("ezcdm      skipped: this bmm lacks dezcdm()\n")

# --- psychometric (bmm 1.5.0) ---------------------------------------------------
# dpsychometric_function() and the closed form behind psychometric_threshold(), all seven sigmoids. Each density cell is
# one parameter set with flat parallel vectors intensity, x (positive responses) and logd, log = TRUE. Kept apart from
# the other files: new JSON files only. Source: set BMM_FIXTURE_SOURCE to "<ref>@<sha>" (the dev runner leaves it unset).
if (has_since("dpsychometric_function", "1.5.0")) {
  psy_source <- Sys.getenv("BMM_FIXTURE_SOURCE", "bmm develop")
  psy_sigmoids <- c("normal", "logistic", "gumbel_min", "gumbel_max", "weibull", "lognormal", "loglogistic")
  psy_log <- c("weibull", "lognormal", "loglogistic")
  psy_cell <- function(sigmoid, midpoint, width, guess, lapse, n_trials, intensity, x, tag) {
    g <- expand.grid(i = seq_along(intensity), k = seq_along(x))
    xi <- intensity[g$i]; xk <- x[g$k]
    list(fn = "dpsychometric_function", tag = tag, sigmoid = sigmoid,
      args = list(midpoint = midpoint, width = width, guess = guess, lapse = lapse, n_trials = n_trials),
      intensity = xi, x = xk,
      logd = dpsychometric_function(xk, xi, midpoint = midpoint, width = width, guess = guess, lapse = lapse,
        n_trials = n_trials, sigmoid = sigmoid, log = TRUE))
  }
  counts_for <- function(n) if (n <= 10) 0:n else unique(c(0, 1, n %/% 2, n - 1, n))
  cells <- list()
  for (sg in psy_sigmoids) {
    lg <- sg %in% psy_log
    # linear axis: range 0 to 1, midpoint .5; log axis: three decades, midpoint 0.1
    int_grid <- if (lg) 10^seq(-3, 0, length.out = 7) else seq(0, 1, length.out = 7)
    mid <- if (lg) 0.1 else 0.5
    wid <- if (lg) 1 else 0.3
    # guess x lapse grid at n_trials 1 and 10; a subset at 100 and 1000
    for (gs in c(0, 0.01, 0.25, 0.5, 0.9)) for (lp in c(0, 0.02, 0.2, 0.5)) {
      for (n in c(1, 10)) cells[[length(cells) + 1]] <- psy_cell(sg, mid, wid, gs, lp, n, int_grid, counts_for(n), "rates")
    }
    for (n in c(100, 1000)) for (r in list(c(0, 0), c(0.5, 0.02), c(0.25, 0.2), c(0.9, 0.5)))
      cells[[length(cells) + 1]] <- psy_cell(sg, mid, wid, r[1], r[2], n, int_grid, counts_for(n), "counts")
    # width from 0.01 to 100 relative to the intensity range (1 on the linear axis, 3 log units on the log axis)
    for (w in c(0.01, 0.1, 1, 10, 100)) for (n in c(1, 10))
      cells[[length(cells) + 1]] <- psy_cell(sg, mid, w, 0.5, 0.02, n, if (lg) 10^seq(-3, 2, length.out = 11) else seq(-0.5, 1.5, length.out = 11),
        counts_for(n), "width")
    # midpoints over three decades (log axis); shifted midpoints on the linear axis
    for (m in if (lg) c(0.01, 1, 10) else c(-2, 0, 3)) for (w in if (lg) c(0.3, 3) else c(0.5, 5))
      cells[[length(cells) + 1]] <- psy_cell(sg, m, w, 0.25, 0.05, 10, if (lg) 10^seq(-3, 3, length.out = 13) else m + seq(-3, 3, length.out = 13) * w,
        c(0, 3, 7, 10), "midpoint")
    # the tails: width = zspan makes z the intensity itself (linear axis); z about -40 and +40, and far beyond
    zspan <- bmm:::.psychometric_z_constants(sg)[["zspan"]]
    zmid <- bmm:::.psychometric_z_constants(sg)[["zmid"]]
    ztail <- c(-200, -40, -30, -5, 0, 5, 30, 40, 200)
    tail_int <- if (lg) exp(ztail - zmid) else ztail - zmid
    for (r in list(c(0, 0), c(0.5, 0.02), c(0.1, 0)))
      cells[[length(cells) + 1]] <- psy_cell(sg, if (lg) 1 else 0, zspan, r[1], r[2], 10, tail_int, c(0, 1, 5, 9, 10), "tails")
    # the cases of bmm's tests: x = 1 at z = -30 (log density finite), x = 0 there, zero rates at z = +-5, +-30
    cells[[length(cells) + 1]] <- psy_cell(sg, if (lg) 1 else 0, zspan, 0, 0, 1, if (lg) exp(c(-30, 30, -5, 5) - zmid) else c(-30, 30, -5, 5) - zmid, 0:1, "bmm_tests")
    cells[[length(cells) + 1]] <- psy_cell(sg, 1, 1.5, 0.5, 0.04, 10, c(0.2, 0.5, 1, 2, 4), c(3, 5, 6, 9, 10), "bmm_tests")
  }
  cat(sprintf("psychometric: %d density cells\n", length(cells)))
  # .psychometric_z_constants() and .psychometric_z()
  for (sg in psy_sigmoids) {
    k <- bmm:::.psychometric_z_constants(sg)
    cells[[length(cells) + 1]] <- list(fn = ".psychometric_z_constants", sigmoid = sg, zmid = unname(k[["zmid"]]), zspan = unname(k[["zspan"]]))
    lg <- sg %in% psy_log
    xs <- if (lg) 10^seq(-3, 3, length.out = 13) else seq(-3, 3, length.out = 13)
    for (wm in list(c(if (lg) 0.1 else 0.5, 0.3), c(if (lg) 1 else -1, 5), c(if (lg) 10 else 0, 0.02)))
      cells[[length(cells) + 1]] <- list(fn = ".psychometric_z", sigmoid = sg, args = list(midpoint = wm[1], width = wm[2]),
        intensity = xs, z = bmm:::.psychometric_z(xs, wm[1], wm[2], sg))
    # .psychometric_x_at()
    f <- c(1e-12, 0.001, 0.05, 0.25, 0.5, 0.75, 0.95, 0.999, 1 - 1e-12)
    for (wm in list(c(if (lg) 0.1 else 0.5, 0.3), c(if (lg) 1 else -1, 5)))
      cells[[length(cells) + 1]] <- list(fn = ".psychometric_x_at", sigmoid = sg, args = list(midpoint = wm[1], width = wm[2]),
        f = f, x = bmm:::.psychometric_x_at(f, wm[1], wm[2], sg))
  }
  # .psychometric_threshold_at(): p over 0.05 to 0.95 and at and beyond the asymptotes; NA (undefined) is written "NA"
  for (sg in psy_sigmoids) {
    lg <- sg %in% psy_log
    for (par in list(list(midpoint = if (lg) 0.1 else 0.5, width = if (lg) 1 else 0.3, guess = 0.5, lapse = 0),
                     list(midpoint = if (lg) 0.1 else 0.5, width = if (lg) 1 else 0.3, guess = 0.5, lapse = 0.1),
                     list(midpoint = if (lg) 1 else 0, width = if (lg) 0.2 else 2, guess = 0, lapse = 0.02),
                     list(midpoint = if (lg) 0.05 else 1, width = if (lg) 3 else 0.05, guess = 0.25, lapse = 0.3),
                     list(midpoint = if (lg) 10 else -1, width = if (lg) 0.01 else 100, guess = 0.9, lapse = 0.5))) {
      top <- 1 - par$lapse * (1 - par$guess)
      p <- sort(unique(c(seq(0.05, 0.95, by = 0.05), 0, 0.01, par$guess, par$guess + 1e-9, top - 1e-9, top, 0.99, 1)))
      at <- bmm:::.psychometric_threshold_at(p, par, sg)
      cells[[length(cells) + 1]] <- list(fn = ".psychometric_threshold_at", sigmoid = sg, args = par, p = p,
        threshold = at$threshold, slope = at$slope)
    }
  }
  write_fx("psychometric", cells, extra = list(bmm_source = psy_source))

  # --- simulate_psychometric: rpsychometric_function() against bmm's probabilities ----------------------------------
  # Per cell: the log probability of a positive response bmm samples from (bmm:::.psychometric_log_probs(), exp() of
  # its `one`), and the proportion of positive responses in 1e5 trials from rpsychometric_function(): n_trials = 10 over
  # 1e4 observations (the count is the sum of the observations, a binomial of 1e5 trials) or n_trials = 1 over 1e5.
  # Cell i draws after set.seed(437 + i) and records the seed.
  cells <- list()
  psy_n <- 1e5
  psy_sample <- function(sigmoid, intensity, midpoint, width, guess, lapse, n_trials) {
    seed <- 437 + length(cells) + 1
    set.seed(seed)
    n_obs <- psy_n / n_trials
    y <- rpsychometric_function(n_obs, intensity, midpoint = midpoint, width = width, guess = guess, lapse = lapse,
      n_trials = n_trials, sigmoid = sigmoid)
    lp <- bmm:::.psychometric_log_probs(intensity, midpoint, width, guess, lapse, sigmoid)
    p <- sum(y) / psy_n
    cells[[length(cells) + 1]] <<- list(fn = "rpsychometric_function", seed = seed, n = psy_n, sigmoid = sigmoid,
      args = list(intensity = intensity, midpoint = midpoint, width = width, guess = guess, lapse = lapse, n_trials = n_trials),
      log_p_one = lp$one, log_p_zero = lp$zero, p = p, se = sqrt(p * (1 - p) / psy_n))
  }
  for (sg in psy_sigmoids) {
    lg <- sg %in% psy_log
    mid <- if (lg) 0.1 else 0.5; wid <- if (lg) 1 else 0.3
    psy_sample(sg, mid, mid, wid, 0.5, 0.02, 10)                 # at the midpoint
    psy_sample(sg, if (lg) 0.3 else 0.7, mid, wid, 0.25, 0.1, 1)  # above it
    psy_sample(sg, if (lg) 0.002 else -0.2, mid, wid, 0.01, 0.2, 10)  # below it, rare responses
  }
  psy_sample("normal", 0, 0.5, 0.05, 0.5, 0.5, 1)   # far below the midpoint: P = guess, the plateau
  psy_sample("weibull", 1, 0.1, 0.05, 0, 0, 10)     # far above: P = 1
  write_fx("simulate_psychometric", cells, extra = list(bmm_source = psy_source))
} else cat("psychometric skipped: this bmm lacks dpsychometric_function()\n")

cat("bmm", version, "->", out, "\n")
