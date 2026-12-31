import { mkdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

process.umask(0o077);
const [action, target, port = "4318"] = process.argv.slice(2);
const data = resolve(target || join(homedir(), ".screen-spec-n29"));
if (!["init", "start"].includes(action) || !/^\d+$/.test(port) || +port < 1 || +port > 65535) {
  throw Error("node serve.mjs init|start [data-directory] [port]");
}
const init = action === "init";
if (init) mkdirSync(data, { mode: 0o700 });
else
  for (const name of ["fixture.json", "fixture.sqlite"]) {
    if (!statSync(join(data, name)).isFile()) throw Error(name);
  }
const script = new URL(init ? "./next/team.node-test.mjs" : "./next/npm/bin/team.mjs", import.meta.url);
const child = spawn(
  process.execPath,
  [fileURLToPath(script), ...(init ? ["--fixture"] : ["fixture.json", port])],
  { cwd: data, stdio: "inherit" },
);
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
child.on("exit", (code) => {
  process.exitCode = code ?? 1;
});
