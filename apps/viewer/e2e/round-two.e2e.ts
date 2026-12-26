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
