import React, { useState, useRef, useEffect } from "react";
import { reconcile, unpack, plan, choices, acceptGroup, refsOf } from "./import.mjs";
import { store, source } from "./pictures.mjs";
import { X } from "lucide-react";
export default function Bulk({ doc: d, apply, close }) {
  const ref = useRef(null),
    file = useRef(null),
    [bundle, set] = useState(null),
    [busy, B] = useState(""),
    [error, E] = useState(""),
    [pos, P] = useState(0),
    [only, Q] = useState(true),
    [agree, C] = useState(false);
  useEffect(() => {
    ref.current.showModal();
    return () => ref.current?.close();
  }, []);
  async function load(f) {
    if (!f) return;
    B("画像を照合中…");
    E("");
    try {
      if (f.size > 40 * 1024 * 1024) throw Error("ファイルは40MBまでです");
      const text = await f.text();
      const pages = await unpack(text, d);
      for (const p of pages) {
        const img = new Image();
        img.src = "data:image/png;base64," + p.png;
        await img.decode();
        if (img.naturalWidth !== p.w || img.naturalHeight !== p.h)
          throw Error("画像サイズが一致しません");
      }
      const rows = reconcile(pages, d);
      set({ pages, rows, demo: f === "demo" });
      P(0);
      Q(rows.some((x) => x.reason));
      C(false);
    } catch (e) {
      E(
        e instanceof SyntaxError
          ? "JSONを読み込めません。専用の書き出しファイルを指定してください。"
          : e.message || "画像を読み込めません",
      );
    } finally {
      B("");
    }
  }
  const rows = bundle?.rows || [],
    state = plan(rows, d),
    list = only ? rows.filter((a) => a.reason) : rows,
    a = list[pos],
    p = bundle?.pages[a?.index],
    original = rows.filter((x) => !x.reason),
    byId = original.filter((x) => x.id).length,
    reused = rows.filter((x) => x.reused).length,
    ranges = choices(rows, d, a);
  const [copied, copy] = useState(false);
  async function copyNames() {
    try {
      await navigator.clipboard.writeText([...new Set(d.fields.map((f) => f[1]))].join("\n"));
      copy(true);
    } catch {
      E("クリップボードを利用できません。項目名を1行1件で指定してください。");
    }
  }
  function group(first) {
    if (!first) return;
    const next = acceptGroup(rows, d, a, first);
    C(false);
    set({ ...bundle, rows: next });
    const i = next.filter((x) => !only || x.reason).findIndex((x) => !x.chosen);
    if (i >= 0) P(i);
  }
  const viewport = useRef(null);
  useEffect(() => {
    const box = viewport.current;
    if (!box || !a) return;
    box.scrollLeft = ((a.rect[0] + a.rect[2] / 2) * box.scrollWidth) / p.w - box.clientWidth / 2;
    box.scrollTop = Math.max(
      0,
      ((a.rect[1] + a.rect[3] / 2) * box.scrollWidth) / p.w - box.clientHeight / 2,
    );
  }, [a?.node, p?.w]);
  function assign(id) {
    C(false);
    const next = rows.map((r) => (r === a ? { ...r, chosen: id } : r));
    set({ ...bundle, rows: next });
    if (id) {
      const i = next.filter((x) => !only || x.reason).findIndex((x) => !x.chosen);
      if (i >= 0) P(i);
    }
  }
  async function commit() {
    if (!state.ready || !agree || busy) return;
    B("画像を保存中…");
    E("");
    try {
      const pages = [];
      for (const [i, page] of bundle.pages.entries()) {
        const url = "data:image/png;base64," + page.png;
        let key = d.pages?.[i]?.key;
        if (!key || key.startsWith("customer-") || (await source(key).catch(() => null)) !== url) {
          key = crypto.randomUUID();
          await store(key, url);
        }
        pages.push({
          key,
          w: page.w,
          refs: refsOf(rows, i),
          nodes: Object.fromEntries(
            rows.filter((x) => x.index === i).map((x) => [x.chosen, x.node]),
          ),
          h: page.h,
          boxes: Object.fromEntries(
            rows.filter((x) => x.index === i).map((x) => [x.chosen, x.rect]),
          ),
        });
      }
      if (!apply({ pages, names: Object.fromEntries(d.fields.map(([id, name]) => [id, name])) }))
        throw Error("作業版を更新できません。保存状態を確認してください");
    } catch (e) {
      E(e.message || "保存に失敗しました");
    } finally {
      B("");
    }
  }
  return (
    <dialog
      ref={ref}
      className="bulk"
      aria-label="画像と項目の一括取込"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div className="bulkTitle">
        <h2>画像と項目の一括取込</h2>
        <button aria-label="閉じる" disabled={!!busy} onClick={close}>
          <X />
        </button>
      </div>
      {!bundle ? (
        <>
          <p>
            {d.id}　{d.title}　·　{d.fields.length} 項目
          </p>
          <p>
            項目名をコピーし、Figma用プラグインに貼り付けて書き出します。レイヤー名の変更は不要です。
          </p>
          <button disabled={!!busy || !d.fields.length} onClick={copyNames}>
            {copied ? "項目名をコピーしました" : "項目名をコピー"}
          </button>
          <input
            type="file"
            hidden
            ref={file}
            accept=".json"
            onChange={(e) => {
              load(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <div className="bulkActions">
            <button
              className="primary"
              disabled={!!busy || !d.fields.length}
              onClick={() => file.current.click()}
            >
              JSONを選択
            </button>
          </div>
          {!d.fields.length && <p>先に項目を定義してください。</p>}
          <p>
            <a href="./Screen-Spec-Figma.zip" download>
              Figma用プラグインと手順を取得
            </a>
          </p>
        </>
      ) : (
        <>
          <p>
            {bundle.demo ? "検証用データ　·　" : ""}
            {d.id}　{bundle.pages.length}画像　／　前回対応 {reused}　候補{" "}
            {original.length - reused}
          </p>
          <div className="bulkStats" aria-live="polite">
            確認待ち {state.unresolved.length} 件　·　項目の未対応 {state.missing.length} 件
          </div>
          {!!state.missing.length && (
            <small>
              未対応　
              {state.missing
                .slice(0, 3)
                .map((x) => x[0] + " " + x[1])
                .join("、")}
              {state.missing.length > 3 ? " ほか" : ""}
            </small>
          )}
          {rows.length !== d.fields.length && (
            <p role="alert">
              画像の枠が{rows.length}件、定義が{d.fields.length}
              件です。追加・削除を確認して再度書き出してください。
            </p>
          )}
          {a && (
            <>
              <div className="bulkActions">
                <select aria-label="確認する枠" value={pos} onChange={(e) => P(+e.target.value)}>
                  {list.map((x, i) => (
                    <option key={x.node} value={i}>
                      {x.index + 1}枚目　{x.id || "IDなし"} {x.name}　{x.reason || "一致"}
                      {x.chosen ? " ✓" : ""}
                    </option>
                  ))}
                </select>
                {rows.some((r) => r.reason) && (
                  <button
                    disabled={!!busy}
                    onClick={() => {
                      Q(!only);
                      P(0);
                    }}
                  >
                    {only ? "全件" : "要確認のみ"}
                  </button>
                )}
              </div>
              {ranges.length > 0 && a.reason && (
                <label className="groupOffer">
                  同じ組の{ranges[0].count}項目をまとめて指定
                  <select
                    value=""
                    aria-label="組の対応範囲"
                    disabled={!!busy}
                    onChange={(e) => group(e.target.value)}
                  >
                    <option value="">画像を確認して範囲を選択</option>
                    {ranges.map((r) => (
                      <option key={r.first} value={r.first}>
                        {r.first} 〜 {r.last}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div ref={viewport} className="photoViewport">
                <div className="photo" style={{ aspectRatio: p.w + "/" + p.h }}>
                  <img alt={"取込画像 " + (a.index + 1)} src={"data:image/png;base64," + p.png} />
                  <i
                    style={{
                      left: (a.rect[0] * 100) / p.w + "%",
                      top: (a.rect[1] * 100) / p.h + "%",
                      width: (a.rect[2] * 100) / p.w + "%",
                      height: (a.rect[3] * 100) / p.h + "%",
                    }}
                  />
                </div>
              </div>
              <label>
                {a.reason || "一致"}　{a.name} の対応先
                <select
                  aria-label="対応先の項目"
                  value={a.chosen}
                  disabled={!!busy}
                  onChange={(e) => assign(e.target.value)}
                >
                  <option value="">未確定</option>
                  {d.fields
                    .filter(([id]) => id === a.chosen || !state.used.has(id))
                    .map(([id, name]) => (
                      <option key={id} value={id}>
                        {id}　{name}
                      </option>
                    ))}
                </select>
              </label>
            </>
          )}
          <label className="ack">
            <input
              type="checkbox"
              disabled={!state.ready || !!busy}
              checked={agree}
              onChange={(e) => C(e.target.checked)}
            />
            作業版の画像と枠をすべて置き換える（承認版は保持）
          </label>
          <div className="bulkActions">
            <button disabled={!!busy} onClick={close}>
              キャンセル
            </button>
            <button
              disabled={!state.ready || !agree || !!busy}
              className="primary"
              onClick={commit}
            >
              作業版に反映
            </button>
          </div>
        </>
      )}
      {busy && <p aria-live="polite">{busy}</p>}
      {error && <p role="alert">{error}</p>}
    </dialog>
  );
}
