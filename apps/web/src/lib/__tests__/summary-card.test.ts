import type { Blueprint, CardsContent } from "@helpo/shared";
import { bigIdeaOf, clip, firstSentences, hasSummary, isTeacherFraming, sentencesOf, summaryCardOf } from "../summary-card";

const bp: Blueprint = {
  title: "Renewable energy",
  subject: "Science",
  gradeLevel: "Grade 8",
  language: "en",
  summary: "Renewable energy comes from sources that refill naturally. Solar, wind and hydro turn natural motion or light into electricity. Each has pros and cons.",
  standard: null,
  objectives: [{ code: "O1", text: "Explain how a wind turbine makes electricity.", bloom: "understand", sourcePage: null }],
  keyConcepts: Array.from({ length: 8 }, (_, i) => ({ name: `Concept ${i + 1}`, definition: `Definition ${i + 1}`, sourcePage: null })),
  vocabulary: Array.from({ length: 9 }, (_, i) => ({ term: `Term ${i + 1}`, meaning: `Meaning ${i + 1}` })),
  processes: [{ name: "One step", steps: ["only"] }, { name: "How hydro works", steps: ["Water is stored", "Water falls", "Turbine spins", "Generator makes electricity"] }],
  relations: [],
  commonMisconceptions: ["Renewable means no environmental impact.", "Wind turbines work without wind.", "Third one"],
  difficulty: "medium",
  suggestedGameType: "sorting",
};

describe("summary card (one page, no extra AI request)", () => {
  it("builds from the blueprint with tight limits", () => {
    const card = summaryCardOf({ title: "Powering the planet", blueprint: bp, cards: null, objectives: [] });
    expect(card.meta).toBe("Grade 8 · Science");
    expect(card.bigIdea).toBe("Renewable energy comes from sources that refill naturally. Solar, wind and hydro turn natural motion or light into electricity.");
    expect(card.keyIdeas).toHaveLength(5);
    expect(card.words).toHaveLength(6);
    expect(card.steps?.name).toBe("How hydro works"); // the first process with at least two steps
    expect(card.watchOut).toHaveLength(2);
    expect(card.goals).toEqual(["Explain how a wind turbine makes electricity."]);
    expect(hasSummary(card)).toBe(true);
  });

  it("falls back to the flash cards for an older kit without a blueprint", () => {
    const cards: CardsContent = {
      cards: [
        { front: "What is solar power?", back: "Electricity from sunlight.", emoji: null, tag: "concept", concept: "solar", objectiveCode: "O1" },
        { front: "Turbine", back: "A machine that spins to make power.", emoji: null, tag: "vocabulary", concept: "turbine", objectiveCode: "O1" },
        { front: "Hydro", back: "Power from moving water.", emoji: null, tag: "fact", concept: "hydro", objectiveCode: "O1" },
      ],
    };
    const card = summaryCardOf({ title: "T", blueprint: null, cards, objectives: [] });
    expect(card.bigIdea).toBe("Electricity from sunlight.");
    expect(card.keyIdeas).toEqual([{ name: "Hydro", text: "Power from moving water." }]);
    expect(card.words).toEqual([{ term: "Turbine", meaning: "A machine that spins to make power." }]);
    expect(card.steps).toBeNull();
    expect(hasSummary(summaryCardOf({ title: "T", blueprint: null, cards: { cards: [] }, objectives: [] }))).toBe(false);
  });

  it("the big idea states the content, not the teacher framing", () => {
    const text = "This 45-minute lesson introduces renewable energy. Students will compare three sources. Renewable sources refill naturally. Wind turbines turn moving air into electricity. Extra.";
    expect(bigIdeaOf(text)).toBe("Renewable sources refill naturally. Wind turbines turn moving air into electricity.");
    expect(bigIdeaOf("This lesson is short.")).toBe("This lesson is short."); // nothing else to say: keep it
    expect(bigIdeaOf("في هذا الدرس نتعرف على الماء. الماء يتبخر بالحرارة.")).toBe("الماء يتبخر بالحرارة.");
    expect(isTeacherFraming("Learners explore the cycle.")).toBe(true);
    expect(isTeacherFraming("Students are often surprised by this.")).toBe(false); // not a framing verb
    expect(isTeacherFraming("The following lesson covers the water cycle.")).toBe(true);
    expect(isTeacherFraming("The sun heats water in oceans and lakes.")).toBe(false);
    expect(sentencesOf("No end mark here")).toEqual(["No end mark here"]);
    expect(sentencesOf("  ")).toEqual([]);
  });

  it("clips at a word boundary and keeps whole sentences (Arabic question mark too)", () => {
    expect(clip("short", 10)).toBe("short");
    expect(clip("one two three four five six", 14)).toBe("one two three…");
    expect(firstSentences("ما الطاقة؟ هي القدرة. ثالثة.", 2)).toBe("ما الطاقة؟ هي القدرة.");
  });
});
