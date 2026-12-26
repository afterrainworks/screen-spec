import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const compiler =
  process.env.SCREEN_SPEC_COMPILER ??
  process.env.SCREEN_CHECK ??
  resolve(root, "crates/screen-model/target/debug/screen-check");
function cli(...args: string[]) {
  return spawnSync(process.execPath, ["packages/cli/dist/index.js", "pure", ...args], {
    cwd: root,
    env: { ...process.env, SCREEN_SPEC_COMPILER: compiler },
    encoding: "utf8",
  });
}
const weekly = ["examples/yabane/screens/weekly.screen", "--array", "assignments"];
it("generates deterministic TS and detects drift without overwriting files", () => {
  const dir = mkdtempSync(join(tmpdir(), "pure ts "));
  try {
    const out = cli(...weekly);
    expect(out.status, out.stderr).toBe(0);
    expect(out.stdout).toContain("export function evaluate");
    expect(out.stdout).not.toMatch(/import |\bany\b/);
    const file = join(dir, "weekly.ts");
    writeFileSync(file, out.stdout);
    expect(cli(...weekly, "--check", file).status).toBe(0);
    writeFileSync(file, "old");
    const stale = cli(...weekly, "--check", file);
    expect(stale.status).toBe(1);
    expect(stale.stdout).toBe("");
    expect(readFileSync(file, "utf8")).toBe("old");
    for (const args of [
      [weekly[0], "--rules"],
      [weekly[0], "--array", "absent"],
      [...weekly, "--rules"],
      [...weekly, "--check"],
    ]) {
      const rejected = cli(...args);
      expect(rejected.status).not.toBe(0);
      expect(rejected.stdout).toBe("");
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 15000);

it("compiles scalar rules using the screen's API contracts", () => {
  const out = cli(
    "examples/pages/notifications/edit.screen",
    "--rules",
    "--contracts",
    "examples/pages/notifications/contracts.tsv",
  );
  expect(out.status, out.stderr).toBe(0);
  expect(out.stdout).toContain('"ready": boolean');
  expect(out.stdout).not.toContain("notificationId");
});
