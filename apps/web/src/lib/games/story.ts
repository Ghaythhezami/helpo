import type { GameResult } from "./result";
import { fitOptions, WORDS_XP, type WordLevel } from "./fillblank";

export interface StoryContent {
  text: string;
  question: string | null;
  options: string[] | null;
  answerIndex: number | null;
}

/** A story never runs longer than this many pages. */
export const STORY_MAX_PAGES = 8;

export interface StoryPage {
  text: string;
  question: string | null;
  options: string[];
  answer: string | null;
}

export type StoryMessage =
  | { kind: "read" }
  | { kind: "ask" }
  | { kind: "wrong"; label: string }
  | { kind: "right"; retry: boolean }
  | { kind: "hint"; label: string }
  | { kind: "nohint" }
  | { kind: "finished" };

export interface StoryState {
  level: WordLevel;
  pages: StoryPage[];
  index: number;
  /** read: the page text; ask: the checkpoint question; answered: the question was answered right. */
  phase: "read" | "ask" | "answered";
  tried: string[];
  removed: string[];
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
  message: StoryMessage;
}

export type StoryAction = { type: "continue" } | { type: "pick"; option: string } | { type: "hint" };

export function initStory(content: StoryContent[] | undefined, seed = "story", level: WordLevel = "normal"): StoryState {
  const valid = (content ?? []).filter((p) => p.text.trim()).slice(0, STORY_MAX_PAGES);
  const pool = valid.flatMap((p) => p.options ?? []);
  const pages = valid.map((p, i) => {
    const answer = p.options && p.answerIndex !== null && p.question ? p.options[p.answerIndex]?.trim() : undefined;
    if (!answer || !p.question) return { text: p.text.trim(), question: null, options: [], answer: null };
    return {
      text: p.text.trim(),
      question: p.question,
      answer,
      options: fitOptions(answer, p.options ?? [], level === "hard" ? pool : [], { max: level === "easy" ? 3 : 4, padTo: level === "hard" ? 4 : 0 }, `${seed}:${i}`),
    };
  });
  return {
    level,
    pages,
    index: 0,
    phase: "read",
    tried: [],
    removed: [],
    firstTry: 0,
    retried: 0,
    wrongTries: 0,
    hintsUsed: 0,
    combo: 0,
    bestCombo: 0,
    xp: 0,
    gain: 0,
    finished: pages.length === 0,
    message: { kind: "read" },
  };
}

/** The number of checkpoint questions in the story. */
export const storyCheckpoints = (state: StoryState) => state.pages.filter((p) => p.question).length;

export function storyReducer(state: StoryState, action: StoryAction): StoryState {
  if (state.finished) return state;
  const page = state.pages[state.index];
  const last = state.index === state.pages.length - 1;
  switch (action.type) {
    case "continue": {
      if (state.phase === "ask") return state;
      if (state.phase === "read" && page.question) return { ...state, phase: "ask", message: { kind: "ask" } };
      if (last) return { ...state, finished: true, message: { kind: "finished" } };
      return { ...state, index: state.index + 1, phase: "read", tried: [], removed: [], message: { kind: "read" } };
    }
    case "pick": {
      if (state.phase !== "ask" || !page.options.includes(action.option) || state.tried.includes(action.option) || state.removed.includes(action.option)) return state;
      if (action.option === page.answer) {
        const retry = state.tried.length > 0;
        const combo = retry ? 0 : state.combo + 1;
        return {
          ...state,
          phase: "answered",
          firstTry: state.firstTry + (retry ? 0 : 1),
          retried: state.retried + (retry ? 1 : 0),
          combo,
          bestCombo: Math.max(state.bestCombo, combo),
          xp: state.xp + (retry ? WORDS_XP.retried : WORDS_XP.first),
          gain: retry ? WORDS_XP.retried : WORDS_XP.first,
          message: { kind: "right", retry },
        };
      }
      return { ...state, tried: [...state.tried, action.option], wrongTries: state.wrongTries + 1, combo: 0, message: { kind: "wrong", label: action.option } };
    }
    case "hint": {
      if (state.phase !== "ask") return state;
      const target = page.options.find((o) => o !== page.answer && !state.tried.includes(o) && !state.removed.includes(o));
      if (target === undefined) return { ...state, message: { kind: "nohint" } };
      return { ...state, removed: [...state.removed, target], hintsUsed: state.hintsUsed + 1, message: { kind: "hint", label: target } };
    }
  }
}

export function storyResult(state: StoryState): GameResult {
  return { total: storyCheckpoints(state), firstTryCorrect: state.firstTry, retriedCorrect: state.retried, wrongTries: state.wrongTries, hintsUsed: state.hintsUsed };
}
