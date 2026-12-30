// Pending items are encrypted locally before this gate permits a shared write.
export function saveGate() {
  let timer,
    start,
    composing = false,
    ready = false;
  function pause() {
    clearTimeout(timer);
    ready = false;
  }
  function schedule() {
    pause();
    if (start && !composing)
      timer = setTimeout(() => {
        ready = true;
        start();
      }, 1200);
  }
  return {
    begin() {
      composing = true;
      pause();
    },
    end() {
      composing = false;
      schedule();
    },
    enqueue(run, immediate) {
      start = run;
      if (!immediate) return schedule();
      pause();
      ready = true;
      run();
    },
    take() {
      if (!ready || composing) return false;
      ready = false;
      start = undefined;
      return true;
    },
    cancel() {
      pause();
      start = undefined;
    },
  };
}

// API returns newest first. Never merge across workflow, revision or author boundaries.
export function historyGroups(log) {
  const groups = [];
  for (const item of log) {
    const group = groups.at(-1),
      prev = group?.at(-1);
    const gap = Date.parse(prev?.at) - Date.parse(item.at);
    if (
      prev &&
      item.row.st === 0 &&
      prev.row.st === 0 &&
      prev.user === item.user &&
      prev.row.id === item.row.id &&
      prev.row.v === item.row.v &&
      prev.row.rev === item.row.rev + 1 &&
      gap >= 0 &&
      gap <= 30000 &&
      Date.parse(group[0].at) - Date.parse(item.at) <= 120000
    )
      group.push(item);
    else groups.push([item]);
  }
  return groups;
}

// Pause shared writes on iOS even for plain input before any IME signal.
export function appleTouch(nav = globalThis.navigator) {
  return (
    /iPhone|iPad|iPod/.test(nav?.userAgent || "") || (nav?.platform === "MacIntel" && nav.maxTouchPoints > 1)
  );
}
export function observeComposition(root, gate, notify, hold = appleTouch()) {
  const active = new Set();
  let editing = null,
    paused = false;
  const shared = (el) => el?.matches?.("[data-shared-text]");
  function sync() {
    const reason = active.size ? "ime" : editing ? "edit" : "";
    if (reason) gate.begin();
    else if (paused) gate.end();
    paused = !!reason;
    notify(reason);
  }
  function event(e) {
    const el = e.target;
    if (!shared(el)) return;
    const ime = e.isComposing || ["insertCompositionText", "deleteCompositionText"].includes(e.inputType);
    if (e.type === "blur") {
      if (el === editing) editing = null;
      // A blur alone cannot resolve an outstanding conversion.
    } else if (
      e.type === "compositionend" ||
      (e.type === "input" && !e.isComposing && e.inputType === "insertFromComposition")
    ) {
      active.delete(el);
    } else {
      if (hold && e.type === "input" && root.activeElement === el) editing = el;
      if (ime || e.type === "compositionstart" || e.type === "compositionupdate") active.add(el);
    }
    sync();
  }
  const events = ["compositionstart", "compositionupdate", "beforeinput", "input", "compositionend", "blur"];
  for (const name of events) root.addEventListener(name, event, true);
  function detach() {
    for (const name of events) root.removeEventListener(name, event, true);
    gate.cancel();
  }
  // Only the user may release a conversion whose end event was lost.
  detach.finish = () => {
    if (shared(root.activeElement)) root.activeElement.blur();
    if (shared(root.activeElement)) return;
    if (active.size && !confirm("変換終了を確認できません。表示中の入力内容で確定しますか？")) return;
    active.clear();
    editing = null;
    sync();
  };
  return detach;
}
