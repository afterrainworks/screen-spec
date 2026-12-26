import assert from "node:assert/strict";

// Only for a new, isolated Chromium test context. Discard the live page as well as its storage.
export async function clearOrigin(page) {
  const ctx = page.context();
  assert.deepEqual(
    ctx.pages().map((p) => p.url()),
    [page.url()],
  );
  const { hostname, origin } = new URL(page.url());
  assert.equal(hostname, "127.0.0.1");
  const other = await ctx.newPage();
  await page.close();
  await other.route(origin + "/__empty279", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html>" }),
  );
  await other.goto(origin + "/__empty279");
  const session = await ctx.newCDPSession(other);
  await session.send("Storage.clearDataForOrigin", { origin, storageTypes: "all" });
  await session.detach();
  assert.deepEqual(
    await other.evaluate(async () => [
      localStorage.length,
      sessionStorage.length,
      (await indexedDB.databases()).length,
    ]),
    [0, 0, 0],
  );
  return other;
}
