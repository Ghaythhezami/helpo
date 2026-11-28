import type { GameContent, GameKind, QuizContent } from "@helpo/shared";
import { DemoAiProvider } from "../ai/demo.provider";
import { QUIZ_BLOOM_MAX, bloomQuestions, bundleOf, gameRoundSize, mergedSpellWords, playableFor, playableInput, servedGame, spellCandidates } from "./game-content";

const demo = new DemoAiProvider();
const ctx = { title: "Photosynthesis: how plants make food", grade: 6, band: "NAVIGATOR" as const, locale: "en" as const, language: "English", durationMin: 45, standard: null, objectives: [], sourceText: "" };

let game: GameContent;
let quiz: QuizContent;
beforeAll(async () => {
  game = (await demo.generateResource("GAME", ctx)).content as GameContent;
  quiz = (await demo.generateResource("QUIZ", ctx)).content as QuizContent;
});

/** An older stored game: none of the game.v3 fields, and no oddOneOut. */
const oldGame = (): GameContent => {
  const { fillBlanks: _f, sentenceBuilds: _s, story: _t, spellWords: _w, oddOneOut: _o, ...rest } = game;
  return rest as unknown as GameContent;
};

describe("spell word fallback (LETTERS)", () => {
  it("takes single words of 3 to 12 letters from the pairs and hides the word in its hint", () => {
    const c = spellCandidates([
      { left: "Leaf", right: "where Leaf makes food" },
      { left: "Carbon dioxide", right: "a gas" }, // two words
      { left: "Photosynthesis", right: "making food" }, // 14 letters
      { left: "Ox", right: "too short" },
      { left: "Roots", right: " " }, // no meaning to hint with
      { left: "leaf", right: "a duplicate" },
      { left: "الجذور", right: "تمتص الماء" },
    ]);
    expect(c).toEqual([
      { word: "Leaf", hint: "where ___ makes food" },
      { word: "الجذور", hint: "تمتص الماء" },
    ]);
  });

  it("keeps a full list and tops a short one up from the vocabulary, never repeating a word", () => {
    const pairs = ["Roots", "Stem", "Leaf", "Seed", "Sun", "Water", "Soil"].map((w) => ({ left: w, right: `meaning of ${w}`, emoji: null }));
    const full = Array.from({ length: 4 }, (_, i) => ({ word: `Own${i}`, hint: "h" }));
    expect(mergedSpellWords({ spellWords: full, pairs })).toEqual(full);
    const short = mergedSpellWords({ spellWords: [{ word: "Leaf", hint: "h" }], pairs });
    expect(short).toHaveLength(6);
    expect(short[0]).toEqual({ word: "Leaf", hint: "h" });
    expect(short.filter((w) => w.word.toLowerCase() === "leaf")).toHaveLength(1);
    expect(mergedSpellWords({ pairs } as never)).toHaveLength(6); // a game saved before game.v3
    expect(mergedSpellWords({ spellWords: [], pairs: undefined } as never)).toEqual([]);
  });
});

describe("playable templates from the stored content plus the derived sources", () => {
  it("a game.v3 game plus the quiz plays all 14 templates in the right band", () => {
    const all = playableFor(game, quiz, "NAVIGATOR");
    expect(all).toHaveLength(14); // the Navigator band suits every template
    expect(all).toEqual(expect.arrayContaining<GameKind>(["FILL_BLANK", "SENTENCE_BUILDER", "STORY_TRAIL", "QUIZ_BLOOM", "RUSH", "REVEAL", "LETTERS", "LISTEN", "ODD_ONE_OUT"]));
    expect(playableFor(game, quiz, "EXPLORER")).toEqual(expect.arrayContaining<GameKind>(["LETTERS", "LISTEN", "STORY_TRAIL"]));
    expect(playableFor(game, quiz, "EXPLORER")).not.toContain("RUSH"); // NAVIGATOR and STUDIO only
    expect(playableFor(game, quiz, "STUDIO")).toEqual(expect.arrayContaining<GameKind>(["QUIZ_BLOOM", "RUSH"]));
    expect(playableFor(game, quiz, "STUDIO")).not.toContain("LISTEN");
  });

  it("QUIZ_BLOOM needs the lesson's quiz: without it, or with fewer than 4 questions, it is not playable", () => {
    expect(playableFor(game, null, "NAVIGATOR")).not.toContain("QUIZ_BLOOM");
    expect(playableFor(game, { questions: quiz.questions.slice(0, 3) }, "NAVIGATOR")).not.toContain("QUIZ_BLOOM");
    expect(playableFor(game, { questions: quiz.questions.slice(0, 4) }, "NAVIGATOR")).toContain("QUIZ_BLOOM");
  });

  it("LISTEN, REVEAL and RUSH come from the pairs alone", () => {
    const pairsOnly = playableFor({ ...oldGame(), sortItems: [], equationTiles: [], statements: [] }, null, "NAVIGATOR");
    expect(pairsOnly).toEqual(expect.arrayContaining<GameKind>(["LISTEN", "REVEAL", "RUSH", "MATCH", "MEMORY"]));
    expect(pairsOnly).not.toContain("SORT");
    expect(playableFor({ ...oldGame(), pairs: game.pairs.slice(0, 4) }, null, "NAVIGATOR")).not.toContain("RUSH"); // RUSH needs 5 pairs
  });

  it("LETTERS falls back to the vocabulary when the stored spell words are short or missing", () => {
    const withoutOwn = playableFor({ ...game, spellWords: [] }, quiz, "EXPLORER");
    expect(withoutOwn).toContain("LETTERS"); // the plant pairs hold single words such as Sunlight, Roots and Leaf
    expect(playableFor({ ...game, spellWords: [], pairs: [{ left: "Two words", right: "x", emoji: null }] }, quiz, "EXPLORER")).not.toContain("LETTERS");
  });

  it("an older stored game (no new fields) still loads and plays what it always played, plus the derived games", () => {
    const old = playableFor(oldGame(), quiz, "NAVIGATOR");
    expect(old).toEqual(expect.arrayContaining<GameKind>(["SORT", "EQUATION", "MATCH", "TRUE_FALSE", "MEMORY", "RUSH", "REVEAL", "LISTEN", "QUIZ_BLOOM"]));
    expect(old).not.toContain("FILL_BLANK");
    expect(old).not.toContain("ODD_ONE_OUT");
    expect(playableInput(null, quiz)).toBeNull();
    expect(playableFor(null, quiz, "NAVIGATOR")).toEqual([]);
  });
});

describe("what a student is served", () => {
  it("adds the quiz without correct flags or answers, in the practice shuffle order, capped at 10", () => {
    const big: QuizContent = { questions: [...quiz.questions, ...quiz.questions.map((q) => ({ ...q, id: `${q.id}b` }))] };
    expect(bloomQuestions(big)).toHaveLength(QUIZ_BLOOM_MAX);
    const served = servedGame(game, big, "S1:L1");
    expect(served.quiz).toHaveLength(QUIZ_BLOOM_MAX);
    const json = JSON.stringify(served.quiz);
    expect(json).not.toMatch(/"correct"|acceptedAnswers|explanation/);
    expect(served.quiz?.[0]).toMatchObject({ id: quiz.questions[0].id, type: quiz.questions[0].type });
    expect(servedGame(game, big, "S1:L1").quiz).toEqual(served.quiz); // repeatable, so the server grades the order the student saw
    expect(servedGame(game, big, "S2:L1").quiz).not.toEqual(served.quiz); // another student, another order
  });

  it("serves older games with empty arrays, topped-up spell words and no quiz when there is none", () => {
    const served = servedGame(oldGame(), null, "S1:L1");
    expect(served).toMatchObject({ fillBlanks: [], sentenceBuilds: [], story: [], oddOneOut: [] });
    expect(served.spellWords.length).toBeGreaterThanOrEqual(3);
    expect(served).not.toHaveProperty("quiz");
  });

  it("round sizes follow what is served", () => {
    const served = servedGame(game, quiz, "S1:L1");
    const size = (k: GameKind) => gameRoundSize(k, served);
    expect(size("MATCH")).toBe(game.pairs.length);
    expect(size("MEMORY")).toBe(game.pairs.length);
    expect(size("LISTEN")).toBe(game.pairs.length);
    expect(size("REVEAL")).toBe(game.pairs.length);
    expect(size("RUSH")).toBe(game.pairs.length);
    expect(size("SORT")).toBe(game.sortItems.length);
    expect(size("TRUE_FALSE")).toBe(game.statements.length);
    expect(size("ODD_ONE_OUT")).toBe(game.oddOneOut.length);
    expect(size("EQUATION")).toBe(game.equationTiles.length);
    expect(size("FILL_BLANK")).toBe(game.fillBlanks.length);
    expect(size("SENTENCE_BUILDER")).toBe(game.sentenceBuilds.length);
    expect(size("STORY_TRAIL")).toBe(game.story.filter((p) => p.question).length); // the checkpoints
    expect(size("LETTERS")).toBe(game.spellWords.length);
    expect(size("QUIZ_BLOOM")).toBe(quiz.questions.length);
    const bare = { ...served, oddOneOut: undefined, fillBlanks: undefined, sentenceBuilds: undefined, story: undefined, spellWords: undefined, quiz: undefined } as unknown as GameContent;
    for (const k of ["ODD_ONE_OUT", "FILL_BLANK", "SENTENCE_BUILDER", "STORY_TRAIL", "LETTERS", "QUIZ_BLOOM"] as const) expect(gameRoundSize(k, bare)).toBe(0);
  });

  it("bundleOf picks the READY game and quiz in the requested language and tolerates missing ones", () => {
    const rows = [
      { kind: "GAME", status: "READY", contentEn: game, contentAr: null },
      { kind: "QUIZ", status: "READY", contentEn: quiz, contentAr: null },
    ];
    expect(bundleOf(rows, "en")).toEqual({ game, quiz });
    expect(bundleOf(rows, "ar")).toEqual({ game, quiz }); // falls back to the language that exists
    expect(bundleOf([{ kind: "GAME", status: "FAILED", contentEn: game, contentAr: null }], "en")).toEqual({ game: null, quiz: null });
    expect(bundleOf([{ kind: "GAME", contentEn: game, contentAr: null }], "en").game).toEqual(game); // the select already filtered READY
    expect(bundleOf([], "en")).toEqual({ game: null, quiz: null });
  });
});
