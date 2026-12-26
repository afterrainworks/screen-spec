import { useCallback, useEffect, useState } from "react";

// The simulated host keeps an operation ID independently of the tab notification
// cache. Clearing all site data still requires reconciliation by a real server.
function openLedger() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("screen-spec:viewer-updates", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("pending");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

function ledger(db: IDBDatabase, key: string, write?: string | null) {
  return new Promise<unknown>((resolve, reject) => {
    const tx = db.transaction("pending", write === undefined ? "readonly" : "readwrite");
    const store = tx.objectStore("pending");
    const request =
      write === undefined ? store.get(key) : write === null ? store.delete(key) : store.put(write, key);
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error);
  });
}

async function reconcile(db: IDBDatabase, key: string, alias: string) {
  const saved = await ledger(db, key);
  const ids = [saved, localStorage.getItem(key), localStorage.getItem(alias)].filter((v) => v != null);
  if (!ids.length) return null;
  const token = ids[0];
  if (
    typeof token !== "string" ||
    !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(token) ||
    ids.some((v) => v !== token)
  )
    throw Error("更新記録が一致しません");
  // Preserve unresolved operations from the previous Viewer, including index.html.
  if (saved === undefined) await ledger(db, key, token);
  return token;
}

export function useUserUpdate(id: string) {
  const prefix = "screen-spec:user-update:v1:";
  const directory = new URL(".", location.href).pathname;
  const key = prefix + directory + ":" + id;
  const alias = prefix + directory + "index.html:" + id;
  const [pending, setPending] = useState<string | null>("checking");

  const exclusive = useCallback(
    async (action?: (db: IDBDatabase, current: string | null) => Promise<void>) => {
      try {
        await navigator.locks.request(key, async () => {
          const db = await openLedger();
          try {
            const current = await reconcile(db, key, alias);
            if (action) await action(db, current);
            setPending(action ? await reconcile(db, key, alias) : current);
          } finally {
            db.close();
          }
        });
      } catch {
        setPending("blocked");
      }
    },
    [key, alias],
  );
  useEffect(() => {
    function sync() {
      void exclusive();
    }
    function changed(event: StorageEvent) {
      if (event.key === null || event.key === key || event.key === alias) sync();
    }
    sync();
    window.addEventListener("storage", changed);
    window.addEventListener("pageshow", sync);
    return () => {
      window.removeEventListener("storage", changed);
      window.removeEventListener("pageshow", sync);
    };
  }, [key, alias, exclusive]);

  async function release(db: IDBDatabase, token: string) {
    // A localStorage clear may have removed both entries. Notify other tabs
    // even then, after matching the exact operation under the shared lock.
    if ((await reconcile(db, key, alias)) !== token) return;
    if (localStorage.getItem(key) === null) localStorage.setItem(key, token);
    localStorage.removeItem(key);
    localStorage.removeItem(alias);
    await ledger(db, key, null);
  }

  function submit(form: HTMLFormElement, send: () => boolean) {
    void exclusive(async (db, current) => {
      if (current !== null || !form.isConnected) return;
      const token = crypto.randomUUID();
      localStorage.setItem(key, token);
      try {
        if (location.pathname === directory + "index.html") localStorage.setItem(alias, token);
        await ledger(db, key, token);
      } catch (error) {
        if (localStorage.getItem(key) === token) localStorage.removeItem(key);
        if (localStorage.getItem(alias) === token) localStorage.removeItem(alias);
        throw error;
      }
      if ((await reconcile(db, key, alias)) !== token) throw Error("更新記録を確認できません");
      if (!form.isConnected || !send()) await release(db, token);
    });
  }
  function confirmFailure() {
    void exclusive(async (db, current) => {
      if (current && current === pending) await release(db, current);
    });
  }
  return { pending, submit, confirmFailure };
}
