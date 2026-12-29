import Design from "./Design";
import Bulk from "./Bulk";
import React, { useState, useRef, useEffect } from "react";
import { source, store } from "./pictures.mjs";
import { ChevronLeft, ChevronRight, Settings2 } from "lucide-react";
export default function Picture({ doc: d, selected, edit, patch, onPick, rev }) {
  const [actions, setActions] = useState(false);
  const [bulk, showBulk] = useState(false);
  const pages = d.pages || [],
    find = (id) => pages.findIndex((p) => p.boxes[id]);
  const [page, P] = useState(Math.max(0, find(selected))),
    [mode, M] = useState(false),
    [field, F] = useState(selected || d.fields[0]?.[0] || ""),
    [pic, A] = useState(null),
    [error, E] = useState(""),
    [busy, B] = useState(false),
    [drag, R] = useState(null);
  const input = useRef(null),
    action = useRef(""),
    start = useRef(null),
    p = pages[page],
    labels = Object.fromEntries(d.fields),
    mapped = Object.assign({}, ...pages.map((x) => x.boxes)),
    todo = d.fields.filter(([id, name]) => !mapped[id] || d.names?.[id] !== name);
  const editing = edit && mode;
  useEffect(() => {
    let active = true;
    A(null);
    if (p)
      source(p.key)
        .then((url) => {
          if (active) A({ key: p.key, url });
        })
        .catch(() => {
          if (active) E("保存した画像が見つかりません");
        });
    return () => {
      active = false;
    };
  }, [p?.key]);
  useEffect(() => {
    if (pic && selected && !mode) {
      const b = document.getElementById("spot-" + selected);
      b?.focus({ preventScroll: true });
      b?.scrollIntoView({ block: "nearest" });
    }
  }, [pic, mode, selected]);
  function update(next, names = d.names) {
    patch({ pages: next, names });
  }
  function replace(delta) {
    update(pages.map((q, i) => (i === page ? { ...q, ...delta } : q)));
  }
  async function upload(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    B(true);
    E("");
    try {
      if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 16000000)
        throw Error();
      const img = await createImageBitmap(file),
        w = img.width,
        h = img.height;
      if (w * h > 24000000 || w < 32 || h < 32) throw Error();
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      c.getContext("2d").drawImage(img, 0, 0);
      img.close();
      const key = crypto.randomUUID(),
        url = c.toDataURL("image/png");
      if (!url.startsWith("data:image/png")) throw Error();
      await store(key, url);
      if (action.current === "add") {
        update([...pages, { key, w, h, boxes: {} }]);
        P(pages.length);
        F(todo[0]?.[0] || field);
      } else {
        const same = p.w === w && p.h === h;
        replace({
          key,
          w,
          h,
          boxes: same ? p.boxes : {},
          refs: {},
          nodes: {},
          check: same && !!Object.keys(p.boxes).length,
        });
      }
      M(true);
    } catch {
      E(
        "画像を保存できません。PNG・JPEG・WebP（16MB・2400万画素まで）と端末の空き容量を確認してください。",
      );
    } finally {
      B(false);
    }
  }
  function choose(a) {
    action.current = a;
    input.current.click();
  }
  function point(e) {
    const r = e.currentTarget.getBoundingClientRect();
    return [
      Math.max(0, Math.min(p.w, Math.round(((e.clientX - r.left) * p.w) / r.width))),
      Math.max(0, Math.min(p.h, Math.round(((e.clientY - r.top) * p.h) / r.height))),
    ];
  }
  function box(e) {
    const [x, y] = point(e),
      [a, b] = start.current;
    return [Math.min(a, x), Math.min(b, y), Math.abs(x - a), Math.abs(y - b)];
  }
  function finish(e) {
    if (!start.current) return;
    const rect = box(e);
    start.current = null;
    R(null);
    if (rect[2] < 8 || rect[3] < 8) {
      E("対角までドラッグして枠を指定してください。");
      return;
    }
    const next = pages.map((q, i) => {
      const boxes = { ...q.boxes };
      delete boxes[field];
      if (i === page) boxes[field] = rect;
      const refs = { ...q.refs };
      delete refs[field];
      return { ...q, boxes, refs };
    });
    update(next, { ...d.names, [field]: labels[field] });
    F(todo.find(([id]) => id !== field)?.[0] || field);
    E("");
  }
  function pos([x, y, w, h]) {
    return {
      left: (x / p.w) * 100 + "%",
      top: (y / p.h) * 100 + "%",
      width: (w / p.w) * 100 + "%",
      height: (h / p.h) * 100 + "%",
    };
  }
  return (
    <section className="design pictureCard">
      {edit && bulk && (
        <Bulk
          doc={d}
          close={() => showBulk(false)}
          apply={(delta) => {
            if (!patch(delta)) return false;
            showBulk(false);
            M(false);
            P(0);
            E("");
            return true;
          }}
        />
      )}
      <div className="pictureTitle">
        <div>
          <h2>画面デザイン</h2>
          <small>
            v{rev} ·{" "}
            {p
              ? "対応済 " + (d.fields.length - todo.length) + " / " + d.fields.length
              : "配置例（画像未登録）"}
          </small>
        </div>
        {edit && p && (
          <button
            disabled={busy}
            onClick={() => {
              setActions(false);
              M(!mode);
            }}
          >
            {!mode && <Settings2 />}
            {mode ? "完了" : "枠を編集"}
          </button>
        )}
      </div>
      {edit && (
        <input
          hidden
          type="file"
          accept="image/png,image/jpeg,image/webp"
          ref={input}
          onChange={upload}
        />
      )}
      {error && <p role="alert">{error}</p>}
      {p && selected && find(selected) < 0 && <p>{selected} の枠は未設定です。</p>}
      {!p && (
        <>
          {edit && (
            <div className="pair184">
              <button disabled={busy} onClick={() => choose("add")}>
                画像を登録
              </button>
              <button disabled={busy} onClick={() => showBulk(true)}>
                一括取込
              </button>
            </div>
          )}
          <Design doc={d} selected={selected} onPick={onPick} />
        </>
      )}
      {editing && p && (
        <div className="mapping">
          <select aria-label="枠の項目" value={field} onChange={(e) => F(e.target.value)}>
            {d.fields.map(([id, name]) => (
              <option key={id} value={id}>
                {id} {name}　{mapped[id] ? "画像 " + (find(id) + 1) : "未設定"}
              </option>
            ))}
          </select>
          <button disabled={busy} onClick={() => showBulk(true)}>
            一括取込
          </button>
          <button aria-expanded={actions} disabled={busy} onClick={() => setActions(!actions)}>
            画像操作 {actions ? "−" : "＋"}
          </button>
          {actions && (
            <div className="mediaActions">
              <button disabled={busy} onClick={() => choose("add")}>
                画像追加
              </button>
              <button disabled={busy} onClick={() => choose("replace")}>
                差替
              </button>
              <button
                disabled={busy}
                onClick={() => {
                  if (confirm("この画像と枠を作業版から削除しますか？")) {
                    update(pages.filter((_, i) => i !== page));
                    P(Math.max(0, page - 1));
                    M(pages.length > 1);
                  }
                }}
              >
                画像削除
              </button>
            </div>
          )}
          <small>
            {actions
              ? "同寸の差替は枠の再確認、異寸は再指定が必要です。"
              : "画像をドラッグして選択項目の枠を指定"}
          </small>
        </div>
      )}
      {p && (
        <>
          {p.check && (
            <p className="warning">
              差替後の全枠を確認してください。
              {editing && pic?.key === p.key && (
                <button onClick={() => replace({ check: false })}>
                  この画像の枠を確認済みにする
                </button>
              )}
            </p>
          )}
          {pic?.key === p.key && (
            <div className="photoViewport">
              <div
                className={"photo " + (editing ? "draw" : "")}
                onPointerDown={(e) => {
                  if (!editing || !field || !e.isPrimary || busy) return;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  start.current = point(e);
                }}
                onPointerMove={(e) => {
                  if (start.current && e.isPrimary) R(box(e));
                }}
                onPointerUp={(e) => {
                  if (e.isPrimary) finish(e);
                }}
                onPointerCancel={() => {
                  start.current = null;
                  R(null);
                }}
              >
                <img
                  draggable="false"
                  src={pic.url}
                  alt={d.title + " 画像 " + (page + 1)}
                  onError={() => E("画像が見つかりません")}
                />
                {Object.entries(p.boxes).map(([id, b]) => (
                  <button
                    key={id}
                    disabled={editing}
                    className={id === (editing ? field : selected) ? "hot" : ""}
                    id={"spot-" + id}
                    style={pos(b)}
                    aria-label={id + " " + labels[id] + " の項目定義へ"}
                    onClick={() => onPick(id)}
                  >
                    <span>{id}</span>
                  </button>
                ))}
                {drag && <i style={pos(drag)} />}
              </div>
            </div>
          )}
          <div className="paging">
            <small className="pageNote">
              {editing ? field + " " + (labels[field] || "") : "枠から項目定義へ"}
            </small>
            <button aria-label="前の画像" disabled={!page || busy} onClick={() => P(page - 1)}>
              <ChevronLeft />
            </button>
            <select aria-label="画像番号" value={page} onChange={(e) => P(+e.target.value)}>
              {pages.map((q, i) => (
                <option key={i} value={i}>
                  {i + 1} / {pages.length}
                </option>
              ))}
            </select>
            <button
              aria-label="次の画像"
              disabled={page === pages.length - 1 || busy}
              onClick={() => P(page + 1)}
            >
              <ChevronRight />
            </button>
          </div>
        </>
      )}
    </section>
  );
}
