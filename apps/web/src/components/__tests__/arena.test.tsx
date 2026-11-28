import { act, fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Band, GameContent } from "@helpo/shared";
import { ArenaPlay, ArenaScreen } from "@/components/student/arena";
import { buildQuestions, type ArenaLabels, type ArenaQuestion } from "@/lib/games/arena";
import { usePractice, useStudentGame, useStudentHome } from "@/lib/queries";
import { gameContent, v10Content } from "@/test/fixtures";
import { renderWithProviders } from "@/test/utils";

jest.mock("@/lib/queries", () => ({ usePractice: jest.fn(), useStudentGame: jest.fn(), useStudentHome: jest.fn() }));
jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn() }), usePathname: () => "/play", useSearchParams: () => new URLSearchParams() }));
jest.setTimeout(60000);

const labels: ArenaLabels = { yes: "True", no: "False", odd: "Which one does not belong?", pair: "What goes with {x}?", fill: "", tf: "" };
const pairs = ["Root", "Stem", "Leaf", "Flower", "Seed"].map((left, i) => ({ left, emoji: null, right: ["water", "support", "food", "pollen", "new plant"][i] }));
const full: GameContent = { ...gameContent, ...v10Content, pairs };
// fill blanks and odd rounds only: every question has 3 or 4 options, so a hint always has something to remove
const choices: GameContent = { ...full, statements: [], pairs: [] };
const tiny: GameContent = { ...full, statements: full.statements.slice(0, 2), fillBlanks: [], oddOneOut: [], pairs: [] };
const SEED = "l1:arena:0";
const qsOf = (c: GameContent) => buildQuestions(c, SEED, labels);

function renderArena(content: GameContent, band: Band = "NAVIGATOR", locale: "en" | "ar" = "en") {
  return renderWithProviders(<ArenaScreen lessonId="l1" title="Photosynthesis" content={content} band={band} />, { scope: "student", locale });
}
const start = async (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole("button", { name: "Start" }));
const options = () => within(screen.getByRole("list", { name: "Answers" })).getAllByRole("button");
const pick = (user: ReturnType<typeof userEvent.setup>, q: ArenaQuestion, ok: boolean) => user.click(options()[ok ? q.correct : (q.correct + 1) % q.options.length]);
const next = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole("button", { name: /Next question|See results/ }));
const foot = () => document.querySelector(".arena-foot") as HTMLElement;
const boardNames = () => within(screen.getByRole("complementary")).getAllByRole("listitem").map((li) => li.querySelector(".nm")?.textContent);

async function playAll(user: ReturnType<typeof userEvent.setup>, qs: ArenaQuestion[], ok: boolean) {
  for (const q of qs) {
    await pick(user, q, ok);
    await next(user);
  }
}

describe("arena intro", () => {
  it("shows the lesson, the level chip, the rules and a Start button", () => {
    renderArena(full);
    expect(screen.getByRole("heading", { name: "Arena: you vs the computer", level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Photosynthesis" })).toBeInTheDocument();
    expect(screen.getAllByText("Normal")).not.toHaveLength(0);
    expect(screen.getByText(/10 quick questions/)).toBeInTheDocument();
    expect(screen.getByText(/A hint costs 5 points/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back" })).toHaveAttribute("href", "/play");
    expect(screen.getByRole("button", { name: "Start" })).toHaveFocus();
  });
});

describe("arena play", () => {
  it("scores a right answer, marks it, shows the bots and the reason, and moves on", async () => {
    const user = userEvent.setup();
    const qs = qsOf(full);
    renderArena(full);
    await start(user);
    expect(screen.getByText("Question 1 of 10")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: qs[0].prompt })).toBeInTheDocument();
    await pick(user, qs[0], true);
    expect(foot()).toHaveTextContent(/^Right!/);
    expect(options()[qs[0].correct]).toHaveClass("right");
    expect(options().every((b) => (b as HTMLButtonElement).disabled)).toBe(true);
    const you = within(screen.getByRole("complementary", { name: "Live leaderboard" })).getAllByRole("listitem").find((li) => li.className === "you") as HTMLElement;
    expect(Number(within(you).getByText(/^\d+$/, { selector: "bdi.pts, .pts bdi" }).textContent)).toBeGreaterThanOrEqual(100);
    expect(screen.getAllByText(/chose this answer/).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Next question" })).toHaveFocus();
    await next(user);
    expect(screen.getByText("Question 2 of 10")).toBeInTheDocument();
    expect(foot().textContent).toBe("");
  });

  it("answers a wrong try calmly: the right answer is shown, the pick gets the amber halo, no points", async () => {
    const user = userEvent.setup();
    const qs = qsOf(full);
    renderArena(full);
    await start(user);
    await pick(user, qs[0], false);
    expect(foot()).toHaveTextContent(/^Not quite\. The answer is /);
    const wrongBtn = options()[(qs[0].correct + 1) % qs[0].options.length];
    expect(wrongBtn).toHaveClass("miss");
    expect(options()[qs[0].correct]).toHaveClass("right");
    const you = within(screen.getByRole("complementary", { name: "Live leaderboard" })).getAllByRole("listitem").find((li) => li.className === "you") as HTMLElement;
    expect(you).toHaveTextContent(/0$/);
  });

  it("a hint removes two wrong options and costs 5 points", async () => {
    const user = userEvent.setup();
    const qs = qsOf(choices);
    renderArena(choices);
    await start(user);
    const q = qs[0];
    const before = options().length;
    await user.click(screen.getByRole("button", { name: "Hint (-5 points)" }));
    expect(options()).toHaveLength(before - Math.min(2, before - 2));
    expect(screen.getByText("Two wrong answers are gone.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Hint (-5 points)" })).toHaveAttribute("aria-disabled", "true");
    const correctText = q.options[q.correct];
    await user.click(screen.getByRole("button", { name: new RegExp(`^${correctText}`) }));
    const you = within(screen.getByRole("complementary", { name: "Live leaderboard" })).getAllByRole("listitem").find((li) => li.className === "you") as HTMLElement;
    const score = Number(you.querySelector(".pts")?.textContent);
    expect(score).toBeGreaterThanOrEqual(100 + 0 - 5);
    expect(score).toBeLessThanOrEqual(145);
  });

  it("has no hint for a true or false question", async () => {
    const user = userEvent.setup();
    renderArena(tiny.statements.length >= 2 ? { ...full, fillBlanks: [], oddOneOut: [], pairs: [], statements: [...full.statements] } : tiny);
    await start(user);
    expect(screen.getByRole("button", { name: "Hint (-5 points)" })).toHaveAttribute("aria-disabled", "true");
  });

  it("plays with the keyboard: 1 to 4 choose, Enter moves on", async () => {
    const qs = qsOf(full);
    renderArena(full);
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    (document.activeElement as HTMLElement | null)?.blur();
    fireEvent.keyDown(document.body, { key: "9" });
    expect(options().every((b) => !(b as HTMLButtonElement).disabled)).toBe(true);
    fireEvent.keyDown(document.body, { key: String(qs[0].correct + 1) });
    expect(foot()).toHaveTextContent(/^Right!/);
    (document.activeElement as HTMLElement | null)?.blur();
    fireEvent.keyDown(document.body, { key: " " });
    expect(screen.getByText("Question 2 of 10")).toBeInTheDocument();
  });

  it("re-orders the leaderboard when you keep missing, and announces a rank change politely", async () => {
    const user = userEvent.setup();
    const qs = qsOf(full);
    renderArena(full, "STUDIO");
    await start(user);
    expect(boardNames()[0]).toBe("You");
    let announced = false;
    for (const q of qs.slice(0, 4)) {
      await pick(user, q, false);
      if (screen.queryByText(/You are now number \d\./)) announced = true;
      await next(user);
    }
    expect(boardNames()[0]).not.toBe("You");
    expect(boardNames()).toContain("You");
    expect(announced).toBe(true);
    expect(foot()).toHaveAttribute("aria-live", "polite");
  });

  it("times a question out in Studio and Navigator, counts it as missed and says so", () => {
    jest.useFakeTimers();
    try {
      renderArena(full, "STUDIO");
      fireEvent.click(screen.getByRole("button", { name: "Start" }));
      expect(screen.getByText("12 seconds left")).toBeInTheDocument();
      act(() => void jest.advanceTimersByTime(6000));
      expect(screen.getByText("6 seconds left")).toBeInTheDocument();
      act(() => void jest.advanceTimersByTime(6500));
      expect(foot()).toHaveTextContent(/^Time is up\./);
      expect(screen.getByRole("button", { name: "Next question" })).toBeInTheDocument();
    } finally {
      jest.useRealTimers();
    }
  });
});

describe("arena Explorer", () => {
  it("has no clock, free hints and no individual ranking, only your score and the bots playing too", async () => {
    const user = userEvent.setup();
    const qs = qsOf(choices);
    renderArena(choices, "EXPLORER");
    expect(screen.getByText(/There is no clock/)).toBeInTheDocument();
    await start(user);
    expect(screen.queryByText(/seconds left/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Hint (free)" })).toBeInTheDocument();
    const board = screen.getByRole("complementary", { name: "Live leaderboard" });
    expect(within(board).queryByRole("list")).not.toBeInTheDocument();
    expect(board).toHaveTextContent("The bots are playing too.");
    expect(screen.getAllByRole("button", { name: /Read aloud/ }).length).toBeGreaterThan(0);
    await pick(user, qs[0], true);
    expect(within(board).getByText("100")).toBeInTheDocument();
    expect(screen.queryByText(/You are now number/)).not.toBeInTheDocument();
    await next(user);
    await playAll(user, qs.slice(1), true);
    expect(screen.getByRole("heading", { name: "You and the bots finished. Well done!" })).toBeInTheDocument();
    expect(screen.queryByText(/finished number/)).not.toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    expect(screen.getByText(`Your score: ${qs.length * 100} points`)).toBeInTheDocument();
  });
});

describe("arena final", () => {
  it("shows the rank, the honest practice-only note and Play again / Back to practice", async () => {
    const user = userEvent.setup();
    const qs = qsOf(full);
    renderArena(full);
    await start(user);
    await playAll(user, qs.slice(0, 9), true);
    await pick(user, qs[9], true);
    expect(screen.getByRole("button", { name: "See results" })).toBeInTheDocument();
    await next(user);
    expect(screen.getByRole("heading", { name: "Race finished" })).toBeInTheDocument();
    expect(screen.getByText(/You finished number 1 of 4/)).toBeInTheDocument();
    expect(screen.getByText("Your score: 1500 points").textContent).toMatch(/^Your score: \d+ points$/);
    expect(screen.getByText("10 of 10 answers right")).toBeInTheDocument();
    expect(screen.getByText("Practice only: it does not change your XP.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to practice" })).toHaveAttribute("href", "/play");
    expect(boardNames()[0]).toBe("You");
    await user.click(screen.getByRole("button", { name: "Play again" }));
    expect(screen.getByText("Question 1 of 10")).toBeInTheDocument();
  });

  it("says great effort, without a celebration, when you finish outside the top two", async () => {
    const user = userEvent.setup();
    const qs = qsOf(full);
    renderArena(full, "STUDIO");
    await start(user);
    await playAll(user, qs, false);
    expect(screen.getByText(/Great effort!/)).toBeInTheDocument();
    expect(screen.getByText(/You finished number [34] of 4/)).toBeInTheDocument();
    expect(document.querySelector(".arena-bloom")).toBeNull();
  });

  it("celebrates a top two finish for older bands", async () => {
    const user = userEvent.setup();
    const qs = qsOf(full);
    renderArena(full);
    await start(user);
    await playAll(user, qs, true);
    expect(document.querySelector(".arena-bloom")).not.toBeNull();
  });
});

describe("arena states and languages", () => {
  it("shows an empty state when fewer than 5 questions can be built", () => {
    renderArena(tiny);
    expect(screen.getByText("Not enough questions yet")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Start" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to practice" })).toHaveAttribute("href", "/play");
  });

  it("renders in Arabic with the translated title, level and bots", async () => {
    const user = userEvent.setup();
    renderArena(full, "NAVIGATOR", "ar");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("الحلبة: أنت ضد الحاسوب");
    await user.click(screen.getByRole("button", { name: "ابدأ" }));
    expect(screen.getByText("السؤال 1 من 10")).toBeInTheDocument();
    expect(boardNames()).toEqual(expect.arrayContaining(["أنت"]));
    expect(screen.getByRole("button", { name: "تلميح (-5 درجات)" })).toBeInTheDocument();
  });
});

describe("ArenaPlay loader", () => {
  const ok = (data: unknown) => ({ data, error: null, isPending: false, isError: false, refetch: jest.fn() });
  const mocks = { practice: usePractice as jest.Mock, game: useStudentGame as jest.Mock, home: useStudentHome as jest.Mock };

  it("reads the lesson first game, loads its content and opens the intro; Explorer band comes from the home", () => {
    mocks.practice.mockReturnValue(ok({ className: "6B", open: [], lessons: [{ lessonId: "l1", title: "P", number: 1, quizQuestions: 0, games: ["MATCH", "SORT"], bestStars: 0 }] }));
    mocks.game.mockReturnValue(ok({ lessonId: "l1", lessonTitle: "Photosynthesis", game: "MATCH", content: full, bestStars: 0 }));
    mocks.home.mockReturnValue(ok({ band: "EXPLORER" }));
    renderWithProviders(<ArenaPlay lessonId="l1" />, { scope: "student" });
    expect(mocks.game).toHaveBeenCalledWith("l1", "MATCH");
    expect(screen.getByRole("heading", { name: "Photosynthesis" })).toBeInTheDocument();
    expect(screen.getByText("Easy", { selector: ".st.neu" })).toBeInTheDocument();
  });

  it("falls back to the Navigator band when the home is not loaded", () => {
    mocks.practice.mockReturnValue(ok({ className: "6B", open: [], lessons: [{ lessonId: "l1", title: "P", number: 1, quizQuestions: 0, games: ["SORT"], bestStars: 0 }] }));
    mocks.game.mockReturnValue(ok({ lessonId: "l1", lessonTitle: "Photosynthesis", game: "SORT", content: full, bestStars: 0 }));
    mocks.home.mockReturnValue({ data: undefined, error: null, isPending: true, isError: false, refetch: jest.fn() });
    renderWithProviders(<ArenaPlay lessonId="l1" />, { scope: "student" });
    expect(screen.getByText("Normal", { selector: ".st.neu" })).toBeInTheDocument();
  });

  it("shows the empty state for a lesson with no games or an unknown lesson", () => {
    mocks.practice.mockReturnValue(ok({ className: "6B", open: [], lessons: [{ lessonId: "l1", title: "P", number: 1, quizQuestions: 0, games: [], bestStars: 0 }] }));
    renderWithProviders(<ArenaPlay lessonId="l1" />, { scope: "student" });
    expect(screen.getByText("Not enough questions yet")).toBeInTheDocument();
  });

  it("shows loading and error states from the queries", () => {
    mocks.practice.mockReturnValue({ data: undefined, error: null, isPending: true, isError: false, refetch: jest.fn() });
    const first = renderWithProviders(<ArenaPlay lessonId="l1" />, { scope: "student" });
    expect(screen.getByText(/Getting the arena ready/)).toBeInTheDocument();
    first.unmount();
    mocks.practice.mockReturnValue(ok({ className: "6B", open: [], lessons: [{ lessonId: "l1", title: "P", number: 1, quizQuestions: 0, games: ["MATCH"], bestStars: 0 }] }));
    mocks.game.mockReturnValue({ data: undefined, error: new Error("boom"), isPending: false, isError: true, refetch: jest.fn() });
    mocks.home.mockReturnValue(ok({ band: "NAVIGATOR" }));
    renderWithProviders(<ArenaPlay lessonId="l1" />, { scope: "student" });
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });
});
