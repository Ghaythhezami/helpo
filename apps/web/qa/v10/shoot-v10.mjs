// v10 QA: mocks the API, opens the new games, Solo Arena, the Live Challenge (projector + student) and the Share options at
// 360 / 390 / 1024 / 1280 / 1440 in EN and AR, saves screenshots to qa/v10/ and checks the no-page-scroll rule.
// Usage: BASE=http://localhost:3000 node qa/v10/shoot-v10.mjs [name-filter]
import { createRequire } from "node:module";
import fs from "node:fs";
const require = createRequire("C:/Users/A/AppData/Roaming/npm/node_modules/@playwright/mcp/");
const { chromium } = require("playwright");

const BASE = process.env.BASE || "http://localhost:3000";
const OUT = new URL("./", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
fs.mkdirSync(OUT, { recursive: true });
const now = () => new Date().toISOString();
const band = process.env.BAND || "NAVIGATOR";

const pairs = [["Roots", "Take in water"], ["Leaf", "Makes food"], ["Stem", "Carries water"], ["Flower", "Makes seeds"], ["Seed", "Grows a new plant"], ["Sun", "Gives energy"]].map(([left, right]) => ({ left, right }));
const game = {
  type: "matching", title: "Plant parts", instructions: "Match each part.", timeLimitSec: 90, pairs, gridSize: 12,
  sortBaskets: { yes: "Plants need", no: "Plants don't need" },
  sortItems: [["Sunlight", true], ["Water", true], ["Carbon dioxide", true], ["Candy", false], ["Plastic", false]].map(([label, belongsInYes]) => ({ label, belongsInYes })),
  equationTiles: ["carbon dioxide", "+", "water", "->", "glucose", "+", "oxygen"],
  statements: [["Plants make their own food.", true], ["Roots make seeds.", false], ["Leaves catch light.", true], ["Plants eat soil.", false], ["Water goes up the stem.", true]].map(([text, isTrue]) => ({ text, isTrue, explanation: "See the lesson." })),
  oddOneOut: [{ items: ["Roots", "Stem", "Leaf", "Candy"], oddIndex: 3, explanation: "Candy is not a plant part." }, { items: ["Water", "Sunlight", "Plastic", "Air"], oddIndex: 2, explanation: "Plants do not need plastic." }, { items: ["Flower", "Seed", "Fruit", "Rock"], oddIndex: 3, explanation: "Not a plant part." }, { items: ["Sun", "Rain", "Soil", "Phone"], oddIndex: 3, explanation: "Not needed." }],
  fillBlanks: [["Plants make food using ___ and water.", "sunlight", ["sunlight", "candy", "plastic", "sand"]], ["The ___ takes in water.", "root", ["root", "flower", "seed", "leaf"]], ["Leaves hold green ___.", "chlorophyll", ["chlorophyll", "sand", "salt", "milk"]], ["Plants give out ___.", "oxygen", ["oxygen", "smoke", "sound", "ice"]]].map(([sentence, answer, options]) => ({ sentence, answer, options })),
  sentenceBuilds: [{ words: ["Plants", "make", "their", "own", "food"], distractors: ["eat"] }, { words: ["Roots", "take", "in", "water"], distractors: ["sing"] }, { words: ["Leaves", "catch", "sunlight"], distractors: ["rocks"] }],
  story: [{ text: "Mia planted a seed. She gave it water and put it by the window.", question: "What did Mia give the seed?", options: ["Water", "Candy", "Paint"], answerIndex: 0 }, { text: "Days later a small green shoot came up.", question: null, options: null, answerIndex: null }, { text: "The leaves turned toward the sun to catch light.", question: "What do leaves catch?", options: ["Light", "Boots", "Songs"], answerIndex: 0 }, { text: "Now Mia knows plants make their own food.", question: null, options: null, answerIndex: null }],
  spellWords: [["root", "It takes in water"], ["leaf", "It makes the food"], ["stem", "It carries water up"], ["seed", "A new plant starts here"]].map(([word, hint]) => ({ word, hint })),
  quiz: Array.from({ length: 5 }, (_, i) => ({ id: `Q${i + 1}`, type: "mcq", prompt: `Which part catches light? (${i + 1})`, options: ["Leaf", "Root", "Stem", "Seed"], timeLimitSec: 30 })),
};
const quizQ = Array.from({ length: 5 }, (_, i) => ({ id: `Q${i + 1}`, type: "mcq", prompt: `Which part catches light? (${i + 1})`, options: [{ text: "Leaf", correct: true }, { text: "Root", correct: false }, { text: "Stem", correct: false }, { text: "Seed", correct: false }], acceptedAnswers: null, pairs: null, explanation: "Leaves hold chlorophyll.", concept: "c", objectiveCode: "O1", difficulty: "easy", timeLimitSec: 30 }));
const res = (kind, content) => ({ id: `r-${kind}`, kind, status: "READY", error: null, content, contentLocale: "en", translations: { en: "ready", ar: "ready" }, updatedAt: now(), version: 1, progress: 100, promptVersion: "v1", model: "m", tokensIn: 1, tokensOut: 1 });
const lesson = { id: "l1", classId: "c1", className: "6B", title: "Photosynthesis: how plants make food", unitTitle: null, lessonNumber: 4, status: "READY", openChecks: 0, createdAt: now(), averageScore: 0.74, durationMin: 45, language: "English", standard: null, objectives: [], sourceFileName: null, sourceChars: 9000, band, grade: band === "EXPLORER" ? 3 : 6, resources: [res("QUIZ", { questions: quizQ }), res("GAME", game)], checks: [], trace: { traced: 1, total: 1 }, generation: { startedAt: now(), finishedAt: now(), seconds: 38 }, blueprint: null, prompt: null, aiWritten: false, detectedLanguage: "en", tokenCount: 1200, approvedAt: null, quota: { used: 3, limit: 100, plan: "FREE", dailyUsed: 1, dailyLimit: 5 }, source: null, contentLocale: "en", translations: { en: "ready", ar: "ready" } };
const entry = (id, name, points, extra = {}) => ({ id, name, emoji: null, points, roundsDone: 1, finishedCurrentRound: false, lastTimeSec: null, ...extra });
const teams = [entry("t1", "Suns", 320, { emoji: "☀️", finishedCurrentRound: true }), entry("t2", "Leaves", 280, { emoji: "🍃" }), entry("t3", "Blooms", 240, { emoji: "🌸", finishedCurrentRound: true }), entry("t4", "Spores", 120, { emoji: "🍄" })];
const people = ["Sara A.", "Omar K.", "Mia L.", "Ali B.", "Noor H.", "Yusuf T."].map((n, i) => entry(`p${i}`, n, 400 - i * 55, { finishedCurrentRound: i % 2 === 0 }));
const rounds = [{ game: "SORT", points: 34 }, { game: "FILL_BLANK", points: 33 }, { game: "QUIZ_BLOOM", points: 33 }];
const challenge = (status, mode, round = 0, you = true) => ({
  sessionId: "ch1", lessonId: "l1", lessonTitle: "Photosynthesis: how plants make food", joinCode: "482913", mode, status, rounds,
  currentRound: status === "LOBBY" ? -1 : round, roundEndsAt: status === "ROUND" ? new Date(Date.now() + 71_000).toISOString() : null, serverNow: now(), roundSeconds: 120,
  joined: status === "LOBBY" ? 9 : 22, leaderboard: mode === "TEAMS" ? teams : people, duels: mode === "DUEL" ? [{ a: people[0], b: people[1] }, { a: people[2], b: people[3] }] : null,
  you: you ? { participantId: "p1", team: mode === "TEAMS" ? "t2" : null, points: 345, rank: 2, opponent: mode === "DUEL" ? "Sara A." : null } : null,
});
const sessionView = { id: "ch1", link: BASE + "/join?code=482913", qrSvg: "", isOpen: true, expiresAt: null, leaderboard: "TEAMS", lessonId: "l1", type: "CHALLENGE", game: "SORT", games: [], status: "LIVE", joinCode: "482913", namesHidden: true, currentQuestion: 0, questionCount: 0, revealed: false, joined: 9, classSize: 24, answeredCurrent: 0, notAnswered: [], question: null, distribution: null };

function mock(page, state) {
  return page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const p = url.pathname.replace("/api", "");
    const method = route.request().method();
    const json = (body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (p === "/me") return json({ id: "u1", name: "Alex Green", email: "a@b.c", school: { id: "s", name: "Riverside", slug: "riverside" }, locale: "en", role: "TEACHER" });
    if (p === "/classes") return json([{ id: "c1", name: "6B", grade: 6, subject: "Science", band, studentCount: 24 }]);
    if (p === "/lessons" && method === "GET") return json([{ id: "l1", classId: "c1", className: "6B", title: "Photosynthesis", unitTitle: null, lessonNumber: 1, status: "READY", openChecks: 0, createdAt: now(), averageScore: null }]);
    if (p === "/lessons/l1") return json(lesson);
    if (p === "/sessions/ch1/challenge") return json(state.view);
    if (p === "/sessions/ch1") return json(sessionView);
    if (p.startsWith("/resources/") && p.endsWith("/share")) return json(sessionView);
    if (p === "/play/challenge/ch1") return json(state.view);
    if (p === "/play/challenge/ch1/round") return json({ round: 0, points: 40, secondsLeft: 40, alreadySubmitted: false, totalPoints: 40 });
    if (p === "/play/me") return json({ displayName: "Sara A.", className: "6B", band, xp: 340, level: 7, levelTitle: "Plant Scout", xpIntoLevel: 340, xpForNextLevel: 500, streak: { days: 4, saversLeft: 1, message: "" }, quests: [], badges: [], classGoal: { goalXp: 500, earnedXp: 380 }, live: null, journey: [], avatar: { items: [], background: "lavender", unlocked: [] }, settings: { pointsEnabled: true, teamsEnabled: false, soundsEnabled: false, celebrationsEnabled: true, weeklyGoalXp: 500 }, locale: "en" });
    if (p === "/play/practice") return json({ className: "6B", open: [{ sessionId: "ch1", type: "CHALLENGE", joinCode: "482913", lessonTitle: "Photosynthesis: how plants make food" }], lessons: [{ lessonId: "l1", title: "Photosynthesis: how plants make food", number: 1, quizQuestions: 5, games: ["SORT", "EQUATION", "ODD_ONE_OUT", "FILL_BLANK", "SENTENCE_BUILDER", "STORY_TRAIL", "QUIZ_BLOOM", "MATCH", "TRUE_FALSE", "RUSH", "REVEAL", "LETTERS", "LISTEN", "MEMORY"], bestStars: 2 }] });
    if (p === "/play/practice/l1/quiz" && method === "GET") return json({ lessonId: "l1", lessonTitle: "Photosynthesis", questions: quizQ.map((q) => ({ id: q.id, type: q.type, prompt: q.prompt, options: q.options.map((o) => o.text), pairs: null, timeLimitSec: 30 })) });
    if (p === "/play/practice/l1/quiz" && method === "POST") return json({ score: 0.8, correct: 4, total: 5, xp: 12, review: quizQ.map((q, i) => ({ questionId: q.id, correct: i !== 1, explanation: q.explanation, correctAnswer: "Leaf" })) });
    if (p.startsWith("/play/games/l1/")) return json({ lessonId: "l1", lessonTitle: "Photosynthesis", game: p.split("/").pop(), content: game, bestStars: 0 });
    return json({}, 404);
  });
}

const SIZES = [{ name: "360", w: 360, h: 740 }, { name: "390", w: 390, h: 844 }, { name: "1024", w: 1024, h: 768 }, { name: "1280", w: 1280, h: 720 }, { name: "1440", w: 1440, h: 900 }];
const log = [];
const browser = await chromium.launch({ executablePath: "C:/Users/A/AppData/Local/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-win64/chrome-headless-shell.exe" });

async function scan(page, label) {
  const r = await page.evaluate(() => { const e = document.scrollingElement; return { sh: e.scrollHeight, ih: innerHeight, sw: e.scrollWidth, iw: innerWidth }; });
  log.push(`${r.sh <= r.ih + 1 && r.sw <= r.iw + 1 ? "PASS" : "FAIL"} ${label}: scrollHeight ${r.sh}/${r.ih} scrollWidth ${r.sw}/${r.iw}`);
}

const go = (path) => async (p) => { await p.goto(`${BASE}${path}`); await p.waitForTimeout(900); };
const screens = {};
for (const k of ["FILL_BLANK", "SENTENCE_BUILDER", "STORY_TRAIL", "LETTERS", "LISTEN", "REVEAL", "RUSH", "QUIZ_BLOOM"]) screens[`game-${k.toLowerCase()}`] = go(`/play/games/l1/${k}`);
screens["arena-solo-intro"] = go("/play/arena/l1");
screens["arena-solo-play"] = async (p) => { await p.goto(`${BASE}/play/arena/l1`); await p.getByRole("button", { name: /Start|ابدأ/ }).click(); await p.waitForTimeout(700); };
screens["hub"] = go("/play");
screens["student-lobby"] = go("/play/challenge/ch1");
screens["student-round"] = go("/play/challenge/ch1");
screens["student-between"] = go("/play/challenge/ch1");
screens["student-final"] = go("/play/challenge/ch1");
screens["projector-lobby"] = go("/app/challenge/ch1");
screens["projector-round"] = go("/app/challenge/ch1");
screens["projector-between"] = go("/app/challenge/ch1");
screens["projector-final"] = go("/app/challenge/ch1");
screens["share-challenge"] = async (p) => {
  await p.goto(`${BASE}/app/lessons/l1`);
  await p.waitForSelector(".ws-head", { timeout: 20000 });
  const mobile = (p.viewportSize()?.width ?? 1000) <= 900;
  if (mobile) await p.locator(".ws-bar .tool.mob.primary").click({ force: true });
  else await p.locator(".ws-actions .btn:not(.sec)").click();
  await p.getByRole("button", { name: /Live challenge|تحدٍّ مباشر/ }).click();
  await p.waitForTimeout(500);
};
const VIEW = {
  "student-lobby": () => challenge("LOBBY", "TEAMS"),
  "student-round": () => challenge("ROUND", "TEAMS"),
  "student-between": () => challenge("BETWEEN", "INDIVIDUAL"),
  "student-final": () => challenge("FINISHED", "TEAMS", 2),
  "projector-lobby": () => challenge("LOBBY", "TEAMS", 0, false),
  "projector-round": () => challenge("ROUND", "INDIVIDUAL", 1, false),
  "projector-between": () => challenge("BETWEEN", "TEAMS", 1, false),
  "projector-final": () => challenge("FINISHED", "TEAMS", 2, false),
};
// the student round starts mid-way so the 3-2-1 intro is skipped (it only shows in the first seconds)
const only = process.argv[2];
for (const [name, fn] of Object.entries(screens)) {
  if (only && !name.includes(only)) continue;
  for (const lang of ["en", "ar"]) for (const size of SIZES) {
    const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, hasTouch: size.w < 500 });
    await ctx.addCookies([{ name: "helpo_locale", value: lang, url: BASE }, { name: "better-auth.session_token", value: "x", url: BASE }]);
    await ctx.addInitScript(() => { document.addEventListener("DOMContentLoaded", () => { const st = document.createElement("style"); st.textContent = "nextjs-portal{display:none!important}"; document.head.appendChild(st); }); });
    const page = await ctx.newPage();
    const state = { view: VIEW[name]?.() };
    if (name === "student-round" && state.view) state.view.roundEndsAt = new Date(Date.now() + 71_000).toISOString();
    await mock(page, state);
    page.on("pageerror", (e) => log.push(`PAGEERROR ${name} ${lang} ${size.name}: ${e.message.slice(0, 120)}`));
    try {
      await fn(page);
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${OUT}${name}-${lang}-${size.name}.png` });
      await scan(page, `${name} ${lang} ${size.name}`);
    } catch (e) {
      log.push(`ERROR ${name} ${lang} ${size.name}: ${String(e.message).slice(0, 160)}`);
    }
    await ctx.close();
  }
}
await browser.close();
fs.writeFileSync(`${OUT}scroll-check.txt`, log.join("\n") + "\n");
console.log(log.join("\n"));
