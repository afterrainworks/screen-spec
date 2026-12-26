import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { build } from "vite";
import { generate } from "../generate.mjs";
import { deliveryChange } from "../../../../../experiments/ir-verification/delivery.mjs";

export function fixture() {
  const dir = mkdtempSync(resolve("apps/viewer/experiments/.review-"));
  const clean = () => rmSync(dir, { recursive: true, force: true });
  try {
    const { source, form } = deliveryChange();
    const compile = (name, text) => {
      const path = join(dir, name + ".screen");
      writeFileSync(path, text);
      return JSON.parse(
        execFileSync(
          process.execPath,
          [
            "packages/cli/dist/index.js",
            "compile",
            path,
            "--contracts",
            "crates/screen-model/examples/contracts.tsv",
          ],
          {
            encoding: "utf8",
            stdio: "pipe",
            env: {
              ...process.env,
              SCREEN_SPEC_COMPILER: resolve("crates/screen-model/target/debug/screen-check"),
            },
          },
        ),
      );
    };
    const required = compile("required", source),
      optional = compile("optional", form);
    generate(dir, required, { bindings: true });
    const check = () => generate(dir, required, { bindings: true, check: true });
    const stale = () => {
      const file = join(dir, "inputs.generated.ts");
      const original = readFileSync(file, "utf8");
      try {
        writeFileSync(file, original + "// stale");
        check();
      } finally {
        writeFileSync(file, original);
      }
    };
    const original = readFileSync(new URL("../bound-form.tsx", import.meta.url), "utf8").replace(
      '"./manual"',
      '"./inputs.generated"',
    );
    if (!original.includes('import { links } from "./inputs.generated"')) throw new Error("接続元");
    async function bundle(fault) {
      check();
      const entry = join(dir, "form.tsx");
      const edits = {
        limit: ["quantity.set(text.trim()", "quantity.set(Number(text)>3?NaN:text.trim()"],
        binding: ['s.edit("agreed", v)', 's.edit("routeChecked", v)'],
        once: [
          "else submit.run();",
          'else if(store.snapshot().state==="ordering")store.calls.push({...store.calls.at(-1)!});else submit.run();',
        ],
        offer: [
          "calls.push(...result)",
          'calls.push(...result.map(c=>c.api==="Store.createOrder"?{...c,args:["A"]}:c))',
        ],
      };
      let text = original;
      if (edits[fault]) {
        if (fault === "binding") text = text.replace('s.edit("routeChecked", v)', "__price__");
        text = text.replace(...edits[fault]).replace("__price__", 's.edit("agreed", v)');
        if (text === original) throw new Error("故障の挿入位置");
      }
      writeFileSync(entry, text);
      const [out] = await build({
        configFile: false,
        root: dir,
        logLevel: "silent",
        define: { "process.env.NODE_ENV": JSON.stringify("production") },
        build: { write: false, lib: { entry, name: "Checkout", formats: ["iife"] }, minify: true },
      });
      return out.output[0].code;
    }
    return { required, optional, bundle, stale, clean };
  } catch (error) {
    clean();
    throw error;
  }
}
