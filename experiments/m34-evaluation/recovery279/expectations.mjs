// Independent of the DSL, Viewer and Runtime. Only confirmed observations become events.
const operations = {
  user: "Users.updateUserById",
  update: "Notifications.updateNotificationById",
  create: "Notifications.createNotification",
  archive: "Notifications.archiveNotificationById",
};
export const cases = [];
for (const [op, api] of Object.entries(operations))
  for (const route of ["actor", "reload", "list", "tab", "history"])
    for (const width of [1280, 320])
      cases.push({
        op,
        api,
        route,
        width,
        key: [op, route, width].join("/"),
        expected: { writes: 1, pending: true },
      });

// Bounded traces: X is the original operation, Y is a new attempt after definite failure.
export function inspect(events) {
  let current,
    latestQuery,
    terminal,
    phase = "idle";
  for (const [index, event] of events.entries()) {
    const fail = (rule) => ({ step: index + 1, rule });
    const [kind, id, query] = event.split(":");
    switch (kind) {
      case "write":
        if (!((phase === "idle" && id === "X") || (phase === "confirmed" && id === "Y")))
          return fail("repeat");
        current = id;
        latestQuery = undefined;
        terminal = undefined;
        phase = "pending";
        break;
      case "success":
      case "failure":
        if (current !== id || (query && query !== latestQuery)) break;
        if (terminal && terminal !== kind) phase = "conflict";
        else if (phase === "pending") {
          terminal = kind;
          phase = kind;
        }
        break;
      case "complete":
        if (id === current && phase === "done") return fail("duplicate");
        if (id !== current || phase !== "success") return fail("wrong");
        phase = "done";
        break;
      case "clear":
        if (phase === "pending") return fail("lost");
        break;
      case "confirm":
        if (phase === "failure") phase = "confirmed";
        break;
      case "attempt-denied":
        if (phase === "confirmed") return fail("stuck");
        break;
      case "query":
        latestQuery = id;
        break;
      case "unknown":
      case "restore":
      case "timeout":
      case "missing":
        break;
      default:
        throw Error("Unsupported observation " + event);
    }
  }
  return null;
}

export function judge(cell, { writes, pending }) {
  if (!Number.isInteger(writes) || writes < cell.expected.writes || typeof pending !== "boolean")
    return "inconclusive";
  if (writes > cell.expected.writes) return "repeat";
  return pending === cell.expected.pending ? "held" : "lost";
}
