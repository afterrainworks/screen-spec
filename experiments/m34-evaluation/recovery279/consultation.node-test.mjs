import { test } from "node:test";
import assert from "node:assert/strict";
import { ledger } from "./consultation.mjs";
import { cases } from "./expectations.mjs";

for (const { op, api } of cases.filter((c) => c.route === "tab" && c.width === 320)) {
  const target = { scope: "team", key: op === "create" ? "draft-A" : op === "user" ? "u-002" : "N2", api };
  const start = () => {
    const h = ledger();
    assert.equal(h.begin(target), "X");
    return h;
  };
  const ask = (h, result) => h.resolve(h.query(target), result);
  test(op + " pending survives missing/timeout and duplicate success", () => {
    const h = start();
    for (const v of ["pending", "missing", "timeout", "expired"]) {
      assert.equal(ask(h, v), "pending");
      assert.equal(h.begin(target), false);
    }
    assert.equal(ask(h, "success"), "done");
    assert.equal(ask(h, "success"), "done");
    assert.deepEqual(h.counts(), [1, 6, 1]);
  });
  test(op + " fail, reconfirm, new operation, late X", () => {
    const h = start(),
      x = h.query(target);
    assert.equal(h.resolve(x, "failure"), "failed");
    assert.equal(h.begin(target), false);
    assert.equal(h.begin(target, { confirm: "X", authorized: false }), false);
    assert.equal(h.begin(target, { confirm: "X", fresh: false }), false);
    assert.equal(h.begin(target, { confirm: "X" }), "Y");
    assert.equal(h.resolve(x, "success"), "ignored");
    assert.equal(h.begin(target), false);
    assert.equal(ask(h, "success"), "done");
    assert.deepEqual(h.counts(), [2, 2, 1]);
  });
  test(op + " Q2 precedes Q1, wrong scope or target cannot release", () => {
    const h = start(),
      q1 = h.query(target),
      q2 = h.query(target);
    assert.equal(h.resolve(q2, "missing"), "pending");
    for (const q of [
      q1,
      { ...q2, key: "B" },
      { ...q2, scope: "other" },
      { ...q2, api: "other" },
      { ...q2, id: "other" },
    ])
      assert.equal(h.resolve(q, "failure"), "ignored");
    assert.equal(h.begin(target, { confirm: "X" }), false);
    assert.deepEqual(h.counts(), [1, 2, 0]);
  });
  test(op + " conflicting outcomes cannot authorize retry", () => {
    const h = start();
    assert.equal(ask(h, "failure"), "failed");
    assert.equal(ask(h, "success"), "conflict");
    assert.equal(h.begin(target, { confirm: "X" }), false);
    assert.deepEqual(h.counts(), [1, 2, 0]);
  });
  test(op + " second target independent, competing operation blocked", () => {
    const h = start();
    assert.equal(h.begin({ ...target, api: "competing" }), false);
    assert.equal(h.begin({ ...target, key: "B" }), "Y");
    assert.equal(h.begin(target), false);
  });
  test(op + " unreadable or unwritable record", () => {
    const h = ledger();
    assert.equal(h.begin(target, { store: false }), false);
    assert.equal(h.begin(target, { readable: false }), false);
    assert.deepEqual(h.counts(), [0, 0, 0]);
  });
}
