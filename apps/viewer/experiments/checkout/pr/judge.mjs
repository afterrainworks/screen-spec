import { isDeepStrictEqual as same } from "node:util";

// Presence checks are independent of the expectation file.
const required = {
  limit: "4",
  binding: "agree",
  required: "agree enter",
  renew: "agree route 3 B@1 enter",
  once: "agree route next submit submit enter unknown@1 enter",
  offer: "agree route 3 B@1 agree next submit",
  invalid: "agree route 6 enter 3",
};
const fields = [
  "state",
  "raw",
  "quantity",
  "error",
  "visible",
  "agreed",
  "route",
  "next",
  "submit",
  "requests",
];
const owner = (want, model, dom) => (same(want, model) ? "React" : same(want, dom) ? "DSL" : "PO / QA");
export const unknown = (reason) => ({
  status: "unknown",
  reason,
  differences: [],
  observations: [],
  warnings: [],
});

export function judge(cases, runtime, react, only) {
  const ids = only ? [only] : Object.keys(required);
  if (
    !ids.length ||
    cases.length !== ids.length ||
    runtime.length !== ids.length ||
    react.length !== ids.length
  )
    return unknown("ケース数");
  const differences = [],
    observations = [],
    warnings = [];
  for (const [i, { id, steps }] of cases.entries()) {
    if (
      id !== ids[i] ||
      steps.map((s) => s.op).join(" ") !== required[id] ||
      [runtime[i], react[i]].some((trace) => trace?.length !== steps.length)
    )
      return unknown("必須操作 " + id);
    const delta = [];
    let violation;
    for (const [j, { op, expected }] of steps.entries()) {
      const model = runtime[i][j],
        dom = react[i][j];
      if (!dom?.location) warnings.push(id + " #" + (j + 1) + " 定義行未観測");
      for (const field of fields) {
        const values = [expected?.[field], model?.[field], dom?.[field]];
        if (values.some((v) => v == null)) return unknown(id + " #" + (j + 1) + " " + field);
        const [want, r, d] = values;
        if (!same(want, r) || !same(want, d)) {
          if (
            (field === "requests" &&
              [r, d].some((actual) => actual.some((request, k) => !same(request, want[k])))) ||
            (field === "state" && j > 0 && want === steps[j - 1].expected.state)
          )
            violation ??= j + 1;
          delta.push({
            id,
            step: j + 1,
            op,
            field,
            values,
            owner: owner(...values),
            location:
              field === "quantity" || field === "visible" || field === "error"
                ? dom.quantityAt
                : dom.location,
            requests: [expected.requests, model.requests, dom.requests],
          });
        }
      }
      observations.push({ id, op, step: j + 1, expected, model, dom });
    }
    if (delta.length)
      differences.push({
        ...delta[0],
        violation,
        path: steps.slice(0, violation ?? delta[0].step).map((s) => s.op),
      });
  }
  return { status: differences.length ? "fail" : "pass", differences, observations, warnings };
}
export function compare(base, head) {
  const changes = [];
  const idList = (report) => report.observations.map((r) => [r.id, r.step, r.op]);
  if (!same(idList(base), idList(head))) return { ...unknown("必須ケースまたは手順の差"), changes };
  for (const row of head.observations) {
    const prev = base.observations.find((r) => r.id === row.id && r.step === row.step);
    if (!prev) continue;
    for (const field of fields)
      if (!same(prev.expected[field], row.expected[field]))
        changes.push({
          id: row.id,
          step: row.step,
          field,
          before: prev.expected[field],
          after: row.expected[field],
        });
  }
  const differences = head.differences.map((d) => ({
    ...d,
    origin: base.differences.some((b) => same(b, d)) ? "known" : "new",
  }));
  return { status: base.status === "unknown" ? "unknown" : head.status, changes, differences };
}
