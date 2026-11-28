import type { Band, GameContent } from "@helpo/shared";
import { POINTS_PER_HINT } from "@helpo/shared";
import { seededRandom, shuffleSeeded } from "./shuffle";

/**
 * Solo Arena engine: you and three bots answer the same short question list.
 * Pure and deterministic from `seed` (no Math.random, no clocks): the bots' picks and answer times are derived from it,
 * so the leaderboard can be recomputed at any moment from the student's own answers.
 */

export const ARENA_MAX_QUESTIONS = 10;
export const ARENA_MIN_QUESTIONS = 5;
export const ARENA_BASE_POINTS = 100;
export const ARENA_SPEED_BONUS = 50;

export interface ArenaBandConfig {
  /** Seconds per question; null = untimed (Explorer). */
  limit: number | null;
  /** Bot skill range: probability of a correct answer. */
  skill: readonly [number, number];
  /** Explorer: free hints, no speed bonus and no individual ranking. */
  explorer: boolean;
}

export const ARENA_BANDS: Record<Band, ArenaBandConfig> = {
  EXPLORER: { limit: null, skill: [0.45, 0.6], explorer: true },
  NAVIGATOR: { limit: 20, skill: [0.6, 0.75], explorer: false },
  STUDIO: { limit: 12, skill: [0.75, 0.9], explorer: false },
};

export type ArenaKind = "tf" | "fill" | "odd" | "pair" | "quiz";

export interface ArenaQuestion {
  id: string;
  kind: ArenaKind;
  prompt: string;
  options: string[];
  correct: number;
  reason: string;
}

/** Localised bits the pure engine cannot know. `pair` contains `{x}`. */
export interface ArenaLabels {
  yes: string;
  no: string;
  odd: string;
  pair: string;
  fill: string;
  tf: string;
}

export interface ArenaQuizItem {
  id: string;
  prompt: string;
  options: string[];
  correctIndex?: number | null;
  explanation?: string;
}

const clean = (s: string) => s.trim();

function tfQuestions(content: GameContent, labels: ArenaLabels): ArenaQuestion[] {
  return content.statements
    .filter((s) => clean(s.text))
    .map((s, i) => ({ id: `tf${i}`, kind: "tf" as const, prompt: s.text, options: [labels.yes, labels.no], correct: s.isTrue ? 0 : 1, reason: s.explanation ?? "" }));
}

function fillQuestions(content: GameContent, seed: string): ArenaQuestion[] {
  const out: ArenaQuestion[] = [];
  content.fillBlanks.forEach((f, i) => {
    const opts = [...new Set([f.answer, ...f.options].map(clean).filter(Boolean))].slice(0, 4);
    const answer = clean(f.answer);
    if (opts.length < 2 || !opts.includes(answer)) return;
    const shuffled = shuffleSeeded(opts, `${seed}:fill:${i}`);
    out.push({ id: `fill${i}`, kind: "fill", prompt: f.sentence, options: shuffled, correct: shuffled.indexOf(answer), reason: f.sentence.replace(/_{2,}/, answer) });
  });
  return out;
}

function oddQuestions(content: GameContent, seed: string, labels: ArenaLabels): ArenaQuestion[] {
  const out: ArenaQuestion[] = [];
  content.oddOneOut.forEach((o, i) => {
    const items = o.items.map(clean);
    const odd = items[o.oddIndex];
    if (items.length < 3 || odd === undefined || new Set(items).size !== items.length) return;
    const shuffled = shuffleSeeded(items.slice(0, 4).includes(odd) ? items.slice(0, 4) : [odd, ...items.slice(0, 3)], `${seed}:odd:${i}`);
    out.push({ id: `odd${i}`, kind: "odd", prompt: labels.odd, options: shuffled, correct: shuffled.indexOf(odd), reason: o.explanation ?? "" });
  });
  return out;
}

function pairQuestions(content: GameContent, seed: string, labels: ArenaLabels): ArenaQuestion[] {
  const out: ArenaQuestion[] = [];
  const rights = [...new Set(content.pairs.map((p) => clean(p.right)).filter(Boolean))];
  content.pairs.forEach((p, i) => {
    const right = clean(p.right);
    const others = shuffleSeeded(rights.filter((r) => r !== right), `${seed}:paird:${i}`).slice(0, 3);
    if (!clean(p.left) || !right || others.length < 3) return;
    const opts = shuffleSeeded([right, ...others], `${seed}:pair:${i}`);
    out.push({ id: `pair${i}`, kind: "pair", prompt: labels.pair.replace("{x}", clean(p.left)), options: opts, correct: opts.indexOf(right), reason: `${clean(p.left)}: ${right}` });
  });
  return out;
}

/** Quiz items count only when they carry a numeric `correctIndex` (students never receive the key). */
function quizQuestions(quiz: ArenaQuizItem[] | undefined): ArenaQuestion[] {
  return (quiz ?? [])
    .filter((q) => typeof q.correctIndex === "number" && q.correctIndex >= 0 && q.correctIndex < q.options.length && q.options.length >= 2)
    .map((q) => ({ id: `quiz${q.id}`, kind: "quiz" as const, prompt: q.prompt, options: q.options.slice(0, 4), correct: q.correctIndex as number, reason: q.explanation ?? "" }))
    .filter((q) => q.correct < q.options.length);
}

/** Mixed question list: round-robin over the types (each pool shuffled), then shuffled again; at most 10. */
export function buildQuestions(content: GameContent, seed: string, labels: ArenaLabels, quiz?: ArenaQuizItem[]): ArenaQuestion[] {
  const pools = [
    shuffleSeeded(tfQuestions(content, labels), `${seed}:p0`),
    shuffleSeeded(fillQuestions(content, seed), `${seed}:p1`),
    shuffleSeeded(oddQuestions(content, seed, labels), `${seed}:p2`),
    shuffleSeeded(pairQuestions(content, seed, labels), `${seed}:p3`),
    shuffleSeeded(quizQuestions(quiz), `${seed}:p4`),
  ];
  const picked: ArenaQuestion[] = [];
  for (let round = 0; picked.length < ARENA_MAX_QUESTIONS; round++) {
    let added = false;
    for (const pool of pools) {
      if (picked.length >= ARENA_MAX_QUESTIONS) break;
      if (round < pool.length) {
        picked.push(pool[round]);
        added = true;
      }
    }
    if (!added) break;
  }
  return shuffleSeeded(picked, `${seed}:mix`);
}

/** The two wrong options a hint removes (one when only three options). Empty for true/false. */
export function hintRemoves(q: ArenaQuestion, seed: string): number[] {
  if (q.options.length < 3) return [];
  const wrong = q.options.map((_, i) => i).filter((i) => i !== q.correct);
  return shuffleSeeded(wrong, `${seed}:hint:${q.id}`).slice(0, Math.min(2, q.options.length - 2)).sort((a, b) => a - b);
}

/* ---------- bots ---------- */

export const ARENA_BOTS = [{ id: "robo" }, { id: "pixel" }, { id: "nova" }] as const;
export type ArenaBotId = (typeof ARENA_BOTS)[number]["id"];

/** Where in the skill range each bot sits (the assignment to Robo/Pixel/Nova is shuffled by seed). */
const SKILL_STEPS = [0.15, 0.55, 0.95];

export function botSkill(botIndex: number, seed: string, band: Band): number {
  const [lo, hi] = ARENA_BANDS[band].skill;
  const step = shuffleSeeded(SKILL_STEPS, `${seed}:skill`)[botIndex];
  return lo + (hi - lo) * step;
}

export interface BotPlan {
  pick: number;
  correct: boolean;
  /** Seconds the bot needed (0 when untimed). */
  time: number;
}

export function botPlan(q: ArenaQuestion, qIndex: number, botIndex: number, seed: string, band: Band): BotPlan {
  const rand = seededRandom(`${seed}:bot:${qIndex}:${botIndex}`);
  const correct = rand() < botSkill(botIndex, seed, band);
  const wrongs = q.options.map((_, i) => i).filter((i) => i !== q.correct);
  const pick = correct ? q.correct : wrongs[Math.floor(rand() * wrongs.length)];
  const limit = ARENA_BANDS[band].limit;
  const time = limit === null ? 0 : Math.round(limit * (0.15 + rand() * 0.7) * 10) / 10;
  return { pick, correct, time };
}

/* ---------- scoring ---------- */

export interface ArenaAnswer {
  /** null = time ran out. */
  pick: number | null;
  /** Seconds taken (ignored when untimed). */
  elapsed: number;
  hint: boolean;
}

/** 100 for a right answer plus up to 50 for speed (timed bands only); wrong or timed out = 0. */
export function speedPoints(correct: boolean, elapsed: number, limit: number | null): number {
  if (!correct) return 0;
  if (limit === null) return ARENA_BASE_POINTS;
  const left = Math.min(1, Math.max(0, 1 - elapsed / limit));
  return ARENA_BASE_POINTS + Math.round(ARENA_SPEED_BONUS * left);
}

export const answerPoints = (q: ArenaQuestion, a: ArenaAnswer, band: Band): number => speedPoints(a.pick === q.correct, a.elapsed, ARENA_BANDS[band].limit);

/** A hint costs 5 points, free for Explorer. */
export const hintCost = (hints: number, band: Band): number => (ARENA_BANDS[band].explorer ? 0 : hints * POINTS_PER_HINT);

export interface Standing {
  id: "you" | ArenaBotId;
  you: boolean;
  score: number;
  correct: number;
  rank: number;
}

/**
 * The table after `answers.length` questions. `liveElapsed` (timed bands) also counts the bots that already
 * answered the question in progress. Ties share a rank (1, 1, 3, 4) and "you" sorts first within a tie.
 */
export function standings(questions: ArenaQuestion[], answers: ArenaAnswer[], seed: string, band: Band, liveElapsed?: number): Standing[] {
  const done = answers.length;
  const mine = answers.reduce((s, a, i) => s + answerPoints(questions[i], a, band), 0) - hintCost(answers.filter((a) => a.hint).length, band);
  const rows: Omit<Standing, "rank">[] = [
    { id: "you", you: true, score: Math.max(0, mine), correct: answers.filter((a, i) => a.pick === questions[i].correct).length },
    ...ARENA_BOTS.map((bot, b) => {
      let score = 0;
      let correct = 0;
      const upto = liveElapsed !== undefined && done < questions.length ? done + 1 : done;
      for (let i = 0; i < upto; i++) {
        const plan = botPlan(questions[i], i, b, seed, band);
        if (i === done && plan.time > (liveElapsed ?? 0)) continue;
        if (plan.correct) {
          correct++;
          score += speedPoints(true, plan.time, ARENA_BANDS[band].limit);
        }
      }
      return { id: bot.id, you: false, score, correct };
    }),
  ];
  rows.sort((a, b) => b.score - a.score || Number(b.you) - Number(a.you));
  const out: Standing[] = [];
  rows.forEach((r, i) => out.push({ ...r, rank: i > 0 && out[i - 1].score === r.score ? out[i - 1].rank : i + 1 }));
  return out;
}

export interface ArenaResult {
  score: number;
  correct: number;
  total: number;
  hintsUsed: number;
  /** Your rank; null for Explorer (no individual ranking for grades 2 to 5). */
  rank: number | null;
  players: number;
  showRank: boolean;
  /** Finished in the top two (older bands only): worth a celebration. */
  top2: boolean;
  table: Standing[];
}

export function arenaResult(questions: ArenaQuestion[], answers: ArenaAnswer[], seed: string, band: Band): ArenaResult {
  const table = standings(questions, answers, seed, band);
  const me = table.find((s) => s.you) as Standing;
  const showRank = !ARENA_BANDS[band].explorer;
  return {
    score: me.score,
    correct: me.correct,
    total: questions.length,
    hintsUsed: answers.filter((a) => a.hint).length,
    rank: showRank ? me.rank : null,
    players: table.length,
    showRank,
    top2: showRank && me.rank <= 2,
    table,
  };
}
