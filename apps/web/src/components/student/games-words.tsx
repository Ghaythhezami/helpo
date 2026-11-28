"use client";
import { useEffect, useReducer, useRef, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent, type RefObject } from "react";
import { motion } from "motion/react";
import { ArrowRight, Check, Flag, Shuffle } from "lucide-react";
import { useI18n, type TFunction } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { spellWordsFromPairs } from "@/lib/practice";
import { fillReducer, fillResult, initFillBlank, textDir, wordLevel, type FillMessage, type WordLevel } from "@/lib/games/fillblank";
import { initSentence, sentenceReducer, sentenceResult, type SentenceMessage } from "@/lib/games/sentence";
import { initStory, storyCheckpoints, storyReducer, storyResult, type StoryMessage } from "@/lib/games/story";
import { initLetters, lettersReducer, lettersResult, type LettersMessage } from "@/lib/games/letters";
import type { GameResult } from "@/lib/games/result";
import { ReadAloud } from "./read-aloud";
import { DoneBox, PointChips, Tools, XpPop, useBeep, useReportProgress, useTap, type GameProps } from "./game-bits";

type T = TFunction;

/* ------------------------------- shared pieces ------------------------------- */

/** Progress, points, and the combo chip (shown from two first-try answers in a row). */
function WordsBar({ label, done, total, result, xp, combo, explorer }: { label: string; done: number; total: number; result: GameResult; xp: number; combo: number; explorer: boolean }) {
  const { t } = useI18n();
  return (
    <div className="gstat">
      <div className="progress">
        <span>{label}</span>
        <span className="dots" aria-hidden="true">
          {Array.from({ length: total }, (_, i) => (
            <i key={i} className={i < done ? "ok" : ""} />
          ))}
        </span>
      </div>
      <PointChips xp={xp} result={result} explorer={explorer} />
      {combo >= 2 && (
        <span key={combo} className="st soft gw-combo">
          {t("gw.combo", { n: combo })}
        </span>
      )}
    </div>
  );
}

/** A small ring of sparks around a right answer. Decorative; hidden under reduced motion by CSS. */
function Burst({ id }: { id: number }) {
  if (!id) return null;
  return (
    <span key={id} className="gw-burst" aria-hidden="true">
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <i key={i} style={{ "--a": `${i * 60}deg` } as CSSProperties} />
      ))}
    </span>
  );
}

/** The calm status line: a polite live region, one short sentence. */
function Live({ text }: { text: string }) {
  return (
    <p className="msg gw-msg" role="status" aria-live="polite">
      <span key={text} className="msg-in">
        {text}
      </span>
    </p>
  );
}

/** Runs a focus job once after the next render (focus must wait for the DOM the reducer just produced). */
function useQueuedFocus(rootRef: RefObject<HTMLElement | null>) {
  const job = useRef<((root: HTMLElement) => HTMLElement | null | undefined) | null>(null);
  useEffect(() => {
    const run = job.current;
    job.current = null;
    if (run && rootRef.current) run(rootRef.current)?.focus();
  });
  return (fn: (root: HTMLElement) => HTMLElement | null | undefined) => {
    job.current = fn;
  };
}

/** The enabled tile at `at` (or the last one when the list got shorter): where focus lands after a tile is used up. */
function nthEnabled(root: HTMLElement, at: number): HTMLElement | undefined {
  const list = root.querySelectorAll<HTMLElement>("button[data-tile]:not(:disabled)");
  return list[Math.min(at, list.length - 1)];
}

/** Tone for a right answer rises a little with the combo. */
const rightTone = (combo: number) => 520 + Math.min(combo, 5) * 40;

function Mark({ kind, label }: { kind: "not" | "out"; label: string }) {
  return <span className="gw-mark">{kind === "not" ? "×" : "−"} {label}</span>;
}

/** Answer options (Word tiles and Story trail): real buttons, arrow keys move between them. */
function OptionList({ options, tried, removed, disabled, explorer, label, notText, outText, onPick, listRef }: {
  options: string[];
  tried: string[];
  removed: string[];
  disabled: boolean;
  explorer: boolean;
  label: string;
  notText: string;
  outText: string;
  onPick: (option: string) => void;
  listRef?: RefObject<HTMLUListElement | null>;
}) {
  const tap = useTap();
  const onKey = (e: ReactKeyboardEvent<HTMLUListElement>) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const all = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("button.gw-tile:not(:disabled)")];
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    e.preventDefault();
    all[(at + (e.key === "ArrowDown" ? 1 : all.length - 1)) % all.length].focus();
  };
  return (
    <ul ref={listRef} className="gw-opts" aria-label={label} onKeyDown={onKey}>
      {options.map((o) => {
        const not = tried.includes(o);
        const out = removed.includes(o);
        return (
          <li key={o} className="gw-ow">
            <motion.div className="gw-tapw" {...tap}>
              <button type="button" className={`gw-tile ${not || out ? "gone" : ""}`} disabled={disabled || not || out} onClick={() => onPick(o)}>
                <bdi>{o}</bdi>
                {not && <Mark kind="not" label={notText} />}
                {out && <Mark kind="out" label={outText} />}
              </button>
            </motion.div>
            {explorer && <ReadAloud text={o} compact />}
          </li>
        );
      })}
    </ul>
  );
}

const noItems = (t: T) => (
  <p className="muted" role="status">
    {t("game.unknown")}
  </p>
);

/* --------------------------------- Word tiles --------------------------------- */

function fillText(m: FillMessage, t: T, total: number): string {
  switch (m.kind) {
    case "start":
      return t("gw.fill.start");
    case "wrong":
      return t("gw.fill.wrong", { label: m.label });
    case "right":
      return t(m.retry ? "gw.fill.rightRetry" : "gw.fill.right", { label: m.label });
    case "hint":
      return t("gw.fill.hint", { label: m.label });
    case "nohint":
      return t("gw.nohint");
    case "finished":
      return t("gw.fill.done", { n: total });
  }
}

export function FillBlankGame({ content, seed, explorer, sound, onFinish, busy, band }: GameProps) {
  const { t } = useI18n();
  const level: WordLevel = wordLevel(band, explorer);
  const [state, dispatch] = useReducer(fillReducer, null, () => initFillBlank(content.fillBlanks, seed, level));
  const result = fillResult(state);
  useReportProgress(result);
  const nextRef = useRef<HTMLButtonElement>(null);
  const solved = state.firstTry + state.retried;
  const wrong = state.message.kind === "wrong" ? state.message : null;
  const right = state.message.kind === "right" || (state.message.kind === "finished" && state.done) ? state.message : null;
  useBeep(sound, wrong, 220);
  useBeep(sound, right, rightTone(state.combo));
  useEffect(() => {
    if (state.done && !state.finished) nextRef.current?.focus();
  }, [state.done, state.finished, state.index]);

  const item = state.items[state.index];
  if (!item) return noItems(t);
  const dir = textDir(item.before + item.after + item.answer);
  const live = fillText(state.message, t, state.items.length);
  const spoken = `${item.before} … ${item.after}`;

  return (
    <>
      <WordsBar label={t("gw.progress", { n: state.index + 1, total: state.items.length })} done={state.index + (state.done ? 1 : 0)} total={state.items.length} result={result} xp={state.xp} combo={state.combo} explorer={explorer} />
      <div className="board gw">
        <div className="gw-stage">
          <XpPop xp={state.gain} id={solved} />
          <Burst id={solved} />
          <p className="muted how">{t("gw.fill.how")}</p>
          <p className="gw-sentence" dir={dir} aria-label={t("gw.fill.sentence")}>
            {item.before}
            <span key={`b${state.wrongTries}`} className={`gw-blank ${state.done ? "gw-good" : ""} ${wrong ? "gw-halo" : ""}`}>
              {state.done ? (
                item.answer
              ) : (
                <>
                  <span aria-hidden="true">?</span>
                  <span className="sr">{t("gw.fill.gap")}</span>
                </>
              )}
            </span>
            {item.after}
          </p>
          {explorer && (
            <div className="gw-ra">
              <ReadAloud text={state.done ? `${item.before}${item.answer}${item.after}` : spoken} />
            </div>
          )}
          <OptionList
            options={item.options}
            tried={state.tried}
            removed={state.removed}
            disabled={state.done}
            explorer={explorer}
            label={t("gw.fill.options")}
            notText={t("gw.fill.markNot")}
            outText={t("gw.fill.markOut")}
            onPick={(option) => dispatch({ type: "pick", option })}
          />
        </div>
        <Live text={live} />
        {!state.done && <Tools explorer={explorer} onHint={() => dispatch({ type: "hint" })} />}
        {state.done && !state.finished && (
          <div className="toolrow">
            <Button ref={nextRef} size="big" onClick={() => dispatch({ type: "next" })}>
              {t("gw.fill.next")}
              <ArrowRight className="ic flip" aria-hidden="true" />
            </Button>
          </div>
        )}
        {state.finished && <DoneBox text={t("gw.fill.done", { n: state.items.length })} cta={t("game.results")} busy={busy} onClick={() => onFinish(result)} />}
      </div>
    </>
  );
}

/* ------------------------------ Sentence builder ------------------------------ */

function sentenceText(m: SentenceMessage, t: T, total: number): string {
  switch (m.kind) {
    case "start":
      return t("gw.sb.start");
    case "incomplete":
      return t("gw.sb.incomplete");
    case "wrong":
      return t("gw.sb.wrong", { right: m.right, total: m.total });
    case "right":
      return t(m.retry ? "gw.sb.rightRetry" : "gw.sb.right");
    case "hint":
      return t("gw.sb.hint", { word: m.word });
    case "nohint":
      return t("gw.nohint");
    case "finished":
      return t("gw.sb.done", { n: total });
  }
}

export function SentenceBuilderGame({ content, seed, explorer, sound, onFinish, busy, band }: GameProps) {
  const { t } = useI18n();
  const tap = useTap();
  const level: WordLevel = wordLevel(band, explorer);
  const [state, dispatch] = useReducer(sentenceReducer, null, () => initSentence(content.sentenceBuilds, seed, level));
  const result = sentenceResult(state);
  useReportProgress(result);
  const boardRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const queueFocus = useQueuedFocus(boardRef);
  const solved = state.firstTry + state.retried;
  const wrong = state.message.kind === "wrong" ? state.message : null;
  const right = state.message.kind === "right" || (state.message.kind === "finished" && state.done) ? state.message : null;
  useBeep(sound, wrong, 220);
  useBeep(sound, right, rightTone(state.combo));
  useEffect(() => {
    if (state.done && !state.finished) nextRef.current?.focus();
  }, [state.done, state.finished, state.index]);

  const item = state.items[state.index];
  // Backspace / Escape take the last word back. Listened on the board itself (it is not an interactive element).
  const onKey = useRef<(e: KeyboardEvent) => void>(() => undefined);
  useEffect(() => {
    onKey.current = (e) => {
      if ((e.key === "Backspace" || e.key === "Escape") && !state.done && state.placed.length > 0) {
        e.preventDefault();
        const id = state.placed[state.placed.length - 1];
        dispatch({ type: "undo" });
        queueFocus((root) => root.querySelector<HTMLElement>(`button[data-tile="${id}"]`));
      }
    };
  });
  useEffect(() => {
    const board = boardRef.current;
    if (!board) return;
    const listener = (e: KeyboardEvent) => onKey.current(e);
    board.addEventListener("keydown", listener);
    return () => board.removeEventListener("keydown", listener);
  }, [boardRef]);
  if (!item) return noItems(t);
  const dir = textDir(item.words.join(" "));
  const textOf = (id: number) => item.tiles.find((x) => x.id === id)?.text ?? "";
  const built = state.placed.map(textOf).join(" ");

  const place = (id: number, e: MouseEvent<HTMLButtonElement>) => {
    const enabled = [...(boardRef.current?.querySelectorAll<HTMLButtonElement>("button[data-tile]:not(:disabled)") ?? [])];
    const at = enabled.indexOf(e.currentTarget);
    const full = state.placed.length + 1 >= item.words.length;
    dispatch({ type: "place", id });
    queueFocus((root) => (full ? root.querySelector<HTMLElement>("[data-check]") : nthEnabled(root, at)));
  };
  const take = (slot: number) => {
    const id = state.placed[slot];
    dispatch({ type: "take", slot });
    queueFocus((root) => root.querySelector<HTMLElement>(`button[data-tile="${id}"]`));
  };

  return (
    <>
      <WordsBar label={t("gw.progress", { n: state.index + 1, total: state.items.length })} done={state.index + (state.done ? 1 : 0)} total={state.items.length} result={result} xp={state.xp} combo={state.combo} explorer={explorer} />
      <div ref={boardRef} className="board gw">
        <div className="gw-stage">
          <XpPop xp={state.gain} id={solved} />
          <Burst id={solved} />
          <p className="muted how">{t("gw.sb.how")}</p>
          <div className={`gw-tray ${wrong ? "gw-halo" : ""}`} key={`t${state.wrongTries}`} dir={dir} role="group" aria-label={t("gw.sb.tray")}>
            {item.words.map((_, i) => {
              const id = state.placed[i];
              if (id === undefined)
                return (
                  <span key={i} className="gw-slot empty">
                    <span className="sr">{t("gw.sb.slotEmpty", { n: i + 1 })}</span>
                  </span>
                );
              return (
                <button
                  key={i}
                  type="button"
                  className={`gw-slot full ${state.wrongSlots.includes(i) ? "gw-halo" : ""} ${state.done ? "gw-good" : ""}`}
                  disabled={state.done}
                  aria-label={t("gw.sb.slotFull", { n: i + 1, word: textOf(id) })}
                  onClick={() => take(i)}
                >
                  {textOf(id)}
                </button>
              );
            })}
          </div>
          {explorer && state.placed.length > 0 && (
            <div className="gw-ra">
              <ReadAloud text={built} />
            </div>
          )}
          <ul className="gw-bank" dir={dir} aria-label={t("gw.sb.bank")}>
            {item.tiles.map((tile) => {
              const used = state.placed.includes(tile.id);
              return (
                <li key={tile.id} className="gw-ow">
                  <motion.div className="gw-tapw" {...tap}>
                    <button type="button" data-tile={tile.id} className={`gw-tile ${used ? "gone" : ""}`} disabled={used || state.done} onClick={(e) => place(tile.id, e)}>
                      <bdi>{tile.text}</bdi>
                    </button>
                  </motion.div>
                </li>
              );
            })}
          </ul>
          {!explorer && <p className="muted small gw-keys">{t("gw.sb.keys")}</p>}
        </div>
        <Live text={sentenceText(state.message, t, state.items.length)} />
        {!state.done && (
          <Tools explorer={explorer} onHint={() => dispatch({ type: "hint" })}>
            <Button variant="secondary" onClick={() => dispatch({ type: "clear" })}>
              {t("gw.sb.clear")}
            </Button>
            <Button data-check="" onClick={() => dispatch({ type: "check" })}>
              <Check className="ic" aria-hidden="true" />
              {t("gw.sb.check")}
            </Button>
          </Tools>
        )}
        {state.done && !state.finished && (
          <div className="toolrow">
            <Button ref={nextRef} size="big" onClick={() => dispatch({ type: "next" })}>
              {t("gw.sb.next")}
              <ArrowRight className="ic flip" aria-hidden="true" />
            </Button>
          </div>
        )}
        {state.finished && <DoneBox text={t("gw.sb.done", { n: state.items.length })} cta={t("game.results")} busy={busy} onClick={() => onFinish(result)} />}
      </div>
    </>
  );
}

/* --------------------------------- Story trail --------------------------------- */

function storyText(m: StoryMessage, t: T, checkpoints: number): string {
  switch (m.kind) {
    case "read":
      return t("gw.st.read");
    case "ask":
      return t("gw.st.ask");
    case "wrong":
      return t("gw.st.wrong");
    case "right":
      return t(m.retry ? "gw.st.rightRetry" : "gw.st.right");
    case "hint":
      return t("gw.st.hint", { label: m.label });
    case "nohint":
      return t("gw.nohint");
    case "finished":
      return t("gw.st.done", { n: checkpoints });
  }
}

export function StoryTrailGame({ content, seed, explorer, sound, onFinish, busy, band }: GameProps) {
  const { t } = useI18n();
  const level: WordLevel = wordLevel(band, explorer);
  const [state, dispatch] = useReducer(storyReducer, null, () => initStory(content.story, seed, level));
  const result = storyResult(state);
  useReportProgress(result);
  const continueRef = useRef<HTMLButtonElement>(null);
  const optsRef = useRef<HTMLUListElement>(null);
  const solved = state.firstTry + state.retried;
  const wrong = state.message.kind === "wrong" ? state.message : null;
  const right = state.message.kind === "right" ? state.message : null;
  useBeep(sound, wrong, 220);
  useBeep(sound, right, rightTone(state.combo));
  useEffect(() => {
    // After reading, Continue has focus; at a checkpoint the first answer does.
    if (state.finished) return;
    if (state.phase === "ask") optsRef.current?.querySelector<HTMLElement>("button:not(:disabled)")?.focus();
    else continueRef.current?.focus();
  }, [state.phase, state.index, state.finished]);

  const page = state.pages[state.index];
  if (!page) return noItems(t);
  const checkpoints = storyCheckpoints(state);
  const lastPage = state.index === state.pages.length - 1;
  const dir = textDir(page.text);

  return (
    <>
      <WordsBar label={t("gw.st.page", { n: state.index + 1, total: state.pages.length })} done={0} total={0} result={result} xp={state.xp} combo={state.combo} explorer={explorer} />
      <div className="board gw">
        <ol className="gw-trail" aria-label={t("gw.st.trail")}>
          {state.pages.map((p, i) => {
            const passed = i < state.index || (i === state.index && (state.finished || state.phase === "answered"));
            const now = i === state.index && !state.finished;
            return (
              <li key={i} className={`gw-stop ${passed ? "done" : now ? "now" : ""}`} aria-current={now ? "step" : undefined}>
                <span className="gw-pin" aria-hidden="true">
                  {passed ? <Check className="ic" /> : p.question ? <Flag className="ic" /> : i + 1}
                </span>
                <span className="sr">{t(passed ? "gw.st.stopDone" : now ? "gw.st.stopNow" : "gw.st.stop", { n: i + 1 })}</span>
              </li>
            );
          })}
        </ol>
        <div className="gw-stage">
          <XpPop xp={state.gain} id={solved} />
          <Burst id={solved} />
          <article className="gw-page" dir={dir}>
            <p>{page.text}</p>
          </article>
          {explorer && (
            <div className="gw-ra">
              <ReadAloud text={page.question && state.phase !== "read" ? `${page.text} ${page.question}` : page.text} />
            </div>
          )}
          {page.question && state.phase !== "read" && (
            <>
              <p className="qtext gw-q" id="gw-q" dir={textDir(page.question)}>
                <b className="gw-flag">{t("gw.st.checkpoint")}</b> {page.question}
              </p>
              <OptionList
                listRef={optsRef}
                options={page.options}
                tried={state.tried}
                removed={state.removed}
                disabled={state.phase === "answered"}
                explorer={explorer}
                label={t("gw.st.options")}
                notText={t("gw.st.markNot")}
                outText={t("gw.st.markOut")}
                onPick={(option) => dispatch({ type: "pick", option })}
              />
            </>
          )}
        </div>
        <Live text={storyText(state.message, t, checkpoints)} />
        {state.phase === "ask" && <Tools explorer={explorer} onHint={() => dispatch({ type: "hint" })} />}
        {!state.finished && state.phase !== "ask" && (
          <div className="toolrow">
            <Button ref={continueRef} size="big" onClick={() => dispatch({ type: "continue" })}>
              {lastPage && (state.phase === "answered" || !page.question) ? t("gw.st.finish") : t("gw.st.continue")}
              <ArrowRight className="ic flip" aria-hidden="true" />
            </Button>
          </div>
        )}
        {state.finished && <DoneBox text={t("gw.st.done", { n: checkpoints })} cta={t("game.results")} busy={busy} onClick={() => onFinish(result)} />}
      </div>
    </>
  );
}

/* --------------------------------- Letter bloom --------------------------------- */

function lettersText(m: LettersMessage, t: T, total: number): string {
  switch (m.kind) {
    case "start":
      return t("gw.lb.start");
    case "incomplete":
      return t("gw.lb.incomplete");
    case "wrong":
      return t("gw.lb.wrong", { right: m.right, total: m.total });
    case "right":
      return t(m.retry ? "gw.lb.rightRetry" : "gw.lb.right", { word: m.word });
    case "hint":
      return t("gw.lb.hint", { letter: m.letter });
    case "nohint":
      return t("gw.nohint");
    case "shuffled":
      return t("gw.lb.shuffled");
    case "finished":
      return t("gw.lb.done", { n: total });
  }
}

export function LettersGame({ content, seed, explorer, sound, onFinish, busy, band }: GameProps) {
  const { t } = useI18n();
  const tap = useTap();
  const level: WordLevel = wordLevel(band, explorer);
  const [state, dispatch] = useReducer(lettersReducer, null, () => {
    const words = content.spellWords?.length ? content.spellWords : spellWordsFromPairs(content.pairs ?? []);
    return initLetters(words, seed, level);
  });
  const result = lettersResult(state);
  useReportProgress(result);
  const boardRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const queueFocus = useQueuedFocus(boardRef);
  const solved = state.firstTry + state.retried;
  const wrong = state.message.kind === "wrong" ? state.message : null;
  const right = state.message.kind === "right" || (state.message.kind === "finished" && state.done) ? state.message : null;
  useBeep(sound, wrong, 220);
  useBeep(sound, right, rightTone(state.combo));
  useEffect(() => {
    if (state.done && !state.finished) nextRef.current?.focus();
  }, [state.done, state.finished, state.index]);

  // Typing a letter places it; Backspace takes the last one back; Enter checks (unless a button has focus: then Enter presses it).
  // Enter acts on key-up so the focus move that follows a right answer cannot press the button that takes focus.
  const playing = !state.finished && !state.done;
  useEffect(() => {
    if (!playing) return;
    let armed = false;
    const down = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "Backspace") {
        e.preventDefault();
        dispatch({ type: "undo" });
      } else if (e.key === "Enter") {
        armed = !(e.target instanceof HTMLButtonElement);
      } else if (e.key.length === 1 && /\p{L}/u.test(e.key)) {
        dispatch({ type: "type", ch: e.key });
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || !armed) return;
      armed = false;
      dispatch({ type: "check" });
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [playing]);

  const item = state.items[state.index];
  if (!item) return noItems(t);
  const dir = textDir(item.word);
  const tileOf = (id: number) => item.tiles.find((x) => x.id === id);

  const place = (id: number, e: MouseEvent<HTMLButtonElement>) => {
    const enabled = [...(boardRef.current?.querySelectorAll<HTMLButtonElement>("button[data-tile]:not(:disabled)") ?? [])];
    const at = enabled.indexOf(e.currentTarget);
    const full = state.placed.length + 1 >= item.letters.length;
    dispatch({ type: "place", id });
    queueFocus((root) => (full ? root.querySelector<HTMLElement>("[data-check]") : nthEnabled(root, at)));
  };
  const take = (slot: number) => {
    const id = state.placed[slot];
    dispatch({ type: "take", slot });
    queueFocus((root) => root.querySelector<HTMLElement>(`button[data-tile="${id}"]`));
  };

  return (
    <>
      <WordsBar label={t("gw.progress", { n: state.index + 1, total: state.items.length })} done={state.index + (state.done ? 1 : 0)} total={state.items.length} result={result} xp={state.xp} combo={state.combo} explorer={explorer} />
      <div ref={boardRef} className="board gw">
        <div className="gw-stage">
          <XpPop xp={state.gain} id={solved} />
          <Burst id={solved} />
          <p className="muted how">{t("gw.lb.how")}</p>
          <p className="gw-clue">
            <b>{t("gw.lb.clue", { hint: item.hint })}</b> <span className="muted">· {t("gw.lb.count", { n: item.letters.length })}</span>
          </p>
          {explorer && (
            <div className="gw-ra">
              <ReadAloud text={state.done ? item.word : item.hint} />
            </div>
          )}
          <div className={`gw-tray gw-letters ${wrong ? "gw-halo" : ""}`} key={`t${state.wrongTries}`} dir={dir} role="group" aria-label={t("gw.lb.answer")}>
            {item.letters.map((_, i) => {
              const id = state.placed[i];
              if (id === undefined)
                return (
                  <span key={i} className="gw-slot empty">
                    <span className="sr">{t("gw.lb.slotEmpty", { n: i + 1 })}</span>
                  </span>
                );
              const letter = tileOf(id)?.ch ?? "";
              return (
                <button
                  key={i}
                  type="button"
                  className={`gw-slot full ${state.wrongSlots.includes(i) ? "gw-halo" : ""} ${state.done ? "gw-good" : ""}`}
                  disabled={state.done}
                  aria-label={t("gw.lb.slotFull", { n: i + 1, letter })}
                  onClick={() => take(i)}
                >
                  {letter}
                </button>
              );
            })}
          </div>
          <ul className="gw-bank gw-lbank" dir={dir} aria-label={t("gw.lb.bank")}>
            {state.order.map((id) => {
              const tile = tileOf(id);
              const used = state.placed.includes(id);
              return (
                <li key={id} className="gw-ow">
                  <motion.div className="gw-tapw" {...tap}>
                    <button type="button" data-tile={id} className={`gw-tile gw-ltr ${used ? "gone" : ""}`} disabled={used || state.done} onClick={(e) => place(id, e)}>
                      <bdi>{tile?.ch}</bdi>
                      {used && <span className="sr"> ({t("gw.lb.used")})</span>}
                    </button>
                  </motion.div>
                </li>
              );
            })}
          </ul>
        </div>
        <Live text={lettersText(state.message, t, state.items.length)} />
        {!state.done && (
          <Tools explorer={explorer} onHint={() => dispatch({ type: "hint" })}>
            <Button variant="secondary" onClick={() => dispatch({ type: "shuffle" })}>
              <Shuffle className="ic" aria-hidden="true" />
              {t("gw.lb.shuffle")}
            </Button>
            <Button variant="secondary" onClick={() => dispatch({ type: "clear" })}>
              {t("gw.lb.clear")}
            </Button>
            <Button data-check="" onClick={() => dispatch({ type: "check" })}>
              <Check className="ic" aria-hidden="true" />
              {t("gw.lb.check")}
            </Button>
          </Tools>
        )}
        {state.done && !state.finished && (
          <div className="toolrow">
            <Button ref={nextRef} size="big" onClick={() => dispatch({ type: "next" })}>
              {t("gw.lb.next")}
              <ArrowRight className="ic flip" aria-hidden="true" />
            </Button>
          </div>
        )}
        {state.finished && <DoneBox text={t("gw.lb.done", { n: state.items.length })} cta={t("game.results")} busy={busy} onClick={() => onFinish(result)} />}
      </div>
    </>
  );
}
