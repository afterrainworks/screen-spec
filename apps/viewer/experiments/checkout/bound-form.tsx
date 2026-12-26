import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { createCompiledRuntime, toViewerIr, type ScreenIr } from "@screen-spec/core/runtime";
import { screenHooks } from "../../examples/screen-hooks";
import type { Inputs, Item } from "./inputs.generated";
import { links } from "./manual";

// Single-row test host. The input buffer is local, the accepted values belong to the Runtime.
function checkout(ir: ScreenIr, limit: number) {
  const item: Item = { id: "chair", quantity: 2, limit };
  const rt = createCompiledRuntime(toViewerIr(ir).program, {
    items: [item],
    quote: { id: "A", total: 1200 },
  });
  const calls: { id: string; api: string; args: unknown[] }[] = [];
  const listeners = new Set<() => void>();
  let raw = String(item.quantity),
    error = "";
  function publish(result: ReturnType<typeof rt.send>) {
    if (Array.isArray(result)) calls.push(...result);
    for (const notify of listeners) notify();
  }
  function snapshot() {
    const { data, state } = rt.snapshot();
    const inputs = data as Omit<Inputs, "quantity"> & { items: Item[] };
    return {
      raw,
      error,
      state,
      quantity: inputs.items[0].quantity,
      agreed: inputs.agreed,
      routeChecked: inputs.routeChecked,
      next: !error && rt.available(links.next.id),
      submit: !error && rt.available(links.submit.id),
      retry: !error && rt.available("CartBody.retry"),
      quantityVisible: rt.visible(links.quantity.id, [item[links.quantity.key]]),
      priced: rt.visible(links.agreed.id),
    };
  }
  function edit<K extends keyof Inputs>(field: K, value: Inputs[K]) {
    const key = field === "quantity" ? [item[links.quantity.key]] : [];
    if (!rt.available(links[field].id, key)) return;
    const result = rt.send(links[field].id, {
      value,
      key,
    });
    if (field === "quantity")
      error =
        result === false ? links.quantity.id + ":" + links.quantity.line + " 数量を確認してください" : "";
    publish(result);
  }
  function run(action: "next" | "submit" | "retry") {
    if (snapshot()[action]) publish(rt.send(action === "retry" ? "CartBody.retry" : links[action].id));
  }
  function reply(kind: "success" | "failure" | "unknown", id: string) {
    const last = calls.at(-1);
    if (last)
      publish(rt.replyScreen(last.id, kind === "success" ? { kind, result: { id, total: 1800 } } : { kind }));
  }
  return {
    snapshot,
    edit,
    run,
    calls,
    reply,
    buffer(value: string) {
      raw = value;
    },
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => listeners.delete(notify);
    },
  };
}

type Store = ReturnType<typeof checkout>;
const { useField, useValue, useEvent } = screenHooks<Store>()(
  {
    quantity: (s, v) => s.edit("quantity", v),
    agreed: (s, v) => s.edit("agreed", v),
    routeChecked: (s, v) => s.edit("routeChecked", v),
  },
  {
    next: { allowed: (v) => v.next, run: (s) => s.run("next") },
    submit: { allowed: (v) => v.submit, run: (s) => s.run("submit") },
  },
);
function Form({ store }: { store: Store }) {
  const quantity = useField(store, "quantity"),
    consent = useField(store, "agreed"),
    route = useField(store, "routeChecked");
  const next = useEvent(store, "next"),
    submit = useEvent(store, "submit");
  const error = useValue(store, "error");
  const raw = useValue(store, "raw");
  const priced = useValue(store, "priced");
  const retry = useValue(store, "retry");
  const ready = useValue(store, "state") === "ready";
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) next.run();
        else submit.run();
      }}
    >
      <input
        aria-label="数量"
        hidden={!useValue(store, "quantityVisible")}
        disabled={!ready}
        inputMode="numeric"
        value={raw}
        aria-invalid={!!error}
        aria-describedby="quantity-error"
        onChange={(e) => {
          const text = e.currentTarget.value;
          store.buffer(text);
          quantity.set(text.trim() === "" ? NaN : Number(text));
        }}
      />
      <output id="quantity-error">{error}</output>
      <label>
        <input
          type="checkbox"
          disabled={!priced}
          checked={consent.value}
          onChange={(e) => consent.set(e.currentTarget.checked)}
        />
        金額同意
      </label>
      <label>
        <input
          type="checkbox"
          disabled={!ready}
          checked={route.value}
          onChange={(e) => route.set(e.currentTarget.checked)}
        />
        搬入確認
      </label>
      <button type="button" disabled={!next.allowed} onClick={() => next.run()}>
        確認へ
      </button>
      <button type="button" disabled={!submit.allowed} onClick={() => submit.run()}>
        確定
      </button>
      <button type="button" disabled={!retry} onClick={() => store.run("retry")}>
        再計算
      </button>
      <button hidden type="submit">
        Enter
      </button>
    </form>
  );
}
const root = createRoot(document.getElementById("root")!);
Object.assign(window, {
  start(ir: ScreenIr, limit: number) {
    const store = checkout(ir, limit);
    flushSync(() => root.render(<Form store={store} />));
    Object.assign(window, { store, flushSync });
  },
});
