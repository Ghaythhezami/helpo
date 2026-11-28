import type { BloomQuestion, BloomReview } from "@/components/student/game-bits";
import type { GameResult } from "./result";
import { QUICK_MAX_MISSES, type QuickLevel } from "./listen";

export const BLOOM_MAX_QUESTIONS = 10;
/** Studio only: seconds per question. */
export const BLOOM_STUDIO_SECONDS = 20;

export type BloomMode = "instant" | "deferred";
export type BloomPhase = "play" | "grading" | "review" | "error";

export type BloomMessage =
  | { kind: "start" }
  | { kind: "not-this"; explanation: string }
  | { kind: "found"; explanation: string; retry: boolean }
  | { kind: "revealed"; answer: string; explanation: string }
  | { kind: "timeout"; answer: string; explanation: string }
  | { kind: "skipped" }
  | { kind: "locked" }
  | { kind: "hint" }
  | { kind: "finished" };

export interface BloomState {
  questions: BloomQuestion[];
  mode: BloomMode;
  phase: BloomPhase;
  index: number;
  /** Instant mode: options tried wrongly this question. */
  tapped: number[];
  removed: number[];
  /** Deferred mode: the chosen option per question (null: skipped or not yet). */
  answers: (number | null)[];
  roundDone: boolean;
  reviews: BloomReview[];
  /** Bumps on every grading attempt so the component re-runs `gradeQuiz`. */
  attempt: number;
  firstTry: number;
  retried: number;
  wrongTries: number;
  hintsUsed: number;
  /** Consecutive first-try answers. */
  combo: number;
  xp: number;
  /** Seconds left for this question; null without a clock. */
  timeLeft: number | null;
  finished: boolean;
  message: BloomMessage;
}

export type BloomAction =
  | { type: "pick"; index: number }
  | { type: "hint" }
  | { type: "next" }
  | { type: "tick" }
  | { type: "graded"; reviews: BloomReview[] }
  | { type: "gradeFailed" }
  | { type: "retryGrade" };

/** Instant feedback needs every question to carry a numeric `correctIndex`. */
export function bloomMode(questions: BloomQuestion[]): BloomMode {
  return questions.length > 0 && questions.every((q) => typeof q.correctIndex === "number" && q.correctIndex >= 0 && q.correctIndex < q.options.length) ? "instant" : "deferred";
}

export function initBloom(quiz: BloomQuestion[] | undefined, level: QuickLevel = "navigator"): BloomState {
  const questions = (quiz ?? []).filter((q) => q.options.length >= 2).slice(0, BLOOM_MAX_QUESTIONS);
  return {
    questions,
    mode: bloomMode(questions),
    phase: "play",
    index: 0,
    tapped: [],
    removed: [],
    answers: questions.map(() => null),
    roundDone: false,
    reviews: [],
    attempt: 0,
    firstTry: 0,
    retried: 0,
    wrongTries: 0,
    hintsUsed: 0,
    combo: 0,
    xp: 0,
    timeLeft: level === "studio" ? BLOOM_STUDIO_SECONDS : null,
    finished: questions.length === 0,
    message: { kind: "start" },
  };
}

const answerOf = (q: BloomQuestion) => q.options[q.correctIndex as number];

export function bloomReducer(state: BloomState, action: BloomAction): BloomState {
  const q = state.questions[state.index];
  const last = state.index === state.questions.length - 1;
  switch (action.type) {
    case "pick": {
      if (state.finished || state.phase !== "play" || state.roundDone || action.index < 0 || action.index >= q.options.length) return state;
      if (state.mode === "deferred") {
        const answers = state.answers.map((a, i) => (i === state.index ? action.index : a));
        return { ...state, answers, roundDone: true, message: { kind: "locked" } };
      }
      if (state.tapped.includes(action.index) || state.removed.includes(action.index)) return state;
      const explanation = q.explanation ?? "";
      if (action.index === q.correctIndex) {
        const retry = state.tapped.length > 0;
        return {
          ...state,
          roundDone: true,
          firstTry: state.firstTry + (retry ? 0 : 1),
          retried: state.retried + (retry ? 1 : 0),
          combo: retry ? 0 : state.combo + 1,
          xp: state.xp + (retry ? 5 : 10),
          finished: last,
          message: { kind: "found", explanation, retry },
        };
      }
      const tapped = [...state.tapped, action.index];
      const revealed = tapped.length >= QUICK_MAX_MISSES;
      return {
        ...state,
        tapped,
        combo: 0,
        wrongTries: state.wrongTries + 1,
        roundDone: revealed,
        finished: revealed && last,
        message: revealed ? { kind: "revealed", answer: answerOf(q), explanation } : { kind: "not-this", explanation },
      };
    }
    case "hint": {
      if (state.finished || state.phase !== "play" || state.roundDone || state.mode !== "instant") return state;
      const target = q.options.findIndex((_, i) => i !== q.correctIndex && !state.tapped.includes(i) && !state.removed.includes(i));
      if (target < 0) return state;
      return { ...state, removed: [...state.removed, target], hintsUsed: state.hintsUsed + 1, message: { kind: "hint" } };
    }
    case "tick": {
      if (state.timeLeft === null || state.finished || state.phase !== "play" || state.roundDone) return state;
      const timeLeft = state.timeLeft - 1;
      if (timeLeft > 0) return { ...state, timeLeft };
      // The clock ran out: a wrong try with the answer shown (instant) or a skipped answer (deferred).
      if (state.mode === "deferred") return { ...state, timeLeft: 0, roundDone: true, message: { kind: "skipped" } };
      return { ...state, timeLeft: 0, roundDone: true, combo: 0, wrongTries: state.wrongTries + 1, finished: last, message: { kind: "timeout", answer: answerOf(q), explanation: q.explanation ?? "" } };
    }
    case "next": {
      if (state.phase !== "play" || !state.roundDone || state.finished) return state;
      if (last) return { ...state, phase: "grading", attempt: state.attempt + 1, message: { kind: "finished" } };
      return { ...state, index: state.index + 1, tapped: [], removed: [], roundDone: false, timeLeft: state.timeLeft === null ? null : BLOOM_STUDIO_SECONDS, message: { kind: "start" } };
    }
    case "graded": {
      if (state.phase !== "grading") return state;
      return { ...state, phase: "review", reviews: action.reviews, finished: true, xp: action.reviews.filter((r) => r.correct).length * 10 };
    }
    case "gradeFailed":
      return state.phase === "grading" ? { ...state, phase: "error" } : state;
    case "retryGrade":
      return state.phase === "error" ? { ...state, phase: "grading", attempt: state.attempt + 1 } : state;
  }
}

/** Answers to send to `gradeQuiz` (skipped questions are left out). */
export function bloomAnswers(state: BloomState): { questionId: string; optionIndex: number }[] {
  return state.questions.flatMap((q, i) => (state.answers[i] === null ? [] : [{ questionId: q.id, optionIndex: state.answers[i] as number }]));
}

export function bloomCorrectCount(state: BloomState): number {
  const ids = new Set(state.questions.map((q) => q.id));
  return state.reviews.filter((r) => r.correct && ids.has(r.questionId)).length;
}

export function bloomResult(state: BloomState): GameResult {
  if (state.mode === "deferred") {
    return { total: state.questions.length, firstTryCorrect: bloomCorrectCount(state), retriedCorrect: 0, wrongTries: 0, hintsUsed: 0 };
  }
  return { total: state.questions.length, firstTryCorrect: state.firstTry, retriedCorrect: state.retried, wrongTries: state.wrongTries, hintsUsed: state.hintsUsed };
}
