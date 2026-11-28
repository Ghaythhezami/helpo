import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ChallengeView, JoinResult, SessionTeacherView, StudentPractice } from "@helpo/shared";
import { ChallengePlay } from "@/components/student/challenge-play";
import { resolvePath, joinLabel } from "@/components/student/join-flow";
import { openHref } from "@/components/student/practice-hub";
import { ShareDialogBody } from "@/components/teacher/share-dialog";
import { gameContent, lesson } from "@/test/fixtures";
import { mockFetch, renderWithProviders } from "@/test/utils";

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), refresh: jest.fn() }),
  usePathname: () => "/play",
  useSearchParams: () => new URLSearchParams(),
}));
jest.setTimeout(40000);
beforeEach(() => window.sessionStorage.clear());

const entry = (id: string, name: string, points: number, extra = {}) => ({ id, name, emoji: null, points, roundsDone: 1, finishedCurrentRound: false, lastTimeSec: null, ...extra });
const view = (extra: Partial<ChallengeView> & { lessonId?: string } = {}): ChallengeView => ({
  sessionId: "s1",
  lessonId: "l1",
  roundStartsAt: null,
  lessonTitle: "Photosynthesis",
  joinCode: "123456",
  mode: "TEAMS",
  status: "LOBBY",
  rounds: [{ game: "TRUE_FALSE", points: 50 }, { game: "SORT", points: 50 }],
  currentRound: -1,
  roundEndsAt: null,
  serverNow: new Date().toISOString(),
  roundSeconds: 120,
  joined: 5,
  leaderboard: [entry("t1", "Suns", 120, { emoji: "☀️" }), entry("t2", "Leaves", 80)],
  duels: null,
  you: { participantId: "p1", team: "t2", points: 40, rank: 2, opponent: null },
  ...extra,
});
const practice: StudentPractice = { className: "6B", open: [], lessons: [{ lessonId: "l1", title: "Photosynthesis", number: 1, quizQuestions: 3, games: ["TRUE_FALSE"], bestStars: 0 }] };
const me = (band: string) => ({ displayName: "Sara A.", className: "6B", band, settings: { soundsEnabled: false } });
const inSeconds = (s: number) => new Date(Date.now() + s * 1000).toISOString();

function routes(v: ChallengeView, band = "NAVIGATOR") {
  return {
    "GET /play/challenge/s1": () => ({ body: v }),
    "GET /play/me": () => ({ body: me(band) }),
    "GET /play/practice": () => ({ body: practice }),
    "GET /play/games/l1/TRUE_FALSE": () => ({ body: { lessonId: "l1", lessonTitle: "Photosynthesis", game: "TRUE_FALSE", content: gameContent, bestStars: 0 } }),
    "POST /play/challenge/s1/round": () => ({ body: { round: 0, points: 40, secondsLeft: 10, alreadySubmitted: false, totalPoints: 40 } }),
  };
}

describe("student live challenge", () => {
  it("lobby: tells the student which team they are in", async () => {
    mockFetch(routes(view()));
    renderWithProviders(<ChallengePlay sessionId="s1" />, { scope: "student" });
    expect(await screen.findByRole("heading", { name: /You're in team Leaves!/ })).toBeInTheDocument();
    expect(screen.getByText("5 joined")).toBeInTheDocument();
  });

  it("lobby: an individual challenge and a duel", async () => {
    mockFetch(routes(view({ mode: "INDIVIDUAL", you: { participantId: "p1", team: null, points: 0, rank: null, opponent: null } })));
    const { unmount } = renderWithProviders(<ChallengePlay sessionId="s1" />, { scope: "student" });
    expect(await screen.findByRole("heading", { name: "You're in!" })).toBeInTheDocument();
    unmount();
    mockFetch(routes(view({ mode: "DUEL", you: { participantId: "p1", team: null, points: 0, rank: null, opponent: "Omar K." } })));
    renderWithProviders(<ChallengePlay sessionId="s1" />, { scope: "student" });
    expect(await screen.findByRole("heading", { name: /Duel: you and Omar K\./ })).toBeInTheDocument();
  });

  it("a round: plays the game, shows the clock and posts the result once when the game finishes", async () => {
    const { calls } = mockFetch(routes(view({ status: "ROUND", currentRound: 0, roundEndsAt: inSeconds(60), lessonId: "l1" })));
    renderWithProviders(<ChallengePlay sessionId="s1" />, { scope: "student" });
    expect(await screen.findByRole("heading", { name: "True or false rush" })).toBeInTheDocument();
    expect(screen.getByRole("timer")).toBeInTheDocument();
    for (let i = 0; i < gameContent.statements.length; i++) {
      await userEvent.click(await screen.findByRole("button", { name: "True" }));
      await userEvent.click(await screen.findByRole("button", { name: "Next" }));
    }
    await userEvent.click(await screen.findByRole("button", { name: "See my results" }));
    await waitFor(() => expect(calls.filter((c) => c.method === "POST")).toHaveLength(1));
    const body = calls.find((c) => c.method === "POST")?.body as { round: number; total: number };
    expect(body.round).toBe(0);
    expect(body.total).toBe(gameContent.statements.length);
    expect(await screen.findByRole("heading", { name: "Round done!" })).toBeInTheDocument();
    expect(screen.getByText("Team Leaves is in place 2 of 2")).toBeInTheDocument();
  });

  it("a round: posts what was reached when the clock runs out, and finds the lesson by its title", async () => {
    const { calls } = mockFetch(routes(view({ status: "ROUND", currentRound: 0, roundEndsAt: inSeconds(-1), lessonId: "" })));
    renderWithProviders(<ChallengePlay sessionId="s1" />, { scope: "student" });
    await waitFor(() => expect(calls.some((c) => c.method === "POST")).toBe(true));
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
    expect(await screen.findByRole("heading", { name: "Round done!" })).toBeInTheDocument();
  });

  it("shows the 3-2-1 countdown until roundStartsAt, then the game", async () => {
    mockFetch(routes(view({ status: "ROUND", currentRound: 0, roundStartsAt: inSeconds(2), roundEndsAt: inSeconds(122) })));
    renderWithProviders(<ChallengePlay sessionId="s1" />, { scope: "student" });
    expect(await screen.findByRole("heading", { name: "True or false rush" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "True" })).not.toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "True" }, { timeout: 5000 })).toBeInTheDocument();
  });

  it("between rounds: an older student sees their own rank and points", async () => {
    window.sessionStorage.setItem("nibras:challenge:s1:0", "1");
    mockFetch(routes(view({ mode: "INDIVIDUAL", status: "BETWEEN", currentRound: 0, leaderboard: [entry("p2", "Omar K.", 90), entry("p1", "Sara A.", 40)], you: { participantId: "p1", team: null, points: 40, rank: 2, opponent: null } }), "STUDIO"));
    renderWithProviders(<ChallengePlay sessionId="s1" />, { scope: "student" });
    expect(await screen.findByRole("heading", { name: "Waiting for the next round" })).toBeInTheDocument();
    expect(await screen.findByText("You are in place 2 with 40 points")).toBeInTheDocument();
  });

  it("between rounds: an Explorer never sees an individual rank", async () => {
    window.sessionStorage.setItem("nibras:challenge:s1:0", "1");
    mockFetch(routes(view({ mode: "INDIVIDUAL", status: "BETWEEN", currentRound: 0, leaderboard: [entry("p2", "Omar K.", 90), entry("p1", "Sara A.", 40)], you: { participantId: "p1", team: null, points: 40, rank: 2, opponent: null } }), "EXPLORER"));
    renderWithProviders(<ChallengePlay sessionId="s1" />, { scope: "student" });
    expect(await screen.findByRole("heading", { name: "Waiting for the next round" })).toBeInTheDocument();
    await screen.findByText("Great effort. Every answer helps.");
    expect(screen.queryByText(/You are in place/)).not.toBeInTheDocument();
    expect(screen.queryByText("Omar K.")).not.toBeInTheDocument();
  });

  it("the final podium shows the champions and the student's team place", async () => {
    mockFetch(routes(view({ status: "FINISHED", currentRound: 1 })));
    renderWithProviders(<ChallengePlay sessionId="s1" />, { scope: "student" });
    expect(await screen.findByRole("heading", { name: "Champions!" })).toBeInTheDocument();
    expect(screen.getByText("Team Leaves finished in place 2.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to practice" })).toHaveAttribute("href", "/play");
  });

  it("the final screen thanks an Explorer without ranking them", async () => {
    mockFetch(routes(view({ mode: "INDIVIDUAL", status: "FINISHED", currentRound: 1, you: { participantId: "p1", team: null, points: 40, rank: 2, opponent: null } }), "EXPLORER"));
    renderWithProviders(<ChallengePlay sessionId="s1" />, { scope: "student" });
    expect(await screen.findByText("Thanks for playing. Well done!")).toBeInTheDocument();
  });

  it("renders in Arabic", async () => {
    mockFetch(routes(view()));
    renderWithProviders(<ChallengePlay sessionId="s1" />, { scope: "student", locale: "ar" });
    expect(await screen.findByRole("heading", { name: /أنت في فريق/ })).toBeInTheDocument();
  });
});

describe("reaching a challenge", () => {
  it("join and the hub send students to the challenge screen", async () => {
    const result: JoinResult = { participantId: "p", displayName: "Sara", sessionId: "s1", next: "challenge" };
    expect(await resolvePath(result)).toBe("/play/challenge/s1");
    expect(openHref({ sessionId: "s1", type: "CHALLENGE", joinCode: "1", lessonTitle: "x" }, [])).toBe("/play/challenge/s1");
    const t = (k: string) => k;
    expect(joinLabel({ sessionId: "s1", type: "CHALLENGE", game: null, lessonTitle: "x", joinCode: "1" }, t as never)).toBe("cs.join.challenge");
  });
});

const shared = (): SessionTeacherView =>
  ({ id: "se9", link: "http://x/join", qrSvg: "<svg/>", isOpen: true, expiresAt: null, leaderboard: "TEAMS", lessonId: "l1", type: "CHALLENGE", game: "SORT", games: [], status: "LOBBY", joinCode: "482913", namesHidden: true, currentQuestion: 0, questionCount: 0, revealed: false, joined: 0, classSize: 24, answeredCurrent: 0, notAnswered: [], question: null, distribution: null }) as unknown as SessionTeacherView;

describe("share: live challenge", () => {
  it("offers a third choice, defaults to the top three thinking games and creates a TEAMS challenge", async () => {
    const { calls } = mockFetch({ "POST /resources/r-GAME/share": () => ({ body: shared() }), "GET /sessions/se9": () => ({ body: shared() }) });
    renderWithProviders(<ShareDialogBody lesson={lesson({ checks: [] })} tab="GAME" />, { scope: "teacher" });
    await userEvent.click(screen.getByRole("button", { name: /Live challenge/ }));
    const rounds = screen.getByRole("group", { name: "Rounds" });
    const checked = within(rounds).getAllByRole("checkbox").filter((c) => (c as HTMLInputElement).checked);
    expect(checked).toHaveLength(3);
    expect(screen.getByRole("radio", { name: "Teams" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "2 min" })).toHaveAttribute("aria-checked", "true");
    await userEvent.click(screen.getByRole("radio", { name: "3 min" }));
    await userEvent.click(screen.getByRole("radio", { name: /Individual/ }));
    await userEvent.click(screen.getByRole("button", { name: "Create the challenge" }));
    await waitFor(() => expect(calls.some((c) => c.path === "/resources/r-GAME/share")).toBe(true));
    const body = calls.find((c) => c.path === "/resources/r-GAME/share")?.body as Record<string, unknown>;
    expect(body).toMatchObject({ mode: "CHALLENGE", rounds: ["SORT", "EQUATION", "ODD_ONE_OUT"], roundSeconds: 180, challengeMode: "INDIVIDUAL" });
    expect(await screen.findByRole("link", { name: "Open the arena" })).toHaveAttribute("href", "/app/challenge/se9");
  });

  it("limits the rounds to six and lets the teacher go back", async () => {
    mockFetch({});
    renderWithProviders(<ShareDialogBody lesson={lesson({ checks: [] })} tab="GAME" />, { scope: "teacher" });
    await userEvent.click(screen.getByRole("button", { name: /Live challenge/ }));
    const rounds = screen.getByRole("group", { name: "Rounds" });
    for (const box of within(rounds).getAllByRole("checkbox")) if (!(box as HTMLInputElement).checked && !(box as HTMLInputElement).disabled) await userEvent.click(box);
    expect(within(rounds).getAllByRole("checkbox").filter((c) => (c as HTMLInputElement).checked)).toHaveLength(6);
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("button", { name: /Live challenge/ })).toBeInTheDocument();
  });

  it("Explorer classes can only play in teams, with a one-line reason", async () => {
    mockFetch({});
    renderWithProviders(<ShareDialogBody lesson={lesson({ checks: [], band: "EXPLORER", grade: 3 })} tab="GAME" />, { scope: "teacher" });
    await userEvent.click(screen.getByRole("button", { name: /Live challenge/ }));
    expect(screen.getByRole("radio", { name: "Teams" })).toHaveAttribute("aria-checked", "true");
    const individual = screen.getByRole("radio", { name: /Individual/ });
    expect(individual).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(individual);
    expect(screen.getByRole("radio", { name: "Teams" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByText("Grades 2 to 5 play in teams, so nobody is ranked alone.")).toBeInTheDocument();
  });
});
