import React, { useState, useRef } from "react";
import { bind, inspect, locked, parse, search, suggest } from "./contract.mjs";

export default function Contract({ d, patch, edit }) {
  const [expanded, setExpanded] = useState(false),
    [api, setApi] = useState(null),
    [route, selectRoute] = useState(""),
    [side, setSide] = useState("取得"),
    [id, setId] = useState(""),
    [q, query] = useState(""),
    [error, report] = useState("");
  const file = useRef(null),
    pending = useRef(0);
  const links = d.contract?.links || [],
    rows = d.fields;
  const field = rows.find((x) => x[0] === id) || rows[0];
  const different = api && links.some((x) => x.title !== api.title);
  const changes = inspect(links, api, rows);
  const candidates = expanded && api && field && route ? search(api, q, field, side, route) : [];
  const pairs = expanded && api ? suggest(rows, api, links, side, route) : [];
  const matching = links.find((x) => x.id === field?.[0] && x.side === side);
  const routes = api ? [...new Set(api.list.map((x) => x.route))] : [];
  async function load(e) {
    const f = e.target.files?.[0];
    if (!f) return;
    const n = ++pending.current;
    e.target.value = "";
    setApi(null);
    report("");
    query("");
    try {
      if (f.size > 5 * 1024 * 1024) throw Error("5MB以下のJSONを選択してください");
      const obj = parse(JSON.parse(await f.text()));
      if (n !== pending.current) return;
      setApi(obj);
      selectRoute(obj.list[0].route);
    } catch (err) {
      if (n === pending.current)
        report(err instanceof SyntaxError ? "JSONを解析できません" : String(err.message).slice(0, 150));
    }
  }
  function save(next) {
    if (!edit) return;
    report("");
    patch({ contract: { title: next[0]?.title || "", links: next } });
  }
  function apply(selected) {
    try {
      save(bind(links, selected, api));
    } catch (err) {
      report(err.message);
    }
  }
  const compact = { display: "grid", gap: 12, minWidth: 0 };
  const control = { width: "100%", minHeight: 44, maxWidth: "100%", fontSize: 16 };
  if (!edit && !links.length) return null;
  return (
    <section style={{ gridColumn: "1 / -1", minWidth: 0, overflowWrap: "anywhere", paddingBlock: 12 }}>
      <details onToggle={(e) => setExpanded(e.currentTarget.open)}>
        <summary style={{ lineHeight: "44px", cursor: "pointer", fontWeight: 600 }}>
          API対応　
          <small>
            {links.length}件
            {changes.some(Boolean) ? " ・ 要確認 " + changes.filter(Boolean).length + "件" : ""}
          </small>
        </summary>
        <div style={{ ...compact, paddingBlock: 12 }}>
          <small>
            Swagger 2.0・OpenAPI 3.0／3.1
            のJSONを端末で照合します。仕様書本体は保存しません。項目表の取得元・送信先は書き換えません。
          </small>
          <input hidden ref={file} type="file" accept=".json,application/json" onChange={load} />
          <div>
            <button onClick={() => file.current.click()}>
              {links.length ? "JSONで変更を確認" : "API定義を選択"}
            </button>
          </div>
          {error && <div role="alert">{error}</div>}
          {api && (
            <small role="status">
              {api.title} v{api.version} ・ {api.list.length}候補 ・ 既存の対応で要確認{" "}
              {changes.filter(Boolean).length}件
            </small>
          )}
          {api?.warnings.length > 0 && (
            <div role="alert">{api.warnings.join("・")}。一括設定は利用できません。</div>
          )}
          {different && <div role="alert">保存済みのAPI名と異なります。元の定義を選択してください。</div>}
          {api &&
            edit &&
            !different &&
            (field ? (
              <div style={compact}>
                <label>
                  操作
                  <select
                    style={control}
                    value={route}
                    onChange={(e) => {
                      selectRoute(e.target.value);
                      query("");
                    }}
                  >
                    {routes.map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </label>
                <div style={{ ...compact, gridTemplateColumns: "minmax(0,1fr) 96px" }}>
                  <label>
                    画面項目
                    <select
                      style={control}
                      value={field[0]}
                      onChange={(e) => {
                        setId(e.target.value);
                        query("");
                      }}
                    >
                      {rows.map(([key, name]) => (
                        <option value={key} key={key}>
                          {key} {name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    方向
                    <select
                      style={control}
                      value={side}
                      onChange={(e) => {
                        setSide(e.target.value);
                        query("");
                      }}
                    >
                      <option>取得</option>
                      <option>送信</option>
                    </select>
                  </label>
                </div>
                {locked(field, side) ? (
                  <small>表示専用の項目です。項目表で送信先を確認してください。</small>
                ) : (
                  <>
                    <label>
                      候補の絞り込み
                      <input
                        type="search"
                        placeholder="名前・パス・型"
                        value={q}
                        onChange={(e) => query(e.target.value)}
                      />
                    </label>
                    <label>
                      API項目
                      <select
                        aria-label="API項目"
                        style={control}
                        value=""
                        onChange={(e) => {
                          const item = api.index.get(e.target.value);
                          if (!item) return;
                          if (
                            matching &&
                            !confirm(field[0] + " の" + side + "を " + item.field + " に更新しますか？")
                          )
                            return;
                          apply([{ row: field, item }]);
                        }}
                      >
                        <option value="" disabled>
                          {candidates.length}件から選択して設定
                        </option>
                        {candidates.slice(0, 100).map((x) => (
                          <option key={x.key} value={x.key}>
                            {x.field} ・ {x.description} {x.type} {x.status} {x.loc}
                          </option>
                        ))}
                      </select>
                    </label>
                    {candidates.length > 100 && <small>上位100件を表示。検索で絞り込んでください。</small>}
                  </>
                )}
                {pairs.length > 0 && (
                  <details>
                    <summary style={{ lineHeight: "44px", cursor: "pointer" }}>
                      一意に一致した{pairs.length}件を確認
                    </summary>
                    <div style={{ maxHeight: 240, overflow: "auto", marginBottom: 12 }}>
                      {pairs.map(({ row, item }) => (
                        <div key={row[0]}>
                          {row[0]} {row[1]} → {item.field}
                        </div>
                      ))}
                    </div>
                    <button onClick={() => apply(pairs)}>未設定の{side}を一括設定</button>
                  </details>
                )}
              </div>
            ) : (
              <small>項目タブから画面項目を追加してください。</small>
            ))}
          {expanded && links.length > 0 && (
            <div style={{ maxHeight: 420, overflow: "auto" }}>
              {links
                .map((l, i) => ({ l, i }))
                .sort((a, b) => Number(Boolean(changes[b.i])) - Number(Boolean(changes[a.i])))
                .map(({ l, i }) => (
                  <div
                    key={l.id + l.side}
                    style={{
                      display: "flex",
                      gap: 12,
                      alignItems: "center",
                      borderTop: "1px solid var(--line)",
                      paddingBlock: 12,
                    }}
                  >
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <strong>
                        {l.id} {l.name} ・ {l.side}
                      </strong>
                      <div>
                        {l.route} {l.status} {l.field}
                      </div>
                      <small>
                        {l.title} v{l.version} ・ {l.loc} ・ {l.type} {l.format}{" "}
                        {l.required ? "必須" : "任意"}
                      </small>
                      {changes[i] && <div style={{ color: "var(--accent)" }}>要確認 ・ {changes[i]}</div>}
                    </div>
                    {edit && (
                      <button
                        aria-label={l.id + " " + l.side + "の対応を解除"}
                        onClick={() => save(links.filter((x) => x !== l))}
                      >
                        解除
                      </button>
                    )}
                  </div>
                ))}
            </div>
          )}
        </div>
      </details>
    </section>
  );
}
