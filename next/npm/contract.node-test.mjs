import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { parse, search, suggest, bind, inspect } from "./contract.mjs";
import { reconcile, unpack } from "./import.mjs";
function spec() {
  const schema = {
    type: "object",
    properties: {
      code: { type: "string", description: "顧客コード", enum: ["A", "B"] },
      name: { type: "string", description: "氏名" },
    },
  };
  const ref = { schema: { $ref: "#/components/schemas/Profile" } };
  return {
    openapi: "3.0.3",
    info: { title: "CRM", version: "1" },
    components: { schemas: { Profile: schema } },
    paths: {
      "/customer": {
        post: {
          operationId: "addCustomer",
          requestBody: { content: { "application/json": ref } },
          responses: { 200: { content: { "application/json": ref } } },
        },
      },
    },
  };
}
const rows = [
  ["F001", "顧客コード", "入力", "任意", "code"],
  ["F002", "氏名", "入力", "任意", "DISPLAY_ONLY"],
];
test("unique mapping separates request and response and never binds a display-only field for sending", () => {
  const api = parse(spec()),
    route = "POST /customer";
  const matches = suggest(rows, api, [], "送信", route);
  assert.equal(matches.length, 1);
  const links = bind([], matches, api);
  assert.equal(suggest(rows, api, links, "送信", route).length, 0);
  assert.equal(suggest(rows, api, links, "取得", route).length, 2);
  assert.equal(suggest([...rows, ["F003", "氏名"]], api, [], "取得", route).length, 1);
  assert.equal(search(api, "氏名", rows[1], "送信", route).length, 0);
  assert.equal(search(api, "code 顧客", rows[0], "取得", route)[0].field, "code");
  assert.equal(links[0].text, undefined);
});
test("a new version reports type, required, enum, deletion and scope changes without accepting them", () => {
  const raw = spec(),
    before = parse(raw),
    links = bind([], suggest(rows, before, [], "取得", "POST /customer"), before);
  const schema = raw.components.schemas.Profile;
  schema.required = ["code"];
  schema.properties.code.type = "integer";
  schema.properties.code.enum = [1];
  delete schema.properties.name;
  raw.info.version = "2";
  const changes = inspect(links, parse(raw), rows);
  assert.match(changes[0], /型/);
  assert.match(changes[0], /必須化/);
  assert.match(changes[0], /列挙/);
  assert.match(changes[1], /削除/);
  assert.equal(links[0].version, "1");
  raw.info.title = "OTHER";
  assert.match(inspect(links, parse(raw), rows)[0], /別API/);
  schema.properties.name = { oneOf: [] };
  raw.info.title = "CRM";
  assert.match(inspect(links, parse(raw), rows)[1], /解析対象外/);
  schema.properties.name = { $ref: "https://example.invalid/spec" };
  assert.throws(() => parse(raw), /外部/);
});
test("Figma exporter and import round-trip with simulated Figma frame, no field IDs", async () => {
  const file = readFileSync(new URL("./plugin/plugin.js", import.meta.url), "utf8");
  let sent;
  const frame = {
    type: "FRAME",
    id: "1:2",
    absoluteBoundingBox: { x: 10, y: 20, width: 128, height: 128 },
    children: [
      {
        type: "TEXT",
        id: "1:3",
        characters: "氏名",
        absoluteBoundingBox: { x: 13, y: 24, width: 32, height: 16 },
      },
    ],
    exportAsync: async () => new Uint8Array(0),
  };
  frame.children = [
    {
      type: "GROUP",
      id: "1:4",
      absoluteBoundingBox: { x: 13, y: 24, width: 48, height: 36 },
      children: frame.children,
    },
  ];
  const figma = {
    currentPage: { selection: [frame] },
    showUI() {},
    ui: {
      postMessage(x) {
        sent = x;
      },
    },
  };
  runInNewContext(file, { figma, __html__: "" });
  await figma.ui.onmessage({ screen: "S001", names: ["氏名"], source: "demo" });
  assert.equal(sent.pages[0].items[0].id, "");
  assert.deepEqual([...sent.pages[0].items[0].rect], [3, 4, 48, 36]);
  const png = Buffer.alloc(36);
  png.write("89504e470d0a1a0a0000000d49484452", "hex");
  png.writeUInt32BE(128, 16);
  png.writeUInt32BE(128, 20);
  sent.pages[0].png = png.toString("base64");
  const payload = JSON.stringify({ format: "screen-spec/1", ...sent });
  const digest = Buffer.from(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(payload)),
  ).toString("hex");
  const doc = { id: "S001", fields: rows };
  const pages = await unpack(JSON.stringify({ payload, digest }), doc);
  assert.equal(reconcile(pages, doc)[0].chosen, "F002");
  await assert.rejects(unpack(JSON.stringify({ payload, digest: "wrong" }), doc), /整合性/);
});
