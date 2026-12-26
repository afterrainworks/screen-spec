import assert from "node:assert/strict";
import test from "node:test";
import { guidanceCases, checkGuidance } from "./guidance.mjs";
test("all 24 recovery checks are distinct", () => {
  const keys = new Set(guidanceCases.map((c) => c.key));
  assert.equal(guidanceCases.length, 24);
  for (const op of ["user", "update", "create", "archive"])
    for (const route of ["immediate", "design", "design-reload"])
      for (const width of [320, 1280]) assert.ok(keys.has([op, route, width].join("/")));
});
const ok = { writes: 1, before: true, enabled: false, after: true };
for (const [name, delta, expected] of [
  ["held", {}, []],
  ["actionable while pending", { enabled: true }, ["action-enabled"]],
  [
    "message replaced without a second write",
    { after: false, enabled: true },
    ["action-enabled", "guidance-lost"],
  ],
  [
    "reissued and warning restored",
    { before: false, enabled: true, writes: 2 },
    ["missing-on-return", "action-enabled", "repeat"],
  ],
  ["silent duplicate", { writes: 2 }, ["repeat"]],
  ["missing before interaction", { before: false }, ["missing-on-return"]],
  ["missing after interaction", { after: false }, ["guidance-lost"]],
])
  test(name, () => assert.deepEqual(checkGuidance({ ...ok, ...delta }), expected));
test("missing evidence cannot pass", () => {
  for (const k of Object.keys(ok)) assert.throws(() => checkGuidance({ ...ok, [k]: undefined }));
  assert.throws(() => checkGuidance({ ...ok, writes: 0 }));
});
