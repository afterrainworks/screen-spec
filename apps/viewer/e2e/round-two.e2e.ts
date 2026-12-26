import { test, expect } from "@playwright/test";
test("一覧とナビの検索対象を統一し、変換確定のEnterでは開かない", async ({ page }) => {
  await page.goto("/");
  const input = page.getByLabel("一覧を検索");
  for (const [q, n] of [
    ["お知らせ管理", 3],
    ["/notifications", 3],
    ["Role", 2],
    ["ロール", 2],
    ["一致なし", 0],
    ["notification-edit", 1],
  ] as const) {
    await input.fill(q);
    await expect(page.locator(".directory tbody tr")).toHaveCount(n, { timeout: 1600 });
    await expect(page.locator("[data-nav-id]")).toHaveCount(n);
  }
  await input.dispatchEvent("keydown", { key: "Enter", isComposing: true });
  await expect(page).not.toHaveURL(/screen=/);
  await input.press("Enter");
  await expect(page).toHaveURL(/screen=notification-edit/);
  await page.getByLabel("画面を検索").fill("Role");
  await page.goBack();
  await expect(input).toHaveValue("notification-edit");
  await expect(page.locator("#directory-screen-notification-edit")).toBeFocused();
  await page.getByText("一覧の絞り込みを解除").click();
  await expect(page.locator(".directory tbody tr")).toHaveCount(11);
});
test("操作の出典を確認して下書きに戻る", async ({ page }) => {
  await page.goto("/?screen=notification-edit");
  const body = page.getByRole("textbox", { name: "本文", exact: true });
  await body.fill("一行目\n二行目\n三行目\n四行目");
  await page.getByRole("button", { name: "設計を見る", exact: true }).click({ timeout: 2500 });
  await expect(page.locator("#overview-event-create")).toContainText("作成する");
  await expect(page.locator("#overview-event-closePreview")).toContainText("閉じる");
  await page.getByRole("button", { name: "操作を試す", exact: true }).click();
  await expect(body).toHaveValue(/四行目/);
  expect(await body.evaluate((e) => e.scrollHeight <= e.clientHeight)).toBeTruthy();
});
