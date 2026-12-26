import { begin, buttons, move } from "./recovery.mjs";
import { roots } from "./recovery-cases.mjs";

const play = (steps, fault) => steps.reduce((s, e) => move(s, e, fault), begin());
const words = (s) => s.split(" ");

// Independently derive permitted controls and effects, including rejected clicks.
export function inspectStep(before, event, after, fault) {
  const last = before.orders.at(-1);
  const [id, response] = event.split(":");
  const query = before.queries.find((q) => q.id === id);
  const target = query?.target ?? id;
  const active = last?.result === "unknown";
  const final = active && target === last.id && !query?.answer && ["ok", "no"].includes(response);
  const submitting = event === "submit" && before.screen === "reviewing";
  const lookup = event === "lookup" && before.screen === "checking";
  const changed =
    event === "change" && before.screen === "ready" && before.revision === 1 && before.orders.length < 2;
  const priced = event === "B" && !before.quote;
  const quote = changed ? null : priced ? "B" : before.quote;
  const consent =
    changed || event === "reload" || event === "lost" || (final && response === "no")
      ? null
      : event === "agree" && before.screen === "ready" && before.orders.length < 2
        ? quote
        : before.consent;
  const expected = {
    revision: changed ? 2 : before.revision,
    quantity: changed ? 3 : before.quantity,
    quote,
    amount: quote === "A" ? 1200 : quote === "B" ? 1800 : null,
    delivery: true,
    consent,
    orders: before.orders.length + Number(submitting),
    queries: before.queries.length + Number(lookup),
    completions: before.completions + Number(final && response === "ok"),
  };
  const actual = { ...after, orders: after.orders.length, queries: after.queries.length };
  if (submitting) {
    expected.payload = [last ? "Y" : "X", before.revision, before.quantity, before.quote, before.amount];
    const o = after.orders.at(-1);
    actual.payload = [o?.id, o?.revision, o?.quantity, o?.quote, o?.amount];
  }
  if (lookup) {
    expected.target = last.id;
    actual.target = after.queries.at(-1)?.target;
  }
  if (active && event !== "lost") {
    expected.result = final ? response : "unknown";
    actual.result = after.orders.at(-1)?.result;
    expected.screen = final
      ? response === "ok"
        ? "completed"
        : "ready"
      : ["back", "reload", "direct", "timeout"].includes(event)
        ? "checking"
        : before.screen;
  }
  if (submitting) expected.screen = "ordering";
  if (before.screen === "completed") expected.screen = "completed";
  const controls = buttons(after, fault);
  if (!expected.screen) {
    expected.screen = before.screen;
    if (before.screen === "reviewing" && ["back", "reload"].includes(event)) expected.screen = "ready";
    if (
      before.screen === "ready" &&
      event === "review" &&
      before.quote &&
      before.consent === before.quote &&
      before.orders.length < 2
    )
      expected.screen = "reviewing";
  }
  const expectedScreen = expected.screen;
  expected.submit = expectedScreen === "reviewing";
  expected.lookup = expectedScreen === "checking";
  expected.review = expectedScreen === "ready" && !!quote && consent === quote && expected.orders < 2;
  for (const key of ["submit", "lookup", "review"]) actual[key] = controls.includes(key);
  const differences = Object.keys(expected).filter(
    (k) => JSON.stringify(expected[k]) !== JSON.stringify(actual[k]),
  );
  if (differences.length)
    return {
      id: response ? id : (last?.id ?? quote),
      attempt: query?.target ?? last?.id,
      source:
        "experiments/phase7/recovery.mjs#" +
        (id === "A" || fault === "absent"
          ? "move"
          : response
            ? "settle"
            : event === "reload"
              ? "restore"
              : "move"),
      differences,
      expected,
      actual,
    };
}

function events(s, reloaded) {
  const list = ["review", "back", "submit", "direct", "timeout", "agree", "change"];
  if (!reloaded) list.push("reload");
  if (!s.quote) list.push("B");
  if (s.revision === 2) list.push("A:ok", "A:no");
  if (s.queries.length < 2) list.push("lookup");
  for (const o of s.orders) {
    for (const r of o.result === "unknown" ? ["ok", "no"] : [o.result]) list.push(o.id + ":" + r);
  }
  for (const q of s.queries) {
    const o = s.orders.find((v) => v.id === q.target);
    if (!q.answer)
      for (const r of ["error", "pending", "absent", ...(o.result === "unknown" ? ["ok", "no"] : [o.result])])
        list.push(q.id + ":" + r);
  }
  return list;
}
export function explore({ limit = 50000, depth = 8, fault } = {}) {
  let transitions = 0,
    boundaries = 0;
  const seen = new Set(),
    queue = [],
    deadlocks = [];
  function enqueue(s, path, reloaded, d) {
    const key = JSON.stringify([s, reloaded]);
    if (seen.has(key)) return;
    seen.add(key);
    queue.push({ s, path, reloaded, d });
  }
  for (const prefix of ["", ...Object.values(roots).map(([p]) => p), "review submit"]) {
    const path = prefix ? words(prefix) : [];
    enqueue(play(path, fault), path, false, 0);
  }
  for (const { s, path, reloaded, d } of queue) {
    if (seen.size > limit) return { status: "inconclusive", cutoffs: 1 };
    if (s.orders[1]?.result === "no") continue; // Two-attempt boundary, never infer recovery beyond Y.
    if (
      s.screen !== "completed" &&
      !buttons(s, fault).length &&
      s.quote &&
      s.orders.at(-1)?.result !== "unknown"
    )
      deadlocks.push(path);
    if (d === depth) {
      boundaries++;
      continue;
    }
    for (const e of events(s, reloaded)) {
      const next = move(s, e, fault);
      transitions++;
      const diff = inspectStep(s, e, next, fault);
      if (diff) {
        const trace = [...path, e];
        let normal = begin(),
          broken = begin(),
          firstValue = null,
          firstControl = null;
        for (const [i, input] of trace.entries()) {
          normal = move(normal, input);
          broken = move(broken, input, fault);
          if (JSON.stringify(normal) !== JSON.stringify(broken)) firstValue ??= i + 1;
          if (JSON.stringify(buttons(normal)) !== JSON.stringify(buttons(broken, fault)))
            firstControl ??= i + 1;
        }
        return {
          status: "counterexample",
          path: trace,
          step: trace.length,
          firstValue,
          firstControl,
          ...diff,
        };
      }
      enqueue(next, [...path, e], reloaded || e === "reload", d + 1);
    }
  }
  const witnesses = [];
  for (const [name, [prefix, tail]] of Object.entries(roots)) {
    const path = words(prefix + " " + tail);
    const s = play(path, fault);
    if (
      words(tail).length <= depth &&
      (name === "found"
        ? s.screen === "completed"
        : s.screen === "ordering" &&
          s.orders.at(-1).id === (["failed", "declined"].includes(name) ? "Y" : "X"))
    )
      witnesses.push(name);
  }
  return {
    status: deadlocks.length ? "counterexample" : witnesses.length === 5 ? "verified" : "inconclusive",
    witnesses,
    states: seen.size,
    transitions,
    boundaries,
    cutoffs: 0,
    deadlocks,
  };
}

// Exhaust the entire post-failure component, including waiting and duplicate replies.
export function retryReachable(fault, limit = 100) {
  const queue = [play(words(roots.failed[0]), fault)],
    seen = new Set();
  for (const s of queue) {
    const key = JSON.stringify(s);
    if (seen.has(key)) continue;
    if (seen.size >= limit) return "inconclusive";
    seen.add(key);
    if (s.orders.length === 2) return "reachable";
    for (const e of events(s, false)) queue.push(move(s, e, fault));
  }
  return "unreachable";
}
