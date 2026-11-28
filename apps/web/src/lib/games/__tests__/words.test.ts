import { fillReducer, fillResult, fitOptions, initFillBlank, textDir, wordLevel, WORDS_ITEMS, type FillContent, type FillState } from "../fillblank";
import { initSentence, sentenceReducer, sentenceResult, type SentenceContent, type SentenceState } from "../sentence";
import { initStory, storyCheckpoints, storyReducer, storyResult, STORY_MAX_PAGES, type StoryContent, type StoryState } from "../story";
import { initLetters, lettersReducer, lettersResult, splitLetters, type LettersState } from "../letters";

const fills: FillContent[] = [
  { sentence: "Plants make food using ___ and water.", answer: "sunlight", options: ["sunlight", "candy", "plastic", "sand", "salt"] },
  { sentence: "The ___ takes in water.", answer: "root", options: ["root", "flower", "seed"] },
  { sentence: "Leaves hold green ___", answer: "chlorophyll", options: ["chlorophyll", "sand"] },
  { sentence: "Plants give out ___.", answer: "oxygen", options: ["oxygen", "smoke", "sound"] },
  { sentence: "A ___ starts a new plant.", answer: "seed", options: ["seed", "rock"] },
  { sentence: "Water goes ___ the stem.", answer: "up", options: ["up", "down"] },
];

describe("shared word-game helpers", () => {
  it("maps the band to a level (Explorer easy, Navigator normal, Studio hard)", () => {
    expect(wordLevel(undefined, false)).toBe("normal");
    expect(wordLevel("NAVIGATOR", false)).toBe("normal");
    expect(wordLevel("STUDIO", false)).toBe("hard");
    expect(wordLevel("EXPLORER", false)).toBe("easy");
    expect(wordLevel(undefined, true)).toBe("easy");
    expect(WORDS_ITEMS).toEqual({ easy: 3, normal: 4, hard: 5 });
  });

  it("reads the direction from the script", () => {
    expect(textDir("Plants")).toBe("ltr");
    expect(textDir("النباتات تصنع غذاءها")).toBe("rtl");
  });

  it("fitOptions keeps the answer, drops duplicates, trims and pads", () => {
    const base = fitOptions("a", ["a", "b", "b", " ", "c", "d"], [], { max: 3, padTo: 0 }, "s");
    expect(base).toHaveLength(3);
    expect(base).toContain("a");
    const padded = fitOptions("a", ["a", "b"], ["a", "b", "x", "y"], { max: 4, padTo: 4 }, "s");
    expect([...padded].sort()).toEqual(["a", "b", "x", "y"]);
  });
});

describe("fill the gap", () => {
  const play = (state: FillState, ...picks: string[]) => picks.reduce((s, option) => fillReducer(s, { type: "pick", option }), state);

  it("builds items per level: easy 3 options, normal up to 4, hard padded to 4", () => {
    const easy = initFillBlank(fills, "s", "easy");
    expect(easy.items).toHaveLength(3);
    expect(easy.items[0].options).toHaveLength(3);
    expect(easy.items[0].options).toContain("sunlight");
    const normal = initFillBlank(fills, "s", "normal");
    expect(normal.items).toHaveLength(4);
    expect(normal.items[0].options).toHaveLength(4);
    expect(normal.items[2].options).toHaveLength(2);
    const hard = initFillBlank(fills, "s", "hard");
    expect(hard.items).toHaveLength(5);
    expect(hard.items[2].options).toHaveLength(4);
    expect(hard.items[0].before).toBe("Plants make food using ");
    expect(hard.items[0].after).toBe(" and water.");
    expect(hard.items[2].after).toBe("");
  });

  it("puts the sentence before the gap when there is none, and skips empty items", () => {
    const s = initFillBlank([{ sentence: "No gap here", answer: "x", options: ["x", "y"] }, { sentence: "", answer: "z", options: [] }, { sentence: "s", answer: " ", options: [] }]);
    expect(s.items).toHaveLength(1);
    expect(s.items[0].before).toBe("No gap here ");
    expect(initFillBlank(undefined).finished).toBe(true);
    expect(fillReducer(initFillBlank(undefined), { type: "next" }).finished).toBe(true);
  });

  it("a wrong try, a hint, then the right word counts as retried and costs one try and one hint", () => {
    let s = initFillBlank(fills.slice(0, 2), "s", "normal");
    s = play(s, "candy");
    expect(s.wrongTries).toBe(1);
    expect(s.message).toEqual({ kind: "wrong", label: "candy" });
    expect(play(s, "candy")).toBe(s);
    s = fillReducer(s, { type: "hint" });
    expect(s.hintsUsed).toBe(1);
    expect(s.removed).toHaveLength(1);
    expect(play(s, s.removed[0])).toBe(s);
    s = play(s, "sunlight");
    expect(s).toMatchObject({ done: true, retried: 1, firstTry: 0, combo: 0, xp: 5, gain: 5 });
    expect(fillReducer(s, { type: "hint" })).toBe(s);
    expect(play(s, "sand")).toBe(s);
    s = fillReducer(s, { type: "next" });
    expect(s).toMatchObject({ index: 1, done: false, tried: [], removed: [], message: { kind: "start" } });
    s = play(s, "root");
    expect(s.finished).toBe(true);
    expect(s.message).toEqual({ kind: "finished" });
    expect(fillResult(s)).toEqual({ total: 2, firstTryCorrect: 1, retriedCorrect: 1, wrongTries: 1, hintsUsed: 1 });
    expect(fillReducer(s, { type: "pick", option: "x" })).toBe(s);
  });

  it("builds a combo of first-try answers and ignores next before the answer", () => {
    let s = initFillBlank(fills, "s", "normal");
    expect(fillReducer(s, { type: "next" })).toBe(s);
    s = fillReducer(play(s, "sunlight"), { type: "next" });
    s = play(s, "root");
    expect(s.combo).toBe(2);
    expect(s.bestCombo).toBe(2);
    expect(s.message).toMatchObject({ kind: "right", retry: false });
    s = fillReducer(s, { type: "next" });
    s = play(s, "sand");
    expect(s.combo).toBe(0);
    expect(s.bestCombo).toBe(2);
    expect(fillReducer(s, { type: "next" })).toBe(s);
  });

  it("says there is nothing left to take away once only the answer remains", () => {
    let s = initFillBlank([fills[4]], "s", "normal");
    s = fillReducer(s, { type: "hint" });
    expect(s.removed).toEqual(["rock"]);
    s = fillReducer(s, { type: "hint" });
    expect(s.message).toEqual({ kind: "nohint" });
    expect(s.hintsUsed).toBe(1);
  });
});

const builds: SentenceContent[] = [
  { words: ["Plants", "make", "food"], distractors: ["eat", "sing"] },
  { words: ["Roots", "take", "water"], distractors: ["sing"] },
  { words: ["Leaves", "catch", "sun", "light"], distractors: [] },
  { words: ["the", "the"], distractors: [] },
  { words: ["One"], distractors: [] },
];

describe("sentence builder", () => {
  const idOf = (s: SentenceState, text: string, skip = 0) => s.items[s.index].tiles.filter((t) => t.text === text)[skip].id;
  const put = (s: SentenceState, ...words: string[]) => words.reduce((acc, w) => sentenceReducer(acc, { type: "place", id: idOf(acc, w, acc.placed.map((id) => acc.items[acc.index].tiles.find((t) => t.id === id)?.text).filter((x) => x === w).length) }), s);

  it("adds distractor tiles by level (easy none, normal one, hard all plus a borrowed word)", () => {
    expect(initSentence(builds, "s", "easy").items[0].tiles).toHaveLength(3);
    expect(initSentence(builds, "s", "normal").items[0].tiles).toHaveLength(4);
    const hard = initSentence(builds, "s", "hard");
    expect(hard.items[0].tiles).toHaveLength(6);
    expect(hard.items[3 - 1].tiles.length).toBeGreaterThanOrEqual(4);
    expect(initSentence(builds, "s", "hard").items).toHaveLength(4);
    expect(initSentence(undefined).finished).toBe(true);
  });

  it("places, takes back, undoes and clears words, ignoring bad moves", () => {
    let s = initSentence(builds.slice(0, 1), "s", "normal");
    s = put(s, "make", "Plants");
    expect(s.placed).toHaveLength(2);
    expect(sentenceReducer(s, { type: "place", id: s.placed[0] })).toBe(s);
    expect(sentenceReducer(s, { type: "place", id: 99 })).toBe(s);
    s = sentenceReducer(s, { type: "take", slot: 0 });
    expect(s.placed).toHaveLength(1);
    expect(sentenceReducer(s, { type: "take", slot: 5 })).toBe(s);
    s = sentenceReducer(s, { type: "undo" });
    expect(s.placed).toHaveLength(0);
    expect(sentenceReducer(s, { type: "undo" })).toBe(s);
    expect(sentenceReducer(s, { type: "clear" })).toBe(s);
    s = put(s, "make", "Plants", "food");
    expect(sentenceReducer(s, { type: "place", id: idOf(s, "eat") })).toBe(s);
    expect(sentenceReducer(s, { type: "clear" }).placed).toEqual([]);
  });

  it("check: incomplete is free, wrong counts one try and marks the slots, edits clear the marks", () => {
    let s = initSentence(builds.slice(0, 2), "s", "normal");
    s = sentenceReducer(s, { type: "check" });
    expect(s.message).toEqual({ kind: "incomplete" });
    expect(s.wrongTries).toBe(0);
    s = put(s, "make", "Plants", "food");
    s = sentenceReducer(s, { type: "check" });
    expect(s).toMatchObject({ wrongTries: 1, misses: 1, wrongSlots: [0, 1], combo: 0, message: { kind: "wrong", right: 1, total: 3 } });
    s = sentenceReducer(s, { type: "undo" });
    expect(s.wrongSlots).toEqual([]);
    expect(s.message).toEqual({ kind: "start" });
  });

  it("hint keeps the correct start, drops the rest and places the next word", () => {
    let s = initSentence(builds.slice(0, 1), "s", "normal");
    s = put(s, "Plants", "food");
    s = sentenceReducer(s, { type: "hint" });
    expect(s.hintsUsed).toBe(1);
    expect(s.message).toEqual({ kind: "hint", word: "make" });
    expect(s.placed).toHaveLength(2);
    s = put(s, "food");
    expect(sentenceReducer(s, { type: "hint" }).message).toEqual({ kind: "nohint" });
    expect(sentenceReducer(s, { type: "hint" }).hintsUsed).toBe(1);
  });

  it("finishes with first-try and retried counts, combo and result", () => {
    let s = initSentence(builds.slice(0, 2), "s", "easy");
    s = put(s, "Plants", "make", "food");
    s = sentenceReducer(s, { type: "check" });
    expect(s).toMatchObject({ done: true, firstTry: 1, combo: 1, xp: 10, gain: 10, message: { kind: "right", retry: false } });
    expect(sentenceReducer(s, { type: "place", id: 0 })).toBe(s);
    expect(sentenceReducer(s, { type: "take", slot: 0 })).toBe(s);
    expect(sentenceReducer(s, { type: "check" })).toBe(s);
    expect(sentenceReducer(s, { type: "hint" })).toBe(s);
    s = sentenceReducer(s, { type: "next" });
    expect(s).toMatchObject({ index: 1, placed: [], misses: 0, done: false });
    s = put(s, "take", "Roots", "water");
    s = sentenceReducer(s, { type: "check" });
    s = sentenceReducer(s, { type: "clear" });
    s = put(s, "Roots", "take", "water");
    s = sentenceReducer(s, { type: "check" });
    expect(s.finished).toBe(true);
    expect(s.message).toEqual({ kind: "finished" });
    expect(sentenceResult(s)).toEqual({ total: 2, firstTryCorrect: 1, retriedCorrect: 1, wrongTries: 1, hintsUsed: 0 });
    expect(sentenceReducer(s, { type: "next" })).toBe(s);
    expect(sentenceReducer(initSentence(builds.slice(0, 1), "s", "easy"), { type: "next" }).index).toBe(0);
  });

  it("handles repeated words by tile, not by text", () => {
    let s = initSentence([builds[3]], "s", "easy");
    s = put(s, "the", "the");
    expect(s.placed).toHaveLength(2);
    expect(sentenceReducer(s, { type: "check" }).done).toBe(true);
  });
});

const pages: StoryContent[] = [
  { text: "Mia planted a seed.", question: "What did Mia give the seed?", options: ["Water", "Candy", "Paint"], answerIndex: 0 },
  { text: "A shoot came up.", question: null, options: null, answerIndex: null },
  { text: "Leaves catch light.", question: "What do leaves catch?", options: ["Light", "Rain boots", "Wind songs", "Dust", "Sand"], answerIndex: 0 },
  { text: "Broken question.", question: "Which?", options: ["A", "B"], answerIndex: 7 },
  { text: "   ", question: null, options: null, answerIndex: null },
];

describe("story trail", () => {
  const go = (s: StoryState, ...a: Parameters<typeof storyReducer>[1][]) => a.reduce(storyReducer, s);

  it("builds pages per level and turns an unusable question into plain reading", () => {
    const hard = initStory(pages, "s", "hard");
    expect(hard.pages).toHaveLength(4);
    expect(hard.pages[0].options).toHaveLength(4);
    expect(hard.pages[1]).toMatchObject({ question: null, options: [], answer: null });
    expect(hard.pages[3].question).toBeNull();
    expect(initStory(pages, "s", "easy").pages[2].options).toHaveLength(3);
    expect(storyCheckpoints(hard)).toBe(2);
    expect(initStory(undefined).finished).toBe(true);
    expect(initStory(Array.from({ length: 12 }, (_, i) => ({ text: `p${i}`, question: null, options: null, answerIndex: null })), "s").pages).toHaveLength(STORY_MAX_PAGES);
  });

  it("walks read, ask and answered, with a wrong try and a hint on the way", () => {
    let s = initStory(pages.slice(0, 3), "s", "normal");
    expect(s.phase).toBe("read");
    expect(storyReducer(s, { type: "pick", option: "Water" })).toBe(s);
    expect(storyReducer(s, { type: "hint" })).toBe(s);
    s = go(s, { type: "continue" });
    expect(s).toMatchObject({ phase: "ask", message: { kind: "ask" } });
    expect(storyReducer(s, { type: "continue" })).toBe(s);
    s = go(s, { type: "pick", option: "Candy" });
    expect(s).toMatchObject({ wrongTries: 1, combo: 0, message: { kind: "wrong", label: "Candy" } });
    expect(storyReducer(s, { type: "pick", option: "Candy" })).toBe(s);
    expect(storyReducer(s, { type: "pick", option: "Nothing" })).toBe(s);
    s = go(s, { type: "hint" });
    expect(s).toMatchObject({ hintsUsed: 1, removed: ["Paint"] });
    expect(storyReducer(s, { type: "pick", option: "Paint" })).toBe(s);
    expect(go(s, { type: "hint" }).message).toEqual({ kind: "nohint" });
    s = go(s, { type: "pick", option: "Water" });
    expect(s).toMatchObject({ phase: "answered", retried: 1, xp: 5, gain: 5 });
    expect(storyReducer(s, { type: "hint" })).toBe(s);
    s = go(s, { type: "continue" });
    expect(s).toMatchObject({ index: 1, phase: "read", tried: [], removed: [] });
    s = go(s, { type: "continue" });
    expect(s.index).toBe(2);
    s = go(s, { type: "continue" }, { type: "pick", option: "Light" });
    expect(s).toMatchObject({ firstTry: 1, combo: 1 });
    s = go(s, { type: "continue" });
    expect(s.finished).toBe(true);
    expect(s.message).toEqual({ kind: "finished" });
    expect(storyResult(s)).toEqual({ total: 2, firstTryCorrect: 1, retriedCorrect: 1, wrongTries: 1, hintsUsed: 1 });
    expect(storyReducer(s, { type: "continue" })).toBe(s);
  });

  it("finishes after the last page when it has no question", () => {
    let s = initStory([pages[1]], "s", "easy");
    s = go(s, { type: "continue" });
    expect(s.finished).toBe(true);
    expect(storyResult(s).total).toBe(0);
  });
});

const spell = [
  { word: "root", hint: "It takes in water" },
  { word: "leaf", hint: "It makes food" },
  { word: "جذر", hint: "يمتص الماء" },
  { word: "a", hint: "too short" },
  { word: "two words", hint: "spaces" },
  { word: "stem", hint: "carries water" },
  { word: "seed", hint: "starts a plant" },
];

describe("letter bloom", () => {
  const idOf = (s: LettersState, ch: string, used: number[] = s.placed) => s.items[s.index].tiles.find((t) => t.ch === ch && !used.includes(t.id))!.id;
  const spellOut = (s: LettersState, word: string) => splitLetters(word).reduce((acc, ch) => lettersReducer(acc, { type: "place", id: idOf(acc, ch) }), s);

  it("splits words into whole letters, with or without Intl.Segmenter", () => {
    expect(splitLetters("root")).toEqual(["r", "o", "o", "t"]);
    expect(splitLetters("جذر")).toEqual(["ج", "ذ", "ر"]);
    expect(splitLetters("بَاب")).toEqual(["بَ", "ا", "ب"]);
    const intl = Intl as { Segmenter?: unknown };
    const saved = intl.Segmenter;
    intl.Segmenter = undefined;
    try {
      expect(splitLetters("جذر")).toEqual(["ج", "ذ", "ر"]);
    } finally {
      intl.Segmenter = saved;
    }
  });

  it("filters unusable words and adds one decoy letter on hard", () => {
    const easy = initLetters(spell, "s", "easy");
    expect(easy.items.map((i) => i.word)).toEqual(["root", "leaf", "جذر"]);
    expect(easy.items[0].tiles).toHaveLength(4);
    expect(easy.order).toHaveLength(4);
    const hard = initLetters(spell, "s", "hard");
    expect(hard.items).toHaveLength(5);
    expect(hard.items[0].tiles).toHaveLength(5);
    expect(hard.items[0].tiles.filter((t) => t.decoy)).toHaveLength(1);
    expect(hard.items[2].tiles.find((t) => t.decoy)?.ch).toMatch(/\p{Script=Arabic}/u);
    expect(initLetters(undefined).finished).toBe(true);
    expect(initLetters(undefined).order).toEqual([]);
  });

  it("places by tile or by typing, takes back, undoes, clears and shuffles deterministically", () => {
    let s = initLetters(spell.slice(0, 2), "s", "normal");
    s = lettersReducer(s, { type: "type", ch: "R" });
    expect(s.placed).toHaveLength(1);
    expect(lettersReducer(s, { type: "type", ch: "z" })).toBe(s);
    s = lettersReducer(s, { type: "type", ch: "o" });
    s = lettersReducer(s, { type: "type", ch: "o" });
    expect(lettersReducer(s, { type: "type", ch: "o" })).toBe(s);
    expect(lettersReducer(s, { type: "place", id: s.placed[0] })).toBe(s);
    expect(lettersReducer(s, { type: "place", id: 99 })).toBe(s);
    s = lettersReducer(s, { type: "place", id: idOf(s, "t") });
    expect(lettersReducer(s, { type: "type", ch: "t" })).toBe(s);
    expect(lettersReducer(s, { type: "place", id: 0 })).toBe(s);
    s = lettersReducer(s, { type: "take", slot: 1 });
    expect(s.placed).toHaveLength(3);
    expect(lettersReducer(s, { type: "take", slot: 9 })).toBe(s);
    s = lettersReducer(s, { type: "undo" });
    expect(s.placed).toHaveLength(2);
    s = lettersReducer(s, { type: "clear" });
    expect(lettersReducer(s, { type: "clear" })).toBe(s);
    expect(lettersReducer(s, { type: "undo" })).toBe(s);
    const a = lettersReducer(s, { type: "shuffle" });
    const b = lettersReducer(s, { type: "shuffle" });
    expect(a.order).toEqual(b.order);
    expect([...a.order].sort()).toEqual([0, 1, 2, 3]);
    expect(a.message).toEqual({ kind: "shuffled" });
  });

  it("check: incomplete is free, wrong marks the letters in the wrong place, right scores", () => {
    let s = initLetters(spell.slice(0, 2), "s", "normal");
    s = lettersReducer(s, { type: "check" });
    expect(s.message).toEqual({ kind: "incomplete" });
    s = spellOut(s, "toor");
    s = lettersReducer(s, { type: "check" });
    expect(s).toMatchObject({ wrongTries: 1, wrongSlots: [0, 3], message: { kind: "wrong", right: 2, total: 4 } });
    s = lettersReducer(s, { type: "clear" });
    expect(s.message).toEqual({ kind: "start" });
    s = spellOut(s, "root");
    s = lettersReducer(s, { type: "check" });
    expect(s).toMatchObject({ done: true, retried: 1, combo: 0, xp: 5, message: { kind: "right", word: "root", retry: true } });
    expect(lettersReducer(s, { type: "type", ch: "r" })).toBe(s);
    expect(lettersReducer(s, { type: "check" })).toBe(s);
    expect(lettersReducer(s, { type: "hint" })).toBe(s);
    expect(lettersReducer(s, { type: "shuffle" })).toBe(s);
    expect(lettersReducer(s, { type: "take", slot: 0 })).toBe(s);
    s = lettersReducer(s, { type: "next" });
    expect(s).toMatchObject({ index: 1, placed: [], misses: 0, shuffles: 0, done: false });
    s = lettersReducer(spellOut(s, "leaf"), { type: "check" });
    expect(s.finished).toBe(true);
    expect(s.message).toEqual({ kind: "finished", word: "leaf" });
    expect(lettersResult(s)).toEqual({ total: 2, firstTryCorrect: 1, retriedCorrect: 1, wrongTries: 1, hintsUsed: 0 });
    expect(lettersReducer(s, { type: "next" })).toBe(s);
    expect(lettersReducer(initLetters([spell[0]], "s", "easy"), { type: "next" }).index).toBe(0);
  });

  it("hint places the next correct letter and keeps the correct start", () => {
    let s = initLetters(spell.slice(0, 1), "s", "hard");
    s = lettersReducer(s, { type: "place", id: idOf(s, "o") });
    s = lettersReducer(s, { type: "hint" });
    expect(s).toMatchObject({ hintsUsed: 1, message: { kind: "hint", letter: "r" } });
    expect(s.placed).toHaveLength(1);
    s = spellOut(s, "oot");
    expect(lettersReducer(s, { type: "hint" }).message).toEqual({ kind: "nohint" });
    expect(lettersReducer(s, { type: "hint" }).hintsUsed).toBe(1);
  });

  it("works with Arabic letters as separate tiles in reading order", () => {
    let s = initLetters([{ word: "جذر", hint: "x" }], "s", "easy");
    expect(s.items[0].tiles.map((t) => t.ch).sort()).toEqual(["ج", "ذ", "ر"].sort());
    s = lettersReducer(s, { type: "type", ch: "ج" });
    s = lettersReducer(s, { type: "type", ch: "ذ" });
    s = lettersReducer(s, { type: "type", ch: "ر" });
    s = lettersReducer(s, { type: "check" });
    expect(s.finished).toBe(true);
  });
});
