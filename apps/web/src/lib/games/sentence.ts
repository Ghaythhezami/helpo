import { shuffleSeeded } from "./shuffle";
import type { GameResult } from "./result";
import { WORDS_ITEMS, WORDS_XP, type WordLevel } from "./fillblank";

export interface SentenceContent {
  words: string[];
  distractors: string[];
}

export interface SentenceTile {
  id: number;
  text: string;
}

export type SentenceMessage =
  | { kind: "start" }
  | { kind: "incomplete" }
  | { kind: "wrong"; right: number; total: number }
  | { kind: "right"; retry: boolean }
  | { kind: "hint"; word: string }
  | { kind: "nohint" }
  | { kind: "finished" };

export interface SentenceItem {
  /** The words in the correct order. */
  words: string[];
  /** Word tiles plus distractors, in the shuffled bank order. */
  tiles: SentenceTile[];
}

export interface SentenceState {
  level: WordLevel;
  items: SentenceItem[];
  index: number;
  /** Tile ids in the order the student placed them (slot 0 first). */
  placed: number[];
  /** Slots that were wrong at the last check. */
  wrongSlots: number[];
  /** Wrong checks this sentence. */
  misses: number;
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
  message: SentenceMessage;
}

export type SentenceAction =
  | { type: "place"; id: number }
  | { type: "take"; slot: number }
  | { type: "undo" }
  | { type: "clear" }
  | { type: "check" }
  | { type: "hint" }
  | { type: "next" };

/** Distractor tiles per level: none for Easy, one for Normal, all of them plus a borrowed word for Hard. */
function distractorsFor(c: SentenceContent, level: WordLevel, pool: readonly string[]): string[] {
  const own = c.distractors.map((d) => d.trim()).filter((d) => d && !c.words.includes(d));
  if (level === "easy") return [];
  if (level === "normal") return own.slice(0, 1);
  const out = [...own];
  const borrowed = pool.find((w) => !c.words.includes(w) && !out.includes(w));
  if (borrowed) out.push(borrowed);
  return out;
}

export function initSentence(content: SentenceContent[] | undefined, seed = "sentence", level: WordLevel = "normal"): SentenceState {
  const valid = (content ?? []).map((c) => ({ ...c, words: c.words.map((w) => w.trim()).filter(Boolean) })).filter((c) => c.words.length >= 2);
  const items = valid.slice(0, WORDS_ITEMS[level]).map((c, i) => {
    const pool = valid.filter((_, k) => k !== i).flatMap((o) => o.words);
    const texts = [...c.words, ...distractorsFor(c, level, pool)];
    const tiles = shuffleSeeded(
      texts.map((text, id) => ({ id, text })),
      `${seed}:${i}`,
    );
    return { words: c.words, tiles };
  });
  return {
    level,
    items,
    index: 0,
    placed: [],
    wrongSlots: [],
    misses: 0,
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

const tileText = (state: SentenceState, id: number) => state.items[state.index].tiles.find((t) => t.id === id)?.text ?? "";

/** Edits after a wrong check start fresh: the amber marks and the reason line go away. */
const edited = (state: SentenceState, placed: number[]): SentenceState => ({ ...state, placed, wrongSlots: [], message: state.message.kind === "wrong" ? { kind: "start" } : state.message });

export function sentenceReducer(state: SentenceState, action: SentenceAction): SentenceState {
  if (state.finished) return state;
  const item = state.items[state.index];
  switch (action.type) {
    case "place": {
      if (state.done || state.placed.includes(action.id) || state.placed.length >= item.words.length || !item.tiles.some((t) => t.id === action.id)) return state;
      return edited(state, [...state.placed, action.id]);
    }
    case "take": {
      if (state.done || action.slot < 0 || action.slot >= state.placed.length) return state;
      return edited(state, state.placed.filter((_, i) => i !== action.slot));
    }
    case "undo":
      return state.done || state.placed.length === 0 ? state : edited(state, state.placed.slice(0, -1));
    case "clear":
      return state.done || state.placed.length === 0 ? state : edited(state, []);
    case "check": {
      if (state.done) return state;
      if (state.placed.length < item.words.length) return { ...state, message: { kind: "incomplete" } };
      const wrongSlots = state.placed.map((id, i) => (tileText(state, id) === item.words[i] ? -1 : i)).filter((i) => i >= 0);
      if (wrongSlots.length === 0) {
        const retry = state.misses > 0;
        const combo = retry ? 0 : state.combo + 1;
        const last = state.index === state.items.length - 1;
        return {
          ...state,
          wrongSlots: [],
          done: true,
          firstTry: state.firstTry + (retry ? 0 : 1),
          retried: state.retried + (retry ? 1 : 0),
          combo,
          bestCombo: Math.max(state.bestCombo, combo),
          xp: state.xp + (retry ? WORDS_XP.retried : WORDS_XP.first),
          gain: retry ? WORDS_XP.retried : WORDS_XP.first,
          finished: last,
          message: last ? { kind: "finished" } : { kind: "right", retry },
        };
      }
      return {
        ...state,
        wrongSlots,
        misses: state.misses + 1,
        wrongTries: state.wrongTries + 1,
        combo: 0,
        message: { kind: "wrong", right: item.words.length - wrongSlots.length, total: item.words.length },
      };
    }
    case "hint": {
      if (state.done) return state;
      // Keep the correct start of the sentence, drop the rest, then place the next word.
      let keep = 0;
      while (keep < state.placed.length && tileText(state, state.placed[keep]) === item.words[keep]) keep++;
      if (keep >= item.words.length) return { ...state, message: { kind: "nohint" } };
      const prefix = state.placed.slice(0, keep);
      const want = item.words[keep];
      const tile = item.tiles.find((t) => t.text === want && !prefix.includes(t.id));
      if (!tile) return { ...state, message: { kind: "nohint" } };
      return { ...state, placed: [...prefix, tile.id], wrongSlots: [], hintsUsed: state.hintsUsed + 1, message: { kind: "hint", word: want } };
    }
    case "next": {
      if (!state.done || state.index >= state.items.length - 1) return state;
      return { ...state, index: state.index + 1, placed: [], wrongSlots: [], misses: 0, done: false, message: { kind: "start" } };
    }
  }
}

export function sentenceResult(state: SentenceState): GameResult {
  return { total: state.items.length, firstTryCorrect: state.firstTry, retriedCorrect: state.retried, wrongTries: state.wrongTries, hintsUsed: state.hintsUsed };
}
