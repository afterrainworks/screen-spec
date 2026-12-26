import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { cases } from "./expected.mjs";
import { judge, unknown, compare } from "./judge.mjs";
import { fixture } from "./fixture.mjs";
import { domTrace, runtimeTrace } from "./observe.mjs";

const only = process.env.CASE;
const inputs = only ? cases.filter((c) => c.id === only) : cases;
const faults = {
  limit: ["React", "quantity"],
  binding: ["React", "agreed"],
  required: ["DSL", "next"],
  renew: ["PO / QA", "agreed"],
  once: ["React", "requests"],
  offer: ["React", "requests"],
};
const launch = () => chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/bin/google-chrome" });
async function observe(f, page, rows, fault, code) {
  await page.setContent('<div id="root"></div>');
  await page.addScriptTag({ content: code });
  const runtime = [],
    dom = [];
  for (const c of rows) {
    const ir = structuredClone(c.required ? f.required : f.optional);
    if (fault === "renew") {
      const action = ir.actions.find((a) => a.name === "recalculate");
      action.start.effects = action.start.effects.filter((e) => e[1][0] !== "agreed");
    }
    const spec = fault === "required" ? f.optional : ir;
    runtime.push(runtimeTrace(spec, c.steps));
    const trace = await page.evaluate(domTrace, { ir, steps: c.steps });
    for (const step of trace) {
      let list = ir.views,
        view;
      for (const id of step.location.split(".")) {
        view = list?.find((v) => v.id === id);
        list = view?.children;
      }
      const quantity = ir.views
        .find((v) => v.id === "CartBody")
        .children.find((v) => v.id === "item")
        .children.find((v) => v.id === "quantity");
      step.quantityAt = "CartBody.item.quantity:" + quantity.line;
      step.location = view?.line ? step.location + ":" + view.line : null;
    }
    dom.push(trace);
  }
  return judge(rows, runtime, dom, rows.length === 1 ? rows[0].id : undefined);
}

async function attempt(fn, label) {
  try {
    return await fn();
  } catch (e) {
    if (label.startsWith("ビルド"))
      console.error(
        "M40.1",
        e.name,
        e.code ?? "",
        e.stack
          ?.split("\n")
          .find((line) => line.includes("/checkout/pr/"))
          ?.split("/checkout/pr/")
          .at(-1),
      );
    return unknown(label);
  }
}
async function run() {
  const start = performance.now();
  const f = fixture();
  let browser;
  try {
    const original = await f.bundle();
    const built = performance.now();
    browser = await launch();
    const page = await browser.newPage();
    await page.route("**/*", (route) => route.abort());
    const ready = performance.now();
    const report = await observe(
      f,
      page,
      inputs,
      process.env.FAULT,
      process.env.FAULT ? await f.bundle(process.env.FAULT) : original,
    );
    if (process.env.PROBES === "1" && !only && report.status === "pass") {
      const change = structuredClone(cases);
      const required = change.find((c) => c.id === "required");
      required.required = false;
      required.steps[0].expected.next = true;
      Object.assign(required.steps[1].expected, { state: "reviewing", visible: false, submit: true });
      const accepted = await observe(f, page, change, null, original);
      assert.equal(accepted.status, "pass");
      report.example = compare(report, accepted).changes;
      assert.ok(report.example.length);
      report.probes = [];
      for (const [id, [owner, field]] of Object.entries(faults)) {
        const rows = cases.filter((c) => c.id === id);
        const bad = await observe(f, page, rows, id, await f.bundle(id));
        const fixed = await observe(f, page, rows, null, original);
        assert.equal(fixed.status, "pass");
        const diff = bad.differences[0];
        assert.deepEqual([diff?.owner, diff?.field], [owner, field], id);
        report.probes.push(diff);
      }
      const missing = structuredClone(report.observations.map((o) => o.dom));
      delete missing[0].visible;
      const row = [cases[0]],
        rt = [runtimeTrace(f.required, row[0].steps)];
      const controls = [
        judge(row, rt, [[missing[0]]], "limit"),
        judge([], [], []),
        await attempt(f.stale, "生成物の版ずれ"),
        await attempt(
          () => chromium.launch({ executablePath: "/missing/checkout-chrome" }),
          "ブラウザ起動失敗",
        ),
      ];
      assert.deepEqual(
        controls.map((c) => c.status),
        Array(4).fill("unknown"),
      );
      report.controls = controls.map((c) => c.reason);
    }
    report.timing = { build: built - start, launch: ready - built, check: performance.now() - ready };
    return report;
  } finally {
    await browser?.close();
    f.clean();
  }
}
const result = await attempt(run, "ビルド・起動・観測・対照試験を確認");
result.sha = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
if (process.env.REPORT) writeFileSync(process.env.REPORT, JSON.stringify(result));
console.log(
  "M40.1",
  result.status,
  result.reason ?? "",
  JSON.stringify(result.timing),
  JSON.stringify(result.differences),
  JSON.stringify(result.probes?.map((d) => [d.id, d.field, d.owner])),
);
if (!process.env.REPORT && result.status !== "pass") process.exitCode = result.status === "fail" ? 1 : 2;
