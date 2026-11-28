import { GAME_TEMPLATES, GameContentSchema, playableTemplates, type GameContent } from "@helpo/shared";
import type { AiProvider, GenerateOptions, GeneratedResource, LessonContext } from "./ai.provider";
import { contentProblems, fillBlankProblems, postProcessGame, seededRng, sentenceBuildProblems, spellWordProblems, storyProblems, withGameDefaults } from "./content";
import { DemoAiProvider } from "./demo.provider";
import { generateWithRepair } from "./generators";
import { PROMPT_VERSIONS, taskFor } from "./prompts/index";

const demo = new DemoAiProvider();
const ctx = (over: Partial<LessonContext> = {}): LessonContext => ({ title: "Photosynthesis: how plants make food", grade: 6, band: "NAVIGATOR", locale: "en", language: "English", durationMin: 45, standard: null, objectives: [], sourceText: "", ...over });
const game = async (c = ctx()) => (await demo.generateResource("GAME", c)).content as GameContent;

const fill = (over: Record<string, unknown> = {}) => ({ sentence: "___ captures light in a leaf.", answer: "Chlorophyll", options: ["Chlorophyll", "Soil", "Rain"], ...over });
const build = (over: Record<string, unknown> = {}) => ({ words: ["Plants", "make", "food", "with", "light"], distractors: ["rocks"], ...over });
const page = (over: Record<string, unknown> = {}) => ({ text: "Mia looks at a leaf.", question: null, options: null, answerIndex: null, ...over });
const checkpoint = (over: Record<string, unknown> = {}) => page({ question: "What makes a leaf green?", options: ["Chlorophyll", "Paint", "Soil"], answerIndex: 0, ...over });
const word = (over: Record<string, unknown> = {}) => ({ word: "Leaf", hint: "Where food is made", ...over });
const many = <T>(n: number, f: (i: number) => T) => Array.from({ length: n }, (_, i) => f(i));

describe("game.v3 prompt", () => {
  it("is versioned and asks for every new field with its limits, grounded in the blueprint", () => {
    expect(PROMPT_VERSIONS.GAME).toBe("game.v3");
    const text = taskFor("GAME", { suggestedGame: "matching" });
    expect(text).toMatch(/fillBlanks \(4 to 6/);
    expect(text).toMatch(/EXACTLY ONE ___/);
    expect(text).toMatch(/sentenceBuilds \(3 to 5/);
    expect(text).toMatch(/1 or 2 distractors/);
    expect(text).toMatch(/story \(4 to 6/);
    expect(text).toMatch(/EXACTLY 3 options/);
    expect(text).toMatch(/spellWords \(4 to 6/);
    expect(text).toMatch(/3 to 12 letters/);
    expect(text).toMatch(/blueprint/);
    expect(text).toMatch(/reading level/);
  });
});

describe("fill in the blank validator", () => {
  it("accepts well-formed sentences and counts 4 to 6 when asked", () => {
    expect(fillBlankProblems({ fillBlanks: many(5, (i) => fill({ sentence: `${i} ___ here.` })) }, true)).toEqual([]);
    expect(fillBlankProblems({ fillBlanks: many(3, () => fill()) }, true).join(" ")).toMatch(/4 to 6 fill-in-the-blank sentences, got 3/);
    expect(fillBlankProblems({ fillBlanks: many(3, () => fill()) })).toEqual([]); // older games are not asked for counts
    expect(fillBlankProblems({} as GameContent, true).join(" ")).toMatch(/got 0/);
  });

  it("exactly one ___, an answer that is among 3 or 4 distinct options", () => {
    const p = (over: Record<string, unknown>) => fillBlankProblems({ fillBlanks: [fill(over)] }).join(" ");
    expect(p({ sentence: "No blank here." })).toMatch(/exactly one ___/);
    expect(p({ sentence: "___ and ___ twice." })).toMatch(/exactly one ___/);
    expect(p({ answer: " " })).toMatch(/needs an answer/);
    expect(p({ options: ["Chlorophyll", " ", "Rain"] })).toMatch(/empty option/);
    expect(p({ options: ["Chlorophyll", "Soil"] })).toMatch(/3 or 4 options, has 2/);
    expect(p({ options: ["a", "b", "c", "d", "Chlorophyll"] })).toMatch(/3 or 4 options, has 5/);
    expect(p({ options: ["Chlorophyll", "chlorophyll!", "Rain"] })).toMatch(/duplicate options/);
    expect(p({ options: ["Sunlight", "Soil", "Rain"] })).toMatch(/answer must be one of the options/);
    expect(p({ answer: "chlorophyll" })).toBe(""); // case does not matter
  });
});

describe("sentence builder validator", () => {
  it("3 to 5 sentences of tiles with 1 or 2 distractors that are not tiles", () => {
    expect(sentenceBuildProblems({ sentenceBuilds: many(4, () => build()) }, true)).toEqual([]);
    expect(sentenceBuildProblems({ sentenceBuilds: many(2, () => build()) }, true).join(" ")).toMatch(/3 to 5 sentence builders, got 2/);
    expect(sentenceBuildProblems({ sentenceBuilds: many(2, () => build()) })).toEqual([]);
    const p = (over: Record<string, unknown>, strict = true) => sentenceBuildProblems({ sentenceBuilds: [build(over)] }, strict).join(" ");
    expect(p({ words: ["Too", "short"] })).toMatch(/4 to 8 word tiles, has 2/);
    expect(p({ words: ["a", " ", "c", "d"] })).toMatch(/empty tile/);
    expect(p({ distractors: [] })).toMatch(/1 or 2 distractor words, has 0/);
    expect(p({ distractors: [] }, false)).toBe("");
    expect(p({ distractors: ["x", "y", "z"] })).toMatch(/more than 2/);
    expect(p({ distractors: ["light"] })).toMatch(/also a tile/);
    expect(p({ distractors: [" "] })).toMatch(/empty distractor/);
  });
});

describe("story validator", () => {
  const story = (n = 5) => many(n, (i) => (i % 2 === 1 ? checkpoint() : page()));

  it("4 to 6 pages with at least 2 checkpoints, each with exactly 3 options and a valid answer", () => {
    expect(storyProblems({ story: story(5) }, true)).toEqual([]);
    expect(storyProblems({ story: story(3) }, true).join(" ")).toMatch(/4 to 6 story pages, got 3/);
    expect(storyProblems({ story: many(5, () => page()) }, true).join(" ")).toMatch(/at least 2 checkpoint/);
    expect(storyProblems({ story: story(3) })).toEqual([]);
    const p = (over: Record<string, unknown>) => storyProblems({ story: [checkpoint(over)] }).join(" ");
    expect(p({ text: " " })).toMatch(/no text/);
    expect(p({ options: ["a", "b"] })).toMatch(/exactly 3 options, has 2/);
    expect(p({ options: ["a", "a", "b"] })).toMatch(/empty or repeated option/);
    expect(p({ options: ["a", " ", "b"] })).toMatch(/empty or repeated option/);
    expect(p({ answerIndex: 3 })).toMatch(/answerIndex pointing at one option/);
    expect(p({ answerIndex: -1 })).toMatch(/answerIndex/);
    expect(p({ answerIndex: null })).toMatch(/answerIndex/);
    expect(p({ answerIndex: 0.5 })).toMatch(/answerIndex/);
    expect(storyProblems({ story: [page({ options: ["a", "b", "c"], answerIndex: 0 })] }).join(" ")).toMatch(/options but no question/);
    expect(storyProblems({ story: [page({ answerIndex: 1 })] }).join(" ")).toMatch(/exactly 3 options, has 0/);
    expect(storyProblems({} as GameContent, true).join(" ")).toMatch(/got 0/);
  });
});

describe("spell word validator", () => {
  it("4 to 6 single words of 3 to 12 letters with a hint, no repeats", () => {
    expect(spellWordProblems({ spellWords: many(5, (i) => word({ word: `Word${"a".repeat(i)}` })) }, true)).toEqual([]);
    expect(spellWordProblems({ spellWords: many(2, (i) => word({ word: `Leaf${i}` })) }, true).join(" ")).toMatch(/4 to 6 spelling words, got 2/);
    const p = (over: Record<string, unknown>) => spellWordProblems({ spellWords: [word(over)] }).join(" ");
    expect(p({ word: "two words" })).toMatch(/single word without spaces/);
    expect(p({ word: "" })).toMatch(/single word/);
    expect(p({ word: "no" })).toMatch(/3 to 12 letters, has 2/);
    expect(p({ word: "Photosynthesis" })).toMatch(/3 to 12 letters, has 14/);
    expect(p({ hint: " " })).toMatch(/needs a hint/);
    expect(spellWordProblems({ spellWords: [word(), word({ word: "LEAF" })] }).join(" ")).toMatch(/repeats an earlier word/);
    expect(p({ word: "الورقة" })).toBe(""); // Arabic letters count as letters
    expect(spellWordProblems({} as GameContent, true).join(" ")).toMatch(/got 0/);
  });
});

describe("game post-processing", () => {
  const base = async () => game();

  it("trims, normalises the blank, de-duplicates, shuffles options (the answer stays among them) and caps the lists", async () => {
    const g = await base();
    const out = postProcessGame({
      ...g,
      fillBlanks: [
        fill({ sentence: "  ____ captures light.  ", options: ["Chlorophyll ", "Soil", "Soil", "Rain"] }),
        fill({ sentence: "___ captures light." }), // the same sentence once the blank is normalised
        ...many(8, (i) => fill({ sentence: `Sentence ${i} has a ___ here.` })),
      ],
    }, seededRng(7));
    expect(out.fillBlanks).toHaveLength(6);
    expect(out.fillBlanks[0].sentence).toBe("___ captures light.");
    expect(out.fillBlanks[0].options.slice().sort()).toEqual(["Chlorophyll", "Rain", "Soil"]); // trimmed and de-duplicated
    expect(out.fillBlanks.every((f) => f.options.includes(f.answer))).toBe(true);
    const a = postProcessGame({ ...g, fillBlanks: many(5, (i) => fill({ sentence: `S${i} ___`, options: ["a", "b", "c", "Chlorophyll"] })) }, seededRng(1));
    const b = postProcessGame({ ...g, fillBlanks: many(5, (i) => fill({ sentence: `S${i} ___`, options: ["a", "b", "c", "Chlorophyll"] })) }, seededRng(2));
    expect(a.fillBlanks.map((f) => f.options.join())).not.toEqual(b.fillBlanks.map((f) => f.options.join())); // really shuffled
  });

  it("keeps the order of sentence tiles, drops distractors that are tiles, dedupes sentences and caps at 5", async () => {
    const g = await base();
    const out = postProcessGame({
      ...g,
      sentenceBuilds: [
        build({ words: [" Plants ", "make", "", "food", "with", "light"], distractors: ["rocks", "Rocks", "light", "wind", "sand"] }),
        build({ words: ["Plants", "make", "food", "with", "light"] }), // duplicate sentence
        ...many(7, (i) => build({ words: [`A${i}`, "b", "c", "d"] })),
      ],
    });
    expect(out.sentenceBuilds).toHaveLength(5);
    expect(out.sentenceBuilds[0].words).toEqual(["Plants", "make", "food", "with", "light"]);
    expect(out.sentenceBuilds[0].distractors).toEqual(["rocks", "wind"]);
  });

  it("shuffles story checkpoint options and moves answerIndex with the right answer; plain pages lose stray fields", async () => {
    const g = await base();
    const pages = [page(), checkpoint(), page({ question: "?", options: null, answerIndex: 2 }), checkpoint({ answerIndex: 2, options: ["x", "y", "Right"] }), checkpoint({ answerIndex: 9 }), page(), page()];
    const out = postProcessGame({ ...g, story: pages }, seededRng(3));
    expect(out.story).toHaveLength(6);
    const cp = out.story[1];
    expect((cp.options as string[])[cp.answerIndex as number]).toBe("Chlorophyll");
    const cp2 = out.story[3];
    expect((cp2.options as string[])[cp2.answerIndex as number]).toBe("Right");
    expect(out.story[2]).toMatchObject({ question: null, options: null, answerIndex: null });
    expect(out.story[4].answerIndex).toBe(9); // invalid: left alone so the validator asks for a retry
  });

  it("dedupes spell words case-insensitively and caps at 6; older content without the fields becomes empty arrays", async () => {
    const g = await base();
    const out = postProcessGame({ ...g, spellWords: [word({ word: " Leaf " }), word({ word: "leaf" }), ...many(8, (i) => word({ word: `Root${"x".repeat(i)}` }))] });
    expect(out.spellWords).toHaveLength(6);
    expect(out.spellWords[0].word).toBe("Leaf");
    const old = postProcessGame({ type: "matching", title: "t", instructions: "i", timeLimitSec: null, pairs: [], gridSize: null, sortBaskets: { yes: "a", no: "b" }, sortItems: [], equationTiles: [] } as unknown as GameContent);
    expect(old).toMatchObject({ fillBlanks: [], sentenceBuilds: [], story: [], spellWords: [], oddOneOut: [], statements: [] });
  });
});

describe("picture reveal emoji", () => {
  it("the prompt asks for one emoji per pair", () => {
    expect(taskFor("GAME", { suggestedGame: "reveal" })).toMatch(/emoji: ONE single emoji/);
  });

  it("post-processing keeps a single emoji and nulls text, digits and long strings", async () => {
    const g = await game();
    const pairs = ["  🌱 ", "plant", "🌱a", "12", "", "🌱🌱🌱🌱🌱🌱🌱🌱🌱", null, "☀️"].map((emoji, i) => ({ left: `l${i}`, right: `r${i}`, emoji }));
    const out = postProcessGame({ ...g, pairs });
    expect(out.pairs.map((p) => p.emoji)).toEqual(["🌱", null, null, null, null, null, null, "☀️"]);
  });

  it("the demo fills an emoji for its pairs and old pairs without one still validate", async () => {
    const g = await game();
    expect(g.pairs.every((p) => typeof p.emoji === "string" && p.emoji.length > 0)).toBe(true);
    const stored = { ...g, pairs: g.pairs.map(({ left, right }) => ({ left, right })) };
    expect(GameContentSchema.safeParse(withGameDefaults(stored)).success).toBe(true);
    expect((withGameDefaults(stored) as GameContent).pairs[0].emoji).toBeNull();
    expect(contentProblems("GAME", withGameDefaults(stored) as GameContent)).toEqual([]);
  });
});

describe("older stored games", () => {
  it("withGameDefaults reads missing arrays as empty and never mutates", () => {
    const stored = { type: "matching", title: "t", pairs: [{ left: "a", right: "b" }] };
    const out = withGameDefaults(stored) as unknown as GameContent;
    expect(out).toMatchObject({ fillBlanks: [], sentenceBuilds: [], story: [], spellWords: [], oddOneOut: [], statements: [], pairs: [{ left: "a", right: "b" }] });
    expect(stored).not.toHaveProperty("fillBlanks");
    expect(withGameDefaults(null)).toBeNull();
    expect(withGameDefaults("x")).toBe("x");
  });

  it("an old game still validates when edited (no counts demanded) but a fresh one must have them", async () => {
    const g = await game();
    const old = { ...g, fillBlanks: [], sentenceBuilds: [], story: [], spellWords: [] };
    expect(contentProblems("GAME", old)).toEqual([]);
    expect(contentProblems("GAME", old, { gameV3: true }).join(" ")).toMatch(/fill-in-the-blank.*sentence builders.*story pages.*spelling words/);
  });
});

describe("the demo provider fills the game.v3 fields for any topic", () => {
  const topics: [string, Partial<LessonContext>][] = [
    ["plants (en)", {}],
    ["plants (ar)", { locale: "ar", language: "Arabic" }],
    ["another topic", { title: "The water cycle", sourceText: "Evaporation is water turning into vapour. Condensation is vapour turning into droplets. Precipitation is rain, snow or hail falling. Collection is water gathering in oceans and lakes." }],
  ];

  it.each(topics)("%s passes every rule, counts included", async (_name, over) => {
    const g = await game(ctx(over));
    expect(contentProblems("GAME", g, { gameV3: true })).toEqual([]);
    expect(g.fillBlanks.length).toBeGreaterThanOrEqual(4);
    expect(g.sentenceBuilds.length).toBeGreaterThanOrEqual(3);
    expect(g.story.length).toBeGreaterThanOrEqual(4);
    expect(g.spellWords.length).toBeGreaterThanOrEqual(4);
    expect(g.story.filter((p) => p.question).length).toBeGreaterThanOrEqual(2);
  });

  it("is enough to play the 9 templates the stored game feeds (the other 5 come from the quiz or pairs), offline", async () => {
    const g = await game();
    const quizless = playableTemplates({ ...g, spellWords: g.spellWords, quiz: [] }, "NAVIGATOR");
    for (const k of ["FILL_BLANK", "SENTENCE_BUILDER", "STORY_TRAIL", "LETTERS", "LISTEN", "REVEAL", "RUSH", "SORT", "EQUATION", "ODD_ONE_OUT", "MATCH", "TRUE_FALSE", "MEMORY"] as const) expect(quizless).toContain(k);
    expect(quizless).not.toContain("QUIZ_BLOOM"); // needs the quiz resource
    expect(Object.keys(GAME_TEMPLATES)).toHaveLength(14);
  });

  it("goes through the repair loop and the post-processing unchanged in meaning", async () => {
    const out = await generateWithRepair(demo, "GAME", ctx(), {}, { rng: seededRng(5) });
    const g = out.content as GameContent;
    expect(out.attempts).toBe(1);
    expect(g.fillBlanks.every((f) => f.options.includes(f.answer))).toBe(true);
    expect(g.story.filter((p) => p.question).every((p) => (p.options as string[])[p.answerIndex as number])).toBe(true);
  });

  it("the repair loop retries a game whose new fields are wrong, then accepts the fixed one", async () => {
    const good = await game();
    const bad = { ...good, fillBlanks: good.fillBlanks.map((f) => ({ ...f, answer: "Nonsense" })), story: good.story.slice(0, 2) };
    const calls: (string[] | undefined)[] = [];
    const provider: AiProvider = Object.assign(Object.create(demo), {
      generateResource: jest.fn(async (_k: string, _c: LessonContext, o: GenerateOptions): Promise<GeneratedResource> => {
        calls.push(o.problems);
        return { content: calls.length === 1 ? bad : good, usage: { model: "m", promptVersion: "game.v3", tokensIn: 1, tokensOut: 1 } };
      }),
    });
    const out = await generateWithRepair(provider, "GAME", ctx());
    expect(out.attempts).toBe(2);
    expect(calls[1]?.join(" ")).toMatch(/answer must be one of the options/);
    expect(calls[1]?.join(" ")).toMatch(/4 to 6 story pages/);
  });
});
