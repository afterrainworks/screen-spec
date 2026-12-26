import { regeneration, mutations } from "./faults.mjs";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { build } from "vite";
import { chromium } from "@playwright/test";
import { matrix } from "./matrix.mjs";
import { generate } from "./generate.mjs";
import assert from "node:assert/strict";
import { createCompiledRuntime, toViewerIr } from "@screen-spec/core/runtime";
import { cases as recoveryCases } from "../../../../experiments/phase7/recovery-cases.mjs";
const unknown = recoveryCases.find(
  (c) => c.steps.join(" ") === "review submit submit back reload direct submit",
);
const quantities = ["", "0", "1", "3", "4", "5", "6", "1.5", "abc"];
const accepted = { 3: ["1", "3"], 5: ["1", "3", "4", "5"] };
const consents = [
  [false, false],
  [false, true],
  [true, false],
  [true, true],
];
function runtimeChecks(ir, limit, required) {
  const program = toViewerIr(ir).program;
  const start = (agreed, routeChecked) =>
    createCompiledRuntime(program, {
      items: [{ id: "chair", quantity: 2, limit }],
      quote: { id: "A", total: 1200 },
      agreed,
      routeChecked,
    });
  for (const raw of quantities) {
    const r = start(true, true);
    const requests = r.send("CartBody.item.quantity", {
      value: raw === "" ? NaN : Number(raw),
      key: ["chair"],
    });
    assert.equal(requests !== false, accepted[limit].includes(raw), raw);
    if (requests)
      assert.deepEqual(
        requests.map((c) => [c.api, c.args[0][0].quantity]),
        [["Store.quote", Number(raw)]],
      );
    else assert.equal(r.snapshot().data.items[0].quantity, 2);
  }
  for (const [a, b] of consents) {
    const r = start(a, b);
    const ok = a && (!required || b);
    assert.equal(r.available("CartBody.next"), ok);
    assert.equal(r.send("Review.submit"), false);
    assert.equal(r.send("CartBody.next") !== false, ok);
    assert.equal(r.available("Review.submit"), ok);
    const sent = r.send("Review.submit");
    assert.deepEqual(sent && sent.map((c) => [c.api, c.args]), ok ? [["Store.createOrder", ["A"]]] : false);
  }
}
export async function compareForms(required, optional, renamed) {
  for (const ir of [required, optional])
    for (const limit of [3, 5]) runtimeChecks(ir, limit, ir === required);

  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/bin/google-chrome" });
  const dir = mkdtempSync(join(import.meta.dirname, "../.compare-"));
  try {
    const entry = join(dir, "form.tsx");
    const read = (name) => readFileSync(join(import.meta.dirname, name), "utf8");
    const manual = read("bound-form.tsx");
    const generated = manual.replace('"./manual"', '"./inputs.generated"');
    const file = join(dir, "inputs.generated.ts");
    const project = join(dir, "tsconfig.json");
    writeFileSync(
      project,
      JSON.stringify({
        compilerOptions: {
          module: "ESNext",
          target: "ES2022",
          moduleResolution: "Bundler",
          jsx: "react-jsx",
          strict: true,
          skipLibCheck: true,
          noEmit: true,
          types: ["react", "react-dom"],
        },
      }),
    );
    const typecheck = () =>
      execFileSync(resolve("node_modules/.bin/tsc"), ["-p", project, "--pretty", "false"], {
        encoding: "utf8",
      });
    async function bundle() {
      const [out] = await build({
        configFile: false,
        root: dir,
        logLevel: "silent",
        define: { "process.env.NODE_ENV": JSON.stringify("production") },
        build: { write: false, lib: { entry, name: "Checkout", formats: ["iife"] }, minify: true },
      });
      return out.output[0].code;
    }
    async function exercise(code, full, target = required) {
      const page = await browser.newPage();
      try {
        await page.setContent('<div id="root"></div>');
        await page.addScriptTag({ content: code });
        const results = [];
        const start = performance.now();
        for (const ir of full ? [required, optional] : [target])
          for (const limit of full ? [3, 5] : [5]) {
            results.push(
              await page.evaluate(matrix, {
                ir,
                limit,
                required: ir !== optional,
                quantities,
                accepted: accepted[limit],
                consents,
                unknown,
              }),
            );
          }
        const ms = performance.now() - start;
        if (full) {
          // Native implicit submission, in addition to requestSubmit in the matrix.
          await page.evaluate((ir) => window.start(ir, 3), required);
          await page.getByLabel("金額同意").check();
          await page.getByLabel("搬入確認").check();
          const input = page.getByLabel("数量");
          await input.fill("abc");
          await input.press("Enter");
          assert.equal(await page.evaluate(() => window.store.snapshot().state), "ready");
          await input.fill("3");
          await page.evaluate(() => window.store.reply("success", "B"));
          await page.getByLabel("金額同意").check();
          await input.press("Enter");
          assert.equal(await page.evaluate(() => window.store.snapshot().state), "reviewing");
          await page.getByText("確定", { exact: true }).press("Enter");
          assert.deepEqual(await page.evaluate(() => window.store.calls.map((c) => c.api)), [
            "Store.quote",
            "Store.createOrder",
          ]);
        }
        return { results, ms };
      } finally {
        await page.close();
      }
    }
    const bad = structuredClone(required);
    bad.views[0].children.find((v) => v.id === "next").click.name = "submitOrder";
    const options = { bindings: true };
    assert.throws(() => generate(dir, bad, options), /CartBody.next:41/);
    assert.ok(!existsSync(file));
    regeneration(dir, required, optional, generated);
    const rounds = process.env.M39_BENCH === "1" ? 5 : 1;
    const data = [[], []];
    let reference;
    let manualBundle;
    assert.notEqual(manual, generated);
    for (let i = 0; i < rounds; i++)
      for (const bindings of i % 2 ? [true, false] : [false, true]) {
        const source = bindings ? generated : manual;
        writeFileSync(entry, source);
        if (bindings) rmSync(join(dir, "manual.ts"), { force: true });
        else writeFileSync(join(dir, "manual.ts"), read("manual.ts"));
        rmSync(file, { force: true });
        const start = performance.now();
        assert.equal(generate(dir, required, { bindings }), true);
        const generation = performance.now() - start;
        const t = performance.now();
        typecheck();
        const types = performance.now() - t;
        const b = performance.now();
        const code = await bundle();
        const buildMs = performance.now() - b;
        if (!bindings) manualBundle = code;
        else assert.ok(code === manualBundle, "generated wiring changed the shipped JavaScript");
        const { results, ms } = await exercise(code, true);
        reference ??= results;
        assert.deepEqual(results, reference);
        data[Number(bindings)].push([generation, types, buildMs, ms, gzipSync(code).length]);
      }
    console.log("M39.1 samples", JSON.stringify(data));
    if (rounds === 5)
      for (const [index, samples] of data.entries()) {
        const summary = samples[0].map((_, i) => {
          const values = samples.map((row) => row[i]).sort((a, b) => a - b);
          return [values[2], values[4]];
        });
        console.log("M39.1 median/max", index ? "generated" : "manual", JSON.stringify(summary));
      }
    console.log("M39.1 cases", JSON.stringify(reference));
    await mutations({ entry, source: generated, typecheck, bundle, exercise, reference });
    // Compile a real screen with a renamed control. Same data field and same JSX.
    await assert.rejects(() => exercise(manualBundle, false, renamed), /review connection/);
    assert.ok(generate(dir, renamed, options));
    typecheck();
    const after = await exercise(await bundle(), false, renamed);
    assert.deepEqual(after.results[0], reference[1]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    await browser.close();
  }
}
