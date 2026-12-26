import assert from "node:assert/strict";
import { test } from "node:test";
import { cases, roots } from "./recovery-cases.mjs";
import { begin, move, buttons, restore, journal } from "./recovery.mjs";
test("M38.1: preserve order identity through uncertain outcomes", () => {
  for (const { steps, screen, count } of cases) {
    const state = steps.reduce((s, e) => move(s, e), begin());
    assert.equal(state.screen, screen, steps.join(" "));
    assert.equal(state.orders.length, count);
    assert.equal(state.completions, Number(screen === "completed"));
    if (screen === "checking") assert.ok(buttons(state).includes("lookup"));
    if (steps.includes("B")) {
      assert.equal(state.amount, 1800);
      assert.equal(state.delivery, true);
      if (count) assert.equal(state.orders[0].quote, "B");
    }
    if (steps.includes("X:no") && steps.includes("X:ok")) assert.equal(state.conflict, "X");
  }
  assert.equal(Object.keys(roots).length, 5);
});
test("M38.1: reject incomplete journals and never issue a third attempt", () => {
  const play = (steps) => steps.split(" ").reduce((s, e) => move(s, e), begin());
  assert.equal(play("review submit X:no agree review submit Y:no agree review submit").orders.length, 2);
  assert.equal(play("review submit reload").consent, null);
  for (const raw of [
    null,
    "{",
    "{}",
    JSON.stringify({ ...JSON.parse(journal(play("review submit"))), orders: [{}] }),
  ])
    assert.equal(restore(raw).screen, "blocked");
});
import { explore, retryReachable, inspectStep } from "./recovery-search.mjs";
test("M38.1: six independent safety faults and a closed retry component", () => {
  const start = performance.now();
  const proof = explore();
  console.log("M38.1", proof, performance.now() - start, process.resourceUsage().maxRSS);
  assert.equal(proof.status, "verified");
  assert.equal(explore({ limit: 1 }).status, "inconclusive");
  assert.equal(explore({ depth: 1 }).status, "inconclusive");
  for (const [fault, key] of Object.entries({
    stale: "amount",
    consent: "review",
    forget: "submit",
    absent: "result",
    duplicate: "completions",
    overwrite: "screen",
  })) {
    const result = explore({ fault });
    assert.equal(result.status, "counterexample", fault);
    assert.ok(result.differences.includes(key), fault);
    console.log(fault, JSON.stringify(result));
    result.path.reduce((s, e) => {
      const next = move(s, e);
      assert.equal(inspectStep(s, e, next), undefined);
      return next;
    }, begin());
  }
  assert.equal(retryReachable("trap", 1), "inconclusive");
  assert.equal(retryReachable("trap"), "unreachable");
  assert.equal(retryReachable(), "reachable");
  assert.equal(explore().status, "verified");
});
test(
  "M38.1: replay checkout through DOM controls and actual reload",
  { skip: !process.env.CI && !process.env.CHROMIUM },
  async () => {
    const { checkBrowser } = await import("./recovery-browser.mjs");
    await checkBrowser();
  },
);
