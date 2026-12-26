import { cases } from "./expectations.mjs";

// Reuse only the operation, API and viewport fixtures. These are separate from the 40 routes.
export const guidanceCases = cases
  .filter((c) => c.route === "list")
  .flatMap(({ op, api, width }) =>
    ["immediate", "design", "design-reload"].map((route) => ({
      op,
      api,
      width,
      route,
      key: [op, route, width].join("/"),
    })),
  );

export function checkGuidance({ writes, before, enabled, after }) {
  if (
    !Number.isSafeInteger(writes) ||
    writes < 1 ||
    ![before, enabled, after].every((x) => typeof x === "boolean")
  )
    throw new Error("Incomplete observation");
  const failures = [];
  if (!before) failures.push("missing-on-return");
  if (enabled) failures.push("action-enabled");
  if (!after) failures.push("guidance-lost");
  if (writes > 1) failures.push("repeat");
  return failures;
}
