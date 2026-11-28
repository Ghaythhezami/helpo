import { shuffleSeeded } from "./shuffle";
import type { GameResult } from "./result";
import { cleanPairs, pickWithDistractors, QUICK_MAX_MISSES, type PairContent, type QuickLevel } from "./listen";

export const REVEAL_MAX_ROUNDS = 8;
/** Seconds between automatic clues (Studio only). */
export const REVEAL_AUTO_SECONDS = 8;

/** Options per level: Explorer 3, Navigator 4, Studio 5. */
export function revealOptionCount(level: QuickLevel): number {
  return level === "explorer" ? 3 : level === "navigator" ? 4 : 5;
}

export type RevealClue = { kind: "shape"; letter: string; length: number } | { kind: "text"; text: string; full: boolean };

/** Masks a word with dots (2 to 6, so long words do not blow the layout). */
function maskWord(word: string): string {
  return "•".repeat(Math.min(Math.max([...word].length, 2), 6));
}

/** Masks the `count` longest words of the definition (ties: the later word first), keeping the sentence shape. */
export function maskLongest(words: string[], count: number): string {
  const order = words.map((w, i) => ({ i, len: [...w].length })).sort((a, b) => b.len - a.len || b.i - a.i);
  const hidden = new Set(order.slice(0, count).map((o) => o.i));
  return words.map((w, i) => (hidden.has(i) ? maskWord(w) : w)).join(" ");
}

/** 2 to 4 progressive clues: the shape of the term, the definition with its longest words masked, fewer masked, the full definition. */
export function buildClues(term: string, definition: string): RevealClue[] {
  const words = definition.split(/\s+/).filter(Boolean);
  const letters = [...term.replace(/\s+/g, "")];
  const shape: RevealClue = { kind: "shape", letter: [...term][0] ?? "", length: letters.length };
  const full: RevealClue = { kind: "text", text: words.join(" "), full: true };
  if (words.length < 2) return [shape, full];
  const heavy = Math.min(words.length - 1, Math.max(1, Math.ceil(words.length * 0.6)));
  const light = Math.max(1, Math.floor(words.length * 0.25));
  const clues: RevealClue[] = [shape, { kind: "text", text: maskLongest(words, heavy), full: false }];
  if (light < heavy) clues.push({ kind: "text", text: maskLongest(words, light), full: false });
  clues.push(full);
  return clues;
}

/** Picture tiles: 3x3 for Explorer, 4x4 otherwise. */
export function revealTileCount(level: QuickLevel): number {
  return level === "explorer" ? 9 : 16;
}

/**
 * Tiles uncovered so far: each clue step uncovers an equal share (clue k of n shows k/(n+1) of the picture), and the
 * rest opens when the round is over. Never fewer than one tile per step so the picture always moves.
 */
export function tilesUncovered(total: number, shown: number, clueCount: number, done: boolean): number {
  if (done) return total;
  return Math.min(total - 1, Math.max(shown, Math.floor((total * shown) / (clueCount + 1))));
}

/** The tile indexes that are uncovered, in the round's seeded order. */
export function uncoveredTiles(round: RevealRound, shown: number, done: boolean): number[] {
  return round.tileOrder.slice(0, tilesUncovered(round.tileOrder.length, shown, round.clues.length, done));
}

export interface RevealRound {
  term: string;
  clues: RevealClue[];
  /** The picture, or null (text-only round). */
  emoji: string | null;
  /** Seeded order in which the picture tiles uncover (empty without a picture). */
  tileOrder: number[];
  options: string[];
  answer: number;
}

export type RevealMessage =
  | { kind: "start" }
  | { kind: "clue" }
  | { kind: "not-this"; picked: string; newClue: boolean }
  | { kind: "found"; term: string; retry: boolean; early: boolean }
  | { kind: "revealed"; term: string }
  | { kind: "hint"; wrong: string };

export interface RevealState {
  rounds: RevealRound[];
  round: number;
  /** Clues showing for this round. */
  shown: number;
  tapped: number[];
  removed: number[];
  roundDone: boolean;
  firstTry: number;
  retried: number;
  wrongTries: number;
  hintsUsed: number;
  /** Early-bird bonus stars (display only). */
  stars: number;
  /** Consecutive first-try answers. */
  combo: number;
  xp: number;
  finished: boolean;
  message: RevealMessage;
}

export type RevealAction = { type: "pick"; index: number } | { type: "clue" } | { type: "hint" } | { type: "next" };

/** Bonus stars for a first-try guess: clue 1 earns 2, clue 2 earns 1, later clues none. */
export function earlyStars(shown: number): number {
  return shown <= 1 ? 2 : shown === 2 ? 1 : 0;
}

export function initReveal(pairs: PairContent[] | undefined, seed = "reveal", level: QuickLevel = "navigator"): RevealState {
  const clean = cleanPairs(pairs);
  const terms = clean.filter((p, i) => clean.findIndex((q) => q.left === p.left) === i);
  const rounds: RevealRound[] =
    terms.length < 2
      ? []
      : shuffleSeeded(terms, `${seed}:rounds`)
          .slice(0, REVEAL_MAX_ROUNDS)
          .map((p, i) => {
            const { options, answer } = pickWithDistractors(p.left, terms.map((t) => t.left), revealOptionCount(level), `${seed}:${i}`);
            const emoji = p.emoji ?? null;
            const tileOrder = emoji ? shuffleSeeded(Array.from({ length: revealTileCount(level) }, (_, k) => k), `${seed}:tiles:${i}`) : [];
            return { term: p.left, clues: buildClues(p.left, p.right), emoji, tileOrder, options, answer };
          });
  return {
    rounds,
    round: 0,
    shown: 1,
    tapped: [],
    removed: [],
    roundDone: false,
    firstTry: 0,
    retried: 0,
    wrongTries: 0,
    hintsUsed: 0,
    stars: 0,
    combo: 0,
    xp: 0,
    finished: rounds.length === 0,
    message: { kind: "start" },
  };
}

export function revealReducer(state: RevealState, action: RevealAction): RevealState {
  if (state.finished) return state;
  const current = state.rounds[state.round];
  const last = state.round === state.rounds.length - 1;
  switch (action.type) {
    case "clue": {
      if (state.roundDone || state.shown >= current.clues.length) return state;
      return { ...state, shown: state.shown + 1, message: { kind: "clue" } };
    }
    case "pick": {
      const i = action.index;
      if (state.roundDone || i < 0 || i >= current.options.length || state.tapped.includes(i) || state.removed.includes(i)) return state;
      if (i === current.answer) {
        const retry = state.tapped.length > 0;
        const early = !retry && earlyStars(state.shown) > 0;
        return {
          ...state,
          roundDone: true,
          firstTry: state.firstTry + (retry ? 0 : 1),
          retried: state.retried + (retry ? 1 : 0),
          stars: state.stars + (retry ? 0 : earlyStars(state.shown)),
          combo: retry ? 0 : state.combo + 1,
          xp: state.xp + (retry ? 5 : 10),
          finished: last,
          message: { kind: "found", term: current.term, retry, early },
        };
      }
      const tapped = [...state.tapped, i];
      const revealed = tapped.length >= QUICK_MAX_MISSES;
      return {
        ...state,
        tapped,
        combo: 0,
        wrongTries: state.wrongTries + 1,
        // A miss shows the next clue so the student is never stuck.
        shown: Math.min(current.clues.length, state.shown + 1),
        roundDone: revealed,
        finished: revealed && last,
        message: revealed ? { kind: "revealed", term: current.term } : { kind: "not-this", picked: current.options[i], newClue: state.shown < current.clues.length },
      };
    }
    case "hint": {
      if (state.roundDone) return state;
      const target = current.options.findIndex((_, i) => i !== current.answer && !state.tapped.includes(i) && !state.removed.includes(i));
      if (target < 0) return state;
      return { ...state, removed: [...state.removed, target], hintsUsed: state.hintsUsed + 1, message: { kind: "hint", wrong: current.options[target] } };
    }
    case "next": {
      if (!state.roundDone || last) return state;
      return { ...state, round: state.round + 1, shown: 1, tapped: [], removed: [], roundDone: false, message: { kind: "start" } };
    }
  }
}

export function revealResult(state: RevealState): GameResult {
  return { total: state.rounds.length, firstTryCorrect: state.firstTry, retriedCorrect: state.retried, wrongTries: state.wrongTries, hintsUsed: state.hintsUsed };
}
