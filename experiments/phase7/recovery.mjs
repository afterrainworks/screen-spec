// Single cart, two attempts. The host journals an attempt before dispatch.
export function begin() {
  return {
    screen: "ready",
    revision: 1,
    quantity: 2,
    quote: "A",
    amount: 1200,
    consent: "A",
    delivery: true,
    orders: [],
    queries: [],
    completions: 0,
    conflict: null,
  };
}
export function buttons(s, fault) {
  switch (s.screen) {
    case "ready": {
      if (s.orders.length >= 2) return [];
      const actions = [];
      if (s.revision === 1) actions.push("change");
      if (s.quote && !s.consent) actions.push("agree");
      if (s.quote && s.consent === s.quote && s.delivery && !(fault === "trap" && s.orders.length))
        actions.push("review");
      return actions;
    }
    case "reviewing":
      return ["back", "submit"];
    case "ordering":
      return ["back"];
    case "checking":
      return ["lookup"];
    default:
      return [];
  }
}
// Only the cart and transport log survive a document replacement.
export function journal({ revision, quote, orders, queries, conflict, screen }) {
  return JSON.stringify({ revision, quote, orders, queries, conflict, blocked: screen === "blocked" });
}
export function restore(raw, fault) {
  const blocked = { ...begin(), screen: "blocked", consent: null };
  let saved;
  try {
    saved = JSON.parse(raw);
  } catch {
    return blocked;
  }
  if (!saved || saved.blocked !== false) return blocked;
  const { revision, quote, orders, queries, conflict } = saved;
  if (
    ![1, 2].includes(revision) ||
    (revision === 1 ? quote !== "A" : quote !== null && quote !== "B") ||
    !Array.isArray(orders) ||
    orders.length > 2 ||
    !Array.isArray(queries)
  )
    return blocked;
  for (const [i, o] of orders.entries()) {
    if (
      o?.id !== ["X", "Y"][i] ||
      !["ok", "no", "unknown"].includes(o.result) ||
      (i > 0 && orders[i - 1].result !== "no") ||
      ![1, 2].includes(o.revision) ||
      o.revision > revision ||
      o.quantity !== o.revision + 1 ||
      o.amount !== 600 * o.quantity ||
      o.quote !== (o.revision === 1 ? "A" : "B") ||
      (o.result !== "no" && o.quote !== quote)
    )
      return blocked;
  }
  if (queries.some((q, i) => q?.id !== "Q" + (i + 1) || !orders.some((o) => o.id === q.target)))
    return blocked;
  const active = orders.at(-1)?.result;
  const s = {
    ...begin(),
    revision,
    quote,
    quantity: revision + 1,
    amount: quote ? 600 * (revision + 1) : null,
    consent: null,
    orders,
    queries,
    conflict,
    completions: Number(active === "ok"),
  };
  if (active === "unknown") s.screen = fault === "forget" ? "reviewing" : "checking";
  if (active === "ok") s.screen = "completed";
  return s;
}

function settle(s, id, result, fault) {
  const order = s.orders.find((o) => o.id === id);
  if (!order) return;
  const current = s.orders.at(-1);
  if (order.result !== "unknown") {
    if (order.result !== result) {
      s.conflict = id;
      if (order === current && order.result === "no") s.screen = "blocked";
    }
    if (fault === "duplicate" && order.result === "ok" && result === "ok") s.completions++;
    if (fault === "overwrite" && order !== current) s.screen = "ready";
    return;
  }
  if (order !== current) return;
  order.result = result;
  if (result === "ok") {
    s.screen = "completed";
    s.completions++;
  } else {
    s.screen = "ready";
    s.consent = null;
  }
}
export function move(prev, event, fault) {
  const s = structuredClone(prev);
  if (s.screen === "blocked") return s;
  if (event === "lost") return { ...s, screen: "blocked", consent: null };
  if (event === "reload") return restore(journal(s), fault);
  if (event === "direct" || event === "timeout") {
    if (s.screen === "ordering") s.screen = "checking";
    return s;
  }
  if (event === "B" && s.revision === 2 && !s.quote) {
    s.quote = "B";
    s.amount = 1800;
    if (fault === "consent") s.consent = "B";
    return s;
  }
  if (event.startsWith("A:")) {
    if (fault === "stale" && s.revision === 2) {
      s.quote = "A";
      s.amount = 1200;
    }
    return s;
  }
  if (event.includes(":")) {
    const [key, result] = event.split(":");
    const q = s.queries.find((v) => v.id === key);
    if (q) {
      if (q.answer) return s;
      q.answer = result;
      if (result === "ok" || result === "no") settle(s, q.target, result, fault);
      else if (fault === "absent" && result === "absent") settle(s, q.target, "no", fault);
    } else if (result === "ok" || result === "no") settle(s, key, result, fault);
    return s;
  }
  if (!buttons(s, fault).includes(event)) return s;
  switch (event) {
    case "change":
      s.revision = 2;
      s.quantity = 3;
      s.consent = null;
      s.quote = null;
      s.amount = null;
      break;
    case "agree":
      s.consent = s.quote;
      break;
    case "review":
      s.screen = "reviewing";
      break;
    case "back":
      s.screen = s.screen === "ordering" ? "checking" : "ready";
      break;
    case "submit": {
      const id = s.orders.length ? "Y" : "X";
      s.orders.push({
        id,
        revision: s.revision,
        quantity: s.quantity,
        quote: s.quote,
        amount: s.amount,
        result: "unknown",
      });
      s.screen = "ordering";
      break;
    }
    case "lookup":
      s.queries.push({ id: "Q" + (s.queries.length + 1), target: s.orders.at(-1).id, answer: null });
      break;
  }
  return s;
}
