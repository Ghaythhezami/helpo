import { playableTemplates, type Band, type GameContent, type GameKind, type Locale, type PracticeQuiz, type QuizContent } from "@helpo/shared";
import { withGameDefaults } from "../ai/content";
import { contentOf } from "../common/views";
import { toPracticeQuestion } from "./practice";

/**
 * What a student is served for a game: the stored GAME content (older games read their missing arrays as empty) plus
 * the parts that cost no extra AI call and are derived from the lesson's other content:
 *  - `quiz`: the lesson's quiz questions WITHOUT correct flags (QUIZ_BLOOM). Grade them on the server with
 *    POST /play/practice/:lessonId/quiz (same question ids and option order).
 *  - `spellWords`: topped up with single-word vocabulary terms from `pairs` when the stored list is short (LETTERS).
 *  - LISTEN, REVEAL and RUSH read `pairs` (term to meaning) directly.
 */
export type ServedGame = GameContent & { quiz?: PracticeQuiz["questions"] };

/** A quiz-bloom round is the first 10 questions of the quiz (the quiz is ordered easy to hard). */
export const QUIZ_BLOOM_MAX = 10;
/** Letter bloom is topped up to this many words, and only when fewer than LETTERS_SHORT are stored. */
export const LETTERS_SHORT = 4;
export const LETTERS_TARGET = 6;

/** Single words of 3 to 12 letters from the pairs' terms, hinted by their meaning with the word itself hidden. */
export function spellCandidates(pairs: { left: string; right: string }[]): { word: string; hint: string }[] {
  const out: { word: string; hint: string }[] = [];
  const seen = new Set<string>();
  for (const p of pairs) {
    const word = p.left.trim();
    if (!/^\p{L}{3,12}$/u.test(word) || seen.has(word.toLowerCase()) || !p.right.trim()) continue;
    seen.add(word.toLowerCase());
    out.push({ word, hint: p.right.trim().split(word).join("___") });
  }
  return out;
}

/** The stored spell words, topped up from the vocabulary pairs while there are fewer than LETTERS_SHORT. */
export function mergedSpellWords(content: Pick<GameContent, "spellWords" | "pairs">): { word: string; hint: string }[] {
  const own = content.spellWords ?? [];
  if (own.length >= LETTERS_SHORT) return own;
  const have = new Set(own.map((w) => w.word.toLowerCase()));
  const extra = spellCandidates(content.pairs ?? []).filter((c) => !have.has(c.word.toLowerCase()));
  return [...own, ...extra].slice(0, LETTERS_TARGET);
}

/** The questions a quiz-bloom round uses. */
export function bloomQuestions(quiz: QuizContent | null) {
  return (quiz?.questions ?? []).slice(0, QUIZ_BLOOM_MAX);
}

/** The input `playableTemplates` needs: the real stored content plus the derived sources. */
export function playableInput(game: GameContent | null, quiz: QuizContent | null): Parameters<typeof playableTemplates>[0] | null {
  if (!game) return null;
  const g = withGameDefaults(game);
  return { ...g, spellWords: mergedSpellWords(g), quiz: bloomQuestions(quiz) };
}

/** Templates this lesson can play for a class band (empty without a game resource). */
export function playableFor(game: GameContent | null, quiz: QuizContent | null, band: Band): GameKind[] {
  const input = playableInput(game, quiz);
  return input ? playableTemplates(input, band) : [];
}

/** The content served to a student, with the derived parts added. `seed` makes the quiz option order repeatable. */
export function servedGame(game: GameContent, quiz: QuizContent | null, seed: string): ServedGame {
  const g = withGameDefaults(game);
  const questions = bloomQuestions(quiz);
  return { ...g, spellWords: mergedSpellWords(g), ...(questions.length ? { quiz: questions.map((q) => toPracticeQuestion(q, seed)) } : {}) };
}

/** A lesson's READY GAME and QUIZ resources, in the requested language (null when missing or not ready). */
export function bundleOf(resources: { kind: string; status?: string; contentEn: unknown; contentAr: unknown }[], locale: Locale): { game: GameContent | null; quiz: QuizContent | null } {
  const pick = <T>(kind: string): T | null => {
    const r = resources.find((x) => x.kind === kind && (x.status === undefined || x.status === "READY"));
    return r ? contentOf<T>(r as never, locale).content : null;
  };
  return { game: pick<GameContent>("GAME"), quiz: pick<QuizContent>("QUIZ") };
}

/** How many items one round of a game has, read from the served content (the client only reports counts). */
export function gameRoundSize(game: GameKind, content: ServedGame): number {
  switch (game) {
    case "MATCH":
    case "MEMORY":
    case "LISTEN":
    case "REVEAL":
    case "RUSH":
      return content.pairs.length;
    case "SORT":
      return content.sortItems.length;
    case "TRUE_FALSE":
      return content.statements.length;
    case "ODD_ONE_OUT":
      return content.oddOneOut?.length ?? 0;
    case "EQUATION":
      return content.equationTiles.length;
    case "FILL_BLANK":
      return content.fillBlanks?.length ?? 0;
    case "SENTENCE_BUILDER":
      return content.sentenceBuilds?.length ?? 0;
    case "STORY_TRAIL":
      return (content.story ?? []).filter((p) => p.question).length; // the checkpoints
    case "LETTERS":
      return content.spellWords?.length ?? 0;
    case "QUIZ_BLOOM":
      return content.quiz?.length ?? 0;
  }
}
