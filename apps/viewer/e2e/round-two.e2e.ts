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
for (const id of ["", "&notificationId=N2"]) {
  test("現在の入力と模擬例を区別 " + (id || "新規"), async ({ page }) => {
    await page.goto("/?screen=notification-edit" + id);
    await page.getByLabel("日時を指定して公開").check();
    const date = page.getByLabel("公開日時（日本時間）");
    await date.fill("");
    await page.locator("#date-origin").click();
    const result = page.getByRole("region", { name: "現在の入力" });
    await expect(result).toContainText("公開日時が必要なため" + (id ? "更新" : "作成") + "不可", {
      timeout: 2000,
    });
    await date.fill("2000-01-01T09:00");
    await expect(result).toContainText("現在より後");
    await date.fill("2099-01-01T09:00");
    await expect(result).toContainText("日時条件を満たしています");
    await expect(result).not.toContainText("送信可");
  });
}

test("一覧では検索を一つに絞り、解除後もキーボードで操作できる", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("searchbox")).toHaveCount(1, { timeout: 1800 });
  const input = page.getByLabel("一覧を検索");
  await input.fill("一致なし");
  await page.getByRole("button", { name: "一覧の絞り込みを解除" }).click();
  await expect(input).toBeFocused();
  await input.fill("notification-edit");
  await input.press("Enter");
  await expect(page.getByLabel("画面を検索")).toBeVisible();
});
for (const [width, height] of [
  [1363, 936],
  [1280, 720],
]) {
  test("日時の判定を一度だけ表示し主操作までの距離を抑える " + width, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/?screen=notification-edit");
    await page.getByRole("textbox", { name: "本文", exact: true }).fill("一\n二\n三\n四");
    await page.getByLabel("日時を指定して公開").check();
    await page.locator("#date-origin").click();
    const pane = page.locator(".notice-side");
    await expect(pane.locator(".current-input")).toContainText("公開日時が必要なため作成不可");
    expect((await pane.innerText()).match(/静的定義/g)).toHaveLength(1);
    const mid = async (selector: string) =>
      page.locator(selector).evaluate((e) => e.getBoundingClientRect().top + e.clientHeight / 2);
    expect(Math.abs((await mid("#date-close")) - (await mid(".notice-side h2")))).toBeLessThan(5);
    expect(Math.abs((await mid("#date-origin")) - (await mid(".notice-editor legend")))).toBeLessThan(5);
    await page.evaluate(() => window.scrollTo(0, 0));
    const distance = await page
      .locator(".notice-actions button[type=submit]")
      .evaluate((e) => Math.max(0, e.getBoundingClientRect().bottom - innerHeight));
    expect(distance).toBeLessThanOrEqual(width === 1363 ? 0 : 130);
  });
}
