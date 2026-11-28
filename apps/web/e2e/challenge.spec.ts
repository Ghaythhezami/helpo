import { expect, test, type Page } from "@playwright/test";
import { createLessonKit, demoLogin, newRoleContext } from "./support";

const PROMPT = "Photosynthesis for grade 6, 45 minutes, focus on vocabulary";

/** A student joins by code in their own browser context (another person's device). */
async function joinByCode(page: Page, code: string, name: string): Promise<void> {
  await page.goto(`/join?code=${code}`);
  await page.locator("#join-name").fill(name);
  await page.locator("#join-btn").click();
  // the join screen offers the one big button; the challenge screen is where it leads
  const open = page.getByRole("button", { name: /Join the challenge|Open the game|Open/ });
  if (await open.isVisible().catch(() => false)) await open.click();
  await expect(page).toHaveURL(/\/play\/challenge\//, { timeout: 30_000 });
}

/** Posts the current round like the game does when it finishes (every answer right). */
async function submitRound(page: Page, sessionId: string, round: number): Promise<void> {
  const status = await page.evaluate(
    async ({ sessionId, round }) => {
      const res = await fetch(`/api/play/challenge/${sessionId}/round`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ round, total: 5, firstTryCorrect: 5, retriedCorrect: 0, wrongTries: 0, hintsUsed: 0 }),
      });
      return res.status;
    },
    { sessionId, round },
  );
  expect(status).toBeLessThan(300);
}

test.describe("live challenge (demo mode): teacher plus two students", () => {
  test("join, start, both submit, the leaderboard shows both, finish, the podium shows", async ({ browser, baseURL }) => {
    test.setTimeout(240_000);
    const teacherCtx = await newRoleContext(browser, baseURL);
    const teacher = await teacherCtx.newPage();
    await demoLogin(teacher, "Teacher");
    await createLessonKit(teacher, PROMPT);

    // Share dialog: the third big choice, Individual mode so the leaderboard lists people
    await teacher.getByRole("button", { name: "Share with class" }).click();
    await teacher.getByRole("button", { name: /Live challenge/ }).click();
    await expect(teacher.getByRole("group", { name: "Rounds" })).toBeVisible();
    // the demo class may be an Explorer class (grades 2 to 5), which can only play in teams
    const individual = teacher.getByRole("radio", { name: /Individual/ });
    const people = (await individual.getAttribute("aria-disabled")) !== "true";
    if (people) await individual.click();
    else await expect(teacher.getByText("Grades 2 to 5 play in teams, so nobody is ranked alone.")).toBeVisible();
    await teacher.getByRole("button", { name: "Create the challenge" }).click();
    const anyway = teacher.getByRole("button", { name: "Share anyway" }); // a fresh kit may still have things to check
    if (await anyway.isVisible({ timeout: 3000 }).catch(() => false)) await anyway.click();
    const code = (await teacher.locator(".share-code .code").innerText()).replace(/\D/g, "");
    expect(code).toHaveLength(6);
    await teacher.getByRole("link", { name: "Open the arena" }).click();
    await expect(teacher).toHaveURL(/\/app\/challenge\/([^/]+)$/);
    const sessionId = new URL(teacher.url()).pathname.split("/").pop() as string;
    await expect(teacher.getByText(code.slice(0, 3), { exact: false }).first()).toBeVisible();

    // two students, two contexts
    const a = await (await newRoleContext(browser, baseURL, { width: 390, height: 844 })).newPage();
    const b = await (await newRoleContext(browser, baseURL, { width: 390, height: 844 })).newPage();
    await joinByCode(a, code, "Sara A.");
    await joinByCode(b, code, "Omar K.");
    if (people) {
      await expect(teacher.getByText("Sara A.").first()).toBeVisible({ timeout: 30_000 });
      await expect(teacher.getByText("Omar K.").first()).toBeVisible();
    }

    // start: the countdown, then the round with the timer
    await teacher.getByRole("button", { name: "Start" }).click();
    await expect(teacher.getByRole("timer")).toBeVisible({ timeout: 30_000 });
    await expect(a.getByRole("timer").first()).toBeVisible({ timeout: 30_000 });

    // both submit round 1; the projector leaderboard shows both with points
    await submitRound(a, sessionId, 0);
    await submitRound(b, sessionId, 0);
    if (people) {
      await expect(teacher.getByText("Sara A.").first()).toBeVisible();
      await expect(teacher.getByText("Omar K.").first()).toBeVisible();
    }
    await expect.poll(async () => teacher.locator(".ch-root").innerText(), { timeout: 30_000 }).toMatch(/[1-9]\d*\s*pts/i);

    // end the round, then finish: the champions podium
    await teacher.getByRole("button", { name: "End round" }).click();
    await expect(teacher.getByRole("heading", { name: /Standings after round 1/ })).toBeVisible({ timeout: 30_000 });
    await teacher.getByRole("button", { name: "Finish the challenge" }).click();
    await teacher.getByRole("button", { name: "Yes, finish" }).click();
    await expect(teacher.getByRole("list", { name: "Podium" })).toBeVisible({ timeout: 30_000 });
    if (people) await expect(teacher.getByText("Sara A.").first()).toBeVisible();
    await expect(a.getByRole("heading", { name: "Champions!" })).toBeVisible({ timeout: 30_000 });

    await Promise.all([teacherCtx.close(), a.context().close(), b.context().close()]);
  });
});
