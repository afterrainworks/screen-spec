import { useEffect, useState } from "react";

function read(key: string) {
  try {
    const value = localStorage.getItem(key);
    if (value === null || /^[a-f0-9-]{36}$/.test(value)) return value;
  } catch {
    // Storage is unavailable. Never interpret a read error as permission to send.
  }
  return "blocked";
}

// One simulated authority and fixture version per Viewer deployment.
// Only an opaque operation ID is shared. Form values stay in the editing tab.
export function useUserUpdate(id: string) {
  const key = "screen-spec:user-update:v1:" + location.pathname + ":" + id;
  const [pending, setPending] = useState(() => read(key));
  useEffect(() => {
    const sync = () => setPending(read(key));
    sync();
    window.addEventListener("storage", sync);
    window.addEventListener("pageshow", sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener("pageshow", sync);
    };
  }, [key]);

  async function exclusive(action: () => void) {
    try {
      await navigator.locks.request(key, { ifAvailable: true }, (lock) => {
        if (lock) action();
        setPending(read(key));
      });
    } catch {
      setPending("blocked");
    }
  }
  function submit(form: HTMLFormElement, send: () => boolean) {
    void exclusive(() => {
      if (!form.isConnected || read(key) !== null) return;
      const token = crypto.randomUUID();
      localStorage.setItem(key, token);
      if (read(key) !== token) throw Error("更新記録を確認できません");
      if (!send() && read(key) === token) localStorage.removeItem(key);
    });
  }
  function confirmFailure() {
    void exclusive(() => {
      if (pending && pending !== "blocked" && read(key) === pending) localStorage.removeItem(key);
    });
  }
  return { pending, submit, confirmFailure };
}
