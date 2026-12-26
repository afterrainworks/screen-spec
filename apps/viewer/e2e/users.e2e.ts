import { test, expect } from "@playwright/test";
test("選択IDと権限変更をまたいだ古い下書きの破棄", async ({ page }) => {
  await page.goto("/?screen=user-list");
  const ui = page.locator(".dsl-review");
  const click = (name: string) => ui.getByRole("button", { name, exact: true }).click();
  await ui.getByLabel("検索キーワード").fill("田中");
  await click("検索する");
  await expect(ui).toContainText("有効");
  await expect(ui).not.toContainText("佐藤花子");
  await click("田中太郎を開く");
  await expect(page).toHaveURL(/userId=u-001/);
  await click("編集する");
  await ui.getByLabel("氏名", { exact: true }).fill("変更途中");
  await ui.getByLabel("操作者").selectOption("viewer");
  await expect(ui).toContainText("田中太郎");
  await expect(ui.getByRole("button", { name: "編集する" })).toBeDisabled();
  await ui.getByLabel("操作者").selectOption("editor");
  await click("編集する");
  await expect(ui.getByRole("combobox", { name: "対象ユーザーのロール", exact: true })).toBeDisabled();
  await expect(ui.getByLabel("氏名", { exact: true })).toHaveValue("田中太郎");
  await ui.getByLabel("氏名", { exact: true }).fill("田中一郎");
  await click("キャンセル");
  await expect(ui.getByLabel("操作者")).toHaveValue("editor");
  await click("編集する");
  await expect(ui.getByLabel("氏名", { exact: true })).toHaveValue("田中太郎");
  await ui.getByLabel("氏名", { exact: true }).fill("田中一郎");
  await click("保存する");
  await expect(ui.getByRole("button", { name: "田中一郎を開く" })).toBeVisible();
});
test("送信失敗と結果不明を区別し、別IDへの代替を拒否", async ({ page }) => {
  await page.goto("/?screen=user-edit&userId=missing");
  const ui = page.locator(".dsl-review");
  await expect(ui).toContainText("対象ユーザーが見つかりません");
  await page.goto("/?screen=user-edit&userId=u-002");
  const click = (name: string) => ui.getByRole("button", { name, exact: true }).click();
  await click("編集する");
  await ui.getByLabel("模擬応答").selectOption("failure");
  await click("保存する");
  await click("再試行");
  await ui.getByLabel("模擬応答").selectOption("unknown");
  await click("保存する");
  await expect(ui).toContainText("更新結果を確認してください");
  await expect(ui.getByRole("button", { name: "保存する" })).toHaveCount(0);
});

for (const width of [320, 1280]) {
  test(`結果不明の更新を対象別に保留する（${width}px）`, async ({ page, context }) => {
    await page.setViewportSize({ width, height: 800 });
    const target = "/?screen=user-edit&userId=u-002";
    await page.goto(target);
    const ui = page.locator(".dsl-review");
    await ui.getByRole("button", { name: "編集する" }).click();
    await ui.getByLabel("氏名", { exact: true }).fill("試験花子");
    await ui.getByLabel("模擬応答").selectOption("unknown");
    await ui.getByRole("button", { name: "保存する" }).click();
    const status = ui.getByRole("status");
    await expect(status).toContainText("更新結果を確認してください");
    for (const actor of ["viewer", "admin"]) {
      await ui.getByLabel("操作者").selectOption(actor);
      await expect(status).toContainText("更新結果を確認してください", { timeout: 1500 });
    }
    await page.reload();
    await expect(status).toContainText("更新結果を確認してください");
    await expect(ui.getByRole("button", { name: "編集する" })).toBeDisabled();
    await expect(ui.getByRole("button", { name: /保存する|再試行/ })).toHaveCount(0);
    const other = await context.newPage();
    await other.goto(target);
    await expect(other.locator(".dsl-review")).toContainText("更新結果を確認してください");
    await other.goto("/?screen=user-edit&userId=u-001");
    await expect(other.locator(".dsl-review").getByRole("button", { name: "編集する" })).toBeEnabled();
    await other.goBack();
    await expect(other.locator(".dsl-review")).toContainText("更新結果を確認してください");
    await ui.getByText("一覧へ戻る", { exact: true }).first().click();
    await ui.getByRole("button", { name: "佐藤花子を開く" }).click();
    await expect(status).toContainText("更新結果を確認してください");
  });
}

test("模擬照会で失敗が確定したときだけ再入力に戻る", async ({ page }) => {
  await page.goto("/?screen=user-edit&userId=u-002");
  const ui = page.locator(".dsl-review");
  await ui.getByRole("button", { name: "編集する" }).click();
  await ui.getByLabel("模擬応答").selectOption("unknown");
  await ui.getByRole("button", { name: "保存する" }).click();
  await ui.getByText("模擬照会で結果を確認").click();
  await ui.getByRole("button", { name: /確定失敗/ }).click();
  await expect(ui.getByRole("button", { name: "編集する" })).toBeEnabled({ timeout: 1500 });
});
test("更新記録を確保できなければ模擬保存しない", async ({ page }) => {
  await page.goto("/?screen=user-edit&userId=u-002");
  const ui = page.locator(".dsl-review");
  await ui.getByRole("button", { name: "編集する" }).click();
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (this === localStorage) throw Error("unavailable");
      original.call(this, key, value);
    };
  });
  await ui.getByRole("button", { name: "保存する" }).click();
  await expect(ui.getByRole("alert")).toContainText("保存できません");
  await expect(page).toHaveURL(/userId=u-002/);
});
test("確認待ちの記録を削除しても別URLで同じ操作を再送しない", async ({ page, context }) => {
  await page.goto("/index.html?screen=user-edit&userId=u-002");
  const ui = page.locator(".dsl-review");
  await ui.getByRole("button", { name: "編集する" }).click();
  await ui.getByLabel("模擬応答").selectOption("unknown");
  await ui.getByRole("button", { name: "保存する" }).click();
  await expect(ui.getByRole("status")).toContainText("更新結果を確認");
  await page.evaluate(() => localStorage.clear());
  const other = await context.newPage();
  await other.goto("/?screen=user-edit&userId=u-002");
  const second = other.locator(".dsl-review");
  await expect(second.getByRole("status")).toContainText("更新結果を確認");
  await expect(second.getByRole("button", { name: "編集する" })).toBeDisabled();
  await second.getByText("模擬照会で結果を確認").click();
  await second.getByRole("button", { name: /確定失敗/ }).click();
  await expect(ui.getByRole("button", { name: "編集する" })).toBeEnabled();
});
