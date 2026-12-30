import test from "node:test";
import assert from "node:assert/strict";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";

const checksum = (data) => createHash("sha256").update(data).digest("hex");
const schema =
  "CREATE TABLE changes (screen INTEGER, version INTEGER, token TEXT UNIQUE, payload TEXT, PRIMARY KEY(screen, version))";
const insert = "INSERT INTO changes(screen,version,token,payload)";
const read = async (db) => (await db.prepare("SELECT * FROM changes ORDER BY screen,version").all()).results;

// Executable contract for the public repository. Only synthetic, local D1 bindings.
async function save(db, { screen, base, token, payload }) {
  await db
    .prepare(
      insert +
        " SELECT ?,?,?,? WHERE ? = (SELECT coalesce(max(version),0) FROM changes WHERE screen=?) ON CONFLICT DO NOTHING",
    )
    .bind(screen, base + 1, token, payload, base, screen)
    .run();
  const found = await db.prepare("SELECT * FROM changes WHERE token=?").bind(token).first();
  if (found?.screen === screen && found.version === base + 1 && found.payload === payload)
    return { status: 200, row: found };
  return { status: 409 };
}
async function restore(db, file, expected) {
  const bytes = await readFile(file);
  assert.ok(checksum(bytes) === expected, "damaged archive");
  assert.equal((await read(db)).length, 0, "nonempty target");
  await db.batch(
    JSON.parse(bytes).map(({ screen, version, token, payload }) =>
      db.prepare(insert + " VALUES (?,?,?,?)").bind(screen, version, token, payload),
    ),
  );
}

test("D1 | lost responses, restore, competing saves and restart", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "storage-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  async function withDB(name, run) {
    const worker = new Miniflare(
      convertV4MiniflareOptions({
        modules: true,
        script: "export default {fetch(){return new Response(null,{status:403})}}",
        compatibilityDate: "2026-04-01",
        d1Databases: ["TEST"],
        resourcePersistencePath: join(dir, name),
        outboundService: () => new Response(null, { status: 403 }),
      }),
    );
    try {
      await run(await worker.getD1Database("TEST"));
    } finally {
      await worker.dispose();
    }
  }
  const request = { screen: 1, base: 0, token: "first", payload: "draft" };
  const file = join(dir, "archive.json");
  let expected, snapshot, after;
  await withDB("before", async (db) => {
    await db.prepare(schema).run();
    await save(db, request);
    const repeated = await Promise.all(Array.from({ length: 10 }, () => save(db, request)));
    for (const result of repeated)
      assert.deepEqual(result, {
        status: 200,
        row: { screen: 1, version: 1, token: "first", payload: "draft" },
      });
    assert.equal((await save(db, { ...request, payload: "different" })).status, 409);
    assert.equal((await read(db)).length, 1);
    for (let screen = 2; screen <= 180; screen++) {
      assert.equal(
        (await save(db, { screen, base: 0, token: "t" + screen, payload: "sample " + screen })).status,
        200,
      );
    }
    assert.equal((await save(db, { ...request, base: 1, token: "second", payload: "updated" })).status, 200);
    snapshot = await read(db);
    assert.equal(snapshot.length, 181);
    const bytes = JSON.stringify(snapshot);
    expected = checksum(bytes);
    await writeFile(file, bytes, { flag: "wx" });
    t.diagnostic("180 screens, 181 revisions, 10 replays");
  });
  await withDB("after", async (db) => {
    await db.prepare(schema).run();
    await writeFile(file + ".bad", (await readFile(file)).subarray(1));
    await assert.rejects(restore(db, file + ".bad", expected), /damaged archive/);
    await restore(db, file, expected);
    await assert.rejects(restore(db, file, expected), /nonempty target/);
    assert.deepEqual(await read(db), snapshot);
    assert.equal((await save(db, { ...request, token: "stale" })).status, 409);
    const race = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        save(db, { screen: 1, base: 2, token: "attempt" + i, payload: "edit" + i }),
      ),
    );
    assert.equal(race.filter((x) => x.status === 409).length, 19);
    const winner = race.findIndex((x) => x.status === 200);
    assert.ok(winner >= 0);
    after = await read(db);
    assert.deepEqual(after, [
      ...snapshot.slice(0, 2),
      { screen: 1, version: 3, token: "attempt" + winner, payload: "edit" + winner },
      ...snapshot.slice(2),
    ]);
    t.diagnostic("fresh restore matched; corrupt and nonempty rejected; 1/20 accepted");
  });
  await withDB("after", async (db) => {
    const replay = await save(db, request);
    assert.equal(replay.status, 200);
    assert.deepEqual(replay.row, snapshot[0]);
    assert.deepEqual(await read(db), after);
    t.diagnostic("replay after restart preserved 182 revisions");
  });
});
