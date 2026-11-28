import type { Band } from "@helpo/shared";
import { shuffleSeeded } from "./shuffle";
import type { GameResult } from "./result";

/** The three levels the age band picks: Explorer easy, Navigator normal, Studio hard. */
export type WordLevel = "easy" | "normal" | "hard";

export function wordLevel(band: Band | undefined, explorer: boolean): WordLevel {
  if (explorer || band === "EXPLORER") return "easy";
  return band === "STUDIO" ? "hard" : "normal";
}

/** Items per session by level (capped by what the lesson has). */
export const WORDS_ITEMS: Record<WordLevel, number> = { easy: 3, normal: 4, hard: 5 };
/** XP for a first-try answer and for one that took a retry (same scale as Odd one out). */
export const WORDS_XP = { first: 10, retried: 5 } as const;

const RTL = /[\p{Script=Arabic}\p{Script=Hebrew}]/u;
/** Reading direction of a piece of lesson text (the content language can differ from the app language). */
export function textDir(text: string): "rtl" | "ltr" {
  return RTL.test(text) ? "rtl" : "ltr";
}

/** The answer plus its distractors, trimmed to `max` and (hard level) padded from `pool` up to `padTo`; seeded order. */
export function fitOptions(answer: string, options: readonly string[], pool: readonly string[], size: { max: number; padTo: number }, seed: string): string[] {
  const others: string[] = [];
  for (const o of options.map((x) => x.trim())) if (o && o !== answer && !others.includes(o)) others.push(o);
  const out = others.slice(0, Math.max(1, size.max - 1));
  for (const p of pool) {
    if (out.length >= size.padTo - 1) break;
    if (p && p !== answer && !out.includes(p)) out.push(p);
  }
  return shuffleSeeded([answer, ...out], seed);
}

export type FillMessage =
  | { kind: "start" }
  | { kind: "wrong"; label: string }
  | { kind: "right"; label: string; retry: boolean }
  | { kind: "hint"; label: string }
  | { kind: "nohint" }
  | { kind: "finished" };

export interface FillItem {
  before: string;
  after: string;
  answer: string;
  options: string[];
}

export interface FillState {
  level: WordLevel;
  items: FillItem[];
  index: number;
  /** Options tried wrongly this item. */
  tried: string[];
  /** Options taken away by hints this item. */
  removed: string[];
  done: boolean;
  firstTry: number;
  retried: number;
  wrongTries: number;
  hintsUsed: number;
  combo: number;
  bestCombo: number;
  xp: number;
  /** XP of the last correct answer (for the +XP pop). */
  gain: number;
  finished: boolean;
  message: FillMessage;
}

export type FillAction = { type: "pick"; option: string } | { type: "hint" } | { type: "next" };

export interface FillContent {
  sentence: string;
  answer: string;
  options: string[];
}

export function initFillBlank(content: FillContent[] | undefined, seed = "fill", level: WordLevel = "normal"): FillState {
  const valid = (content ?? []).filter((c) => c.answer.trim() && c.sentence.trim());
  const pool = valid.map((c) => c.answer.trim());
  const items = valid.slice(0, WORDS_ITEMS[level]).map((c, i) => {
    const answer = c.answer.trim();
    const blank = /_{3,}/.exec(c.sentence);
    return {
      before: blank ? c.sentence.slice(0, blank.index) : `${c.sentence} `,
      after: blank ? c.sentence.slice(blank.index + blank[0].length) : "",
      answer,
      options: fitOptions(answer, c.options, level === "hard" ? pool : [], { max: level === "easy" ? 3 : 4, padTo: level === "hard" ? 4 : 0 }, `${seed}:${i}`),
    };
  });
  return {
    level,
    items,
    index: 0,
    tried: [],
    removed: [],
    done: false,
    firstTry: 0,
    retried: 0,
    wrongTries: 0,
    hintsUsed: 0,
    combo: 0,
    bestCombo: 0,
    xp: 0,
    gain: 0,
    finished: items.length === 0,
    message: { kind: "start" },
  };
}

export function fillReducer(state: FillState, action: FillAction): FillState {
  if (state.finished) return state;
  const item = state.items[state.index];
  switch (action.type) {
    case "pick": {
      if (state.done || !item.options.includes(action.option) || state.tried.includes(action.option) || state.removed.includes(action.option)) return state;
      if (action.option === item.answer) {
        const retry = state.tried.length > 0;
        const combo = retry ? 0 : state.combo + 1;
        const last = state.index === state.items.length - 1;
        return {
          ...state,
          done: true,
          firstTry: state.firstTry + (retry ? 0 : 1),
          retried: state.retried + (retry ? 1 : 0),
          combo,
          bestCombo: Math.max(state.bestCombo, combo),
          xp: state.xp + (retry ? WORDS_XP.retried : WORDS_XP.first),
          gain: retry ? WORDS_XP.retried : WORDS_XP.first,
          finished: last,
          message: last ? { kind: "finished" } : { kind: "right", label: item.answer, retry },
        };
      }
      return { ...state, tried: [...state.tried, action.option], wrongTries: state.wrongTries + 1, combo: 0, message: { kind: "wrong", label: action.option } };
    }
    case "hint": {
      if (state.done) return state;
      const target = item.options.find((o) => o !== item.answer && !state.tried.includes(o) && !state.removed.includes(o));
      if (target === undefined) return { ...state, message: { kind: "nohint" } };
      return { ...state, removed: [...state.removed, target], hintsUsed: state.hintsUsed + 1, message: { kind: "hint", label: target } };
    }
    case "next": {
      if (!state.done || state.index >= state.items.length - 1) return state;
      return { ...state, index: state.index + 1, tried: [], removed: [], done: false, message: { kind: "start" } };
    }
  }
}

export function fillResult(state: FillState): GameResult {
  return { total: state.items.length, firstTryCorrect: state.firstTry, retriedCorrect: state.retried, wrongTries: state.wrongTries, hintsUsed: state.hintsUsed };
}
