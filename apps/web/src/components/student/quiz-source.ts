"use client";
import { useCallback, useMemo, useRef } from "react";
import type { PracticeResult } from "@helpo/shared";
import { api } from "@/lib/api";
import { bloomQuestions } from "@/lib/practice";
import { usePracticeQuiz } from "@/lib/queries";
import { buildSubmitBody } from "@/lib/self-paced";
import type { BloomQuestion, BloomReview } from "./game-bits";

export interface BloomSource {
  ready: boolean;
  error: boolean;
  quiz?: BloomQuestion[];
  gradeQuiz?: (answers: { questionId: string; optionIndex: number }[]) => Promise<BloomReview[]>;
  /** The answers last sent for grading: a Live Challenge round posts them so the server can score the quiz itself. */
  answers?: () => { questionId: string; optionIndex: number }[];
}

/**
 * Quiz bloom for a student: the lesson's quiz comes from the practice quiz endpoint (no answers), and the answers are
 * graded by the server on finish (the same endpoint and body as the practice quiz). Disabled for every other game.
 */
export function useBloomSource(lessonId: string, enabled: boolean, served?: { id: string; type: string; prompt: string; options: string[] | null }[]): BloomSource {
  const query = usePracticeQuiz(lessonId, enabled && !served?.length);
  const startedAt = useRef(0);
  const graded = useRef<{ questionId: string; optionIndex: number }[]>([]);
  const quiz = useMemo(() => (enabled && (served?.length || query.data) ? bloomQuestions(served?.length ? served : (query.data?.questions ?? [])) : undefined), [enabled, query.data, served]);
  const gradeQuiz = useCallback(
    async (answers: { questionId: string; optionIndex: number }[]) => {
      if (!startedAt.current) startedAt.current = Date.now() - 30_000;
      graded.current = answers;
      const result = await api<PracticeResult>(`/play/practice/${lessonId}/quiz`, { method: "POST", body: buildSubmitBody(answers, startedAt.current) });
      const asked = new Set(answers.map((a) => a.questionId));
      return result.review.filter((r) => asked.has(r.questionId));
    },
    [lessonId],
  );
  if (!enabled) return { ready: true, error: false };
  return { ready: Boolean(served?.length) || query.isSuccess, error: query.isError, quiz, gradeQuiz, answers: () => graded.current };
}
