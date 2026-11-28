"use client";
import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type RefObject } from "react";
import { animate, motion, useReducedMotion } from "motion/react";
import { Check, Trophy } from "lucide-react";
import type { ChallengeEntry, ChallengeMode } from "@helpo/shared";
import { useI18n } from "@/lib/i18n";
import { DUR, EASE, IS_TEST, SPRING } from "@/lib/motion";
import { formatClock, medalFor, rankEntries, roundFraction } from "@/lib/challenge";
import { Confetti } from "@/components/ui/motion";

/* ------------------------------------------------ TimerRing ------------------------------------------------ */

const RING_R = 44;
const RING_C = 2 * Math.PI * RING_R;

/** The time shown to assistive tech only changes every 10 s and at 5, 4, 3, 2, 1, so a screen reader is not chattering. */
const isAnnounced = (s: number) => s <= 5 || s % 10 === 0;

/**
 * A round timer: an SVG ring that drains (stroke-dashoffset only) with the time in the middle. It turns amber under
 * 10 seconds and never red. `size` is a CSS length (or px number); without it the ring follows `--ch-ring`.
 */
export function TimerRing({ seconds, total, size, label }: { seconds: number; total: number; size?: number | string; label?: string }) {
  const { t } = useI18n();
  const left = Math.max(0, Math.round(seconds));
  const [announced, setAnnounced] = useState(left);
  if (isAnnounced(left) && announced !== left) setAnnounced(left);
  const low = left <= 10;
  const offset = RING_C * (1 - roundFraction(left, total));
  const style = size === undefined ? undefined : ({ "--ring": typeof size === "number" ? `${size}px` : size } as CSSProperties);
  return (
    <div className={`ch-ring${low ? " is-low" : ""}`} style={style} role="timer" aria-label={announced === 0 ? t("ca.timer.up") : t("ca.timer.label", { time: formatClock(announced) })}>
      <svg viewBox="0 0 100 100" aria-hidden="true" focusable="false">
        <circle className="ch-ring-track" cx="50" cy="50" r={RING_R} />
        <circle className="ch-ring-arc" cx="50" cy="50" r={RING_R} strokeDasharray={RING_C} strokeDashoffset={offset} transform="rotate(-90 50 50)" />
      </svg>
      <div className="ch-ring-text" aria-hidden="true">
        <bdi dir="ltr" className="ch-ring-time">{formatClock(left)}</bdi>
        {label ? <span className="ch-ring-cap">{label}</span> : null}
      </div>
    </div>
  );
}

/* ------------------------------------------------ points tween ------------------------------------------------ */

/** A score that ticks from its previous value to the new one. Static (the final number) under reduced motion and in tests. */
function Points({ value }: { value: number }) {
  const reduce = useReducedMotion();
  const last = useRef(value);
  const [shown, setShown] = useState<number | null>(null);
  useEffect(() => {
    const from = last.current;
    last.current = value;
    if (reduce || IS_TEST || from === value) return;
    const controls = animate(from, value, {
      duration: 0.7,
      ease: EASE.out,
      onUpdate: (v) => {
        last.current = v;
        setShown(Math.round(v));
      },
      onComplete: () => {
        last.current = value;
        setShown(null);
      },
    });
    return () => controls.stop();
  }, [value, reduce]);
  return <bdi dir="ltr" className="ch-num">{shown ?? value}</bdi>;
}

/* ------------------------------------------------ LeaderboardList ------------------------------------------------ */

/**
 * The live leaderboard. Rows reorder with a layout spring (a row slides to its new rank), points tick up, the top three
 * wear medals, and a check shows who has finished the round. `you` highlights a row by entry id; `hideRank` drops the
 * rank numbers and medals (Explorer students are never ranked one against another); `max` caps the rows (your own row
 * is kept at the end when you fall outside the cap).
 */
export function LeaderboardList({ entries, mode, you, hideRank, max }: { entries: ChallengeEntry[]; mode: ChallengeMode; you?: string | null; hideRank?: boolean; max?: number }) {
  const { t } = useI18n();
  const ranked = rankEntries(entries);
  let rows = max ? ranked.slice(0, max) : ranked;
  if (max && you && !rows.some((r) => r.entry.id === you)) {
    const mine = ranked.find((r) => r.entry.id === you);
    if (mine) rows = [...rows, mine];
  }
  return (
    <ol className={`ch-board${hideRank ? " no-rank" : ""}`} data-mode={mode} aria-label={t("ca.board")}>
      {rows.map(({ entry, rank }) => {
        const medal = !hideRank && entry.points > 0 ? medalFor(rank) : null;
        const mine = you === entry.id;
        return (
          <motion.li
            key={entry.id}
            layout="position"
            transition={SPRING.soft}
            className={`ch-row${mine ? " is-you" : ""}${medal ? ` medal m${rank}` : ""}${entry.finishedCurrentRound ? " is-done" : ""}`}
            aria-current={mine ? "true" : undefined}
          >
            {hideRank ? null : (
              <span className="ch-rank">
                {medal ? <span aria-hidden="true">{medal}</span> : <bdi dir="ltr">{rank}</bdi>}
                <span className="sr">{t("ca.rank", { n: rank })}</span>
              </span>
            )}
            <span className="ch-emoji" aria-hidden="true">{entry.emoji ?? ""}</span>
            <span className="ch-name">
              {entry.name}
              {mine ? <em className="ch-you"> ({t("ca.you")})</em> : null}
            </span>
            {entry.finishedCurrentRound ? (
              <span className="ch-check" title={t("ca.finished.row")}>
                <Check className="ic" aria-hidden="true" />
                <span className="sr">{t("ca.finished.row")}</span>
              </span>
            ) : null}
            {entry.lastTimeSec != null ? (
              <span className="ch-time" aria-label={t("ca.time.label", { n: entry.lastTimeSec })}>
                <bdi dir="ltr" aria-hidden="true">{formatClock(entry.lastTimeSec)}</bdi>
              </span>
            ) : null}
            <span className="ch-pts">
              <Points value={entry.points} />
              <span className="ch-pts-u">{t("ca.pts")}</span>
            </span>
          </motion.li>
        );
      })}
    </ol>
  );
}

/* ------------------------------------------------ Podium ------------------------------------------------ */

/** Champions: first place in the middle and tallest, trophy on top, one calm burst of confetti. Handles 1, 2 or 3 entries. */
export function Podium({ entries, mode, compact }: { entries: ChallengeEntry[]; mode: ChallengeMode; compact?: boolean }) {
  const { t } = useI18n();
  const reduce = useReducedMotion();
  const top = rankEntries(entries.slice(0, 3));
  const still = reduce || IS_TEST;
  return (
    <div className={`ch-podium${compact ? " compact" : ""}`} data-mode={mode}>
      {top.length > 0 && top[0].entry.points > 0 ? <Confetti pieces={compact ? 12 : 26} /> : null}
      <ol className="ch-podium-row" aria-label={t("ca.podium")}>
        {top.map(({ entry, rank }, i) => {
          const place = Math.min(3, Math.max(1, rank));
          return (
            <li key={entry.id} className={`ch-step p${place}`} data-place={place}>
              {place === 1 ? (
                <motion.span className="ch-trophy" aria-hidden="true" initial={still ? false : { y: 0 }} animate={still ? undefined : { y: [0, -14, 0] }} transition={{ delay: 0.9, duration: 0.9, ease: EASE.out }}>
                  <Trophy className="ic" />
                </motion.span>
              ) : null}
              <span className="ch-step-who">
                <span className="ch-emoji" aria-hidden="true">{entry.emoji ?? medalFor(place)}</span>
                <b className="ch-step-name">{mode === "TEAMS" ? <span className="ch-kicker">{t("ca.team")}</span> : null}{entry.name}</b>
                <span className="ch-step-pts">
                  <bdi dir="ltr">{entry.points}</bdi> <span className="ch-pts-u">{t("ca.pts")}</span>
                </span>
              </span>
              <motion.span
                className="ch-block"
                initial={still ? false : { scaleY: 0, opacity: 0 }}
                animate={{ scaleY: 1, opacity: 1 }}
                transition={still ? { duration: DUR.fast } : { ...SPRING.soft, delay: 0.15 + (2 - i) * 0.25 }}
              >
                <span className="ch-block-n" aria-hidden="true"><bdi dir="ltr">{place}</bdi></span>
                <span className="sr">{t("ca.place", { n: place })}</span>
              </motion.span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/* ------------------------------------------------ DuelBars ------------------------------------------------ */

/** Head-to-head bars for DUEL mode: both bars grow outward from the middle (scaleX), the leader's bar turns gold. */
export function DuelBars({ duels }: { duels: { a: ChallengeEntry; b: ChallengeEntry }[] }) {
  const { t } = useI18n();
  return (
    <ul className="ch-duels" aria-label={t("ca.duels")}>
      {duels.map(({ a, b }) => {
        const top = Math.max(a.points, b.points, 1);
        const lead = a.points === b.points ? null : a.points > b.points ? "a" : "b";
        const bar = (side: "a" | "b", e: ChallengeEntry) => (
          <span className={`ch-duel-track ${side}`} aria-hidden="true">
            <motion.span className={`ch-duel-bar ${side}${lead === side ? " lead" : ""}`} initial={false} animate={{ scaleX: e.points / top }} transition={SPRING.soft} data-share={Math.round((e.points / top) * 100)} />
          </span>
        );
        return (
          <li key={`${a.id}:${b.id}`} className="ch-duel">
            <span className="ch-duel-who a">
              <span className="ch-emoji" aria-hidden="true">{a.emoji ?? ""}</span>
              <b>{a.name}</b>
              {a.finishedCurrentRound ? <Check className="ic ch-check" aria-label={t("ca.finished.row")} /> : null}
            </span>
            <span className="ch-duel-pts a"><Points value={a.points} /></span>
            {bar("a", a)}
            <span className="ch-vs" aria-hidden="true">{t("ca.duel.vs")}</span>
            {bar("b", b)}
            <span className="ch-duel-pts b"><Points value={b.points} /></span>
            <span className="ch-duel-who b">
              <b>{b.name}</b>
              <span className="ch-emoji" aria-hidden="true">{b.emoji ?? ""}</span>
              {b.finishedCurrentRound ? <Check className="ic ch-check" aria-label={t("ca.finished.row")} /> : null}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/* ------------------------------------------------ CountdownOverlay ------------------------------------------------ */

const STEP_MS = 800;
const GO_MS = 700;

/** 3, 2, 1, "Go!" over the arena. Each number springs in and fades (a plain text swap under reduced motion). Calls `onDone` once. */
export function CountdownOverlay({ from = 3, onDone }: { from?: number; onDone: () => void }) {
  const { t } = useI18n();
  const reduce = useReducedMotion();
  const [n, setN] = useState(from);
  const doneRef = useRef(onDone);
  const fired = useRef(false);
  useEffect(() => {
    doneRef.current = onDone;
  }, [onDone]);
  useEffect(() => {
    const id = setTimeout(() => {
      if (n > 0) setN(n - 1);
      else if (!fired.current) {
        fired.current = true;
        doneRef.current();
      }
    }, n > 0 ? STEP_MS : GO_MS);
    return () => clearTimeout(id);
  }, [n]);
  const text = n > 0 ? String(n) : t("ca.go");
  const still = reduce || IS_TEST;
  return (
    <div className="ch-count" role="status" aria-live="polite">
      <span className="sr">{n > 0 ? t("ca.countdown", { n }) : t("ca.go")}</span>
      <motion.span
        key={n}
        className={`ch-count-n${n === 0 ? " go" : ""}`}
        aria-hidden="true"
        initial={still ? false : { scale: 1.7, opacity: 0 }}
        animate={still ? undefined : { scale: [1.7, 1, 1, 0.92], opacity: [0, 1, 1, 0] }}
        transition={still ? undefined : { duration: STEP_MS / 1000, times: [0, 0.28, 0.72, 1], ease: EASE.out }}
      >
        {n > 0 ? <bdi dir="ltr">{text}</bdi> : text}
      </motion.span>
    </div>
  );
}

/* ------------------------------------------------ useFullscreen ------------------------------------------------ */

const subscribeFullscreen = (cb: () => void) => {
  document.addEventListener("fullscreenchange", cb);
  return () => document.removeEventListener("fullscreenchange", cb);
};

/** Fullscreen for one element: `{ active, toggle, supported }`. `supported` is false on the server and where the API is missing. */
export function useFullscreen(ref: RefObject<HTMLElement | null>) {
  const supported = useSyncExternalStore(subscribeFullscreen, () => document.fullscreenEnabled === true, () => false);
  const active = useSyncExternalStore(subscribeFullscreen, () => Boolean(ref.current) && document.fullscreenElement === ref.current, () => false);
  const toggle = () => {
    if (!supported) return;
    if (document.fullscreenElement) void document.exitFullscreen?.()?.catch?.(() => undefined);
    else void ref.current?.requestFullscreen?.()?.catch?.(() => undefined);
  };
  return { active, toggle, supported };
}
