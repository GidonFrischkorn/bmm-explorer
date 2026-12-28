#!/usr/bin/env Rscript
# Runs the "In bmm" snippets the pages print, as a reader would copy them, and records the warnings. The fixture
# script (R/make_fixtures.R) calls only the d*() functions; the model constructors, bmf() and the fit line of each
# snippet would otherwise never reach the oracle's warnings.
#
# Usage: Rscript R/check_snippets.R <snippets.json> [<warnings_file> [<where_file>]]
#   snippets.json   written by tests/snippets/extract.mjs from the rendered site: {snippets: [{page, states, code}]}
#   warnings_file   one line per warning, "<call><TAB><message>", exactly as R/make_fixtures.R writes it, so that the
#                   oracle workflow matches it with the same rule. Empty means none.
#   where_file      the same warnings with the page and the first state of the snippet in front:
#                   "<page><TAB><state><TAB><call><TAB><message>"
# BMM_SRC, if set, is the directory of a bmm source tree; it is loaded with pkgload::load_all() instead of the
# installed package (a local check against a development snapshot; the CI job does not set it).
#
# Each snippet is evaluated top to bottom on a null graphics device, with two changes. The `library(bmm)` line is
# skipped (bmm is loaded above, from BMM_SRC if given). The `fit <- bmm(formula = F, data = my_data, model = model)`
# line is run as `default_prior(F, data = my_data, model = model)`: the formula check that raises a deprecated
# parameter name in a formula runs where formula, data and model meet, and default_prior() does that without Stan.
# A snippet that has no such line (a design bmm stops on, where the page prints the fit line as a comment; imm at
# set size 1) is run as it is. my_data comes from the recipe of the page below. Exit status 1 if a snippet raises an
# error, if a page has no recipe, or if a bmm call other than the fit line is found that cannot be rewritten.
args <- commandArgs(trailingOnly = TRUE)
if (!length(args)) stop("usage: Rscript R/check_snippets.R <snippets.json> [<warnings_file> [<where_file>]]")
input <- args[1]
warnings_file <- if (length(args) > 1) args[2] else NULL
where_file <- if (length(args) > 2) args[3] else NULL

current <- list(page = "", state = "")
one_line <- function(s)
  trimws(gsub("[ \t\r\n]*[\t\r\n][ \t\r\n]*", " ", iconv(s, "", "UTF-8", sub = "byte"), useBytes = TRUE))
for (f in c(warnings_file, where_file)) {
  dir.create(dirname(f), showWarnings = FALSE, recursive = TRUE)
  invisible(file.create(f))
}
# The handler never raises (as in make_fixtures.R); a warning that suppressWarnings() muffles on the way up is not
# recorded, since a reader sees none either.
globalCallingHandlers(warning = function(w) tryCatch({
  call <- conditionCall(w)
  call <- if (is.null(call)) "" else one_line(deparse1(call))
  msg <- one_line(conditionMessage(w))
  if (!is.null(warnings_file)) cat(call, "\t", msg, "\n", sep = "", file = warnings_file, append = TRUE)
  if (!is.null(where_file))
    cat(current$page, "\t", current$state, "\t", call, "\t", msg, "\n", sep = "", file = where_file, append = TRUE)
}, error = function(e) NULL))

src <- Sys.getenv("BMM_SRC")
if (nzchar(src)) {
  pkgload::load_all(src, quiet = TRUE, export_all = FALSE)
} else {
  suppressPackageStartupMessages(library(bmm))
}
cat("bmm", as.character(packageVersion("bmm")), if (nzchar(src)) "(loaded from source)" else "(installed)", "\n")

# The data of each page: a small synthetic data frame with the columns that page's model and formulas need. A recipe
# gets the evaluated `model` (and the snippet's environment) and takes the column names from the constructor's own arguments, so a snippet variant
# (a version, a set size, a number of ratings) gets the columns it names. 12 rows, fixed seed. A page without a recipe
# is an error: a new page cannot pass unchecked.
set.seed(2024)
n_row <- 12
vars <- function(model, ...) unlist(c(unclass(model)$resp_vars, unclass(model)$other_vars)[c(...)], use.names = FALSE)
angles <- function(cols) as.data.frame(setNames(replicate(length(cols), runif(n_row, -pi, pi), simplify = FALSE), cols))
counts <- function(cols, size = 20) {
  as.data.frame(t(vapply(seq_len(n_row), function(i) as.vector(rmultinom(1, size, rep(1, length(cols)))), numeric(length(cols))))) |>
    setNames(cols)
}
# stimulus (0 noise, 1 signal) and a two-level condition, crossed, for the signal detection formulas
design <- function() data.frame(stimulus = rep(0:1, each = n_row / 2), condition = factor(rep(c("a", "b"), n_row / 2)))
circular <- function(model, ...) angles(vars(model, "resp_error", ...))
# the capacity versions of the mixture models also name a set size column: sizes from 1 to the largest set the model
# has colours for, a non-target's colour NA on the trials that do not show it
with_set_size <- function(d, model) {
  size <- vars(model, "set_size")
  if (!is.character(size)) return(d)
  nt <- vars(model, "nt_features")
  d[[size]] <- rep_len(seq_len(if (length(nt)) length(nt) + 1 else 8), n_row)
  for (i in seq_along(nt)) d[[nt[i]]][d[[size]] < i + 1] <- NA
  d
}
recipes <- list(
  # response error in radians, plus the non-target colours and distances where the model has them
  "models/mixture2p" = function(model, env) with_set_size(circular(model), model),
  "models/tcc"       = function(model, env) circular(model),
  "models/sdm"       = function(model, env) circular(model),
  "models/mixture3p" = function(model, env) with_set_size(circular(model, "nt_features"), model),
  "models/imm"       = function(model, env) cbind(circular(model, "nt_features"),
                         as.data.frame(setNames(replicate(length(vars(model, "nt_distances")), runif(n_row, 0.2, pi), simplify = FALSE),
                                                vars(model, "nt_distances")))),
  # counts per response category. The number of
  # candidates per category of m3 is not a column: bmm stores the numbers given to m3() itself.
  "models/m3"        = function(model, env) counts(vars(model, "resp_cats")),
  # the mpt also takes the guessing rates as columns: the snippet's own `rates` vector, one value per covariate
  "models/mpt"       = function(model, env) {
    cov <- unclass(model)$other_vars$covariates
    if (!all(cov %in% names(env$rates))) stop("the snippet's `rates` does not name every covariate: ", paste(cov, collapse = ", "))
    cbind(counts(vars(model, "resp_cats")), as.data.frame(as.list(env$rates[cov]))[rep(1, n_row), , drop = FALSE])
  },
  # signal detection: counts of "old" responses, per rating, per correct choice or per rank
  "models/sdt_yn"      = function(model, env) cbind(design(), n_trials = 100, n_old = sample(0:100, n_row, replace = TRUE)) |>
                           (\(d) setNames(d, replace(names(d), names(d) == "n_old", vars(model, "response"))))(),
  "models/sdt_mafc"    = function(model, env) data.frame(n_correct = sample(30:90, n_row, replace = TRUE), n_trials = 100) |>
                           (\(d) setNames(d, c(vars(model, "response"), vars(model, "n_trials"))))(),
  "models/sdt_rating"  = function(model, env) cbind(design(), counts(vars(model, "response"))),
  "models/sdt_ranking" = function(model, env) counts(vars(model, "response")),
  # counts of positive responses at a range of intensities (above 0, for the sigmoids on a log scale)
  "models/psychometric_function" = function(model, env) data.frame(n = sample(10:40, n_row, replace = TRUE), i = seq(0.1, 1.2, length.out = n_row), t = 40) |>
                           (\(d) setNames(d, c(vars(model, "response"), vars(model, "intensity"), vars(model, "n_trials"))))(),
  # response times in seconds and a 0/1 response; the summary statistics of a cell for ezdm
  "models/ddm"         = function(model, env) data.frame(rt = runif(n_row, 0.3, 1.5), response = rep(0:1, n_row / 2)),
  "models/cswald"      = function(model, env) data.frame(rt = runif(n_row, 0.3, 1.5), response = c(0, rep(1, n_row - 1))),  # few errors, which the simple version assumes
  "models/ezdm"        = function(model, env) {
    cols <- vars(model, "mean_rt", "var_rt")
    d <- as.data.frame(setNames(replicate(length(cols), runif(n_row, 0.1, 0.9), simplify = FALSE), cols))
    d[[vars(model, "n_trials")]] <- 100
    d[[vars(model, "n_upper")]] <- sample(30:90, n_row, replace = TRUE)
    d
  },
  "models/ezcdm"       = function(model, env) {
    cols <- vars(model, "mean_angle", "var_angle", "mean_rt", "var_rt")
    d <- as.data.frame(setNames(replicate(length(cols), runif(n_row, 0.1, 0.9), simplify = FALSE), cols))
    d[[vars(model, "n_trials")]] <- 100
    d
  }
)
# trial-level data a snippet summarises before the fit (ezcdm_summary_stats())
trials <- function() data.frame(angle = runif(100, -1, 1), rt = runif(100, 0.3, 1.5), target = 0)
# Pages whose constructor bmm's develop branch does not have yet: skipped, and listed, until it does.
pending <- c("models/tcc" = "tcc", "models/ezcdm" = "ezcdm")
lacks_model <- function(page) page %in% names(pending) && !exists(pending[[page]], asNamespace("bmm"), inherits = FALSE)

# Rewrites `x <- bmm(formula = F, data = D, model = M)` into `x <- default_prior(F, data = D, model = M)`. The formula
# is the first argument, which is where bmm's default_prior() method dispatches on. Returns NULL for any other
# expression, and stops on a bmm() call that is not of that form.
rewrite_fit <- function(expr) {
  if (!"bmm" %in% all.names(expr)) return(NULL)
  ok <- is.call(expr) && identical(expr[[1]], as.name("<-")) && is.call(expr[[3]]) && identical(expr[[3]][[1]], as.name("bmm"))
  if (!ok) stop("a bmm() call that is not `x <- bmm(...)`: ", one_line(deparse1(expr)))
  a <- as.list(expr[[3]])[-1]
  if (!identical(sort(names(a)), c("data", "formula", "model")))
    stop("bmm() call with arguments ", paste(names(a), collapse = ", "), " instead of formula, data, model")
  expr[[3]] <- as.call(c(list(as.name("default_prior"), a$formula), a[c("data", "model")]))
  expr
}

# Evaluates one snippet; returns "" on success or the error message.
run_snippet <- function(page, code) {
  recipe <- recipes[[page]]
  if (is.null(recipe)) return(paste0("no data recipe for page ", page, " in R/check_snippets.R"))
  env <- new.env(parent = globalenv())
  delayedAssign("my_data", recipe(env$model, env), assign.env = env)
  delayedAssign("my_trials", trials(), assign.env = env)
  tryCatch({
    exprs <- parse(text = code, keep.source = FALSE)
    fit <- NULL   # the name the fit is assigned to; a call on it needs a fitted model, so only its function is looked up
    for (e in exprs) {
      if (is.call(e) && identical(e[[1]], as.name("library"))) next
      if (!is.null(fit) && fit %in% all.vars(e)) { match.fun(eval(e[[1]], env)); next }
      r <- rewrite_fit(e)
      if (!is.null(r)) { fit <- as.character(r[[2]]); e <- r }
      invisible(withVisible(eval(e, env)))
    }
    ""
  }, error = function(err) one_line(conditionMessage(err)))
}

`%||%` <- function(a, b) if (is.null(a)) b else a
snips <- jsonlite::read_json(input, simplifyVector = FALSE)
if (!length(snips$snippets)) stop("no snippets in ", input)
pdf(NULL)
errors <- list()
per_page <- list()
skipped <- character()
for (s in snips$snippets) {
  if (lacks_model(s$page)) { skipped <- c(skipped, s$page); next }
  current <- list(page = s$page, state = s$states[[1]])
  fit_line <- grepl("(^|\n)fit <- bmm\\(", s$code)
  per_page[[s$page]] <- (per_page[[s$page]] %||% c(snippets = 0, fit_lines = 0)) + c(1, fit_line)
  msg <- run_snippet(s$page, s$code)
  if (nzchar(msg)) {
    errors[[length(errors) + 1]] <- list(page = s$page, state = s$states[[1]], message = msg)
    cat(sprintf("::error::%s [%s]: %s\n", current$page, current$state, msg))
  }
}
invisible(dev.off())

cat("\nsnippets per page (snippets run, of which with an active fit line run as default_prior()):\n")
for (p in names(per_page)) cat(sprintf("  %-20s %3d  %3d\n", p, per_page[[p]][["snippets"]], per_page[[p]][["fit_lines"]]))
for (p in unique(skipped)) cat(sprintf("  %-20s skipped (%d snippets): this bmm has no %s()\n", p, sum(skipped == p), pending[[p]]))
n_warn <- if (is.null(warnings_file)) NA else length(readLines(warnings_file))
cat(sprintf("%d snippets, %d with an error, %s warnings\n", length(snips$snippets) - length(skipped), length(errors),
            if (is.na(n_warn)) "unrecorded" else n_warn))
quit(status = if (length(errors)) 1L else 0L)
