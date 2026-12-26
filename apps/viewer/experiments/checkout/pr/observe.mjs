import { createCompiledRuntime, toViewerIr } from "@screen-spec/core/runtime";

// Only the synthetic chair quantity and quote ID are retained, never the raw request.
export function runtimeTrace(ir, steps) {
  const rt = createCompiledRuntime(toViewerIr(ir).program, {
    items: [{ id: "chair", quantity: 2, limit: 5 }],
    quote: { id: "A", total: 1200 },
  });
  let raw = "2",
    error = false;
  const calls = [];
  return steps.map(({ op }) => {
    let result;
    if (/^\d+$/.test(op)) {
      raw = op;
      result = rt.send("CartBody.item.quantity", { key: ["chair"], value: Number(raw) });
      error = result === false;
    } else if (op.includes("@")) {
      const [kind, index] = op.split("@");
      const request = calls[Number(index) - 1];
      if (request)
        result = rt.replyScreen(
          request.id,
          kind === "unknown" ? { kind } : { kind: "success", result: { id: kind, total: 1800 } },
        );
    } else if (op === "agree" || op === "route") {
      result = rt.send(op === "agree" ? "CartBody.consent" : "CartBody.route", { value: true });
    } else if (!error) {
      const next = op === "next" || (op === "enter" && rt.snapshot().state === "ready");
      result = rt.send(next ? "CartBody.next" : "Review.submit");
    }
    if (Array.isArray(result)) calls.push(...result);
    const { state, data } = rt.snapshot();
    return {
      state,
      raw,
      quantity: data.items[0].quantity,
      error,
      visible: rt.visible("CartBody.item.quantity", ["chair"]),
      agreed: data.agreed,
      route: data.routeChecked,
      next: !error && rt.available("CartBody.next"),
      submit: !error && rt.available("Review.submit"),
      requests: calls.map((c) => [c.api, c.api === "Store.quote" ? c.args[0][0].quantity : c.args[0]]),
    };
  });
}

// Runs inside the real React page. Read the controls separately from the mock transport log.
export function domTrace({ ir, steps }) {
  window.start(ir, 5);
  const select = (s) => document.querySelector(s);
  const trace = [];
  for (const { op } of steps) {
    const input = select('[aria-label="数量"]');
    const [agree, route] = document.querySelectorAll('input[type="checkbox"]');
    const [next, submit] = document.querySelectorAll("button");
    if (!input || !agree || !route || !next || !submit || !select("output")) return [];
    const store = window.store;
    const ids = {
      agree: "CartBody.consent",
      route: "CartBody.route",
      next: "CartBody.next",
      submit: "Review.submit",
    };
    let location = ids[op] ?? "CartBody.item.quantity";
    window.flushSync(() => {
      if (/^\d+$/.test(op)) {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, op);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      } else if (op.includes("@")) {
        const [kind, index] = op.split("@");
        if (store.calls.length === Number(index))
          store.reply(kind === "unknown" ? "unknown" : "success", kind);
      } else if (op === "enter") {
        location = store.snapshot().state === "ready" ? ids.next : ids.submit;
        select("form").requestSubmit();
      } else ({ agree, route, next, submit })[op].click();
    });
    const state = store.snapshot();
    trace.push({
      location,
      state: state.state,
      raw: input.value,
      quantity: state.quantity,
      error: !!select("output").textContent,
      visible: input.getClientRects().length > 0 && getComputedStyle(input).visibility === "visible",
      agreed: agree.checked,
      route: route.checked,
      next: !next.disabled,
      submit: !submit.disabled,
      requests: store.calls.map((c) => [c.api, c.api === "Store.quote" ? c.args[0][0].quantity : c.args[0]]),
    });
  }
  return trace;
}
