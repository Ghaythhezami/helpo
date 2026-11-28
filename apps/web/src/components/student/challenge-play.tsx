"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Clock, Users } from "lucide-react";
import type { Band, ChallengeEntry, GameKind } from "@helpo/shared";
import { bandUi } from "@/lib/band";
import { currentGame, formatClock, rankEntries, useChallenge, useIntroLeft, useRoundClock, useSubmitRound, type ChallengeViewX } from "@/lib/challenge";
import { useI18n } from "@/lib/i18n";
import { usePractice, useStudentGame, useStudentHome } from "@/lib/queries";
import type { GameResult } from "@/lib/games/result";
import { CountdownOverlay, LeaderboardList, Podium } from "@/components/challenge/arena-bits";
import { ButtonLink } from "@/components/ui/button";
import { Illus } from "@/components/ui/illus";
import { Progress } from "@/components/ui/progress";
import { Async } from "@/components/ui/states";
import { ProgressSink } from "./game-bits";
import { GameStage } from "./game-registry";
import { useBloomSource } from "./quiz-source";
import { gameName } from "./practice-hub";

/** What a student sees of a live challenge: lobby, countdown, the round's game, waiting with a rank, and the final podium. */
export function ChallengePlay({ sessionId }: { sessionId: string }) {
  const { t } = useI18n();
  const q = useChallenge(sessionId, "student");
  return (
    <Async query={q} label={t("cs.loading")} signInHref="/join" signInLabel={t("student.signin")}>
      {(view) => <ChallengeStudent sessionId={sessionId} view={view} receivedAt={q.dataUpdatedAt} />}
    </Async>
  );
}

const NO_RESULT: GameResult = { total: 1, firstTryCorrect: 0, retriedCorrect: 0, wrongTries: 0, hintsUsed: 0 };
const doneKey = (sessionId: string, round: number) => `nibras:challenge:${sessionId}:${round}`;
const wasSent = (sessionId: string, round: number): boolean => {
  try {
    return typeof window !== "undefined" && window.sessionStorage.getItem(doneKey(sessionId, round)) === "1";
  } catch {
    return false;
  }
};

function entryFor(view: ChallengeViewX): { entry: ChallengeEntry; rank: number } | null {
  const you = view.you;
  if (!you) return null;
  const ranked = rankEntries(view.leaderboard);
  const key = view.mode === "TEAMS" ? you.team : you.participantId;
  if (!key) return null;
  return ranked.find((r) => r.entry.id === key || r.entry.name === key) ?? null;
}

function ChallengeStudent({ sessionId, view, receivedAt }: { sessionId: string; view: ChallengeViewX; receivedAt: number }) {
  const home = useStudentHome();
  const band: Band = home.data?.band ?? "NAVIGATOR";
  const left = useRoundClock(view, receivedAt);
  const introLeft = useIntroLeft(view, receivedAt);
  if (view.status === "FINISHED") return <FinalPanel view={view} explorer={band === "EXPLORER"} />;
  return (
    <div className="cp" data-status={view.status}>
      {view.status === "LOBBY" ? (
        <LobbyPanel view={view} />
      ) : (
        <RoundStage key={view.currentRound} sessionId={sessionId} view={view} left={left} introLeft={introLeft} band={band} />
      )}
    </div>
  );
}

/* ---------------------------------- lobby ---------------------------------- */

function LobbyPanel({ view }: { view: ChallengeViewX }) {
  const { t } = useI18n();
  const mine = entryFor(view);
  const team = view.you?.team ?? null;
  return (
    <section className="cp-card" aria-labelledby="cp-lobby">
      <Illus name="star-buddy" size={96} className="mascot" />
      <h1 id="cp-lobby">
        {view.mode === "TEAMS" && team ? t("cs.lobby.team", { team: mine?.entry.name ?? team }) : view.mode === "DUEL" && view.you?.opponent ? t("cs.lobby.duel", { name: view.you.opponent }) : t("cs.lobby.in")}
        {mine?.entry.emoji ? <span aria-hidden="true"> {mine.entry.emoji}</span> : null}
      </h1>
      <p className="muted" role="status">{t("cs.lobby.wait")}</p>
      <p className="cp-chip"><Users className="ic" aria-hidden="true" />{t("cs.lobby.joined", { n: view.joined })}</p>
      <p className="muted small">{view.lessonTitle} · {t("cs.lobby.rounds", { n: view.rounds.length, s: Math.round(view.roundSeconds / 60 * 10) / 10 })}</p>
    </section>
  );
}

/* ---------------------------------- a round ---------------------------------- */

function RoundStage({ sessionId, view, left, introLeft, band }: { sessionId: string; view: ChallengeViewX; left: number; introLeft: number; band: Band }) {
  const { t, locale } = useI18n();
  const round = view.currentRound;
  const kind = currentGame(view) as GameKind;
  const explorer = band === "EXPLORER";
  const ui = bandUi(band);
  const submit = useSubmitRound(sessionId);
  const [sent, setSent] = useState(() => wasSent(sessionId, round));
  const intro = introLeft > 0 && !sent;
  const latest = useRef<GameResult | null>(null);
  const flagged = useRef(sent);
  const quizAnswers = useRef<(() => { questionId: string; optionIndex: number }[]) | undefined>(undefined);
  const sink = useCallback((r: GameResult) => {
    latest.current = r;
  }, []);

  const finish = useCallback(
    (result: GameResult) => {
      if (flagged.current) return;
      flagged.current = true;
      try {
        window.sessionStorage.setItem(doneKey(sessionId, round), "1");
      } catch {
        // private mode: the in-memory flag still guards this page
      }
      setSent(true);
      submit.mutate({ round, result, answers: quizAnswers.current?.() });
    },
    [sessionId, round, submit],
  );

  // The clock ran out, or the teacher ended the round: post whatever was reached, once.
  const over = view.status === "BETWEEN" || (view.status === "ROUND" && left === 0 && view.roundEndsAt !== null && !intro);
  useEffect(() => {
    if (over && !flagged.current) finish(latest.current ?? NO_RESULT);
  }, [over, finish]);

  // The lesson id comes with the view; the title match is only a fallback for an older API.
  const practice = usePractice();
  const lessonId = view.lessonId || practice.data?.lessons.find((l) => l.title === view.lessonTitle)?.lessonId || "";
  const game = useStudentGame(lessonId, kind, !sent);
  const bloom = useBloomSource(lessonId, kind === "QUIZ_BLOOM" && !sent, game.data?.content.quiz);
  useEffect(() => {
    if (bloom.answers) quizAnswers.current = bloom.answers; // quiz rounds post their answers: the server grades them (kept for a retry)
  }, [bloom.answers]);

  if (sent || view.status === "BETWEEN") return <StandingsPanel view={view} explorer={explorer} submitting={submit.isPending} failed={submit.isError} onRetry={() => submit.mutate({ round, result: latest.current ?? NO_RESULT, answers: quizAnswers.current?.() })} />;

  const ready = game.isSuccess && bloom.ready && Boolean(game.data);
  const total = view.roundSeconds;
  return (
    <>
      <header className="cp-head">
        <span className="st soft">{t("cs.round", { n: round + 1, total: view.rounds.length })}</span>
        <h1>{gameName(kind, locale, t)}</h1>
        <span className={`st neu cp-clock${left <= 10 ? " low" : ""}`} role="timer" aria-label={t("cs.clock", { time: formatClock(left) })}>
          <Clock className="ic" aria-hidden="true" />
          <bdi dir="ltr">{formatClock(left)}</bdi>
        </span>
        <Progress className="cp-bar" value={left} max={total} label={t("cs.clock", { time: formatClock(left) })} />
      </header>
      <div className="cp-game" data-game={kind}>
        {intro ? (
          <CountdownOverlay onDone={() => undefined} />
        ) : game.isError || bloom.error ? (
          <p className="err" role="alert">{t("cs.game.error")}</p>
        ) : !ready || !game.data ? (
          <p className="muted" role="status">{t("cs.game.loading")}</p>
        ) : (
          <ProgressSink.Provider value={sink}>
            <GameStage
              kind={kind}
              content={game.data.content}
              seed={`${sessionId}:${round}`}
              explorer={ui.readAloud}
              sound={false}
              band={band}
              timed={ui.timers || band === "NAVIGATOR"}
              challenge
              quiz={bloom.quiz}
              gradeQuiz={bloom.gradeQuiz}
              onFinish={finish}
              busy={submit.isPending}
            />
          </ProgressSink.Provider>
        )}
      </div>
    </>
  );
}

/* ---------------------------------- between rounds ---------------------------------- */

/** "Waiting for the next round", with the student's own rank or their team's place (never an individual rank for Explorers). */
function StandingsPanel({ view, explorer, submitting, failed, onRetry }: { view: ChallengeViewX; explorer: boolean; submitting: boolean; failed: boolean; onRetry: () => void }) {
  const { t } = useI18n();
  const mine = entryFor(view);
  const you = view.you;
  const teamMode = view.mode === "TEAMS";
  const lastRound = view.currentRound >= view.rounds.length - 1;
  const showRank = !explorer && !teamMode && you?.rank != null;
  return (
    <section className="cp-card" aria-labelledby="cp-wait">
      <Illus name="star-buddy" size={84} className="mascot" />
      <h1 id="cp-wait">{view.status === "ROUND" ? t("cs.sent") : lastRound ? t("cs.wait.last") : t("cs.wait.next")}</h1>
      <p className="muted" role="status">
        {submitting ? t("cs.sending") : view.status === "ROUND" ? t("cs.sent.text") : t("cs.wait.text")}
      </p>
      {failed && <button type="button" className="lnk" onClick={onRetry}>{t("common.tryAgain")}</button>}
      {teamMode && mine ? (
        <p className="cp-rank" aria-live="polite">{t("cs.team.place", { team: mine.entry.name, n: mine.rank, total: view.leaderboard.length })}</p>
      ) : showRank && you ? (
        <p className="cp-rank" aria-live="polite">{t("cs.you.place", { n: you.rank ?? 0, points: you.points })}</p>
      ) : (
        <p className="cp-rank muted">{t("cs.effort")}</p>
      )}
      {view.mode === "DUEL" && you?.opponent && !explorer ? <p className="muted">{t("cs.duel.vs", { name: you.opponent })}</p> : null}
      {!explorer && view.mode !== "TEAMS" && view.leaderboard.length > 0 && (
        <div className="cp-board"><LeaderboardList entries={view.leaderboard} mode={view.mode} you={you?.participantId ?? null} max={5} /></div>
      )}
      {teamMode && view.leaderboard.length > 0 && (
        <div className="cp-board"><LeaderboardList entries={view.leaderboard} mode={view.mode} you={mine?.entry.id ?? null} hideRank={false} max={6} /></div>
      )}
    </section>
  );
}

/* ---------------------------------- the end ---------------------------------- */

function FinalPanel({ view, explorer }: { view: ChallengeViewX; explorer: boolean }) {
  const { t } = useI18n();
  const mine = entryFor(view);
  const youRank = view.mode === "TEAMS" ? mine?.rank : explorer ? undefined : (view.you?.rank ?? undefined);
  const ref = useRef<HTMLHeadingElement>(null);
  const top = useMemo(() => view.leaderboard.slice(0, 3), [view.leaderboard]);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div className="ch-root cp-final" data-band={explorer ? "explorer" : undefined}>
      <div className="cp-final-main">
        <h1 ref={ref} tabIndex={-1} className="ch-h big">{t("cs.final.title")}</h1>
        <Podium entries={top} mode={view.mode} compact />
        <p className="cp-final-you" role="status">
          {view.mode === "TEAMS" && mine
            ? t("cs.final.team", { team: mine.entry.name, n: mine.rank })
            : youRank
              ? t("cs.final.you", { n: youRank, points: view.you?.points ?? 0 })
              : t("cs.final.thanks")}
        </p>
      </div>
      <footer className="cp-final-foot">
        <ButtonLink size="big" href="/play">{t("cs.final.back")}</ButtonLink>
        <Link className="lnk" href="/join">{t("practice.switch")}</Link>
      </footer>
    </div>
  );
}

