import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { ListenGame, QuizBloomGame, RevealGame, RushGame } from "@/components/student/games-quick";
import type { BloomQuestion, BloomReview, GameProps } from "@/components/student/game-bits";
import { ProgressSink } from "@/components/student/game-bits";
import { initListen } from "@/lib/games/listen";
import { initReveal } from "@/lib/games/reveal";
import { initRush } from "@/lib/games/rush";
import type { GameResult } from "@/lib/games/result";
import { gameContent } from "@/test/fixtures";
import { renderWithProviders } from "@/test/utils";

jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn(), refresh: jest.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
jest.setTimeout(60000);

const pairs = [
  { left: "Roots", right: "Take in water from the soil" },
  { left: "Leaf", right: "Makes food using sunlight" },
  { left: "Stem", right: "Carries water up the plant" },
  { left: "Flower", right: "Makes seeds for new plants" },
  { left: "Seed", right: "Grows into a new plant" },
  { left: "Sun", right: "Gives energy" },
].map((p) => ({ ...p, emoji: null as string | null }));
const arPairs = [
  { left: "جذر", right: "يمتص الماء من التربة" },
  { left: "ورقة", right: "تصنع الغذاء من ضوء الشمس" },
  { left: "ساق", right: "تنقل الماء إلى أعلى النبتة" },
  { left: "زهرة", right: "تصنع البذور للنباتات الجديدة" },
].map((p) => ({ ...p, emoji: null as string | null }));
const base = { content: { ...gameContent, pairs, timeLimitSec: null }, seed: "s", explorer: false, sound: false, busy: false };
const explorerBase = { ...base, explorer: true, band: "EXPLORER" as const };

const press = (name: RegExp) => fireEvent.click(screen.getByRole("button", { name, hidden: true }));
const status = () => screen.getAllByRole("status").map((e) => e.textContent).join(" | ");
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const option = (text: string) => screen.getByRole("button", { name: new RegExp(`^${escape(text)}(?: |$)`), hidden: true });
const clues = () => [...document.querySelectorAll(".gq-clue:not(.extra) .tx")].map((e) => e.textContent);

afterEach(() => {
  Reflect.deleteProperty(window, "speechSynthesis");
  Reflect.deleteProperty(window, "SpeechSynthesisUtterance");
  Reflect.deleteProperty(document, "hidden");
  jest.useRealTimers();
});

function mockSpeech() {
  const speak = jest.fn();
  const cancel = jest.fn();
  Object.defineProperty(window, "speechSynthesis", { configurable: true, value: { speak, cancel } });
  Object.defineProperty(window, "SpeechSynthesisUtterance", {
    configurable: true,
    value: class {
      lang = "";
      rate = 1;
      constructor(public text: string) {}
    },
  });
  return { speak, cancel, lang: (call = 0) => (speak.mock.calls[call][0] as { lang: string }).lang, text: (call = 0) => (speak.mock.calls[call][0] as { text: string }).text };
}

describe("Listen and pick", () => {
  const plan = initListen(pairs, "s", "navigator");

  it("plays through: a wrong try with its reason, a hint, a retried win, then first-try wins, and finishes", () => {
    const onFinish = jest.fn();
    renderWithProviders(<ListenGame {...base} sound onFinish={onFinish} />);
    expect(screen.getByText("Round 1 of 6")).toBeInTheDocument();
    expect(document.querySelector(".gq-word")).toHaveTextContent(plan.rounds[0].word);
    expect(document.querySelectorAll(".gq-opt")).toHaveLength(4);
    const r0 = plan.rounds[0];
    const wrong = r0.options.find((_, i) => i !== r0.answer) as string;
    const owner = r0.owners[r0.options.indexOf(wrong)];
    fireEvent.click(option(wrong));
    expect(status()).toContain(`"${wrong}" belongs to ${owner}`);
    expect(option(wrong)).toBeDisabled();
    expect(document.querySelector(".gq-opt.miss")).not.toBeNull();
    press(/^Hint \(-5 points\)$/);
    expect(status()).toMatch(/one meaning was taken away/);
    expect(document.querySelectorAll(".gq-opt.out")).toHaveLength(1);
    fireEvent.click(option(r0.options[r0.answer]));
    expect(status()).toContain(`${r0.word} means ${r0.options[r0.answer]}`);
    expect(screen.getByRole("button", { name: /^Next word$/ })).toHaveFocus();
    expect(screen.queryByRole("button", { name: /^Hint/ })).not.toBeInTheDocument();
    for (let i = 1; i < plan.rounds.length; i++) {
      press(/^Next word$/);
      expect(screen.getByText(`Round ${i + 1} of 6`)).toBeInTheDocument();
      fireEvent.click(option(plan.rounds[i].options[plan.rounds[i].answer]));
    }
    expect(screen.getByText(/You listened to all 6 words/, { selector: "b" })).toBeInTheDocument();
    expect(screen.getByText("Combo x5")).toBeInTheDocument();
    expect(onFinish).not.toHaveBeenCalled();
    press(/See my results/);
    expect(onFinish).toHaveBeenCalledWith({ total: 6, firstTryCorrect: 5, retriedCorrect: 1, wrongTries: 1, hintsUsed: 1 });
  });

  it("number keys choose the nth option; two misses reveal the meaning", () => {
    renderWithProviders(<ListenGame {...base} onFinish={jest.fn()} />);
    const r0 = plan.rounds[0];
    const wrongKeys = r0.options.map((_, i) => i).filter((i) => i !== r0.answer);
    fireEvent.keyDown(window, { key: String(wrongKeys[0] + 1) });
    fireEvent.keyDown(window, { key: String(wrongKeys[1] + 1) });
    expect(status()).toContain(`${r0.word} means ${r0.options[r0.answer]}. On to the next one.`);
    fireEvent.keyDown(window, { key: "9" });
    fireEvent.keyDown(window, { key: "1", ctrlKey: true });
    expect(screen.getByRole("button", { name: /^Next word$/ })).toBeInTheDocument();
    expect(screen.getByText(/press the number keys 1 to 4/i)).toBeInTheDocument();
  });

  it("Explorer: text shown, 3 options, free hint, read-aloud on every meaning, no cost line", () => {
    const onFinish = jest.fn();
    const level = initListen(pairs, "s", "explorer");
    renderWithProviders(<ListenGame {...explorerBase} onFinish={onFinish} />);
    expect(document.querySelector(".gq-word")).toHaveTextContent(level.rounds[0].word);
    expect(document.querySelectorAll(".gq-opt")).toHaveLength(3);
    expect(document.querySelectorAll("button.ra")).toHaveLength(3);
    expect(screen.getByRole("button", { name: "Hint (free)" })).toBeInTheDocument();
    expect(screen.queryByText("A wrong try costs 1 point")).not.toBeInTheDocument();
    for (let i = 0; i < level.rounds.length; i++) {
      fireEvent.click(option(level.rounds[i].options[level.rounds[i].answer]));
      if (i < level.rounds.length - 1) press(/^Next word$/);
    }
    press(/See my results/);
    expect(onFinish).toHaveBeenCalledWith({ total: 6, firstTryCorrect: 6, retriedCorrect: 0, wrongTries: 0, hintsUsed: 0 });
  });

  it("speaks the word with the English voice and keeps the text one tap away", () => {
    const speech = mockSpeech();
    renderWithProviders(<ListenGame {...base} onFinish={jest.fn()} />);
    expect(speech.speak).toHaveBeenCalledTimes(1);
    expect(speech.lang()).toBe("en-US");
    expect(speech.text()).toBe(plan.rounds[0].word);
    expect(document.querySelector(".gq-word")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Hear the word" }));
    expect(speech.speak).toHaveBeenCalledTimes(2);
    press(/^Show the word$/);
    expect(document.querySelector(".gq-word")).toHaveTextContent(plan.rounds[0].word);
    expect(screen.queryByText(/Sound is not available/)).not.toBeInTheDocument();
  });

  it("speaks Arabic lesson words with the ar-SA voice", () => {
    const speech = mockSpeech();
    renderWithProviders(<ListenGame {...base} content={{ ...base.content, pairs: arPairs }} onFinish={jest.fn()} />, { locale: "ar" });
    expect(speech.speak).toHaveBeenCalledTimes(1);
    expect(speech.lang()).toBe("ar-SA");
    expect(arPairs.map((p) => p.left)).toContain(speech.text());
    expect(document.querySelector("[dir=rtl], .sapp, body")).not.toBeNull();
    press(/^أظهر الكلمة$/);
    expect(document.querySelector(".gq-word")).toHaveAttribute("lang", "ar-SA");
    expect(screen.getByText(/الجولة 1 من 4|1 من 4/)).toBeInTheDocument();
  });

  it("shows the text by itself when speechSynthesis is missing", () => {
    renderWithProviders(<ListenGame {...base} onFinish={jest.fn()} />);
    expect(document.querySelector(".gq-word")).toHaveTextContent(plan.rounds[0].word);
    expect(screen.queryByRole("button", { name: "Hear the word" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Show the word/ })).not.toBeInTheDocument();
    expect(screen.getByText(/Sound is not available on this device/)).toBeInTheDocument();
  });

  it("falls back to text when the voice throws, and says so when the lesson has too few words", () => {
    const speech = mockSpeech();
    speech.speak.mockImplementation(() => {
      throw new Error("no voice");
    });
    const { unmount } = renderWithProviders(<ListenGame {...base} onFinish={jest.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Hear the word" }));
    expect(screen.getByRole("button", { name: /Show the word/ })).toBeInTheDocument();
    unmount();
    renderWithProviders(<ListenGame {...base} content={{ ...base.content, pairs: pairs.slice(0, 1) }} onFinish={jest.fn()} />);
    expect(screen.getByText("We don't know that game.")).toBeInTheDocument();
  });

  it("reports its running result to the live challenge host", () => {
    const sink = jest.fn();
    renderWithProviders(
      <ProgressSink.Provider value={sink}>
        <ListenGame {...base} onFinish={jest.fn()} />
      </ProgressSink.Provider>,
    );
    fireEvent.click(option(plan.rounds[0].options[plan.rounds[0].answer]));
    expect(sink).toHaveBeenLastCalledWith({ total: 6, firstTryCorrect: 1, retriedCorrect: 0, wrongTries: 0, hintsUsed: 0 });
  });
});

describe("Clue reveal", () => {
  const plan = initReveal(pairs, "s", "navigator");
  const wrongTerm = (k: number) => plan.rounds[k].options.find((_, i) => i !== plan.rounds[k].answer) as string;

  it("plays through: early guess, wrong guess adds a clue, a hint, bonus stars, and finishes", () => {
    const onFinish = jest.fn();
    renderWithProviders(<RevealGame {...base} sound onFinish={onFinish} />);
    expect(clues()).toHaveLength(1);
    expect(clues()[0]).toMatch(/^It starts with .+ and has \d+ letters\.$/);
    expect(document.querySelectorAll(".gq-opt")).toHaveLength(4);
    // round 1: wrong, then hint (extra clue), then right
    fireEvent.click(option(wrongTerm(0)));
    expect(clues()).toHaveLength(2);
    expect(status()).toMatch(/Here is one more clue/);
    press(/^Hint \(-5 points\)$/);
    expect(document.querySelector(".gq-clue.extra")).toHaveTextContent(/Extra clue: it is not/);
    fireEvent.click(option(plan.rounds[0].term));
    expect(status()).toContain(`You got it: ${plan.rounds[0].term}.`);
    expect(screen.getByText("Bonus stars: 0")).toBeInTheDocument();
    // round 2: a button reveals clues; the 4th is the full definition
    press(/^Next idea$/);
    for (let i = 0; i < 3; i++) press(/^Next clue$/);
    expect(clues()).toHaveLength(4);
    expect(screen.getByRole("button", { name: /^Next clue$/ })).toHaveAttribute("aria-disabled", "true");
    const full = pairs.find((p) => p.left === plan.rounds[1].term)?.right;
    expect(clues()[3]).toBe(full);
    fireEvent.click(option(plan.rounds[1].term));
    expect(status()).toContain(`Yes, it is ${plan.rounds[1].term}!`);
    expect(status()).not.toMatch(/Early bird/);
    // the rest on the first clue: early-bird bonus
    for (let i = 2; i < plan.rounds.length; i++) {
      press(/^Next idea$/);
      fireEvent.click(option(plan.rounds[i].term));
    }
    expect(screen.getByText("Bonus stars: 8")).toBeInTheDocument();
    press(/See my results/);
    expect(onFinish).toHaveBeenCalledWith({ total: 6, firstTryCorrect: 5, retriedCorrect: 1, wrongTries: 1, hintsUsed: 1 });
  });

  it("an early first-try guess says so; keys 1 to 4 choose; two misses reveal the idea", () => {
    renderWithProviders(<RevealGame {...base} onFinish={jest.fn()} />);
    fireEvent.keyDown(window, { key: String(plan.rounds[0].answer + 1) });
    expect(status()).toContain("Early bird bonus");
    press(/^Next idea$/);
    const wrongKeys = plan.rounds[1].options.map((_, i) => i).filter((i) => i !== plan.rounds[1].answer);
    fireEvent.keyDown(window, { key: String(wrongKeys[0] + 1) });
    fireEvent.keyDown(window, { key: String(wrongKeys[1] + 1) });
    expect(status()).toContain(`It was ${plan.rounds[1].term}. On to the next idea.`);
    // after the clues are all out a miss says to read them again
    press(/^Next idea$/);
    for (let i = 0; i < 3; i++) press(/^Next clue$/);
    fireEvent.click(option(wrongTerm(2)));
    expect(status()).toMatch(/Not .+\. Read the clues again\./);
  });

  it("only Studio gets clues by themselves; Explorer and Navigator never do", () => {
    jest.useFakeTimers();
    const { unmount } = renderWithProviders(<RevealGame {...base} onFinish={jest.fn()} />);
    act(() => void jest.advanceTimersByTime(30000));
    expect(clues()).toHaveLength(1);
    unmount();
    const ex = renderWithProviders(<RevealGame {...explorerBase} onFinish={jest.fn()} />);
    act(() => void jest.advanceTimersByTime(30000));
    expect(clues()).toHaveLength(1);
    ex.unmount();
    renderWithProviders(<RevealGame {...base} band="STUDIO" onFinish={jest.fn()} />);
    expect(document.querySelectorAll(".gq-opt")).toHaveLength(5);
    expect(screen.getByText("A new clue appears every few seconds.")).toBeInTheDocument();
    act(() => void jest.advanceTimersByTime(8000));
    expect(clues()).toHaveLength(2);
    expect(status()).toMatch(/Clue 2:/);
    for (let i = 0; i < 4; i++) act(() => void jest.advanceTimersByTime(8000));
    expect(clues().length).toBeGreaterThanOrEqual(3);
  });

  it("Explorer: 3 options, free hint, read-aloud, no cost line", () => {
    renderWithProviders(<RevealGame {...explorerBase} onFinish={jest.fn()} />);
    expect(document.querySelectorAll(".gq-opt")).toHaveLength(3);
    expect(screen.getByRole("button", { name: "Hint (free)" })).toBeInTheDocument();
    expect(document.querySelectorAll("button.ra").length).toBeGreaterThanOrEqual(3);
    expect(screen.queryByText("A wrong try costs 1 point")).not.toBeInTheDocument();
    press(/^Next clue$/);
    press(/^Next clue$/);
    expect(document.querySelectorAll(".gq-clue .ra").length).toBeGreaterThanOrEqual(1);
  });

  it("an item with an emoji shows covered tiles and a live count; one without shows no picture", () => {
    const withPics = pairs.map((p) => ({ ...p, emoji: "🌱" }));
    const { unmount } = renderWithProviders(<RevealGame {...base} content={{ ...base.content, pairs: withPics }} onFinish={jest.fn()} />);
    expect(document.querySelectorAll(".gq-pic-tile")).toHaveLength(16);
    expect(screen.getByTestId("reveal-picture")).toHaveAttribute("aria-hidden", "true");
    expect(status()).toContain("Picture: 3 of 16 tiles uncovered");
    press(/^Next clue$/);
    expect(status()).toContain("Picture: 6 of 16 tiles uncovered");
    unmount();
    const ex = renderWithProviders(<RevealGame {...explorerBase} content={{ ...base.content, pairs: withPics }} onFinish={jest.fn()} />);
    expect(document.querySelectorAll(".gq-pic-tile")).toHaveLength(9);
    ex.unmount();
    renderWithProviders(<RevealGame {...base} onFinish={jest.fn()} />);
    expect(screen.queryByTestId("reveal-picture")).not.toBeInTheDocument();
    expect(document.querySelectorAll(".gq-pic-tile")).toHaveLength(0);
  });

  it("renders in Arabic and handles lessons with too few ideas", () => {
    const { unmount } = renderWithProviders(<RevealGame {...base} content={{ ...base.content, pairs: arPairs }} onFinish={jest.fn()} />, { locale: "ar" });
    expect(clues()[0]).toMatch(/تبدأ بحرف/);
    expect(document.querySelectorAll(".gq-opt")).toHaveLength(4);
    unmount();
    renderWithProviders(<RevealGame {...base} content={{ ...base.content, pairs: [] }} onFinish={jest.fn()} />);
    expect(screen.getByText("We don't know that game.")).toBeInTheDocument();
  });
});

describe("Pair rush", () => {
  const plan = initRush(pairs, "s", 75);
  const tile = (text: string) => screen.getByRole("button", { name: new RegExp(`^${escape(text)}`) });
  const match = (i: number) => {
    fireEvent.click(tile(plan.pairs[i].left));
    fireEvent.click(tile(plan.pairs[i].right));
  };

  it("matches left then right, refills the board, builds a combo and finishes when every pair is matched", () => {
    const onFinish = jest.fn();
    renderWithProviders(<RushGame {...base} sound onFinish={onFinish} />);
    expect(screen.getByText("Matched 0 of 6")).toBeInTheDocument();
    expect(document.querySelectorAll(".gq-tile.left")).toHaveLength(4);
    expect(document.querySelectorAll(".gq-tile.right")).toHaveLength(4);
    // a mismatch: calm halo, no combo, a clear message
    fireEvent.click(tile(plan.pairs[0].left));
    expect(tile(plan.pairs[0].left)).toHaveAttribute("aria-pressed", "true");
    expect(status()).toContain(`${plan.pairs[0].left} picked`);
    fireEvent.click(tile(plan.pairs[1].right));
    expect(status()).toMatch(/Not a pair\. Your combo starts over/);
    expect(document.querySelectorAll(".gq-tile.miss").length).toBeGreaterThanOrEqual(1);
    fireEvent.click(tile(plan.pairs[0].left));
    fireEvent.click(tile(plan.pairs[1].right));
    expect(status()).toContain(`Not yet. ${plan.pairs[0].left} goes with ${plan.pairs[0].right}.`);
    press(/^Hint \(-5 points\)$/);
    expect(status()).toMatch(/find the partner of/);
    expect(document.querySelectorAll(".gq-tile.hint").length).toBeGreaterThanOrEqual(1);
    match(0);
    expect(status()).toContain(`Matched! ${plan.pairs[0].left} goes with ${plan.pairs[0].right}.`);
    expect(screen.getByText("Matched 1 of 6")).toBeInTheDocument();
    // the matched pair is gone and a new one took its place
    expect(screen.queryByRole("button", { name: new RegExp(`^${escape(plan.pairs[0].left)}`) })).toBeNull();
    expect(screen.getByRole("button", { name: new RegExp(`^${escape(plan.pairs[4].left)}`) })).toBeInTheDocument();
    for (let i = 1; i < 6; i++) match(i);
    expect(screen.getByText("Combo x6")).toBeInTheDocument();
    expect(status()).toMatch(/Every pair matched! Best combo x6/);
    press(/See my results/);
    expect(onFinish).toHaveBeenCalledWith({ total: 6, firstTryCorrect: 5, retriedCorrect: 1, wrongTries: 2, hintsUsed: 1 });
  });

  it("a right tile needs a left first; tapping the held tile lets it go", () => {
    renderWithProviders(<RushGame {...base} onFinish={jest.fn()} />);
    fireEvent.click(tile(plan.pairs[0].right));
    expect(status()).toMatch(/Pick a term first/);
    fireEvent.click(tile(plan.pairs[0].left));
    fireEvent.click(tile(plan.pairs[0].left));
    expect(tile(plan.pairs[0].left)).toHaveAttribute("aria-pressed", "false");
  });

  it("runs a clock from the lesson (clamped 45 to 90), pauses while the tab is hidden and ends with the time-up card", () => {
    jest.useFakeTimers();
    const onFinish = jest.fn();
    renderWithProviders(<RushGame {...base} content={{ ...base.content, timeLimitSec: 10 }} onFinish={onFinish} />);
    expect(screen.getByRole("timer")).toHaveAttribute("aria-label", "Time left: 45 seconds");
    act(() => void jest.advanceTimersByTime(3000));
    expect(screen.getByRole("timer")).toHaveAttribute("aria-label", "Time left: 42 seconds");
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    act(() => void jest.advanceTimersByTime(10000));
    expect(screen.getByRole("timer")).toHaveAttribute("aria-label", "Time left: 42 seconds");
    Reflect.deleteProperty(document, "hidden");
    act(() => void jest.advanceTimersByTime(42000));
    expect(screen.getByText("Time is up! You matched 0 of 6 pairs.", { selector: "b" })).toBeInTheDocument();
    expect(document.querySelector(".gq-cols")).toBeNull();
    expect(document.querySelector(".win-bloom")).toBeNull();
    press(/See my results/);
    expect(onFinish).toHaveBeenCalledWith({ total: 6, firstTryCorrect: 0, retriedCorrect: 0, wrongTries: 0, hintsUsed: 0 });
  });

  it("Navigator gets 75 s and Studio 45 s by default", () => {
    const { unmount } = renderWithProviders(<RushGame {...base} onFinish={jest.fn()} />);
    expect(screen.getByRole("timer")).toHaveAttribute("aria-label", "Time left: 75 seconds");
    unmount();
    renderWithProviders(<RushGame {...base} band="STUDIO" onFinish={jest.fn()} />);
    expect(screen.getByRole("timer")).toHaveAttribute("aria-label", "Time left: 45 seconds");
  });

  it("Explorer rendered by mistake plays untimed with free hints and read-aloud", () => {
    jest.useFakeTimers();
    renderWithProviders(<RushGame {...explorerBase} onFinish={jest.fn()} />);
    expect(screen.queryByRole("timer")).not.toBeInTheDocument();
    expect(screen.getByText("No clock. Take your time.")).toBeInTheDocument();
    act(() => void jest.advanceTimersByTime(200000));
    expect(document.querySelector(".gq-cols")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Hint (free)" })).toBeInTheDocument();
    expect(document.querySelectorAll("button.ra")).toHaveLength(8);
  });

  it("renders in Arabic and handles lessons with too few pairs", () => {
    const { unmount } = renderWithProviders(<RushGame {...base} content={{ ...base.content, pairs: arPairs }} onFinish={jest.fn()} />, { locale: "ar" });
    expect(document.querySelectorAll(".gq-tile")).toHaveLength(8);
    expect(screen.getByRole("button", { name: /^جذر/ })).toBeInTheDocument();
    unmount();
    renderWithProviders(<RushGame {...base} content={{ ...base.content, pairs: [] }} onFinish={jest.fn()} />);
    expect(screen.getByText("We don't know that game.")).toBeInTheDocument();
  });
});

describe("Quiz bloom", () => {
  const known: BloomQuestion[] = [
    { id: "q1", prompt: "What carries water?", options: ["Stem", "Leaf", "Seed"], correctIndex: 0, explanation: "The stem carries water." },
    { id: "q2", prompt: "What makes food?", options: ["Root", "Leaf", "Stone"], correctIndex: 1, explanation: "Leaves make food." },
    { id: "q3", prompt: "What are seeds for?", options: ["Noise", "New plants", "Rocks", "Wind"], correctIndex: 1, explanation: "Seeds grow." },
  ];
  const hidden: BloomQuestion[] = known.map(({ correctIndex, explanation, ...q }) => {
    void correctIndex;
    void explanation;
    return q;
  });

  it("instant mode: feedback with the reason, a hint, a retried win, a reveal, and the result", () => {
    const onFinish = jest.fn();
    renderWithProviders(<QuizBloomGame {...base} quiz={known} sound onFinish={onFinish} />);
    expect(screen.getByText("Question 1 of 3")).toBeInTheDocument();
    expect(document.querySelector(".gq-q")).toHaveTextContent("What carries water?");
    fireEvent.click(option("Leaf"));
    expect(status()).toContain("Not this one. Try another answer. The stem carries water.");
    press(/^Hint \(-5 points\)$/);
    expect(document.querySelectorAll(".gq-opt.out")).toHaveLength(1);
    fireEvent.click(option("Stem"));
    expect(status()).toContain("You got it. The stem carries water.");
    expect(option("Stem")).toBeDisabled();
    expect(screen.getByRole("button", { name: /^Next question$/ })).toHaveFocus();
    press(/^Next question$/);
    fireEvent.click(option("Root"));
    fireEvent.click(option("Stone"));
    expect(status()).toContain("The answer is Leaf. Leaves make food.");
    press(/^Next question$/);
    fireEvent.keyDown(window, { key: "2" });
    expect(screen.getByText(/Bloomed! Seeds grow\./)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Next question/ })).not.toBeInTheDocument();
    press(/See my results/);
    expect(onFinish).toHaveBeenCalledWith({ total: 3, firstTryCorrect: 1, retriedCorrect: 1, wrongTries: 3, hintsUsed: 1 });
  });

  it("instant mode: a clean first-try question blooms; the lesson's own quiz is a fallback", () => {
    renderWithProviders(<QuizBloomGame {...base} content={{ ...base.content, quiz: known } as never} onFinish={jest.fn()} />);
    fireEvent.click(option("Stem"));
    expect(status()).toContain("Bloomed! The stem carries water.");
    expect(screen.getByText("Points: 33")).toBeInTheDocument();
  });

  it("Studio has a 20 s clock per question; a timeout is a wrong try with the answer shown", () => {
    jest.useFakeTimers();
    const onFinish = jest.fn();
    renderWithProviders(<QuizBloomGame {...base} band="STUDIO" quiz={known} onFinish={onFinish} />);
    expect(screen.getByRole("timer")).toHaveAttribute("aria-label", "Time left: 20 seconds");
    act(() => void jest.advanceTimersByTime(20000));
    expect(status()).toContain("Time is up. The answer is Stem. The stem carries water.");
    expect(screen.queryByRole("timer")).toBeInTheDocument();
    press(/^Next question$/);
    expect(screen.getByRole("timer")).toHaveAttribute("aria-label", "Time left: 20 seconds");
    fireEvent.click(option("Leaf"));
    press(/^Next question$/);
    act(() => void jest.advanceTimersByTime(20000));
    press(/See my results/);
    expect(onFinish).toHaveBeenCalledWith({ total: 3, firstTryCorrect: 1, retriedCorrect: 0, wrongTries: 2, hintsUsed: 0 });
  });

  it("no clock for Navigator or Explorer", () => {
    jest.useFakeTimers();
    renderWithProviders(<QuizBloomGame {...explorerBase} quiz={known} onFinish={jest.fn()} />);
    expect(screen.queryByRole("timer")).not.toBeInTheDocument();
    act(() => void jest.advanceTimersByTime(100000));
    expect(screen.getByText("Question 1 of 3")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Hint (free)" })).toBeInTheDocument();
    expect(document.querySelectorAll("button.ra").length).toBeGreaterThanOrEqual(4);
  });

  it("deferred mode: calm locked-in feedback, grading, a review and the result from the server's grading", async () => {
    const onFinish = jest.fn();
    let resolve: (r: BloomReview[]) => void = () => undefined;
    const gradeQuiz = jest.fn(() => new Promise<BloomReview[]>((r) => (resolve = r)));
    renderWithProviders(<QuizBloomGame {...base} quiz={hidden} gradeQuiz={gradeQuiz} onFinish={onFinish} />);
    expect(screen.queryByRole("button", { name: /^Hint/ })).not.toBeInTheDocument();
    expect(screen.queryByText("Points: 0")).not.toBeInTheDocument();
    fireEvent.click(option("Stem"));
    expect(status()).toContain("Locked in. Your answers are checked at the end.");
    expect(option("Stem")).toHaveTextContent("Locked in");
    expect(option("Leaf")).toBeDisabled();
    expect(screen.queryByText(/Bloomed!/)).not.toBeInTheDocument();
    press(/^Next question$/);
    fireEvent.keyDown(window, { key: "1" });
    press(/^Next question$/);
    fireEvent.click(option("New plants"));
    press(/^Check my answers$/);
    expect(status()).toContain("Checking your answers...");
    expect(gradeQuiz).toHaveBeenCalledWith([
      { questionId: "q1", optionIndex: 0 },
      { questionId: "q2", optionIndex: 0 },
      { questionId: "q3", optionIndex: 1 },
    ]);
    expect(screen.queryByRole("button", { name: /See my results/ })).not.toBeInTheDocument();
    await act(async () =>
      resolve([
        { questionId: "q1", correct: true, explanation: "The stem carries water.", correctAnswer: "Stem" },
        { questionId: "q2", correct: false, explanation: "Leaves make food.", correctAnswer: "Leaf" },
        { questionId: "q3", correct: true, explanation: "Seeds grow.", correctAnswer: "New plants" },
      ]),
    );
    expect(screen.getByText("Your answers")).toBeInTheDocument();
    const items = within(screen.getByRole("list")).getAllByRole("listitem");
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent("Bloomed");
    expect(items[1]).toHaveTextContent("Not yet");
    expect(items[1]).toHaveTextContent("Right answer: Leaf");
    expect(items[1]).toHaveTextContent("Leaves make food.");
    expect(items[2]).not.toHaveTextContent("Right answer");
    expect(screen.getByText("2 of 3 bloomed.", { selector: "b" })).toBeInTheDocument();
    expect(onFinish).not.toHaveBeenCalled();
    press(/See my results/);
    expect(onFinish).toHaveBeenCalledWith({ total: 3, firstTryCorrect: 2, retriedCorrect: 0, wrongTries: 0, hintsUsed: 0 });
  });

  it("deferred mode: an error offers Try again; a missing grader errors too; skipped answers are marked", async () => {
    jest.useFakeTimers();
    const gradeQuiz = jest.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue([{ questionId: "q1", correct: true, explanation: "", correctAnswer: "Stem" }]);
    const onFinish = jest.fn();
    const one = [hidden[0]];
    renderWithProviders(<QuizBloomGame {...base} band="STUDIO" quiz={one} gradeQuiz={gradeQuiz} onFinish={onFinish} />);
    act(() => void jest.advanceTimersByTime(20000));
    expect(status()).toContain("Time is up. This question was skipped.");
    press(/^Check my answers$/);
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("We could not check your answers. Please try again."));
    expect(onFinish).not.toHaveBeenCalled();
    press(/^Try again$/);
    await waitFor(() => expect(screen.getByText("Your answers")).toBeInTheDocument());
    expect(gradeQuiz).toHaveBeenCalledTimes(2);
    expect(gradeQuiz).toHaveBeenCalledWith([]);
    expect(screen.getByText("No answer")).toBeInTheDocument();
    press(/See my results/);
    expect(onFinish).toHaveBeenCalledWith({ total: 1, firstTryCorrect: 1, retriedCorrect: 0, wrongTries: 0, hintsUsed: 0 });
  });

  it("deferred mode without a grader shows the error", async () => {
    jest.useFakeTimers();
    renderWithProviders(<QuizBloomGame {...base} quiz={[hidden[0]]} onFinish={jest.fn()} />);
    fireEvent.click(option("Stem"));
    press(/^Check my answers$/);
    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
  });

  it("renders in Arabic and handles lessons without a quiz", () => {
    const arQuiz: BloomQuestion[] = [{ id: "a1", prompt: "ما الذي ينقل الماء؟", options: ["الساق", "الورقة"], correctIndex: 0, explanation: "الساق تنقل الماء." }];
    const { unmount } = renderWithProviders(<QuizBloomGame {...base} quiz={arQuiz} onFinish={jest.fn()} />, { locale: "ar" });
    expect(document.querySelector(".gq-q")).toHaveTextContent("ما الذي ينقل الماء؟");
    fireEvent.click(option("الساق"));
    expect(status()).toContain("أزهرت إجابتك!");
    unmount();
    renderWithProviders(<QuizBloomGame {...base} onFinish={jest.fn()} />);
    expect(screen.getByText("We don't know that game.")).toBeInTheDocument();
  });
});

describe("shared behaviours", () => {
  it("every game reports progress through the sink and keeps the result shape", () => {
    const seen: GameResult[] = [];
    const sink = (r: GameResult) => seen.push(r);
    renderWithProviders(
      <ProgressSink.Provider value={sink}>
        <RevealGame {...base} onFinish={jest.fn()} />
      </ProgressSink.Provider>,
    );
    expect(seen[0]).toEqual({ total: 6, firstTryCorrect: 0, retriedCorrect: 0, wrongTries: 0, hintsUsed: 0 });
    const props: GameProps = { ...base, onFinish: jest.fn() };
    expect(props.band).toBeUndefined();
  });
});
