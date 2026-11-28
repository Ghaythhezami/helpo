import { Injectable, Logger, Optional, type OnModuleInit } from "@nestjs/common";
import { Prisma, type ActivitySession } from "@prisma/client";
import {
  GAME_KINDS,
  challengeRoundPoints,
  gamePoints,
  splitGamePoints,
  type ChallengeEntry,
  type ChallengeMode,
  type ChallengeView,
  type ChallengeRoundBody,
  type GameKind,
  type Locale,
} from "@helpo/shared";
import type { z } from "zod";
import { shuffle } from "../ai/content";
import { TtlLruCache } from "../common/content-cache";
import { asLocale } from "../common/i18n";
import { badRequest, conflict, notFound } from "../common/problem";
import { lessonTitle } from "../common/views";

/** The 3-2-1 intro before each round's clock starts (shown by every client from roundStartsAt). */
export const ROUND_INTRO_MS = 3000;
import { EventBus, JobQueue } from "../jobs/job-queue";
import { bundleOf, gameRoundSize, servedGame } from "../play/game-content";
import { countCorrect, type GivenAnswer } from "../play/practice";
import { PrismaService } from "../prisma/prisma.service";
import {
  duelEntries,
  individualEntries,
  isMode,
  nextTeam,
  pairUp,
  assignTeams,
  rankOf,
  secondsLeftOf,
  teamEntries,
  teamName,
  transition,
  withinGrace,
  type ChallengeAction,
  type ChallengeStatus,
  type Member,
} from "./challenge.logic";

/** At most this often does a score landing push `challenge.leaderboard` (a trailing push covers the rest). */
export const LEADERBOARD_MIN_GAP_MS = 500;

/** The games of a challenge in play order, read from the stored JSON (anything unknown is dropped). */
export function roundsOf(s: { rounds?: unknown }): GameKind[] {
  return Array.isArray(s.rounds) ? s.rounds.filter((g): g is GameKind => typeof g === "string" && (GAME_KINDS as string[]).includes(g)) : [];
}

const SESSION_LESSON = { lesson: { select: { titleEn: true, titleAr: true } } } as const;
type SessionRow = ActivitySession & { lesson: { titleEn: string | null; titleAr: string | null } };

/** The result of one scored round. `alreadySubmitted` marks an idempotent repeat. */
export interface RoundScore {
  round: number;
  points: number;
  secondsLeft: number;
  alreadySubmitted: boolean;
  totalPoints: number;
}

@Injectable()
export class ChallengeService implements OnModuleInit {
  private readonly logger = new Logger("Challenge");
  private readonly sizes = new TtlLruCache<number>(300, 30_000);
  private readonly pushes = new Map<string, { last: number; timer?: NodeJS.Timeout }>();

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly events?: EventBus,
    @Optional() private readonly queue?: JobQueue,
  ) {}

  onModuleInit(): void {
    this.queue?.registerTimer((key) => this.onTimer(key));
  }

  /* --------------------------------- views --------------------------------- */

  private async members(session: ActivitySession): Promise<(Member & { studentId: string | null })[]> {
    const rows = await this.prisma.participant.findMany({
      where: { sessionId: session.id },
      orderBy: { joinedAt: "asc" },
      select: { id: true, displayName: true, team: true, points: true, studentId: true, roundResults: { select: { round: true, secondsLeft: true } } },
    });
    return rows.map((p) => {
      const cur = p.roundResults.find((r) => r.round === session.currentRound);
      return {
        id: p.id,
        studentId: p.studentId,
        name: p.displayName,
        team: p.team,
        points: p.points,
        roundsDone: p.roundResults.length,
        doneCurrent: cur !== undefined,
        timeCurrent: cur ? Math.max(0, session.roundSeconds - cur.secondsLeft) : null,
      };
    });
  }

  /** The challenge as the room sees it: the leaderboard and the clock, never an answer. `you` is added for a student. */
  private async build(session: SessionRow, locale: Locale, viewer?: { studentId: string }): Promise<ChallengeView> {
    const members = await this.members(session);
    const mode: ChallengeMode = isMode(session.challengeMode) ? session.challengeMode : "TEAMS";
    const rounds = splitGamePoints(roundsOf(session));
    const leaderboard = mode === "TEAMS" ? teamEntries(members, locale) : individualEntries(members);
    const me = viewer ? members.find((m) => m.studentId === viewer.studentId) : undefined;
    let you: ChallengeView["you"] = null;
    if (me) {
      const mine: ChallengeEntry | undefined = mode === "TEAMS" ? leaderboard.find((e) => e.id === String(me.team)) : leaderboard.find((e) => e.id === me.id);
      const buddy = mode === "DUEL" && me.team !== null ? members.find((m) => m.team === me.team && m.id !== me.id) : undefined;
      you = {
        participantId: me.id,
        team: mode === "TEAMS" && me.team !== null ? teamName(me.team, locale) : null,
        points: me.points,
        rank: mine ? rankOf(mine.points, leaderboard.map((e) => e.points)) : null,
        opponent: buddy?.name ?? null,
      };
    }
    return {
      sessionId: session.id,
      lessonId: session.lessonId,
      roundStartsAt: session.roundEndsAt && session.challengeStatus === "ROUND" ? new Date(session.roundEndsAt.getTime() - session.roundSeconds * 1000).toISOString() : null,
      lessonTitle: lessonTitle(session.lesson, locale),
      joinCode: session.joinCode,
      mode,
      status: session.challengeStatus as ChallengeStatus,
      rounds,
      currentRound: session.currentRound,
      roundEndsAt: session.roundEndsAt?.toISOString() ?? null,
      serverNow: new Date().toISOString(),
      roundSeconds: session.roundSeconds,
      joined: members.length,
      leaderboard,
      duels: mode === "DUEL" ? duelEntries(members) : null,
      you,
    };
  }

  /**
   * Recompute on read: a round whose deadline has passed is BETWEEN even if no timer fired (a restart, a lost job).
   * The write is guarded, so concurrent readers end the round once and only that one announces it.
   */
  private async settle(session: SessionRow): Promise<SessionRow> {
    if (session.challengeStatus !== "ROUND" || !session.roundEndsAt || session.roundEndsAt.getTime() > Date.now()) return session;
    const done = await this.prisma.activitySession.updateMany({ where: { id: session.id, challengeStatus: "ROUND", currentRound: session.currentRound }, data: { challengeStatus: "BETWEEN" } });
    const fresh = { ...session, challengeStatus: "BETWEEN" };
    if (done.count > 0) await this.announce(fresh);
    return fresh;
  }

  private async studentSession(studentId: string, sessionId: string): Promise<{ session: SessionRow; student: { id: string; displayName: string; fullName: string; locale: string; classId: string } }> {
    const student = await this.prisma.student.findUnique({ where: { id: studentId }, select: { id: true, displayName: true, fullName: true, locale: true, classId: true } });
    if (!student) throw notFound("Student");
    const session = await this.prisma.activitySession.findFirst({ where: { id: sessionId, classId: student.classId, type: "CHALLENGE" }, include: SESSION_LESSON });
    if (!session) throw notFound("Challenge");
    return { session: await this.settle(session), student };
  }

  private async teacherSession(teacherId: string, sessionId: string): Promise<SessionRow> {
    const session = await this.prisma.activitySession.findFirst({ where: { id: sessionId, type: "CHALLENGE", lesson: { teacherId } }, include: SESSION_LESSON });
    if (!session) throw notFound("Challenge");
    return this.settle(session);
  }

  /** GET /sessions/:id/challenge: the projector / teacher view, no `you`. */
  async teacherView(teacherId: string, sessionId: string, locale: Locale): Promise<ChallengeView> {
    return this.build(await this.teacherSession(teacherId, sessionId), locale);
  }

  /**
   * GET /play/challenge/:sessionId. Opening a running challenge joins the student (and gives them a team), so a
   * student who reached it from the class list rather than the code still takes part.
   */
  async studentView(studentId: string, sessionId: string, locale: Locale): Promise<ChallengeView> {
    const { session, student } = await this.studentSession(studentId, sessionId);
    if (session.status !== "ENDED" && session.challengeStatus !== "FINISHED") {
      const existing = await this.prisma.participant.findUnique({ where: { sessionId_studentId: { sessionId, studentId } }, select: { id: true } });
      if (!existing) {
        const p = await this.prisma.participant.create({ data: { sessionId, studentId, displayName: student.displayName } }).catch(() => null); // a concurrent open: fine
        if (p) await this.enroll(session, p);
      }
    }
    return this.build(session, locale, { studentId });
  }

  /* ------------------------------- teacher actions ------------------------------- */

  async act(teacherId: string, sessionId: string, action: ChallengeAction, locale: Locale): Promise<ChallengeView> {
    const session = await this.teacherSession(teacherId, sessionId);
    const rounds = roundsOf(session);
    const next = transition({ challengeStatus: session.challengeStatus as ChallengeStatus, currentRound: session.currentRound, roundCount: rounds.length }, action);
    let updated: SessionRow;
    switch (action) {
      case "start": {
        if ((await this.prisma.participant.count({ where: { sessionId } })) === 0) throw conflict("Wait for at least one student to join.");
        if (session.challengeMode === "DUEL") await this.pairDuels(session);
        updated = await this.beginRound(session, next.currentRound);
        break;
      }
      case "nextRound":
        updated = await this.beginRound(session, next.currentRound);
        break;
      case "endRound": {
        if (session.challengeStatus === "BETWEEN") return this.build(session, locale); // already ended (the clock got there first)
        await this.queue?.cancelTimer(timerKey(session.id, session.currentRound));
        // the deadline becomes "now": late answers keep their 3 s grace from the moment the teacher stopped the round
        updated = await this.update(session, { challengeStatus: "BETWEEN", roundEndsAt: new Date() });
        break;
      }
      case "finish": {
        await this.queue?.cancelTimer(timerKey(session.id, session.currentRound));
        updated = await this.update(session, { challengeStatus: "FINISHED", status: "ENDED", endedAt: new Date(), roundEndsAt: session.challengeStatus === "ROUND" ? new Date() : session.roundEndsAt });
        break;
      }
      case "reshuffleTeams": {
        if (session.challengeMode === "INDIVIDUAL") throw badRequest("There are no teams in an individual challenge.");
        if (session.challengeMode === "DUEL") await this.pairDuels(session);
        else await this.shuffleTeams(session);
        updated = session;
        break;
      }
    }
    await this.announce(updated);
    return this.build(updated, locale);
  }

  private async update(session: SessionRow, data: Prisma.ActivitySessionUpdateInput): Promise<SessionRow> {
    return this.prisma.activitySession.update({ where: { id: session.id }, data, include: SESSION_LESSON });
  }

  /** Opens round `n`: a 3-2-1 intro (ROUND_INTRO_MS), then the full round; a timer ends it at roundEndsAt. */
  private async beginRound(session: SessionRow, round: number): Promise<SessionRow> {
    const roundEndsAt = new Date(Date.now() + ROUND_INTRO_MS + session.roundSeconds * 1000);
    const updated = await this.update(session, {
      challengeStatus: "ROUND",
      currentRound: round,
      roundEndsAt,
      status: "LIVE",
      ...(session.startedAt ? {} : { startedAt: new Date() }),
    });
    await this.queue?.scheduleTimer(timerKey(session.id, round), ROUND_INTRO_MS + session.roundSeconds * 1000);
    return updated;
  }

  /** The timer fired: end the round if it is still the one that was scheduled (a manual end or a later round wins). */
  async onTimer(key: string): Promise<void> {
    const [sessionId, rest] = key.split("__r");
    const round = Number(rest);
    if (!sessionId || !Number.isInteger(round)) return;
    const done = await this.prisma.activitySession.updateMany({
      where: { id: sessionId, challengeStatus: "ROUND", currentRound: round, roundEndsAt: { lte: new Date(Date.now() + 1000) } },
      data: { challengeStatus: "BETWEEN" },
    });
    if (done.count === 0) return;
    const session = await this.prisma.activitySession.findUnique({ where: { id: sessionId }, include: SESSION_LESSON });
    if (session) await this.announce(session);
  }

  /* ------------------------------- teams and pairs ------------------------------- */

  private async participantIds(sessionId: string): Promise<string[]> {
    return (await this.prisma.participant.findMany({ where: { sessionId }, select: { id: true } })).map((p) => p.id);
  }

  private async writeTeams(map: Map<string, number>): Promise<void> {
    await this.prisma.$transaction([...map.entries()].map(([id, team]) => this.prisma.participant.update({ where: { id }, data: { team } })));
  }

  /** Random pairs, recomputed at the start (and on reshuffle). An odd student plays alone against the clock. */
  private async pairDuels(session: ActivitySession): Promise<void> {
    await this.writeTeams(pairUp(shuffle(await this.participantIds(session.id))));
  }

  private async shuffleTeams(session: ActivitySession): Promise<void> {
    await this.writeTeams(assignTeams(shuffle(await this.participantIds(session.id)), session.teamCount));
  }

  /**
   * A joiner gets a team (TEAMS: the smallest team, so the class fills them round-robin). In a DUEL the pairs are drawn
   * at the start; a student arriving later takes the empty seat of a pair, or opens a new one. Then `challenge.joined`.
   */
  async enroll(session: ActivitySession, p: { id: string; team: number | null; displayName: string }): Promise<void> {
    const participantId = p.id;
    if (p.team !== null) return; // already seated: a re-join changes nothing
    if (session.challengeMode === "TEAMS") {
      const counts = new Map((await this.prisma.participant.groupBy({ by: ["team"], where: { sessionId: session.id, team: { not: null } }, _count: { _all: true } })).map((g) => [g.team as number, g._count._all]));
      await this.prisma.participant.update({ where: { id: participantId }, data: { team: nextTeam(counts, session.teamCount) } });
    } else if (session.challengeMode === "DUEL" && session.challengeStatus !== "LOBBY") {
      const seated = await this.prisma.participant.groupBy({ by: ["team"], where: { sessionId: session.id, team: { not: null } }, _count: { _all: true } });
      const open = seated.find((g) => g._count._all === 1);
      const team = open?.team ?? Math.max(-1, ...seated.map((g) => g.team as number)) + 1;
      await this.prisma.participant.update({ where: { id: participantId }, data: { team } });
    }
    const joined = await this.prisma.participant.count({ where: { sessionId: session.id } });
    this.events?.emit(`session:${session.id}`, "challenge.joined", { sessionId: session.id, joined, name: p.displayName });
  }

  /* --------------------------------- scoring --------------------------------- */

  /** How many items the round's game has (the client only reports counts), kept for 30 s per session round. */
  private async roundSize(session: SessionRow, round: number, game: GameKind, studentId: string, locale: Locale): Promise<number> {
    const key = `${session.id}:${round}:${locale}`;
    const hit = this.sizes.get(key);
    if (hit) return hit.value;
    const resources = await this.prisma.resource.findMany({ where: { lessonId: session.lessonId, kind: { in: ["GAME", "QUIZ"] }, status: "READY" }, select: { kind: true, contentEn: true, contentAr: true } });
    const { game: content, quiz } = bundleOf(resources, locale);
    if (!content) throw notFound("Game");
    const size = gameRoundSize(game, servedGame(content, quiz, `${studentId}:${session.lessonId}`));
    if (size <= 0) throw conflict("This round has no content to play.");
    this.sizes.set(key, size);
    return size;
  }

  /** First-try correct answers of a quiz bloom round, graded like practice (same shuffle seed as the served quiz). */
  private async gradedQuiz(lessonId: string, studentId: string, locale: Locale, answers: GivenAnswer[]): Promise<number> {
    if (answers.length === 0) return 0;
    const res = await this.prisma.resource.findFirst({ where: { lessonId, kind: "QUIZ", status: "READY" }, select: { kind: true, contentEn: true, contentAr: true } });
    const quiz = res ? bundleOf([res], locale).quiz : null;
    return quiz ? countCorrect(quiz, `${studentId}:${lessonId}`, answers) : 0;
  }

  /**
   * POST /play/challenge/:sessionId/round. The client reports counts; the server decides everything else: the round
   * must be the current one, the deadline (plus 3 s grace) is the server's roundEndsAt, the points are the game's share
   * of 100 plus a speed bonus from the SERVER's seconds left. Idempotent: a repeat returns the first score.
   */
  async submitRound(studentId: string, sessionId: string, body: z.infer<typeof ChallengeRoundBody>): Promise<RoundScore> {
    const { session, student } = await this.studentSession(studentId, sessionId);
    const participant = await this.prisma.participant.findUnique({ where: { sessionId_studentId: { sessionId, studentId } }, select: { id: true, points: true } });
    if (!participant) throw conflict("Open the challenge first to join it.");

    const existing = await this.prisma.challengeRoundResult.findUnique({ where: { participantId_round: { participantId: participant.id, round: body.round } } });
    if (existing) return { round: body.round, points: existing.points, secondsLeft: existing.secondsLeft, alreadySubmitted: true, totalPoints: participant.points };

    const rounds = roundsOf(session);
    if (session.challengeStatus === "FINISHED" || session.status === "ENDED") throw conflict("This challenge has finished.");
    if (session.challengeStatus === "LOBBY") throw conflict("The challenge has not started yet.");
    if (body.round !== session.currentRound || body.round >= rounds.length) throw conflict("That round is not open.");
    const now = new Date();
    if (!withinGrace(session.roundEndsAt, now)) throw conflict("Time is up for this round.");

    const game = rounds[body.round];
    const weight = splitGamePoints(rounds)[body.round]?.points ?? 100;
    const size = await this.roundSize(session, body.round, game, studentId, asLocale(student.locale));
    let first = Math.min(body.firstTryCorrect, size);
    let retried = Math.min(body.retriedCorrect, size - first);
    if (game === "QUIZ_BLOOM") {
      // The quiz answers never reach the student, so the server grades them itself: the reported count is capped by it.
      const graded = await this.gradedQuiz(session.lessonId, studentId, asLocale(student.locale), body.answers ?? []);
      first = Math.min(first, graded);
      retried = 0;
    }
    const base = gamePoints({ weight, total: size, firstTryCorrect: first, retriedCorrect: retried, wrongTries: body.wrongTries, hintsUsed: body.hintsUsed });
    const secondsLeft = secondsLeftOf(session.roundEndsAt, now, session.roundSeconds);
    const points = challengeRoundPoints({ basePoints: base, weight, secondsLeft, roundSeconds: session.roundSeconds });

    try {
      const total = await this.prisma.$transaction(async (tx) => {
        await tx.challengeRoundResult.create({ data: { sessionId, participantId: participant.id, round: body.round, points, secondsLeft } });
        return (await tx.participant.update({ where: { id: participant.id }, data: { points: { increment: points } }, select: { points: true } })).points;
      });
      this.pushLeaderboard(session.id);
      return { round: body.round, points, secondsLeft, alreadySubmitted: false, totalPoints: total };
    } catch (e) {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")) throw e;
      const again = await this.prisma.challengeRoundResult.findUnique({ where: { participantId_round: { participantId: participant.id, round: body.round } } }); // a concurrent duplicate
      return { round: body.round, points: again?.points ?? points, secondsLeft: again?.secondsLeft ?? secondsLeft, alreadySubmitted: true, totalPoints: participant.points };
    }
  }

  /* --------------------------------- realtime --------------------------------- */

  /** challenge.state: every change of the state machine. The view has no `you` and no answers. */
  private async announce(session: SessionRow): Promise<void> {
    if (!this.events) return;
    const view = await this.build(session, "en");
    this.events.emit(`session:${session.id}`, "challenge.state", { ...view, you: null });
  }

  /**
   * challenge.leaderboard when a score lands, at most twice a second per session: the first push goes out at once, the
   * ones inside the window collapse into a single trailing push that reads the latest scores.
   */
  pushLeaderboard(sessionId: string, now = Date.now()): void {
    if (!this.events) return;
    const slot = this.pushes.get(sessionId) ?? { last: 0 };
    this.pushes.set(sessionId, slot);
    const wait = slot.last + LEADERBOARD_MIN_GAP_MS - now;
    if (wait <= 0) {
      slot.last = now;
      void this.emitLeaderboard(sessionId);
    } else if (!slot.timer) {
      slot.timer = setTimeout(() => {
        slot.timer = undefined;
        slot.last = Date.now();
        void this.emitLeaderboard(sessionId);
      }, wait);
      slot.timer.unref?.();
    }
  }

  private async emitLeaderboard(sessionId: string): Promise<void> {
    try {
      const session = await this.prisma.activitySession.findUnique({ where: { id: sessionId }, include: SESSION_LESSON });
      if (!session) return;
      const view = await this.build(session, "en");
      this.events?.emit(`session:${sessionId}`, "challenge.leaderboard", { sessionId, leaderboard: view.leaderboard, duels: view.duels, joined: view.joined });
    } catch (e) {
      this.logger.warn(`Leaderboard push failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}

/** The timer key of one round. BullMQ forbids ":" in job ids, so it uses "__". */
export const timerKey = (sessionId: string, round: number) => `${sessionId}__r${round}`;
