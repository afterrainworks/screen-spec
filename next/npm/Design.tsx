import React, { useEffect, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  UserRound,
  Monitor,
  ShoppingBag,
  Search,
} from "lucide-react";
import { sample } from "./example.mjs";
export default function Design({ doc, selected, onPick }) {
  const count = doc.fields.length,
    size = 8;
  const [page, setPage] = useState(() =>
    Math.max(0, Math.floor(doc.fields.findIndex((x) => x[0] === selected) / size)),
  );
  const rows = doc.fields.slice(page * size, (page + 1) * size),
    list = doc.t === 1,
    search = doc.t === 0;
  useEffect(() => {
    if (selected) {
      const el = document.getElementById("spot-" + selected);
      el?.focus({ preventScroll: true });
      el?.scrollIntoView({ block: "nearest" });
    }
  }, [selected]);
  return (
    <>
      {!count ? (
        <p>項目を追加すると配置例を確認できます。</p>
      ) : (
        <>
          <div className="canvas">
            <div className="miniHead">
              <span className="miniBrand">
                <ShoppingBag />
                配置例
              </span>
              <span></span>
            </div>
            <div className="mockBody">
              <div className="miniTitle">{doc.title || "名称未入力"}</div>
              <div className="panel">
                <div className="miniGroup">
                  {list
                    ? "検索結果"
                    : search
                      ? "検索条件"
                      : doc.id === "S005" && page === 0
                        ? "基本情報・住所"
                        : "登録内容"}
                </div>
                <div className={list ? "mockList" : "mockGrid"}>
                  {rows.map(([id, name, , rule]) => {
                    const value = search
                      ? ""
                      : (sample[name] ??
                        (name.endsWith("ID") ? "ID-0128" : name === "状態" ? "有効" : ""));
                    return (
                      <button
                        key={id}
                        type="button"
                        id={"spot-" + id}
                        aria-label={id + " " + name + " の項目定義へ"}
                        className={"spot " + (id === selected ? "picked" : "")}
                        onClick={() => onPick(id)}
                      >
                        <span className="mockLabel">
                          {name || "名称未入力"}
                          {rule.includes("必須") && <em>必須</em>}
                          <code>{id}</code>
                        </span>
                        <span
                          className={
                            "mockVal " +
                            (rule === "参照専用" || list || [2, 5].includes(doc.t) ? "flat" : "")
                          }
                        >
                          {value || "—"}
                          {["都道府県", "状態", "言語"].includes(name) && <ChevronDown />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="footMock" aria-hidden="true">
                <span>戻る</span>
                <strong>
                  {
                    ["検索", "詳細を見る", "一覧に戻る", "登録する", "変更を保存", "確定する"][
                      doc.t
                    ]
                  }
                </strong>
              </div>
            </div>
          </div>
          <div className="paging">
            <small>
              {page * size + 1}–{Math.min((page + 1) * size, count)} / {count} 項目
            </small>
            {count > size && (
              <>
                <button
                  aria-label="前の配置"
                  disabled={page === 0}
                  onClick={() => setPage(page - 1)}
                >
                  <ChevronLeft />
                </button>
                <button
                  aria-label="次の配置"
                  disabled={(page + 1) * size >= count}
                  onClick={() => setPage(page + 1)}
                >
                  <ChevronRight />
                </button>
              </>
            )}
          </div>
          <small className="caption">
            項目を選ぶと定義に移動します。配置は項目表から作成した例です。
          </small>
        </>
      )}
    </>
  );
}
