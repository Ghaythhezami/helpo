import type { Blueprint, CardsContent, Objective } from "@helpo/shared";

/**
 * The one-page summary card of a lesson ("one simple summary card about the lesson", owner request): built from what
 * the kit already holds (the analysis blueprint, else the flash cards), so it costs no extra AI request.
 */
export interface SummaryCard {
  title: string;
  meta: string | null; // "Grade 8 · Science"
  bigIdea: string | null; // two sentences at most
  keyIdeas: { name: string; text: string }[]; // at most 5
  words: { term: string; meaning: string }[]; // at most 6
  steps: { name: string; steps: string[] } | null; // the first process, at most 6 steps
  watchOut: string[]; // common misconceptions, at most 2
  goals: string[]; // "I can ..." objectives, at most 4
}

const MAX_IDEAS = 5;
const MAX_WORDS = 6;
const MAX_STEPS = 6;

/** The first `n` sentences of a text (never cuts inside a sentence). */
export function firstSentences(text: string, n: number): string {
  const parts = text.trim().match(/[^.!?؟]+[.!?؟]+["'”)]*\s*|[^.!?؟]+$/g) ?? [];
  return parts.slice(0, n).join("").trim();
}

/** Sentences that talk ABOUT the lesson to the teacher ("This 45-minute lesson introduces...", "Students will..."). */
const TEACHER_META = /^(?:this|in this|the)\b[^.]{0,40}\blesson\b|^(?:students|learners|pupils)\s+(?:will|learn|explore|discover|should)\b|^هذا الدرس|^في هذا الدرس|^سيتعلم الطلاب/i;

/** The big idea of a summary: up to two sentences that state the content itself, skipping teacher-facing framing. */
export function bigIdeaOf(summary: string): string {
  const sentences = summary.trim().match(/[^.!?؟]+[.!?؟]+["'”)]*\s*|[^.!?؟]+$/g) ?? [];
  const content = sentences.filter((x) => !TEACHER_META.test(x.trim()));
  return (content.length ? content : sentences).slice(0, 2).join("").trim();
}

/** Shortens to about `max` characters at a word boundary, with an ellipsis. */
export function clip(text: string, max: number): string {
  const s = text.trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

function goalsOf(objectives: Objective[]): string[] {
  return objectives.slice(0, 4).map((o) => clip(o.text, 110));
}

export function summaryCardOf(input: { title: string; blueprint: Blueprint | null; cards: CardsContent | null; objectives: Objective[] }): SummaryCard {
  const { title, blueprint: bp, cards, objectives } = input;
  const fromCards = cards?.cards ?? [];
  if (bp) {
    const process = bp.processes.find((p) => p.steps.length >= 2) ?? null;
    return {
      title,
      meta: [bp.gradeLevel, bp.subject].filter(Boolean).join(" · ") || null,
      bigIdea: bp.summary ? clip(bigIdeaOf(bp.summary), 260) : null,
      keyIdeas: bp.keyConcepts.slice(0, MAX_IDEAS).map((c) => ({ name: c.name, text: clip(c.definition, 120) })),
      words: bp.vocabulary.slice(0, MAX_WORDS).map((v) => ({ term: v.term, meaning: clip(v.meaning, 80) })),
      steps: process ? { name: process.name, steps: process.steps.slice(0, MAX_STEPS).map((s) => clip(s, 90)) } : null,
      watchOut: bp.commonMisconceptions.slice(0, 2).map((m) => clip(m, 120)),
      goals: goalsOf(objectives.length ? objectives : bp.objectives),
    };
  }
  // No blueprint (an older kit): the flash cards carry the same ideas.
  const byTag = (tag: string) => fromCards.filter((c) => c.tag === tag);
  const concepts = [...byTag("concept"), ...byTag("fact")];
  return {
    title,
    meta: null,
    bigIdea: concepts[0] ? clip(concepts[0].back, 260) : null,
    keyIdeas: concepts.slice(concepts[0] ? 1 : 0, MAX_IDEAS + 1).map((c) => ({ name: clip(c.front, 60), text: clip(c.back, 120) })),
    words: byTag("vocabulary").slice(0, MAX_WORDS).map((c) => ({ term: c.front, meaning: clip(c.back, 80) })),
    steps: null,
    watchOut: [],
    goals: goalsOf(objectives),
  };
}

/** True when the card has enough to be worth showing (otherwise the deck stays the default view). */
export function hasSummary(card: SummaryCard): boolean {
  return Boolean(card.bigIdea) || card.keyIdeas.length > 0 || card.words.length > 0;
}
