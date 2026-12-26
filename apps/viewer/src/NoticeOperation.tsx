import { useCallback, useEffect, useRef, useState } from "react";

type Action = "create" | "update" | "archive";
type Pending = { id: string; action: Action; draft?: string };
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/;

// Only opaque IDs and operation kinds are retained, never form values.
async function record(key: string, write?: Pending | null) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open("screen-spec:notice-operations", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("pending");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => resolve(open.result);
  });
  try {
    return await new Promise<Pending | null>((resolve, reject) => {
      const tx = db.transaction("pending", write === undefined ? "readonly" : "readwrite");
      const store = tx.objectStore("pending");
      const request =
        write === undefined ? store.get(key) : write === null ? store.delete(key) : store.add(write, key);
      tx.onabort = () => reject(tx.error);
      tx.oncomplete = () => resolve(write === undefined ? (request.result ?? null) : write);
    });
  } finally {
    db.close();
  }
}

export function useNoticeOperation(target?: string) {
  const draft = target === undefined ? new URLSearchParams(location.search).get("draftId") : null;
  const key = "notice:" + JSON.stringify([new URL(".", location.href).pathname, target ?? null, draft]);
  const [pending, setPending] = useState<Pending | null | "loading" | "blocked">("loading");
  const [unknown, setUnknown] = useState(false);
  const channel = useRef<BroadcastChannel | null>(null);

  const exclusive = useCallback(
    async (action?: Action, send?: () => boolean | undefined, release?: string) => {
      try {
        await navigator.locks.request(key, async () => {
          const current = await record(key);
          if (
            (draft !== null && !uuid.test(draft)) ||
            (current &&
              (!uuid.test(current.id) ||
                (target === undefined
                  ? current.action !== "create" ||
                    !uuid.test(current.draft ?? "") ||
                    (draft !== null && draft !== current.draft)
                  : current.action !== "archive" && current.action !== "update")))
          )
            throw Error("不正な記録");
          if (release && current?.id === release) {
            await record(key, null);
            channel.current?.postMessage(null);
            setPending(null);
            return;
          }
          if (current || !action || !send) {
            setPending(current);
            return;
          }
          const operation = {
            id: crypto.randomUUID(),
            action,
            draft: target === undefined ? (draft ?? crypto.randomUUID()) : undefined,
          };
          await record(key, operation);
          // Only a definite local outcome can clear the reservation. A missing
          // response, including navigation during the request, stays pending.
          if (send() === true) await record(key, null);
          else setPending(operation);
          channel.current?.postMessage(null);
        });
      } catch {
        setPending("blocked");
      }
    },
    [draft, key, target],
  );
  useEffect(() => {
    const sync = () => void exclusive();
    const listener = new BroadcastChannel(key);
    channel.current = listener;
    listener.onmessage = sync;
    window.addEventListener("pageshow", sync);
    sync();
    return () => {
      listener.close();
      channel.current = null;
      window.removeEventListener("pageshow", sync);
    };
  }, [exclusive, key]);
  const controls =
    pending === "blocked" ? (
      <p role="alert">変更記録を確認できません。再送せず管理者にお問い合わせください。</p>
    ) : pending === "loading" ? null : pending ? (
      <div>
        <p role="alert" tabIndex={0}>
          {pending.action === "archive" ? "アーカイブの結果を確認してください" : "保存結果を確認してください"}
          。再送せず、管理者にお問い合わせください。
        </p>
        <details>
          <summary>模擬照会で結果を確認</summary>
          <p>
            未反映や照会失敗では確認待ちを続けます。今後も実行されないと確定した場合のみ、再入力できます。
          </p>
          <button type="button" onClick={() => void exclusive(undefined, undefined, pending.id)}>
            確定失敗を模擬して再入力する
          </button>
        </details>
        {pending.action === "create" && (
          <button
            type="button"
            onClick={() => location.assign("?screen=notification-edit&draftId=" + crypto.randomUUID())}
          >
            別の下書きを作成
          </button>
        )}
      </div>
    ) : (
      <label>
        模擬応答
        <select
          value={unknown ? "unknown" : "success"}
          onChange={(e) => setUnknown(e.target.value === "unknown")}
        >
          <option value="success">成功</option>
          <option value="unknown">結果不明</option>
        </select>
      </label>
    );
  const attempt = pending && typeof pending === "object" ? pending.id : "idle";
  function submit(action: Action, element: HTMLElement, send: () => boolean | undefined) {
    if (pending === null) void exclusive(action, () => !element.isConnected || send());
  }
  return { controls, unknown, blocked: pending !== null, submit, attempt };
}
