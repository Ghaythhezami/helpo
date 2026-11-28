import { GAME_KINDS, GAME_TEMPLATES, type GameKind } from "@helpo/shared";
import { initQuest, questReducer, questStars, questStops, questTotal, starsFor, stopDone, stopResult, type QuestAction, type QuestState } from "@/lib/games/quest";

const NAV = GAME_KINDS.filter((k) => GAME_TEMPLATES[k].bands.includes("NAVIGATOR"));

describe("questStops", () => {
  it("takes four games in thinking-first order, then the quiz as the finale", () => {
    const stops = questStops(NAV, "NAVIGATOR");
    expect(stops.map((s) => s.game)).toEqual(["SORT", "EQUATION", "ODD_ONE_OUT", "FILL_BLANK", "QUIZ_BLOOM"]);
    expect(stops.map((s) => s.finale)).toEqual([false, false, false, false, true]);
    expect(stops.reduce((n, s) => n + s.points, 0)).toBe(100);
  });
  it("skips memory when four other games exist, uses it when they do not", () => {
    expect(questStops(["MEMORY", "SORT", "EQUATION", "MATCH", "TRUE_FALSE"], "NAVIGATOR").map((s) => s.game)).toEqual(["SORT", "EQUATION", "MATCH", "TRUE_FALSE"]);
    expect(questStops(["MEMORY", "SORT", "MATCH"], "EXPLORER").map((s) => s.game)).toEqual(["SORT", "MATCH", "MEMORY"]);
  });
  it("ends on a fifth game when the quiz is not playable, whatever the input order", () => {
    const stops = questStops(["TRUE_FALSE", "MATCH", "SORT", "FILL_BLANK", "EQUATION", "ODD_ONE_OUT"], "STUDIO");
    expect(stops.map((s) => s.game)).toEqual(["SORT", "EQUATION", "ODD_ONE_OUT", "FILL_BLANK", "MATCH"]);
    expect(stops.at(-1)?.finale).toBe(true);
  });
  it("is empty below two stops and respects the band", () => {
    expect(questStops(["SORT"], "NAVIGATOR")).toEqual([]);
    expect(questStops(["QUIZ_BLOOM"], "NAVIGATOR")).toEqual([]);
    expect(questStops(["EQUATION", "SORT"], "EXPLORER")).toEqual([]); // Equation is not an Explorer game
  });
  it("splits 100 points evenly with the remainder on the first stops", () => {
    expect(questStops(["SORT", "MATCH", "QUIZ_BLOOM"], "NAVIGATOR").map((s) => s.points)).toEqual([34, 33, 33]);
  });
});

describe("stars", () => {
  it("rates shares of the points", () => {
    expect([0, 1, 49, 50, 79, 80, 100].map((p) => starsFor(p, 100))).toEqual([0, 1, 1, 2, 2, 3, 3]);
    expect(starsFor(5, 0)).toBe(0);
    expect(questStars(0)).toBe(0);
    expect(questStars(85)).toBe(3);
  });
});

describe("stopResult", () => {
  const stop = { game: "SORT" as GameKind, points: 25, finale: false };
  const r = { total: 4, firstTryCorrect: 2, retriedCorrect: 2, wrongTries: 3, hintsUsed: 1 };
  it("charges tries and hints for older bands but not for Explorers", () => {
    expect(stopResult(stop, r, false).points).toBeLessThan(stopResult(stop, r, true).points);
  });
  it("gives full points and three stars for a perfect stop, none for nothing", () => {
    expect(stopResult(stop, { ...r, firstTryCorrect: 4, retriedCorrect: 0, wrongTries: 0, hintsUsed: 0 }, false)).toMatchObject({ points: 25, stars: 3, game: "SORT" });
    expect(stopResult(stop, { total: 4, firstTryCorrect: 0, retriedCorrect: 0, wrongTries: 4, hintsUsed: 0 }, false)).toMatchObject({ points: 0, stars: 0 });
  });
});

describe("questReducer", () => {
  const stops = questStops(["SORT", "MATCH", "QUIZ_BLOOM"], "NAVIGATOR");
  const res = (i: number, points: number) => ({ game: stops[i].game, total: 4, firstTryCorrect: 4, retriedCorrect: 0, points, stars: 3 });
  const run = (...actions: QuestAction[]): QuestState => actions.reduce(questReducer, initQuest(stops));

  it("walks stop by stop to the finale", () => {
    let s = initQuest(stops);
    expect(s).toMatchObject({ started: false, current: 0, finished: false });
    expect(questReducer(s, { type: "finishStop", result: res(0, 30) })).toBe(s); // not started yet
    s = run({ type: "start" }, { type: "finishStop", result: res(0, 30) });
    expect(stopDone(s)).toBe(true);
    expect(questReducer(s, { type: "finishStop", result: res(0, 1) })).toBe(s); // a stop counts once
    s = questReducer(s, { type: "next" });
    expect(s.current).toBe(1);
    expect(stopDone(s)).toBe(false);
    s = run({ type: "start" }, { type: "finishStop", result: res(0, 30) }, { type: "next" }, { type: "finishStop", result: res(1, 33) }, { type: "next" }, { type: "finishStop", result: res(2, 20) });
    expect(s.finished).toBe(true);
    expect(stopDone(s)).toBe(false);
    expect(questTotal(s.results)).toBe(83);
    expect(questReducer(s, { type: "next" })).toBe(s);
  });
  it("ignores next before a stop is done, and restarts with a new run", () => {
    const started = run({ type: "start" });
    expect(questReducer(started, { type: "next" })).toBe(started);
    expect(questReducer(started, { type: "start" })).toBe(started);
    const again = questReducer(run({ type: "start" }, { type: "finishStop", result: res(0, 30) }), { type: "restart" });
    expect(again).toMatchObject({ started: true, current: 0, results: [], finished: false, run: 1 });
  });
  it("cannot start an empty quest", () => {
    expect(questReducer(initQuest([]), { type: "start" }).started).toBe(false);
  });
});
