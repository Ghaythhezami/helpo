import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactNode } from "react";
import type { ChallengeEntry, ChallengeView } from "@helpo/shared";
import { FALLBACK_POLL_MS, qk } from "../queries";
import { setRealtimeManager, type RealtimeManager } from "../realtime";
import {
  MEDALS,
  clockSkewMs,
  currentGame,
  formatClock,
  isChallengeSession,
  medalFor,
  rankEntries,
  roundFraction,
  secondsLeft,
  useChallenge,
  useChallengeAction,
  useRoundClock,
  useSubmitRound,
} from "../challenge";
import { makeClient, mockFetch } from "@/test/utils";

const entry = (id: string, points: number, over: Partial<ChallengeEntry> = {}): ChallengeEntry => ({ id, name: id, emoji: null, points, roundsDone: 0, finishedCurrentRound: false, lastTimeSec: null, ...over });
const makeView = (over: Partial<ChallengeView> = {}): ChallengeView => ({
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

function fakeManager(initial: boolean) {
  let connected = initial;
  const listeners = new Set<() => void>();
  const subscribe = jest.fn((...args: unknown[]) => (args.length, () => undefined));
  const manager: RealtimeManager = {
    subscribe: subscribe as RealtimeManager["subscribe"],
    isConnected: () => connected,
    subscribeConnected: (l) => (listeners.add(l), () => void listeners.delete(l)),
    roomCount: () => 0,
    destroy: () => undefined,
  };
  return {
    manager,
    subscribe,
    set(v: boolean) {
      connected = v;
      for (const l of [...listeners]) l();
    },
  };
}

describe("challenge helpers", () => {
  it("measures the clock skew and tolerates garbage", () => {
    expect(clockSkewMs("2026-01-01T00:00:10.000Z", Date.parse("2026-01-01T00:00:04.000Z"))).toBe(6000);
    expect(clockSkewMs("nonsense", 123)).toBe(0);
  });

  it("counts whole seconds left against the server end time, corrected for skew", () => {
    const end = "2026-01-01T00:02:00.000Z";
    const now = Date.parse("2026-01-01T00:00:00.000Z");
    expect(secondsLeft(end, 0, now)).toBe(120);
    expect(secondsLeft(end, 0, now + 500)).toBe(120); // rounds up: 119.5 s shows 120
    expect(secondsLeft(end, 0, now + 1500)).toBe(119);
    expect(secondsLeft(end, 30_000, now)).toBe(90); // server clock 30 s ahead of this device
    expect(secondsLeft(end, 0, now + 999_000)).toBe(0);
    expect(secondsLeft(null, 0, now)).toBe(0);
    expect(secondsLeft("bad", 0, now)).toBe(0);
  });

  it("gives the ring fraction between 0 and 1", () => {
    expect(roundFraction(60, 120)).toBe(0.5);
    expect(roundFraction(200, 120)).toBe(1);
    expect(roundFraction(-3, 120)).toBe(0);
    expect(roundFraction(5, 0)).toBe(0);
  });

  it("formats the clock as m:ss", () => {
    expect(formatClock(125)).toBe("2:05");
    expect(formatClock(9)).toBe("0:09");
    expect(formatClock(0)).toBe("0:00");
    expect(formatClock(-4)).toBe("0:00");
    expect(formatClock(59.6)).toBe("1:00");
  });

  it("awards medals to the top three only", () => {
    expect(MEDALS).toHaveLength(3);
    expect([1, 2, 3].map(medalFor)).toEqual([MEDALS[0], MEDALS[1], MEDALS[2]]);
    expect(medalFor(0)).toBeNull();
    expect(medalFor(4)).toBeNull();
  });

  it("ranks with ties sharing a place (1, 1, 3)", () => {
    expect(rankEntries([entry("a", 90), entry("b", 90), entry("c", 40), entry("d", 40), entry("e", 10)]).map((r) => r.rank)).toEqual([1, 1, 3, 3, 5]);
    expect(rankEntries([])).toEqual([]);
    expect(rankEntries([entry("a", 0), entry("b", 0)]).map((r) => r.rank)).toEqual([1, 1]);
  });

  it("finds the game of the running round", () => {
    expect(currentGame(makeView())).toBeNull();
    expect(currentGame(makeView({ status: "ROUND", currentRound: 1 }))).toBe("SORT");
    expect(currentGame(makeView({ status: "FINISHED", currentRound: 7 }))).toBeNull();
  });

  it("recognises a challenge session", () => {
    expect(isChallengeSession({ type: "CHALLENGE" })).toBe(true);
    expect(isChallengeSession({ type: "LIVE_QUIZ", challenge: true })).toBe(true);
    expect(isChallengeSession({ type: "LIVE_QUIZ" })).toBe(false);
    expect(isChallengeSession({})).toBe(false);
  });
});

describe("useRoundClock", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("counts down from roundEndsAt with the server skew applied and stops at 0", () => {
    jest.setSystemTime(new Date("2026-01-01T12:00:00.000Z"));
    const received = Date.now();
    // The server is 20 s ahead of this device: serverNow = device + 20 s, the round ends 60 s after serverNow.
    const view = makeView({ status: "ROUND", currentRound: 0, serverNow: new Date(received + 20_000).toISOString(), roundEndsAt: new Date(received + 80_000).toISOString() });
    const { result } = renderHook(() => useRoundClock(view, received));
    expect(result.current).toBe(60);
    act(() => void jest.advanceTimersByTime(10_000));
    expect(result.current).toBe(50);
    act(() => void jest.advanceTimersByTime(55_000));
    expect(result.current).toBe(0);
  });

  it("recomputes when the tab comes back and is 0 outside a round", () => {
    jest.setSystemTime(new Date("2026-01-01T12:00:00.000Z"));
    const received = Date.now();
    const view = makeView({ status: "ROUND", currentRound: 0, serverNow: new Date(received).toISOString(), roundEndsAt: new Date(received + 30_000).toISOString() });
    const { result, rerender } = renderHook((v: ChallengeView | undefined) => useRoundClock(v, received), { initialProps: view as ChallengeView | undefined });
    expect(result.current).toBe(30);
    act(() => {
      jest.setSystemTime(Date.now() + 12_000); // timers are throttled in a hidden tab
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(result.current).toBe(18);
    rerender(makeView({ status: "BETWEEN", currentRound: 0, roundEndsAt: new Date(received + 30_000).toISOString() }));
    expect(result.current).toBe(0);
    rerender(undefined);
    expect(result.current).toBe(0);
  });
});

describe("challenge hooks", () => {
  let client: QueryClient;
  let previous: RealtimeManager | undefined;
  const wrapperFor = (c: QueryClient) => {
    const Wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: c }, children);
    return Wrapper;
  };
  beforeEach(() => {
    client = makeClient();
    previous = undefined;
  });
  afterEach(() => {
    if (previous) setRealtimeManager(previous);
    jest.useRealTimers();
  });
  const use = (m: RealtimeManager) => {
    const was = setRealtimeManager(m);
    previous ??= was;
  };

  it("teachers read /sessions/:id/challenge and subscribe to the session room", async () => {
    const fake = fakeManager(true);
    use(fake.manager);
    const { calls } = mockFetch({ "GET /sessions/s1/challenge": () => ({ body: makeView({ joined: 3 }) }) });
    const { result } = renderHook(() => useChallenge("s1", "teacher"), { wrapper: wrapperFor(client) });
    await waitFor(() => expect(result.current.data?.joined).toBe(3));
    expect(calls.map((c) => c.path)).toEqual(["/sessions/s1/challenge"]);
    expect(fake.subscribe).toHaveBeenCalledWith("session:s1", expect.any(Function));
  });

  it("students read /play/challenge/:id and an empty id stays idle", async () => {
    use(fakeManager(true).manager);
    const { calls } = mockFetch({ "GET /play/challenge/s1": () => ({ body: makeView({ you: { participantId: "p1", team: null, points: 0, rank: null, opponent: null } }) }) });
    const { result } = renderHook(() => useChallenge("s1", "student"), { wrapper: wrapperFor(client) });
    await waitFor(() => expect(result.current.data?.you?.participantId).toBe("p1"));
    expect(calls[0].path).toBe("/play/challenge/s1");
    const idle = renderHook(() => useChallenge("", "teacher"), { wrapper: wrapperFor(client) });
    expect(idle.result.current.fetchStatus).toBe("idle");
  });

  it("does not retry a 4xx", async () => {
    use(fakeManager(true).manager);
    const n = { c: 0 };
    mockFetch({ "GET /sessions/s1/challenge": () => ((n.c += 1), { status: 404, body: { title: "Not found", status: 404 } }) });
    const own = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    const { result } = renderHook(() => useChallenge("s1", "teacher"), { wrapper: wrapperFor(own) });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(n.c).toBe(1);
  });

  it("makes no request while the socket is connected and polls every 5 s once it drops", async () => {
    jest.useFakeTimers();
    const fake = fakeManager(true);
    use(fake.manager);
    const { calls } = mockFetch({ "GET /sessions/s1/challenge": () => ({ body: makeView() }) });
    renderHook(() => useChallenge("s1", "teacher"), { wrapper: wrapperFor(client) });
    await act(async () => void (await jest.advanceTimersByTimeAsync(10)));
    expect(calls).toHaveLength(1);
    await act(async () => void (await jest.advanceTimersByTimeAsync(60_000)));
    expect(calls).toHaveLength(1); // ZERO polling while connected

    act(() => fake.set(false));
    await act(async () => void (await jest.advanceTimersByTimeAsync(FALLBACK_POLL_MS * 4 + 50)));
    expect(calls.length - 1).toBeGreaterThanOrEqual(3);
    expect(calls.length - 1).toBeLessThanOrEqual(5);
  });

  it("polls every 5 s when realtime is off, but never once the challenge is FINISHED", async () => {
    jest.useFakeTimers();
    use(fakeManager(false).manager);
    const { calls } = mockFetch({ "GET /sessions/s1/challenge": () => ({ body: makeView({ status: "FINISHED" }) }) });
    renderHook(() => useChallenge("s1", "teacher"), { wrapper: wrapperFor(client) });
    await act(async () => void (await jest.advanceTimersByTimeAsync(30_000)));
    expect(calls).toHaveLength(1);
  });

  it("an action posts to /sessions/:id/challenge and writes the answer into the cache", async () => {
    use(fakeManager(true).manager);
    const { calls } = mockFetch({ "POST /sessions/s1/challenge": () => ({ body: makeView({ status: "ROUND", currentRound: 0 }) }) });
    const { result } = renderHook(() => useChallengeAction("s1"), { wrapper: wrapperFor(client) });
    await act(async () => void (await result.current.mutateAsync("start")));
    expect(calls[0]).toMatchObject({ method: "POST", path: "/sessions/s1/challenge", body: { action: "start" } });
    expect((client.getQueryData(qk.challenge("s1", "teacher")) as ChallengeView).status).toBe("ROUND");
  });

  it("an action that answers without a view invalidates the challenge queries instead", async () => {
    use(fakeManager(true).manager);
    mockFetch({ "POST /sessions/s1/challenge": () => ({ status: 204 }) });
    const spy = jest.spyOn(client, "invalidateQueries");
    const { result } = renderHook(() => useChallengeAction("s1"), { wrapper: wrapperFor(client) });
    await act(async () => void (await result.current.mutateAsync("reshuffleTeams")));
    expect(spy).toHaveBeenCalledWith({ queryKey: ["challenge", "s1"] });
  });

  it("a student posts a round, clamps total to at least 1 and caches the fresh view", async () => {
    use(fakeManager(true).manager);
    const { calls } = mockFetch({ "POST /play/challenge/s1/round": () => ({ body: makeView({ status: "BETWEEN" }) }) });
    const { result } = renderHook(() => useSubmitRound("s1"), { wrapper: wrapperFor(client) });
    await act(async () => void (await result.current.mutateAsync({ round: 0, result: { total: 0, firstTryCorrect: 0, retriedCorrect: 0, wrongTries: 2, hintsUsed: 1 } })));
    expect(calls[0].body).toEqual({ round: 0, total: 1, firstTryCorrect: 0, retriedCorrect: 0, wrongTries: 2, hintsUsed: 1 });
    expect((client.getQueryData(qk.challenge("s1", "student")) as ChallengeView).status).toBe("BETWEEN");
    mockFetch({ "POST /play/challenge/s1/round": () => ({ status: 204 }) });
    const spy = jest.spyOn(client, "invalidateQueries");
    await act(async () => void (await result.current.mutateAsync({ round: 1, result: { total: 4, firstTryCorrect: 4, retriedCorrect: 0, wrongTries: 0, hintsUsed: 0 } })));
    expect(spy).toHaveBeenCalledWith({ queryKey: ["challenge", "s1"] });
  });
});
