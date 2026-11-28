import type { ZodType } from "zod";
import {
  CardsContentSchema,
  GameContentSchema,
  LIMITS,
  QuizContentSchema,
  SlidesContentSchema,
  WorksheetContentSchema,
  type Blueprint,
  type CardsContent,
  type GameContent,
  type QuizContent,
  type ResourceKind,
  type SlidesContent,
  type WorksheetContent,
} from "@helpo/shared";

export type ResourceContent = SlidesContent | WorksheetContent | QuizContent | GameContent | CardsContent;

export const CONTENT_SCHEMAS: Record<ResourceKind, ZodType<ResourceContent>> = {
  SLIDES: SlidesContentSchema,
  WORKSHEET: WorksheetContentSchema,
  QUIZ: QuizContentSchema,
  GAME: GameContentSchema,
  CARDS: CardsContentSchema,
};

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

/** Lower-case, no punctuation, single spaces: the key for duplicate and grounding comparisons. */
export function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Worksheet items are addressed as A1, A2... across all sections. */
export function worksheetItems(w: WorksheetContent) {
  return w.sections.flatMap((s) => s.items);
}

/** Business rules the structured-output subset cannot express. Returns problems; empty means fine. */
export function contentProblems(kind: ResourceKind, content: ResourceContent, opts: { quizCount?: number; objectiveCodes?: string[]; gameV3?: boolean } = {}): string[] {
  const out: string[] = [];
  switch (kind) {
    case "SLIDES":
      out.push(...slidesProblems(content as SlidesContent, opts.objectiveCodes));
      break;
    case "WORKSHEET": {
      const w = content as WorksheetContent;
      const items = worksheetItems(w);
      if (w.sections.length < 2) out.push("Expected at least 2 sections.");
      if (items.length < 6) out.push(`Expected at least 6 items, got ${items.length}.`);
      items.forEach((it, i) => {
        if (!it.prompt.trim() || !it.answer.trim()) out.push(`Item ${i + 1} needs a prompt and an answer.`);
      });
      w.sections.forEach((s, i) => {
        if (s.type === "mcq" && s.items.some((it) => !it.options || it.options.length < 3)) out.push(`Section ${i + 1} (mcq) needs options on every item.`);
      });
      break;
    }
    case "QUIZ": {
      const qs = (content as QuizContent).questions;
      const want = opts.quizCount;
      if (qs.length < LIMITS.quiz.min || qs.length > LIMITS.quiz.max) out.push(`Expected ${LIMITS.quiz.min} to ${LIMITS.quiz.max} questions, got ${qs.length}.`);
      else if (want && Math.abs(qs.length - want) > 1) out.push(`Expected about ${want} questions, got ${qs.length}.`);
      qs.forEach((q) => {
        if (!q.prompt.trim()) out.push(`${q.id} has an empty prompt.`);
        if (q.type === "mcq" || q.type === "tf") {
          const n = q.options?.length ?? 0;
          const correct = q.options?.filter((o) => o.correct).length ?? 0;
          if (q.type === "mcq" && n < 3) out.push(`${q.id} (mcq) needs 4 options.`);
          if (q.type === "tf" && n !== 2) out.push(`${q.id} (tf) needs exactly 2 options.`);
          if (correct !== 1) out.push(`${q.id} must have exactly one correct option, has ${correct}.`);
          if (q.options?.some((o) => !o.text.trim())) out.push(`${q.id} has an empty option.`);
        } else if (q.type === "short") {
          if (!q.acceptedAnswers?.length) out.push(`${q.id} (short) needs acceptedAnswers.`);
        } else if ((q.pairs?.length ?? 0) < 3) out.push(`${q.id} (matching) needs at least 3 pairs.`);
      });
      break;
    }
    case "GAME": {
      const g = content as GameContent;
      if (g.pairs.length < 6) out.push("Expected at least 6 pairs.");
      if (g.sortItems.length < 6) out.push("Expected at least 6 sort items.");
      if (g.equationTiles.length < 4) out.push("Expected at least 4 equation tiles.");
      if (g.statements.length < 6) out.push("Expected at least 6 true/false statements.");
      out.push(...oddOneOutProblems(g));
      // game.v3 content: item rules always apply; the counts are only demanded of freshly generated content
      // (older stored games have none of these fields and stay valid when a teacher edits them)
      out.push(...fillBlankProblems(g, opts.gameV3), ...sentenceBuildProblems(g, opts.gameV3), ...storyProblems(g, opts.gameV3), ...spellWordProblems(g, opts.gameV3));
      break;
    }
    case "CARDS": {
      const cs = (content as CardsContent).cards;
      if (cs.length < LIMITS.cards.min || cs.length > LIMITS.cards.max) out.push(`Expected ${LIMITS.cards.min} to ${LIMITS.cards.max} cards, got ${cs.length}.`);
      cs.forEach((c, i) => {
        if (!c.front.trim() || !c.back.trim()) out.push(`Card ${i + 1} is empty.`);
        if (words(c.front) > LIMITS.cards.frontWords + 4) out.push(`Card ${i + 1} front is too long.`);
        if (words(c.back) > LIMITS.cards.backWords + 10) out.push(`Card ${i + 1} back is too long.`);
      });
      break;
    }
  }
  return out;
}

/** Words allowed in a bullet: the prompted limit plus a little slack (the prompt asks for the exact limit). */
const BULLET_SLACK = 2;

/**
 * Slides rules (slides.v2): 8 to 14 slides, a title first and a summary last, at least one quizBreak, no repeated
 * bullets, short bullets, known objective codes, and the fields each layout needs. `objectiveCodes` is optional
 * (a lesson without objectives skips that check).
 */
export function slidesProblems(deck: SlidesContent, objectiveCodes?: string[]): string[] {
  const out: string[] = [];
  const s = deck.slides;
  const L = LIMITS.slides;
  if (s.length < L.min || s.length > L.max) out.push(`Expected ${L.min} to ${L.max} slides, got ${s.length}.`);
  if (s.length && s[0].layout !== "title") out.push("The first slide must use the title layout.");
  if (s.length && s[s.length - 1].layout !== "summary") out.push("The last slide must use the summary layout.");
  if (!s.some((x) => x.layout === "quizBreak")) out.push("Add at least one quizBreak slide (a check for understanding).");
  const known = objectiveCodes?.length ? new Set(objectiveCodes) : null;
  const seen = new Map<string, number>();
  const tooLong = (t: string) => words(t) > L.bulletWords + BULLET_SLACK;
  s.forEach((x, i) => {
    const n = `Slide ${i + 1}`;
    if (!x.title.trim()) out.push(`${n} has no title.`);
    if (x.bullets.length > L.bullets) out.push(`${n} has more than ${L.bullets} bullets.`);
    if (x.bullets.some(tooLong)) out.push(`${n} has a bullet longer than ${L.bulletWords} words.`);
    if (x.keyIdea && words(x.keyIdea) > L.bulletWords + 6) out.push(`${n} keyIdea is too long.`);
    if (x.takeaways?.some((t) => words(t) > L.bulletWords + 6)) out.push(`${n} has a takeaway that is too long.`);
    for (const b of x.bullets) {
      const k = normalizeText(b);
      if (!k) out.push(`${n} has an empty bullet.`);
      else if (seen.has(k)) out.push(`${n} repeats a bullet from slide ${(seen.get(k) ?? 0) + 1}: "${b.trim().slice(0, 40)}".`);
      else seen.set(k, i);
    }
    if (known) {
      const bad = x.objectiveCodes.filter((c) => !known.has(c));
      if (bad.length) out.push(`${n} lists unknown objective codes: ${bad.join(", ")}. Use only ${[...known].join(", ")}.`);
    }
    switch (x.layout) {
      case "title":
        if (!x.question?.trim()) out.push(`${n} (title) needs a hook question in "question".`);
        break;
      case "bullets":
        if (!x.bullets.length) out.push(`${n} (bullets) needs at least one bullet.`);
        break;
      case "twoColumn":
        if (x.columns?.length !== 2) out.push(`${n} (twoColumn) needs exactly 2 columns.`);
        else if (x.columns.some((c) => !c.heading.trim() || c.points.length < 1 || c.points.length > L.bullets || c.points.some(tooLong))) out.push(`${n} (twoColumn) needs a heading and 1 to ${L.bullets} short points in each column.`);
        break;
      case "definition":
        if (!x.term?.trim() || !x.definition?.trim()) out.push(`${n} (definition) needs a term and a definition.`);
        break;
      case "process":
        if (!x.steps || x.steps.length < 2 || x.steps.length > 6) out.push(`${n} (process) needs 2 to 6 steps.`);
        else if (x.steps.some((t) => !t.title.trim() || !t.detail.trim())) out.push(`${n} (process) has an empty step.`);
        break;
      case "quizBreak": {
        const o = x.options ?? [];
        if (!x.question?.trim()) out.push(`${n} (quizBreak) needs a question.`);
        if (o.length < 3 || o.length > 4) out.push(`${n} (quizBreak) needs 3 or 4 options.`);
        if (o.some((t) => !t.trim()) || new Set(o.map(normalizeText)).size !== o.length) out.push(`${n} (quizBreak) has an empty or repeated option.`);
        if (x.answerIndex === null || x.answerIndex < 0 || x.answerIndex >= o.length) out.push(`${n} (quizBreak) needs answerIndex pointing at one option.`);
        break;
      }
      case "summary":
        if (x.takeaways?.length !== 3) out.push(`${n} (summary) needs exactly 3 takeaways.`);
        if (!x.question?.trim()) out.push(`${n} (summary) needs an exit-ticket question in "question".`);
        break;
    }
  });
  return out;
}

/** Odd-one-out rules: 4 to 6 rounds, exactly 4 distinct items each, oddIndex 0..3, a reason. */
export function oddOneOutProblems(g: GameContent): string[] {
  const rounds = g.oddOneOut ?? [];
  const out: string[] = [];
  if (rounds.length < 4 || rounds.length > 6) out.push(`Expected 4 to 6 odd-one-out rounds, got ${rounds.length}.`);
  rounds.forEach((r, i) => {
    const n = i + 1;
    if (r.items.length !== 4) out.push(`Odd-one-out round ${n} needs exactly 4 items, has ${r.items.length}.`);
    if (!Number.isInteger(r.oddIndex) || r.oddIndex < 0 || r.oddIndex > 3) out.push(`Odd-one-out round ${n} needs oddIndex between 0 and 3.`);
    if (r.items.some((x) => !x.trim())) out.push(`Odd-one-out round ${n} has an empty item.`);
    if (new Set(r.items.map(normalizeText)).size !== r.items.length) out.push(`Odd-one-out round ${n} has duplicate items.`);
    if (!r.explanation.trim()) out.push(`Odd-one-out round ${n} needs an explanation.`);
  });
  return out;
}

/* ------------------------------ game.v3 content rules ------------------------------ */

/** Older stored games (before game.v3) lack the new arrays: read them as empty. Never mutates. */
export function withGameDefaults<T>(content: T): T {
  if (!content || typeof content !== "object") return content;
  const g = content as Record<string, unknown>;
  const fill = (key: string) => (Array.isArray(g[key]) ? g[key] : []);
  // pairs gained an emoji (picture reveal): older stored pairs have none, read as null
  const pairs = Array.isArray(g.pairs) ? g.pairs.map((p) => (p && typeof p === "object" && !("emoji" in p) ? { ...p, emoji: null } : p)) : g.pairs;
  return { ...g, pairs, statements: fill("statements"), oddOneOut: fill("oddOneOut"), fillBlanks: fill("fillBlanks"), sentenceBuilds: fill("sentenceBuilds"), story: fill("story"), spellWords: fill("spellWords") } as T;
}

const BLANK = "___";
const blankCount = (sentence: string) => sentence.split(BLANK).length - 1;
const sameText = (a: string, b: string) => normalizeText(a) === normalizeText(b);
const range = (n: number, lo: number, hi: number) => n >= lo && n <= hi;

/** Fill in the blank: 4 to 6 sentences with exactly one ___, the answer among 3 or 4 distinct options. */
export function fillBlankProblems(g: Pick<GameContent, "fillBlanks">, requireCount = false): string[] {
  const items = g.fillBlanks ?? [];
  const out: string[] = [];
  if (requireCount && !range(items.length, 4, 6)) out.push(`Expected 4 to 6 fill-in-the-blank sentences, got ${items.length}.`);
  items.forEach((it, i) => {
    const n = `Fill-in-the-blank ${i + 1}`;
    if (blankCount(it.sentence) !== 1) out.push(`${n} needs exactly one ${BLANK} in the sentence.`);
    if (!it.answer.trim()) out.push(`${n} needs an answer.`);
    if (it.options.some((o) => !o.trim())) out.push(`${n} has an empty option.`);
    if (!range(it.options.length, 3, 4)) out.push(`${n} needs 3 or 4 options, has ${it.options.length}.`);
    if (new Set(it.options.map(normalizeText)).size !== it.options.length) out.push(`${n} has duplicate options.`);
    if (!it.options.some((o) => sameText(o, it.answer))) out.push(`${n}: the answer must be one of the options.`);
  });
  return out;
}

/** Sentence builder: 3 to 5 sentences as ordered word tiles, plus 1 or 2 distractor words that are not in the sentence. */
export function sentenceBuildProblems(g: Pick<GameContent, "sentenceBuilds">, requireCount = false): string[] {
  const items = g.sentenceBuilds ?? [];
  const out: string[] = [];
  if (requireCount && !range(items.length, 3, 5)) out.push(`Expected 3 to 5 sentence builders, got ${items.length}.`);
  items.forEach((it, i) => {
    const n = `Sentence builder ${i + 1}`;
    if (!range(it.words.length, 3, 10)) out.push(`${n} needs 4 to 8 word tiles, has ${it.words.length}.`);
    if (it.words.some((w) => !w.trim())) out.push(`${n} has an empty tile.`);
    if (requireCount && !range(it.distractors.length, 1, 2)) out.push(`${n} needs 1 or 2 distractor words, has ${it.distractors.length}.`);
    if (it.distractors.length > 2) out.push(`${n} has more than 2 distractor words.`);
    if (it.distractors.some((d) => !d.trim() || it.words.some((w) => sameText(w, d)))) out.push(`${n} has an empty distractor or one that is also a tile of the sentence.`);
  });
  return out;
}

/** Story trail: 4 to 6 pages; a page with a question is a checkpoint with exactly 3 options and a valid answerIndex. */
export function storyProblems(g: Pick<GameContent, "story">, requireCount = false): string[] {
  const pages = g.story ?? [];
  const out: string[] = [];
  if (requireCount) {
    if (!range(pages.length, 4, 6)) out.push(`Expected 4 to 6 story pages, got ${pages.length}.`);
    if (pages.filter((p) => p.question?.trim()).length < 2) out.push("The story needs at least 2 checkpoint questions (about every other page).");
  }
  pages.forEach((p, i) => {
    const n = `Story page ${i + 1}`;
    if (!p.text.trim()) out.push(`${n} has no text.`);
    const checkpoint = Boolean(p.question?.trim()) || (p.options?.length ?? 0) > 0 || p.answerIndex !== null;
    if (!checkpoint) return;
    if (!p.question?.trim()) out.push(`${n} has options but no question.`);
    const opts = p.options ?? [];
    if (opts.length !== 3) out.push(`${n} checkpoint needs exactly 3 options, has ${opts.length}.`);
    if (opts.some((o) => !o.trim()) || new Set(opts.map(normalizeText)).size !== opts.length) out.push(`${n} checkpoint has an empty or repeated option.`);
    if (p.answerIndex === null || !Number.isInteger(p.answerIndex) || p.answerIndex < 0 || p.answerIndex >= opts.length) out.push(`${n} checkpoint needs answerIndex pointing at one option.`);
  });
  return out;
}

/** Letter bloom: 4 to 6 single words of 3 to 12 letters (no spaces), each with a hint. */
export function spellWordProblems(g: Pick<GameContent, "spellWords">, requireCount = false): string[] {
  const items = g.spellWords ?? [];
  const out: string[] = [];
  // 3 is enough once post-processing has dropped an unusable word: the game tops up from the pairs.
  if (requireCount && !range(items.length, 3, 6)) out.push(`Expected 4 to 6 spelling words, got ${items.length}.`);
  const seen = new Set<string>();
  items.forEach((it, i) => {
    const n = `Spelling word ${i + 1}`;
    if (!it.word || /\s/.test(it.word)) out.push(`${n} must be a single word without spaces.`);
    const len = [...it.word].length;
    if (!range(len, 3, 12)) out.push(`${n} must have 3 to 12 letters, has ${len}.`);
    if (!it.hint.trim()) out.push(`${n} needs a hint.`);
    const k = it.word.toLowerCase();
    if (seen.has(k)) out.push(`${n} repeats an earlier word.`);
    seen.add(k);
  });
  return out;
}

/** Blueprint rules (spec section 5). */
export function blueprintProblems(b: Blueprint): string[] {
  const L = LIMITS.blueprint;
  const out: string[] = [];
  if (b.objectives.length < L.objectivesMin || b.objectives.length > L.objectivesMax) out.push(`Expected ${L.objectivesMin} to ${L.objectivesMax} objectives.`);
  if (b.keyConcepts.length < L.conceptsMin || b.keyConcepts.length > L.conceptsMax) out.push(`Expected ${L.conceptsMin} to ${L.conceptsMax} key concepts.`);
  if (b.vocabulary.length > L.vocabularyMax) out.push(`At most ${L.vocabularyMax} vocabulary terms.`);
  if (b.commonMisconceptions.length > L.misconceptionsMax) out.push(`At most ${L.misconceptionsMax} misconceptions.`);
  return out;
}

/* ------------------------------ grounding & duplicates ------------------------------ */

/** Names a generated item may legitimately be about. */
export function groundingSet(b: Blueprint): Set<string> {
  return new Set([...b.keyConcepts.map((c) => normalizeText(c.name)), ...b.vocabulary.map((v) => normalizeText(v.term))]);
}

const grounded = (concept: string, set: Set<string>) => {
  const n = normalizeText(concept);
  if (set.has(n)) return true;
  // tolerate "the stomata" vs "stomata": one contains the other
  for (const g of set) if (g && (n.includes(g) || g.includes(n)) && n.length > 2) return true;
  return false;
};

/** Drops quiz questions and cards whose `concept` is not in the blueprint. Returns the cleaned content and how many were dropped. */
export function dropUngrounded(kind: ResourceKind, content: ResourceContent, b: Blueprint): { content: ResourceContent; dropped: number } {
  const set = groundingSet(b);
  if (kind === "QUIZ") {
    const q = content as QuizContent;
    const kept = q.questions.filter((x) => grounded(x.concept, set));
    return { content: { questions: kept }, dropped: q.questions.length - kept.length };
  }
  if (kind === "CARDS") {
    const c = content as CardsContent;
    const kept = c.cards.filter((x) => grounded(x.concept, set));
    return { content: { cards: kept }, dropped: c.cards.length - kept.length };
  }
  return { content, dropped: 0 };
}

/** Removes duplicate questions and cards by normalized text (first one wins). */
export function dedupe(kind: ResourceKind, content: ResourceContent): { content: ResourceContent; removed: number } {
  if (kind === "QUIZ") {
    const seen = new Set<string>();
    const q = content as QuizContent;
    const kept = q.questions.filter((x) => {
      const k = normalizeText(x.prompt);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    return { content: { questions: kept }, removed: q.questions.length - kept.length };
  }
  if (kind === "CARDS") {
    const seen = new Set<string>();
    const c = content as CardsContent;
    const kept = c.cards.filter((x) => {
      const k = normalizeText(x.front);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    return { content: { cards: kept }, removed: c.cards.length - kept.length };
  }
  return { content, removed: 0 };
}

/** Script check: does the text look like the language the blueprint asked for? */
export function languageMatches(texts: string[], language: string): boolean {
  const joined = texts.join(" ");
  const arabic = (joined.match(/[؀-ۿ]/g) ?? []).length;
  const latin = (joined.match(/[A-Za-z]/g) ?? []).length;
  if (arabic + latin < 20) return true; // too little text to judge
  const ratio = arabic / (arabic + latin);
  return language.toLowerCase().startsWith("ar") ? ratio > 0.5 : ratio < 0.3;
}

/** Every human-readable string in a content object (used by the language check). */
export function collectTexts(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) value.forEach((v) => collectTexts(v, out));
  else if (value && typeof value === "object") Object.values(value).forEach((v) => collectTexts(v, out));
  return out;
}

/* --------------------------------- post-processing --------------------------------- */

const MAX_GAME_ITEMS = { fillBlanks: 6, sentenceBuilds: 5, story: 6, spellWords: 6 } as const;

/** Keeps the first item of each normalized key. */
function uniqueBy<T>(items: T[], key: (t: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((t) => {
    const k = key(t);
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/**
 * Game post-processing (game.v3). Odd-one-out: keep well-formed rounds only (a broken round would be unplayable), at
 * most 6; fewer than 4 triggers a retry. The new templates: trim, normalise the blank to `___`, de-duplicate, shuffle
 * the options of fill-in-the-blank and of the story checkpoints (answerIndex follows) and cap the lists. Word tiles keep
 * their order: it is the answer.
 */
export function postProcessGame(input: GameContent, rng: () => number = Math.random): GameContent {
  const g = withGameDefaults(input);
  const rounds = g.oddOneOut
    .map((r) => ({ ...r, items: r.items.map((x) => x.trim()), explanation: r.explanation.trim() }))
    .filter((r) => r.items.length === 4 && Number.isInteger(r.oddIndex) && r.oddIndex >= 0 && r.oddIndex <= 3 && new Set(r.items.map(normalizeText)).size === 4 && r.items.every(Boolean))
    .slice(0, 6);
  const fillBlanks = uniqueBy(
    g.fillBlanks.map((f) => ({
      sentence: f.sentence.trim().replace(/_{2,}/g, BLANK),
      answer: f.answer.trim(),
      options: shuffle(uniqueBy(f.options.map((o) => o.trim()), normalizeText), rng),
    })),
    (f) => normalizeText(f.sentence),
  ).slice(0, MAX_GAME_ITEMS.fillBlanks);
  const sentenceBuilds = uniqueBy(
    g.sentenceBuilds.map((s) => {
      const words = s.words.map((w) => w.trim()).filter(Boolean);
      return { words, distractors: uniqueBy(s.distractors.map((d) => d.trim()), normalizeText).filter((d) => !words.some((w) => sameText(w, d))).slice(0, 2) };
    }),
    (s) => normalizeText(s.words.join(" ")),
  ).slice(0, MAX_GAME_ITEMS.sentenceBuilds);
  const story = g.story.slice(0, MAX_GAME_ITEMS.story).map((p) => {
    const text = p.text.trim();
    const question = p.question?.trim() || null;
    const options = p.options?.map((o) => o.trim()) ?? null;
    if (!question || !options) return { text, question: null, options: null, answerIndex: null };
    const answer = p.answerIndex === null ? null : Math.round(p.answerIndex);
    if (answer === null || answer < 0 || answer >= options.length) return { text, question, options, answerIndex: answer };
    const order = shuffle(options.map((_, i) => i), rng);
    return { text, question, options: order.map((i) => options[i]), answerIndex: order.indexOf(answer) };
  });
  // A word Letter bloom cannot use (a space, under 3 or over 12 letters, no hint) is dropped here rather than sent
  // back for a full repair: one long word ("precipitation") used to cost a second, slower call for the whole game.
  // The game tops up from the pairs when fewer than 4 remain.
  const spellWords = uniqueBy(
    g.spellWords.map((w) => ({ word: w.word.trim(), hint: w.hint.trim() })),
    (w) => w.word.toLowerCase(),
  )
    .filter((w) => !/\s/.test(w.word) && [...w.word].length >= 3 && [...w.word].length <= 12 && w.hint.length > 0)
    .slice(0, MAX_GAME_ITEMS.spellWords);
  const pairs = g.pairs.map((p) => ({ ...p, emoji: cleanEmoji(p.emoji) }));
  const whole = (n: number | null) => (n === null ? null : Math.round(n));
  return { ...g, pairs, timeLimitSec: whole(g.timeLimitSec), gridSize: whole(g.gridSize), oddOneOut: rounds, fillBlanks, sentenceBuilds, story, spellWords };
}

/** A pair's picture: one short emoji, never text. Anything with letters or digits (or very long) becomes null. */
export function cleanEmoji(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const e = value.trim();
  if (!e || e.length > 8 || /[\p{L}\p{N}]/u.test(e)) return null;
  return e;
}

/** Mulberry32, so tests (and the demo) can shuffle deterministically. */
export function seededRng(seed: number): () => number {
  let a = Math.imul(seed, 1); // to int32, like `| 0`
  return () => {
    a = Math.imul(a + 0x6d2b79f5, 1);
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher-Yates that returns a new array. */
export function shuffle<T>(items: T[], rng: () => number = Math.random): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const DIFFICULTY_ORDER = { easy: 0, medium: 1, hard: 2 } as const;

/**
 * Quiz post-processing: trim text, shuffle mcq options (tf keeps True/False order), keep exactly one correct option
 * (the first flagged one wins), order questions easy to hard and renumber the ids.
 */
export function postProcessQuiz(quiz: QuizContent, rng: () => number = Math.random): QuizContent {
  const questions = quiz.questions.map((q) => {
    let options = q.options?.map((o) => ({ text: o.text.trim(), correct: o.correct })) ?? null;
    if (options && (q.type === "mcq" || q.type === "tf")) {
      const first = options.findIndex((o) => o.correct);
      options = options.map((o, i) => ({ ...o, correct: i === (first < 0 ? 0 : first) }));
      if (q.type === "mcq") options = shuffle(options, rng);
    }
    return { ...q, prompt: q.prompt.trim(), explanation: q.explanation.trim(), options };
  });
  const sorted = questions
    .map((q, i) => ({ q, i }))
    .sort((a, b) => DIFFICULTY_ORDER[a.q.difficulty] - DIFFICULTY_ORDER[b.q.difficulty] || a.i - b.i)
    .map(({ q }, n) => ({ ...q, id: `Q${n + 1}` }));
  return { questions: sorted };
}

export function postProcessWorksheet(w: WorksheetContent): WorksheetContent {
  const total = worksheetItems(w).reduce((n, it) => n + it.points, 0);
  return { ...w, title: w.title.trim(), instructions: w.instructions.trim(), totalPoints: total };
}

const clean = (v: string | null): string | null => (v && v.trim() ? v.trim().replace(/\s+/g, " ") : null);

/** Slides post-processing: trim every text, drop empty or repeated bullets, cap the lists, keep answerIndex inside the options. */
export function postProcessSlides(deck: SlidesContent): SlidesContent {
  const L = LIMITS.slides;
  const slides = deck.slides.map((x) => {
    const seen = new Set<string>();
    const bullets = x.bullets
      .map((b) => b.trim().replace(/\s+/g, " "))
      .filter((b) => {
        const k = normalizeText(b);
        if (!k || seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .slice(0, L.bullets);
    const options = x.options ? x.options.map((o) => o.trim()).filter(Boolean).slice(0, 4) : null;
    return {
      ...x,
      title: x.title.trim(),
      subtitle: clean(x.subtitle),
      keyIdea: clean(x.keyIdea),
      bullets,
      columns: x.columns ? x.columns.map((c) => ({ heading: c.heading.trim(), points: c.points.map((p) => p.trim()).filter(Boolean).slice(0, L.bullets) })) : null,
      term: clean(x.term),
      definition: clean(x.definition),
      example: clean(x.example),
      steps: x.steps ? x.steps.map((t) => ({ title: t.title.trim(), detail: t.detail.trim() })).slice(0, 6) : null,
      question: clean(x.question),
      options,
      answerIndex: options && x.answerIndex !== null && x.answerIndex >= 0 && x.answerIndex < options.length ? x.answerIndex : null,
      takeaways: x.takeaways ? x.takeaways.map((t) => t.trim()).filter(Boolean).slice(0, 3) : null,
      speakerNotes: x.speakerNotes.trim(),
      imagePrompt: clean(x.imagePrompt),
      emoji: clean(x.emoji),
    };
  });
  return { deckTitle: deck.deckTitle.trim(), slides };
}

/** Index of the correct option of a question (mcq / tf), or null. */
export function correctIndex(q: { options: { correct: boolean }[] | null }): number | null {
  const i = q.options?.findIndex((o) => o.correct) ?? -1;
  return i < 0 ? null : i;
}

/* ---- item addressing: which text a check refers to ("Q4", "A5", "S3", "C2", "G1") ---- */

function indexOf(ref: string, prefix: string): number | null {
  const m = new RegExp(`^${prefix}(\\d+)$`, "i").exec(ref.trim());
  return m ? Number(m[1]) - 1 : null;
}

/** The one text of a slide that a review check can read and replace: its first bullet, else the layout's main text. */
function slideText(x: SlidesContent["slides"][number] | undefined): { get(): string | null; set(t: string): void } | null {
  if (!x) return null;
  if (x.bullets.length) return { get: () => x.bullets[0], set: (t) => void (x.bullets[0] = t) };
  if (x.definition) return { get: () => x.definition, set: (t) => void (x.definition = t) };
  if (x.question) return { get: () => x.question, set: (t) => void (x.question = t) };
  const tk = x.takeaways;
  if (tk?.length) return { get: () => tk[0], set: (t) => void (tk[0] = t) };
  const pts = x.columns?.[0]?.points;
  if (pts?.length) return { get: () => pts[0], set: (t) => void (pts[0] = t) };
  const st = x.steps;
  if (st?.length) return { get: () => st[0].detail, set: (t) => void (st[0].detail = t) };
  return null;
}

/** The single text a check can replace for each resource kind. */
export function getItemText(kind: ResourceKind, content: ResourceContent, ref: string): string | null {
  switch (kind) {
    case "QUIZ": {
      const qs = (content as QuizContent).questions;
      return (qs.find((x) => x.id.toLowerCase() === ref.toLowerCase()) ?? qs[indexOf(ref, "Q") ?? -1])?.prompt ?? null;
    }
    case "WORKSHEET":
      return worksheetItems(content as WorksheetContent)[indexOf(ref, "A") ?? -1]?.prompt ?? null;
    case "SLIDES":
      return slideText((content as SlidesContent).slides[indexOf(ref, "S") ?? -1])?.get() ?? null;
    case "CARDS":
      return (content as CardsContent).cards[indexOf(ref, "C") ?? -1]?.front ?? null;
    case "GAME":
      return (content as GameContent).pairs[indexOf(ref, "G") ?? -1]?.right ?? null;
  }
}

/** Returns new content with the item's text replaced, or null when the item cannot be found. Never mutates. */
export function setItemText(kind: ResourceKind, content: ResourceContent, ref: string, text: string): ResourceContent | null {
  if (getItemText(kind, content, ref) === null) return null;
  const copy = structuredClone(content);
  switch (kind) {
    case "QUIZ": {
      const qs = (copy as QuizContent).questions;
      (qs.find((x) => x.id.toLowerCase() === ref.toLowerCase()) ?? qs[indexOf(ref, "Q") ?? -1]).prompt = text;
      break;
    }
    case "WORKSHEET":
      worksheetItems(copy as WorksheetContent)[indexOf(ref, "A") ?? -1].prompt = text;
      break;
    case "SLIDES":
      slideText((copy as SlidesContent).slides[indexOf(ref, "S") ?? -1])?.set(text);
      break;
    case "CARDS":
      (copy as CardsContent).cards[indexOf(ref, "C") ?? -1].front = text;
      break;
    case "GAME":
      (copy as GameContent).pairs[indexOf(ref, "G") ?? -1].right = text;
      break;
  }
  return copy;
}

/** Number of statements a teacher-facing review covers (used for the "traced" counter). */
export function countStatements(kind: ResourceKind, content: ResourceContent): number {
  switch (kind) {
    case "QUIZ":
      return (content as QuizContent).questions.length;
    case "WORKSHEET":
      return worksheetItems(content as WorksheetContent).length;
    case "SLIDES":
      return (content as SlidesContent).slides.length;
    case "CARDS":
      return (content as CardsContent).cards.length;
    case "GAME":
      return (content as GameContent).pairs.length;
  }
}
