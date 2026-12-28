import { test, expect } from "@playwright/test";

for (const width of [320, 1280]) {
  for (const action of ["作成する", "保存する", "アーカイブ"]) {
    test(width + "px " + action + " の確認待ちを5経路と設計再読込で維持", async ({ page, context }) => {
      await page.setViewportSize({ width, height: 850 });
      const list = "/?screen=notification-list";
      const button = (name: string) => page.locator(".dsl-review").getByRole("button", { name, exact: true });
      const open = async () => {
        await page.goto(list);
        await button(action === "作成する" ? "お知らせを作成" : "機能追加のお知らせの詳細").click();
        if (action === "保存する") await button("編集する").click();
      };
      const held = async () => {
        await expect(page.locator(".dsl-review").getByRole("alert")).toContainText("結果を確認してください");
        await expect(button(action)).toBeDisabled();
      };
      await open();
      if (action !== "アーカイブ") {
        await page.getByLabel("タイトル", { exact: true }).fill("検証279");
        await page.getByRole("textbox", { name: "本文", exact: true }).fill("本文279");
      }
      await expect(page.getByLabel("模擬応答")).toBeVisible();
      await page.getByLabel("模擬応答").selectOption("unknown");
      await button(action).click();
      await held();
      await page.getByLabel("操作者").selectOption("viewer");
      await expect(button(action)).toHaveCount(0);
      await page.getByLabel("操作者").selectOption("admin");
      await held();
      await page.reload();
      await held();
      await open();
      await held();
      await page.goBack();
      await page.waitForURL(
        action === "保存する" ? /screen=notification-detail/ : /screen=notification-list/,
      );
      await page.goForward();
      await held();
      const target = new URL(page.url());
      target.pathname = "/index.html";
      page = await context.newPage();
      await page.setViewportSize({ width, height: 850 });
      await page.goto(target.href);
      await held();
      await page.getByRole("button", { name: "設計を見る", exact: true }).click();
      await page.reload();
      await page.getByRole("button", { name: "操作を試す", exact: true }).click();
      await held();
    });
  }
}

test("同じ対象の編集とアーカイブを別タブでも保留し、確定失敗でのみ再入力を許す", async ({
  page,
  context,
}) => {
  const detail = await context.newPage();
  await detail.goto("/index.html?screen=notification-detail&notificationId=N2");
  const archive = detail.getByRole("button", { name: "アーカイブ", exact: true });
  await expect(archive).toBeEnabled();
  await page.goto("/?screen=notification-edit&notificationId=N2");
  await page.getByLabel("模擬応答").selectOption("unknown");
  await page.getByRole("button", { name: "保存する", exact: true }).click();
  await expect(archive).toBeDisabled();
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.getByRole("button", { name: "保存する", exact: true })).toBeDisabled();
  await page.goto("/?screen=notification-detail&notificationId=N1");
  await expect(page.getByRole("button", { name: "アーカイブ", exact: true })).toBeEnabled();
  await detail.getByText("模擬照会で結果を確認").click();
  await expect(archive).toBeDisabled();
  await detail.getByRole("button", { name: /確定失敗/ }).click();
  await expect(archive).toBeEnabled();
  await expect(detail.locator(".dsl-review")).toContainText("公開予約");
});

test("記録できない場合は初回送信も止める", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, "indexedDB", { value: undefined }));
  await page.goto("/?screen=notification-detail&notificationId=N2");
  await expect(page.locator(".dsl-review").getByRole("alert")).toContainText("変更記録を確認できません");
  await expect(page.getByRole("button", { name: "アーカイブ", exact: true })).toBeDisabled();
});

test("同じ本文でも別の下書きは独立し、元の確認待ちは保持する", async ({ page }) => {
  const url = "/?screen=notification-edit";
  await page.goto(url);
  const submit = page.getByRole("button", { name: "作成する", exact: true });
  for (let i = 0; i < 2; i++) {
    await page.getByRole("textbox", { name: "タイトル", exact: true }).fill("同じタイトル");
    await page.getByRole("textbox", { name: "本文", exact: true }).fill("同じ本文");
    if (!i) await page.getByLabel("模擬応答").selectOption("unknown");
    await submit.click();
    if (!i) await page.getByRole("button", { name: "別の下書きを作成" }).click();
  }
  await expect(page).toHaveURL(/notification-detail&notificationId=/);
  await page.goto(url);
  await expect(page.locator(".dsl-review").getByRole("alert")).toContainText("保存結果を確認してください");
  await expect(submit).toBeDisabled();
});
