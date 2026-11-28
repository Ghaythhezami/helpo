import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { CONTENT_SCHEMAS } from "./content";

/**
 * Claude compiles each structured-output schema into a grammar and refuses one that is too large ("The compiled
 * grammar is too large"). The game schema sits near that limit: adding a described nullable field (anyOf + $ref)
 * once broke every game generation in production. These budgets fail the build before that can happen again.
 */
const unions = (kind: keyof typeof CONTENT_SCHEMAS) => {
  const s = JSON.stringify((zodOutputFormat(CONTENT_SCHEMAS[kind] as never) as unknown as { schema: unknown }).schema);
  return { anyOf: (s.match(/"anyOf"/g) ?? []).length, length: s.length };
};

describe("structured-output grammar budget", () => {
  it("the game schema keeps its unions and size under the measured safe budget", () => {
    const game = unions("GAME");
    expect(game.anyOf).toBeLessThanOrEqual(1);
    expect(game.length).toBeLessThanOrEqual(4300);
  });
  it("pair emoji and the nullable numbers compile to plain nullable types, not anyOf + $ref", () => {
    const s = JSON.stringify((zodOutputFormat(CONTENT_SCHEMAS.GAME as never) as unknown as { schema: unknown }).schema);
    expect(s).toContain('"emoji":{"type":["string","null"]}');
    expect(s).toContain('"gridSize":{"type":["number","null"]}');
    expect(s).toContain('"timeLimitSec":{"type":["number","null"]}');
  });
});

describe("numbers stay whole after generation", () => {
  it("rounds the time limit, the memory grid size and a story answer index", async () => {
    const { postProcessGame, seededRng } = await import("./content");
    const { DemoAiProvider } = await import("./demo.provider");
    const ctx = { title: "Volcanoes", grade: 8, band: "NAVIGATOR", locale: "en", language: "English", durationMin: 45, standard: null, objectives: [], blueprint: null, sourceText: "volcanoes", prompt: "volcanoes" } as never;
    const g = (await new DemoAiProvider().generateResource("GAME", ctx)).content as never as Parameters<typeof postProcessGame>[0];
    const story = [{ text: "A", question: "Q?", options: ["x", "y", "z"], answerIndex: 1.2 }];
    const out = postProcessGame({ ...g, timeLimitSec: 59.6, gridSize: 11.8, story }, seededRng(3));
    expect(out.timeLimitSec).toBe(60);
    expect(out.gridSize).toBe(12);
    const page = out.story[0];
    expect(Number.isInteger(page.answerIndex)).toBe(true);
    expect(page.options?.[page.answerIndex as number]).toBe("y");
  });
});
