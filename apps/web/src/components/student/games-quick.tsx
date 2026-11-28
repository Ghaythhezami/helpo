"use client";
import { useEffect, useReducer, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import { Check, Clock, Flame, Lightbulb, Loader2, Lock, Sprout, Star, Volume2, X } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { SPRING } from "@/lib/motion";
import { bloomAnswers, bloomCorrectCount, bloomReducer, bloomResult, initBloom, type BloomState } from "@/lib/games/bloom";
import { initListen, listenLang, listenReducer, listenResult, type QuickLevel } from "@/lib/games/listen";
import { initReveal, REVEAL_AUTO_SECONDS, revealReducer, revealResult, uncoveredTiles, type RevealClue } from "@/lib/games/reveal";
import { initRush, rushReducer, rushResult, rushSeconds } from "@/lib/games/rush";
import type { GameResult } from "@/lib/games/result";
import { DoneBox, PointChips, Tools, useBeep, useReportProgress, useTap, XpPop, type BloomQuestion, type GameProps } from "./game-bits";
import { ReadAloud } from "./read-aloud";

/* ---------------------------------- shared bits ---------------------------------- */

/** The level from the student's band (default Navigator). The `explorer` prop always wins. */
function levelOf(props: GameProps): { level: QuickLevel; explorer: boolean; studio: boolean } {
  const band = props.band ?? "NAVIGATOR";
  const explorer = props.explorer || band === "EXPLORER";
  const studio = !explorer && band === "STUDIO";
  return { level: explorer ? "explorer" : studio ? "studio" : "navigator", explorer, studio };
}

/** Keys 1..count choose the nth option (not while typing in a field, not with a modifier). */
function useNumberKeys(count: number, enabled: boolean, onPick: (index: number) => void) {
  const pick = useRef(onPick);
  useEffect(() => {
    pick.current = onPick;
  });
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const n = Number(e.key);
      if (Number.isInteger(n) && n >= 1 && n <= count) pick.current(n - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [count, enabled]);
}

/** Calls `onTick` once a second while `active`; skips ticks while the tab is hidden (the clock pauses). */
function useTicker(active: boolean, onTick: () => void) {
  const tick = useRef(onTick);
  useEffect(() => {
    tick.current = onTick;
  });
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => {
      if (!document.hidden) tick.current();
    }, 1000);
    return () => clearInterval(id);
  }, [active]);
}

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

function TimeChip({ seconds }: { seconds: number }) {
  const { t } = useI18n();
  return (
    <span className="st neu" role="timer" aria-label={t("gq.timeLeft", { s: seconds })}>
      <Clock className="ic" aria-hidden="true" />
      <bdi dir="ltr">{clock(seconds)}</bdi>
    </span>
  );
}

/** Flame chip: consecutive first-try answers. Springs in; under reduced motion it only fades. */
function ComboChip({ n }: { n: number }) {
  const { t } = useI18n();
  const reduce = useReducedMotion();
  if (n < 2) return null;
  return (
    <motion.span
      key={n}
      className="st soft gq-combo"
      initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.8 }}
      animate={reduce ? { opacity: 1 } : { opacity: 1, scale: 1 }}
      transition={SPRING.playful}
    >
      <Flame className="ic" aria-hidden="true" />
      <bdi dir="ltr">{t("gq.combo", { n })}</bdi>
    </motion.span>
  );
}

function Progress({ label, total, done }: { label: string; total: number; done: number }) {
  return (
    <div className="progress">
      <span>{label}</span>
      <span className="dots" aria-hidden="true">
        {Array.from({ length: total }, (_, i) => (
          <i key={i} className={i < done ? "ok" : ""} />
        ))}
      </span>
    </div>
  );
}

type OptionState = "idle" | "right" | "not" | "out" | "locked";
interface OptionView {
  text: string;
  state: OptionState;
  /** The latest wrong pick: plays the calm amber halo. */
  miss?: boolean;
}

/** Numbered answer buttons (keys 1 to 5), 44 px or 64 px tall, with a quiet mark for the state. */
function OptionList({ label, options, explorer, disabled, onPick }: { label: string; options: OptionView[]; explorer: boolean; disabled: boolean; onPick: (index: number) => void }) {
  const { t } = useI18n();
  const reduce = useReducedMotion();
  const tap = useTap();
  return (
    <ul className="gq-opts" aria-label={label}>
      {options.map((o, i) => (
        <li key={i} className="tw">
          <motion.div
            className="gq-optw"
            initial={false}
            animate={reduce ? { opacity: 1 } : { scale: o.state === "right" ? 1.02 : 1 }}
            transition={SPRING.playful}
            {...(o.state === "idle" ? tap : {})}
          >
            <button
              type="button"
              className={`gq-opt c-answer ${o.state} ${o.miss ? "miss" : ""}`}
              disabled={disabled || o.state === "not" || o.state === "out" || o.state === "right"}
              aria-keyshortcuts={String(i + 1)}
              onClick={() => onPick(i)}
            >
              <span className="num" aria-hidden="true">
                <bdi dir="ltr">{i + 1}</bdi>
              </span>
              <span className="lab">{o.text}</span>
              {o.state === "right" && (
                <span className="mark">
                  <Check className="ic" aria-hidden="true" />
                  {t("gq.mark.right")}
                </span>
              )}
              {o.state === "not" && (
                <span className="mark">
                  <X className="ic" aria-hidden="true" />
                  {t("gq.mark.not")}
                </span>
              )}
              {o.state === "out" && (
                <span className="mark">
                  <Lightbulb className="ic" aria-hidden="true" />
                  {t("gq.mark.out")}
                </span>
              )}
              {o.state === "locked" && (
                <span className="mark">
                  <Lock className="ic" aria-hidden="true" />
                  {t("gq.mark.locked")}
                </span>
              )}
            </button>
          </motion.div>
          {explorer && <ReadAloud text={o.text} compact />}
        </li>
      ))}
    </ul>
  );
}

/** Option states for a multiple-choice round driven by tapped / removed / answer. */
function optionViews(options: string[], tapped: number[], removed: number[], answer: number, roundDone: boolean): OptionView[] {
  const lastMiss = tapped[tapped.length - 1];
  return options.map((text, i) => ({
    text,
    state: roundDone && i === answer ? "right" : tapped.includes(i) ? "not" : removed.includes(i) ? "out" : "idle",
    miss: i === lastMiss && !roundDone,
  }));
}

/** The live status line: polite, re-keyed so each message eases in. */
function Say({ children }: { children: ReactNode }) {
  return (
    <p className="msg" role="status" aria-live="polite">
      <span key={String(children)} className="msg-in">
        {children}
      </span>
    </p>
  );
}

/** Moves focus to the continue button when a round ends, so Enter or Space carries on. */
function useFocusWhen(active: boolean, deps: unknown[]) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (active) ref.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `deps` is the caller's trigger list
  }, [active, ...deps]);
  return ref;
}

/** Celebration only for a finished win. */
function Win({ result }: { result: GameResult }) {
  const won = result.total > 0 && result.firstTryCorrect + result.retriedCorrect >= Math.ceil(result.total / 2);
  return won ? <span className="win-bloom" aria-hidden="true" /> : null;
}

function Unknown() {
  const { t } = useI18n();
  return (
    <p className="muted" role="status">
      {t("game.unknown")}
    </p>
  );
}

/* ---------------------------------- Listen and pick ---------------------------------- */

const noSubscribe = () => () => undefined;
const speechAvailable = () => typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined";

/** Speaks `word` in its own language (Arabic script: ar-SA, otherwise en-US). */
function sayWord(word: string): boolean {
  if (!speechAvailable()) return false;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(word);
    u.lang = listenLang(word);
    u.rate = 0.9;
    window.speechSynthesis.speak(u);
    return true;
  } catch {
    return false;
  }
}

export function ListenGame(props: GameProps) {
  const { t } = useI18n();
  const { level, explorer } = levelOf(props);
  const [state, dispatch] = useReducer(listenReducer, props.content.pairs, (pairs) => initListen(pairs, props.seed, level));
  const result = listenResult(state);
  useReportProgress(result);
  const speech = useSyncExternalStore(noSubscribe, speechAvailable, () => true);
  const [shownRound, setShownRound] = useState(-1);
  const nextRef = useFocusWhen(state.roundDone && !state.finished, [state.round]);
  const round = state.rounds[state.round];
  const msg = state.message;
  const right = msg.kind === "found" ? msg : null;
  const wrong = msg.kind === "not-this" || msg.kind === "revealed" ? msg : null;
  useBeep(props.sound, wrong, 220);
  useBeep(props.sound, right, 600);
  useNumberKeys(round?.options.length ?? 0, !state.roundDone && !state.finished, (i) => dispatch({ type: "pick", index: i }));
  useEffect(() => {
    if (round && !state.finished) sayWord(round.word);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- speak when the round changes only
  }, [state.round]);
  useEffect(() => () => void (speechAvailable() && window.speechSynthesis.cancel()), []);

  if (!round) return <Unknown />;
  const showWord = explorer || !speech || shownRound === state.round || state.roundDone;
  const text = (() => {
    switch (msg.kind) {
      case "start":
        return t("gq.listen.start");
      case "not-this":
        return t("gq.listen.notThis", { picked: msg.picked, owner: msg.owner });
      case "found":
        return t(msg.retry ? "gq.listen.foundRetry" : "gq.listen.found", { word: round.word, meaning: msg.meaning });
      case "revealed":
        return t("gq.listen.revealed", { word: msg.word, meaning: msg.meaning });
      case "hint":
        return t("gq.listen.hint");
    }
  })();

  return (
    <>
      <div className="gstat">
        <Progress label={t("game.round.label", { n: state.round + 1, total: state.rounds.length })} total={state.rounds.length} done={state.round + (state.roundDone ? 1 : 0)} />
        <PointChips xp={state.xp} result={result} explorer={explorer} />
        <ComboChip n={state.combo} />
      </div>
      <div className="board gq-board">
        {state.finished && <Win result={result} />}
        <p className="muted how">{t("gq.listen.how")}</p>
        <div className="gq-stage">
          {speech && (
            <button type="button" className="gq-play" aria-label={t("gq.listen.play")} onClick={() => sayWord(round.word)}>
              <Volume2 className="ic" aria-hidden="true" />
            </button>
          )}
          {showWord ? (
            <p className="gq-word" lang={listenLang(round.word)} dir="auto" aria-label={t("gq.listen.word")}>
              {round.word}
            </p>
          ) : (
            <Button variant="secondary" onClick={() => setShownRound(state.round)}>
              {t("gq.listen.show")}
            </Button>
          )}
          {!speech && <p className="muted small">{t("gq.listen.noSpeech")}</p>}
        </div>
        <OptionList
          label={t("gq.listen.options")}
          options={optionViews(round.options, state.tapped, state.removed, round.answer, state.roundDone)}
          explorer={explorer}
          disabled={state.roundDone}
          onPick={(i) => dispatch({ type: "pick", index: i })}
        />
        {!explorer && <p className="muted small gq-keys">{t("gq.keysTip", { n: round.options.length })}</p>}
        <Say>{text}</Say>
        {!state.roundDone && <Tools explorer={explorer} onHint={() => dispatch({ type: "hint" })} />}
        {state.roundDone && !state.finished && (
          <div className="toolrow">
            <Button ref={nextRef} size="big" onClick={() => dispatch({ type: "next" })}>
              {t("gq.listen.next")}
            </Button>
          </div>
        )}
        {state.finished && <DoneBox text={t("gq.listen.done", { n: state.rounds.length })} cta={t("game.results")} busy={props.busy} onClick={() => props.onFinish(result)} />}
      </div>
    </>
  );
}

/* ---------------------------------- Clue reveal ---------------------------------- */

/** The hidden picture: an emoji under a grid of tiles that fade away in the round's seeded order. Decorative until revealed. */
function RevealPicture({ emoji, term, order, uncovered, done, cols }: { emoji: string; term: string; order: number[]; uncovered: number; done: boolean; cols: number }) {
  const { t } = useI18n();
  const open = new Set(order.slice(0, uncovered));
  return (
    <div className="gq-pic-wrap">
      <div
        className={`gq-pic ${done ? "done" : ""}`}
        data-testid="reveal-picture"
        {...(done ? { role: "img", "aria-label": t("gq.reveal.pictureFull", { term }) } : { "aria-hidden": true })}
      >
        <span className="gq-pic-emoji" aria-hidden="true">{emoji}</span>
        <div className="gq-pic-tiles" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }} aria-hidden="true">
          {order.map((_, k) => (
            <span key={k} className={`gq-pic-tile ${open.has(k) ? "open" : ""}`} data-open={open.has(k) ? "true" : "false"} />
          ))}
        </div>
      </div>
      <p className="sr" role="status" aria-live="polite">{t("gq.reveal.pictureLive", { n: uncovered, total: order.length })}</p>
    </div>
  );
}

export function RevealGame(props: GameProps) {
  const { t } = useI18n();
  const { level, explorer, studio } = levelOf(props);
  const [state, dispatch] = useReducer(revealReducer, props.content.pairs, (pairs) => initReveal(pairs, props.seed, level));
  const result = revealResult(state);
  useReportProgress(result);
  const nextRef = useFocusWhen(state.roundDone && !state.finished, [state.round]);
  const round = state.rounds[state.round];
  const msg = state.message;
  const right = msg.kind === "found" ? msg : null;
  const wrong = msg.kind === "not-this" || msg.kind === "revealed" ? msg : null;
  useBeep(props.sound, wrong, 220);
  useBeep(props.sound, right, 600);
  useNumberKeys(round?.options.length ?? 0, !state.roundDone && !state.finished, (i) => dispatch({ type: "pick", index: i }));
  // Studio only: a new clue arrives by itself. Explorer and Navigator reveal clues with the button.
  const auto = studio && !!round && !state.roundDone && !state.finished && state.shown < round.clues.length;
  useEffect(() => {
    if (!auto) return;
    const id = setTimeout(() => dispatch({ type: "clue" }), REVEAL_AUTO_SECONDS * 1000);
    return () => clearTimeout(id);
  }, [auto, state.round, state.shown]);

  if (!round) return <Unknown />;
  const clueText = (c: RevealClue) => (c.kind === "shape" ? t("gq.reveal.shape", { letter: c.letter, n: c.length }) : c.text);
  const text = (() => {
    switch (msg.kind) {
      case "start":
        return t("gq.reveal.start");
      case "clue":
        return t("gq.reveal.clueNow", { n: state.shown, text: clueText(round.clues[state.shown - 1]) });
      case "not-this":
        return t(msg.newClue ? "gq.reveal.notThisClue" : "gq.reveal.notThis", { picked: msg.picked });
      case "found":
        return t(msg.retry ? "gq.reveal.foundRetry" : msg.early ? "gq.reveal.foundEarly" : "gq.reveal.found", { term: msg.term });
      case "revealed":
        return t("gq.reveal.revealed", { term: msg.term });
      case "hint":
        return t("gq.reveal.hint", { wrong: msg.wrong });
    }
  })();

  return (
    <>
      <div className="gstat">
        <Progress label={t("game.round.label", { n: state.round + 1, total: state.rounds.length })} total={state.rounds.length} done={state.round + (state.roundDone ? 1 : 0)} />
        <PointChips xp={state.xp} result={result} explorer={explorer} />
        <span className="st soft gq-stars">
          <Star className="ic" aria-hidden="true" />
          {t("gq.reveal.stars", { n: state.stars })}
        </span>
        <ComboChip n={state.combo} />
      </div>
      <div className="board gq-board">
        {state.finished && <Win result={result} />}
        <p className="muted how">{t("gq.reveal.how")}</p>
        {round.emoji && (
          <RevealPicture
            emoji={round.emoji}
            term={round.term}
            order={round.tileOrder}
            uncovered={uncoveredTiles(round, state.shown, state.roundDone).length}
            done={state.roundDone}
            cols={explorer ? 3 : 4}
          />
        )}
        <ol className="gq-clues" aria-label={t("gq.reveal.clueN", { n: state.shown, total: round.clues.length })}>
          {round.clues.slice(0, state.shown).map((c, i) => (
            <li key={`${state.round}:${i}`} className={`gq-clue ${c.kind === "text" && c.full ? "full" : ""}`}>
              <span className="n">{t("gq.reveal.clueN", { n: i + 1, total: round.clues.length })}</span>
              <span className="tx" dir="auto">{clueText(c)}</span>
              {explorer && c.kind === "text" && <ReadAloud text={c.text} compact />}
            </li>
          ))}
          {state.removed.map((i) => (
            <li key={`h:${i}`} className="gq-clue extra">
              <Lightbulb className="ic" aria-hidden="true" />
              <span className="tx">{t("gq.reveal.hintLine", { wrong: round.options[i] })}</span>
            </li>
          ))}
        </ol>
        <OptionList
          label={t("gq.reveal.options")}
          options={optionViews(round.options, state.tapped, state.removed, round.answer, state.roundDone)}
          explorer={explorer}
          disabled={state.roundDone}
          onPick={(i) => dispatch({ type: "pick", index: i })}
        />
        {!explorer && <p className="muted small gq-keys">{t("gq.keysTip", { n: round.options.length })}</p>}
        {studio && <p className="muted small gq-keys">{t("gq.reveal.auto")}</p>}
        <Say>{text}</Say>
        {!state.roundDone && (
          <Tools explorer={explorer} onHint={() => dispatch({ type: "hint" })}>
            <Button variant="secondary" disabled={state.shown >= round.clues.length} onClick={() => dispatch({ type: "clue" })}>
              {t("gq.reveal.next")}
            </Button>
          </Tools>
        )}
        {state.roundDone && !state.finished && (
          <div className="toolrow">
            <Button ref={nextRef} size="big" onClick={() => dispatch({ type: "next" })}>
              {t("gq.reveal.nextRound")}
            </Button>
          </div>
        )}
        {state.finished && <DoneBox text={t("gq.reveal.done", { n: state.rounds.length })} cta={t("game.results")} busy={props.busy} onClick={() => props.onFinish(result)} />}
      </div>
    </>
  );
}

/* ---------------------------------- Pair rush ---------------------------------- */

export function RushGame(props: GameProps) {
  const { t } = useI18n();
  const { explorer, studio } = levelOf(props);
  // Never offered to Explorer; if it is rendered for one, the clock is off and play is untimed.
  const seconds = explorer ? null : rushSeconds(props.content.timeLimitSec, studio);
  const [state, dispatch] = useReducer(rushReducer, props.content.pairs, (pairs) => initRush(pairs, props.seed, seconds));
  const result = rushResult(state);
  useReportProgress(result);
  useTicker(seconds !== null && !state.finished, () => dispatch({ type: "tick" }));
  const msg = state.message;
  const right = msg.kind === "match" ? msg : null;
  const wrong = msg.kind === "miss" ? msg : null;
  useBeep(props.sound, wrong, 220);
  useBeep(props.sound, right, 600);

  if (state.pairs.length < 2) return <Unknown />;
  const text = (() => {
    switch (msg.kind) {
      case "start":
        return seconds === null ? t("gq.rush.untimed") : t("gq.rush.start");
      case "need-left":
        return t("gq.rush.needLeft");
      case "picked":
        return t("gq.rush.picked", { left: msg.left });
      case "match":
        return t("gq.rush.match", { left: msg.left, right: msg.right });
      case "miss":
        return msg.again ? t("gq.rush.missAgain", { left: msg.left, right: msg.right }) : t("gq.rush.miss");
      case "hint":
        return t("gq.rush.hint", { left: msg.left });
      case "time-up":
        return t("gq.rush.timeUp", { n: state.matched, total: state.pairs.length });
      case "all-done":
        return t("gq.rush.allDone", { n: state.bestCombo });
    }
  })();
  const column = (ids: number[], side: "left" | "right") => (
    <ul className="gq-col" aria-label={side === "left" ? t("gq.rush.terms") : t("gq.rush.meanings")}>
      {ids.map((id) => {
        const pair = state.pairs[id];
        const label = side === "left" ? pair.left : pair.right;
        const missed = state.lastMiss !== null && state.lastMiss[side] === id;
        return (
          <li key={`${side}:${id}`} className="tw gq-in">
            <button
              type="button"
              className={`gq-tile c-peri ${side} ${state.selected === id && side === "left" ? "sel" : ""} ${missed ? "miss" : ""} ${state.hinted === id ? "hint" : ""}`}
              aria-pressed={side === "left" ? state.selected === id : undefined}
              onClick={() => dispatch({ type: side === "left" ? "selectLeft" : "selectRight", id })}
            >
              <span dir="auto">{label}</span>
              {state.hinted === id && <span className="sr"> ({t("gq.rush.hintMark")})</span>}
            </button>
            {explorer && <ReadAloud text={label} compact />}
          </li>
        );
      })}
    </ul>
  );

  return (
    <>
      <div className="gstat">
        <div className="progress">
          <span>{t("gq.rush.matched", { n: state.matched, total: state.pairs.length })}</span>
        </div>
        {state.timeLeft !== null && <TimeChip seconds={state.timeLeft} />}
        <PointChips xp={state.xp} result={result} explorer={explorer} />
        <ComboChip n={state.combo} />
      </div>
      <div className="board gq-board">
        {state.finished && !state.timeUp && <span className="win-bloom" aria-hidden="true" />}
        <XpPop xp={msg.kind === "match" ? 10 : 0} id={state.matched} />
        <p className="muted how">{t("gq.rush.how")}</p>
        {!state.finished && (
          <div className="gq-cols">
            {column(state.left, "left")}
            {column(state.right, "right")}
          </div>
        )}
        <Say>{text}</Say>
        {!state.finished && <Tools explorer={explorer} onHint={() => dispatch({ type: "hint" })} />}
        {state.finished && (
          <DoneBox
            text={state.timeUp ? t("gq.rush.timeUp", { n: state.matched, total: state.pairs.length }) : t("gq.rush.allDone", { n: state.bestCombo })}
            cta={t("game.results")}
            busy={props.busy}
            onClick={() => props.onFinish(result)}
          />
        )}
      </div>
    </>
  );
}

/* ---------------------------------- Quiz bloom ---------------------------------- */

function bloomQuiz(props: GameProps): BloomQuestion[] | undefined {
  return props.quiz?.length ? props.quiz : (props.content as { quiz?: BloomQuestion[] }).quiz;
}

function bloomText(state: BloomState, t: ReturnType<typeof useI18n>["t"]): string {
  const msg = state.message;
  switch (msg.kind) {
    case "start":
      return t("gq.bloom.start");
    case "not-this":
      return t("gq.bloom.notThis", { explanation: msg.explanation });
    case "found":
      return t(msg.retry ? "gq.bloom.foundRetry" : "gq.bloom.found", { explanation: msg.explanation });
    case "revealed":
      return t("gq.bloom.revealed", { answer: msg.answer, explanation: msg.explanation });
    case "timeout":
      return t("gq.bloom.timeout", { answer: msg.answer, explanation: msg.explanation });
    case "skipped":
      return t("gq.bloom.skipped");
    case "locked":
      return t("gq.bloom.locked");
    case "hint":
      return t("gq.bloom.hint");
    case "finished":
      return t("gq.bloom.grading");
  }
}

export function QuizBloomGame(props: GameProps) {
  const { t } = useI18n();
  const { level, explorer, studio } = levelOf(props);
  const { gradeQuiz } = props;
  const [state, dispatch] = useReducer(bloomReducer, bloomQuiz(props), (quiz) => initBloom(quiz, level));
  const result = bloomResult(state);
  useReportProgress(result);
  const q = state.questions[state.index];
  const playing = state.phase === "play" && !state.finished;
  const nextRef = useFocusWhen(state.roundDone && playing, [state.index]);
  const msg = state.message;
  const right = msg.kind === "found" ? msg : null;
  const wrong = msg.kind === "not-this" || msg.kind === "revealed" || msg.kind === "timeout" ? msg : null;
  useBeep(props.sound, wrong, 220);
  useBeep(props.sound, right, 600);
  useNumberKeys(q?.options.length ?? 0, playing && !state.roundDone, (i) => dispatch({ type: "pick", index: i }));
  useTicker(studio && playing && !state.roundDone, () => dispatch({ type: "tick" }));

  // Deferred mode: the answers are not known here, so the server grades them all at the end.
  useEffect(() => {
    if (state.phase !== "grading") return;
    let live = true;
    void (async () => {
      try {
        if (!gradeQuiz) throw new Error("no grader");
        const reviews = await gradeQuiz(bloomAnswers(state));
        if (live) dispatch({ type: "graded", reviews });
      } catch {
        if (live) dispatch({ type: "gradeFailed" });
      }
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one grading run per attempt
  }, [state.phase, state.attempt]);

  if (!q) return <Unknown />;
  const instant = state.mode === "instant";
  const lastQuestion = state.index === state.questions.length - 1;
  const options: OptionView[] = instant
    ? optionViews(q.options, state.tapped, state.removed, q.correctIndex as number, state.roundDone)
    : q.options.map((text, i) => ({ text, state: state.answers[state.index] === i ? "locked" : "idle" }));
  const total = state.questions.length;

  return (
    <>
      <div className="gstat">
        <Progress label={t("gq.bloom.question", { n: state.index + 1, total })} total={total} done={state.index + (state.roundDone || state.phase !== "play" ? 1 : 0)} />
        {studio && state.timeLeft !== null && state.phase === "play" && <TimeChip seconds={state.timeLeft} />}
        {instant && <PointChips xp={state.xp} result={result} explorer={explorer} />}
        {instant && <ComboChip n={state.combo} />}
      </div>
      <div className="board gq-board">
        {state.finished && <Win result={result} />}
        {state.phase === "play" ? (
          <>
            <p className="qtext gq-q" id="gq-bloom-q" dir="auto">
              <Sprout className="ic" aria-hidden="true" /> {q.prompt}
            </p>
            {explorer && <ReadAloud text={q.prompt} />}
            <OptionList label={t("gq.bloom.options")} options={options} explorer={explorer} disabled={state.roundDone || state.finished} onPick={(i) => dispatch({ type: "pick", index: i })} />
            {!explorer && <p className="muted small gq-keys">{t("gq.keysTip", { n: q.options.length })}</p>}
            <Say>{bloomText(state, t)}</Say>
            {playing && !state.roundDone && instant && <Tools explorer={explorer} onHint={() => dispatch({ type: "hint" })} />}
            {playing && state.roundDone && (
              <div className="toolrow">
                <Button ref={nextRef} size="big" onClick={() => dispatch({ type: "next" })}>
                  {!instant && lastQuestion ? t("gq.bloom.check") : t("gq.bloom.next")}
                </Button>
              </div>
            )}
            {instant && state.finished && <DoneBox text={t("gq.bloom.done", { n: state.firstTry + state.retried, total })} cta={t("game.results")} busy={props.busy} onClick={() => props.onFinish(result)} />}
          </>
        ) : state.phase === "grading" ? (
          <p className="msg gq-wait" role="status" aria-live="polite">
            <Loader2 className="ic spin" aria-hidden="true" /> {t("gq.bloom.grading")}
          </p>
        ) : state.phase === "error" ? (
          <div className="gq-err" role="alert">
            <p>{t("gq.bloom.error")}</p>
            <Button size="big" onClick={() => dispatch({ type: "retryGrade" })}>
              {t("gq.bloom.retry")}
            </Button>
          </div>
        ) : (
          <>
            <h2 className="gq-rh">{t("gq.bloom.review")}</h2>
            <ol className="gq-review">
              {state.questions.map((question, i) => {
                const review = state.reviews.find((r) => r.questionId === question.id);
                const ok = !!review?.correct;
                return (
                  <li key={question.id} className={`gq-rv ${ok ? "ok" : "no"}`}>
                    <span className="st soft">
                      {ok ? <Check className="ic" aria-hidden="true" /> : <Sprout className="ic" aria-hidden="true" />}
                      {ok ? t("gq.bloom.bloomed") : t("gq.bloom.notYet")}
                    </span>
                    <b dir="auto">{question.prompt}</b>
                    {state.answers[i] === null && <span className="muted small">{t("gq.bloom.skippedMark")}</span>}
                    {!ok && review?.correctAnswer && <span dir="auto">{t("gq.bloom.right", { answer: review.correctAnswer })}</span>}
                    {review?.explanation && <span className="muted" dir="auto">{review.explanation}</span>}
                  </li>
                );
              })}
            </ol>
            <DoneBox text={t("gq.bloom.done", { n: bloomCorrectCount(state), total })} cta={t("game.results")} busy={props.busy} onClick={() => props.onFinish(result)} />
          </>
        )}
      </div>
    </>
  );
}
