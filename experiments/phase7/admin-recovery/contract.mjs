const resources = new Map([
  ["updateUserById", "user"],
  ["updateNotificationById", "notice"],
  ["archiveNotificationById", "notice"],
  ["createNotification", "draft"],
]);
const text = (value) => typeof value === "string" && value.trim().length > 0;
const permitted = (t) =>
  t.authorized === true && resources.has(t.api) && [t.scope, t.key, t.version].every(text);
const blocked = { blocked: true };
export const slot = (t) => JSON.stringify([t.scope, resources.get(t.api), t.key]);

// Caller supplies fresh authorization. Only the persisted envelope crosses tabs.
export function transition(row, t, event) {
  if (!permitted(t)) return blocked;
  if (
    row !== null &&
    (!row ||
      !text(row.id) ||
      !Number.isSafeInteger(row.seq) ||
      row.seq < 0 ||
      (row.state !== "pending" && row.seq === 0) ||
      (row.state === "failed" && row.neverExecuted !== true) ||
      !["pending", "failed", "done", "conflict"].includes(row.state) ||
      row.scope !== t.scope ||
      row.key !== t.key ||
      row.version !== t.version ||
      row.api !== t.api)
  )
    return blocked;
  if (event.type === "begin") {
    if (
      event.valid !== true ||
      event.fresh !== true ||
      (row === null
        ? event.confirm !== undefined
        : row.state !== "failed" || row.confirmedAt !== row.seq || event.confirm !== row.id)
    )
      return blocked;
    const write = { id: crypto.randomUUID(), scope: t.scope, api: t.api, key: t.key, version: t.version };
    return { row: { ...write, state: "pending", seq: 0 }, write };
  }
  if (!row) return blocked;
  if (event.type === "read") return { row };
  if (event.type === "query" && row.state !== "conflict" && row.seq < Number.MAX_SAFE_INTEGER) {
    const { scope, key, api, version, id } = row;
    const seq = row.seq + 1;
    return { row: { ...row, seq }, query: { scope, key, api, version, id, seq } };
  }
  if (
    event.type !== "resolve" ||
    !row.seq ||
    ["scope", "key", "api", "version", "id", "seq"].some((k) => event[k] !== row[k])
  )
    return blocked;
  const create = resources.get(t.api) === "draft";
  const success = event.result === "success";
  if (success && create && !text(event.createdId)) return blocked;
  if (!success && !(event.result === "failure" && event.neverExecuted === true)) return { row };
  const state = success ? "done" : "failed";
  const saved = success && create ? event.createdId : undefined;
  if (row.state !== "pending") {
    if (row.state === state && row.createdId === saved) return { row: { ...row, confirmedAt: row.seq } };
    return { row: { ...row, state: "conflict" } };
  }
  if (!success) return { row: { ...row, state, neverExecuted: true, confirmedAt: row.seq } };
  return { row: { ...row, state, createdId: saved }, refresh: saved ?? row.key };
}

// One transaction owns the read, decision and write. Effects leave only after commit.
export async function persist(t, event) {
  if (!permitted(t)) return blocked;
  try {
    return await new Promise((resolve, reject) => {
      const request = indexedDB.open("admin279", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("operations");
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        try {
          const tx = db.transaction("operations", "readwrite");
          const store = tx.objectStore("operations");
          const key = slot(t);
          let change = blocked;
          tx.onabort = () => resolve(blocked);
          tx.oncomplete = () => resolve(change);
          if (event.type === "seed") {
            // Only provision this once from the trusted fixture, never on page load.
            store.add({ scope: t.scope, key: t.key, version: t.version, api: t.api, ready: true }, key);
            change = { seeded: true };
            return;
          }
          const read = store.get(key);
          read.onsuccess = () => {
            const r = read.result;
            const fresh =
              r?.ready === true &&
              r.scope === t.scope &&
              r.key === t.key &&
              r.version === t.version &&
              resources.get(r.api) === resources.get(t.api) &&
              !("id" in r);
            change = transition(fresh ? null : (r ?? undefined), t, event);
            if (change.row) store.put(change.row, key);
          };
        } catch (error) {
          reject(error);
        } finally {
          db.close();
        }
      };
    });
  } catch {
    return blocked;
  }
}
