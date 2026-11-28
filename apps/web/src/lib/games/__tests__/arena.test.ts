import type { GameContent } from "@helpo/shared";
import { gameContent, v10Content } from "@/test/fixtures";
import {
  ARENA_BANDS,
  ARENA_BOTS,
  arenaResult,
  answerPoints,
  botPlan,
  botSkill,
  buildQuestions,
  hintCost,
  hintRemoves,
  speedPoints,
  standings,
  type ArenaAnswer,
  type ArenaLabels,
  type ArenaQuestion,
} from "../arena";

const labels: ArenaLabels = { yes: "True", no: "False", odd: "Which one does not belong?", pair: "What goes with {x}?", fill: "Fill", tf: "T/F" };
const pairs = ["Root", "Stem", "Leaf", "Flower", "Seed"].map((left, i) => ({ left, emoji: null, right: ["water", "support", "food", "pollen", "new plant"][i] }));
const content: GameContent = { ...gameContent, ...v10Content, pairs };
const empty: GameContent = { ...content, statements: [], fillBlanks: [], oddOneOut: [], pairs: [] };
const seed = "l1:arena:0";
const qs = buildQuestions(content, seed, labels);
const right = (q: ArenaQuestion, elapsed = 0): ArenaAnswer => ({ pick: q.correct, elapsed, hint: false });
const wrong = (q: ArenaQuestion): ArenaAnswer => ({ pick: (q.correct + 1) % q.options.length, elapsed: 1, hint: false });

describe("buildQuestions", () => {
  it("is deterministic per seed and differs for another attempt", () => {
    expect(buildQuestions(content, seed, labels)).toEqual(qs);
    expect(buildQuestions(content, "l1:arena:1", labels).map((q) => q.id)).not.toEqual(qs.map((q) => q.id));
  });

  it("caps at 10, mixes types and always keeps a valid correct index", () => {
    expect(qs).toHaveLength(10);
    expect(new Set(qs.map((q) => q.kind)).size).toBeGreaterThanOrEqual(3);
    for (const q of qs) {
      expect(q.options.length).toBeGreaterThanOrEqual(2);
      expect(q.options.length).toBeLessThanOrEqual(4);
      expect(q.correct).toBeGreaterThanOrEqual(0);
      expect(q.correct).toBeLessThan(q.options.length);
      expect(new Set(q.options).size).toBe(q.options.length);
    }
  });

  it("builds each type from the lesson content", () => {
    const small: GameContent = { ...content, statements: content.statements.slice(0, 2), fillBlanks: content.fillBlanks.slice(0, 1), oddOneOut: content.oddOneOut.slice(0, 1), pairs: pairs.slice(0, 4) };
    const all = buildQuestions(small, seed, labels);
    const by = (k: string) => all.find((q) => q.kind === k) as ArenaQuestion;
    const tf = all.filter((q) => q.kind === "tf");
    expect(tf.find((q) => q.prompt === "Plants make food.")?.correct).toBe(0);
    expect(tf.find((q) => q.prompt === "Roots make seeds.")?.correct).toBe(1);
    expect(tf[0].options).toEqual(["True", "False"]);
    const fill = by("fill");
    expect(fill.options[fill.correct]).toBe("sunlight");
    expect(fill.reason).toBe("Plants make food using sunlight and water.");
    const odd = by("odd");
    expect(odd.options[odd.correct]).toBe("Candy");
    expect(odd.prompt).toBe("Which one does not belong?");
    const pair = by("pair");
    expect(pair.prompt).toMatch(/^What goes with \w+\?$/);
    expect(pair.options).toHaveLength(4);
  });

  it("skips malformed items (single option, duplicate items, bad odd index, too few pair rights)", () => {
    const bad: GameContent = {
      ...empty,
      pairs: pairs.slice(0, 3),
      fillBlanks: [
        { sentence: "A ___", answer: "x", options: ["x"] },
        { sentence: "B ___", answer: "y", options: ["y", "y"] },
        { sentence: "C ___", answer: "z", options: ["z", "w", "v", "u", "t"] },
      ],
      oddOneOut: [
        { items: ["a", "a", "b", "c"], oddIndex: 2, explanation: "" },
        { items: ["a", "b"], oddIndex: 0, explanation: "" },
        { items: ["a", "b", "c", "d"], oddIndex: 9, explanation: "" },
      ],
    };
    const out = buildQuestions(bad, seed, labels);
    expect(out.map((q) => q.kind)).toEqual(["fill"]);
    expect(out[0].options).toContain("z");
    expect(out[0].options).toHaveLength(4);
  });

  it("uses quiz items only when they carry a numeric correctIndex", () => {
    const quiz = [
      { id: "a", prompt: "A?", options: ["1", "2", "3"], correctIndex: 2, explanation: "because" },
      { id: "b", prompt: "B?", options: ["1", "2"], correctIndex: null },
      { id: "c", prompt: "C?", options: ["1", "2"] },
      { id: "d", prompt: "D?", options: ["1", "2"], correctIndex: 5 },
    ];
    const only = buildQuestions(empty, seed, labels, quiz);
    expect(only).toHaveLength(1);
    expect(only[0]).toMatchObject({ kind: "quiz", correct: 2, reason: "because" });
  });

  it("returns nothing for empty content", () => {
    expect(buildQuestions(empty, seed, labels)).toEqual([]);
  });
});

describe("hints", () => {
  it("removes two wrong options (one with three options, none for true/false)", () => {
    for (const q of qs) {
      const gone = hintRemoves(q, seed);
      expect(gone).not.toContain(q.correct);
      expect(gone).toHaveLength(q.options.length === 2 ? 0 : q.options.length === 3 ? 1 : 2);
      expect(hintRemoves(q, seed)).toEqual(gone);
    }
  });
});

describe("bots", () => {
  it.each(["EXPLORER", "NAVIGATOR", "STUDIO"] as const)("keeps every bot skill inside the %s band and the bots different", (band) => {
    const [lo, hi] = ARENA_BANDS[band].skill;
    const skills = ARENA_BOTS.map((_, i) => botSkill(i, seed, band));
    for (const s of skills) {
      expect(s).toBeGreaterThanOrEqual(lo);
      expect(s).toBeLessThanOrEqual(hi);
    }
    expect(new Set(skills).size).toBe(3);
  });

  it("gets harder from Explorer to Studio", () => {
    const avg = (band: "EXPLORER" | "NAVIGATOR" | "STUDIO") => ARENA_BOTS.reduce((s, _, i) => s + botSkill(i, seed, band), 0) / 3;
    expect(avg("EXPLORER")).toBeLessThan(avg("NAVIGATOR"));
    expect(avg("NAVIGATOR")).toBeLessThan(avg("STUDIO"));
  });

  it("answers deterministically, as often right as the skill says, at a time inside the limit", () => {
    const q = qs[0];
    expect(botPlan(q, 0, 1, seed, "STUDIO")).toEqual(botPlan(q, 0, 1, seed, "STUDIO"));
    let correct = 0;
    const n = 400;
    for (let i = 0; i < n; i++) {
      const p = botPlan(q, i, 2, "stat", "NAVIGATOR");
      if (p.correct) correct++;
      expect(p.correct).toBe(p.pick === q.correct);
      expect(p.pick).toBeLessThan(q.options.length);
      expect(p.time).toBeGreaterThan(0);
      expect(p.time).toBeLessThanOrEqual(20);
    }
    expect(Math.abs(correct / n - botSkill(2, "stat", "NAVIGATOR"))).toBeLessThan(0.08);
    expect(botPlan(q, 0, 0, seed, "EXPLORER").time).toBe(0);
  });
});

describe("scoring", () => {
  it("gives 100 plus up to 50 for speed, nothing for a wrong answer, and no bonus untimed", () => {
    expect(speedPoints(true, 0, 20)).toBe(150);
    expect(speedPoints(true, 10, 20)).toBe(125);
    expect(speedPoints(true, 20, 20)).toBe(100);
    expect(speedPoints(true, 99, 20)).toBe(100);
    expect(speedPoints(false, 0, 20)).toBe(0);
    expect(speedPoints(true, 3, null)).toBe(100);
    expect(answerPoints(qs[0], { pick: null, elapsed: 20, hint: false }, "NAVIGATOR")).toBe(0);
    expect(answerPoints(qs[0], right(qs[0], 0), "STUDIO")).toBe(150);
  });

  it("charges 5 points per hint except for Explorer", () => {
    expect(hintCost(2, "NAVIGATOR")).toBe(10);
    expect(hintCost(2, "STUDIO")).toBe(10);
    expect(hintCost(2, "EXPLORER")).toBe(0);
    const a = qs.slice(0, 2).map((q) => ({ ...right(q, 0), hint: true }));
    expect(standings(qs, a, seed, "NAVIGATOR").find((s) => s.you)?.score).toBe(290);
    expect(standings(qs, a, seed, "EXPLORER").find((s) => s.you)?.score).toBe(200);
    expect(standings(qs, [{ ...wrong(qs[0]), hint: true }], seed, "NAVIGATOR").find((s) => s.you)?.score).toBe(0);
  });
});

describe("standings", () => {
  it("starts level with you first, shares ranks on ties and orders by score", () => {
    const start = standings(qs, [], seed, "NAVIGATOR");
    expect(start.map((s) => s.rank)).toEqual([1, 1, 1, 1]);
    expect(start[0].you).toBe(true);
    const after = standings(qs, qs.map((q) => right(q, 0)), seed, "NAVIGATOR");
    expect(after[0]).toMatchObject({ you: true, rank: 1, correct: 10 });
    const scores = after.map((s) => s.score);
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
  });

  it("gives tied bots the same rank and the next rank skips", () => {
    const one = qs.slice(0, 1);
    const table = standings(one, [wrong(one[0])], "tie-seed", "EXPLORER");
    for (let i = 1; i < table.length; i++) {
      expect(table[i].rank).toBe(table[i].score === table[i - 1].score ? table[i - 1].rank : i + 1);
    }
  });

  it("counts a bot in the question in progress only once its answer time has passed", () => {
    const plans = ARENA_BOTS.map((_, b) => botPlan(qs[0], 0, b, seed, "NAVIGATOR"));
    const early = standings(qs, [], seed, "NAVIGATOR", 0);
    expect(early.every((s) => s.score === 0)).toBe(true);
    const late = standings(qs, [], seed, "NAVIGATOR", 20);
    expect(late.filter((s) => !s.you).reduce((n, s) => n + s.correct, 0)).toBe(plans.filter((p) => p.correct).length);
  });

  it("drops you down the table when every answer is wrong", () => {
    const bad = standings(qs, qs.map(wrong), seed, "STUDIO");
    expect(bad.find((s) => s.you)?.score).toBe(0);
    expect(bad.find((s) => s.you)?.rank).toBeGreaterThan(1);
  });
});

describe("arenaResult", () => {
  it("reports rank for Navigator and Studio, with the top two flagged", () => {
    const res = arenaResult(qs, qs.map((q) => right(q, 0)), seed, "NAVIGATOR");
    expect(res).toMatchObject({ score: 1500, correct: 10, total: 10, hintsUsed: 0, rank: 1, players: 4, showRank: true, top2: true });
    const low = arenaResult(qs, qs.map(wrong), seed, "STUDIO");
    expect(low.rank).toBeGreaterThan(2);
    expect(low.top2).toBe(false);
  });

  it("never ranks an Explorer", () => {
    const res = arenaResult(qs, qs.map((q) => right(q)), seed, "EXPLORER");
    expect(res).toMatchObject({ rank: null, showRank: false, top2: false, score: 1000 });
    expect(res.table).toHaveLength(4);
  });
});
