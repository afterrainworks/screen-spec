import assert from "node:assert/strict";
import { replayScreen } from "@screen-spec/core/runtime";
import { paths, viewerPlan } from "./checkout.mjs";
import { begin, move } from "./recovery.mjs";
import { cases } from "./recovery-cases.mjs";

export function replayPrefixes(viewer, initial) {
  const prelude = paths.U2[0].slice(0, 4);
  let observed = 0,
    total = 0;
  for (const { steps } of cases) {
    total += steps.length;
    const plan = viewerPlan({ initial, trace: prelude.map((step) => ({ step })) });
    let s = begin(),
      price;
    const orders = {};
    const expected = [];
    for (const event of steps) {
      const send = { review: "CartBody.next", submit: "Review.submit", back: "Review.back" }[event];
      if (event === "back" && s.screen === "ordering") break;
      if (send) {
        plan.steps.push({ send });
        if (event === "submit" && s.screen === "reviewing")
          orders[s.orders.length ? "Y" : "X"] = plan.steps.length;
      } else if (event === "change") {
        plan.steps.push({ send: "CartBody.item.quantity", key: ["chair"], value: 3 });
        price = plan.steps.length;
      } else if (event === "B")
        plan.steps.push({ respond: price, response: { kind: "success", result: { id: "B", total: 1800 } } });
      else if (event === "agree") plan.steps.push({ send: "CartBody.consent", value: true });
      else if (s.screen === "ordering" && ["timeout", "X:no", "X:ok", "Y:ok"].includes(event)) {
        const kind = event === "timeout" ? "unknown" : event.endsWith(":no") ? "failure" : "success";
        plan.steps.push({
          respond: orders[event === "timeout" ? "X" : event[0]],
          response: kind === "success" ? { kind, result: {} } : { kind },
        });
      } else break;
      s = move(s, event);
      expected.push([s.screen, s.orders.length]);
    }
    let count = 0;
    const actual = replayScreen(viewer, plan)
      .steps.slice(4)
      .map((row) => {
        count += row.requests.filter((r) => r === "Store.createOrder").length;
        return [row.after.state, count];
      });
    assert.deepEqual(actual, expected, steps.join(" "));
    observed += actual.length;
  }
  console.log("M38.1 replay", { observed, total, unsupported: total - observed });
  assert.ok(observed === 80);
}
