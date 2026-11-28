import { shuffleSeeded } from "./shuffle";
import type { GameResult } from "./result";

export interface PairContent {
  left: string;
  right: string;
  /** Picture for the reveal game; older stored games have none. */
  emoji?: string | null;
}

/** Quick-game levels: Explorer is easy, Navigator normal, Studio hard. */
export type QuickLevel = "explorer" | "navigator" | "studio";

/** A round never has more than this many misses before the answer is shown. */
export const QUICK_MAX_MISSES = 2;
/** A session never runs longer than this many rounds. */
export const LISTEN_MAX_ROUNDS = 8;

/** True when the text contains Arabic script. */
export function hasArabic(text: string): boolean {
  return /[؀-ۿݐ-ݿࢠ-ࣿ]/.test(text);
}

/** The speech language for a lesson word: Arabic script is read with the Arabic voice, everything else in English. */
export function listenLang(word: string): "ar-SA" | "en-US" {
  return hasArabic(word) ? "ar-SA" : "en-US";
}

/** Option count per level (never more than the lesson has distinct answers). */
export function optionCount(level: QuickLevel): number {
  return level === "explorer" ? 3 : level === "navigator" ? 4 : 5;
}

/** Keeps pairs with both sides filled in. */
export function cleanPairs(pairs: PairContent[] | undefined): PairContent[] {
  return (pairs ?? [])
    .map((p) => {
      const emoji = p.emoji?.trim();
      return emoji ? { left: p.left.trim(), right: p.right.trim(), emoji } : { left: p.left.trim(), right: p.right.trim() };
    })
    .filter((p) => p.left && p.right);
}

/** Picks up to `count - 1` distractors from `pool` (never `answer`, no duplicates) and returns them with the answer, seeded-shuffled. */
export function pickWithDistractors(answer: string, pool: string[], count: number, seed: string): { options: string[]; answer: number } {
  const others = shuffleSeeded(
    [...new Set(pool)].filter((p) => p !== answer),
    `${seed}:d`,
  ).slice(0, Math.max(1, count - 1));
  const options = others.length ? shuffleSeeded([answer, ...others], `${seed}:o`) : [answer];
  return { options, answer: options.indexOf(answer) };
}

export interface ListenRound {
  word: string;
  /** Meanings to choose from. */
  options: string[];
  /** Which option is right. */
  answer: number;
  /** For each option: the word it belongs to (so a wrong pick can name where it really belongs). */
  owners: string[];
}

export type ListenMessage =
  | { kind: "start" }
  | { kind: "not-this"; picked: string; owner: string }
  | { kind: "found"; meaning: string; retry: boolean }
  | { kind: "revealed"; word: string; meaning: string }
  | { kind: "hint" };

export interface ListenState {
  rounds: ListenRound[];
  round: number;
  tapped: number[];
  removed: number[];
  roundDone: boolean;
  firstTry: number;
  retried: number;
  wrongTries: number;
  hintsUsed: number;
  combo: number;
  bestCombo: number;
  xp: number;
  finished: boolean;
  message: ListenMessage;
}

export type ListenAction = { type: "pick"; index: number } | { type: "hint" } | { type: "next" };

export function initListen(pairs: PairContent[] | undefined, seed = "listen", level: QuickLevel = "navigator"): ListenState {
  const clean = cleanPairs(pairs);
  const distinct = clean.filter((p, i) => clean.findIndex((q) => q.right === p.right) === i);
  const rounds: ListenRound[] =
    distinct.length < 2
      ? []
      : shuffleSeeded(distinct, `${seed}:rounds`)
          .slice(0, LISTEN_MAX_ROUNDS)
          .map((p, i) => {
            const { options, answer } = pickWithDistractors(p.right, distinct.map((d) => d.right), optionCount(level), `${seed}:${i}`);
            return { word: p.left, options, answer, owners: options.map((o) => distinct.find((d) => d.right === o)?.left ?? "") };
          });
  return {
    rounds,
    round: 0,
    tapped: [],
    removed: [],
    roundDone: false,
    firstTry: 0,
    retried: 0,
    wrongTries: 0,
    hintsUsed: 0,
    combo: 0,
    bestCombo: 0,
    xp: 0,
    finished: rounds.length === 0,
    message: { kind: "start" },
  };
}

export function listenReducer(state: ListenState, action: ListenAction): ListenState {
  if (state.finished) return state;
  const current = state.rounds[state.round];
  const last = state.round === state.rounds.length - 1;
  switch (action.type) {
    case "pick": {
      const i = action.index;
      if (state.roundDone || i < 0 || i >= current.options.length || state.tapped.includes(i) || state.removed.includes(i)) return state;
      if (i === current.answer) {
        const retry = state.tapped.length > 0;
        const combo = retry ? 0 : state.combo + 1;
        return {
          ...state,
          roundDone: true,
          firstTry: state.firstTry + (retry ? 0 : 1),
          retried: state.retried + (retry ? 1 : 0),
          combo,
          bestCombo: Math.max(state.bestCombo, combo),
          xp: state.xp + (retry ? 5 : 10),
          finished: last,
          message: { kind: "found", meaning: current.options[i], retry },
        };
      }
      const tapped = [...state.tapped, i];
      const revealed = tapped.length >= QUICK_MAX_MISSES;
      return {
        ...state,
        tapped,
        combo: 0,
        wrongTries: state.wrongTries + 1,
        roundDone: revealed,
        finished: revealed && last,
        message: revealed ? { kind: "revealed", word: current.word, meaning: current.options[current.answer] } : { kind: "not-this", picked: current.options[i], owner: current.owners[i] },
      };
    }
    case "hint": {
      if (state.roundDone) return state;
      const target = current.options.findIndex((_, i) => i !== current.answer && !state.tapped.includes(i) && !state.removed.includes(i));
      if (target < 0) return state;
      return { ...state, removed: [...state.removed, target], hintsUsed: state.hintsUsed + 1, message: { kind: "hint" } };
    }
    case "next": {
      if (!state.roundDone || last) return state;
      return { ...state, round: state.round + 1, tapped: [], removed: [], roundDone: false, message: { kind: "start" } };
    }
  }
}

export function listenResult(state: ListenState): GameResult {
  return { total: state.rounds.length, firstTryCorrect: state.firstTry, retriedCorrect: state.retried, wrongTries: state.wrongTries, hintsUsed: state.hintsUsed };
}
