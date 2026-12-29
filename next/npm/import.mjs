const norm = (s) => s.normalize("NFKC").trim().replace(/\s+/g, " ");
const valid = (ok, msg) => {
  if (!ok) throw Error(msg);
};
export async function unpack(raw, d) {
  valid(raw.length <= 40 * 1024 * 1024, "40MBまでです");
  const { payload, digest } = JSON.parse(raw);
  valid(typeof payload === "string", "書き出し形式が違います");
  const actual = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(payload))),
    (x) => x.toString(16).padStart(2, "0"),
  ).join("");
  valid(digest === actual, "画像・座標データの整合性エラー。再度書き出してください");
  const doc = JSON.parse(payload);
  valid(doc.format === "screen-spec/1" && doc.screen === d.id, "対象画面ID・形式が一致しません");
  valid(
    Array.isArray(doc.pages) && doc.pages.length > 0 && doc.pages.length <= 64,
    "画像は1〜64枚です",
  );
  const nodes = new Set(),
    frames = new Set();
  let total = 0;
  for (const p of doc.pages) {
    valid(
      typeof p.frame === "string" &&
        !frames.has(p.frame) &&
        Array.isArray(p.items) &&
        p.items.length > 0,
      "画像重複または項目なし",
    );
    frames.add(p.frame);
    if (p.source !== undefined)
      valid(
        typeof p.source === "string" && p.source.length > 0 && p.source.length <= 200,
        "ファイル識別情報が不正です",
      );
    valid(
      typeof p.png === "string" && /^iVBORw0KGgo[A-Za-z0-9+/]+=*$/.test(p.png),
      "PNG形式が不正です",
    );
    const bin = atob(p.png.slice(0, 32)),
      v = new DataView(Uint8Array.from(bin, (c) => c.charCodeAt(0)).buffer);
    const w = v.getUint32(16),
      h = v.getUint32(20);
    total += w * h;
    valid(
      [p.w, p.h].every(Number.isFinite) &&
        Math.abs(w - p.w) < 1 &&
        Math.abs(h - p.h) < 1 &&
        w >= 32 &&
        h >= 32 &&
        w * h <= 24000000 &&
        total <= 80000000,
      "画像と座標の寸法不一致または総画素数超過",
    );
    const rects = new Set();
    for (const a of p.items) {
      valid(
        typeof a.node === "string" && !nodes.has(a.node) && nodes.size < 4000,
        "ノードの重複または上限超過",
      );
      nodes.add(a.node);
      if (p.source)
        valid(
          typeof a.parent === "string" &&
            a.parent.length > 0 &&
            a.parent.length < 250 &&
            ["text", "group"].includes(a.kind),
          "領域の識別情報が不正です",
        );
      valid(
        typeof a.name === "string" &&
          norm(a.name) &&
          a.name.length < 240 &&
          typeof a.id === "string" &&
          /^(F\d{3,})?$/.test(a.id),
        "項目名またはIDが不正です",
      );
      valid(
        Array.isArray(a.rect) && a.rect.length === 4 && a.rect.every(Number.isFinite),
        "座標が不正です",
      );
      const [x, y, r, b] = a.rect;
      valid(
        x >= 0 && y >= 0 && r >= 8 && b >= 8 && x + r <= p.w + 0.001 && y + b <= p.h + 0.001,
        "画像範囲外または小さすぎる枠があります",
      );
      const left = Math.round((x * w) / p.w),
        top = Math.round((y * h) / p.h);
      a.rect = [
        left,
        top,
        Math.round(((x + r) * w) / p.w) - left,
        Math.round(((y + b) * h) / p.h) - top,
      ];
      valid(!rects.has(a.rect.join()), "同じ位置に複数の枠があります");
      rects.add(a.rect.join());
    }
    p.w = w;
    p.h = h;
  }
  return doc.pages;
}
export function match(pages, d) {
  const labels = new Map(d.fields.map(([id, n]) => [id, norm(n)])),
    rows = pages.flatMap((p, i) =>
      p.items.map((a) => ({ ...a, index: i, chosen: "", name: norm(a.name) })),
    );
  const freq = (list) => {
    const m = new Map();
    for (const x of list) m.set(x, (m.get(x) || 0) + 1);
    return m;
  };
  const ids = freq(rows.map((a) => a.id)),
    names = freq(rows.map((a) => a.name)),
    defs = freq(labels.values());
  const unique = new Map([...labels].map(([k, v]) => [v, k]));
  for (const a of rows) {
    if (a.id) {
      if (ids.get(a.id) > 1) a.reason = "ID重複";
      else if (!labels.has(a.id)) a.reason = "未登録ID";
      else if (labels.get(a.id) !== a.name) a.reason = "名称相違";
      else a.chosen = a.id;
    } else {
      const id = unique.get(a.name);
      if (!id) a.reason = "名称不一致";
      else if (names.get(a.name) !== 1 || defs.get(a.name) !== 1 || ids.has(id))
        a.reason = "同名・競合";
      else a.chosen = id;
    }
  }
  const prior = new Map(
    (d.pages || []).flatMap((p) =>
      Object.entries(p.nodes || {})
        .filter(([id]) => p.boxes[id])
        .map(([id, node]) => [node, id]),
    ),
  );
  for (const r of rows) {
    const prev = prior.get(r.node);
    if (prev && r.chosen && r.chosen !== prev) {
      r.reason = "前回の対応 " + prev + " と相違";
      r.chosen = "";
    }
  }
  return rows;
}
export function plan(rows, d) {
  const used = new Set(rows.map((r) => r.chosen).filter(Boolean));
  const missing = d.fields.filter(([id]) => !used.has(id));
  const unresolved = rows.filter((r) => !r.chosen);
  const bad =
    used.size !== rows.length - unresolved.length ||
    [...used].some((id) => !d.fields.some((f) => f[0] === id));
  return { used, missing, unresolved, ready: !bad && !missing.length && !unresolved.length };
}

const groupOf = (a, p) => JSON.stringify([p.source, p.frame, a.parent || p.frame]);
export function reconcile(pages, d) {
  const rows = match(pages, d),
    saved = new Map();
  for (const p of d.pages || [])
    for (const [id, node] of Object.entries(p.nodes || {})) {
      if (p.boxes[id] && p.refs?.[id]) saved.set(node, { id, ...p.refs[id], rect: p.boxes[id] });
    }
  const oldIds = new Set([...saved.values()].map((x) => x.id));
  const labels = new Map(d.fields.map(([id, name]) => [id, norm(name)]));
  const used = new Set();
  for (const a of rows) {
    const p = pages[a.index],
      prev = saved.get(a.node);
    if (!p.source) continue;
    a.group = groupOf(a, p);
    a.reason = a.reason || "";
    if (a.kind === "text") {
      a.chosen = "";
      a.reason = "文字領域のみ";
      continue;
    }
    if (prev) {
      if (
        prev.group !== a.group ||
        prev.name !== a.name ||
        labels.get(prev.id) !== a.name ||
        used.has(prev.id) ||
        (a.id && a.id !== prev.id)
      ) {
        a.chosen = "";
        a.reason = "前回の所属・名称と相違";
      } else if (prev.rect.join() !== a.rect.join()) {
        a.chosen = "";
        a.reason = "位置変更（前回 " + prev.id + "）";
      } else {
        a.chosen = prev.id;
        a.reason = "";
        a.reused = true;
        used.add(prev.id);
      }
    } else if (saved.size && (!a.chosen || oldIds.has(a.chosen))) {
      a.chosen = "";
      a.reason = "新規・複製";
    }
  }
  return rows;
}
export function choices(rows, d, current) {
  if (!current?.group) return [];
  const members = rows.filter((r) => r.group === current.group);
  const names = new Set(members.map((x) => x.name));
  if (names.size !== members.length || members.length < 2 || members.some((x) => x.kind === "text"))
    return [];
  const occupied = new Set(rows.filter((r) => r.group !== current.group).map((r) => r.chosen));
  const out = [];
  for (let i = 0; i <= d.fields.length - members.length; i++) {
    const part = d.fields.slice(i, i + members.length);
    if (part.some(([id, name]) => occupied.has(id) || !names.has(norm(name)))) continue;
    const dict = new Map(part.map(([id, name]) => [norm(name), id]));
    if (
      dict.size !== members.length ||
      members.some((x) => x.chosen && x.chosen !== dict.get(x.name))
    )
      continue;
    out.push({ first: part[0][0], last: part.at(-1)[0], dict, count: part.length });
    i += members.length - 1;
  }
  return out;
}
export function acceptGroup(rows, d, current, first) {
  const option = choices(rows, d, current).find((x) => x.first === first);
  if (!option) throw Error("組の範囲を再確認してください");
  return rows.map((r) =>
    r.group === current.group ? { ...r, chosen: option.dict.get(r.name) } : r,
  );
}
export function refsOf(rows, i) {
  return Object.fromEntries(
    rows
      .filter((a) => a.index === i && a.group)
      .map((a) => [a.chosen, { group: a.group, name: a.name }]),
  );
}
