import test from "node:test";
import assert from "node:assert/strict";
import { saveGate, historyGroups } from "./save-policy.mjs";

test("composition stops queued saves and a previous response cannot drain a partial input", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const g = saveGate(),
    saved = [];
  let value;
  const edit = (v) => {
    value = v;
    g.enqueue(() => {
      if (g.take()) saved.push(value);
    }, false);
  };
  edit("先");
  t.mock.timers.tick(1100);
  g.begin();
  for (const v of ["ほ", "ほそ", "ほぞ", "ほぞん", "保存"]) {
    edit(v);
    t.mock.timers.tick(5000);
    assert.equal(g.take(), false);
  }
  assert.deepEqual(saved, []);
  g.end();
  t.mock.timers.tick(100);
  edit("保存完了");
  t.mock.timers.tick(1199);
  assert.deepEqual(saved, []);
  t.mock.timers.tick(1);
  assert.deepEqual(saved, ["保存完了"]);
});
test("slow response, next input, cancellation and immediate workflow", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const g = saveGate();
  g.enqueue(() => {}, false);
  t.mock.timers.tick(1200);
  g.begin();
  assert.equal(g.take(), false);
  g.end();
  t.mock.timers.tick(1200);
  assert.equal(g.take(), true);
  assert.equal(g.take(), false);
  g.enqueue(() => assert.fail(), false);
  g.cancel();
  t.mock.timers.tick(5000);
  let sent = false;
  g.enqueue(() => {
    sent = g.take();
  }, true);
  assert.ok(sent);
});
test("retain each snapshot and separate actors, versions, workflow, gaps and long sessions", () => {
  const row = (rev, sec, st = 0, user = "a", v = 1) => ({
    row: { id: "S001", rev, st, v },
    user,
    at: new Date(sec * 1000).toISOString(),
  });
  const log = [
    row(11, 90),
    row(10, 89),
    row(9, 58),
    row(8, 57, 1),
    row(7, 56, 1),
    row(6, 55),
    row(5, 54, 0, "b"),
    row(4, 53, 0, "b", 2),
    row(2, 52, 0, "b", 2),
  ];
  const groups = historyGroups(log);
  assert.deepEqual(
    groups.map((g) => g.length),
    [2, 1, 1, 1, 1, 1, 1, 1],
  );
  assert.deepEqual(groups.flat(), log);
  assert.deepEqual(
    historyGroups(Array.from({ length: 6 }, (_, i) => row(6 - i, 160 - i * 30))).map((g) => g.length),
    [5, 1],
  );
});

import { observeComposition } from "./save-policy.mjs";
for (const signal of [
  { type: "compositionstart" },
  { type: "compositionupdate" },
  { type: "beforeinput", inputType: "insertCompositionText" },
  { type: "input", isComposing: true },
  { type: "input", inputType: "insertCompositionText" },
])
  test("5s conversion pause and blur: " + JSON.stringify(signal), (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const root = new EventTarget(),
      gate = saveGate(),
      saved = [];
    root.matches = () => true;
    const detach = observeComposition(root, gate, () => {});
    const emit = ({ type, ...props }) => root.dispatchEvent(Object.assign(new Event(type), props));
    const edit = (value) =>
      gate.enqueue(() => {
        if (gate.take()) saved.push(value);
      }, false);
    edit("削除");
    emit(signal);
    edit("ほぞんのかくにん");
    t.mock.timers.tick(5000);
    emit({ type: "blur" });
    t.mock.timers.tick(5000);
    assert.deepEqual(saved, []);
    emit({ type: "compositionend" });
    edit("保存の確認");
    t.mock.timers.tick(1200);
    assert.deepEqual(saved, ["保存の確認"]);
    detach();
  });

import { appleTouch } from "./save-policy.mjs";
test("iPhone and touch iPad use editing hold, desktop remains debounced", () => {
  assert.ok(appleTouch({ userAgent: "iPhone" }));
  assert.ok(appleTouch({ platform: "MacIntel", maxTouchPoints: 5 }));
  assert.ok(!appleTouch({ platform: "MacIntel", maxTouchPoints: 0 }));
});
function harness(t, hold = true) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const root = new EventTarget(),
    gate = saveGate(),
    saved = [];
  root.activeElement = root;
  root.matches = () => true;
  const emit = (type, props = {}) => root.dispatchEvent(Object.assign(new Event(type), props));
  root.blur = () => {
    root.activeElement = null;
    emit("blur");
  };
  const detach = observeComposition(root, gate, () => {}, hold);
  const edit = (value, props = { inputType: "insertText" }) => {
    emit("input", props);
    gate.enqueue(() => {
      if (gate.take()) saved.push(value);
    }, false);
  };
  const tick = (n) => t.mock.timers.tick(n);
  return { root, edit, emit, tick, saved, detach };
}
test("plain first character waits through 14.585s, IME commit and completion", (t) => {
  const h = harness(t);
  h.edit("ほ");
  h.tick(14585);
  h.emit("compositionstart");
  h.edit("ほぞん", { isComposing: true });
  h.tick(5000);
  h.emit("compositionend");
  h.edit("保存の確認");
  h.tick(5000);
  assert.deepEqual(h.saved, []);
  h.detach.finish();
  h.tick(1199);
  assert.deepEqual(h.saved, []);
  h.tick(1);
  assert.deepEqual(h.saved, ["保存の確認"]);
});
test("early compositionend and plain insertText without IME events cannot leak partials", (t) => {
  const h = harness(t);
  h.emit("compositionstart");
  h.edit("ま");
  h.emit("compositionend");
  h.tick(5000);
  h.edit("まとめ");
  h.tick(5000);
  assert.deepEqual(h.saved, []);
  h.root.blur();
  h.tick(1200);
  assert.deepEqual(h.saved, ["まとめ"]);
});
test("blur during conversion waits for actual end", (t) => {
  const h = harness(t);
  h.emit("compositionstart");
  h.edit("途中");
  h.root.blur();
  h.tick(6000);
  assert.deepEqual(h.saved, []);
  h.emit("compositionend");
  h.edit("最終");
  h.tick(1200);
  assert.deepEqual(h.saved, ["最終"]);
});
test("lost end needs user confirmation; cancel keeps the gate closed", (t) => {
  const h = harness(t);
  h.emit("compositionstart");
  h.edit("候補");
  try {
    globalThis.confirm = () => false;
    h.detach.finish();
    h.tick(5000);
    assert.deepEqual(h.saved, []);
    globalThis.confirm = () => true;
    h.detach.finish();
    h.tick(1200);
    assert.deepEqual(h.saved, ["候補"]);
  } finally {
    delete globalThis.confirm;
  }
});
test("desktop plain typing remains auto-saved while focused", (t) => {
  const h = harness(t, false);
  h.edit("abc");
  h.tick(1200);
  assert.deepEqual(h.saved, ["abc"]);
});

test("cancelling during composition never revives a pending save on composition end", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const gate = saveGate();
  gate.begin();
  gate.enqueue(() => assert.fail("cancelled input reached the save callback"), false);
  gate.cancel();
  gate.end();
  t.mock.timers.tick(5000);
  assert.equal(gate.take(), false);

  let saves = 0;
  gate.enqueue(() => {
    if (gate.take()) saves++;
  }, false);
  t.mock.timers.tick(1199);
  assert.equal(saves, 0);
  t.mock.timers.tick(1);
  assert.equal(saves, 1);
  assert.equal(gate.take(), false);
});
