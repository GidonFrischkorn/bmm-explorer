// bmm 1.5.0 renames the location of mixture2p, mixture3p and imm from mu1 to mu (bmm#434; explorer #33), and the pages
// say mu. No tracked file may name mu1 as the model parameter again, draw names such as b_mu1_Intercept included: the
// list of known sites that guarded the rename is empty, and a new mention fails here. The other half of #33 (p_nt to
// ptarget) is not covered: the simple version of mixture3p keeps p_nt, and ptarget exists only in the capacity versions.
// Static: the page modules touch the DOM when imported.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const SELF = "tests/lib/rename-sites.test.mjs";
const BINARY = /\.(png|jpe?g|gif|ico|webp|pdf|woff2?|ttf|otf|eot)$/i;
// Not \b: "_" is a word character, and bmm names the draws b_mu1_Intercept.
const MU1 = /(?<![A-Za-z0-9])mu1(?![A-Za-z0-9])/;

// Tracked files only, as CI sees them: untracked artefacts and scratch files cannot fail the test, so a new file is
// scanned once it is added. Without git this throws, so the test fails.
function files() {
  const out = execFileSync("git", ["ls-files", "-z", "--cached"],
    { cwd: ROOT, encoding: "utf8" });
  const list = [...new Set(out.split("\0").filter(Boolean))];
  assert.ok(list.length > 0, "git ls-files listed no files");
  return list.filter(f => f !== SELF && !BINARY.test(f) && fs.existsSync(path.join(ROOT, f)));
}

test("no file in the repository names mu1 as the model parameter", () => {
  const found = files().flatMap(f => fs.readFileSync(path.join(ROOT, f), "utf8").split("\n")
    .filter(line => MU1.test(line)).map(line => [f, line.trim()]));
  assert.deepEqual(found, []);
});
