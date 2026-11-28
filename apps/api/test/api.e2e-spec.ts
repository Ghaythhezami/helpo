import request from "supertest";

const base = () => process.env.E2E_BASE_URL as string;
const ORIGIN = () => base();

interface Teacher {
  cookie: string;
}

async function signUp(name: string): Promise<Teacher> {
  const res = await request(base())
    .post("/api/auth/sign-up/email")
    .set("Origin", ORIGIN())
    .send({ name, email: `${name.toLowerCase().replace(/\s/g, ".")}.${Date.now()}@e2e.test`, password: "Passw0rd!e2e-test" });
  expect(res.status).toBe(200);
  const cookies = (res.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]);
  return { cookie: cookies.join("; ") };
}

const as = (t: Teacher, locale = "en") => ({ Cookie: t.cookie, "x-helpo-locale": locale, Origin: ORIGIN() });

async function pollLesson(t: Teacher, id: string, until: (l: { status: string }) => boolean, ms = 40_000) {
  const end = Date.now() + ms;
  let last: { status: string; [k: string]: unknown } = { status: "" };
  while (Date.now() < end) {
    last = (await request(base()).get(`/api/lessons/${id}`).set(as(t))).body;
    if (until(last)) return last;
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for the lesson, last status ${last.status}`);
}

describe("Nibras API (demo mode, real DB)", () => {
  let a: Teacher;
  let b: Teacher;
  let classId: string;
  let lessonId: string;

  beforeAll(async () => {
    a = await signUp("Teacher A");
    b = await signUp("Teacher B");
  });

  it("health, and 401 problem+json without a session", async () => {
    expect((await request(base()).get("/api/health")).body).toEqual({ status: "ok", db: "ok" });
    const res = await request(base()).get("/api/dashboard");
    expect(res.status).toBe(401);
    expect(res.headers["content-type"]).toContain("application/problem+json");
    expect(res.body).toMatchObject({ status: 401, title: "Unauthorized" });
  });

  it("creates a class (band derived from grade) and shows it only to its teacher", async () => {
    const res = await request(base()).post("/api/classes").set(as(a)).send({ name: "6B", grade: 6 });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ name: "6B", grade: 6, band: "NAVIGATOR", studentCount: 0 });
    classId = res.body.id;
    expect((await request(base()).post("/api/classes").set(as(a)).send({ name: "6B", grade: 6 })).status).toBe(409);
    expect((await request(base()).get("/api/classes").set(as(b))).body).toEqual([]);
    expect((await request(base()).post("/api/classes").set(as(a)).send({ name: "", grade: 40 })).body.errors).toBeDefined();
  });

  it("refines a rough prompt without creating a lesson", async () => {
    const res = await request(base()).post("/api/lessons/refine-prompt").set(as(a)).send({ prompt: "photosynthesis for kids please", classId });
    expect(res.status).toBe(200);
    expect(res.body.prompt).toContain("Grade 6");
    expect(res.body.suggestions.length).toBeGreaterThanOrEqual(2);
    expect((await request(base()).get("/api/lessons").set(as(a))).body).toEqual([]);
  });

  it("one call from a prompt: analysis, then auto-generation to READY with checks and versions", async () => {
    const res = await request(base()).post("/api/lessons").set(as(a)).send({ classId, title: "Photosynthesis: how plants make food", prompt: "Teach photosynthesis to grade 6 students with a quiz." });
    expect(res.status).toBe(201);
    lessonId = res.body.lessonId;
    const ready = (await pollLesson(a, lessonId, (l) => l.status === "READY" || l.status === "FAILED" || l.status === "PARTIAL")) as Record<string, any>;
    expect(ready.status).toBe("READY");
    expect(ready.aiWritten).toBe(true);
    expect(ready.blueprint).toMatchObject({ gradeLevel: "Grade 6", language: "en" });
    expect(ready.resources.map((r: { status: string }) => r.status)).toEqual(Array(5).fill("READY"));
    expect(ready.resources[0]).toMatchObject({ version: 1, progress: 100, model: "demo" });
    expect(ready.checks).toHaveLength(3);
    expect(ready.quota).toMatchObject({ used: 1, limit: 100 });
    expect(ready.approvedAt).toBeNull();
  });

  it("teacher B gets 404 on teacher A's class, lesson, resources, sessions and results", async () => {
    const lesson = (await request(base()).get(`/api/lessons/${lessonId}`).set(as(a))).body;
    const quiz = lesson.resources.find((r: { kind: string }) => r.kind === "QUIZ");
    const check = lesson.checks[0];
    const probes = [
      request(base()).get(`/api/classes/${classId}`).set(as(b)),
      request(base()).get(`/api/lessons/${lessonId}`).set(as(b)),
      request(base()).delete(`/api/lessons/${lessonId}`).set(as(b)),
      request(base()).post(`/api/lessons/${lessonId}/generate`).set(as(b)).send({}),
      request(base()).post(`/api/lessons/${lessonId}/approve`).set(as(b)).send({}),
      request(base()).post(`/api/lessons/${lessonId}/translate`).set(as(b)).send({ to: "ar" }),
      request(base()).get(`/api/lessons/${lessonId}/results`).set(as(b)),
      request(base()).patch(`/api/resources/${quiz.id}`).set(as(b)).send({ content: {} }),
      request(base()).post(`/api/resources/${quiz.id}/share`).set(as(b)).send({ mode: "LIVE_QUIZ", approveAnyway: true }),
      request(base()).get(`/api/resources/${quiz.id}/export?format=docx`).set(as(b)),
      request(base()).patch(`/api/checks/${check.id}`).set(as(b)).send({ status: "DISMISSED" }),
      request(base()).post("/api/lessons").set(as(b)).send({ classId, prompt: "Teach photosynthesis to grade 6." }),
    ];
    for (const res of await Promise.all(probes)) expect(res.status).toBe(404);
    expect((await request(base()).get("/api/lessons").set(as(b))).body).toEqual([]);
  });

  it("sharing needs the approval: open checks give 409 checks-open, approveAnyway shares and returns link + QR", async () => {
    const lesson = (await request(base()).get(`/api/lessons/${lessonId}`).set(as(a))).body;
    const quiz = lesson.resources.find((r: { kind: string }) => r.kind === "QUIZ");
    const blocked = await request(base()).post(`/api/resources/${quiz.id}/share`).set(as(a)).send({ mode: "LIVE_QUIZ" });
    expect(blocked.status).toBe(409);
    expect(blocked.body).toMatchObject({ type: "https://nibras.app/problems/checks-open", openChecks: 3 });
    const noSession = await request(base()).post("/api/sessions").set(as(a)).send({ lessonId, type: "LIVE_QUIZ" });
    expect(noSession.status).toBe(409);

    for (const c of lesson.checks) expect((await request(base()).patch(`/api/checks/${c.id}`).set(as(a)).send({ status: "DISMISSED" })).status).toBe(200);
    const shared = await request(base()).post(`/api/resources/${quiz.id}/share`).set(as(a)).send({ mode: "LIVE_QUIZ", leaderboard: "INDIVIDUAL" });
    expect(shared.status).toBe(201);
    expect(shared.body.joinCode).toMatch(/^\d{6}$/);
    expect(shared.body.link).toContain(`/join?code=${shared.body.joinCode}`);
    expect(shared.body.qrSvg).toMatch(/^<svg/);
    expect(shared.body).toMatchObject({ status: "LOBBY", isOpen: true, leaderboard: "INDIVIDUAL", questionCount: 10 });
    expect((await request(base()).get(`/api/lessons/${lessonId}`).set(as(a))).body.approvedAt).not.toBeNull();
  });

  it("runs a live quiz end to end: students join, answers are graded on the server, results are teacher-only", async () => {
    const students = (await request(base()).post(`/api/classes/${classId}/students`).set(as(a)).send({ names: ["Sara Ahmed", "Omar Kacem", "Lina Mansour"] })).body;
    expect(students.map((s: { displayName: string }) => s.displayName)).toEqual(["Sara A.", "Omar K.", "Lina M."]);
    const lesson = (await request(base()).get(`/api/lessons/${lessonId}`).set(as(a))).body;
    const quiz = lesson.resources.find((r: { kind: string }) => r.kind === "QUIZ");
    const session = (await request(base()).post(`/api/resources/${quiz.id}/share`).set(as(a)).send({ mode: "LIVE_QUIZ" })).body;

    const picker = await request(base()).get(`/api/join/classes/${classId}/students`);
    expect(picker.body.map((s: { displayName: string }) => s.displayName).sort()).toEqual(["Lina M.", "Omar K.", "Sara A."]);
    expect(JSON.stringify(picker.body)).not.toContain("Ahmed");
    expect((await request(base()).get(`/api/join/code/${session.joinCode}`)).body).toMatchObject({ classId, live: { sessionId: session.id, joinCode: session.joinCode } });

    const joined = await request(base()).post("/api/join").send({ code: session.joinCode, studentId: students[0].id });
    expect(joined.status).toBe(200);
    expect(joined.body).toMatchObject({ sessionId: session.id, next: "quiz", displayName: "Sara A." });
    const cookie = (joined.headers["set-cookie"] as unknown as string[]).find((c) => c.startsWith("helpo_student="));
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    const student = { Cookie: (cookie as string).split(";")[0], "x-helpo-locale": "en" };
    expect((await request(base()).get("/api/play/me")).status).toBe(401);
    expect((await request(base()).get("/api/play/me").set({ Cookie: "helpo_student=forged.cookie" })).status).toBe(401);

    expect((await request(base()).post(`/api/sessions/${session.id}/action`).set(as(a)).send({ action: "start" })).body.status).toBe("LIVE");
    const state = await request(base()).get(`/api/play/sessions/${session.id}`).set(student);
    expect(state.body.question.prompt).toBeTruthy();
    expect(JSON.stringify(state.body)).not.toMatch(/"correct"|explanation/);
    expect(state.body.revealed).toBeNull();

    const answered = await request(base()).post(`/api/play/sessions/${session.id}/answers`).set(student).send({ questionIndex: 0, optionIndex: 0 });
    expect(answered.status).toBe(201);
    expect(answered.body.myAnswer).toMatchObject({ optionIndex: 0 });
    expect(answered.body.revealed).toBeNull(); // never before reveal
    const again = await request(base()).post(`/api/play/sessions/${session.id}/answers`).set(student).send({ questionIndex: 0, optionIndex: 0 });
    expect(again.status).toBe(201);
    expect((await request(base()).get("/api/play/me").set(student)).body.xp).toBeLessThanOrEqual(10);

    const live = (await request(base()).get(`/api/sessions/${session.id}`).set(as(a))).body;
    expect(live).toMatchObject({ joined: 1, answeredCurrent: 1, distribution: null });
    const revealed = (await request(base()).post(`/api/sessions/${session.id}/action`).set(as(a)).send({ action: "reveal" })).body;
    expect(revealed.distribution).toHaveLength(4);
    const after = await request(base()).get(`/api/play/sessions/${session.id}`).set(student);
    expect(after.body.revealed).toMatchObject({ explanation: expect.any(String) });
    expect((await request(base()).post(`/api/play/sessions/${session.id}/answers`).set(student).send({ questionIndex: 0, optionIndex: 1 })).status).toBe(409);

    await request(base()).post(`/api/sessions/${session.id}/action`).set(as(a)).send({ action: "end" });
    const results = await request(base()).get(`/api/lessons/${lessonId}/results`).set(as(a));
    expect(results.status).toBe(200);
    expect(results.body).toMatchObject({ answered: 1, classSize: 3, sessionId: session.id });
    expect(results.body.notSubmitted).toHaveLength(2);
    expect(results.body.ranking).toHaveLength(1);
    expect(typeof results.body.averageTimeSec).toBe("number"); // join to last answer, only over students who answered
    expect(results.body.sessions.find((s: { id: string }) => s.id === session.id)).toMatchObject({ type: "LIVE_QUIZ", answered: 1 });
    expect((await request(base()).get(`/api/lessons/${lessonId}/results`).set(student)).status).toBe(401);
  });

  it("share by code: a student types a name and is matched or created by first name + initial", async () => {
    const lesson = (await request(base()).get(`/api/lessons/${lessonId}`).set(as(a))).body;
    const quiz = lesson.resources.find((r: { kind: string }) => r.kind === "QUIZ");
    const session = (await request(base()).post(`/api/resources/${quiz.id}/share`).set(as(a)).send({ mode: "ASSIGNMENT" })).body;
    expect((await request(base()).get(`/api/play/code/${session.joinCode}`)).body.classId).toBe(classId);
    const joined = await request(base()).post(`/api/play/code/${session.joinCode}/join`).send({ name: "Noah Brown" });
    expect(joined.status).toBe(200);
    expect(joined.body.displayName).toBe("Noah B.");
    const cookie = ((joined.headers["set-cookie"] as unknown as string[])[0] as string).split(";")[0];
    const student = { Cookie: cookie, "x-helpo-locale": "en" };
    const qs = await request(base()).get(`/api/play/sessions/${session.id}/questions`).set(student);
    expect(qs.body.questions).toHaveLength(10);
    expect(qs.body.joinCode).toBe(session.joinCode);
    expect(JSON.stringify(qs.body)).not.toMatch(/"correct"|acceptedAnswers|explanation/);
    const submit = await request(base()).post(`/api/play/${session.joinCode}/submit`).set(student).send({ answers: [{ questionId: "Q1", optionIndex: 0 }], durationSec: 42 });
    expect(submit.status).toBe(200);
    expect(submit.body).toMatchObject({ total: 10, durationSec: 42, alreadySubmitted: false });
    expect((await request(base()).post(`/api/play/${session.joinCode}/submit`).set(student).send({ answers: [], durationSec: 1 })).body.alreadySubmitted).toBe(true);
    expect((await request(base()).post(`/api/play/sessions/${session.id}/submit`).set(student).send({ answers: [], durationSec: 1 })).body.alreadySubmitted).toBe(true);
    // the default results session is the newest one WITH answers (this assignment), not just the newest
    const results = (await request(base()).get(`/api/lessons/${lessonId}/results`).set(as(a))).body;
    expect(results.sessions.length).toBeGreaterThanOrEqual(3);
    expect(results.sessions.find((s: { id: string }) => s.id === results.sessionId).answered).toBeGreaterThan(0);
    const again = await request(base()).post(`/api/play/code/${session.joinCode}/join`).send({ name: "noah brown" });
    expect(again.body.participantId).toBe(joined.body.participantId);
    await request(base()).post(`/api/sessions/${session.id}/action`).set(as(a)).send({ action: "close" });
    expect((await request(base()).post(`/api/play/${session.joinCode}/submit`).set(student).send({ answers: [], durationSec: 1 })).status).toBe(409);
  });

  describe("Live Challenge: a teacher-run, timed competition (and the game.v3 templates in demo mode)", () => {
    const names = ["Sara Ahmed", "Omar Kacem", "Lina Mansour"];
    const kids: { Cookie: string; "x-helpo-locale": string }[] = [];
    let gameId: string;
    let session: { id: string; joinCode: string; [k: string]: unknown };
    const challenge = (id = session.id) => request(base()).get(`/api/sessions/${id}/challenge`).set(as(a));
    const act = (action: string) => request(base()).post(`/api/sessions/${session.id}/challenge`).set(as(a)).send({ action });
    const submit = (kid: number, body: object) => request(base()).post(`/api/play/challenge/${session.id}/round`).set(kids[kid]).send(body);
    const perfect = (round: number, total = 40) => ({ round, total, firstTryCorrect: total, retriedCorrect: 0 });

    it("GET /play/games/:lessonId/FILL_BLANK works in demo mode, and the derived games come with no extra AI call", async () => {
      const lesson = (await request(base()).get(`/api/lessons/${lessonId}`).set(as(a))).body;
      gameId = lesson.resources.find((r: { kind: string }) => r.kind === "GAME").id;
      expect((await request(base()).post("/api/play/code/000000/join").send({ name: "Nobody" })).status).toBe(404);
      // an assignment of the class gives the students their cookies
      const quizSession = (await request(base()).post("/api/sessions").set(as(a)).send({ lessonId, type: "ASSIGNMENT" })).body;
      for (const name of names) {
        const joined = await request(base()).post(`/api/play/code/${quizSession.joinCode}/join`).send({ name });
        expect(joined.status).toBe(200);
        kids.push({ Cookie: ((joined.headers["set-cookie"] as unknown as string[])[0] as string).split(";")[0], "x-helpo-locale": "en" });
      }
      await request(base()).post(`/api/sessions/${quizSession.id}/action`).set(as(a)).send({ action: "end" });

      const fill = await request(base()).get(`/api/play/games/${lessonId}/FILL_BLANK`).set(kids[0]);
      expect(fill.status).toBe(200);
      expect(fill.body).toMatchObject({ game: "FILL_BLANK", lessonId });
      expect(fill.body.content.fillBlanks.length).toBeGreaterThanOrEqual(4);
      expect(fill.body.content.fillBlanks.length).toBeLessThanOrEqual(6);
      for (const f of fill.body.content.fillBlanks) {
        expect(f.sentence.split("___")).toHaveLength(2);
        expect(f.options).toContain(f.answer);
      }
      const bloom = await request(base()).get(`/api/play/games/${lessonId}/QUIZ_BLOOM`).set(kids[0]);
      expect(bloom.status).toBe(200);
      expect(bloom.body.content.quiz).toHaveLength(10);
      expect(JSON.stringify(bloom.body.content.quiz)).not.toMatch(/"correct"|acceptedAnswers|explanation/);
      for (const g of ["SENTENCE_BUILDER", "STORY_TRAIL", "LETTERS", "LISTEN", "REVEAL", "RUSH"]) expect((await request(base()).get(`/api/play/games/${lessonId}/${g}`).set(kids[0])).status).toBe(200);
      const listed = (await request(base()).get("/api/play/games").set(kids[0])).body as { game: string }[];
      expect(listed.map((g) => g.game)).toEqual(expect.arrayContaining(["FILL_BLANK", "SENTENCE_BUILDER", "STORY_TRAIL", "QUIZ_BLOOM", "RUSH", "REVEAL", "LETTERS", "LISTEN"]));
      const result = await request(base()).post("/api/play/games/result").set(kids[0]).send({ lessonId, game: "FILL_BLANK", total: 40, firstTryCorrect: 40, retriedCorrect: 0 });
      expect(result.status).toBe(201);
      expect(result.body.points).toBe(100);
    });

    it("sharing validates the rounds against what the lesson can play and creates a lobby", async () => {
      const share = (body: object) => request(base()).post(`/api/resources/${gameId}/share`).set(as(a)).send({ mode: "CHALLENGE", approveAnyway: true, ...body });
      expect((await share({ rounds: ["SORT", "NOT_A_GAME"] })).status).toBe(400);
      expect((await share({ rounds: ["SORT", "EQUATION", "ODD_ONE_OUT", "FILL_BLANK", "LISTEN", "RUSH", "REVEAL"] })).status).toBe(400); // at most 6
      expect((await share({ rounds: ["SORT"], roundSeconds: 10 })).status).toBe(400); // at least 30 seconds
      const shared = await share({ rounds: ["SORT", "FILL_BLANK"], roundSeconds: 30, challengeMode: "TEAMS", teams: 2 });
      expect(shared.status).toBe(201);
      session = shared.body;
      expect(session).toMatchObject({ type: "CHALLENGE", status: "LOBBY", game: "SORT", games: [{ game: "SORT", points: 50 }, { game: "FILL_BLANK", points: 50 }] });
      const view = (await challenge()).body;
      expect(view).toMatchObject({ mode: "TEAMS", status: "LOBBY", currentRound: -1, roundEndsAt: null, roundSeconds: 30, joined: 0, you: null, leaderboard: [] });
      expect(view.rounds).toEqual([{ game: "SORT", points: 50 }, { game: "FILL_BLANK", points: 50 }]);
      expect((await request(base()).get(`/api/sessions/${session.id}/challenge`).set(as(b))).status).toBe(404);
      expect((await request(base()).get(`/api/sessions/${session.id}/challenge`)).status).toBe(401);
      expect((await request(base()).post(`/api/sessions/${session.id}/challenge`).set(as(b)).send({ action: "start" })).status).toBe(404);
      expect((await act("explode")).status).toBe(400);
      expect((await act("start")).status).toBe(409); // nobody has joined yet
      const byCode = (await request(base()).get(`/api/join/code/${session.joinCode}`)).body;
      expect(byCode.live).toMatchObject({ sessionId: session.id, type: "CHALLENGE" });
    });

    it("3 students join (TEAMS), the teacher starts round 1, each submits, and the leaderboard orders by team points", async () => {
      for (const [i, name] of names.entries()) {
        const joined = await request(base()).post(`/api/play/code/${session.joinCode}/join`).send({ name });
        expect(joined.status).toBe(200);
        expect(joined.body.next).toBe("challenge");
        kids[i] = { Cookie: ((joined.headers["set-cookie"] as unknown as string[])[0] as string).split(";")[0], "x-helpo-locale": "en" };
      }
      const lobby = (await challenge()).body;
      expect(lobby.joined).toBe(3);
      expect(lobby.leaderboard.map((e: { name: string }) => e.name).sort()).toEqual(["Leaves", "Suns"]);
      expect(JSON.stringify(lobby)).not.toMatch(/Ahmed|Kacem|Mansour/); // first name + initial only
      const mine = (await request(base()).get(`/api/play/challenge/${session.id}`).set(kids[0])).body;
      expect(mine).toMatchObject({ status: "LOBBY", joined: 3, you: { team: "Suns", points: 0, rank: expect.any(Number) } });
      expect((await request(base()).get(`/api/play/challenge/${session.id}`)).status).toBe(401);
      expect((await submit(0, perfect(0))).status).toBe(409); // not started
      expect((await request(base()).get(`/api/play/games/${lessonId}/SORT?sessionId=${session.id}`).set(kids[0])).status).toBe(404); // no game before round 1

      const started = await act("start");
      expect(started.status).toBe(200);
      expect(started.body).toMatchObject({ status: "ROUND", currentRound: 0, roundSeconds: 30 });
      const left = new Date(started.body.roundEndsAt).getTime() - new Date(started.body.serverNow).getTime();
      expect(left).toBeGreaterThan(32_000); // the 3-2-1 intro, then the full 30 s
      expect(left).toBeLessThanOrEqual(33_000);
      expect(new Date(started.body.roundEndsAt).getTime() - new Date(started.body.roundStartsAt).getTime()).toBe(30_000);
      expect(started.body.lessonId).toBe(lessonId);
      expect((await act("start")).status).toBe(409);
      expect((await request(base()).get(`/api/play/games/${lessonId}/SORT?sessionId=${session.id}`).set(kids[0])).body).toMatchObject({ game: "SORT", pointsWeight: 50 });
      expect((await request(base()).get(`/api/play/games/${lessonId}/FILL_BLANK?sessionId=${session.id}`).set(kids[0])).status).toBe(404); // round 2 is not open yet

      // Sara (Suns) is perfect, Omar (Leaves) gets 3 of 7 first try, Lina (Suns) sits this round out
      const sara = await submit(0, perfect(0));
      expect(sara.status).toBe(200);
      expect(sara.body).toMatchObject({ round: 0, alreadySubmitted: false });
      expect(sara.body.points).toBeGreaterThan(50); // 50 base plus the speed bonus
      expect(sara.body.points).toBeLessThanOrEqual(60);
      const omar = await submit(1, { round: 0, total: 7, firstTryCorrect: 3, retriedCorrect: 0 });
      expect(omar.body.points).toBeGreaterThan(20);
      expect(omar.body.points).toBeLessThan(sara.body.points);

      const dup = await submit(0, { ...perfect(0), wrongTries: 30 });
      expect(dup.body).toMatchObject({ alreadySubmitted: true, points: sara.body.points, totalPoints: sara.body.points });
      expect((await submit(0, perfect(1))).status).toBe(409); // wrong round
      expect((await submit(0, { round: 0 })).status).toBe(400); // malformed

      const board = (await challenge()).body;
      expect(board.leaderboard.map((e: { name: string; points: number }) => [e.name, e.points])).toEqual([["Suns", sara.body.points], ["Leaves", omar.body.points]]);
      expect(board.leaderboard[0]).toMatchObject({ finishedCurrentRound: false, roundsDone: 1 }); // Lina has not finished
      expect(board.leaderboard[1]).toMatchObject({ finishedCurrentRound: true });
      const omarView = (await request(base()).get(`/api/play/challenge/${session.id}`).set(kids[1])).body;
      expect(omarView.you).toMatchObject({ team: "Leaves", points: omar.body.points, rank: 2 });
    });

    it("a late submission is rejected once the round has ended and the 3 second grace is over", async () => {
      const ended = await act("endRound");
      expect(ended.body.status).toBe("BETWEEN");
      expect((await act("endRound")).body.status).toBe("BETWEEN"); // idempotent
      await new Promise((r) => setTimeout(r, 3300));
      const late = await submit(2, perfect(0)); // Lina, 3.3 s after the teacher stopped the round
      expect(late.status).toBe(409);
      expect(late.body.detail).toMatch(/Time is up/);
      expect((await submit(0, perfect(0))).body.alreadySubmitted).toBe(true); // a repeat of an accepted score is still fine
    });

    it("nextRound opens round 2, then finish shows the podium", async () => {
      expect((await act("reshuffleTeams")).status).toBe(200); // allowed between rounds
      expect((await request(base()).get(`/api/play/challenge/${session.id}`).set(kids[0])).body.you.team).toBeTruthy();
      const next = await act("nextRound");
      expect(next.body).toMatchObject({ status: "ROUND", currentRound: 1 });
      expect((await act("reshuffleTeams")).status).toBe(409); // never during a round
      expect((await request(base()).get(`/api/play/games/${lessonId}/FILL_BLANK?sessionId=${session.id}`).set(kids[0])).status).toBe(200);
      for (const kid of [0, 1, 2]) expect((await submit(kid, perfect(1))).status).toBe(200);
      expect((await act("nextRound")).status).toBe(409); // end the round first
      await act("endRound");
      expect((await act("nextRound")).status).toBe(409); // that was the last round

      const done = await act("finish");
      expect(done.body.status).toBe("FINISHED");
      const podium = (await challenge()).body;
      expect(podium.status).toBe("FINISHED");
      expect(podium.leaderboard).toHaveLength(2);
      expect(podium.leaderboard[0].points).toBeGreaterThanOrEqual(podium.leaderboard[1].points);
      expect(podium.leaderboard.reduce((n: number, e: { points: number }) => n + e.points, 0)).toBeGreaterThan(150); // three perfect round-2 scores alone are worth 150+
      const total = (await request(base()).get(`/api/play/challenge/${session.id}`).set(kids[2])).body;
      expect(total.status).toBe("FINISHED");
      expect(total.you.points).toBeGreaterThan(50);
      expect((await submit(0, perfect(1))).body.alreadySubmitted).toBe(true);
      expect((await act("start")).status).toBe(409);
      expect((await request(base()).get(`/api/sessions/${session.id}`).set(as(a))).body).toMatchObject({ type: "CHALLENGE", status: "ENDED" });
      // a challenge is not a quiz session: it never shows in the quiz results
      const results = (await request(base()).get(`/api/lessons/${lessonId}/results`).set(as(a))).body;
      expect(results.sessions.some((s: { id: string }) => s.id === session.id)).toBe(false);
    });

    it("an Explorer class is held to TEAMS even when the teacher asks for an individual ranking", async () => {
      const explorer = (await request(base()).post("/api/classes").set(as(a)).send({ name: "3A", grade: 3 })).body;
      const made = await request(base()).post("/api/lessons").set(as(a)).send({ classId: explorer.id, title: "Plants and light", prompt: "Teach grade 3 students how plants use light." });
      const ready = (await pollLesson(a, made.body.lessonId, (l) => ["READY", "FAILED", "PARTIAL"].includes(l.status))) as Record<string, any>;
      expect(ready.status).toBe("READY");
      const game = ready.resources.find((r: { kind: string }) => r.kind === "GAME");
      const shared = await request(base()).post(`/api/resources/${game.id}/share`).set(as(a)).send({ mode: "CHALLENGE", rounds: ["FILL_BLANK", "LETTERS"], challengeMode: "INDIVIDUAL", approveAnyway: true });
      expect(shared.status).toBe(201);
      expect((await request(base()).get(`/api/sessions/${shared.body.id}/challenge`).set(as(a))).body.mode).toBe("TEAMS");
    });
  });

  it("edits create versions and revert restores the AI original as a new version", async () => {
    const lesson = (await request(base()).get(`/api/lessons/${lessonId}`).set(as(a))).body;
    const cards = lesson.resources.find((r: { kind: string }) => r.kind === "CARDS");
    const edited = structuredClone(cards.content);
    edited.cards[0].front = "My edited card";
    const patched = await request(base()).patch(`/api/resources/${cards.id}`).set(as(a)).send({ content: edited });
    expect(patched.body).toMatchObject({ version: 2 });
    expect(patched.body.content.cards[0].front).toBe("My edited card");
    expect((await request(base()).patch(`/api/resources/${cards.id}`).set(as(a)).send({ content: { cards: [{}] } })).status).toBe(400);
    const reverted = await request(base()).post(`/api/resources/${cards.id}/revert`).set(as(a)).send({ version: 1 });
    expect(reverted.body.version).toBe(3);
    expect(reverted.body.content.cards[0].front).toBe(cards.content.cards[0].front);
  });

  it("Arabic: the same lesson read with x-helpo-locale ar falls back, then translates dynamically", async () => {
    const before = (await request(base()).get(`/api/lessons/${lessonId}`).set(as(a, "ar"))).body;
    expect(before).toMatchObject({ contentLocale: "en", translations: { en: "ready", ar: "missing" } });
    expect(before.resources[0].contentLocale).toBe("en"); // fallback language
    const started = await request(base()).post(`/api/lessons/${lessonId}/translate`).set(as(a)).send({ to: "ar" });
    expect(started.status).toBe(202);
    const done = (await pollLesson(a, lessonId, (l) => (l as { translations?: { ar: string } }).translations?.ar === "ready")) as Record<string, any>;
    const arLesson = (await request(base()).get(`/api/lessons/${lessonId}`).set(as(a, "ar"))).body;
    expect(done.translations).toEqual({ en: "ready", ar: "ready" });
    expect(arLesson.title).toMatch(/[؀-ۿ]/);
    expect(arLesson.resources.find((r: { kind: string }) => r.kind === "QUIZ").content.questions[0].prompt).toMatch(/[؀-ۿ]/);
    expect(arLesson.checks[0].message).toMatch(/[؀-ۿ]/);
    const enLesson = (await request(base()).get(`/api/lessons/${lessonId}`).set(as(a, "en"))).body;
    expect(enLesson.title).toMatch(/Photosynthesis/);
    const again = await request(base()).post(`/api/lessons/${lessonId}/translate`).set(as(a)).send({ to: "ar" });
    expect(again.status).toBe(202);
    expect((await request(base()).put("/api/me/locale").set(as(a)).send({ locale: "ar" })).body.locale).toBe("ar");
  });

  it("exports: PPTX, DOCX and PDF downloads; Arabic PDF is a clear 422", async () => {
    const lesson = (await request(base()).get(`/api/lessons/${lessonId}`).set(as(a))).body;
    const get = (kind: string) => lesson.resources.find((r: { kind: string }) => r.kind === kind).id;
    const pptx = await request(base()).get(`/api/resources/${get("SLIDES")}/export?format=pptx`).set(as(a)).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => cb(null, Buffer.concat(chunks)));
    });
    expect(pptx.status).toBe(200);
    expect(pptx.headers["content-disposition"]).toMatch(/attachment; filename="Nibras - .*\.pptx"/);
    expect((pptx.body as Buffer).subarray(0, 2).toString()).toBe("PK");
    expect((await request(base()).get(`/api/resources/${get("QUIZ")}/export?format=docx&key=false`).set(as(a))).status).toBe(200);
    expect((await request(base()).get(`/api/resources/${get("CARDS")}/export?format=pdf`).set(as(a))).headers["content-type"]).toBe("application/pdf");
    const arPdf = await request(base()).get(`/api/resources/${get("QUIZ")}/export?format=pdf`).set(as(a, "ar"));
    expect(arPdf.status).toBe(422);
    expect(arPdf.body.detail).toMatch(/DOCX/);
    expect((await request(base()).get(`/api/resources/${get("SLIDES")}/export?format=docx`).set(as(a))).status).toBe(400);
  });

  it("regenerating clears the approval; a double click starts one generation; cancel is accepted", async () => {
    const [x, y] = await Promise.all([
      request(base()).post(`/api/lessons/${lessonId}/generate`).set(as(a)).send({ quizCount: 8 }),
      request(base()).post(`/api/lessons/${lessonId}/generate`).set(as(a)).send({ quizCount: 8 }),
    ]);
    expect([x.status, y.status]).toEqual([202, 202]);
    const done = (await pollLesson(a, lessonId, (l) => l.status === "READY" || l.status === "PARTIAL" || l.status === "FAILED")) as Record<string, any>;
    if (done.status !== "READY") console.log("DIAG", JSON.stringify(done.resources.map((r: { kind: string; error: string | null; status: string }) => [r.kind, r.status, r.error])));
    expect({ status: done.status, errors: done.resources.map((r: { kind: string; error: string | null }) => [r.kind, r.error]) }).toMatchObject({ status: "READY" });
    expect(done.approvedAt).toBeNull();
    expect(done.resources.find((r: { kind: string }) => r.kind === "QUIZ").content.questions.length).toBe(8);
    expect(done.resources.every((r: { version: number }) => r.version === 1)).toBe(true);
    expect((await request(base()).post(`/api/lessons/${lessonId}/cancel`).set(as(a))).status).toBe(200);
  });

  it("a text file upload: magic bytes, extraction, language, then the cache by hash", async () => {
    const text = Buffer.from("Plants make their own food using sunlight, water and carbon dioxide. This process is called photosynthesis. Chlorophyll in the leaves captures light.");
    const created = await request(base()).post("/api/lessons").set(as(a)).field("classId", classId).field("autoGenerate", "false").attach("file", text, "notes.txt");
    expect(created.status).toBe(201);
    const analyzed = (await pollLesson(a, created.body.lessonId, (l) => l.status === "ANALYZED" || l.status === "FAILED")) as Record<string, any>;
    expect(analyzed).toMatchObject({ status: "ANALYZED", aiWritten: false, detectedLanguage: "en" });
    expect(analyzed.source).toMatchObject({ fileName: "notes.txt", type: "txt", detectedLocale: "en" });
    expect(analyzed.source.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(analyzed.resources).toHaveLength(0); // autoGenerate false

    const second = await request(base()).post("/api/lessons").set(as(a)).field("classId", classId).field("autoGenerate", "false").attach("file", text, "notes.txt");
    const cached = (await pollLesson(a, second.body.lessonId, (l) => l.status === "ANALYZED" || l.status === "FAILED")) as Record<string, any>;
    expect(cached.status).toBe("ANALYZED");

    const fake = await request(base()).post("/api/lessons").set(as(a)).field("classId", classId).attach("file", Buffer.from("not a pdf"), "report.pdf");
    expect(fake.status).toBe(400);
    expect((await request(base()).post("/api/lessons").set(as(a)).send({ classId })).status).toBe(400);
  });

  it("a prompt without a title gets a short clean title, then the blueprint's title", async () => {
    const res = await request(base()).post("/api/lessons").set(as(a)).send({ classId, prompt: "Lesson on: The water cycle for grade 6, 45 minutes, focus on vocabulary", autoGenerate: false });
    const first = (await request(base()).get(`/api/lessons/${res.body.lessonId}`).set(as(a))).body;
    expect(first.title.startsWith("Lesson on")).toBe(false);
    expect(first.title.length).toBeLessThanOrEqual(60);
    const done = (await pollLesson(a, res.body.lessonId, (l) => l.status === "ANALYZED")) as Record<string, any>;
    expect(done.title).toBe(done.blueprint.title.trim());
  });

  describe("a prompt-only lesson keeps the teacher's topic (production regression), with curriculum, sequential generation and chosen games", () => {
    const PROMPT = "Grade 11 Science, 45-minute lesson on cyber security measures. Key concepts: phishing, strong passwords, two-factor authentication, malware.";
    let cyberId: string;
    let session: { id: string; joinCode: string; games: { game: string; points: number }[] };

    it("the title, blueprint and kit are about cyber security, never plants or 'Grade 11 Science'", async () => {
      const res = await request(base()).post("/api/lessons").set(as(a)).send({ classId, prompt: PROMPT, curriculum: "AMERICAN" });
      expect(res.status).toBe(201);
      cyberId = res.body.lessonId;
      const first = (await request(base()).get(`/api/lessons/${cyberId}`).set(as(a))).body;
      expect(first).toMatchObject({ title: "Cyber security measures", curriculum: "AMERICAN", prompt: PROMPT, aiWritten: true });
      expect(first.title).not.toBe("Grade 11 Science");

      const ready = (await pollLesson(a, cyberId, (l) => ["READY", "PARTIAL", "FAILED"].includes(l.status))) as Record<string, any>;
      expect(ready.status).toBe("READY");
      expect(ready.blueprint.title).toMatch(/cyber security/i);
      expect(ready.title.toLowerCase()).toContain("cyber security");
      const everything = JSON.stringify([ready.blueprint, ready.resources.map((r: { content: unknown }) => r.content)]).toLowerCase();
      expect(everything).toContain("cyber security");
      expect(everything).toMatch(/phishing/);
      expect(everything).not.toMatch(/photosynth|chlorophyll|chemical reaction/);
      const game = ready.resources.find((r: { kind: string }) => r.kind === "GAME").content;
      expect(game.oddOneOut.length).toBeGreaterThanOrEqual(4);
      expect(game.oddOneOut[0].items).toHaveLength(4);
    });

    it("GET /lessons/:id/status is the light poll target: status, per-resource progress in generation order, translations, updatedAt", async () => {
      const res = await request(base()).get(`/api/lessons/${cyberId}/status`).set(as(a));
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ status: "READY", translations: { en: "ready", ar: "missing" } });
      expect(res.body.resources.map((r: { kind: string }) => r.kind)).toEqual(["SLIDES", "WORKSHEET", "QUIZ", "CARDS", "GAME"]);
      expect(res.body.resources.every((r: { status: string; progress: number; error: unknown }) => r.status === "READY" && r.progress === 100 && r.error === null)).toBe(true);
      expect(new Date(res.body.updatedAt).getTime()).toBeGreaterThan(0);
      expect(JSON.stringify(res.body)).not.toMatch(/content/);
      expect((await request(base()).get(`/api/lessons/${cyberId}/status`).set(as(b))).status).toBe(404);
      expect((await request(base()).get(`/api/lessons/${cyberId}/status`)).status).toBe(401);
    });

    it("an unknown curriculum is a 400 problem; the default is GENERAL", async () => {
      expect((await request(base()).post("/api/lessons").set(as(a)).send({ classId, prompt: PROMPT, curriculum: "MARTIAN" })).status).toBe(400);
      const plain = await request(base()).post("/api/lessons").set(as(a)).send({ classId, prompt: "Lesson on: fractions for grade 6", autoGenerate: false });
      expect((await request(base()).get(`/api/lessons/${plain.body.lessonId}`).set(as(a))).body.curriculum).toBe("GENERAL");
    });

    it("the teacher publishes only 2 games: 50 points each, students see only those two, and points follow wrong tries and hints", async () => {
      const lesson = (await request(base()).get(`/api/lessons/${cyberId}`).set(as(a))).body;
      const game = lesson.resources.find((r: { kind: string }) => r.kind === "GAME");
      const bad = await request(base()).post(`/api/resources/${game.id}/share`).set(as(a)).send({ mode: "GAME", games: ["SORT", "EQUATION", "NOT_A_GAME"], approveAnyway: true });
      expect(bad.status).toBe(400);
      const shared = await request(base()).post(`/api/resources/${game.id}/share`).set(as(a)).send({ mode: "GAME", games: ["SORT", "ODD_ONE_OUT"], approveAnyway: true });
      expect(shared.status).toBe(201);
      session = shared.body;
      expect(session.games).toEqual([{ game: "SORT", points: 50 }, { game: "ODD_ONE_OUT", points: 50 }]);
      expect((await request(base()).get(`/api/sessions/${session.id}`).set(as(a))).body.games).toEqual(session.games);

      const joined = await request(base()).post(`/api/play/code/${session.joinCode}/join`).send({ name: "Maya Points" });
      expect(joined.status).toBe(200);
      const student = { Cookie: ((joined.headers["set-cookie"] as unknown as string[])[0] as string).split(";")[0], "x-helpo-locale": "en" };

      const list = (await request(base()).get(`/api/play/games?sessionId=${session.id}`).set(student)).body as { game: string; points: number; lessonId: string }[];
      expect(list.map((g) => [g.game, g.points])).toEqual([["SORT", 50], ["ODD_ONE_OUT", 50]]);
      const everything = (await request(base()).get("/api/play/games").set(student)).body as { game: string }[];
      expect(everything.map((g) => g.game)).toEqual(expect.arrayContaining(["SORT", "ODD_ONE_OUT", "MATCH"]));
      const hub = (await request(base()).get("/api/play/practice").set(student)).body;
      expect(hub.open.find((o: { sessionId: string }) => o.sessionId === session.id)).toMatchObject({ type: "GAME", games: session.games });

      expect((await request(base()).get(`/api/play/games/${cyberId}/ODD_ONE_OUT?sessionId=${session.id}`).set(student)).body).toMatchObject({ game: "ODD_ONE_OUT", pointsWeight: 50 });
      expect((await request(base()).get(`/api/play/games/${cyberId}/MATCH?sessionId=${session.id}`).set(student)).status).toBe(404);
      expect((await request(base()).get(`/api/play/games?sessionId=nope`).set(student)).status).toBe(404);

      const round = (await request(base()).get(`/api/play/games/${cyberId}/ODD_ONE_OUT?sessionId=${session.id}`).set(student)).body.content.oddOneOut.length;
      const perfect = await request(base()).post("/api/play/games/result").set(student).send({ lessonId: cyberId, sessionId: session.id, game: "ODD_ONE_OUT", total: round, firstTryCorrect: round, retriedCorrect: 0 });
      expect(perfect.status).toBe(201);
      expect(perfect.body).toMatchObject({ stars: 3, points: 50 });
      const messy = await request(base()).post("/api/play/games/result").set(student).send({ lessonId: cyberId, sessionId: session.id, game: "ODD_ONE_OUT", total: round, firstTryCorrect: round, retriedCorrect: 0, wrongTries: 2, hintsUsed: 1 });
      expect(messy.body.points).toBe(50 - 2 - 5);
      expect(messy.body.xp).toBeLessThanOrEqual(perfect.body.xp); // XP keeps rewarding effort, points are separate
      const outside = await request(base()).post("/api/play/games/result").set(student).send({ lessonId: cyberId, sessionId: session.id, game: "MATCH", total: 7, firstTryCorrect: 7, retriedCorrect: 0 });
      expect(outside.status).toBe(400);
      const practice = await request(base()).post("/api/play/games/result").set(student).send({ lessonId: cyberId, game: "ODD_ONE_OUT", total: round, firstTryCorrect: round, retriedCorrect: 0, wrongTries: 3 });
      expect(practice.body.points).toBe(100 - 3); // practice has no session: the weight is 100
    });
  });

  it("the legacy /source alias returns 409 with the existing lesson id for a duplicate file", async () => {
    const text = Buffer.from("A brand new lesson text about the water cycle: evaporation, condensation and precipitation.");
    const one = await request(base()).post("/api/lessons").set(as(a)).field("classId", classId).field("autoGenerate", "false").attach("file", text, "water.txt");
    await pollLesson(a, one.body.lessonId, (l) => l.status === "ANALYZED");
    const two = (await request(base()).post("/api/lessons").set(as(a)).send({ classId, prompt: "An empty lesson for the duplicate test.", autoGenerate: false })).body;
    const dup = await request(base()).post(`/api/lessons/${two.lessonId}/source`).set(as(a)).attach("file", text, "water.txt");
    expect(dup.status).toBe(409);
    expect(dup.body).toMatchObject({ existingLessonId: one.body.lessonId });
  });

  it("the realtime token endpoint works for a teacher session and a student cookie", async () => {
    const t = await request(base()).get("/api/realtime/token").set(as(a));
    expect(t.status).toBe(200);
    expect(t.body.token).toMatch(/\./);
    expect((await request(base()).get("/api/realtime/token")).status).toBe(401);
  });

  describe("pre-configured demo access, admin and observability", () => {
    const post = (path: string, body: object) => request(base()).post(path).set("Origin", ORIGIN()).send(body);

    it("lists three accounts with EN/AR labels and never reveals the password", async () => {
      const res = await request(base()).get("/api/demo/accounts");
      expect(res.status).toBe(200);
      expect(res.body.map((a: { key: string; email: string | null; next: string }) => [a.key, a.email, a.next.split("/").slice(0, 3).join("/")])).toEqual([
        ["teacher", "demo@helpo.test", "/app"],
        ["student", null, "/play"],
        ["admin", "admin@helpo.test", "/admin"],
      ]);
      expect(JSON.stringify(res.body)).not.toContain("e2e-demo-password");
    });

    it("teacher: one click signs in server-side and the cookie is a normal session", async () => {
      const res = await post("/api/demo/login", { account: "teacher" });
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ account: "teacher", next: "/app" });
      const cookie = (res.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ");
      const me = await request(base()).get("/api/me").set({ Cookie: cookie });
      expect(me.body).toMatchObject({ email: "demo@helpo.test", role: "TEACHER" });
      const dash = await request(base()).get("/api/dashboard").set({ Cookie: cookie });
      expect(dash.body.classQuest).toMatchObject({ className: "6B", earnedXp: 380 });
      expect((await request(base()).get("/api/admin/overview").set({ Cookie: cookie })).status).toBe(404); // another role: 404
    });

    it("admin: signs in with role ADMIN and reads the platform overview", async () => {
      const res = await post("/api/demo/login", { account: "admin" });
      const cookie = (res.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ");
      expect((await request(base()).get("/api/me").set({ Cookie: cookie })).body).toMatchObject({ email: "admin@helpo.test", role: "ADMIN", name: "Nibras Admin" });
      const o = await request(base()).get("/api/admin/overview").set({ Cookie: cookie });
      expect(o.status).toBe(200);
      expect(o.body.totals.schools).toBeGreaterThanOrEqual(1);
      expect(o.body.totals.lessons).toBeGreaterThanOrEqual(4);
      expect(o.body.runtime).toMatchObject({ aiMode: "demo", demoLogin: true, queueDriver: "inline", realtime: "poll" });
      expect(o.body.ai.byModel.some((m: { model: string }) => m.model === "demo")).toBe(true);
      expect(o.body.recentLessons.length).toBeGreaterThan(0);
      expect((await request(base()).get("/api/admin/overview")).status).toBe(401);
    });

    it("the seeded password works through the normal sign-in too, and a wrong one does not", async () => {
      const ok = await post("/api/auth/sign-in/email", { email: "demo@helpo.test", password: "e2e-demo-password-1" });
      expect(ok.status).toBe(200);
      expect((await post("/api/auth/sign-in/email", { email: "demo@helpo.test", password: "wrong-password" })).status).not.toBe(200);
    });

    it("student: Layla A. gets the signed cookie and lands on the practice hub; the open quiz is still one tap away", async () => {
      const res = await post("/api/demo/login", { account: "student" });
      expect(res.body.next).toBe("/play");
      const cookie = (res.headers["set-cookie"] as unknown as string[]).find((c) => c.startsWith("helpo_student=")) as string;
      expect(cookie).toMatch(/HttpOnly/i);
      const student = { Cookie: cookie.split(";")[0] };
      const home = await request(base()).get("/api/play/me").set(student);
      expect(home.body).toMatchObject({ displayName: "Layla A.", className: "6B", xp: 1240, level: 3 });
      const hub = await request(base()).get("/api/play/practice").set(student);
      const open = hub.body.open.find((o: { joinCode: string }) => o.joinCode === "303030");
      expect(open).toMatchObject({ type: "ASSIGNMENT" });
      const qs = await request(base()).get(`/api/play/sessions/${open.sessionId}/questions`).set(student);
      expect(qs.body.joinCode).toBe("303030");
      expect(qs.body.questions.length).toBeGreaterThanOrEqual(5);
    });

    it("practice mode: the demo student lists lessons, gets a quiz without answers, submits and reads the review, all without a session", async () => {
      const res = await post("/api/demo/login", { account: "student" });
      const cookie = (res.headers["set-cookie"] as unknown as string[]).find((c) => c.startsWith("helpo_student=")) as string;
      const student = { Cookie: cookie.split(";")[0] };
      expect((await request(base()).get("/api/play/practice")).status).toBe(401); // student cookie required

      const hub = await request(base()).get("/api/play/practice").set(student);
      expect(hub.status).toBe(200);
      expect(hub.body.className).toBe("6B");
      expect(hub.body.open.some((o: { type: string; joinCode: string }) => o.type === "LIVE_QUIZ" && o.joinCode === "202020")).toBe(true);
      const lesson = hub.body.lessons.find((l: { quizQuestions: number }) => l.quizQuestions > 0);
      expect(lesson).toBeDefined();
      expect(Array.isArray(lesson.games)).toBe(true);

      const quiz = await request(base()).get(`/api/play/practice/${lesson.lessonId}/quiz`).set(student);
      expect(quiz.status).toBe(200);
      expect(quiz.body.questions).toHaveLength(lesson.quizQuestions);
      expect(JSON.stringify(quiz.body)).not.toMatch(/"correct"|acceptedAnswers|explanation/);
      expect((await request(base()).get("/api/play/practice/not-a-lesson/quiz").set(student)).status).toBe(404);

      const xpBefore = (await request(base()).get("/api/play/me").set(student)).body.xp;
      const answers = quiz.body.questions.map((q: { id: string; type: string; options: string[] | null; pairs: { left: string }[] | null }) =>
        q.type === "short" ? { questionId: q.id, text: "I do not know" } : q.type === "matching" ? { questionId: q.id, pairs: (q.pairs ?? []).map((p) => ({ left: p.left, right: "?" })) } : { questionId: q.id, optionIndex: 0 },
      );
      const done = await request(base()).post(`/api/play/practice/${lesson.lessonId}/quiz`).set(student).send({ answers, durationSec: 30 });
      expect(done.status).toBe(200);
      expect(done.body).toMatchObject({ total: lesson.quizQuestions });
      expect(done.body.review).toHaveLength(lesson.quizQuestions);
      for (const r of done.body.review) expect(r).toEqual({ questionId: expect.any(String), correct: expect.any(Boolean), explanation: expect.any(String), correctAnswer: expect.any(String) });
      expect(done.body.xp).toBeGreaterThan(0);
      expect(done.body.xp).toBeLessThanOrEqual(20);
      expect((await request(base()).get("/api/play/me").set(student)).body.xp).toBe(xpBefore + done.body.xp);
      // a repeat the same day stays under the 20 XP daily cap for that lesson
      const again = await request(base()).post(`/api/play/practice/${lesson.lessonId}/quiz`).set(student).send({ answers, durationSec: 30 });
      expect(done.body.xp + again.body.xp).toBeLessThanOrEqual(20);
    });

    it("the fixed activities are open: a live quiz lobby (202020) and a self-paced assignment (303030)", async () => {
      const live = await request(base()).get("/api/join/code/202020");
      expect(live.body.live).toMatchObject({ type: "LIVE_QUIZ", joinCode: "202020" });
      const self = await request(base()).get("/api/join/code/303030");
      expect(self.body.live).toMatchObject({ type: "ASSIGNMENT", joinCode: "303030" });
      expect(self.body.className).toBe("6B");
    });

    it("every response carries x-request-id: a valid incoming uuid is kept, anything else is replaced; errors echo it", async () => {
      const uuid = "0b8f6f5e-2c1d-4a53-9a1e-7b8d3f2a1c44";
      const kept = await request(base()).get("/api/health").set("x-request-id", uuid);
      expect(kept.headers["x-request-id"]).toBe(uuid);
      const replaced = await request(base()).get("/api/health").set("x-request-id", "evil\\\"id");
      expect(replaced.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
      const err = await request(base()).get("/api/dashboard").set("x-request-id", uuid);
      expect(err.status).toBe(401);
      expect(err.body.requestId).toBe(uuid);
    });
  });
});

