import { execFileSync } from "node:child_process";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";

const path = "apps/viewer/experiments/checkout/pr/run.mjs";
const dir = mkdtempSync(join(tmpdir(), "checkout-measure-"));
const samples = [];
function execute(args, cwd, env = {}) {
  const start = performance.now();
  execFileSync(process.execPath, args, { cwd, env: { ...process.env, ...env }, stdio: "pipe" });
  return performance.now() - start;
}
try {
  for (let round = 0; round < 5; round++) {
    const times = {};
    for (const added of round % 2 ? [true, false] : [false, true]) {
      const existing = execute(
        ["--test", "--test-name-pattern=M40/M45", "packages/cli/test/screen.e2e.mjs"],
        process.cwd(),
      );
      if (!added) {
        times.before = existing;
        continue;
      }
      let duration = 0,
        build = 0,
        launch = 0,
        check = 0;
      for (const side of ["base", "head"]) {
        const file = join(dir, side + ".json");
        duration += execute([path], side === "base" ? join(process.env.RUNNER_TEMP, "base") : process.cwd(), {
          REPORT: file,
          PROBES: side === "head" ? "1" : "0",
        });
        const result = JSON.parse(readFileSync(file, "utf8"));
        assert.equal(result.status, side === "base" ? "fail" : "pass");
        build += result.timing.build;
        launch += result.timing.launch;
        check += result.timing.check;
      }
      Object.assign(times, { existing, build, launch, check, added: duration, after: existing + duration });
    }
    samples.push(times);
    console.log("M40.1 sample", JSON.stringify(times));
  }
  for (const key of Object.keys(samples[0])) {
    const sorted = samples.map((row) => row[key]).sort((a, b) => a - b);
    console.log("M40.1 median/max", key, sorted[2], sorted[4]);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
