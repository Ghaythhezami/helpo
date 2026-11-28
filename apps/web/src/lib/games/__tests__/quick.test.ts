import type { BloomQuestion } from "@/components/student/game-bits";
import { bloomAnswers, bloomCorrectCount, bloomMode, bloomReducer, bloomResult, initBloom, type BloomState } from "../bloom";
import { cleanPairs, hasArabic, initListen, listenLang, listenReducer, listenResult, optionCount, pickWithDistractors, type ListenState } from "../listen";
import { buildClues, earlyStars, initReveal, maskLongest, revealOptionCount, revealReducer, revealResult, tilesUncovered, uncoveredTiles, type RevealState } from "../reveal";
import { initRush, rushReducer, rushResult, rushSeconds, type RushState } from "../rush";

const pairs = [
  { left: "Roots", right: "Take in water from the soil" },
  { left: "Leaf", right: "Makes food using sunlight" },
  { left: "Stem", right: "Carries water up the plant" },
  { left: "Flower", right: "Makes seeds for new plants" },
  { left: "Seed", right: "Grows into a new plant" },
  { left: "Sun", right: "Gives energy" },
];

const listenWrong = (s: ListenState) => s.rounds[s.round].options.findIndex((_, i) => i !== s.rounds[s.round].answer && !s.tapped.includes(i) && !s.removed.includes(i));
const revealWrong = (s: RevealState) => s.rounds[s.round].options.findIndex((_, i) => i !== s.rounds[s.round].answer && !s.tapped.includes(i) && !s.removed.includes(i));

describe("shared helpers", () => {
  it("detects Arabic script and picks the speech language", () => {
    expect(hasArabic("جذر")).toBe(true);
    expect(hasArabic("Roots")).toBe(false);
    expect(listenLang("الجذور")).toBe("ar-SA");
    expect(listenLang("Roots")).toBe("en-US");
    expect(listenLang("CO2 غاز")).toBe("ar-SA");
  });

  it("option counts per level, clean pairs and distractor picking", () => {
    expect([optionCount("explorer"), optionCount("navigator"), optionCount("studio")]).toEqual([3, 4, 5]);
    expect([revealOptionCount("explorer"), revealOptionCount("navigator"), revealOptionCount("studio")]).toEqual([3, 4, 5]);
    expect(cleanPairs(undefined)).toEqual([]);
    expect(cleanPairs([{ left: " a ", right: "b" }, { left: "", right: "x" }, { left: "y", right: "  " }])).toEqual([{ left: "a", right: "b" }]);
    const picked = pickWithDistractors("a", ["a", "b", "b", "c", "d", "e"], 4, "s");
    expect(picked.options).toHaveLength(4);
    expect(new Set(picked.options).size).toBe(4);
    expect(picked.options[picked.answer]).toBe("a");
    expect(pickWithDistractors("a", ["a"], 4, "s")).toEqual({ options: ["a"], answer: 0 });
  });
});

describe("listen reducer", () => {
  it("needs two distinct meanings and builds options by level", () => {
    expect(initListen(undefined).finished).toBe(true);
    expect(initListen([{ left: "a", right: "x" }]).finished).toBe(true);
    expect(initListen([{ left: "a", right: "x" }, { left: "b", right: "x" }]).finished).toBe(true);
    expect(initListen(pairs, "s", "explorer").rounds[0].options).toHaveLength(3);
    expect(initListen(pairs, "s", "navigator").rounds[0].options).toHaveLength(4);
    expect(initListen(pairs, "s", "studio").rounds[0].options).toHaveLength(5);
    const s = initListen(pairs, "s");
    expect(s.rounds).toHaveLength(6);
    for (const r of s.rounds) expect(r.owners[r.answer]).toBe(r.word);
    expect(initListen(pairs, "s")).toEqual(s);
  });

  it("plays through: wrong then right (retry), a hint, a reveal after two misses, combos and the result", () => {
    let s = initListen(pairs, "s");
    // round 1: first try
    s = listenReducer(s, { type: "pick", index: s.rounds[0].answer });
    expect(s.message).toMatchObject({ kind: "found", retry: false });
    expect(s.combo).toBe(1);
    s = listenReducer(s, { type: "pick", index: 0 });
    expect(s.firstTry).toBe(1);
    s = listenReducer(s, { type: "next" });
    // round 2: wrong then hint then right (retried)
    const w = listenWrong(s);
    s = listenReducer(s, { type: "pick", index: w });
    expect(s.message).toMatchObject({ kind: "not-this" });
    expect(s.combo).toBe(0);
    expect(listenReducer(s, { type: "pick", index: w })).toBe(s);
    s = listenReducer(s, { type: "hint" });
    expect(s.hintsUsed).toBe(1);
    expect(s.removed).toHaveLength(1);
    expect(listenReducer(s, { type: "pick", index: s.removed[0] })).toBe(s);
    s = listenReducer(s, { type: "pick", index: s.rounds[1].answer });
    expect(s.retried).toBe(1);
    expect(s.message).toMatchObject({ kind: "found", retry: true });
    expect(listenReducer(s, { type: "pick", index: 0 })).toBe(s);
    expect(listenReducer(s, { type: "hint" })).toBe(s);
    s = listenReducer(s, { type: "next" });
    // round 3: two misses reveal the answer
    s = listenReducer(s, { type: "pick", index: listenWrong(s) });
    s = listenReducer(s, { type: "pick", index: listenWrong(s) });
    expect(s.message.kind).toBe("revealed");
    expect(s.roundDone).toBe(true);
    s = listenReducer(s, { type: "next" });
    // rounds 4 and 5: no distractor left to hint away once the hints run out
    s = listenReducer(s, { type: "hint" });
    s = listenReducer(s, { type: "hint" });
    s = listenReducer(s, { type: "hint" });
    expect(listenReducer(s, { type: "hint" })).toBe(s);
    expect(s.hintsUsed).toBe(4);
    s = listenReducer(s, { type: "pick", index: s.rounds[3].answer });
    s = listenReducer(s, { type: "next" });
    s = listenReducer(s, { type: "pick", index: s.rounds[4].answer });
    expect(listenReducer(s, { type: "pick", index: -1 })).toBe(s);
    s = listenReducer(s, { type: "next" });
    // last round: a correct pick finishes
    expect(listenReducer(s, { type: "next" })).toBe(s);
    expect(listenReducer(s, { type: "pick", index: 99 })).toBe(s);
    s = listenReducer(s, { type: "pick", index: s.rounds[5].answer });
    expect(s.finished).toBe(true);
    expect(s.message.kind).toBe("found");
    expect(listenReducer(s, { type: "next" })).toBe(s);
    expect(s.bestCombo).toBeGreaterThanOrEqual(1);
    expect(listenResult(s)).toEqual({ total: 6, firstTryCorrect: 4, retriedCorrect: 1, wrongTries: 3, hintsUsed: 4 });
  });

  it("a reveal on the last round finishes the game", () => {
    let s = initListen(pairs.slice(0, 2), "s");
    s = listenReducer(s, { type: "pick", index: s.rounds[0].answer });
    s = listenReducer(s, { type: "next" });
    s = listenReducer(s, { type: "pick", index: listenWrong(s) });
    expect(s.finished).toBe(false);
    expect(listenReducer(s, { type: "next" })).toBe(s);
    expect(listenReducer(s, { type: "pick", index: listenWrong(s) })).toBe(s); // only 2 options: the wrong one is tapped
    s = listenReducer(s, { type: "pick", index: s.rounds[1].answer });
    expect(s.finished).toBe(true);
    expect(listenResult(s).retriedCorrect).toBe(1);
  });
});

describe("reveal clues and reducer", () => {
  it("masks the longest words and builds 3 to 4 progressive clues", () => {
    expect(maskLongest(["a", "big", "elephant"], 1)).toBe("a big ••••••");
    expect(maskLongest(["aa", "bb"], 1)).toBe("aa ••");
    const clues = buildClues("Roots", "Take in water from the soil");
    expect(clues).toHaveLength(4);
    expect(clues[0]).toEqual({ kind: "shape", letter: "R", length: 5 });
    expect(clues[1]).toMatchObject({ kind: "text", full: false });
    expect((clues[1] as { text: string }).text).toContain("•");
    expect(clues[3]).toEqual({ kind: "text", text: "Take in water from the soil", full: true });
    // masked words shrink from clue to clue
    const dots = (c: unknown) => ((c as { text: string }).text.match(/•+/g) ?? []).length;
    expect(dots(clues[1])).toBeGreaterThan(dots(clues[2]));
    expect(buildClues("Sun", "Gives energy")).toHaveLength(3);
    expect(buildClues("Sun", "Energy")).toHaveLength(2);
    expect(buildClues("", "")).toEqual([{ kind: "shape", letter: "", length: 0 }, { kind: "text", text: "", full: true }]);
    expect(buildClues("الجذور", "تمتص الماء من التربة")[0]).toMatchObject({ letter: "ا", length: 6 });
  });

  it("builds rounds with options by level and stars by clue count", () => {
    expect(initReveal(undefined).finished).toBe(true);
    expect(initReveal([{ left: "a", right: "x" }]).finished).toBe(true);
    expect(initReveal(pairs, "s", "explorer").rounds[0].options).toHaveLength(3);
    expect(initReveal(pairs, "s", "studio").rounds[0].options).toHaveLength(5);
    const s = initReveal(pairs, "s");
    expect(s.rounds).toHaveLength(6);
    expect(s.rounds[0].options[s.rounds[0].answer]).toBe(s.rounds[0].term);
    expect([earlyStars(1), earlyStars(2), earlyStars(3), earlyStars(4)]).toEqual([2, 1, 0, 0]);
  });

  it("plays: clues, a wrong guess adds a clue, a hint adds an extra clue, early bonus and result", () => {
    let s = initReveal(pairs, "s");
    expect(s.shown).toBe(1);
    s = revealReducer(s, { type: "clue" });
    expect(s.shown).toBe(2);
    expect(s.message.kind).toBe("clue");
    // first-try on clue 2: one bonus star
    s = revealReducer(s, { type: "pick", index: s.rounds[0].answer });
    expect(s.stars).toBe(1);
    expect(s.message).toMatchObject({ kind: "found", early: true, retry: false });
    expect(revealReducer(s, { type: "clue" })).toBe(s);
    expect(revealReducer(s, { type: "hint" })).toBe(s);
    expect(revealReducer(s, { type: "pick", index: 0 })).toBe(s);
    s = revealReducer(s, { type: "next" });
    expect(s.shown).toBe(1);
    // wrong guess: costs a try and reveals the next clue
    s = revealReducer(s, { type: "pick", index: revealWrong(s) });
    expect(s.wrongTries).toBe(1);
    expect(s.shown).toBe(2);
    expect(s.message).toMatchObject({ kind: "not-this", newClue: true });
    s = revealReducer(s, { type: "hint" });
    expect(s.hintsUsed).toBe(1);
    expect(s.message.kind).toBe("hint");
    expect(revealReducer(s, { type: "pick", index: s.removed[0] })).toBe(s);
    s = revealReducer(s, { type: "pick", index: s.rounds[1].answer });
    expect(s.retried).toBe(1);
    expect(s.stars).toBe(1); // no bonus after a miss
    expect(s.message).toMatchObject({ kind: "found", retry: true });
    s = revealReducer(s, { type: "next" });
    // two misses reveal the term
    s = revealReducer(s, { type: "pick", index: revealWrong(s) });
    s = revealReducer(s, { type: "pick", index: revealWrong(s) });
    expect(s.message.kind).toBe("revealed");
    s = revealReducer(s, { type: "next" });
    // all clues showing: a miss adds none
    for (let i = 0; i < 5; i++) s = revealReducer(s, { type: "clue" });
    expect(s.shown).toBe(s.rounds[3].clues.length);
    s = revealReducer(s, { type: "pick", index: revealWrong(s) });
    expect(s.message).toMatchObject({ kind: "not-this", newClue: false });
    s = revealReducer(s, { type: "pick", index: s.rounds[3].answer });
    expect(s.stars).toBe(1); // clue 4: no bonus
    s = revealReducer(s, { type: "next" });
    s = revealReducer(s, { type: "hint" });
    s = revealReducer(s, { type: "hint" });
    s = revealReducer(s, { type: "hint" });
    expect(revealReducer(s, { type: "hint" })).toBe(s);
    s = revealReducer(s, { type: "pick", index: s.rounds[4].answer });
    s = revealReducer(s, { type: "next" });
    expect(revealReducer(s, { type: "next" })).toBe(s);
    s = revealReducer(s, { type: "pick", index: s.rounds[5].answer });
    expect(s.finished).toBe(true);
    expect(s.stars).toBe(1 + 2 + 2); // clue 2 once, then two clue-1 guesses
    expect(revealReducer(s, { type: "pick", index: 0 })).toBe(s);
    expect(revealResult(s).total).toBe(6);
    expect(revealResult(s).hintsUsed).toBe(4);
  });

  it("picture reveal: tiles uncover per clue step in a seeded order, all on finish", () => {
    const pics = pairs.map((p, i) => ({ ...p, emoji: i === 0 ? null : "🌱" }));
    expect(initReveal(pics, "s", "explorer").rounds.find((r) => r.emoji)?.tileOrder).toHaveLength(9);
    let s = initReveal(pics, "seed", "navigator");
    const again = initReveal(pics, "seed", "navigator");
    expect(again.rounds.map((r) => r.tileOrder)).toEqual(s.rounds.map((r) => r.tileOrder));
    const round = s.rounds.find((r) => r.emoji)!;
    expect(round.tileOrder).toHaveLength(16);
    expect([...round.tileOrder].sort((a, b) => a - b)).toEqual(Array.from({ length: 16 }, (_, i) => i));
    expect(tilesUncovered(16, 1, 4, false)).toBe(3);
    expect(tilesUncovered(16, 4, 4, false)).toBe(12);
    expect(tilesUncovered(16, 4, 4, true)).toBe(16);
    expect(tilesUncovered(9, 1, 2, false)).toBe(3);
    // the uncovered tiles are a growing prefix of the seeded order
    s = initReveal(pics, "seed", "navigator");
    const idx = s.rounds.findIndex((r) => r.emoji);
    for (let i = 0; i < idx; i++) s = revealReducer(revealReducer(s, { type: "pick", index: s.rounds[i].answer }), { type: "next" });
    const r = s.rounds[s.round];
    const first = uncoveredTiles(r, s.shown, false);
    s = revealReducer(s, { type: "clue" });
    const second = uncoveredTiles(r, s.shown, false);
    expect(second.length).toBeGreaterThan(first.length);
    expect(second.slice(0, first.length)).toEqual(first);
    s = revealReducer(s, { type: "pick", index: s.rounds[s.round].answer });
    expect(uncoveredTiles(r, s.shown, s.roundDone)).toHaveLength(16);
    // text-only rounds have no tiles
    expect(initReveal(pairs, "s").rounds[0]).toMatchObject({ emoji: null, tileOrder: [] });
  });

  it("a reveal on the last round finishes", () => {
    let s = initReveal(pairs.slice(0, 2), "s");
    s = revealReducer(s, { type: "pick", index: s.rounds[0].answer });
    s = revealReducer(s, { type: "next" });
    s = revealReducer(s, { type: "pick", index: revealWrong(s) });
    s = revealReducer(s, { type: "pick", index: s.rounds[1].answer });
    expect(s.finished).toBe(true);
    expect(revealResult(s)).toEqual({ total: 2, firstTryCorrect: 1, retriedCorrect: 1, wrongTries: 1, hintsUsed: 0 });
  });
});

describe("rush reducer", () => {
  const partner = (s: RushState, id: number) => id;
  const match = (s: RushState, id: number) => rushReducer(rushReducer(s, { type: "selectLeft", id }), { type: "selectRight", id: partner(s, id) });

  it("clamps the round length: lesson time 45..90, else Studio 45 and Navigator 75", () => {
    expect(rushSeconds(60, false)).toBe(60);
    expect(rushSeconds(10, false)).toBe(45);
    expect(rushSeconds(300, true)).toBe(90);
    expect(rushSeconds(null, true)).toBe(45);
    expect(rushSeconds(undefined, false)).toBe(75);
    expect(rushSeconds(0, false)).toBe(75);
  });

  it("shows 4 pairs at a time and refills each matched pair from the pool", () => {
    let s = initRush(pairs, "s", 75);
    expect(s.left).toHaveLength(4);
    expect([...s.right].sort()).toEqual([...s.left].sort());
    expect(s.next).toBe(4);
    const id = s.left[0];
    s = match(s, id);
    expect(s.matched).toBe(1);
    expect(s.left).toHaveLength(4);
    expect(s.left).not.toContain(id);
    expect(s.right).not.toContain(id);
    expect(s.message).toMatchObject({ kind: "match", combo: 1 });
    expect(s.xp).toBe(10);
  });

  it("counts a miss (combo reset), retried pairs, hint, deselect and guards", () => {
    let s = initRush(pairs, "s", null);
    expect(rushReducer(s, { type: "selectLeft", id: 99 })).toBe(s);
    expect(rushReducer(s, { type: "selectRight", id: 99 })).toBe(s);
    s = rushReducer(s, { type: "selectRight", id: s.right[0] });
    expect(s.message.kind).toBe("need-left");
    s = rushReducer(s, { type: "selectLeft", id: s.left[0] });
    expect(s.message.kind).toBe("picked");
    s = rushReducer(s, { type: "selectLeft", id: s.left[0] });
    expect(s.selected).toBeNull();
    s = match(s, s.left[1]);
    expect(s.combo).toBe(1);
    const a = s.left[0];
    const other = s.right.find((r) => r !== a) as number;
    s = rushReducer(rushReducer(s, { type: "selectLeft", id: a }), { type: "selectRight", id: other });
    expect(s.combo).toBe(0);
    expect(s.wrongTries).toBe(1);
    expect(s.message).toMatchObject({ kind: "miss", again: false });
    expect(s.lastMiss).toEqual({ left: a, right: other });
    s = rushReducer(rushReducer(s, { type: "selectLeft", id: a }), { type: "selectRight", id: other });
    expect(s.message).toMatchObject({ kind: "miss", again: true });
    s = rushReducer(s, { type: "hint" });
    expect(s.hinted).toBe(s.left[0]);
    expect(s.hintsUsed).toBe(1);
    expect(rushReducer(s, { type: "hint" })).toBe(s);
    s = match(s, a);
    expect(s.retried).toBe(1);
    expect(s.xp).toBe(15);
    // the timer does nothing when untimed
    expect(rushReducer(s, { type: "tick" })).toBe(s);
  });

  it("ticks down to time-up and reports what was matched", () => {
    let s = initRush(pairs, "s", 2);
    s = rushReducer(s, { type: "tick" });
    expect(s.timeLeft).toBe(1);
    s = rushReducer(s, { type: "tick" });
    expect(s).toMatchObject({ timeLeft: 0, timeUp: true, finished: true });
    expect(s.message.kind).toBe("time-up");
    expect(rushReducer(s, { type: "tick" })).toBe(s);
    expect(rushResult(s)).toEqual({ total: 6, firstTryCorrect: 0, retriedCorrect: 0, wrongTries: 0, hintsUsed: 0 });
  });

  it("finishes when every pair is matched, with a pool smaller than the board too", () => {
    let s = initRush(pairs, "s", 75);
    while (!s.finished) s = match(s, s.left[0]);
    expect(s.message.kind).toBe("all-done");
    expect(s.matched).toBe(6);
    expect(s.bestCombo).toBe(6);
    expect(rushResult(s)).toEqual({ total: 6, firstTryCorrect: 6, retriedCorrect: 0, wrongTries: 0, hintsUsed: 0 });
    expect(rushReducer(s, { type: "hint" })).toBe(s);
    let small = initRush(pairs.slice(0, 2), "s", 75);
    expect(small.left).toHaveLength(2);
    small = match(small, small.left[0]);
    expect(small.left).toHaveLength(1);
    small = match(small, small.left[0]);
    expect(small.finished).toBe(true);
    expect(initRush(pairs.slice(0, 1), "s").finished).toBe(true);
    expect(initRush(undefined).finished).toBe(true);
  });
});

describe("bloom reducer", () => {
  const known: BloomQuestion[] = [
    { id: "q1", prompt: "What carries water?", options: ["Stem", "Leaf", "Seed"], correctIndex: 0, explanation: "The stem carries water." },
    { id: "q2", prompt: "What makes food?", options: ["Leaf", "Root", "Stone"], correctIndex: 0 },
    { id: "q3", prompt: "What are seeds for?", options: ["New plants", "Noise", "Rocks", "Wind"], correctIndex: 0, explanation: "Seeds grow." },
  ];
  const hidden: BloomQuestion[] = known.map((q) => ({ ...q, correctIndex: undefined }));
  const wrongOf = (s: BloomState) => s.questions[s.index].options.findIndex((_, i) => i !== s.questions[s.index].correctIndex && !s.tapped.includes(i) && !s.removed.includes(i));

  it("picks instant or deferred mode and drops questions without options", () => {
    expect(bloomMode(known)).toBe("instant");
    expect(bloomMode(hidden)).toBe("deferred");
    expect(bloomMode([{ ...known[0] }, { ...known[1], correctIndex: null }])).toBe("deferred");
    expect(bloomMode([{ ...known[0], correctIndex: 9 }])).toBe("deferred");
    expect(bloomMode([])).toBe("deferred");
    expect(initBloom(undefined).finished).toBe(true);
    expect(initBloom([{ id: "x", prompt: "p", options: ["only"] }]).questions).toHaveLength(0);
    expect(initBloom(Array.from({ length: 14 }, (_, i) => ({ ...known[0], id: `q${i}` }))).questions).toHaveLength(10);
    expect(initBloom(known, "studio").timeLeft).toBe(20);
    expect(initBloom(known, "navigator").timeLeft).toBeNull();
  });

  it("instant: wrong, hint, retry credit, reveal after two misses, timeout and the result", () => {
    let s = initBloom(known, "studio");
    s = bloomReducer(s, { type: "pick", index: wrongOf(s) });
    expect(s.message).toMatchObject({ kind: "not-this", explanation: "The stem carries water." });
    expect(bloomReducer(s, { type: "pick", index: s.tapped[0] })).toBe(s);
    s = bloomReducer(s, { type: "hint" });
    expect(s.hintsUsed).toBe(1);
    expect(bloomReducer(s, { type: "pick", index: s.removed[0] })).toBe(s);
    s = bloomReducer(s, { type: "pick", index: 0 });
    expect(s.retried).toBe(1);
    expect(s.message).toMatchObject({ kind: "found", retry: true });
    expect(bloomReducer(s, { type: "hint" })).toBe(s);
    expect(bloomReducer(s, { type: "tick" })).toBe(s);
    s = bloomReducer(s, { type: "next" });
    expect(s.timeLeft).toBe(20);
    // question 2: two misses reveal
    s = bloomReducer(s, { type: "pick", index: wrongOf(s) });
    s = bloomReducer(s, { type: "pick", index: wrongOf(s) });
    expect(s.message).toMatchObject({ kind: "revealed", answer: "Leaf" });
    expect(s.combo).toBe(0);
    s = bloomReducer(s, { type: "next" });
    // question 3: the clock runs out (a wrong try, answer shown) on the last question
    for (let i = 0; i < 19; i++) s = bloomReducer(s, { type: "tick" });
    expect(s.timeLeft).toBe(1);
    s = bloomReducer(s, { type: "tick" });
    expect(s.message).toMatchObject({ kind: "timeout", answer: "New plants" });
    expect(s.finished).toBe(true);
    expect(bloomResult(s)).toEqual({ total: 3, firstTryCorrect: 0, retriedCorrect: 1, wrongTries: 4, hintsUsed: 1 });
    expect(bloomReducer(s, { type: "next" })).toBe(s);
    expect(bloomReducer(s, { type: "pick", index: 0 })).toBe(s);
    expect(bloomReducer(s, { type: "hint" })).toBe(s);
  });

  it("instant: a clean run finishes on the last correct pick; a reveal on the last question finishes too", () => {
    let s = initBloom(known);
    for (let i = 0; i < 3; i++) {
      s = bloomReducer(s, { type: "pick", index: 0 });
      if (i < 2) s = bloomReducer(s, { type: "next" });
    }
    expect(s.finished).toBe(true);
    expect(s.combo).toBe(3);
    expect(bloomResult(s)).toEqual({ total: 3, firstTryCorrect: 3, retriedCorrect: 0, wrongTries: 0, hintsUsed: 0 });
    let r = initBloom([known[0]]);
    r = bloomReducer(r, { type: "pick", index: wrongOf(r) });
    r = bloomReducer(r, { type: "pick", index: wrongOf(r) });
    expect(r.finished).toBe(true);
    expect(bloomReducer(r, { type: "tick" })).toBe(r);
    // hint with no distractor left does nothing
    let h = initBloom([{ id: "t", prompt: "p", options: ["a", "b"], correctIndex: 0 }]);
    h = bloomReducer(h, { type: "hint" });
    expect(bloomReducer(h, { type: "hint" })).toBe(h);
  });

  it("deferred: locks answers, skips on timeout, grades at the end and counts correct answers", () => {
    let s = initBloom(hidden, "studio");
    expect(s.mode).toBe("deferred");
    expect(bloomReducer(s, { type: "hint" })).toBe(s);
    expect(bloomReducer(s, { type: "pick", index: 9 })).toBe(s);
    s = bloomReducer(s, { type: "pick", index: 1 });
    expect(s.message.kind).toBe("locked");
    expect(s.wrongTries).toBe(0);
    expect(bloomReducer(s, { type: "pick", index: 0 })).toBe(s);
    s = bloomReducer(s, { type: "next" });
    for (let i = 0; i < 20; i++) s = bloomReducer(s, { type: "tick" });
    expect(s.message.kind).toBe("skipped");
    expect(s.wrongTries).toBe(0);
    s = bloomReducer(s, { type: "next" });
    s = bloomReducer(s, { type: "pick", index: 0 });
    expect(bloomReducer(s, { type: "graded", reviews: [] })).toBe(s);
    s = bloomReducer(s, { type: "next" });
    expect(s.phase).toBe("grading");
    expect(s.attempt).toBe(1);
    expect(bloomAnswers(s)).toEqual([{ questionId: "q1", optionIndex: 1 }, { questionId: "q3", optionIndex: 0 }]);
    expect(bloomReducer(s, { type: "pick", index: 0 })).toBe(s);
    s = bloomReducer(s, { type: "gradeFailed" });
    expect(s.phase).toBe("error");
    expect(bloomReducer(s, { type: "gradeFailed" })).toBe(s);
    s = bloomReducer(s, { type: "retryGrade" });
    expect(s).toMatchObject({ phase: "grading", attempt: 2 });
    expect(bloomReducer(s, { type: "retryGrade" })).toBe(s);
    s = bloomReducer(s, {
      type: "graded",
      reviews: [
        { questionId: "q1", correct: false, explanation: "e", correctAnswer: "Stem" },
        { questionId: "q3", correct: true, explanation: "e", correctAnswer: "New plants" },
        { questionId: "zz", correct: true, explanation: "e", correctAnswer: "x" },
      ],
    });
    expect(s.phase).toBe("review");
    expect(s.finished).toBe(true);
    expect(bloomCorrectCount(s)).toBe(1);
    expect(bloomResult(s)).toEqual({ total: 3, firstTryCorrect: 1, retriedCorrect: 0, wrongTries: 0, hintsUsed: 0 });
  });
});
