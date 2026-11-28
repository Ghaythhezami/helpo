import { shuffleSeeded } from "./shuffle";
import type { GameResult } from "./result";
import { WORDS_ITEMS, WORDS_XP, type WordLevel } from "./fillblank";

export interface LettersContent {
  word: string;
  hint: string;
}

export interface LetterTile {
  id: number;
  ch: string;
  /** A tile that is not in the word (Hard level only). */
  decoy: boolean;
}

/** Splits a word into the letters a student sees (grapheme-safe: an Arabic letter keeps its marks, nothing is joined or reversed). */
export function splitLetters(word: string): string[] {
  const Seg = (Intl as { Segmenter?: new (l?: string, o?: { granularity: "grapheme" }) => { segment(s: string): Iterable<{ segment: string }> } }).Segmenter;
  if (Seg) return Array.from(new Seg(undefined, { granularity: "grapheme" }).segment(word), (s) => s.segment);
  return Array.from(word);
}

const norm = (s: string) => s.normalize("NFC").toLocaleLowerCase();
const ARABIC = /\p{Script=Arabic}/u;
const DECOYS = { arabic: ["ن", "م", "ل", "ر", "س", "ب", "ت", "ك", "د", "ع", "ف", "ق"], latin: ["e", "t", "a", "o", "n", "s", "r", "l", "d", "m", "p", "k"] };

export type LettersMessage =
  | { kind: "start" }
  | { kind: "incomplete" }
  | { kind: "wrong"; right: number; total: number }
  | { kind: "right"; word: string; retry: boolean }
  | { kind: "hint"; letter: string }
  | { kind: "nohint" }
  | { kind: "shuffled" }
  | { kind: "finished"; word: string };

export interface LettersItem {
  word: string;
  hint: string;
  letters: string[];
  tiles: LetterTile[];
}

export interface LettersState {
  level: WordLevel;
  seed: string;
  items: LettersItem[];
  index: number;
  /** Tile ids in the bank, in display order. */
  order: number[];
  /** Tile ids placed in the answer slots (slot 0 first, in reading order). */
  placed: number[];
  wrongSlots: number[];
  misses: number;
  shuffles: number;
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
  message: LettersMessage;
}

export type LettersAction =
  | { type: "place"; id: number }
  | { type: "type"; ch: string }
  | { type: "take"; slot: number }
  | { type: "undo" }
  | { type: "clear" }
  | { type: "shuffle" }
  | { type: "check" }
  | { type: "hint" }
  | { type: "next" };

function buildItem(c: LettersContent, level: WordLevel, seed: string): LettersItem {
  const word = c.word.trim();
  const letters = splitLetters(word);
  const chars = letters.map((ch, id) => ({ id, ch, decoy: false }));
  if (level === "hard") {
    const set = ARABIC.test(word) ? DECOYS.arabic : DECOYS.latin;
    const decoy = shuffleSeeded(set, seed).find((d) => !letters.some((l) => norm(l) === norm(d)));
    if (decoy) chars.push({ id: chars.length, ch: decoy, decoy: true });
  }
  return { word, hint: c.hint, letters, tiles: chars };
}

const bankOrder = (item: LettersItem, seed: string) =>
  shuffleSeeded(
    item.tiles.map((t) => t.id),
    seed,
  );

export function initLetters(content: LettersContent[] | undefined, seed = "letters", level: WordLevel = "normal"): LettersState {
  const valid = (content ?? []).filter((c) => {
    const word = c.word.trim();
    return word && !/\s/u.test(word) && splitLetters(word).length >= 2 && splitLetters(word).length <= 14;
  });
  const items = valid.slice(0, WORDS_ITEMS[level]).map((c, i) => buildItem(c, level, `${seed}:${i}`));
  return {
    level,
    seed,
    items,
    index: 0,
    order: items[0] ? bankOrder(items[0], `${seed}:0:0`) : [],
    placed: [],
    wrongSlots: [],
    misses: 0,
    shuffles: 0,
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

const edited = (state: LettersState, placed: number[]): LettersState => ({ ...state, placed, wrongSlots: [], message: state.message.kind === "wrong" || state.message.kind === "incomplete" ? { kind: "start" } : state.message });

export function lettersReducer(state: LettersState, action: LettersAction): LettersState {
  if (state.finished) return state;
  const item = state.items[state.index];
  const chOf = (id: number) => item.tiles.find((t) => t.id === id)?.ch ?? "";
  switch (action.type) {
    case "place": {
      if (state.done || state.placed.includes(action.id) || state.placed.length >= item.letters.length || !item.tiles.some((t) => t.id === action.id)) return state;
      return edited(state, [...state.placed, action.id]);
    }
    case "type": {
      if (state.done || state.placed.length >= item.letters.length) return state;
      const tile = state.order.map((id) => item.tiles[id]).find((t) => !state.placed.includes(t.id) && norm(t.ch) === norm(action.ch));
      return tile ? edited(state, [...state.placed, tile.id]) : state;
    }
    case "take": {
      if (state.done || action.slot < 0 || action.slot >= state.placed.length) return state;
      return edited(state, state.placed.filter((_, i) => i !== action.slot));
    }
    case "undo":
      return state.done || state.placed.length === 0 ? state : edited(state, state.placed.slice(0, -1));
    case "clear":
      return state.done || state.placed.length === 0 ? state : edited(state, []);
    case "shuffle": {
      if (state.done) return state;
      const shuffles = state.shuffles + 1;
      return { ...state, shuffles, order: bankOrder(item, `${state.seed}:${state.index}:${shuffles}`), message: { kind: "shuffled" } };
    }
    case "check": {
      if (state.done) return state;
      if (state.placed.length < item.letters.length) return { ...state, message: { kind: "incomplete" } };
      const wrongSlots = state.placed.map((id, i) => (norm(chOf(id)) === norm(item.letters[i]) ? -1 : i)).filter((i) => i >= 0);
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
          message: last ? { kind: "finished", word: item.word } : { kind: "right", word: item.word, retry },
        };
      }
      return {
        ...state,
        wrongSlots,
        misses: state.misses + 1,
        wrongTries: state.wrongTries + 1,
        combo: 0,
        message: { kind: "wrong", right: item.letters.length - wrongSlots.length, total: item.letters.length },
      };
    }
    case "hint": {
      if (state.done) return state;
      let keep = 0;
      while (keep < state.placed.length && norm(chOf(state.placed[keep])) === norm(item.letters[keep])) keep++;
      if (keep >= item.letters.length) return { ...state, message: { kind: "nohint" } };
      const prefix = state.placed.slice(0, keep);
      const want = item.letters[keep];
      const tile = item.tiles.find((t) => norm(t.ch) === norm(want) && !prefix.includes(t.id));
      if (!tile) return { ...state, message: { kind: "nohint" } };
      return { ...state, placed: [...prefix, tile.id], wrongSlots: [], hintsUsed: state.hintsUsed + 1, message: { kind: "hint", letter: want } };
    }
    case "next": {
      if (!state.done || state.index >= state.items.length - 1) return state;
      const index = state.index + 1;
      return { ...state, index, order: bankOrder(state.items[index], `${state.seed}:${index}:0`), placed: [], wrongSlots: [], misses: 0, shuffles: 0, done: false, message: { kind: "start" } };
    }
  }
}

export function lettersResult(state: LettersState): GameResult {
  return { total: state.items.length, firstTryCorrect: state.firstTry, retriedCorrect: state.retried, wrongTries: state.wrongTries, hintsUsed: state.hintsUsed };
}
