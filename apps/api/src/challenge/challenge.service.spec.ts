import { optionOrder } from "../play/practice";
import { Prisma } from "@prisma/client";
import { challengeRoundPoints, type ChallengeView, type GameContent, type QuizContent } from "@helpo/shared";
import { DemoAiProvider } from "../ai/demo.provider";
import { EventBus } from "../jobs/job-queue";
import { LEADERBOARD_MIN_GAP_MS, ROUND_INTRO_MS, ChallengeService, roundsOf, timerKey } from "./challenge.service";

const demo = new DemoAiProvider();
const lessonCtx = { title: "Photosynthesis: how plants make food", grade: 6, band: "NAVIGATOR" as const, locale: "en" as const, language: "English", durationMin: 45, standard: null, objectives: [], sourceText: "" };
let gameContent: GameContent;
let quizContent: QuizContent;
beforeAll(async () => {
  gameContent = (await demo.generateResource("GAME", lessonCtx)).content as GameContent;
  quizContent = (await demo.generateResource("QUIZ", lessonCtx)).content as QuizContent;
});

/** A tiny in-memory Prisma: just the calls the challenge service makes, with the unique indexes that matter. */
class FakeDb {
  sessions: any[] = [];
  participants: any[] = [];
  results: any[] = [];
  students: any[] = [];
  private seq = 0;
  failNextResultCreate: Error | null = null;

  session = () => this.sessions[0];
  private inc = (s: any, include?: unknown) => (s ? { ...s, ...(include ? { lesson: { titleEn: "Photosynthesis", titleAr: "التمثيل الضوئي" } } : {}) } : null);
  private matches = (row: any, where: any): boolean =>
    Object.entries(where ?? {}).every(([k, v]) => {
      if (k === "lesson") return (v as any).teacherId === "T1";
      if (v && typeof v === "object" && "lte" in (v as object)) return row[k] !== null && row[k] <= (v as any).lte;
      if (v && typeof v === "object" && "not" in (v as object)) return row[k] !== (v as any).not;
      return row[k] === v;
    });

  student = { findUnique: async ({ where }: any) => this.students.find((s) => s.id === where.id) ?? null };

  activitySession = {
    findFirst: async ({ where, include }: any) => this.inc(this.sessions.find((s) => this.matches(s, where)), include),
    findUnique: async ({ where, include }: any) => this.inc(this.sessions.find((s) => s.id === where.id), include),
    update: async ({ where, data, include }: any) => {
      const s = this.sessions.find((x) => x.id === where.id);
      Object.assign(s, data);
      return this.inc(s, include);
    },
    updateMany: async ({ where, data }: any) => {
      const hit = this.sessions.filter((s) => this.matches(s, where));
      hit.forEach((s) => Object.assign(s, data));
      return { count: hit.length };
    },
  };

  participant = {
    findMany: async ({ where }: any) => this.participants.filter((p) => p.sessionId === where.sessionId).map((p) => ({ ...p, roundResults: this.results.filter((r) => r.participantId === p.id).map((r) => ({ round: r.round, secondsLeft: r.secondsLeft })) })),
    findUnique: async ({ where }: any) => this.participants.find((p) => p.sessionId === where.sessionId_studentId.sessionId && p.studentId === where.sessionId_studentId.studentId) ?? null,
    create: async ({ data }: any) => {
      if (this.participants.some((p) => p.sessionId === data.sessionId && p.studentId === data.studentId)) throw new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "x" });
      const p = { id: `P${++this.seq}`, team: null, points: 0, joinedAt: new Date(), ...data };
      this.participants.push(p);
      return p;
    },
    count: async ({ where }: any) => this.participants.filter((p) => this.matches(p, where)).length,
    groupBy: async ({ where }: any) => {
      const counts = new Map<number, number>();
      this.participants.filter((p) => p.sessionId === where.sessionId && p.team !== null).forEach((p) => counts.set(p.team, (counts.get(p.team) ?? 0) + 1));
      return [...counts.entries()].map(([team, n]) => ({ team, _count: { _all: n } }));
    },
    update: async ({ where, data }: any) => {
      const p = this.participants.find((x) => x.id === where.id);
      for (const [k, v] of Object.entries(data)) p[k] = v && typeof v === "object" && "increment" in (v as object) ? p[k] + (v as any).increment : v;
      return { ...p };
    },
  };

  challengeRoundResult = {
    findUnique: async ({ where }: any) => this.results.find((r) => r.participantId === where.participantId_round.participantId && r.round === where.participantId_round.round) ?? null,
    create: async ({ data }: any) => {
      if (this.failNextResultCreate) {
        const e = this.failNextResultCreate;
        this.failNextResultCreate = null;
        // the other request got there first
        this.results.push({ id: `R${++this.seq}`, ...data, points: 77, secondsLeft: 5 });
        throw e;
      }
      if (this.results.some((r) => r.participantId === data.participantId && r.round === data.round)) throw new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "x" });
      this.results.push({ id: `R${++this.seq}`, ...data });
      return data;
    },
  };

  resource = {
    findMany: async () => [
      { kind: "GAME", contentEn: gameContent, contentAr: null },
      { kind: "QUIZ", contentEn: quizContent, contentAr: null },
    ],
    findFirst: async () => ({ kind: "QUIZ", contentEn: quizContent, contentAr: null }),
  };

  $transaction = async (arg: any) => (typeof arg === "function" ? arg(this) : Promise.all(arg));
}

const NOW = new Date("2026-11-28T10:00:00.000Z");

function setup(over: Record<string, unknown> = {}, studentCount = 3) {
  const db = new FakeDb();
  db.sessions.push({ id: "SE1", lessonId: "L1", classId: "C1", type: "CHALLENGE", status: "LOBBY", game: "SORT", games: ["SORT", "MATCH"], rounds: ["SORT", "MATCH"], roundSeconds: 100, challengeMode: "TEAMS", teamCount: 2, currentRound: -1, roundEndsAt: null, challengeStatus: "LOBBY", joinCode: "482913", startedAt: null, endedAt: null, ...over });
  for (let i = 1; i <= studentCount; i++) db.students.push({ id: `S${i}`, classId: "C1", displayName: `Kid ${i}.`, fullName: `Kid Number${i}`, locale: "en" });
  const emitted: { room: string; event: string; payload: any }[] = [];
  const events = new (class extends EventBus {
    emit(room: string, event: string, payload: unknown) {
      emitted.push({ room, event, payload });
    }
  })();
  const queue = { registerTimer: jest.fn(), scheduleTimer: jest.fn(async () => undefined), cancelTimer: jest.fn(async () => undefined) };
  const service = new ChallengeService(db as never, events, queue as never);
  const join = async (studentId: string) => {
    const student = db.students.find((s) => s.id === studentId);
    const p = await db.participant.create({ data: { sessionId: "SE1", studentId, displayName: student.displayName } });
    await service.enroll(db.session(), p);
    return p;
  };
  return { db, service, emitted, queue, join };
}

const ofEvent = <T extends { event: string }>(emitted: T[], name: string): T[] => emitted.filter((e) => e.event === name);
const correct = { round: 0, total: 40, firstTryCorrect: 40, retriedCorrect: 0, wrongTries: 0, hintsUsed: 0 };

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
});
afterEach(() => jest.useRealTimers());

describe("rounds of a session", () => {
  it("reads the stored list and drops anything that is not a game", () => {
    expect(roundsOf({ rounds: ["SORT", "NOPE", 5, "MATCH"] })).toEqual(["SORT", "MATCH"]);
    expect(roundsOf({ rounds: null })).toEqual([]);
    expect(roundsOf({})).toEqual([]);
  });
});

describe("joining a challenge", () => {
  it("TEAMS: joiners are seated round-robin in the smallest team and the room hears challenge.joined", async () => {
    const { db, join, emitted } = setup({}, 5);
    for (const id of ["S1", "S2", "S3", "S4", "S5"]) await join(id);
    expect(db.participants.map((p) => p.team)).toEqual([0, 1, 0, 1, 0]);
    expect(ofEvent(emitted, "challenge.joined").map((e) => e.payload)).toEqual([1, 2, 3, 4, 5].map((joined) => ({ sessionId: "SE1", joined, name: `Kid ${joined}.` })));
    expect(ofEvent(emitted, "challenge.joined")[0].room).toBe("session:SE1");
  });

  it("a student who is already seated keeps the seat; INDIVIDUAL has no teams; a DUEL is paired at the start, not in the lobby", async () => {
    const { db, service, join } = setup({}, 2);
    const p = await join("S1");
    await service.enroll(db.session(), { ...p, team: 1 });
    expect(db.participants[0].team).toBe(0);
    const solo = setup({ challengeMode: "INDIVIDUAL" });
    await solo.join("S1");
    expect(solo.db.participants[0].team).toBeNull();
    const duel = setup({ challengeMode: "DUEL" });
    await duel.join("S1");
    expect(duel.db.participants[0].team).toBeNull();
  });

  it("DUEL late joiners take the empty seat of a pair, or open a new pair", async () => {
    const { db, join } = setup({ challengeMode: "DUEL", challengeStatus: "BETWEEN", currentRound: 0, status: "LIVE" }, 4);
    db.participants.push({ id: "PX", sessionId: "SE1", studentId: "X", displayName: "X", team: 0, points: 0 }, { id: "PY", sessionId: "SE1", studentId: "Y", displayName: "Y", team: 0, points: 0 }, { id: "PZ", sessionId: "SE1", studentId: "Z", displayName: "Z", team: 1, points: 0 });
    const a = await join("S1");
    expect(db.participants.find((p) => p.id === a.id).team).toBe(1); // fills the pair that has one seat open
    const b = await join("S2");
    expect(db.participants.find((p) => p.id === b.id).team).toBe(2); // all pairs full: a new one
  });
});

describe("teacher controls", () => {
  it("start needs at least one student, then opens round 0 on the server's clock and schedules the end", async () => {
    const { db, service, emitted, queue, join } = setup();
    await expect(service.act("T1", "SE1", "start", "en")).rejects.toMatchObject({ status: 409, detail: expect.stringContaining("at least one student") });
    await join("S1");
    const view = await service.act("T1", "SE1", "start", "en");
    expect(view).toMatchObject({ status: "ROUND", currentRound: 0, roundSeconds: 100, joined: 1, you: null });
    expect(view.roundEndsAt).toBe(new Date(NOW.getTime() + ROUND_INTRO_MS + 100_000).toISOString());
    expect(view.roundStartsAt).toBe(new Date(NOW.getTime() + ROUND_INTRO_MS).toISOString()); // the 3-2-1 intro costs no play time
    expect(view.lessonId).toBeTruthy();
    expect(db.session()).toMatchObject({ status: "LIVE", challengeStatus: "ROUND", currentRound: 0 });
    expect(db.session().startedAt).toEqual(NOW);
    expect(queue.scheduleTimer).toHaveBeenCalledWith(timerKey("SE1", 0), ROUND_INTRO_MS + 100_000);
    const state = ofEvent(emitted, "challenge.state");
    expect(state).toHaveLength(1);
    expect(state[0].payload).toMatchObject({ sessionId: "SE1", status: "ROUND", currentRound: 0, you: null });
  });

  it("endRound, nextRound and finish walk the machine; every change is announced; the podium is the final leaderboard", async () => {
    const { db, service, emitted, queue, join } = setup({}, 3);
    for (const id of ["S1", "S2", "S3"]) await join(id);
    await service.act("T1", "SE1", "start", "en");
    await expect(service.act("T1", "SE1", "nextRound", "en")).rejects.toMatchObject({ status: 409 });
    const ended = await service.act("T1", "SE1", "endRound", "en");
    expect(ended.status).toBe("BETWEEN");
    expect(queue.cancelTimer).toHaveBeenCalledWith(timerKey("SE1", 0));
    expect(db.session().roundEndsAt).toEqual(NOW); // the deadline becomes "now" so the grace runs from the stop
    expect((await service.act("T1", "SE1", "endRound", "en")).status).toBe("BETWEEN"); // no-op, no extra event
    const second = await service.act("T1", "SE1", "nextRound", "en");
    expect(second).toMatchObject({ status: "ROUND", currentRound: 1 });
    expect(queue.scheduleTimer).toHaveBeenLastCalledWith(timerKey("SE1", 1), ROUND_INTRO_MS + 100_000);
    await service.act("T1", "SE1", "endRound", "en");
    await expect(service.act("T1", "SE1", "nextRound", "en")).rejects.toMatchObject({ detail: expect.stringContaining("last round") });
    const done = await service.act("T1", "SE1", "finish", "en");
    expect(done.status).toBe("FINISHED");
    expect(db.session()).toMatchObject({ status: "ENDED", challengeStatus: "FINISHED" });
    expect(db.session().endedAt).toEqual(NOW);
    await expect(service.act("T1", "SE1", "endRound", "en")).rejects.toMatchObject({ status: 409 });
    expect(ofEvent(emitted, "challenge.state").map((e) => e.payload.status)).toEqual(["ROUND", "BETWEEN", "ROUND", "BETWEEN", "FINISHED"]);
  });

  it("finish during a round stops the clock now", async () => {
    const { db, service, join } = setup();
    await join("S1");
    await service.act("T1", "SE1", "start", "en");
    await service.act("T1", "SE1", "finish", "en");
    expect(db.session().roundEndsAt).toEqual(NOW);
  });

  it("reshuffleTeams re-seats everyone evenly in the lobby and between rounds, never during a round; no teams in INDIVIDUAL", async () => {
    const { db, service, join } = setup({}, 4);
    for (const id of ["S1", "S2", "S3", "S4"]) await join(id);
    await service.act("T1", "SE1", "reshuffleTeams", "en");
    const sizes = [0, 1].map((t) => db.participants.filter((p) => p.team === t).length);
    expect(sizes).toEqual([2, 2]);
    await service.act("T1", "SE1", "start", "en");
    await expect(service.act("T1", "SE1", "reshuffleTeams", "en")).rejects.toMatchObject({ status: 409 });
    await service.act("T1", "SE1", "endRound", "en");
    await expect(service.act("T1", "SE1", "reshuffleTeams", "en")).resolves.toMatchObject({ status: "BETWEEN" });
    const solo = setup({ challengeMode: "INDIVIDUAL" });
    await expect(solo.service.act("T1", "SE1", "reshuffleTeams", "en")).rejects.toMatchObject({ status: 400 });
  });

  it("DUEL: random pairs are drawn at the start (and again on reshuffle); an odd student is alone", async () => {
    const { db, service, join } = setup({ challengeMode: "DUEL" }, 5);
    for (const id of ["S1", "S2", "S3", "S4", "S5"]) await join(id);
    expect(db.participants.every((p) => p.team === null)).toBe(true);
    await service.act("T1", "SE1", "start", "en");
    const bySeat = new Map<number, number>();
    db.participants.forEach((p) => bySeat.set(p.team, (bySeat.get(p.team) ?? 0) + 1));
    expect([...bySeat.values()].sort()).toEqual([1, 2, 2]);
    await service.act("T1", "SE1", "endRound", "en");
    await service.act("T1", "SE1", "reshuffleTeams", "en");
    expect(db.participants.every((p) => p.team !== null)).toBe(true);
  });

  it("only the owning teacher can see or run it: another teacher, a quiz session or a made-up id is 404", async () => {
    const { db, service } = setup();
    await expect(service.act("T2", "SE1", "start", "en")).rejects.toMatchObject({ status: 404 });
    await expect(service.teacherView("T2", "SE1", "en")).rejects.toMatchObject({ status: 404 });
    await expect(service.teacherView("T1", "NOPE", "en")).rejects.toMatchObject({ status: 404 });
    db.session().type = "LIVE_QUIZ";
    await expect(service.teacherView("T1", "SE1", "en")).rejects.toMatchObject({ status: 404 });
  });
});

describe("the views", () => {
  it("the teacher's view has the lobby count, the weights of the rounds, first name + initial only and no `you`", async () => {
    const { service, join } = setup({}, 3);
    for (const id of ["S1", "S2", "S3"]) await join(id);
    const v = await service.teacherView("T1", "SE1", "en");
    expect(v).toMatchObject({ sessionId: "SE1", lessonTitle: "Photosynthesis", joinCode: "482913", mode: "TEAMS", status: "LOBBY", currentRound: -1, roundEndsAt: null, roundSeconds: 100, joined: 3, you: null, duels: null });
    expect(v.rounds).toEqual([{ game: "SORT", points: 50 }, { game: "MATCH", points: 50 }]);
    expect(v.serverNow).toBe(NOW.toISOString());
    expect(v.leaderboard.map((e) => e.name).sort()).toEqual(["Leaves", "Suns"]);
    expect(JSON.stringify(v)).not.toMatch(/Number\d/); // the full name never leaves the server
    expect((await service.teacherView("T1", "SE1", "ar")).lessonTitle).toBe("التمثيل الضوئي");
    expect((await service.teacherView("T1", "SE1", "ar")).leaderboard.map((e) => e.name).sort()).toEqual(["الأوراق", "الشموس"].sort());
  });

  it("TEAMS adds the members up; INDIVIDUAL ranks students; ties share a rank; `you` carries team, points, rank and opponent", async () => {
    const { db, service, join } = setup({ status: "LIVE", challengeStatus: "BETWEEN", currentRound: 0 }, 3);
    for (const id of ["S1", "S2", "S3"]) await join(id);
    db.participants[0].points = 30; // Suns
    db.participants[1].points = 45; // Leaves
    db.participants[2].points = 20; // Suns
    const teams = await service.teacherView("T1", "SE1", "en");
    expect(teams.leaderboard.map((e) => [e.name, e.points])).toEqual([["Suns", 50], ["Leaves", 45]]);
    const mine = await service.studentView("S3", "SE1", "en");
    expect(mine.you).toEqual({ participantId: db.participants[2].id, team: "Suns", points: 20, rank: 1, opponent: null });
    expect((await service.studentView("S2", "SE1", "en")).you).toMatchObject({ team: "Leaves", points: 45, rank: 2 });

    db.session().challengeMode = "INDIVIDUAL";
    const solo = await service.studentView("S3", "SE1", "en");
    expect(solo.leaderboard.map((e) => [e.name, e.points])).toEqual([["Kid 2.", 45], ["Kid 1.", 30], ["Kid 3.", 20]]);
    expect(solo.you).toMatchObject({ team: null, points: 20, rank: 3 });
    db.participants[2].points = 45;
    expect((await service.studentView("S3", "SE1", "en")).you?.rank).toBe(1); // tied for the lead
  });

  it("DUEL lists the pairs and tells each student their opponent", async () => {
    const { db, service, join } = setup({ challengeMode: "DUEL", status: "LIVE", challengeStatus: "ROUND", currentRound: 0, roundEndsAt: new Date(NOW.getTime() + 5000) }, 3);
    for (const id of ["S1", "S2", "S3"]) await join(id);
    db.participants[0].team = 0;
    db.participants[1].team = 0;
    db.participants[2].team = 1;
    db.participants[0].points = 10;
    const v = await service.studentView("S2", "SE1", "en");
    expect(v.duels).toHaveLength(1);
    expect(v.duels?.[0].a.name).toBe("Kid 1.");
    expect(v.you).toMatchObject({ opponent: "Kid 1.", team: null });
    expect((await service.studentView("S3", "SE1", "en")).you?.opponent).toBeNull();
  });

  it("opening a challenge joins a student who has not joined yet (and seats them), but not once it has finished", async () => {
    const { db, service, emitted } = setup({ status: "LIVE", challengeStatus: "ROUND", currentRound: 0, roundEndsAt: new Date(NOW.getTime() + 60_000) });
    const v = await service.studentView("S1", "SE1", "en");
    expect(v.joined).toBe(1);
    expect(v.you).toMatchObject({ team: "Suns", points: 0 });
    expect(ofEvent(emitted, "challenge.joined")).toHaveLength(1);
    await service.studentView("S1", "SE1", "en"); // opening it again changes nothing
    expect(db.participants).toHaveLength(1);
    db.session().challengeStatus = "FINISHED";
    expect((await service.studentView("S2", "SE1", "en")).you).toBeNull();
    expect(db.participants).toHaveLength(1);
  });

  it("is class-scoped: a student of another class, a missing student or a quiz session is 404", async () => {
    const { db, service } = setup();
    db.students.push({ id: "OUT", classId: "C2", displayName: "Out S.", fullName: "Out Sider", locale: "en" });
    await expect(service.studentView("OUT", "SE1", "en")).rejects.toMatchObject({ status: 404 });
    await expect(service.studentView("GHOST", "SE1", "en")).rejects.toMatchObject({ status: 404 });
    db.session().type = "LIVE_QUIZ";
    await expect(service.studentView("S1", "SE1", "en")).rejects.toMatchObject({ status: 404 });
  });
});

describe("scoring a round on the server", () => {
  async function running(over: Record<string, unknown> = {}, studentCount = 3) {
    const ctx = setup({ status: "LIVE", challengeStatus: "ROUND", currentRound: 0, roundEndsAt: new Date(NOW.getTime() + 100_000), ...over }, studentCount);
    for (let i = 1; i <= studentCount; i++) await ctx.join(`S${i}`);
    ctx.emitted.length = 0;
    return ctx;
  }

  it("lastTimeSec: seconds taken this round (null before submitting); a team shows its slowest finished member", async () => {
    const { service, db } = await running({ challengeMode: "INDIVIDUAL" });
    expect((await service.teacherView("T1", "SE1", "en")).leaderboard.every((e) => e.lastTimeSec === null)).toBe(true);
    jest.setSystemTime(new Date(NOW.getTime() + 20_000));
    await service.submitRound("S1", "SE1", correct);
    jest.setSystemTime(new Date(NOW.getTime() + 42_000));
    await service.submitRound("S2", "SE1", correct);
    const solo = (await service.teacherView("T1", "SE1", "en")).leaderboard;
    expect(solo.find((e) => e.name === "Kid 1.")?.lastTimeSec).toBe(20);
    expect(solo.find((e) => e.name === "Kid 2.")?.lastTimeSec).toBe(42);
    expect(solo.find((e) => e.name === "Kid 3.")?.lastTimeSec).toBeNull();

    db.session().challengeMode = "TEAMS";
    db.participants[0].team = 0;
    db.participants[1].team = 0;
    db.participants[2].team = 1;
    const teams = (await service.teacherView("T1", "SE1", "en")).leaderboard;
    expect(teams.find((e) => e.id === "0")?.lastTimeSec).toBe(42); // the slower of 20s and 42s
    expect(teams.find((e) => e.id === "1")?.lastTimeSec).toBeNull();
  });

  it("base points are the round's share of 100, plus a speed bonus from the SERVER's seconds left", async () => {
    const { service, db } = await running();
    const full = await service.submitRound("S1", "SE1", correct);
    expect(full).toMatchObject({ round: 0, secondsLeft: 100, alreadySubmitted: false, points: challengeRoundPoints({ basePoints: 50, weight: 50, secondsLeft: 100, roundSeconds: 100 }), totalPoints: 60 });
    expect(full.points).toBe(60); // 50 + 20 % of 50
    jest.setSystemTime(new Date(NOW.getTime() + 50_000));
    expect(await service.submitRound("S2", "SE1", correct)).toMatchObject({ secondsLeft: 50, points: 55 });
    jest.setSystemTime(new Date(NOW.getTime() + 100_000));
    expect(await service.submitRound("S3", "SE1", correct)).toMatchObject({ secondsLeft: 0, points: 50 });
    expect(db.participants.map((p) => p.points)).toEqual([60, 55, 50]);
    expect(db.results).toHaveLength(3);
  });

  it("the client cannot inflate: counts are capped to the round's size, wrong tries and hints cost points, no bonus without points", async () => {
    const { service } = await running();
    const messy = await service.submitRound("S1", "SE1", { ...correct, wrongTries: 4, hintsUsed: 1 }); // SORT has 7 items; 50 - 4 - 5 = 41
    expect(messy.points).toBe(challengeRoundPoints({ basePoints: 41, weight: 50, secondsLeft: 100, roundSeconds: 100 }));
    const none = await service.submitRound("S2", "SE1", { ...correct, firstTryCorrect: 0, wrongTries: 3 });
    expect(none.points).toBe(0);
    const half = await service.submitRound("S3", "SE1", { ...correct, total: 1, firstTryCorrect: 0, retriedCorrect: 40 }); // retried answers are worth half
    expect(half.points).toBeGreaterThan(0);
    expect(half.points).toBeLessThan(messy.points);
  });

  it("a quiz bloom round is graded on the server: a claimed perfect score with wrong answers earns nothing", async () => {
    const { service } = await running({ rounds: ["QUIZ_BLOOM", "SORT"], games: ["QUIZ_BLOOM", "SORT"], game: "QUIZ_BLOOM" });
    const mcq = quizContent.questions.filter((q) => q.type === "mcq");
    const seedOf = (sid: string) => `${sid}:L1`;
    const pick = (sid: string, right: boolean) =>
      mcq.map((q) => {
        const order = optionOrder(q, seedOf(sid)); // what the student saw: shown position -> stored option
        const shown = order.findIndex((stored) => Boolean(q.options?.[stored]?.correct) === right);
        return { questionId: q.id, optionIndex: shown };
      });
    const all = { round: 0, total: 40, firstTryCorrect: 40, retriedCorrect: 40, wrongTries: 0, hintsUsed: 0 };
    const cheat = await service.submitRound("S1", "SE1", { ...all, answers: pick("S1", false) });
    expect(cheat.points).toBe(0);
    const none = await service.submitRound("S2", "SE1", all); // no answers posted: nothing to grade
    expect(none.points).toBe(0);
    const honest = await service.submitRound("S3", "SE1", { ...all, answers: pick("S3", true) });
    expect(honest.points).toBeGreaterThan(0);
  });

  it("is idempotent: the same round twice returns the first score and adds nothing; a concurrent duplicate (P2002) does the same", async () => {
    const { service, db, emitted } = await running();
    const first = await service.submitRound("S1", "SE1", correct);
    const again = await service.submitRound("S1", "SE1", { ...correct, wrongTries: 40 });
    expect(again).toMatchObject({ points: first.points, alreadySubmitted: true, totalPoints: first.totalPoints });
    expect(db.results).toHaveLength(1);
    expect(db.participants[0].points).toBe(first.points);
    expect(ofEvent(emitted, "challenge.leaderboard")).toHaveLength(1);

    db.failNextResultCreate = new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "x" });
    const raced = await service.submitRound("S2", "SE1", correct);
    expect(raced).toMatchObject({ alreadySubmitted: true, points: 77, secondsLeft: 5 });
    expect(db.participants[1].points).toBe(0); // the winner of the race already wrote the score; this call adds nothing
    db.failNextResultCreate = new Error("database is down");
    await expect(service.submitRound("S3", "SE1", correct)).rejects.toThrow("database is down");
  });

  it("rejects a wrong round, a round that has not started, a finished challenge and a student who never joined", async () => {
    const { service, db } = await running();
    await expect(service.submitRound("S1", "SE1", { ...correct, round: 1 })).rejects.toMatchObject({ status: 409, detail: expect.stringContaining("not open") });
    await expect(service.submitRound("S1", "SE1", { ...correct, round: 5 })).rejects.toMatchObject({ status: 409 });
    db.students.push({ id: "S9", classId: "C1", displayName: "New K.", fullName: "New Kid", locale: "en" });
    await expect(service.submitRound("S9", "SE1", correct)).rejects.toMatchObject({ status: 409, detail: expect.stringContaining("Open the challenge") });
    db.session().challengeStatus = "LOBBY";
    await expect(service.submitRound("S1", "SE1", correct)).rejects.toMatchObject({ detail: expect.stringContaining("not started") });
    db.session().challengeStatus = "FINISHED";
    await expect(service.submitRound("S1", "SE1", correct)).rejects.toMatchObject({ detail: expect.stringContaining("finished") });
    expect(db.results).toHaveLength(0);
  });

  it("accepts a late submission for 3 seconds after the deadline (no bonus) and rejects it after that", async () => {
    const { service, db } = await running({ roundEndsAt: new Date(NOW.getTime() + 1000) });
    jest.setSystemTime(new Date(NOW.getTime() + 1000 + 2900));
    const late = await service.submitRound("S1", "SE1", correct);
    expect(late).toMatchObject({ points: 50, secondsLeft: 0, alreadySubmitted: false });
    expect(db.session().challengeStatus).toBe("BETWEEN"); // the read ended the round on the stored deadline
    jest.setSystemTime(new Date(NOW.getTime() + 1000 + 3001));
    await expect(service.submitRound("S2", "SE1", correct)).rejects.toMatchObject({ status: 409, detail: expect.stringContaining("Time is up") });
    expect(db.results).toHaveLength(1);
  });

  it("after the teacher ends the round the grace runs from that moment, and a duplicate stays idempotent even then", async () => {
    const { service } = await running();
    await service.submitRound("S1", "SE1", correct);
    await service.act("T1", "SE1", "endRound", "en");
    jest.setSystemTime(new Date(NOW.getTime() + 2000));
    expect(await service.submitRound("S2", "SE1", correct)).toMatchObject({ points: 50 });
    jest.setSystemTime(new Date(NOW.getTime() + 4000));
    await expect(service.submitRound("S3", "SE1", correct)).rejects.toMatchObject({ status: 409 });
    expect(await service.submitRound("S1", "SE1", correct)).toMatchObject({ alreadySubmitted: true });
  });

  it("the second round is worth its own weight and needs its own submission", async () => {
    const { service, db } = await running();
    await service.submitRound("S1", "SE1", correct);
    await service.act("T1", "SE1", "endRound", "en");
    await service.act("T1", "SE1", "nextRound", "en");
    const r2 = await service.submitRound("S1", "SE1", { ...correct, round: 1 });
    expect(r2).toMatchObject({ round: 1, alreadySubmitted: false, points: 60, totalPoints: 120 });
    expect(db.results.map((r) => r.round)).toEqual([0, 1]);
  });

  it("a round with no content to play is a conflict, not a free 0", async () => {
    const { service, db } = await running({ rounds: ["FILL_BLANK", "MATCH"] });
    const saved = gameContent.fillBlanks;
    gameContent.fillBlanks = [];
    try {
      await expect(service.submitRound("S1", "SE1", correct)).rejects.toMatchObject({ status: 409, detail: expect.stringContaining("no content") });
    } finally {
      gameContent.fillBlanks = saved;
    }
    expect(db.results).toHaveLength(0);
    const ok = await service.submitRound("S2", "SE1", correct); // the fixed content scores (and the size is cached per session round)
    expect(ok.points).toBeGreaterThan(0);
  });

  it("a challenge whose game resource is gone is a 404", async () => {
    const { service, db } = await running({ rounds: ["MATCH"] });
    db.resource.findMany = async () => [];
    await expect(service.submitRound("S1", "SE1", correct)).rejects.toMatchObject({ status: 404 });
  });
});

describe("the clock", () => {
  it("a round whose deadline passed is BETWEEN on the next read (no timer needed) and is announced once", async () => {
    const { db, service, emitted } = setup({ status: "LIVE", challengeStatus: "ROUND", currentRound: 0, roundEndsAt: new Date(NOW.getTime() - 1000) });
    const v = await service.teacherView("T1", "SE1", "en");
    expect(v.status).toBe("BETWEEN");
    expect(db.session().challengeStatus).toBe("BETWEEN");
    await service.studentView("S1", "SE1", "en");
    expect(ofEvent(emitted, "challenge.state")).toHaveLength(1);
  });

  it("the timer ends the round it was set for, and only if it is still that round and past its deadline", async () => {
    const { db, service, emitted } = setup({ status: "LIVE", challengeStatus: "ROUND", currentRound: 1, roundEndsAt: new Date(NOW.getTime() + 100_000) });
    await service.onTimer(timerKey("SE1", 0)); // an old round's timer
    await service.onTimer("garbage");
    await service.onTimer(`${timerKey("SE1", 1)}x`);
    await service.onTimer(timerKey("SE1", 1)); // too early: the deadline is 100 s away
    expect(db.session().challengeStatus).toBe("ROUND");
    jest.setSystemTime(new Date(NOW.getTime() + 100_000));
    await service.onTimer(timerKey("SE1", 1));
    expect(db.session().challengeStatus).toBe("BETWEEN");
    expect(ofEvent(emitted, "challenge.state").map((e) => e.payload.status)).toEqual(["BETWEEN"]);
    await service.onTimer(timerKey("SE1", 1)); // fired twice: nothing more
    expect(ofEvent(emitted, "challenge.state")).toHaveLength(1);
    db.sessions.length = 0;
    db.sessions.push({ id: "SE1", type: "CHALLENGE", challengeStatus: "ROUND", currentRound: 1, roundEndsAt: new Date(0) });
    db.activitySession.findUnique = async () => null; // ended and deleted in between
    await service.onTimer(timerKey("SE1", 1));
  });

  it("registers its timer handler with the queue when the module starts", () => {
    const { service, queue } = setup();
    service.onModuleInit();
    expect(queue.registerTimer).toHaveBeenCalledTimes(1);
    const handler = queue.registerTimer.mock.calls[0][0] as unknown as (k: string) => Promise<void>;
    expect(typeof handler).toBe("function");
    new ChallengeService({} as never).onModuleInit(); // no queue: nothing to register
  });

  it("works without a queue or an event bus (poll mode keeps the deadline in the database)", async () => {
    const db = setup({ status: "LIVE", challengeStatus: "ROUND", currentRound: 0, roundEndsAt: new Date(NOW.getTime() - 1) }).db;
    const bare = new ChallengeService(db as never);
    expect((await bare.teacherView("T1", "SE1", "en")).status).toBe("BETWEEN");
    expect((await bare.act("T1", "SE1", "nextRound", "en")).status).toBe("ROUND");
    bare.pushLeaderboard("SE1");
  });
});

describe("realtime", () => {
  it("challenge.leaderboard goes out at once for the first score and at most twice a second after that, with the latest scores and no answers", async () => {
    const { service, db, emitted, join } = setup({ status: "LIVE", challengeStatus: "ROUND", currentRound: 0, roundEndsAt: new Date(NOW.getTime() + 100_000), challengeMode: "INDIVIDUAL" }, 4);
    for (const id of ["S1", "S2", "S3", "S4"]) await join(id);
    emitted.length = 0;
    await service.submitRound("S1", "SE1", correct);
    await jest.advanceTimersByTimeAsync(0);
    expect(ofEvent(emitted, "challenge.leaderboard")).toHaveLength(1);
    await service.submitRound("S2", "SE1", correct); // inside the window: waits
    await service.submitRound("S3", "SE1", correct); // collapses into the same trailing push
    await jest.advanceTimersByTimeAsync(LEADERBOARD_MIN_GAP_MS - 1);
    expect(ofEvent(emitted, "challenge.leaderboard")).toHaveLength(1);
    await jest.advanceTimersByTimeAsync(2);
    const pushes = ofEvent(emitted, "challenge.leaderboard");
    expect(pushes).toHaveLength(2);
    expect(pushes[1].payload.leaderboard.filter((e: any) => e.points > 0)).toHaveLength(3);
    expect(pushes[1].payload).toMatchObject({ sessionId: "SE1", joined: 4, duels: null });
    expect(Object.keys(pushes[1].payload).sort()).toEqual(["duels", "joined", "leaderboard", "sessionId"]);
    await jest.advanceTimersByTimeAsync(LEADERBOARD_MIN_GAP_MS);
    await service.submitRound("S4", "SE1", correct); // a quiet period: out at once again
    await jest.advanceTimersByTimeAsync(0);
    expect(ofEvent(emitted, "challenge.leaderboard")).toHaveLength(3);
    void db;
  });

  it("state payloads carry no answers, no full names and no `you`", async () => {
    const { service, emitted, join } = setup({}, 2);
    await join("S1");
    await service.act("T1", "SE1", "start", "en");
    const json = JSON.stringify(emitted.map((e) => e.payload));
    expect(json).not.toMatch(/Number1|correct|answer|explanation|firstTry/i);
    expect(emitted.every((e) => e.room === "session:SE1")).toBe(true);
  });

  it("a failed leaderboard push is logged, never thrown at the student", async () => {
    const { service, db, join } = setup({ status: "LIVE", challengeStatus: "ROUND", currentRound: 0, roundEndsAt: new Date(NOW.getTime() + 100_000) }, 1);
    await join("S1");
    db.activitySession.findUnique = async () => {
      throw new Error("db hiccup");
    };
    const score = await service.submitRound("S1", "SE1", correct);
    expect(score.alreadySubmitted).toBe(false);
    await jest.advanceTimersByTimeAsync(0);
    db.activitySession.findUnique = async () => null; // gone: nothing to push
    service.pushLeaderboard("SE1", NOW.getTime() + 10_000);
    await jest.advanceTimersByTimeAsync(0);
  });
});

describe("types", () => {
  it("a student's view is a ChallengeView", async () => {
    const { service } = setup({ status: "LIVE", challengeStatus: "ROUND", currentRound: 0, roundEndsAt: new Date(NOW.getTime() + 10_000) });
    const v: ChallengeView = await service.studentView("S1", "SE1", "en");
    expect(v.mode).toBe("TEAMS");
  });
});
