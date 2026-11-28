import { GAME_KINDS, GAME_TEMPLATES, gamePoints, splitGamePoints, type Band, type GameKind } from "@helpo/shared";
import type { GameResult } from "./result";

/** Lesson quest: a lesson's games as stops on one path, the quiz (or the last game) as the finale, 100 points in all. */
export const QUEST_MAX_GAMES = 4;
export const QUEST_MIN_STOPS = 2;

export interface QuestStop {
  game: GameKind;
  /** This stop's share of the 100 points. */
  points: number;
  finale: boolean;
}

export interface StopResult {
  game: GameKind;
  total: number;
  firstTryCorrect: number;
  retriedCorrect: number;
  /** Points won at this stop (0 to the stop's share). */
  points: number;
  stars: number;
}

/** 0 to 3 stars for a share of the points (0 when nothing was won). */
export function starsFor(points: number, max: number): number {
  if (points <= 0 || max <= 0) return 0;
  const ratio = points / max;
  return ratio >= 0.8 ? 3 : ratio >= 0.5 ? 2 : 1;
}

/** Stars for the whole quest out of 100 points. */
export function questStars(total: number): number {
  return starsFor(total, 100);
}

/**
 * Up to four game stops in GAME_KINDS order (thinking games first), then Quiz bloom as the finale when it is playable
 * (otherwise a fifth game). Memory only joins when fewer than four other games exist. Fewer than two stops is no quest.
 */
export function questStops(playable: readonly GameKind[], band: Band): QuestStop[] {
  const ok = GAME_KINDS.filter((k) => playable.includes(k) && GAME_TEMPLATES[k].bands.includes(band));
  const quiz = ok.includes("QUIZ_BLOOM");
  const rest = ok.filter((k) => k !== "QUIZ_BLOOM");
  const noMemory = rest.filter((k) => k !== "MEMORY");
  const pool = noMemory.length >= QUEST_MAX_GAMES ? noMemory : rest;
  const games: GameKind[] = quiz ? [...pool.slice(0, QUEST_MAX_GAMES), "QUIZ_BLOOM"] : pool.slice(0, QUEST_MAX_GAMES + 1);
  if (games.length < QUEST_MIN_STOPS) return [];
  return splitGamePoints(games).map((s, i) => ({ ...s, finale: i === games.length - 1 }));
}

/** A finished game turned into a stop result. Explorers never lose points for tries and hints. */
export function stopResult(stop: QuestStop, r: GameResult, explorer: boolean): StopResult {
  const points = gamePoints({
    weight: stop.points,
    total: r.total,
    firstTryCorrect: r.firstTryCorrect,
    retriedCorrect: r.retriedCorrect,
    wrongTries: explorer ? 0 : r.wrongTries,
    hintsUsed: explorer ? 0 : r.hintsUsed,
  });
  return { game: stop.game, total: r.total, firstTryCorrect: r.firstTryCorrect, retriedCorrect: r.retriedCorrect, points, stars: starsFor(points, stop.points) };
}

export interface QuestState {
  stops: QuestStop[];
  started: boolean;
  /** The stop being played (or just finished, until `next`). */
  current: number;
  results: StopResult[];
  finished: boolean;
  /** Bumps on every restart so a game gets a fresh seed. */
  run: number;
}

export type QuestAction = { type: "start" } | { type: "finishStop"; result: StopResult } | { type: "next" } | { type: "restart" };

export const initQuest = (stops: QuestStop[]): QuestState => ({ stops, started: false, current: 0, results: [], finished: false, run: 0 });

export function questReducer(state: QuestState, action: QuestAction): QuestState {
  switch (action.type) {
    case "start":
      return state.started || state.stops.length === 0 ? state : { ...state, started: true };
    case "finishStop": {
      if (!state.started || state.finished || state.results.length > state.current) return state;
      const results = [...state.results, action.result];
      return { ...state, results, finished: results.length >= state.stops.length };
    }
    case "next":
      return state.finished || state.results.length <= state.current ? state : { ...state, current: state.current + 1 };
    case "restart":
      return { ...initQuest(state.stops), started: true, run: state.run + 1 };
  }
}

/** True while the stop-result card shows (the stop is done, the next one has not begun). */
export const stopDone = (s: QuestState): boolean => s.started && !s.finished && s.results.length > s.current;

export const questTotal = (results: readonly StopResult[]): number => results.reduce((sum, r) => sum + r.points, 0);
