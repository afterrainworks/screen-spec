// Bounded test double. One synchronous owner serializes admissions across the two tabs.
// key includes the resource kind (or the pre-save draft identity), not request contents.
export function ledger() {
  const records = new Map();
  const slot = (t) => JSON.stringify([t.scope, t.key]);
  let writes = 0,
    queries = 0,
    completed = 0;
  return {
    begin(target, { authorized = true, fresh = true, confirm, store = true, readable = true } = {}) {
      if (!authorized || !fresh || !store || !readable || !target.key || !target.scope || !target.api)
        return false;
      const name = slot(target),
        old = records.get(name);
      if (old && (old.state !== "failed" || confirm !== old.id || target.api !== old.api)) return false;
      const id = ["X", "Y"][writes] ?? "operation-" + writes;
      records.set(name, { api: target.api, id, state: "pending" });
      writes++;
      return id;
    },
    query(target) {
      const r = records.get(slot(target));
      if (!r || target.api !== r.api) throw Error("Unknown operation");
      r.latest = ++queries;
      return { ...target, id: r.id, seq: r.latest };
    },
    resolve(q, result) {
      const r = records.get(slot(q));
      if (!r || r.id !== q.id || q.api !== r.api || r.latest !== q.seq) return "ignored";
      if (result === "success" || result === "failure") {
        const next = result === "success" ? "done" : "failed";
        if (r.state === "pending") {
          r.state = next;
          if (next === "done") completed++;
        } else if (r.state !== next) r.state = "conflict";
      }
      return r.state;
    },
    counts: () => [writes, queries, completed],
  };
}
