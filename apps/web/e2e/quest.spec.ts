import { expect, test, type Page } from "@playwright/test";
import { demoLogin, expectNoPageScroll } from "./support";

/** Sort it by trial and error: select the first tile, try the first basket, then the second; repeat until the bank is empty. */
async function finishSort(page: Page): Promise<void> {
  const bank = page.getByRole("list", { name: /./ }).filter({ has: page.locator("button.tile") }).first();
  for (let guard = 0; guard < 60; guard++) {
    const tiles = bank.locator("button.tile");
    const left = await tiles.count();
    if (left === 0) break;
    await tiles.first().click();
    await page.keyboard.press("1");
    if ((await tiles.count()) === left) {
      await tiles.first().click();
      await page.keyboard.press("2");
    }
  }
  await page.getByRole("button", { name: "See my results" }).click();
}

test.describe("lesson quest (demo mode)", () => {
  test("a student opens the quest map, starts, plays the first stop and sees the map advance", async ({ page }) => {
    test.setTimeout(120_000);
    await demoLogin(page, "Student");
    const entry = page.getByRole("link", { name: "Lesson quest" }).first();
    await expect(entry).toBeVisible();
    await entry.click();
    await expect(page).toHaveURL(/\/play\/quest\/[^/]+$/);

    // intro: the lesson, the path with a next stop and locked stops, one big button
    await expect(page.getByRole("heading", { level: 1, name: "Lesson quest" })).toBeVisible();
    const map = page.getByRole("list", { name: "Quest map" });
    await expect(map).toBeVisible();
    const nodes = map.getByRole("listitem");
    expect(await nodes.count()).toBeGreaterThanOrEqual(2);
    await expect(nodes.first()).toHaveAttribute("data-state", "next");
    await expect(nodes.nth(1)).toHaveAttribute("data-state", "locked");
    await expectNoPageScroll(page, "quest intro");

    // first stop: the real game opens
    await page.getByRole("button", { name: "Start quest" }).click();
    await expect(page.getByText(/^Stop 1 of \d$/)).toBeVisible();
    await expect(page.locator(".quest-stage .gstat, .quest-stage .board, .quest-stage button").first()).toBeVisible({ timeout: 30_000 });
    await expectNoPageScroll(page, "quest stop");

    // finish it (Sort it is the first thinking game), then the stop card and the advanced map
    await finishSort(page);
    await expect(page.getByRole("heading", { name: "Stop complete!" })).toBeVisible({ timeout: 30_000 });
    await expect(map.getByRole("listitem").first()).toHaveAttribute("data-state", "done");
    await expect(map.getByRole("listitem").nth(1)).toHaveAttribute("data-state", "next");
    await page.getByRole("button", { name: /^Next stop/ }).click();
    await expect(page.getByText(/^Stop 2 of \d$/)).toBeVisible();
  });

  test("the quest fits a phone without page scroll", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await demoLogin(page, "Student");
    await page.getByRole("link", { name: "Lesson quest" }).first().click();
    await expect(page.getByRole("list", { name: "Quest map" })).toBeVisible();
    await expectNoPageScroll(page, "quest intro 390");
    await page.setViewportSize({ width: 1280, height: 720 });
    await expectNoPageScroll(page, "quest intro 1280");
  });
});
