import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  cpSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

test("mirror detects drift and only applies reviewed paths", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "sync-check-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const site = join(dir, "site"),
    mirror = join(dir, "mirror");
  for (const root of [site, mirror]) {
    mkdirSync(root);
    for (const d of ["cloud", "editor-src", "drizzle"]) cpSync(d, join(root, d), { recursive: true });
  }
  cpSync("storage.lock.json", join(mirror, "storage.lock.json"));
  const policy = "editor-src/save-policy.mjs";
  const read = (root, path) => readFileSync(join(root, path), "utf8");
  writeFileSync(
    join(site, "editor-src/save-policy.test.mjs"),
    read(site, "editor-src/save-policy.node-test.mjs"),
  );
  writeFileSync(
    join(site, "cloud/contract.mjs"),
    read(site, "cloud/contract.mjs").replace("function locked", "export function locked") +
      "\nexport function privateUI() {return 1}",
  );
  const run = (code, ...args) => {
    const r = spawnSync(process.execPath, [join(process.cwd(), "sync.mjs"), ...args], {
      cwd: mirror,
      encoding: "utf8",
    });
    assert.equal(r.status, code, r.stderr + r.stdout);
    return r.stderr + r.stdout;
  };
  run(0, "check", site);
  const original = read(site, policy);
  writeFileSync(join(site, policy), original + "\nexport const syntheticChange = 1350;");
  assert.match(run(1, "check", site), /save-policy/);
  const service = "cloud/service.mjs";
  const baseline = read(mirror, service);
  writeFileSync(join(mirror, service), baseline + "// independent change");
  run(1, "verify");
  run(1, "apply", site);
  assert.equal(read(mirror, policy), original);
  writeFileSync(join(mirror, service), baseline);
  run(0, "apply", site);
  run(0, "verify");
  run(0, "check", site);
  assert.match(read(mirror, policy), /syntheticChange = 1350/);
  assert.doesNotMatch(read(mirror, "cloud/contract.mjs"), /privateUI/);
  const lock = read(mirror, "storage.lock.json");
  const contract = read(site, "cloud/contract.mjs");
  writeFileSync(join(site, "cloud/contract.mjs"), contract.replace("function inspect", "function removed"));
  run(1, "apply", site);
  writeFileSync(join(site, "cloud/contract.mjs"), contract);
  run(0, "apply", site);
  assert.equal(read(mirror, "storage.lock.json"), lock);
  writeFileSync(join(site, policy), original + "\n// secret@example.invalid");
  run(1, "apply", site);
  unlinkSync(join(site, policy));
  symlinkSync(join(site, service), join(site, policy));
  run(1, "apply", site);
  unlinkSync(join(site, policy));
  writeFileSync(join(site, policy), original);
  writeFileSync(join(site, "drizzle/0001_extra.sql"), "SELECT 1");
  run(1, "apply", site);
  assert.equal(read(mirror, "storage.lock.json"), lock);
});
