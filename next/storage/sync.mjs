// Read only the approved source paths. Never import or run the Sites checkout.
import { createHash } from "node:crypto";
import {
  lstatSync,
  readFileSync,
  realpathSync,
  readdirSync,
  writeFileSync,
  renameSync,
  rmSync,
} from "node:fs";
import { join } from "node:path";
import { parse } from "acorn";
import { format } from "oxfmt";
import assert from "node:assert/strict";

const schema = "0000_fantastic_miss_america.sql";
const paths = [
  "cloud/service.mjs",
  "cloud/pictures.mjs",
  "cloud/contract.mjs",
  "editor-src/release.mjs",
  "editor-src/save-policy.mjs",
  "editor-src/save-policy.node-test.mjs",
  "drizzle/" + schema,
];
const lock = "storage.lock.json";
const root = realpathSync(".");
function read(dir, name) {
  const file = join(dir, name);
  const info = lstatSync(file);
  assert.ok(
    info.isFile() && info.size > 0 && info.size < 262144 && realpathSync(file) === file,
    "unsafe path: " + name,
  );
  return readFileSync(file, "utf8");
}
function verifySchema(dir) {
  const migrations = join(dir, "drizzle");
  assert.equal(realpathSync(migrations), migrations);
  assert.deepEqual(
    readdirSync(migrations).filter((f) => f.endsWith(".sql")),
    [schema],
    "review migration list",
  );
}
function signature(files) {
  return (
    JSON.stringify(
      Object.fromEntries(paths.map((p) => [p, createHash("sha256").update(files[p]).digest("hex")])),
      null,
      2,
    ) + "\n"
  );
}
async function project(dir, path) {
  const src = read(dir, path.replace(".node-test.mjs", ".test.mjs"));
  let code = src;
  if (path.endsWith(".mjs")) {
    const ast = parse(src, { ecmaVersion: "latest", sourceType: "module" });
    if (path === "cloud/contract.mjs") {
      code = ["locked", "inspect"]
        .map((name) => {
          const node = ast.body.find(
            (x) =>
              x.type === "ExportNamedDeclaration" &&
              x.declaration?.type === "FunctionDeclaration" &&
              x.declaration.id.name === name,
          );
          assert.ok(node, "missing contract function: " + name);
          return src.slice(name === "locked" ? node.declaration.start : node.start, node.end);
        })
        .join("\n");
    }
    if (path === "cloud/service.mjs") {
      // Only remove the two historical unused bindings. Refuse if the body now uses them.
      for (const node of ast.body.toReversed()) {
        if (node.type !== "FunctionDeclaration" || !["transition", "image"].includes(node.id.name)) continue;
        const param = node.params[node.id.name === "image" ? 0 : 2];
        const before = src.slice(param.start, param.end);
        const after = before
          .replace("{ user, role, project }", "{ user, role }")
          .replace("{ project, role }", "{ role }");
        if (before === after) continue;
        assert.ok(!/\bproject\b/.test(src.slice(node.body.start, node.body.end)), "review project usage");
        code = code.slice(0, param.start) + after + code.slice(param.end);
      }
    }
    const result = await format(path, code, { printWidth: 110, semi: true, singleQuote: false });
    assert.equal(result.errors.length, 0, "format failed: " + path);
    code = result.code;
  }
  assert.ok(
    !/(?:https?:\/\/|[\w.+-]+@[\w.-]+\.|-----BEGIN|(?:token|secret|password|api[_-]?key)\s*[:=]\s*["']|[a-zA-Z0-9_/-]{42,})/i.test(
      code,
    ),
    "review sensitive content: " + path,
  );
  return code;
}
async function main([mode, source, ...extra]) {
  assert.ok(
    ["verify", "check", "apply"].includes(mode) && !extra.length && Boolean(source) === (mode !== "verify"),
    "verify | check SITE_ROOT | apply SITE_ROOT",
  );
  verifySchema(root);
  const current = Object.fromEntries(paths.map((p) => [p, read(root, p)]));
  const baseline = read(root, lock);
  if (signature(current) !== baseline) {
    const expected = JSON.parse(baseline),
      actual = JSON.parse(signature(current));
    throw Error(
      "GitHub drift: " + paths.filter((p) => expected[p] !== actual[p]).join(", ") + "; refusing overwrite",
    );
  }
  if (mode === "verify") return console.log("Storage mirror verified:", paths.length);
  const dir = realpathSync(source);
  assert.notEqual(dir, root);
  verifySchema(dir);
  const next = {};
  for (const path of paths) next[path] = await project(dir, path);
  const changes = paths.filter((p) => current[p] !== next[p]);
  if (!changes.length) return console.log("Storage sources match");
  if (mode === "check") throw Error("Sites drift: " + changes.join(", "));
  // All input checks precede writes. Publish the lock last so partial updates fail CI.
  next[lock] = signature(next);
  for (const name of [...changes, lock]) {
    const file = join(root, name),
      tmp = file + ".sync-" + process.pid;
    assert.equal(read(root, name), name === lock ? baseline : current[name], "concurrent edit: " + name);
    writeFileSync(tmp, next[name], { flag: "wx" });
    try {
      renameSync(tmp, file);
    } finally {
      rmSync(tmp, { force: true });
    }
  }
  console.log("Updated:", changes.join(", "));
}
main(process.argv.slice(2)).catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
