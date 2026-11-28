"use client";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api } from "./api";
import { fallbackInterval, qk } from "./queries";
import { useRealtimeConnected, useRealtimeRoom } from "./realtime";
import type { ChallengeEntry, ChallengeView, GameKind } from "@helpo/shared";
import type { GameResult } from "./games/result";

export type ChallengeRole = "teacher" | "student";
export type ChallengeStatus = ChallengeView["status"];
export type ChallengeAction = "start" | "nextRound" | "endRound" | "finish" | "reshuffleTeams";

/** The view as the API may extend it (the lesson id is needed to load a round's game for students). */
export type ChallengeViewX = ChallengeView;

const retry = (count: number, error: unknown) => !(error instanceof ApiError && error.status >= 400 && error.status < 500) && count < 1;

/**
 * The live challenge view. Teachers read GET /sessions/:id/challenge, students GET /play/challenge/:id (with `you`).
 * Updates arrive on `challenge.state`, `challenge.leaderboard` and `challenge.joined` (room `session:<id>`), which refetch this
 * query. While the socket is connected there is no polling; while it is down (or realtime is off) it polls every 5 s.
 */
export function useChallenge(sessionId: string, role: ChallengeRole) {
  useRealtimeRoom(sessionId ? `session:${sessionId}` : null);
  useRealtimeConnected();
  return useQuery({
    queryKey: qk.challenge(sessionId, role),
    queryFn: () => api<ChallengeViewX>(role === "teacher" ? `/sessions/${sessionId}/challenge` : `/play/challenge/${sessionId}`),
    enabled: Boolean(sessionId),
    retry,
    staleTime: 1_000,
    refetchInterval: (query) => fallbackInterval(query.state.data?.status === "FINISHED"),
  });
}

/** Teacher controls: start, nextRound, endRound, finish, reshuffleTeams. Writes the answer straight into the cache. */
export function useChallengeAction(sessionId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (action: ChallengeAction) => api<ChallengeViewX>(`/sessions/${sessionId}/challenge`, { method: "POST", body: { action } }),
    onSuccess: (view) => {
      if (view && typeof view === "object" && "status" in view) client.setQueryData(qk.challenge(sessionId, "teacher"), view);
      else void client.invalidateQueries({ queryKey: ["challenge", sessionId] });
    },
  });
}

/** Student: post the result of the current round (once). The server scores it and answers with the fresh view. */
export function useSubmitRound(sessionId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (v: { round: number; result: GameResult; answers?: { questionId: string; optionIndex: number }[] }) =>
      api<ChallengeViewX | undefined>(`/play/challenge/${sessionId}/round`, {
        method: "POST",
        body: { round: v.round, total: Math.max(1, v.result.total), firstTryCorrect: v.result.firstTryCorrect, retriedCorrect: v.result.retriedCorrect, wrongTries: v.result.wrongTries, hintsUsed: v.result.hintsUsed, ...(v.answers?.length ? { answers: v.answers } : {}) },
      }),
    onSuccess: (view) => {
      if (view && typeof view === "object" && "status" in view) client.setQueryData(qk.challenge(sessionId, "student"), view);
      else void client.invalidateQueries({ queryKey: ["challenge", sessionId] });
    },
  });
}

/* ------------------------------ pure helpers (unit tested) ------------------------------ */

/** Milliseconds the server clock is ahead of this device, measured when the view arrived. */
export function clockSkewMs(serverNow: string, receivedAt: number): number {
  const server = Date.parse(serverNow);
  return Number.isFinite(server) ? server - receivedAt : 0;
}

/** Whole seconds left in the round, counted against the server's end time and corrected for clock skew. */
export function secondsLeft(roundEndsAt: string | null, skewMs: number, now: number): number {
  if (!roundEndsAt) return 0;
  const end = Date.parse(roundEndsAt);
  if (!Number.isFinite(end)) return 0;
  return Math.max(0, Math.ceil((end - (now + skewMs)) / 1000));
}

/** 1 / 0 for the round: how much of the time is left (for the timer ring). */
export function roundFraction(left: number, roundSeconds: number): number {
  return roundSeconds > 0 ? Math.max(0, Math.min(1, left / roundSeconds)) : 0;
}

/**
 * A ticking countdown to the server's `roundEndsAt`. `receivedAt` is the time the view was fetched (React Query's
 * `dataUpdatedAt`), so the skew is measured once per update. Ticks four times a second; paused in a hidden tab (it
 * recomputes from the clock when the tab comes back). Returns 0 when there is no running round.
 */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const tick = () => setNow(Date.now());
    tick();
    const id = setInterval(tick, 250);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [active]);
  return now;
}

export function useRoundClock(view: ChallengeView | undefined, receivedAt: number): number {
  const skew = view ? clockSkewMs(view.serverNow, receivedAt) : 0;
  const ends = view?.status === "ROUND" ? view.roundEndsAt : null;
  const now = useNow(Boolean(ends));
  // the server adds a 3 s intro before the round: the clock shows the full round length until it is over
  return Math.min(secondsLeft(ends, skew, now), view?.roundSeconds ?? Infinity);
}

/** Seconds of the 3-2-1 intro still to run (0 when the round has started, or there is no running round). Uses `roundStartsAt`. */
export function useIntroLeft(view: ChallengeViewX | undefined, receivedAt: number): number {
  const skew = view ? clockSkewMs(view.serverNow, receivedAt) : 0;
  const starts = view?.status === "ROUND" ? (view.roundStartsAt ?? null) : null;
  const now = useNow(Boolean(starts));
  return secondsLeft(starts, skew, now);
}

/** "2:05" for 125 seconds. */
export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export const MEDALS = ["🥇", "🥈", "🥉"] as const;
/** Medal for a 1-based rank (top three only). */
export const medalFor = (rank: number): string | null => (rank >= 1 && rank <= 3 ? MEDALS[rank - 1] : null);

/** Standard competition ranking: equal points share a rank (1, 1, 3). Input must already be sorted by points. */
export function rankEntries(entries: ChallengeEntry[]): { entry: ChallengeEntry; rank: number }[] {
  return entries.map((entry, i) => ({ entry, rank: i > 0 && entries[i - 1].points === entry.points ? 0 : i + 1 })).reduce<{ entry: ChallengeEntry; rank: number }[]>((out, row) => {
    out.push({ entry: row.entry, rank: row.rank === 0 ? (out[out.length - 1]?.rank ?? 1) : row.rank });
    return out;
  }, []);
}

/** The game of the running round, or null in the lobby and after the last round. */
export function currentGame(view: ChallengeView): GameKind | null {
  return view.currentRound >= 0 ? (view.rounds[view.currentRound]?.game ?? null) : null;
}

/** True when this session is a live challenge (the API may name it a CHALLENGE session or carry a `challenge` flag). */
export function isChallengeSession(o: { type?: string; challenge?: boolean }): boolean {
  return o.type === "CHALLENGE" || o.challenge === true;
}
