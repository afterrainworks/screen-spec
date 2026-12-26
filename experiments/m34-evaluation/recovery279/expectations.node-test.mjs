import { test } from "node:test";
import assert from "node:assert/strict";
import { cases, inspect, judge } from "./expectations.mjs";
test("40 distinct cells including ten existing cases", () => {
  assert.equal(cases.length, 40);
  assert.equal(new Set(cases.map((c) => c.key)).size, 40);
  for (const op of ["user", "update", "create", "archive"])
    for (const route of ["actor", "reload", "list", "tab", "history"])
      for (const width of [320, 1280]) {
        const cell = cases.find((c) => c.op === op && c.route === route && c.width === width);
        assert.equal(cell.expected.writes, 1);
        assert.equal(cell.expected.pending, true);
      }
});
const base = ["write:X", "unknown", "restore"];
const success = [...base, "query", "success:X", "complete:X"];
const recover = [...base, "failure:X", "confirm", "write:Y", "success:Y", "complete:Y"];
test("allow unresolved, eventual success and explicit recovery", () => {
  for (const events of [
    base,
    success,
    recover,
    [...base, "missing", "query", "timeout"],
    [...success, "success:X"],
    [...recover, "success:X"],
  ])
    assert.equal(inspect(events), null);
});
for (const [name, trace, step, rule] of [
  ["loss", [...base, "clear"], 4, "lost"],
  ["not found unlocks", [...base, "missing", "clear"], 5, "lost"],
  ["duplicate request", [...base, "write:X"], 4, "repeat"],
  ["new ID bypass", [...base, "write:Y"], 4, "repeat"],
  ["no confirmation", [...base, "failure:X", "write:Y"], 5, "repeat"],
  ["late X", [...recover.slice(0, 6), "success:X", "complete:X"], 8, "wrong"],
  ["double success", [...success, "success:X", "complete:X"], 8, "duplicate"],
  ["stuck", [...base, "failure:X", "confirm", "attempt-denied"], 6, "stuck"],
  ["premature completion", [...base, "complete:X"], 4, "wrong"],
])
  test(name, () => assert.deepEqual(inspect(trace), { step, rule }));

for (const cell of cases)
  test(cell.key, () => {
    const ok = { writes: 1, pending: true };
    assert.equal(judge(cell, ok), "held");
    assert.equal(judge(cell, { ...ok, writes: 2 }), "repeat");
    assert.equal(judge(cell, { ...ok, pending: false }), "lost");
    assert.equal(judge(cell, { ...ok, writes: 0 }), "inconclusive");
    assert.equal(judge(cell, { writes: 1 }), "inconclusive");
  });

test("old query cannot unlock a pending change", () => {
  const q = [...base, "query:Q1", "query:Q2", "missing", "failure:X:Q1"];
  assert.deepEqual(inspect([...q, "confirm", "write:Y"]), { step: 9, rule: "repeat" });
  assert.equal(inspect([...q, "success:X:Q2", "complete:X"]), null);
});
test("contradictory terminal replies require investigation", () => {
  const q = [...base, "failure:X", "success:X", "confirm", "write:Y"];
  assert.deepEqual(inspect(q), { step: 7, rule: "repeat" });
});
