import { fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { FillBlankGame, LettersGame, SentenceBuilderGame, StoryTrailGame } from "@/components/student/games-words";
import { ProgressSink, type GameProps } from "@/components/student/game-bits";
import { gameContent } from "@/test/fixtures";
import { renderWithProviders } from "@/test/utils";

jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn(), refresh: jest.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
jest.setTimeout(60000);

const content = {
  ...gameContent,
  fillBlanks: [
    { sentence: "Plants make food using ___ and water.", answer: "sunlight", options: ["sunlight", "candy", "plastic"] },
    { sentence: "The ___ takes in water.", answer: "root", options: ["root", "flower", "seed"] },
  ],
  sentenceBuilds: [
    { words: ["Plants", "make", "food"], distractors: ["eat"] },
    { words: ["Roots", "take", "water"], distractors: ["sing"] },
  ],
  story: [
    { text: "Mia planted a seed and gave it water.", question: "What did Mia give the seed?", options: ["Water", "Candy", "Paint"], answerIndex: 0 },
    { text: "A small green shoot came up.", question: null, options: null, answerIndex: null },
    { text: "The leaves turned toward the sun.", question: "What do leaves catch?", options: ["Light", "Rain boots", "Wind songs"], answerIndex: 0 },
  ],
  spellWords: [
    { word: "root", hint: "It takes in water" },
    { word: "leaf", hint: "It makes the food" },
  ],
} as unknown as GameProps["content"];

const base = { content, seed: "t", explorer: false, sound: false, onFinish: jest.fn(), busy: false } satisfies GameProps;
const press = (target: string | RegExp | HTMLElement) => fireEvent.click(target instanceof HTMLElement ? target : screen.getByRole("button", { name: target }));
const status = () => document.querySelector(".gw-msg")?.textContent ?? "";
const btn = (name: string | RegExp) => screen.getByRole("button", { name });

describe("Word tiles (FILL_BLANK)", () => {
  it("plays through: a wrong try, a hint, the right word, and reports the counters from the DoneBox", () => {
    const onFinish = jest.fn();
    renderWithProviders(<FillBlankGame {...base} onFinish={onFinish} />);
    expect(screen.getByText("1 of 2")).toBeInTheDocument();
    expect(status()).toBe("Which word fits the gap?");
    expect(screen.getByText("gap")).toBeInTheDocument();
    expect(screen.getByText(/A wrong try costs 1 point/)).toBeInTheDocument();
    press(/^candy/);
    expect(status()).toMatch(/^Not yet\. Read the whole sentence again/);
    expect(btn(/^candy/)).toBeDisabled();
    expect(document.querySelector(".gw-blank.gw-halo")).not.toBeNull();
    expect(document.querySelector(".gw-blank")).not.toHaveClass("gw-good");
    press(/^Hint \(-5 points\)$/);
    expect(status()).toMatch(/^Hint: "plastic" does not fit/);
    expect(btn(/^plastic/)).toBeDisabled();
    press("Hint (-5 points)");
    expect(status()).toMatch(/No more hints/);
    press(/^sunlight/);
    expect(status()).toBe('You got it. "sunlight" fits.');
    expect(document.querySelector(".gw-blank")).toHaveTextContent("sunlight");
    expect(document.querySelector(".gw-blank")).toHaveClass("gw-good");
    expect(btn("Next sentence")).toHaveFocus();
    expect(screen.queryByRole("button", { name: /^Hint/ })).not.toBeInTheDocument();
    expect(onFinish).not.toHaveBeenCalled();
    press("Next sentence");
    expect(screen.getByText("2 of 2")).toBeInTheDocument();
    press(/^root/);
    expect(screen.getByText("All 2 sentences done. Lovely reading.", { selector: "b" })).toBeInTheDocument();
    expect(onFinish).not.toHaveBeenCalled();
    press("See my results");
    expect(onFinish).toHaveBeenCalledWith({ total: 2, firstTryCorrect: 1, retriedCorrect: 1, wrongTries: 1, hintsUsed: 1 });
  });

  it("shows a combo chip after two first-try answers, reports progress, and honours busy", () => {
    const sink = jest.fn();
    renderWithProviders(
      <ProgressSink.Provider value={sink}>
        <FillBlankGame {...base} busy />
      </ProgressSink.Provider>,
    );
    press(/^sunlight/);
    press("Next sentence");
    press(/^root/);
    expect(screen.getByText("Combo x2")).toBeInTheDocument();
    expect(btn("See my results")).toHaveAttribute("aria-disabled", "true");
    expect(sink).toHaveBeenLastCalledWith({ total: 2, firstTryCorrect: 2, retriedCorrect: 0, wrongTries: 0, hintsUsed: 0 });
  });

  it("is keyboard playable: tab to a word and press Enter", async () => {
    const user = userEvent.setup();
    renderWithProviders(<FillBlankGame {...base} />);
    const first = within(screen.getByRole("list", { name: "Word choices" })).getAllByRole("button")[0];
    await user.tab();
    await user.tab();
    expect(document.activeElement).not.toBe(document.body);
    first.focus();
    await user.keyboard("{ArrowDown}");
    const second = within(screen.getByRole("list", { name: "Word choices" })).getAllByRole("button")[1];
    expect(second).toHaveFocus();
    await user.keyboard("{ArrowUp}");
    expect(first).toHaveFocus();
    await user.keyboard("{ArrowLeft}");
    expect(first).toHaveFocus();
    (document.activeElement as HTMLElement).blur();
    await user.keyboard("{ArrowDown}");
    const sunlight = btn(/^sunlight/);
    sunlight.focus();
    await user.keyboard("{Enter}");
    expect(status()).toMatch(/fits\./);
  });

  it("Explorer: easy level (3 options), free hints, read-aloud, no clock, no cost rule", () => {
    renderWithProviders(<FillBlankGame {...base} explorer band="EXPLORER" content={{ ...content, fillBlanks: [{ sentence: "A ___ grows.", answer: "plant", options: ["plant", "rock", "cloud", "spoon"] }] } as never} />);
    expect(screen.getByRole("button", { name: "Hint (free)" })).toBeInTheDocument();
    expect(screen.queryByText(/A wrong try costs/)).not.toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: "Word choices" })).getAllByRole("listitem")).toHaveLength(3);
    expect(document.querySelectorAll("button.ra").length).toBeGreaterThanOrEqual(4);
    expect(screen.queryByText(/\d+:\d\d/)).not.toBeInTheDocument();
    press(/^Hint/);
    expect(status()).toMatch(/^Hint:/);
  });

  it("Studio: hard level pads to 4 options and says so for an unknown game", () => {
    const { unmount } = renderWithProviders(<FillBlankGame {...base} band="STUDIO" />);
    expect(within(screen.getByRole("list", { name: "Word choices" })).getAllByRole("listitem")).toHaveLength(4);
    unmount();
    renderWithProviders(<FillBlankGame {...base} content={{ ...content, fillBlanks: [] } as never} />);
    expect(screen.getByText("We don't know that game.")).toBeInTheDocument();
  });

  it("plays sound without crashing when Web Audio is missing", () => {
    renderWithProviders(<FillBlankGame {...base} sound />);
    press(/^candy/);
    press(/^sunlight/);
    expect(status()).toMatch(/fits/);
  });

  it("Arabic: renders in Arabic with the sentence in reading order", () => {
    renderWithProviders(
      <FillBlankGame {...base} content={{ ...content, fillBlanks: [{ sentence: "تصنع النباتات غذاءها بالماء و___.", answer: "الشمس", options: ["الشمس", "الحلوى", "الرمل"] }] } as never} />,
      { locale: "ar" },
    );
    expect(status()).toBe("أي كلمة تناسب الفراغ؟");
    expect(document.querySelector(".gw-sentence")).toHaveAttribute("dir", "rtl");
    press(/^الحلوى/);
    expect(status()).toMatch(/^ليس بعد/);
    press(/^الشمس/);
    expect(status()).toMatch(/^أحسنت/);
  });
});

describe("Sentence builder (SENTENCE_BUILDER)", () => {
  const tile = (word: string) => screen.getAllByRole("button", { name: word }).find((b) => b.hasAttribute("data-tile"))!;

  it("plays through: wrong order, hint, fixing it, then the next sentence, and reports the counters", () => {
    const onFinish = jest.fn();
    renderWithProviders(<SentenceBuilderGame {...base} onFinish={onFinish} />);
    expect(screen.getAllByRole("list", { name: "Word tiles" })[0].querySelectorAll("button")).toHaveLength(4);
    press("Check");
    expect(status()).toBe("Fill every slot first, then check.");
    press(tile("make"));
    press(tile("Plants"));
    press(tile("food"));
    press("Check");
    expect(status()).toBe("Not yet. 1 of 3 words are in the right place. Move the amber ones.");
    expect(document.querySelectorAll(".gw-slot.gw-halo")).toHaveLength(2);
    expect(btn("Check")).toBeInTheDocument();
    press("Hint (-5 points)");
    expect(status()).toBe('Hint: the next word is "Plants".');
    expect(document.querySelectorAll(".gw-slot.full")).toHaveLength(1);
    press(tile("make"));
    press(tile("food"));
    expect(btn("Check")).toHaveFocus();
    press("Check");
    expect(status()).toBe("You built it. Nice fixing.");
    expect(document.querySelectorAll(".gw-slot.gw-good")).toHaveLength(3);
    expect(btn("Next sentence")).toHaveFocus();
    press("Next sentence");
    expect(screen.getByText("2 of 2")).toBeInTheDocument();
    press(tile("Roots"));
    press(tile("take"));
    press(tile("water"));
    press("Check");
    expect(onFinish).not.toHaveBeenCalled();
    expect(screen.getByText("All 2 sentences built. Great work.", { selector: "b" })).toBeInTheDocument();
    press("See my results");
    expect(onFinish).toHaveBeenCalledWith({ total: 2, firstTryCorrect: 1, retriedCorrect: 1, wrongTries: 1, hintsUsed: 1 });
  });

  it("keyboard: Enter places the focused word, slots take a word back, Backspace and Escape remove the last", async () => {
    const user = userEvent.setup();
    renderWithProviders(<SentenceBuilderGame {...base} />);
    tile("Plants").focus();
    await user.keyboard("{Enter}");
    const slotsAfterOne = document.querySelectorAll(".gw-slot.full");
    expect(slotsAfterOne).toHaveLength(1);
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement).toHaveAttribute("data-tile");
    await user.keyboard("{Enter}");
    expect(document.querySelectorAll(".gw-slot.full")).toHaveLength(2);
    await user.keyboard("{Backspace}");
    expect(document.querySelectorAll(".gw-slot.full")).toHaveLength(1);
    await user.keyboard("{Escape}");
    expect(document.querySelectorAll(".gw-slot.full")).toHaveLength(0);
    await user.keyboard("{Escape}");
    expect(document.querySelectorAll(".gw-slot.full")).toHaveLength(0);
    press(tile("make"));
    press(/^Word 1: make/);
    expect(document.querySelectorAll(".gw-slot.full")).toHaveLength(0);
    expect(tile("make")).toHaveFocus();
    press("Clear");
    press("Hint (-5 points)");
    press("Hint (-5 points)");
    press("Hint (-5 points)");
    press("Hint (-5 points)");
    expect(status()).toMatch(/No more hints/);
  });

  it("Explorer: no distractor tile, free hints, read-aloud of the built sentence, no clock", () => {
    renderWithProviders(<SentenceBuilderGame {...base} explorer band="EXPLORER" />);
    expect(screen.getAllByRole("list", { name: "Word tiles" })[0].querySelectorAll("button")).toHaveLength(3);
    expect(screen.getByRole("button", { name: "Hint (free)" })).toBeInTheDocument();
    expect(screen.queryByText(/Keyboard:/)).not.toBeInTheDocument();
    expect(document.querySelector("button.ra")).toBeNull();
    press(tile("Plants"));
    expect(document.querySelector("button.ra")).not.toBeNull();
    expect(screen.queryByText(/\d+:\d\d/)).not.toBeInTheDocument();
  });

  it("Studio: extra distractor tiles; no sentences says so", () => {
    const { unmount } = renderWithProviders(<SentenceBuilderGame {...base} band="STUDIO" />);
    expect(screen.getAllByRole("list", { name: "Word tiles" })[0].querySelectorAll("button").length).toBeGreaterThanOrEqual(5);
    unmount();
    renderWithProviders(<SentenceBuilderGame {...base} content={{ ...content, sentenceBuilds: [] } as never} />);
    expect(screen.getByText("We don't know that game.")).toBeInTheDocument();
  });

  it("Arabic: the tray follows the reading direction with whole-word tiles in order", () => {
    renderWithProviders(<SentenceBuilderGame {...base} content={{ ...content, sentenceBuilds: [{ words: ["النباتات", "تصنع", "غذاءها"], distractors: ["تغني"] }] } as never} />, { locale: "ar" });
    expect(screen.getByRole("group", { name: "جملتك" })).toHaveAttribute("dir", "rtl");
    expect(screen.getByRole("list", { name: "بطاقات الكلمات" })).toHaveAttribute("dir", "rtl");
    press(tile("النباتات"));
    press(tile("تصنع"));
    press(tile("غذاءها"));
    press("تحقّق");
    expect(status()).toBe("أحسنت! بنيت كل الجمل (1). عمل رائع.");
  });
});

describe("Story trail (STORY_TRAIL)", () => {
  it("plays through: read, Continue, a checkpoint with a wrong try and a hint, then to the end", () => {
    const onFinish = jest.fn();
    renderWithProviders(<StoryTrailGame {...base} onFinish={onFinish} />);
    expect(screen.getByText("Page 1 of 3")).toBeInTheDocument();
    expect(screen.getByText("Mia planted a seed and gave it water.")).toBeInTheDocument();
    expect(status()).toBe("Read the page, then press Continue.");
    expect(screen.queryByText("What did Mia give the seed?")).not.toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
    expect(screen.getByText("Page 1, you are here")).toBeInTheDocument();
    expect(btn("Continue")).toHaveFocus();
    press("Continue");
    expect(screen.getByText(/What did Mia give the seed\?/)).toBeInTheDocument();
    expect(status()).toBe("Checkpoint: pick the best answer.");
    expect(within(screen.getByRole("list", { name: "Answers" })).getAllByRole("button")[0]).toHaveFocus();
    press(/^Candy/);
    expect(status()).toBe("Not yet. Read the page again: the answer is in the story.");
    press("Hint (-5 points)");
    expect(status()).toMatch(/^Hint: "Paint" is not the answer/);
    press("Hint (-5 points)");
    expect(status()).toMatch(/No more hints/);
    press(/^Water/);
    expect(status()).toBe("Got it. The trail goes on.");
    expect(screen.getByText("Page 1, done")).toBeInTheDocument();
    expect(btn("Continue")).toHaveFocus();
    press("Continue");
    expect(screen.getByText("A small green shoot came up.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Hint/ })).not.toBeInTheDocument();
    press("Continue");
    press("Continue");
    press(/^Light/);
    expect(status()).toBe("Right! Onward along the trail.");
    press("Finish the story");
    expect(screen.getByText("You reached the end of the story. 2 checkpoints passed.", { selector: "b" })).toBeInTheDocument();
    expect(onFinish).not.toHaveBeenCalled();
    press("See my results");
    expect(onFinish).toHaveBeenCalledWith({ total: 2, firstTryCorrect: 1, retriedCorrect: 1, wrongTries: 1, hintsUsed: 1 });
  });

  it("answers by keyboard: arrow keys move between options and Enter picks", async () => {
    const user = userEvent.setup();
    renderWithProviders(<StoryTrailGame {...base} />);
    await user.keyboard("{Enter}");
    const list = screen.getByRole("list", { name: "Answers" });
    const buttons = within(list).getAllByRole("button");
    expect(buttons[0]).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    expect(buttons[1]).toHaveFocus();
    await user.keyboard("{ArrowUp}{ArrowUp}");
    expect(buttons[buttons.length - 1]).toHaveFocus();
    await user.keyboard("{Home}");
    (document.activeElement as HTMLElement).blur();
    await user.keyboard("{ArrowDown}");
    within(list).getByRole("button", { name: /^Water/ }).focus();
    await user.keyboard("{Enter}");
    expect(status()).toBe("Right! Onward along the trail.");
  });

  it("Explorer: reads the page aloud, hints are free, Studio gets 4 answers, empty story says so", () => {
    const { unmount } = renderWithProviders(<StoryTrailGame {...base} explorer band="EXPLORER" />);
    expect(document.querySelectorAll("button.ra").length).toBeGreaterThanOrEqual(1);
    press("Continue");
    expect(screen.getByRole("button", { name: "Hint (free)" })).toBeInTheDocument();
    expect(document.querySelectorAll("button.ra").length).toBeGreaterThanOrEqual(4);
    unmount();
    const hard = renderWithProviders(<StoryTrailGame {...base} band="STUDIO" />);
    press("Continue");
    expect(within(screen.getByRole("list", { name: "Answers" })).getAllByRole("listitem")).toHaveLength(4);
    hard.unmount();
    renderWithProviders(<StoryTrailGame {...base} content={{ ...content, story: [] } as never} />);
    expect(screen.getByText("We don't know that game.")).toBeInTheDocument();
  });

  it("finishes a story without checkpoints and Arabic renders", () => {
    const onFinish = jest.fn();
    const { unmount } = renderWithProviders(<StoryTrailGame {...base} onFinish={onFinish} content={{ ...content, story: [{ text: "Only a page.", question: null, options: null, answerIndex: null }] } as never} />);
    press("Finish the story");
    press("See my results");
    expect(onFinish).toHaveBeenCalledWith({ total: 0, firstTryCorrect: 0, retriedCorrect: 0, wrongTries: 0, hintsUsed: 0 });
    unmount();
    renderWithProviders(<StoryTrailGame {...base} content={{ ...content, story: [{ text: "زرعت سلمى بذرة وسقتها.", question: "ماذا أعطت سلمى للبذرة؟", options: ["ماء", "حلوى", "طلاء"], answerIndex: 0 }] } as never} />, { locale: "ar" });
    expect(status()).toBe("اقرأ الصفحة ثم اضغط متابعة.");
    expect(document.querySelector(".gw-page")).toHaveAttribute("dir", "rtl");
    press("متابعة");
    press(/^حلوى/);
    expect(status()).toMatch(/^ليس بعد/);
  });
});

describe("Letter bloom (LETTERS)", () => {
  const tile = (ch: string) => screen.getAllByRole("button", { name: ch }).find((b) => b.hasAttribute("data-tile") && !(b as HTMLButtonElement).disabled)!;

  it("plays through: type a wrong order, Enter, hint, fix by typing, then click a second word", async () => {
    const user = userEvent.setup();
    const onFinish = jest.fn();
    renderWithProviders(<LettersGame {...base} onFinish={onFinish} />);
    expect(screen.getByText("Clue: It takes in water")).toBeInTheDocument();
    expect(status()).toBe("Spell the word, then press Check.");
    expect(within(screen.getByRole("list", { name: "Letters" })).getAllByRole("listitem")).toHaveLength(4);
    await user.keyboard("toor");
    expect(document.querySelectorAll(".gw-slot.full")).toHaveLength(4);
    expect(btn("Check")).not.toHaveFocus();
    await user.keyboard("{Enter}");
    expect(status()).toBe("Not yet. 2 of 4 letters are in the right place. Read the clue and swap the amber ones.");
    expect(document.querySelectorAll(".gw-slot.gw-halo")).toHaveLength(2);
    press("Clear");
    press("Hint (-5 points)");
    expect(status()).toBe('Hint: the next letter is "r".');
    (document.activeElement as HTMLElement).blur();
    await user.keyboard("oot");
    await user.keyboard("{Backspace}");
    expect(document.querySelectorAll(".gw-slot.full")).toHaveLength(3);
    await user.keyboard("t");
    await user.keyboard("{Enter}");
    expect(status()).toBe('You spelled "root". Nice fixing.');
    expect(btn("Next word")).toHaveFocus();
    press("Next word");
    expect(screen.getByText("2 of 2")).toBeInTheDocument();
    press(tile("l"));
    press(tile("e"));
    press(tile("a"));
    expect(btn("Check")).not.toHaveFocus();
    press(tile("f"));
    expect(btn("Check")).toHaveFocus();
    press("Check");
    expect(status()).toBe("All 2 words spelled. Beautiful.");
    expect(onFinish).not.toHaveBeenCalled();
    press("See my results");
    expect(onFinish).toHaveBeenCalledWith({ total: 2, firstTryCorrect: 1, retriedCorrect: 1, wrongTries: 1, hintsUsed: 1 });
  });

  it("shuffle, take back by slot, incomplete check, ignored keys and shortcuts", async () => {
    const user = userEvent.setup();
    renderWithProviders(<LettersGame {...base} />);
    press("Shuffle");
    expect(status()).toBe("Letters shuffled.");
    press(tile("r"));
    expect(screen.getByRole("button", { name: "Letter 1: r. Press to take it back." })).toBeInTheDocument();
    press(/^Letter 1: r/);
    expect(document.querySelectorAll(".gw-slot.full")).toHaveLength(0);
    expect(tile("r")).toHaveFocus();
    press("Check");
    expect(status()).toBe("Fill every box first, then check.");
    await user.keyboard("{Control>}a{/Control}");
    await user.keyboard("1{Shift>}{/Shift}");
    expect(document.querySelectorAll(".gw-slot.full")).toHaveLength(0);
    await user.keyboard("r");
    tile("o").focus();
    await user.keyboard("{Enter}");
    expect(document.querySelectorAll(".gw-slot.full")).toHaveLength(2);
  });

  it("falls back to the lesson pairs when there are no spell words", () => {
    renderWithProviders(<LettersGame {...base} content={{ ...content, spellWords: [], pairs: [{ left: "Leaf", right: "Makes food" }, { left: "a b", right: "no" }] } as never} />);
    expect(screen.getByText("Clue: Makes food")).toBeInTheDocument();
    expect(screen.getByText(/4 letters/)).toBeInTheDocument();
  });

  it("Explorer: free hints, read-aloud, no clock; Studio adds a decoy letter; empty says so", () => {
    const { unmount } = renderWithProviders(<LettersGame {...base} explorer band="EXPLORER" />);
    expect(screen.getByRole("button", { name: "Hint (free)" })).toBeInTheDocument();
    expect(document.querySelector("button.ra")).not.toBeNull();
    expect(screen.queryByText(/\d+:\d\d/)).not.toBeInTheDocument();
    expect(screen.queryByText(/A wrong try costs/)).not.toBeInTheDocument();
    unmount();
    const hard = renderWithProviders(<LettersGame {...base} band="STUDIO" />);
    expect(within(screen.getByRole("list", { name: "Letters" })).getAllByRole("listitem")).toHaveLength(5);
    hard.unmount();
    renderWithProviders(<LettersGame {...base} content={{ ...content, spellWords: [], pairs: [] } as never} />);
    expect(screen.getByText("We don't know that game.")).toBeInTheDocument();
  });

  it("Arabic: letters are separate tiles in reading order and never reversed", async () => {
    const user = userEvent.setup();
    renderWithProviders(<LettersGame {...base} content={{ ...content, spellWords: [{ word: "جذر", hint: "يمتص الماء" }] } as never} />, { locale: "ar" });
    expect(screen.getByRole("group", { name: "كلمتك" })).toHaveAttribute("dir", "rtl");
    expect(within(screen.getByRole("list", { name: "الحروف" })).getAllByRole("listitem")).toHaveLength(3);
    expect(screen.getByText("دليل: يمتص الماء")).toBeInTheDocument();
    await user.keyboard("جذر");
    const slots = [...document.querySelectorAll(".gw-slot.full")].map((s) => s.textContent);
    expect(slots).toEqual(["ج", "ذ", "ر"]);
    await user.keyboard("{Enter}");
    expect(status()).toBe("هجّيت كل الكلمات (1). رائع.");
  });
});
