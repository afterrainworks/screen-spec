// One authoritative resource revision, serialized in this test process only.
// Expiring query visibility must not release a reservation or forget a tombstone.
export function server(target, expiresAt) {
  const records = new Map();
  let reserved = false,
    count = 0;
  const matches = (x) => ["scope", "api", "key", "version"].every((k) => x[k] === target[k]);
  return {
    accept(x) {
      if (!matches(x) || !x.id) return "rejected";
      if (records.has(x.id)) return records.get(x.id).result;
      if (reserved) return "rejected";
      reserved = true;
      records.set(x.id, { result: "pending" });
      return "pending";
    },
    finish(id, commit) {
      if (records.get(id)?.result !== "pending") return;
      if (commit === false) {
        records.set(id, { result: "failure", neverExecuted: true });
        reserved = false;
      } else if (commit === true) {
        const outcome = { result: "success" };
        if (target.api === "createNotification") outcome.createdId = crypto.randomUUID();
        records.set(id, outcome);
        count++;
      }
    },
    lookup(q, now) {
      const { scope, key, api, version, id, seq } = q;
      const envelope = { type: "resolve", scope, key, api, version, id, seq };
      if (!matches(q) || !records.has(id)) return { ...envelope, result: "missing" };
      if (!Number.isFinite(now) || !Number.isFinite(expiresAt) || now >= expiresAt)
        return { ...envelope, result: "expired" };
      return { ...envelope, ...records.get(id) };
    },
    applied: () => count,
  };
}
