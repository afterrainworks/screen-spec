import { BUILD } from "./next/storage/editor-src/release.mjs";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync, mkdirSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

const tmp = mkdtempSync(join(tmpdir(), "n29-"));
const data = join(tmp, "state");
const previous = process.argv[2] || "serve.mjs";
const run = (action) => spawnSync(process.execPath, [previous, action, data], { timeout: 30000 });
async function verify(write, action = "up", launcher = "serve.mjs") {
  const server = spawn(process.execPath, [launcher, action, data], {
    stdio: ["ignore", "pipe", "inherit"],
  });
  try {
    const [line] = await Promise.race([
      once(server.stdout, "data", { signal: AbortSignal.timeout(10000) }),
      once(server, "exit"),
    ]);
    const origin = "http://127.0.0.1:4318";
    assert.equal(String(line).trim(), origin);
    const headers = {
      Origin: origin,
      "X-Screen-Build": BUILD,
      "Content-Type": "application/json",
      "X-Screen-User": "d01",
      "X-Screen-Project": "EC",
    };
    async function api(name, method, body) {
      const res = await fetch(origin + "/api/" + name, {
        method,
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(5000),
      });
      assert.equal(res.status, 200);
      return res;
    }
    const login = await api("login", "POST", { user: "d01", password: "Demo-only-25!" });
    headers.Cookie = login.headers.get("set-cookie").split(";")[0];
    const rows = await (await api("rows", "GET")).json();
    assert.equal(rows.length, 180);
    const row = rows[0];
    assert.equal(row.id, "S001");
    if (write) {
      row.d.purpose = "N29 restart";
      await api("rows", "PUT", { row, requestId: randomUUID() });
    } else assert.equal(row.d.purpose, "N29 restart");
  } finally {
    if (server.exitCode === null && server.signalCode === null) {
      const exit = once(server, "exit");
      server.kill();
      await exit;
    }
  }
}
try {
  assert.notEqual(run("start").status, 0);
  assert.equal(run("init").status, 0);
  assert.notEqual(run("init").status, 0);
  await verify(true, "start", previous);
  await verify(false);
  await verify(false, "start");
  const fresh = join(tmp, "fresh");
  mkdirSync(fresh);
  const incomplete = spawnSync(process.execPath, ["serve.mjs", "up", fresh], { timeout: 5000 });
  assert.equal(incomplete.status, 1);
  assert.deepEqual(readdirSync(fresh), []);
  rmSync(data, { recursive: true });
  await verify(true);
  await verify(false);
  console.log("N29 OK: 180 screens, no reinitialization, S001 persisted");
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
