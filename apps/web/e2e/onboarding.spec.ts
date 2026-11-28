import { expect, test } from "@playwright/test";
import { expectNoPageScroll } from "./support";

/** A brand-new teacher: sign-up lands on the one-screen onboarding, saving it opens Create. */
test.describe("teacher onboarding", () => {
  for (const viewport of [{ width: 1280, height: 720 }, { width: 390, height: 844 }]) {
    test(`sign up, pick a subject and grades, reach Create (${viewport.width}x${viewport.height})`, async ({ browser, baseURL }) => {
      const context = await browser.newContext({ baseURL, viewport, reducedMotion: "reduce" });
      const page = await context.newPage();
      const stamp = `${Date.now()}${viewport.width}`;

      await page.goto("/signup");
      await page.getByLabel(/^Your name/).fill("Onboard Teacher");
      await page.getByLabel(/^School name/).fill(`Onboarding School ${stamp}`);
      await page.getByLabel(/^Email/).fill(`onboard-${stamp}@helpo.test`);
      await page.getByLabel(/^Password/).fill("Onboarding-pass-1");
      await page.getByRole("button", { name: /Create account/ }).click();

      await expect(page).toHaveURL(/\/app\/welcome$/);
      await expect(page.getByRole("heading", { name: "Tell us about your teaching" })).toBeVisible();
      await expectNoPageScroll(page, "onboarding");

      const science = page.getByRole("button", { name: "Science", exact: true });
      await science.click();
      await expect(science).toHaveAttribute("aria-pressed", "true");
      await page.getByRole("button", { name: "Grade 7" }).click();
      await page.getByRole("button", { name: "Grade 8" }).click();
      await expect(page.getByRole("button", { name: "Grade 8" })).toHaveAttribute("aria-pressed", "true");
      await page.getByRole("button", { name: "Continue" }).click();

      await expect(page).toHaveURL(/\/app$/);
      // a brand-new teacher has no class yet, so Create asks for one first
      await expect(page.getByRole("heading", { name: "Add a class first" })).toBeVisible();

      // done once: /app/welcome is not forced again
      await page.reload();
      await expect(page).toHaveURL(/\/app$/);
      await context.close();
    });
  }
});
