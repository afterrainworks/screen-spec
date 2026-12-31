import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { request } from "node:http";
test("package can serve only the local editor and companion download", { timeout: 12000 }, async (t) => {
  const temp = createServer();
  temp.listen(0, "127.0.0.1");
  await once(temp, "listening");
  const { port } = temp.address();
  await new Promise((r) => temp.close(r));
  const cp = spawn(process.execPath, [
    process.env.TEST_BIN || fileURLToPath(new URL("./bin/web.mjs", import.meta.url)),
    "--port",
    String(port),
    "--project",
    "<test>",
  ]);
  t.after(() => cp.kill());
  await once(cp.stdout, "data");
  const url = "http://127.0.0.1:" + port;
  const page = await (await fetch(url + "/?screen=S001")).text();
  assert.match(page, /name="project" content="%3Ctest%3E"/);
  assert.match(page, /name="workspace" content="[a-f0-9]{64}"/);
  assert.doesNotMatch(page, /n18-ui-v1|S005\.screen\.json|ECサイト刷新|SCREEN_SPEC_PROJECT_/);
  assert.equal((await fetch(url + "/package.json")).status, 404);
  assert.equal((await fetch(url + "/..%2f.npmrc")).status, 404);
  assert.equal((await fetch(url, { method: "POST" })).status, 405);
  assert.equal((await fetch(url + "/Screen-Spec-Figma.zip")).headers.get("content-type"), "application/zip");
  assert.equal(
    await new Promise((ok, no) =>
      request(url, { headers: { host: "external.example" } }, (res) => {
        res.resume();
        ok(res.statusCode);
      })
        .on("error", no)
        .end(),
    ),
    403,
  );
});
test("ledger has no dependency on names from the sample dataset", async () => {
  const { readFileSync } = await import("node:fs");
  assert.doesNotMatch(
    readFileSync(new URL("./main.tsx", import.meta.url), "utf8"),
    /\bnames\.indexOf\(|\bseed\.map\(/,
  );
});
test("publish only the organization preview", async () => {
  const { readFileSync } = await import("node:fs");
  const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url)));
  assert.equal(pkg.repository.url, "git+https://github.com/afterrainworks/screen-spec.git");
  assert.equal(pkg.repository.directory, "next/npm");
  assert.equal(pkg.name, "@afterrainworks/screen-spec");
  assert.match(pkg.version, /^\d+\.\d+\.\d+-alpha\.\d+$/);
  assert.equal(pkg.publishConfig.tag, "next");
  assert.equal(pkg.publishConfig.access, "public");
});
