"use client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { GameKind, GameResultView } from "@helpo/shared";
import { api } from "@/lib/api";
import type { GameResult } from "@/lib/games/result";
import { qk } from "@/lib/queries";
import { saveLastResult } from "@/lib/student-helpers";

/**
 * Posts a finished game to POST /play/games/result (the XP and stars live on the server), remembers it for the result
 * card and refreshes the student's lists. The single practice game and the lesson quest both finish through this.
 */
export function useGameSubmit(lessonId: string, kind: GameKind, onDone: (view: GameResultView, result: GameResult) => void | Promise<void>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (r: GameResult) => api<GameResultView>("/play/games/result", { method: "POST", body: { lessonId, game: kind, ...r } }).then((view) => ({ view, r })),
    onSuccess: async ({ view, r }) => {
      saveLastResult({ game: kind, lessonId, result: view });
      await queryClient.invalidateQueries({ queryKey: qk.playMe });
      await queryClient.invalidateQueries({ queryKey: qk.playGames });
      await queryClient.invalidateQueries({ queryKey: qk.playPractice });
      await onDone(view, r);
    },
  });
}
