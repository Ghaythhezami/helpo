import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { GameKind, StudentPractice } from "@helpo/shared";
import { LessonQuest } from "@/components/student/lesson-quest";
import type { GameProps } from "@/components/student/game-bits";
import { gameContent } from "@/test/fixtures";
import { mockFetch, renderWithProviders } from "@/test/utils";

jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn() }), usePathname: () => "/play", useSearchParams: () => new URLSearchParams() }));
// the real games have their own tests; here a stop is a button that finishes with the result the test chose
let outcome = { total: 4, firstTryCorrect: 4, retriedCorrect: 0, wrongTries: 0, hintsUsed: 0 };
jest.mock("@/components/student/game-registry", () => ({
  GameStage: ({ kind, onFinish }: GameProps & { kind: GameKind }) => (
    <button type="button" onClick={() => onFinish(outcome)}>{`Finish ${kind}`}</button>
  ),
}));
jest.setTimeout(60000);
beforeEach(() => {
  outcome = { total: 4, firstTryCorrect: 4, retriedCorrect: 0, wrongTries: 0, hintsUsed: 0 };
});

const GAMES: GameKind[] = ["MATCH", "SORT", "QUIZ_BLOOM"]; // quest order: Sort it, Match it, Quiz bloom (the finale)
const practice = (games: GameKind[] = GAMES): StudentPractice => ({
  className: "6B",
  open: [],
  lessons: [{ lessonId: "l1", title: "Photosynthesis", number: 4, quizQuestions: 5, games, bestStars: 0 }],
});
const me = (band = "NAVIGATOR") => ({ displayName: "Sara A.", className: "6B", band, settings: { soundsEnabled: false } });

function routes(games: GameKind[] = GAMES, band = "NAVIGATOR") {
  const posts: unknown[] = [];
  const table: Record<string, (b: unknown) => { status?: number; body?: unknown }> = {
    "GET /play/practice": () => ({ body: practice(games) }),
    "GET /play/me": () => ({ body: me(band) }),
    "POST /play/games/result": (b) => {
      posts.push(b);
      return { body: { stars: 3, points: 100, xp: 10, personalBest: false, totalXp: 10, level: 1, xpIntoLevel: 10, badgeUnlocked: null, classGoal: { goalXp: 100, earnedXp: 10 } } };
    },
  };
  for (const g of games) table[`GET /play/games/l1/${g}`] = () => ({ body: { lessonId: "l1", lessonTitle: "Photosynthesis", game: g, content: { ...gameContent, quiz: [{ id: "q1", type: "mcq", prompt: "Q?", options: ["a", "b"], timeLimitSec: 20 }] }, bestStars: 0 } });
  return { table, posts };
}

const map = () => screen.getByRole("list", { name: "Quest map" });
const nodes = () => within(map()).getAllByRole("listitem");

describe("lesson quest", () => {
  it("opens on the map: the lesson, every stop in order, the first up next and the rest locked", async () => {
    mockFetch(routes().table);
    renderWithProviders(<LessonQuest lessonId="l1" />, { scope: "student" });
    expect(await screen.findByRole("heading", { name: "4. Photosynthesis" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Lesson quest" })).toBeInTheDocument();
    expect(nodes().map((n) => n.getAttribute("data-state"))).toEqual(["next", "locked", "locked"]);
    expect(nodes().map((n) => within(n).getByText(/^(Sort it|Match it|Quiz bloom)$/).textContent)).toEqual(["Sort it", "Match it", "Quiz bloom"]);
    expect(within(nodes()[2]).getByText(/Finale/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back" })).toHaveAttribute("href", "/play");
  });

  it("plays a stop, posts its result, shows the stop card and advances the map", async () => {
    const user = userEvent.setup();
    const { table, posts } = routes();
    const { calls } = mockFetch(table);
    renderWithProviders(<LessonQuest lessonId="l1" />, { scope: "student" });
    await user.click(await screen.findByRole("button", { name: "Start quest" }));
    expect(screen.getByText("Stop 1 of 3")).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Finish SORT" }));
    expect(await screen.findByRole("heading", { name: "Stop complete!" })).toBeInTheDocument();
    expect(posts).toEqual([{ lessonId: "l1", game: "SORT", total: 4, firstTryCorrect: 4, retriedCorrect: 0, wrongTries: 0, hintsUsed: 0 }]);
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
    expect(screen.getByText("34 of 34 points")).toBeInTheDocument();
    expect(nodes().map((n) => n.getAttribute("data-state"))).toEqual(["done", "next", "locked"]);
    await user.click(screen.getByRole("button", { name: "Next stop: Match it" }));
    expect(screen.getByText("Stop 2 of 3")).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Finish MATCH" })).toBeInTheDocument();
  });

  it("ends on the finale with the total of 100, stars, the recap, and plays again from the start", async () => {
    const user = userEvent.setup();
    mockFetch(routes().table);
    renderWithProviders(<LessonQuest lessonId="l1" />, { scope: "student" });
    await user.click(await screen.findByRole("button", { name: "Start quest" }));
    await user.click(await screen.findByRole("button", { name: "Finish SORT" }));
    await user.click(await screen.findByRole("button", { name: /Next stop/ }));
    outcome = { total: 4, firstTryCorrect: 0, retriedCorrect: 0, wrongTries: 4, hintsUsed: 0 };
    await user.click(await screen.findByRole("button", { name: "Finish MATCH" }));
    await user.click(await screen.findByRole("button", { name: /Next stop/ }));
    outcome = { total: 4, firstTryCorrect: 4, retriedCorrect: 0, wrongTries: 0, hintsUsed: 0 };
    await user.click(await screen.findByRole("button", { name: "Finish QUIZ_BLOOM" }));
    expect(await screen.findByRole("heading", { name: "Quest complete!" })).toBeInTheDocument();
    expect(screen.getByText("67 of 100 points")).toBeInTheDocument(); // 34 + 0 + 33
    expect(screen.getAllByRole("img", { name: "2 of 3 stars" })[0]).toBeInTheDocument();
    const recap = screen.getByRole("list", { name: "Your journey" });
    expect(within(recap).getAllByRole("listitem")).toHaveLength(3);
    expect(within(recap).getByText("34/34")).toBeInTheDocument();
    expect(within(recap).getByText("0/33")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to practice" })).toHaveAttribute("href", "/play");
    await user.click(screen.getByRole("button", { name: "Play again" }));
    expect(screen.getByText("Stop 1 of 3")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Finish SORT" })).toBeInTheDocument());
  });

  it("offers read-aloud and no clock to an Explorer", async () => {
    mockFetch(routes(["MATCH", "SORT", "QUIZ_BLOOM"], "EXPLORER").table);
    renderWithProviders(<LessonQuest lessonId="l1" />, { scope: "student" });
    expect(await screen.findByRole("heading", { name: "4. Photosynthesis" })).toBeInTheDocument();
    expect((await screen.findAllByRole("button", { name: /^Read aloud/ })).length).toBeGreaterThan(0);
    expect(screen.queryByText(/timer/i)).not.toBeInTheDocument();
  });

  it("says so when the lesson has fewer than two games", async () => {
    mockFetch(routes(["SORT"]).table);
    renderWithProviders(<LessonQuest lessonId="l1" />, { scope: "student" });
    expect(await screen.findByText("This lesson has no quest yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to practice" })).toHaveAttribute("href", "/play");
  });
});
