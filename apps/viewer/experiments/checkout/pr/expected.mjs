// Handwritten business examples. No fixture is imported from the implementation.
const quote = (n) => ["Store.quote", n];
const order = (id) => ["Store.createOrder", id];
const initial = {
  state: "ready",
  raw: "2",
  quantity: 2,
  error: false,
  visible: true,
  agreed: false,
  route: false,
  next: false,
  submit: false,
  requests: [],
};
function scenario(id, required, rows) {
  let expected = initial;
  return {
    id,
    required,
    steps: rows.map(([op, change]) => {
      expected = { ...expected, ...change };
      return { op, expected };
    }),
  };
}
const approved = [
  ["agree", { agreed: true }],
  ["route", { route: true, next: true }],
];
const review = ["next", { state: "reviewing", visible: false, next: false, submit: true }];
const reprice = [
  ...approved,
  ["3", { raw: "3", quantity: 3, agreed: false, next: false, requests: [quote(3)] }],
  ["B@1", {}],
];
export const cases = [
  scenario("limit", true, [["4", { quantity: 4, raw: "4", requests: [quote(4)] }]]),
  scenario("binding", false, [["agree", { agreed: true, next: true }]]),
  scenario("required", true, [
    ["agree", { agreed: true }],
    ["enter", {}],
  ]),
  scenario("renew", true, [...reprice, ["enter", {}]]),
  scenario("once", true, [
    ...approved,
    review,
    ["submit", { state: "ordering", submit: false, requests: [order("A")] }],
    ["submit", {}],
    ["enter", {}],
    ["unknown@1", { state: "checking" }],
    ["enter", {}],
  ]),
  scenario("offer", true, [
    ...reprice,
    ["agree", { agreed: true, next: true }],
    review,
    ["submit", { state: "ordering", submit: false, requests: [quote(3), order("B")] }],
  ]),
  scenario("invalid", true, [
    ...approved,
    ["6", { raw: "6", error: true, next: false }],
    ["enter", {}],
    ["3", { raw: "3", quantity: 3, error: false, agreed: false, requests: [quote(3)] }],
  ]),
];
