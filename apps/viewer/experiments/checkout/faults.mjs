import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { generate } from "./generate.mjs";

export function regeneration(dir, required, optional, source) {
  const file = join(dir, "inputs.generated.ts");
  const entry = join(dir, "form.tsx");
  const emit = (ir, check = false) => generate(dir, ir, { bindings: true, check });
  const read = () => readFileSync(file, "utf8");
  writeFileSync(entry, source);
  assert.throws(() => emit(required, true), /missing/);
  assert.ok(emit(required));
  const before = read();
  assert.equal(emit(structuredClone(required)), false);
  assert.equal(emit(optional), false);
  assert.equal(read(), before);
  const changed = structuredClone(required);
  const children = changed.views.find((v) => v.id === "CartBody").children;
  const route = children.find((v) => v.id === "route");
  route.id = "accessCheck";
  assert.throws(() => emit(changed, true), /Stale/);
  assert.ok(emit(changed));
  assert.match(read(), /CartBody.accessCheck/);
  const renamed = read();
  children.splice(children.indexOf(route), 1);
  assert.throws(() => emit(changed), /CartBody.route/);
  assert.throws(() => emit(changed, true), /CartBody.route/);
  assert.equal(read(), renamed);
  assert.ok(!existsSync(file + ".tmp"));
  assert.equal(readFileSync(entry, "utf8"), source);
  assert.ok(emit(required));
  assert.equal(read(), before);
  const swap = structuredClone(required);
  const inputs = swap.views[0].children.filter((v) => v.kind === "checkbox");
  [inputs[0].bind, inputs[1].bind] = [inputs[1].bind, inputs[0].bind];
  assert.throws(() => emit(swap), /CartBody.consent:39/);
  const wrong = structuredClone(required);
  wrong.models.find((m) => m.name === "CartItem").fields.find((f) => f.name === "quantity").type = "string";
  assert.throws(() => emit(wrong), /item.quantity:31/);
  const extra = structuredClone(required);
  extra.views[0].children.push({ ...route, id: "extra", bind: ["extra"] });
  assert.throws(() => emit(extra), /CartBody.extra:40 unsupported/);
  const guard = structuredClone(required);
  guard.actions.find((a) => a.name === "submitOrder").guard = null;
  assert.throws(() => emit(guard), /Review.submit:73/);
  assert.equal(emit(required, true), false);
}

export async function mutations({ entry, source, typecheck, bundle, exercise, reference }) {
  const restore = () => writeFileSync(entry, source);
  const typed = [
    source.replace("quantity.set(", 'quantity.set("bad"); quantity.set('),
    source.replace("const quantity = useField", 'useField(store, "removed"); const quantity = useField'),
  ];
  const swap = (a, b) => source.replace(a, "__swap__").replace(b, a).replace("__swap__", b);
  const examples = [
    [swap('useField(store, "agreed")', 'useField(store, "routeChecked")'), /consent bindings/],
    [swap('useEvent(store, "next")', 'useEvent(store, "submit")'), /review connection/],
    [source.replace("quantity.set(text.trim()", "quantity.set(Number(text)>3?NaN:text.trim()"), /quantity 4/],
    [
      source.replace(
        "calls.push(...result)",
        'calls.push(...result.map(c=>c.api==="Store.createOrder"?{...c,args:["A"]}:c))',
      ),
      /latest quote/,
    ],
  ];
  // Isolated modules in one compiler run. Require exactly the two expected source diagnostics.
  const probes = [...typed, ...examples.map(([code]) => code)].map((code, i) => {
    assert.notEqual(code, source);
    const path = entry.replace("form.tsx", "probe" + i + ".tsx");
    writeFileSync(path, code);
    return path;
  });
  assert.throws(typecheck, (e) => {
    const errors = e.stdout.split("\n").filter((s) => s.includes("error TS"));
    console.log("M39.1 diagnostics", errors);
    return (
      errors.length === 2 &&
      [0, 1].every((i) =>
        errors.some((line) => line.includes("probe" + i + ".tsx(") && line.includes("TS2345")),
      )
    );
  });
  for (const path of probes) rmSync(path);
  typecheck();
  for (const [broken, reason] of examples) {
    assert.notEqual(broken, source);
    writeFileSync(entry, broken);
    const code = await bundle();
    await assert.rejects(() => exercise(code, false), reason);
    restore();
  }
  const repaired = await exercise(await bundle(), true);
  assert.deepEqual(repaired.results, reference);
  console.log("M39.1 faults: two type errors, four type-correct DOM/transport mismatches, repaired");
}
