import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { bindArray } from "../src/array-runtime.js";
import { generatePureModule } from "../src/generate-pure.js";
import { createScreenEngine } from "../src/ir-runtime.js";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const compiler =
  process.env.SCREEN_SPEC_COMPILER ??
  process.env.SCREEN_CHECK ??
  join(root, "crates/screen-model/target/debug/screen-check");
function compile(path: string, ...options: string[]) {
  return JSON.parse(execFileSync(compiler, [path, "--ir", ...options], { cwd: root, encoding: "utf8" }));
}
const get = (key: string) => ["get", [key]];
const scalar = {
  version: 1,
  states: ["open"],
  data: [
    { name: "units", type: "int" },
    { name: "ok", type: "bool" },
  ],
  rules: [
    { name: "valid", expr: ["and", [get("ok"), ["in", get("units"), 1, 5], ["not", get("closed")]]] },
    { name: "closed", expr: ["not", get("open")] },
  ],
};
it("rejects unsupported, ambiguous or ill-typed IR before emitting a module", () => {
  for (const expr of [
    get("valid"),
    get("missing"),
    ["not", 1],
    ["==", 1, true],
    ["<", "one", "two"],
    ["get", ["ok", "length"]],
    ["or", []],
    ["null"],
    ["call", true],
    ["not", true, false],
    ["in", 0, 1],
    Number.NaN,
  ]) {
    expect(() =>
      generatePureModule({ ...scalar, rules: [{ name: "valid", expr }] }, { rules: true }),
    ).toThrow();
  }
  expect(() => generatePureModule({ ...scalar, states: ["ok"] }, { rules: true })).toThrow(/duplicate/);
  const ir = compile("examples/pure/discount.screen");
  expect(() =>
    generatePureModule({ format: "composition-v1", arrays: [ir, ir] }, { array: "discounts" }),
  ).toThrow(/exactly one/);
  expect(() =>
    generatePureModule({ ...ir, editable: [["gt", "base", "1;"]] }, { array: "discounts" }),
  ).toThrow(/percent/);
});
it("typechecks and runs standalone modules against the compiler, Runtime and independent expectations", () => {
  const dir = mkdtempSync(join(tmpdir(), "pure-"));
  try {
    const path = "examples/yabane/screens/weekly.screen";
    const weekly = compile(path);
    const variant = join(dir, "variant.screen");
    writeFileSync(
      variant,
      readFileSync(join(root, path), "utf8").replace(
        "editable inPeriod",
        "editable inPeriod && standard > 0",
      ),
    );
    const restricted = compile(variant);
    const admin = (page: string) =>
      compile(
        "examples/pages/" + page + "/edit.screen",
        "--contracts",
        "examples/pages/" + page + "/contracts.tsv",
      );
    const notice = admin("notifications");
    const modules = {
      restricted: generatePureModule(restricted, { array: "assignments" }),
      weekly: generatePureModule(weekly, { array: "assignments" }),
      discount: generatePureModule(compile("examples/pure/discount.screen"), { array: "discounts" }),
      notice: generatePureModule(notice, { rules: true }),
      user: generatePureModule(admin("users"), { rules: true }),
      scalar: generatePureModule(scalar, { rules: true }),
    };
    for (const [name, source] of Object.entries(modules)) writeFileSync(join(dir, name + ".ts"), source);
    const tsc = (...args: string[]) =>
      spawnSync(
        process.execPath,
        [
          join(root, "node_modules/typescript/bin/tsc"),
          "--ignoreConfig",
          "--strict",
          "--exactOptionalPropertyTypes",
          "--noUnusedLocals",
          "--noUnusedParameters",
          "--skipLibCheck",
          "--target",
          "es2022",
          "--module",
          "commonjs",
          ...args,
        ],
        { cwd: dir, encoding: "utf8" },
      );
    const build = tsc(...Object.keys(modules).map((n) => n + ".ts"));
    expect(build.status, build.stdout + build.stderr).toBe(0);
    writeFileSync(
      join(dir, "bad.ts"),
      'import { evaluate } from "./weekly";\nevaluate({standard:"1",inPeriod:true});\nevaluate({standard:1});\nevaluate({standard:1,inPeriod:true}).derived.effective=1;',
    );
    const errors = tsc("--noEmit", "bad.ts");
    expect(errors.status).not.toBe(0);
    for (const line of [2, 3, 4]) expect(errors.stdout).toContain("bad.ts(" + line + ",");
    const load = createRequire(join(dir, "test.cjs"));
    const evaluate = load("./weekly.js").evaluate;
    let checked = 0;
    for (const [ir, run, nonzero] of [
      [weekly, evaluate, false],
      [restricted, load("./restricted.js").evaluate, true],
    ] as const) {
      for (const inPeriod of [true, false]) {
        for (let standard = 0; standard <= 100; standard++) {
          const inputs = Array.from({ length: 102 }, (_, i) => ({
            standard,
            inPeriod,
            ...(i ? { override: i - 1 } : {}),
          }));
          const runtime = bindArray(
            ir.arrays[0],
            inputs.map((x, i) => ({ ...x, member: "m", week: String(i) })),
          );
          for (const [i, input] of inputs.entries()) {
            const key = ["m", String(i)] as const;
            const { editable, derived } = run(Object.freeze(input));
            const rate = input.override ?? standard;
            if (
              editable !== (inPeriod && (!nonzero || standard > 0)) ||
              derived.effective !== (inPeriod ? rate : 0) ||
              derived.shown !== (inPeriod ? input.override : 0) ||
              derived.fallback1 !== rate ||
              editable !== runtime.editable(key) ||
              Object.keys(derived).some((k) => runtime.get(key, k) !== derived[k])
            )
              throw new Error(JSON.stringify(input));
            checked++;
          }
        }
      }
    }
    expect(checked).toBe(41208);
    for (const override of [undefined, null, -1, 101, 1.2, Infinity, "0"])
      expect(() => evaluate({ standard: 5, inPeriod: true, override })).toThrow();
    const discount = load("./discount.js").evaluate;
    expect(discount({ active: true, base: 10 }).editable).toBe(false);
    expect(discount({ active: true, base: 11, special: 0 })).toEqual({
      editable: true,
      derived: { chosen: 0, rate: 0 },
    });
    const user = load("./user.js").evaluate;
    const data = { userId: "1", loadedId: "1", assignedRole: "admin" };
    expect(user({ ...data, $state: "editing" }).enabled).toBe(true);
    expect(user({ ...data, $state: "viewing" }).enabled).toBe(false);
    expect(() => user({ ...data, $state: "bad" })).toThrow();
    const valid = load("./scalar.js").evaluate;
    for (const units of [0, 1, 5, 6])
      expect(valid({ units, ok: true, $state: "open" }).valid).toBe(units === 1 || units === 5);
    expect(() => valid({ units: 1.2, ok: true, $state: "open" })).toThrow();
    for (const timing of ["now", "scheduled", "unknown"])
      for (const date of ["", "2026-12-27"])
        for (const n of [0, 100, 101]) {
          const input = { subject: "x".repeat(n), content: "body", destination: "web", date, timing };
          const result = load("./notice.js").evaluate(input);
          const engine = createScreenEngine(notice, { ...input, notificationId: "1" });
          expect(result.scheduled).toBe(engine.visible("publishAt"));
          expect(result.ready).toBe(
            n === 100 && (timing === "now" || (timing === "scheduled" && date !== "")),
          );
          expect(result.ready).toBe(engine.available("saveButton"));
        }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 30000);
