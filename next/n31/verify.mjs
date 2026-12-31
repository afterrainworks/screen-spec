import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { BUILD } from "../storage/editor-src/release.mjs";
const origin = "https://127.0.0.1:4318";
const get = (url, cookie = "", options = {}) =>
  fetch(new URL(url, origin), {
    redirect: "manual",
    ...options,
    headers: { cookie, ...options.headers },
    signal: AbortSignal.timeout(10000),
  });
const cookie = (r) =>
  r.headers
    .getSetCookie()
    .find((x) => x.includes("Team=") || x.includes("Flow="))
    ?.split(";")[0];
async function user(sub, expected = 200) {
  const login = await get("/oidc/start");
  assert.equal(login.status, 302);
  const u = new URL(login.headers.get("location"));
  u.searchParams.set("as", sub);
  const idp = await get(u);
  assert.equal(idp.status, 302);
  const url = idp.headers.get("location");
  if (sub === "d01") assert.equal((await get(url)).status, 401);
  const callback = await get(url, cookie(login), { headers: { "sec-fetch-site": "cross-site" } });
  assert.equal(callback.status, expected, sub);
  if (expected !== 200) return;
  assert.equal((await get(url, cookie(login))).status, 401);
  const session = cookie(callback);
  assert.match(session, /^__Host-ssTeam=/);
  const who = await get("/api/session", session);
  assert.equal(who.status, 200);
  const account = await who.json();
  assert.equal(account.user, sub);
  return async (path, body, status = 200, project = account.project) => {
    const r = await get("/api/" + path, session, {
      method: body ? "PUT" : "GET",
      headers: {
        origin,
        "X-Screen-User": sub,
        "X-Screen-Project": project,
        "X-Screen-Build": BUILD,
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    assert.equal(r.status, status, sub + " " + path);
    return r.json();
  };
}
assert.equal((await get("/api/session")).status, 401);
assert.equal(
  (
    await get("/api/login", "", {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: "{}",
    })
  ).status,
  403,
);
for (const sub of ["unknown", "bad-aud", "bad-nonce", "bad-signature"]) await user(sub, 401);
const users = await Promise.all(
  Array.from({ length: 20 }, (_, i) => user("d" + String(i + 1).padStart(2, "0"))),
);
const reader = await user("reader"),
  reviewer = await user("reviewer"),
  other = await user("other");
const rows = await reader("rows");
assert.equal(rows.length, 180);
const restored = process.argv.includes("--restored");
const key = "testImage",
  value =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=";
if (!restored) {
  await Promise.all(
    users.map(async (api, i) => {
      for (let j = i; j < 180; j += 20) {
        const row = rows[j];
        row.d.purpose = "N31-" + row.id;
        await api("rows", { row, requestId: randomUUID() });
      }
    }),
  );
  await users[0]("images", { key, value });
}
const result = await reader("rows");
assert.equal(result.length, 180);
for (const row of result) assert.equal(row.d.purpose, "N31-" + row.id);
assert.equal((await reader("images?key=" + key)).value, value);
assert.equal((await reviewer("history?id=S001")).length, 2);
await reader("rows", {}, 403);
await reviewer("images", { key, value }, 403);
assert.deepEqual(await other("rows"), []);
assert.deepEqual(await other("history?id=S001"), []);
await other("images?key=" + key, null, 404);
await other("rows", null, 403, "EC");
assert.notEqual((await other("draft-key")).secret, (await reader("draft-key")).secret);
const path = process.argv[2],
  raw = readFileSync(path, "utf8"),
  config = JSON.parse(raw);
config.users.find((u) => u.user === "reader").disabled = true;
try {
  writeFileSync(path, JSON.stringify(config));
  await reader("rows", null, 401);
} finally {
  writeFileSync(path, raw);
}
await reader("rows", null, 401);
console.log(
  "PASS",
  restored ? "restored" : "live",
  "OIDC 20 designers x 9 screens, roles, revocation, two projects, history, PNG",
);
