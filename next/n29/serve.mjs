import { mkdirSync, lstatSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn, spawnSync } from "node:child_process";

process.umask(0o077);
const [action, target, port = "4318"] = process.argv.slice(2);
const data = resolve(target || join(homedir(), ".screen-spec-n29"));
if (!["init", "start", "up"].includes(action) || !/^\d+$/.test(port) || +port < 1 || +port > 65535) {
  throw Error("node serve.mjs up|init|start [data-directory] [port]");
}
if (action === "up") {
  let created = false;
  try {
    mkdirSync(data, { mode: 0o700 });
    created = true;
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
  if (created) {
    const seed = fileURLToPath(new URL("./next/team.node-test.mjs", import.meta.url));
    const result = spawnSync(process.execPath, [seed, "--fixture"], {
      cwd: data,
      stdio: ["ignore", "ignore", "inherit"],
    });
    if (result.status !== 0) throw Error("初期化に失敗しました。保存先を確認してください。");
  }
}
const init = action === "init";
if (init) mkdirSync(data, { mode: 0o700 });
else {
  if (!lstatSync(data).isDirectory()) throw Error("保存先には実ディレクトリを指定してください");
  for (const name of ["fixture.json", "fixture.sqlite"]) {
    if (!lstatSync(join(data, name)).isFile()) throw Error(name);
  }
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
