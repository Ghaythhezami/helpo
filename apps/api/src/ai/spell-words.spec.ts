import { postProcessGame, spellWordProblems, seededRng } from "./content";
import { DemoAiProvider } from "./demo.provider";

describe("Letter bloom words never trigger a whole-game repair", () => {
  it("post-processing drops an unusable word (13 letters, a space, no hint) and the rest still validates", async () => {
    const demo = new DemoAiProvider();
    const ctx = { title: "The water cycle", grade: 8, band: "NAVIGATOR", locale: "en", language: "English", durationMin: 45, standard: null, objectives: [], blueprint: null, sourceText: "water cycle", prompt: "water cycle" } as never;
    const base = (await demo.generateResource("GAME", ctx)).content as never as Parameters<typeof postProcessGame>[0];
    const game = {
      ...base,
      spellWords: [
        { word: "precipitation", hint: "Rain or snow" }, // 13 letters: was a repair with the stronger model
        { word: "water vapour", hint: "Gas" },
        { word: "cloud", hint: "" },
        { word: "evaporate", hint: "Turn into gas" },
        { word: "condense", hint: "Turn into drops" },
        { word: "runoff", hint: "Water flowing over land" },
      ],
    };
    const out = postProcessGame(game, seededRng(1));
    expect(out.spellWords.map((w) => w.word)).toEqual(["evaporate", "condense", "runoff"]);
    expect(spellWordProblems(out, true)).toEqual([]);
  });
});
