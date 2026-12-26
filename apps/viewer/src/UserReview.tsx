import { useUserUpdate } from "./useUserUpdate";
import { navigateScreen } from "./navigation";
import { useState } from "react";
import { createCompiledRuntime, type ScreenIr } from "@screen-spec/core/runtime";
import { editSession, type User } from "../../../examples/pages/users/access.mjs";

type Sample = { ir: ScreenIr; users: User[]; options: { id: string; name: string }[] };
const storageKey = "screen-spec:users:v1";
const listUrl = "?screen=user-list";
function saved(users: User[], options: Sample["options"]) {
  try {
    const changes: unknown = JSON.parse(sessionStorage.getItem(storageKey) ?? "[]");
    if (!Array.isArray(changes)) return users;
    return users.map((user) => {
      const row = changes.find((c) => c?.id === user.id);
      return row &&
        typeof row.name === "string" &&
        typeof row.email === "string" &&
        options.some((o) => o.id === row.role)
        ? { ...user, name: row.name, email: row.email, role: row.role }
        : user;
    });
  } catch {
    return users;
  }
}
export function UserReview({ screen }: { screen: Sample }) {
  const [rows] = useState(() => saved(screen.users, screen.options));
  const sample = { ...screen, users: rows };
  if (screen.ir.name === "UserList") return <List {...sample} />;
  const id = new URLSearchParams(location.search).get("userId");
  const user = id === null ? rows[0] : rows.find((row) => row.id === id);
  if (!user)
    return (
      <p role="alert">
        対象ユーザーが見つかりません。<a href={listUrl}>一覧へ戻る</a>
      </p>
    );
  return <Edit key={user.id} {...sample} user={user} />;
}
function List({ ir, users, options }: Sample) {
  const [rt] = useState(() => {
    const session = createCompiledRuntime(ir, { userRows: users, userTotal: users.length });
    session.send("loadedButton");
    return session;
  });
  const [rows, setRows] = useState(users);
  const [reverse, setReverse] = useState(false);
  function load(button: string) {
    const out = rt.send(button);
    if (!out || !out[0]) return;
    const [
      {
        id,
        args: [query, filter, page, pageSize],
      },
    ] = out;
    const matches = users.filter(
      (u) => (u.name + " " + u.email).includes(String(query)) && (!filter || u.role === filter),
    );
    const descending = button === "sortButton" ? !reverse : reverse;
    if (descending) matches.reverse();
    const start = (Number(page) - 1) * Number(pageSize);
    const data = matches.slice(start, start + Number(pageSize));
    rt.reply(id, { kind: "success", result: { data, total: matches.length, page, pageSize } });
    rt.send(data.length ? "loadedButton" : "emptyButton");
    setRows(data);
    setReverse(descending);
  }
  return (
    <section aria-label="ユーザー検索">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          load("searchButton");
        }}
      >
        <label>
          検索キーワード
          <input
            required
            disabled={!rows.length}
            onChange={(e) => rt.send("keyword", { value: e.currentTarget.value })}
          />
        </label>
        <label>
          ロール絞り込み
          <select disabled={!rows.length} onChange={(e) => rt.send("role", { value: e.currentTarget.value })}>
            <option value="">すべて</option>
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </label>
        <button disabled={!rows.length}>検索する</button>
        <button disabled={!rows.length} type="button" onClick={() => load("sortButton")}>
          並べ替え
        </button>
        <label>
          表示件数
          <select
            disabled={!rows.length}
            onChange={(e) => {
              rt.send("sizeInput", { value: Number(e.currentTarget.value) });
              load("sizeButton");
            }}
          >
            {[20, 50, 100].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
      </form>
      {rows.length ? (
        <ul>
          {rows.map((row) => (
            <li key={row.id}>
              <button
                onClick={() => {
                  if (rt.send("row.open", { key: [row.id] }))
                    navigateScreen(
                      "?screen=user-edit&userId=" + encodeURIComponent(String(rt.snapshot().data.selectedId)),
                    );
                }}
              >
                {row.name}を開く
              </button>{" "}
              {row.email} · {row.role} · {rt.read("row.status", [row.id]) === "active" ? "有効" : "無効"}
            </li>
          ))}
        </ul>
      ) : (
        <p role="status">
          条件に一致するユーザーはいません。<a href={listUrl}>検索条件を解除</a>
        </p>
      )}
      <button
        disabled={!rows.length}
        onClick={() => {
          if (rt.send("navigationButton")) navigateScreen("?screen=audit-log");
        }}
      >
        監査ログ
      </button>
    </section>
  );
}
type EditProps = Sample & { user: User };
function Edit(props: EditProps) {
  const [actor, setActor] = useState("admin");
  const update = useUserUpdate(props.user.id);
  if (update.pending === "checking") return <p role="status">更新記録を確認しています。</p>;
  return (
    <EditSession key={update.pending ?? "ready"} {...props} {...update} actor={actor} setActor={setActor} />
  );
}
function EditSession({
  ir,
  user,
  users,
  options,
  actor,
  setActor,
  pending,
  submit,
  confirmFailure,
}: EditProps & ReturnType<typeof useUserUpdate> & { actor: string; setActor: (actor: string) => void }) {
  const [session] = useState(() => editSession(createCompiledRuntime, ir, user, actor));
  const [snapshot, refresh] = useState(() => session.snapshot());
  const [response, setResponse] = useState("success");
  const { state, data } = snapshot;
  function send(id: string, value?: string) {
    const out = session.send(id, value === undefined ? undefined : { value });
    if (out && out[0]) {
      const [request] = out;
      if (response === "success") {
        const [id, name, email, role] = request.args;
        if (
          id !== user.id ||
          typeof name !== "string" ||
          typeof email !== "string" ||
          typeof role !== "string"
        )
          throw Error("更新対象が一致しません");
        const updated = { ...user, name, email, role };
        try {
          sessionStorage.setItem(
            storageKey,
            JSON.stringify(users.map((row) => (row.id === id ? updated : row))),
          );
          session.reply(request.id, { kind: "success", result: { data: updated } });
          navigateScreen(listUrl);
        } catch {
          session.reply(request.id, { kind: "failure" });
        }
      } else if (response === "unknown") session.reply(request.id, { kind: "unknown" });
      else
        session.reply(
          request.id,
          response === "validation" ? { kind: "failure", code: "VALIDATION_ERROR" } : { kind: "failure" },
        );
    }
    refresh(session.snapshot());
    return Boolean(out && out[0] && response === "unknown");
  }
  return (
    <section aria-label="ユーザー編集">
      <label>
        操作者
        <select
          value={actor}
          onChange={(e) => {
            const next = e.currentTarget.value;
            session.changeActor(next);
            setActor(next);
            refresh(session.snapshot());
          }}
        >
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      </label>
      <p>
        対象 {user.id} · {user.name} · {user.email} · {user.role}
      </p>
      {pending ? (
        <div>
          {pending === "blocked" ? (
            <p role="alert">
              更新記録を確認できないため保存できません。ブラウザの保存設定を確認してください。
            </p>
          ) : (
            <>
              <button disabled aria-describedby="user-update-status">
                編集する
              </button>
              <p id="user-update-status" role="status" tabIndex={0}>
                再度保存せず、更新結果を確認してください。照会できない場合は管理者に確認してください。
              </p>
              {Boolean(data.canSubmit) && (
                <details>
                  <summary>模擬照会で結果を確認</summary>
                  <p>
                    未反映や照会失敗の場合は確認待ちを続けます。今後も実行されないと確定した場合のみ、再入力できます。
                  </p>
                  <button onClick={confirmFailure}>確定失敗を模擬して編集に戻る</button>
                </details>
              )}
            </>
          )}
        </div>
      ) : (
        <>
          {state === "viewing" && (
            <button disabled={!data.canEdit || user.role === "viewer"} onClick={() => send("editButton")}>
              編集する
            </button>
          )}
          {state === "editing" && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                submit(e.currentTarget, () => send("submitButton"));
              }}
            >
              <label>
                氏名
                <input
                  required
                  maxLength={50}
                  disabled={!data.canChangeName}
                  value={String(data.fullName)}
                  onChange={(e) => send("name", e.currentTarget.value)}
                />
              </label>
              <label>
                メールアドレス
                <input
                  type="email"
                  required
                  disabled={!data.canChangeEmail}
                  value={String(data.address)}
                  onChange={(e) => send("email", e.currentTarget.value)}
                />
              </label>
              <label>
                ロール
                <select
                  aria-label="対象ユーザーのロール"
                  disabled={session.read("role") === undefined}
                  value={String(data.assignedRole)}
                  onChange={(e) => send("role", e.currentTarget.value)}
                >
                  {options.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </label>
              {session.read("altEmail") !== undefined && (
                <label>
                  予備メールアドレス（送信対象外）
                  <input
                    type="email"
                    value={String(data.alternate)}
                    onChange={(e) => send("altEmail", e.currentTarget.value)}
                  />
                </label>
              )}
              <label>
                模擬応答
                <select value={response} onChange={(e) => setResponse(e.currentTarget.value)}>
                  <option value="success">成功</option>
                  <option value="validation">入力エラー</option>
                  <option value="failure">失敗</option>
                  <option value="unknown">結果不明</option>
                </select>
              </label>
              <button disabled={!data.canSubmit}>保存する</button>
              <button
                type="button"
                onClick={() => {
                  send("cancelButton");
                }}
              >
                キャンセル
              </button>
            </form>
          )}
          {snapshot.messages.length > 0 && <p role="status">{snapshot.messages.at(-1)}</p>}
          {state === "error" && Boolean(data.canRetry) && (
            <button onClick={() => send("retryButton")}>再試行</button>
          )}
        </>
      )}
      <a href={listUrl}>一覧へ戻る</a>
    </section>
  );
}
