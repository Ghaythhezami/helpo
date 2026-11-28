"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import type { Band, GameContent } from "@helpo/shared";
import { ArrowLeft, Check, Lightbulb, Medal, Trophy } from "lucide-react";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { bandUi } from "@/lib/band";
import { useStudentGame, usePractice, useStudentHome } from "@/lib/queries";
import { SPRING } from "@/lib/motion";
import {
  ARENA_BANDS,
  ARENA_BOTS,
  ARENA_MIN_QUESTIONS,
  arenaResult,
  buildQuestions,
  hintRemoves,
  botPlan,
  standings,
  type ArenaAnswer,
  type ArenaBotId,
  type ArenaLabels,
  type ArenaQuestion,
  type ArenaQuizItem,
  type Standing,
} from "@/lib/games/arena";
import { Button } from "@/components/ui/button";
import { Illus } from "@/components/ui/illus";
import { Async, EmptyState } from "@/components/ui/states";
import { ReadAloud } from "./read-aloud";

const BOT_KEYS: Record<ArenaBotId, MessageKey> = { robo: "solo.bot.robo", pixel: "solo.bot.pixel", nova: "solo.bot.nova" };
const LEVEL_KEYS: Record<Band, MessageKey> = { EXPLORER: "solo.level.EXPLORER", NAVIGATOR: "solo.level.NAVIGATOR", STUDIO: "solo.level.STUDIO" };
const TICK = 0.25;

/** Loads the lesson's practice list, picks the lesson's first game (its content feeds every kind) and opens the arena. */
export function ArenaPlay({ lessonId }: { lessonId: string }) {
  const { t } = useI18n();
  const practice = usePractice();
  return (
    <Async query={practice} label={t("solo.loading")} signInHref="/join" signInLabel={t("student.signin")}>
      {(p) => {
        const kind = p.lessons.find((l) => l.lessonId === lessonId)?.games[0];
        return kind ? <ArenaLoader lessonId={lessonId} kind={kind} /> : <ArenaEmpty />;
      }}
    </Async>
  );
}

function ArenaLoader({ lessonId, kind }: { lessonId: string; kind: Parameters<typeof useStudentGame>[1] }) {
  const { t } = useI18n();
  const data = useStudentGame(lessonId, kind);
  const home = useStudentHome();
  const band = home.data?.band ?? "NAVIGATOR";
  return (
    <Async query={data} label={t("solo.loading")} signInHref="/join" signInLabel={t("student.signin")}>
      {(g) => <ArenaScreen lessonId={lessonId} title={g.lessonTitle} content={g.content} band={band} />}
    </Async>
  );
}

function BackLink() {
  const { t } = useI18n();
  return (
    <Link className="arena-back" href="/play">
      <ArrowLeft className="ic flip" aria-hidden="true" />
      {t("game.back")}
    </Link>
  );
}

function ArenaEmpty() {
  const { t } = useI18n();
  return (
    <div className="arena">
      <div className="arena-bar">
        <BackLink />
        <h1>{t("solo.title")}</h1>
      </div>
      <EmptyState title={t("solo.empty.title")} action={<Link className="btn" href="/play">{t("practice.backToPractice")}</Link>}>
        {t("solo.empty.text")}
      </EmptyState>
    </div>
  );
}

type Phase = "intro" | "play" | "done";

/** The whole solo arena for one lesson. `quiz` only counts when its items carry a numeric correctIndex (a teacher preview). */
export function ArenaScreen({ lessonId, title, content, band, quiz }: { lessonId: string; title: string; content: GameContent; band: Band; quiz?: ArenaQuizItem[] }) {
  const { t } = useI18n();
  const [phase, setPhase] = useState<Phase>("intro");
  const [attempt, setAttempt] = useState(0);
  const [answers, setAnswers] = useState<ArenaAnswer[]>([]);
  const seed = `${lessonId}:arena:${attempt}`;
  const labels: ArenaLabels = useMemo(
    () => ({ yes: t("solo.true"), no: t("solo.false"), odd: t("solo.q.odd"), pair: t("solo.q.pair"), fill: t("solo.q.fill"), tf: t("solo.q.tf") }),
    [t],
  );
  const questions = useMemo(() => buildQuestions(content, seed, labels, quiz), [content, seed, labels, quiz]);
  if (questions.length < ARENA_MIN_QUESTIONS) return <ArenaEmpty />;
  const finish = (a: ArenaAnswer[]) => {
    setAnswers(a);
    setPhase("done");
  };
  return (
    <div className="arena" data-phase={phase}>
      <div className="arena-bar">
        <BackLink />
        <h1>{t("solo.title")}</h1>
        <span className="st soft">{t(LEVEL_KEYS[band])}</span>
      </div>
      {phase === "intro" && <Intro title={title} count={questions.length} band={band} onStart={() => setPhase("play")} />}
      {phase === "play" && <Race key={seed} questions={questions} seed={seed} band={band} onFinish={finish} />}
      {phase === "done" && (
        <Final
          questions={questions}
          answers={answers}
          seed={seed}
          band={band}
          onAgain={() => {
            setAttempt((n) => n + 1);
            setAnswers([]);
            setPhase("play");
          }}
        />
      )}
    </div>
  );
}

function Intro({ title, count, band, onStart }: { title: string; count: number; band: Band; onStart: () => void }) {
  const { t } = useI18n();
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const explorer = ARENA_BANDS[band].explorer;
  return (
    <section className="arena-card arena-intro" aria-labelledby="arena-intro-h">
      <Illus name="star-buddy" size={72} className="mascot" />
      <h2 id="arena-intro-h">{title}</h2>
      <span className="st neu">{t(LEVEL_KEYS[band])}</span>
      <p>{t("solo.intro.text", { n: count })}</p>
      <p className="muted">{explorer ? t("solo.intro.rules.explorer") : t("solo.intro.rules")}</p>
      <Button ref={ref} size="big" onClick={onStart}>{t("solo.start")}</Button>
    </section>
  );
}

function Race({ questions, seed, band, onFinish }: { questions: ArenaQuestion[]; seed: string; band: Band; onFinish: (a: ArenaAnswer[]) => void }) {
  const { t } = useI18n();
  const cfg = ARENA_BANDS[band];
  const ui = bandUi(band);
  const [done, setDone] = useState<ArenaAnswer[]>([]);
  const [current, setCurrent] = useState<ArenaAnswer | null>(null);
  const [hint, setHint] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [note, setNote] = useState("");
  const index = done.length;
  const q = questions[index];
  const revealed = current !== null;
  const lastRank = useRef(1);
  const elapsedRef = useRef(0);
  const chooseRef = useRef<(pick: number | null) => void>(() => undefined);
  const nextRef = useRef<HTMLButtonElement>(null);
  const headRef = useRef<HTMLHeadingElement>(null);

  const removed = useMemo(() => (hint ? hintRemoves(q, seed) : []), [hint, q, seed]);
  const canHint = !revealed && !hint && hintRemoves(q, seed).length > 0;

  const choose = useCallback(
    (pick: number | null) => {
      if (current) return;
      const answer: ArenaAnswer = { pick, elapsed, hint };
      setCurrent(answer);
      if (!cfg.explorer) {
        const rank = (standings(questions, [...done, answer], seed, band).find((s) => s.you) as Standing).rank;
        setNote(rank !== lastRank.current ? t("solo.rank.announce", { n: rank }) : "");
        lastRank.current = rank;
      }
    },
    [current, elapsed, hint, cfg.explorer, questions, done, seed, band, t],
  );

  // The clock: a quarter-second tick, only while a question is open and the band has a limit.
  useEffect(() => {
    chooseRef.current = choose;
  });
  useEffect(() => {
    const limit = cfg.limit;
    if (limit === null || revealed) return;
    const id = setInterval(() => {
      const at = Math.round((elapsedRef.current + TICK) * 100) / 100;
      elapsedRef.current = at;
      setElapsed(at);
      if (at >= limit) chooseRef.current(null);
    }, TICK * 1000);
    return () => clearInterval(id);
  }, [cfg.limit, revealed, index]);

  useEffect(() => {
    headRef.current?.focus();
  }, [index]);
  useEffect(() => {
    if (revealed) nextRef.current?.focus();
  }, [revealed]);

  const next = () => {
    if (!current) return;
    const all = [...done, current];
    if (all.length >= questions.length) return onFinish(all);
    setDone(all);
    setCurrent(null);
    setHint(false);
    elapsedRef.current = 0;
    setElapsed(0);
    setNote("");
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target !== document.body || e.ctrlKey || e.metaKey || e.altKey) return;
      if (!revealed && /^[1-4]$/.test(e.key)) {
        const i = Number(e.key) - 1;
        if (i < q.options.length && !removed.includes(i)) choose(i);
      } else if (revealed && (e.key === "Enter" || e.key === " ")) {
        e.preventDefault();
        next();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const shown = revealed && current ? [...done, current] : done;
  const live = standings(questions, shown, seed, band, cfg.limit !== null && !revealed ? elapsed : undefined);
  const me = live.find((s) => s.you) as Standing;
  const bots = ARENA_BOTS.map((b, bi) => ({ id: b.id, plan: botPlan(q, index, bi, seed, band) }));
  const left = cfg.limit === null ? 0 : Math.max(0, Math.ceil(cfg.limit - elapsed));
  const answerText = q.options[q.correct];
  const rightPick = current?.pick === q.correct;
  const last = index === questions.length - 1;

  return (
    <div className="arena-play">
      <Board table={live} explorer={cfg.explorer} />
      <section className="arena-q arena-card" aria-labelledby="arena-q-h">
        <div className="arena-qhead">
          <span className="st soft">{t("solo.question", { n: index + 1, total: questions.length })}</span>
          {cfg.limit !== null && (
            <span className="st neu arena-clock">
              <span className="sr">{t("solo.timer", { n: left })}</span>
              <bdi dir="ltr" aria-hidden="true">{left}</bdi>
            </span>
          )}
        </div>
        {cfg.limit !== null && (
          <div className="arena-timer" aria-hidden="true">
            <i style={{ transform: `scaleX(${Math.max(0, 1 - elapsed / cfg.limit)})` }} />
          </div>
        )}
        <h2 id="arena-q-h" ref={headRef} tabIndex={-1} className="qtext">{q.prompt}</h2>
        {ui.readAloud && <ReadAloud text={q.prompt} compact />}
        <ul className="arena-opts" aria-label={t("solo.options")}>
          {q.options.map((opt, i) => {
            const picked = current?.pick === i;
            const isRight = revealed && i === q.correct;
            const who = revealed ? bots.filter((b) => b.plan.pick === i) : [];
            return (
              <li key={i} hidden={removed.includes(i)}>
                <button
                  type="button"
                  className={`arena-opt${isRight ? " right" : ""}${revealed && picked && !isRight ? " miss" : ""}`}
                  disabled={revealed}
                  onClick={() => choose(i)}
                >
                  <span className="num" aria-hidden="true"><bdi dir="ltr">{i + 1}</bdi></span>
                  <span className="txt">{opt}</span>
                  {isRight && <Check className="ic" aria-hidden="true" />}
                  {who.length > 0 && (
                    <>
                      <span className="dots" aria-hidden="true">{who.map((b) => <i key={b.id} data-bot={b.id} />)}</span>
                      <span className="sr">{t("solo.picked", { names: who.map((b) => t(BOT_KEYS[b.id])).join(", ") })}</span>
                    </>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
        <div className="arena-tools">
          <Button size="sm" variant="secondary" disabled={!canHint} onClick={() => setHint(true)}>
            <Lightbulb className="ic" aria-hidden="true" />
            {cfg.explorer ? t("game.hint.freeLabel") : t("game.hint.cost", { n: 5 })}
          </Button>
          {hint && !revealed && <span className="muted">{t("solo.hint.used")}</span>}
          <span className="muted arena-keys">{t("solo.keys", { n: q.options.length })}</span>
        </div>
        <div className="arena-foot" role="status" aria-live="polite">
          {revealed && current && (
            <>
              <p className={`arena-msg${rightPick ? " good" : " soft"}`}>
                {rightPick
                  ? t("solo.right", { reason: q.reason })
                  : current.pick === null
                    ? t("solo.timeup", { answer: answerText, reason: q.reason })
                    : t("solo.wrong", { answer: answerText, reason: q.reason })}
              </p>
              {note && <span className="sr">{note}</span>}
            </>
          )}
        </div>
        {revealed && (
          <Button ref={nextRef} size="big" onClick={next}>
            {last ? t("solo.seeResults") : t("solo.next")}
          </Button>
        )}
        <span className="sr">{t("solo.points", { n: me.score })}</span>
      </section>
    </div>
  );
}

function Medalled({ rank }: { rank: number }) {
  const { t } = useI18n();
  return (
    <span className={`arena-rank r${rank <= 3 ? rank : 0}`}>
      {rank <= 3 ? <Medal className="ic" aria-hidden="true" /> : null}
      <span className="sr">{t("solo.place", { n: rank })}</span>
      <bdi dir="ltr" aria-hidden="true">{rank}</bdi>
    </span>
  );
}

/** The mini leaderboard. Explorer sees only their own score (no individual ranking for grades 2 to 5). */
export function Board({ table, explorer }: { table: Standing[]; explorer: boolean }) {
  const { t } = useI18n();
  const reduce = useReducedMotion();
  const me = table.find((s) => s.you) as Standing;
  if (explorer) {
    return (
      <aside className="arena-board explorer" aria-label={t("solo.board")}>
        <b>{t("solo.score")}</b>
        <span className="arena-score"><bdi dir="ltr">{me.score}</bdi></span>
        <span className="muted">{t("solo.board.explorer")}</span>
      </aside>
    );
  }
  return (
    <aside className="arena-board" aria-label={t("solo.board")}>
      <ol>
        {table.map((s) => (
          <motion.li key={s.id} layout={reduce ? false : "position"} transition={SPRING.soft} className={s.you ? "you" : undefined} aria-current={s.you ? "true" : undefined}>
            <Medalled rank={s.rank} />
            <span className="nm">{s.you ? t("solo.you") : t(BOT_KEYS[s.id as ArenaBotId])}</span>
            <span className="pts"><bdi dir="ltr">{s.score}</bdi></span>
          </motion.li>
        ))}
      </ol>
    </aside>
  );
}

function Final({ questions, answers, seed, band, onAgain }: { questions: ArenaQuestion[]; answers: ArenaAnswer[]; seed: string; band: Band; onAgain: () => void }) {
  const { t } = useI18n();
  const res = useMemo(() => arenaResult(questions, answers, seed, band), [questions, answers, seed, band]);
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <section className={`arena-card arena-final${res.top2 ? " win" : ""}`} aria-labelledby="arena-final-h">
      {res.top2 && <span className="arena-bloom" aria-hidden="true" />}
      {res.top2 ? <Trophy className="ic big" aria-hidden="true" /> : <Illus name="star-buddy" size={72} className="mascot" />}
      <h2 id="arena-final-h" ref={ref} tabIndex={-1}>{res.showRank && res.rank !== null ? t("solo.final.title") : t("solo.final.explorer")}</h2>
      {res.showRank && res.rank !== null ? (
        <p><b>{t("solo.final.rank", { n: res.rank, total: res.players })}</b> {res.top2 ? "" : t("solo.final.great")}</p>
      ) : null}
      <p><bdi>{t("solo.final.score", { n: res.score })}</bdi></p>
      <p className="muted">{t("solo.final.right", { n: res.correct, total: res.total })}</p>
      {res.showRank && (
        <Board table={res.table} explorer={false} />
      )}
      <p className="muted arena-local">{t("solo.practiceOnly")}</p>
      <div className="arena-actions">
        <Button size="big" onClick={onAgain}>{t("solo.again")}</Button>
        <Link className="btn sec" href="/play">{t("practice.backToPractice")}</Link>
      </div>
    </section>
  );
}
