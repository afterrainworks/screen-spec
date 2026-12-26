// Run inside Chromium. Input events go through React's controlled elements.
export function matrix({ ir, limit, required, quantities, accepted, consents, unknown }) {
  const q = document.querySelector.bind(document);
  const start = () => window.start(ir, limit);
  const calls = () => window.store.calls.map((c) => [c.api, c.args]);
  const set = (text) => {
    const el = q("input");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, text);
    window.flushSync(() => el.dispatchEvent(new Event("input", { bubbles: true })));
  };
  const click = (index) => window.flushSync(() => document.querySelectorAll("button")[index].click());
  const enter = () => window.flushSync(() => q("form").requestSubmit());
  const toggle = (i) => window.flushSync(() => document.querySelectorAll("input")[i].click());
  const verify = (name, value, want) => {
    if (JSON.stringify(value) !== JSON.stringify(want))
      throw new Error(name + " " + JSON.stringify({ value, want }));
  };
  const both = () => {
    toggle(1);
    toggle(2);
  };
  const probe = () => {
    click(0);
    click(1);
    enter();
    window.store.run("next");
    window.store.run("submit");
  };
  start();
  toggle(1);
  verify("consent bindings", window.store.snapshot().agreed, true);
  toggle(2);
  verify("review connection", q("button").disabled, false);
  const records = [];
  for (const text of quantities) {
    start();
    both();
    set(text);
    const valid = accepted.includes(text);
    verify("raw", q("input").value, text);
    verify("quantity " + text, window.store.snapshot().quantity, valid ? Number(text) : 2);
    verify("error", q("output").textContent, valid ? "" : "CartBody.item.quantity:31 数量を確認してください");
    verify(
      "quote",
      calls(),
      valid ? [["Store.quote", [[{ id: "chair", quantity: Number(text), limit }], null]]] : [],
    );
    verify("next disabled", q("button").disabled, true);
    probe();
    verify("invalid or pending", window.store.snapshot().state, "ready");
    records.push([text, q("output").textContent, calls()]);
    if (!valid) {
      set("3");
      verify("corrected", q("output").textContent, "");
      window.flushSync(() => window.store.reply("success", "B"));
      toggle(1);
      verify("resumed", q("button").disabled, false);
    }
  }
  for (const [a, b] of consents) {
    start();
    if (a) toggle(1);
    if (b) toggle(2);
    const ok = a && (!required || b);
    const s = window.store.snapshot();
    verify("consent bindings", [s.agreed, s.routeChecked], [a, b]);
    verify("allowed", !q("button").disabled, ok);
    window.store.run("submit");
    verify("early", calls(), []);
    click(0);
    verify("review", window.store.snapshot().state, ok ? "reviewing" : "ready");
    verify("submit enabled", !document.querySelectorAll("button")[1].disabled, ok);
    click(1);
    probe();
    verify("submit", calls(), ok ? [["Store.createOrder", ["A"]]] : []);
    records.push([a, b, ok, calls()]);
  }
  start();
  both();
  set("3");
  probe();
  verify("pending count", calls().length, 1);
  window.flushSync(() => window.store.reply("failure", ""));
  click(2);
  verify(
    "retry",
    calls().map((c) => c[0]),
    ["Store.quote", "Store.quote"],
  );
  window.flushSync(() => window.store.reply("success", "B"));
  verify("reset", [window.store.snapshot().agreed, window.store.snapshot().routeChecked], [false, true]);
  probe();
  verify("blocked", calls().length, 2);
  toggle(1);
  enter();
  enter();
  probe();
  verify("latest quote", calls().slice(2), [["Store.createOrder", ["B"]]]);
  window.flushSync(() => window.store.reply("unknown", ""));
  probe();
  verify("unknown", [window.store.snapshot().state, calls().length], [unknown.screen, 2 + unknown.count]);
  return records;
}
