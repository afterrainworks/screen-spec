import { build } from "vite";
import react from "@vitejs/plugin-react";
import babel from "@rolldown/plugin-babel";
import { createConfigItem } from "@babel/core";
import compiler from "babel-plugin-react-compiler";
import fs from "node:fs";
const [bundle] = await build({
  configFile: false,
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  plugins: [react(), babel({ plugins: [createConfigItem(compiler, { type: "plugin" })] })],
  build: {
    write: false,
    lib: { cssFileName: "app", entry: "main.tsx", formats: ["iife"], name: "Design" },
    minify: true,
  },
});
fs.mkdirSync("web", { recursive: true });
const { execFileSync } = await import("node:child_process");
fs.rmSync("web/Screen-Spec-Figma.zip", { force: true });
execFileSync("zip", ["-Xqr", "web/Screen-Spec-Figma.zip", "plugin"]);
const script = bundle.output.find((x) => x.type === "chunk").code;
const css = bundle.output.find((x) => x.fileName.endsWith(".css")).source;
fs.writeFileSync(
  "web/index.html",
  '<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#121215"><meta name="project" content="SCREEN_SPEC_PROJECT_NAME"><meta name="workspace" content="SCREEN_SPEC_PROJECT_KEY"><title>Screen Spec — 画面台帳</title><style>' +
    css +
    '</style><body><div id="root"></div><script>' +
    script.replace(/<\/script/gi, "<\\/script") +
    "</script></body></html>",
);
