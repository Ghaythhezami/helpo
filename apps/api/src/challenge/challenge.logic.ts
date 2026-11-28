import type { ChallengeEntry, ChallengeMode, Locale } from "@helpo/shared";
import { conflict } from "../common/problem";

/** Late submissions are still scored for this long after the round's deadline (network lag, a slow phone). */
export const LATE_GRACE_MS = 3000;

/** The fixed team list (the mini-game's TEAM_META plus two more); TEAMS mode uses the first `teamCount`. */
export const TEAM_META: { emoji: string; en: string; ar: string }[] = [
  { emoji: "🌻", en: "Suns", ar: "الشموس" },
  { emoji: "🌿", en: "Leaves", ar: "الأوراق" },
  { emoji: "🌸", en: "Blooms", ar: "الأزهار" },
  { emoji: "🍄", en: "Spores", ar: "الأبواغ" },
  { emoji: "🌱", en: "Seeds", ar: "البذور" },
  { emoji: "🌷", en: "Petals", ar: "البتلات" },
];

export const teamName = (index: number, locale: Locale): string => {
  const t = TEAM_META[index % TEAM_META.length];
  return locale === "ar" ? t.ar : t.en;
};

export type ChallengeStatus = "LOBBY" | "ROUND" | "BETWEEN" | "FINISHED";
export type ChallengeAction = "start" | "nextRound" | "endRound" | "finish" | "reshuffleTeams";

export interface ChallengeState {
  challengeStatus: ChallengeStatus;
  currentRound: number;
  roundCount: number;
}

/**
 * The challenge state machine. LOBBY -start-> ROUND(0) -endRound or the clock-> BETWEEN -nextRound-> ROUND(n+1) ...
 * and finish (from ROUND or BETWEEN) -> FINISHED. Returns the next state, or throws 409 when the action does not fit.
 * `endRound` on a round that already ended is a quiet no-op (the clock and the teacher's click can race).
 */
export function transition(state: ChallengeState, action: ChallengeAction): ChallengeState {
  const { challengeStatus: status, currentRound: round, roundCount } = state;
  if (status === "FINISHED") throw conflict("This challenge has finished.");
  switch (action) {
    case "start":
      if (status !== "LOBBY") throw conflict("The challenge has already started.");
      return { ...state, challengeStatus: "ROUND", currentRound: 0 };
    case "nextRound":
      if (status === "LOBBY") throw conflict("Start the challenge first.");
      if (status === "ROUND") throw conflict("End this round before the next one.");
      if (round + 1 >= roundCount) throw conflict("That was the last round. Finish the challenge to see the podium.");
      return { ...state, challengeStatus: "ROUND", currentRound: round + 1 };
    case "endRound":
      if (status === "LOBBY") throw conflict("Start the challenge first.");
      return { ...state, challengeStatus: "BETWEEN" };
    case "finish":
      if (status === "LOBBY") throw conflict("Start the challenge first, or end the session.");
      return { ...state, challengeStatus: "FINISHED" };
    case "reshuffleTeams":
      if (status === "ROUND") throw conflict("Teams can only change in the lobby or between rounds.");
      return state;
  }
}

/** Whole seconds left in a round, from the SERVER's deadline (never a client value), clamped to 0..roundSeconds. */
export function secondsLeftOf(roundEndsAt: Date | null, now: Date, roundSeconds: number): number {
  if (!roundEndsAt) return 0;
  return Math.max(0, Math.min(roundSeconds, Math.floor((roundEndsAt.getTime() - now.getTime()) / 1000)));
}

/** Is a submission still welcome? Up to the deadline plus the grace. */
export function withinGrace(roundEndsAt: Date | null, now: Date): boolean {
  return Boolean(roundEndsAt) && now.getTime() <= (roundEndsAt as Date).getTime() + LATE_GRACE_MS;
}

/** The team (0..teamCount-1) with the fewest members; ties go to the lowest index, so joiners fill the teams round-robin. */
export function nextTeam(counts: Map<number, number>, teamCount: number): number {
  let best = 0;
  let bestCount = Infinity;
  for (let i = 0; i < teamCount; i++) {
    const c = counts.get(i) ?? 0;
    if (c < bestCount) {
      best = i;
      bestCount = c;
    }
  }
  return best;
}

/** Spreads participants over `teamCount` teams in the given (already shuffled) order: i % teamCount. */
export function assignTeams(ids: string[], teamCount: number): Map<string, number> {
  return new Map(ids.map((id, i) => [id, i % teamCount]));
}

/** Random pairs from a shuffled list: pair index = position / 2. An odd student ends alone in the last pair (a bye). */
export function pairUp(ids: string[]): Map<string, number> {
  return new Map(ids.map((id, i) => [id, Math.floor(i / 2)]));
}

/** Competition rank: 1 + the number of entries with strictly more points (ties share a rank). */
export function rankOf(points: number, all: number[]): number {
  return 1 + all.filter((p) => p > points).length;
}

export interface Member {
  id: string;
  name: string;
  team: number | null;
  points: number;
  roundsDone: number;
  doneCurrent: boolean;
  /** Seconds this member took on the current round; null when not finished. */
  timeCurrent?: number | null;
}

const byPoints = (a: ChallengeEntry, b: ChallengeEntry) => b.points - a.points || a.name.localeCompare(b.name);

/** One entry per student (INDIVIDUAL and DUEL), best first. Names are first name + initial only. */
export function individualEntries(members: Member[]): ChallengeEntry[] {
  return members.map((m) => ({ id: m.id, name: m.name, emoji: null, points: m.points, roundsDone: m.roundsDone, finishedCurrentRound: m.doneCurrent, lastTimeSec: m.doneCurrent ? (m.timeCurrent ?? null) : null })).sort(byPoints);
}

/** A team's time: its slowest member who has finished, or null when nobody has. */
function teamTime(ms: Member[]): number | null {
  const times = ms.filter((m) => m.doneCurrent && typeof m.timeCurrent === "number").map((m) => m.timeCurrent as number);
  return times.length ? Math.max(...times) : null;
}

/** One entry per team that has members, with the members' points added up (TEAMS), best first. */
export function teamEntries(members: Member[], locale: Locale): ChallengeEntry[] {
  const teams = new Map<number, Member[]>();
  for (const m of members) if (m.team !== null) teams.set(m.team, [...(teams.get(m.team) ?? []), m]);
  return [...teams.entries()]
    .map(([idx, ms]) => ({
      id: String(idx),
      name: teamName(idx, locale),
      emoji: TEAM_META[idx % TEAM_META.length].emoji,
      points: ms.reduce((n, m) => n + m.points, 0),
      roundsDone: Math.max(...ms.map((m) => m.roundsDone)),
      finishedCurrentRound: ms.every((m) => m.doneCurrent),
      lastTimeSec: teamTime(ms),
    }))
    .sort(byPoints);
}

/** Head-to-head pairs (DUEL): only complete pairs, ordered by the pair's combined points. */
export function duelEntries(members: Member[]): { a: ChallengeEntry; b: ChallengeEntry }[] {
  const pairs = new Map<number, Member[]>();
  for (const m of members) if (m.team !== null) pairs.set(m.team, [...(pairs.get(m.team) ?? []), m]);
  return [...pairs.values()]
    .filter((p) => p.length === 2)
    .map((p) => individualEntries(p) as [ChallengeEntry, ChallengeEntry])
    .sort((x, y) => y[0].points + y[1].points - (x[0].points + x[1].points))
    .map(([a, b]) => ({ a, b }));
}

export const isMode = (m: string): m is ChallengeMode => m === "INDIVIDUAL" || m === "TEAMS" || m === "DUEL";
