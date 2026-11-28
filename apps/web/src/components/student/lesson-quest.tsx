"use client";
import Link from "next/link";
import { useReducer } from "react";
import { motion } from "motion/react";
import type { Band, GameKind, StudentPractice } from "@helpo/shared";
import { ArrowLeft, Check, Flag, Lock, Star } from "lucide-react";
import { errorMessage } from "@/lib/api";
import { bandUi } from "@/lib/band";
import { initQuest, questReducer, questStars, questStops, questTotal, stopDone, stopResult, type QuestStop, type StopResult } from "@/lib/games/quest";
import { useI18n } from "@/lib/i18n";
import { SPRING, useEnter } from "@/lib/motion";
import { usePractice, useStudentGame, useStudentHome } from "@/lib/queries";
import { Button, ButtonLink } from "@/components/ui/button";
import { Async, EmptyState } from "@/components/ui/states";
import { type GameProps } from "./game-bits";
import { GameStage } from "./game-registry";
import { GAME_ICONS, gameName } from "./practice-hub";
import { useBloomSource } from "./quiz-source";
import { ReadAloud } from "./read-aloud";
import { useGameSubmit } from "./use-game-submit";

type Lesson = StudentPractice["lessons"][number];

/** One journey through the lesson's games, ending with the quiz: one total score out of 100. */
export function LessonQuest({ lessonId }: { lessonId: string }) {
  const { t } = useI18n();
  const practice = usePractice();
  const home = useStudentHome();
  const band: Band = home.data?.band ?? "NAVIGATOR";
  return (
    <Async query={practice} label={t("quest.loading")} signInHref="/join" signInLabel={t("student.signin")}>
      {(p) => {
        const lesson = p.lessons.find((l) => l.lessonId === lessonId);
        const stops = lesson ? questStops(lesson.games, band) : [];
        return lesson && stops.length > 0 ? <QuestScreen lessonId={lessonId} lesson={lesson} stops={stops} band={band} /> : <QuestEmpty />;
      }}
    </Async>
  );
}

function QuestEmpty() {
  const { t } = useI18n();
  return (
    <div className="quest">
      <EmptyState title={t("quest.empty.title")} action={<ButtonLink href="/play">{t("quest.back")}</ButtonLink>}>
        {t("quest.empty.text")}
      </EmptyState>
    </div>
  );
}

function Stars({ n, big }: { n: number; big?: boolean }) {
  const { t } = useI18n();
  return (
    <span className={`qstars${big ? " big" : ""}`} role="img" aria-label={t("quest.stars", { n })}>
      {[1, 2, 3].map((i) => (
        <Star key={i} className={`ic ${i <= n ? "on" : ""}`} aria-hidden="true" />
      ))}
    </span>
  );
}

/** The path: one node per stop, done / up next / locked. `compact` is the slim strip shown while a stop is played. */
function QuestMap({ stops, results, current, compact }: { stops: QuestStop[]; results: StopResult[]; current: number; compact?: boolean }) {
  const { t, locale } = useI18n();
  return (
    <ol className={`qmap${compact ? " compact" : ""}`} aria-label={t("quest.map")}>
      {stops.map((s, i) => {
        const done = i < results.length;
        const state = done ? "done" : i === current ? "next" : "locked";
        const Icon = state === "locked" ? Lock : GAME_ICONS[s.game];
        const name = gameName(s.game, locale, t);
        return (
          <li key={s.game} className="qnode" data-state={state} aria-current={state === "next" ? "step" : undefined}>
            <span className="qdot" aria-hidden="true">{done ? <Check className="ic" /> : <Icon className="ic" />}</span>
            <span className="qname">{name}</span>
            <span className="qsub">
              {s.finale ? <><Flag className="ic" aria-hidden="true" />{t("quest.finale")} · </> : null}
              {t(state === "done" ? "quest.state.done" : state === "next" ? "quest.state.next" : "quest.state.locked")}
            </span>
            {done && <Stars n={results[i].stars} />}
          </li>
        );
      })}
    </ol>
  );
}

function QuestScreen({ lessonId, lesson, stops, band }: { lessonId: string; lesson: Lesson; stops: QuestStop[]; band: Band }) {
  const { t, locale } = useI18n();
  const ui = bandUi(band);
  const [state, dispatch] = useReducer(questReducer, stops, initQuest);
  const enter = useEnter();
  const total = questTotal(state.results);
  const stop = stops[state.current];
  const doneCard = stopDone(state);
  const last = state.results.at(-1);
  const heading = lesson.number !== null ? `${lesson.number}. ${lesson.title}` : lesson.title;
  const phase = !state.started ? "intro" : state.finished ? "finale" : doneCard ? "stop-done" : "play";

  return (
    <div className="quest" data-phase={phase}>
      <div className="quest-bar">
        <Link className="quest-back" href="/play">
          <ArrowLeft className="ic flip" aria-hidden="true" />
          {t("game.back")}
        </Link>
        <h1>{t("quest.title")}</h1>
        {state.started && !state.finished && <span className="st soft">{t("quest.stop.n", { n: state.current + 1, total: stops.length })}</span>}
      </div>

      {phase === "intro" && (
        <motion.section className="quest-card" aria-labelledby="quest-lesson" {...enter}>
          <h2 id="quest-lesson">{heading}</h2>
          <p className="muted">{t("quest.intro")}</p>
          {ui.readAloud && <ReadAloud text={`${heading}. ${t("quest.intro")}`} />}
          <QuestMap stops={stops} results={[]} current={0} />
          <Button size="big" onClick={() => dispatch({ type: "start" })}>{t("quest.start")}</Button>
        </motion.section>
      )}

      {phase === "play" && (
        <>
          <QuestMap stops={stops} results={state.results} current={state.current} compact />
          <div className="quest-stage">
            <QuestStopPlay key={`${state.run}-${state.current}`} lessonId={lessonId} stop={stop} band={band} run={state.run} onDone={(r) => dispatch({ type: "finishStop", result: r })} />
          </div>
        </>
      )}

      {phase === "stop-done" && last && (
        <>
          <QuestMap stops={stops} results={state.results} current={state.current + 1} compact />
          <motion.section className="quest-card" aria-labelledby="quest-stop-h" {...enter}>
            <h2 id="quest-stop-h">{t("quest.stop.done")}</h2>
            <p className="qwho">{gameName(last.game, locale, t)}</p>
            <Stars n={last.stars} big />
            <p className="qpts"><bdi>{t("quest.points", { n: last.points, max: stop.points })}</bdi></p>
            <p className="muted">{t(`quest.stop.praise.${last.stars}` as "quest.stop.praise.0")}</p>
            {ui.readAloud && <ReadAloud text={`${t("quest.stop.done")} ${t(`quest.stop.praise.${last.stars}` as "quest.stop.praise.0")}`} />}
            <Button size="big" autoFocus onClick={() => dispatch({ type: "next" })}>
              {t("quest.next", { name: gameName(stops[state.current + 1].game, locale, t) })}
            </Button>
          </motion.section>
        </>
      )}

      {phase === "finale" && <Finale stops={stops} results={state.results} total={total} onAgain={() => dispatch({ type: "restart" })} explorer={ui.readAloud} />}
    </div>
  );
}

function Finale({ stops, results, total, onAgain, explorer }: { stops: QuestStop[]; results: StopResult[]; total: number; onAgain: () => void; explorer: boolean }) {
  const { t, locale } = useI18n();
  const enter = useEnter();
  const stars = questStars(total);
  const praise = t(`quest.done.praise.${stars}` as "quest.done.praise.0");
  return (
    <motion.section className="quest-card finale" aria-labelledby="quest-end-h" {...enter}>
      <h2 id="quest-end-h">{t("quest.done.title")}</h2>
      <motion.div initial={false} animate={{ scale: 1 }} transition={SPRING.playful}>
        <Stars n={stars} big />
      </motion.div>
      <p className="qtotal"><bdi>{t("quest.done.total", { n: total })}</bdi></p>
      <p className="muted">{praise}</p>
      {explorer && <ReadAloud text={`${t("quest.done.title")} ${praise}`} />}
      <h3>{t("quest.recap")}</h3>
      <ul className="qrecap" aria-label={t("quest.recap")}>
        {stops.map((s, i) => {
          const Icon = GAME_ICONS[s.game];
          return (
            <li key={s.game}>
              <Icon className="ic" aria-hidden="true" />
              <span className="qname">{gameName(s.game, locale, t)}</span>
              <Stars n={results[i]?.stars ?? 0} />
              <bdi className="qpts">{results[i]?.points ?? 0}/{s.points}</bdi>
            </li>
          );
        })}
      </ul>
      <div className="quest-actions">
        <Button size="big" onClick={onAgain}>{t("quest.again")}</Button>
        <ButtonLink variant="secondary" size="big" href="/play">{t("quest.back")}</ButtonLink>
      </div>
    </motion.section>
  );
}

/** Loads one stop's game (the same content source as the single practice game) and plays it. */
function QuestStopPlay({ lessonId, stop, band, run, onDone }: { lessonId: string; stop: QuestStop; band: Band; run: number; onDone: (r: StopResult) => void }) {
  const { t } = useI18n();
  const data = useStudentGame(lessonId, stop.game);
  return (
    <Async query={data} label={t("game.loading")} signInHref="/join" signInLabel={t("student.signin")}>
      {(g) => <StopGame lessonId={lessonId} stop={stop} band={band} run={run} content={g.content} onDone={onDone} />}
    </Async>
  );
}

function StopGame({ lessonId, stop, band, run, content, onDone }: { lessonId: string; stop: QuestStop; band: Band; run: number; content: GameProps["content"]; onDone: (r: StopResult) => void }) {
  const { t, locale } = useI18n();
  const ui = bandUi(band);
  const kind: GameKind = stop.game;
  const bloom = useBloomSource(lessonId, kind === "QUIZ_BLOOM", (content as { quiz?: { id: string; type: string; prompt: string; options: string[] | null }[] }).quiz);
  const submit = useGameSubmit(lessonId, kind, (_view, r) => onDone(stopResult(stop, r, band === "EXPLORER")));
  const props: GameProps = {
    content,
    seed: `${lessonId}:${kind}:quest${run}`,
    explorer: ui.readAloud,
    sound: false,
    onFinish: (r) => submit.mutate(r),
    busy: submit.isPending,
    band,
    timed: ui.timers || band === "NAVIGATOR",
    quiz: bloom.quiz,
    gradeQuiz: bloom.gradeQuiz,
  };
  return (
    <>
      <h2 className="sr">{gameName(kind, locale, t)}</h2>
      {bloom.error ? <p className="err" role="alert">{t("game.unknown")}</p> : bloom.ready ? <GameStage kind={kind} {...props} /> : <p className="muted" role="status">{t("game.loading")}</p>}
      {submit.isPending && <p className="sr" role="status">{t("quest.saving")}</p>}
      {submit.isError && (
        <p className="err" role="alert">
          {errorMessage(submit.error)}{" "}
          <button type="button" className="lnk" onClick={() => submit.reset()}>{t("common.tryAgain")}</button>
        </p>
      )}
    </>
  );
}
