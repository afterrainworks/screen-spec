import assert from "node:assert/strict";
import test from "node:test";
import { judge, compare } from "./judge.mjs";
import { cases } from "./expected.mjs";

test("missing or unobservable evidence never passes", () => {
  const full = cases.map((c) => c.steps.map((s) => s.expected));
  const run = (dom) => judge(cases, full, dom);
  assert.equal(run(full).status, "pass");
  assert.equal(run([]).status, "unknown");
  const missing = structuredClone(full);
  delete missing[0][0].visible;
  assert.equal(run(missing).status, "unknown");
  assert.equal(judge([], [], []).status, "unknown");
  assert.equal(judge(cases.slice(1), full.slice(1), full.slice(1)).status, "unknown");
});
test("known mismatches still block and a legitimate expectation change is visible", () => {
  const full = cases.map((c) => c.steps.map((s) => s.expected));
  const changed = structuredClone(full);
  changed[0][0].quantity = 9;
  const wrong = judge(cases, full, changed);
  const ok = judge(cases, full, full);
  assert.equal(compare(wrong, wrong).differences[0].origin, "known");
  assert.equal(compare(ok, wrong).differences[0].origin, "new");
  const update = structuredClone(cases);
  update[0].steps[0].expected.quantity = 9;
  const aligned = judge(update, changed, changed);
  assert.equal(aligned.status, "pass");
  assert.equal(compare(ok, aligned).changes[0].field, "quantity");
});
