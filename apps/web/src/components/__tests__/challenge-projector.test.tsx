import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { ChallengeEntry, ChallengeView } from "@helpo/shared";
import { ChallengeProjector } from "@/components/challenge/projector";
import { MEDALS } from "@/lib/challenge";
import { qk } from "@/lib/queries";
import { setRealtimeManager, type RealtimeManager } from "@/lib/realtime";
import { makeClient, mockFetch, renderWithProviders } from "@/test/utils";

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), refresh: jest.fn() }),
  usePathname: () => "/app/challenge/s1",
  useSearchParams: () => new URLSearchParams(),
}));
// qrcode needs TextEncoder, which jsdom lacks: draw a stand-in that carries the link.
jest.mock("qrcode", () => ({ __esModule: true, default: { toString: jest.fn(async (link: string) => `<svg viewBox="0 0 1 1" data-link="${link}"></svg>`) } }));
jest.setTimeout(30000);

const entry = (id: string, points: number, over: Partial<ChallengeEntry> = {}): ChallengeEntry => ({ id, name: id.toUpperCase(), emoji: null, points, roundsDone: 0, finishedCurrentRound: false, lastTimeSec: null, ...over });
const view = (over: Partial<ChallengeView> & { lessonId?: string } = {}): ChallengeView & { lessonId?: string } => ({
  sessionId: "s1",
  lessonId: "l1",
  roundStartsAt: null,
  lessonTitle: "Photosynthesis",
  joinCode: "482913",
  mode: "INDIVIDUAL",
  status: "LOBBY",
  rounds: [
    { game: "MATCH", points: 30 },
    { game: "SORT", points: 30 },
  ],
  currentRound: -1,
  roundEndsAt: null,
  serverNow: new Date().toISOString(),
  roundSeconds: 120,
  joined: 0,
  leaderboard: [],
  duels: null,
  you: null,
  ...over,
});
const round = (over: Partial<ChallengeView> = {}) => view({ status: "ROUND", currentRound: 0, roundEndsAt: new Date(Date.now() + 90_000).toISOString(), roundSeconds: 120, joined: 3, ...over });

function fakeManager(initial: boolean) {
  let connected = initial;
  const listeners = new Set<() => void>();
  const manager: RealtimeManager = {
    subscribe: (() => () => undefined) as RealtimeManager["subscribe"],
    isConnected: () => connected,
    subscribeConnected: (l) => (listeners.add(l), () => void listeners.delete(l)),
    roomCount: () => 0,
    destroy: () => undefined,
  };
  return { manager, set: (v: boolean) => ((connected = v), listeners.forEach((l) => l())) };
}

let previous: RealtimeManager | undefined;
beforeEach(() => {
  previous = setRealtimeManager(fakeManager(true).manager);
});
afterEach(() => {
  if (previous) setRealtimeManager(previous);
  jest.useRealTimers();
  delete (document as { fullscreenEnabled?: boolean }).fullscreenEnabled;
});

/** A GET that serves the current view and a POST that records the action and moves to `next(action)`. */
function server(initial: ChallengeView & { lessonId?: string }, next?: (action: string) => ChallengeView) {
  const state = { current: initial };
  const mock = mockFetch({
    "GET /sessions/s1/challenge": () => ({ body: state.current }),
    "POST /sessions/s1/challenge": (body) => {
      const action = (body as { action: string }).action;
      if (next) state.current = next(action);
      return { body: state.current };
    },
  });
  return { state, ...mock, actions: () => mock.calls.filter((c) => c.method === "POST").map((c) => (c.body as { action: string }).action) };
}

const mount = (locale: "en" | "ar" = "en", client = makeClient()) => ({ client, ...renderWithProviders(<ChallengeProjector sessionId="s1" />, { scope: "teacher", locale, client }) });

describe("lobby", () => {
  it("shows the code, the QR link, the mode summary and the players who joined as chips", async () => {
    server(view({ joined: 2, leaderboard: [entry("sara", 0, { name: "Sara A.", emoji: "x" }), entry("omar", 0, { name: "Omar K." })], lessonId: "l9" }));
    mount();
    expect(await screen.findByRole("heading", { name: "Waiting for players" })).toBeInTheDocument();
    expect(screen.getAllByText("482913").length).toBeGreaterThan(0);
    expect(screen.getByText("Photosynthesis")).toBeInTheDocument();
    expect(screen.getByText("2 joined")).toBeInTheDocument();
    expect(screen.getByText("Everyone for themselves · 2 rounds · 2:00 each")).toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: "Rounds" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Match it", "Sort it"]);
    expect(screen.getByText("Sara A.")).toBeInTheDocument();
    expect(screen.getByText("Omar K.")).toBeInTheDocument();
    expect(screen.getByText(/open .*\/join and type the code/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Exit" })).toHaveAttribute("href", "/app/lessons/l9");
    await waitFor(() => expect(screen.getByRole("img", { name: "QR code to join the challenge" }).querySelector("svg")).toHaveAttribute("data-link", `${window.location.origin}/join?code=482913`));
    expect(screen.queryByRole("button", { name: "Shuffle teams" })).not.toBeInTheDocument();
  });

  it("shows team cards and the shuffle button only in TEAMS mode, which posts reshuffleTeams", async () => {
    const s = server(view({ mode: "TEAMS", joined: 6, leaderboard: [entry("t1", 0, { name: "Suns" }), entry("t2", 0, { name: "Moons" })] }));
    mount();
    expect(await screen.findByText("Suns")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Teams/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Shuffle teams" }));
    await waitFor(() => expect(s.actions()).toEqual(["reshuffleTeams"]));
  });

  it("keeps Start disabled until someone joined and says why", async () => {
    const s = server(view({ joined: 0 }));
    mount();
    const start = await screen.findByRole("button", { name: "Start" });
    expect(start).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByText("Waiting for at least 1 to join")).toBeInTheDocument();
    expect(screen.getByText("Nobody here yet. Ask the class to join with the code.")).toBeInTheDocument();
    fireEvent.click(start);
    expect(s.actions()).toEqual([]);
  });

  it("a duel needs two players", async () => {
    server(view({ mode: "DUEL", joined: 1, leaderboard: [entry("a", 0)] }));
    mount();
    expect(await screen.findByRole("button", { name: "Start" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByText("Waiting for at least 2 to join")).toBeInTheDocument();
  });

  it("a single round is summarised in the singular", async () => {
    server(view({ rounds: [{ game: "MATCH", points: 30 }], joined: 1, leaderboard: [entry("a", 0)] }));
    mount();
    expect(await screen.findByText("Everyone for themselves · 1 round · 2:00")).toBeInTheDocument();
  });
});

describe("start and the countdown", () => {
  it("posts start, shows 3-2-1-Go once, then the round with its timer; focus lands on the primary control", async () => {
    jest.useFakeTimers();
    const s = server(view({ joined: 2, leaderboard: [entry("a", 0), entry("b", 0)] }), () => round({ leaderboard: [entry("a", 0), entry("b", 0)] }));
    mount();
    const settle = (ms = 50) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));
    await settle();
    const start = screen.getByRole("button", { name: "Start" });
    expect(start).toHaveFocus();
    fireEvent.click(start);
    await settle();
    expect(s.actions()).toEqual(["start"]);
    expect(screen.getByText("Round 1 started")).toBeInTheDocument();
    expect(screen.getByText("Round starts in 3")).toBeInTheDocument();
    await settle(800);
    expect(screen.getByText("Round starts in 2")).toBeInTheDocument();
    await settle(800);
    await settle(800);
    expect(screen.getAllByText("Go!").length).toBeGreaterThan(0);
    await settle(800);
    expect(screen.queryByText("Go!")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Round 1 of 2: Match it" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "End round" })).toHaveFocus();
  });
});

describe("a round", () => {
  it("counts down from roundEndsAt with the server's clock skew corrected (server 20 s ahead)", async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-03-01T10:00:00.000Z"));
    const T = Date.now();
    server(view({ status: "ROUND", currentRound: 0, joined: 2, serverNow: new Date(T + 20_000).toISOString(), roundEndsAt: new Date(T + 20_000 + 90_000).toISOString(), leaderboard: [entry("a", 10)] }));
    mount();
    await act(async () => void (await jest.advanceTimersByTimeAsync(50)));
    expect(screen.getByRole("timer")).toHaveTextContent("1:30");
    expect(screen.getByRole("timer")).toHaveAttribute("aria-label", "Time left: 1:30");
    await act(async () => void (await jest.advanceTimersByTimeAsync(30_000)));
    expect(screen.getByRole("timer")).toHaveTextContent("1:00");
    expect(screen.getByRole("timer")).toHaveAttribute("aria-label", "Time left: 1:00"); // announced at a 10 s mark
    await act(async () => void (await jest.advanceTimersByTimeAsync(3_000)));
    expect(screen.getByRole("timer")).toHaveTextContent("0:57");
    expect(screen.getByRole("timer")).toHaveAttribute("aria-label", "Time left: 1:00"); // no chatter between marks
  });

  it("shows the leaderboard with medals for the top three and finished counts, and reorders when scores change", async () => {
    const entries = [entry("ann", 40, { finishedCurrentRound: true }), entry("bob", 30), entry("cy", 20, { finishedCurrentRound: true }), entry("dee", 10)];
    server(round({ leaderboard: entries, joined: 4 }));
    const { client } = mount();
    const list = await screen.findByRole("list", { name: "Leaderboard" });
    const names = () => within(list).getAllByRole("listitem").map((li) => li.querySelector(".ch-name")?.textContent);
    expect(names()).toEqual(["ANN", "BOB", "CY", "DEE"]);
    expect(screen.getByText("2 of 4 done")).toBeInTheDocument();
    const rows = within(list).getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent(MEDALS[0]);
    expect(rows[1]).toHaveTextContent(MEDALS[1]);
    expect(rows[2]).toHaveTextContent(MEDALS[2]);
    expect(rows[3].textContent).not.toMatch(new RegExp(MEDALS.join("|")));
    expect(within(rows[0]).getByText("finished this round")).toBeInTheDocument();

    act(() => void client.setQueryData(qk.challenge("s1", "teacher"), round({ joined: 4, leaderboard: [entry("dee", 55, { finishedCurrentRound: true }), entry("ann", 40, { finishedCurrentRound: true }), entry("bob", 30), entry("cy", 20, { finishedCurrentRound: true })] })));
    await waitFor(() => expect(names()).toEqual(["DEE", "ANN", "BOB", "CY"]));
    expect(within(list).getAllByRole("listitem")[0]).toHaveTextContent(MEDALS[0]);
    expect(screen.getByText("3 of 4 done")).toBeInTheDocument();
  });

  it("shows each finished entry's completion time as an m:ss pill with an accessible label", async () => {
    server(round({ leaderboard: [entry("ann", 40, { finishedCurrentRound: true, lastTimeSec: 42 }), entry("bob", 30)], joined: 2 }));
    mount();
    const list = await screen.findByRole("list", { name: "Leaderboard" });
    const rows = within(list).getAllByRole("listitem");
    const pill = within(rows[0]).getByLabelText("finished in 42 seconds");
    expect(pill).toHaveTextContent("0:42");
    expect(within(rows[1]).queryByLabelText(/finished in/)).toBeNull();
  });

  it("TEAMS rounds show team totals and DUEL rounds show head-to-head bars", async () => {
    server(round({ mode: "TEAMS", leaderboard: [entry("t1", 80, { name: "Suns" }), entry("t2", 60, { name: "Moons" })] }));
    const first = mount();
    expect(await screen.findByText("Suns")).toBeInTheDocument();
    expect(screen.getByText("80")).toBeInTheDocument();
    first.unmount();

    const a = entry("a", 30, { name: "Ann" });
    const b = entry("b", 50, { name: "Bob" });
    server(round({ mode: "DUEL", leaderboard: [b, a], duels: [{ a, b }] }));
    mount();
    const duels = await screen.findByRole("list", { name: "Head to head" });
    expect(within(duels).getByText("Ann")).toBeInTheDocument();
    expect(within(duels).getByText("Bob")).toBeInTheDocument();
  });

  it("End round posts endRound and announces the round is over", async () => {
    const s = server(round({ leaderboard: [entry("a", 10)] }), () => view({ status: "BETWEEN", currentRound: 0, leaderboard: [entry("a", 10)] }));
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "End round" }));
    await waitFor(() => expect(s.actions()).toEqual(["endRound"]));
    expect(await screen.findByText("Round 1 over")).toBeInTheDocument();
  });

  it("Finish the challenge asks for confirmation, can be cancelled, then posts finish", async () => {
    const s = server(round({ leaderboard: [entry("a", 10)] }), () => view({ status: "FINISHED", currentRound: 1, leaderboard: [entry("a", 10)] }));
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Finish the challenge" }));
    expect(screen.getByText("Finish now? The scores so far decide the champions.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "End round" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "End round" })).toBeInTheDocument();
    expect(s.actions()).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Finish the challenge" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, finish" }));
    await waitFor(() => expect(s.actions()).toEqual(["finish"]));
    expect(await screen.findByRole("heading", { name: "Champions" })).toBeInTheDocument();
  });

  it("ends the round by itself once the clock hits zero (once, even if the server is slow)", async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-03-01T10:00:00.000Z"));
    const T = Date.now();
    const s = server(view({ status: "ROUND", currentRound: 0, joined: 1, serverNow: new Date(T).toISOString(), roundEndsAt: new Date(T + 3_000).toISOString(), leaderboard: [entry("a", 5)] }));
    mount();
    await act(async () => void (await jest.advanceTimersByTimeAsync(50)));
    expect(s.actions()).toEqual([]);
    await act(async () => void (await jest.advanceTimersByTimeAsync(3_500)));
    expect(s.actions()).toEqual(["endRound"]);
    await act(async () => void (await jest.advanceTimersByTimeAsync(5_000)));
    expect(s.actions()).toEqual(["endRound"]);
    expect(screen.getByRole("timer")).toHaveAttribute("aria-label", "Time is up");
  });

  it("shows an error line with a retry when an action fails", async () => {
    let fail = true;
    const calls: string[] = [];
    mockFetch({
      "GET /sessions/s1/challenge": () => ({ body: round({ leaderboard: [entry("a", 10)] }) }),
      "POST /sessions/s1/challenge": (body) => {
        calls.push((body as { action: string }).action);
        return fail ? { status: 500, body: { title: "Boom", status: 500, detail: "Server hiccup" } } : { body: view({ status: "BETWEEN", currentRound: 0, leaderboard: [entry("a", 10)] }) };
      },
    });
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "End round" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/That did not work/);
    fail = false;
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(calls).toEqual(["endRound", "endRound"]));
    expect(await screen.findByRole("heading", { name: "Standings after round 1" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("between rounds and the end", () => {
  it("BETWEEN shows the standings, what is next and Next round", async () => {
    const s = server(view({ status: "BETWEEN", currentRound: 0, joined: 2, leaderboard: [entry("a", 50), entry("b", 20)] }), () => round({ currentRound: 1 }));
    mount();
    expect(await screen.findByRole("heading", { name: "Standings after round 1" })).toBeInTheDocument();
    expect(screen.getByText("Next: Sort it")).toBeInTheDocument();
    const next = screen.getByRole("button", { name: "Next round" });
    expect(next).toHaveFocus();
    fireEvent.click(next);
    await waitFor(() => expect(s.actions()).toEqual(["nextRound"]));
  });

  it("on the last round the primary button reads Show the champions and posts finish", async () => {
    const s = server(view({ status: "BETWEEN", currentRound: 1, joined: 2, leaderboard: [entry("a", 50), entry("b", 20)] }), () => view({ status: "FINISHED", currentRound: 1, leaderboard: [entry("a", 50), entry("b", 20)] }));
    mount();
    const button = await screen.findByRole("button", { name: "Show the champions" });
    expect(screen.queryByRole("button", { name: "Next round" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Finish the challenge" })).not.toBeInTheDocument();
    fireEvent.click(button);
    await waitFor(() => expect(s.actions()).toEqual(["finish"]));
    expect(await screen.findByRole("heading", { name: "Champions" })).toBeInTheDocument();
    expect(screen.getByText("The challenge is over. Winners: A")).toBeInTheDocument();
  });

  it("BETWEEN in DUEL mode shows the bars", async () => {
    const a = entry("a", 30, { name: "Ann" });
    const b = entry("b", 30, { name: "Bob" });
    server(view({ status: "BETWEEN", currentRound: 0, mode: "DUEL", joined: 2, leaderboard: [a, b], duels: [{ a, b }] }));
    mount();
    expect(await screen.findByRole("list", { name: "Head to head" })).toBeInTheDocument();
  });

  it("FINISHED shows the podium with team names for TEAMS, no run controls and a way back; the winners are announced", async () => {
    const teams = [entry("t1", 120, { name: "Suns" }), entry("t2", 90, { name: "Moons" }), entry("t3", 40, { name: "Stars" })];
    server(view({ status: "BETWEEN", currentRound: 1, mode: "TEAMS", joined: 6, leaderboard: teams }), () => view({ status: "FINISHED", currentRound: 1, mode: "TEAMS", joined: 6, leaderboard: teams }));
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Show the champions" }));
    const podium = await screen.findByRole("list", { name: "Podium" });
    expect(within(podium).getAllByRole("listitem")).toHaveLength(3);
    expect(within(podium).getByText("Suns")).toBeInTheDocument();
    expect(within(podium).getByText("Moons")).toBeInTheDocument();
    expect(within(podium).getByText("Stars")).toBeInTheDocument();
    expect(within(podium).getAllByText("Team")).toHaveLength(3);
    expect(screen.getByText("The challenge is over. Winners: Suns")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Start|Next round|End round|Finish/ })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to lessons" })).toHaveAttribute("href", "/app");
  });

  it("FINISHED when the page is opened late shows the podium, and nobody scoring means no winners line", async () => {
    server(round({ leaderboard: [entry("a", 0)] }), () => view({ status: "FINISHED", currentRound: 1, joined: 1, leaderboard: [entry("a", 0)] }));
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Finish the challenge" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, finish" }));
    await screen.findByRole("list", { name: "Podium" });
    expect(screen.getByText("The challenge is over")).toBeInTheDocument();
    expect(screen.queryByText(/Winners/)).not.toBeInTheDocument();
  });
});

describe("live updates", () => {
  it("makes no request while the realtime socket is connected and polls every 5 s once it is down", async () => {
    jest.useFakeTimers();
    const fake = fakeManager(true);
    setRealtimeManager(fake.manager);
    const s = server(view({ joined: 1, leaderboard: [entry("a", 0)] }));
    mount();
    await act(async () => void (await jest.advanceTimersByTimeAsync(50)));
    const gets = () => s.calls.filter((c) => c.method === "GET").length;
    expect(gets()).toBe(1);
    await act(async () => void (await jest.advanceTimersByTimeAsync(60_000)));
    expect(gets()).toBe(1);
    act(() => fake.set(false));
    await act(async () => void (await jest.advanceTimersByTimeAsync(15_100)));
    expect(gets()).toBeGreaterThanOrEqual(3);
    expect(gets()).toBeLessThanOrEqual(5);
  });
});

describe("fullscreen", () => {
  const install = () => {
    Object.defineProperty(document, "fullscreenEnabled", { configurable: true, value: true });
    let el: Element | null = null;
    Object.defineProperty(document, "fullscreenElement", { configurable: true, get: () => el });
    const request = jest.fn(async function (this: Element) {
      // eslint-disable-next-line @typescript-eslint/no-this-alias -- the mock stands in for Element.requestFullscreen
      el = this;
      document.dispatchEvent(new Event("fullscreenchange"));
    });
    const exit = jest.fn(async () => {
      el = null;
      document.dispatchEvent(new Event("fullscreenchange"));
    });
    (HTMLElement.prototype as unknown as { requestFullscreen: unknown }).requestFullscreen = request;
    (document as unknown as { exitFullscreen: unknown }).exitFullscreen = exit;
    return { request, exit };
  };
  afterEach(() => {
    delete (HTMLElement.prototype as unknown as { requestFullscreen?: unknown }).requestFullscreen;
    delete (document as unknown as { fullscreenElement?: unknown }).fullscreenElement;
  });

  it("has no button where the browser has no fullscreen", async () => {
    server(view());
    mount();
    await screen.findByRole("heading", { name: "Waiting for players" });
    expect(screen.queryByRole("button", { name: "Full screen" })).not.toBeInTheDocument();
  });

  it("toggles from the button and from the F key, with aria-pressed following the state", async () => {
    const { request, exit } = install();
    server(view());
    mount();
    const button = await screen.findByRole("button", { name: "Full screen" });
    expect(button).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(button);
    await waitFor(() => expect(button).toHaveAttribute("aria-pressed", "true"));
    expect(request).toHaveBeenCalledTimes(1);
    expect(document.fullscreenElement).toHaveClass("ch-root");
    fireEvent.keyDown(window, { key: "f" });
    await waitFor(() => expect(button).toHaveAttribute("aria-pressed", "false"));
    expect(exit).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(window, { key: "F" });
    await waitFor(() => expect(button).toHaveAttribute("aria-pressed", "true"));
    fireEvent.keyDown(window, { key: "f", ctrlKey: true });
    fireEvent.keyDown(window, { key: "x" });
    expect(request).toHaveBeenCalledTimes(2);
  });
});

describe("loading, errors and languages", () => {
  it("shows an error with a retry when the challenge cannot be read, and the Exit link meanwhile", async () => {
    let ok = false;
    mockFetch({ "GET /sessions/s1/challenge": () => (ok ? { body: view() } : { status: 500, body: { title: "Boom", status: 500 } }) });
    mount();
    expect(screen.getByRole("link", { name: "Exit" })).toHaveAttribute("href", "/app");
    const alert = await screen.findByRole("alert", undefined, { timeout: 5000 });
    ok = true;
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "Waiting for players" })).toBeInTheDocument();
  });

  it("renders the lobby and a round in Arabic with right-to-left direction", async () => {
    server(view({ joined: 1, leaderboard: [entry("a", 0, { name: "سارة" })] }));
    const first = mount("ar");
    expect(await screen.findByRole("heading", { name: "في انتظار اللاعبين" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "ابدأ" })).toBeInTheDocument();
    expect(screen.getByText("سارة")).toBeInTheDocument();
    expect(document.querySelector(".ch-root")).toHaveAttribute("dir", "rtl");
    first.unmount();

    server(round({ leaderboard: [entry("a", 12, { name: "سارة" })], joined: 1 }));
    mount("ar");
    expect(await screen.findByRole("heading", { name: /الجولة 1 من 2/ })).toBeInTheDocument();
    expect(screen.getByRole("timer")).toHaveAttribute("aria-label", expect.stringContaining("الوقت المتبقي"));
    expect(screen.getByRole("button", { name: "إنهاء الجولة" })).toBeInTheDocument();
  });
});
