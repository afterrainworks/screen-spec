#!/usr/bin/env node
import { createServer } from "node:http";
import { basename } from "node:path";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
const read = (path) => readFileSync(new URL("../" + path, import.meta.url));
const { version } = JSON.parse(read("package.json"));
const args = process.argv.slice(2);
if (args.includes("--version")) {
  console.log(version);
  process.exit(0);
}
if (args.includes("--help")) {
  console.log("screen-spec-web [--port 4317] [--project NAME]");
  process.exit(0);
}
let port = 4317,
  project = basename(process.cwd()) || "local";
while (args.length) {
  const flag = args.shift(),
    val = args.shift();
  if (flag === "--port" && /^\d+$/.test(val) && +val > 0 && +val <= 65535) port = +val;
  else if (flag === "--project" && val?.trim() && !val.startsWith("--") && val.length <= 100)
    project = val.trim();
  else {
    console.error("引数を確認してください。screen-spec-web --help");
    process.exit(2);
  }
}
const scope = createHash("sha256")
  .update(process.cwd() + "\0" + project)
  .digest("hex");
const html = read("web/index.html")
  .toString()
  .replace("SCREEN_SPEC_PROJECT_KEY", scope)
  .replace("SCREEN_SPEC_PROJECT_NAME", () => encodeURIComponent(project));
const plugin = read("web/Screen-Spec-Figma.zip");
const host = "127.0.0.1";
const server = createServer((req, res) => {
  const path = req.url.split("?")[0];
  const send = (code, data, type = "text/plain") => {
    res.writeHead(code, {
      "Content-Type": type,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer",
    });
    res.end(req.method === "HEAD" ? undefined : data);
  };
  if (req.headers.host !== host + ":" + port) return send(403, "Forbidden");
  if (!["GET", "HEAD"].includes(req.method)) return send(405, "Method not allowed");
  if (path === "/" || path === "/index.html") return send(200, html, "text/html; charset=utf-8");
  if (path === "/Screen-Spec-Figma.zip") return send(200, plugin, "application/zip");
  send(404, "Not found");
});
server.on("error", (e) => {
  console.error("起動できません。", e.code);
  process.exitCode = 1;
});
server.listen(port, host, () =>
  console.log("Screen Spec " + version + "  http://" + host + ":" + port + "/"),
);
