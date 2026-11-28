import { shuffleSeeded } from "./shuffle";
import type { GameResult } from "./result";
import { cleanPairs, type PairContent } from "./listen";

export const RUSH_MIN_SECONDS = 45;
export const RUSH_MAX_SECONDS = 90;
export const RUSH_BOARD_SIZE = 4;

/** Round length: the lesson's `timeLimitSec` clamped to 45..90, else Studio 45 and Navigator 75. */
export function rushSeconds(timeLimitSec: number | null | undefined, studio: boolean): number {
  if (typeof timeLimitSec === "number" && timeLimitSec > 0) return Math.min(RUSH_MAX_SECONDS, Math.max(RUSH_MIN_SECONDS, Math.round(timeLimitSec)));
  return studio ? 45 : 75;
}

export interface RushPair {
  id: number;
  left: string;
  right: string;
}

export type RushMessage =
  | { kind: "start" }
  | { kind: "need-left" }
  | { kind: "picked"; left: string }
  | { kind: "match"; left: string; right: string; combo: number }
  | { kind: "miss"; left: string; right: string; again: boolean }
  | { kind: "hint"; left: string }
  | { kind: "time-up" }
  | { kind: "all-done" };

export interface RushState {
  pairs: RushPair[];
  /** Pair ids on the board, left column order. */
  left: number[];
  /** Pair ids on the board, right column order (its own shuffle). */
  right: number[];
  /** Next pair index in `pairs` to bring onto the board. */
  next: number;
  /** Left pair id the student is holding. */
  selected: number | null;
  /** Pair ids that were matched wrongly at least once (so a later match counts as retried). */
  missed: number[];
  /** The last wrong pair (left id, right id) for the amber halo. */
  lastMiss: { left: number; right: number } | null;
  hinted: number | null;
  matched: number;
  firstTry: number;
  retried: number;
  wrongTries: number;
  hintsUsed: number;
  combo: number;
  bestCombo: number;
  xp: number;
  /** Seconds left; null when untimed. */
  timeLeft: number | null;
  timeUp: boolean;
  finished: boolean;
  message: RushMessage;
}

export type RushAction = { type: "selectLeft"; id: number } | { type: "selectRight"; id: number } | { type: "hint" } | { type: "tick" };

export function initRush(pairs: PairContent[] | undefined, seed = "rush", seconds: number | null = 75): RushState {
  const clean = cleanPairs(pairs);
  const list: RushPair[] = shuffleSeeded(clean, `${seed}:pool`).map((p, id) => ({ id, ...p }));
  const size = Math.min(RUSH_BOARD_SIZE, list.length);
  const left = list.slice(0, size).map((p) => p.id);
  return {
    pairs: list,
    left,
    right: shuffleSeeded(left, `${seed}:right`),
    next: size,
    selected: null,
    missed: [],
    lastMiss: null,
    hinted: null,
    matched: 0,
    firstTry: 0,
    retried: 0,
    wrongTries: 0,
    hintsUsed: 0,
    combo: 0,
    bestCombo: 0,
    xp: 0,
    timeLeft: seconds,
    timeUp: false,
    finished: list.length < 2,
    message: { kind: "start" },
  };
}

/** Replaces `from` by `to` in a board column, or drops it when the pool is empty. */
const swap = (column: number[], from: number, to: number | null): number[] => (to === null ? column.filter((id) => id !== from) : column.map((id) => (id === from ? to : id)));

export function rushReducer(state: RushState, action: RushAction): RushState {
  if (state.finished) return state;
  switch (action.type) {
    case "tick": {
      if (state.timeLeft === null) return state;
      const timeLeft = state.timeLeft - 1;
      return timeLeft > 0 ? { ...state, timeLeft } : { ...state, timeLeft: 0, timeUp: true, finished: true, selected: null, message: { kind: "time-up" } };
    }
    case "selectLeft": {
      if (!state.left.includes(action.id)) return state;
      if (state.selected === action.id) return { ...state, selected: null, message: { kind: "start" } };
      return { ...state, selected: action.id, lastMiss: null, message: { kind: "picked", left: state.pairs[action.id].left } };
    }
    case "selectRight": {
      if (!state.right.includes(action.id)) return state;
      if (state.selected === null) return { ...state, message: { kind: "need-left" } };
      const picked = state.pairs[state.selected];
      if (action.id !== state.selected) {
        const again = state.missed.includes(state.selected);
        return {
          ...state,
          selected: null,
          missed: again ? state.missed : [...state.missed, state.selected],
          lastMiss: { left: state.selected, right: action.id },
          hinted: null,
          wrongTries: state.wrongTries + 1,
          combo: 0,
          message: { kind: "miss", left: picked.left, right: picked.right, again },
        };
      }
      const retry = state.missed.includes(action.id);
      const incoming = state.next < state.pairs.length ? state.pairs[state.next].id : null;
      const left = swap(state.left, action.id, incoming);
      const combo = state.combo + 1;
      const done = left.length === 0;
      return {
        ...state,
        left,
        right: swap(state.right, action.id, incoming),
        next: incoming === null ? state.next : state.next + 1,
        selected: null,
        lastMiss: null,
        hinted: null,
        matched: state.matched + 1,
        firstTry: state.firstTry + (retry ? 0 : 1),
        retried: state.retried + (retry ? 1 : 0),
        combo,
        bestCombo: Math.max(state.bestCombo, combo),
        xp: state.xp + (retry ? 5 : 10),
        finished: done,
        message: done ? { kind: "all-done" } : { kind: "match", left: picked.left, right: picked.right, combo },
      };
    }
    case "hint": {
      const id = state.selected ?? state.left[0];
      if (id === undefined || state.hinted === id) return state;
      return { ...state, hinted: id, hintsUsed: state.hintsUsed + 1, message: { kind: "hint", left: state.pairs[id].left } };
    }
  }
}

export function rushResult(state: RushState): GameResult {
  return { total: state.pairs.length, firstTryCorrect: state.firstTry, retriedCorrect: state.retried, wrongTries: state.wrongTries, hintsUsed: state.hintsUsed };
}
