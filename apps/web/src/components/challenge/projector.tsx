"use client";
import Link from "next/link";
import { createPortal } from "react-dom";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Maximize2, Minimize2, Shuffle, Users } from "lucide-react";
import QRCode from "qrcode";
import { rankEntries, currentGame, formatClock, useChallenge, useChallengeAction, useRoundClock, type ChallengeAction, type ChallengeViewX } from "@/lib/challenge";
import { errorMessage } from "@/lib/api";
import { tn, type TFunction } from "@/lib/messages";
import { useI18n } from "@/lib/i18n";
import { SPRING } from "@/lib/motion";
import { Button, ButtonLink } from "@/components/ui/button";
import { InlineConfirm } from "@/components/ui/confirm";
import { Async, EmptyState } from "@/components/ui/states";
import { GAME_ICONS, gameName } from "@/components/student/practice-hub";
import { CountdownOverlay, DuelBars, LeaderboardList, Podium, TimerRing, useFullscreen } from "./arena-bits";

const noopSubscribe = () => () => undefined;
type Action = ReturnType<typeof useChallengeAction>;

/** What the live region says when the phase changes (never on a score tick). */
function announce(view: ChallengeViewX, t: TFunction): string {
  if (view.status === "ROUND") return t("ca.live.start", { n: view.currentRound + 1 });
  if (view.status === "BETWEEN") return t("ca.live.over", { n: view.currentRound + 1 });
  if (view.status === "FINISHED") {
    const winners = rankEntries(view.leaderboard).filter((r) => r.rank === 1 && r.entry.points > 0).map((r) => r.entry.name);
    return winners.length ? t("ca.live.finished", { names: winners.join(", ") }) : t("ca.live.finished.none");
  }
  return "";
}

/**
 * The projector / teacher screen of a live challenge: one dark, full-viewport layer over the app shell (it never scrolls),
 * with a small top strip, the stage for the current phase (lobby, round, standings, champions) and a control row.
 */
export function ChallengeProjector({ sessionId }: { sessionId: string }) {
  const { t, dir } = useI18n();
  const q = useChallenge(sessionId, "teacher");
  const left = useRoundClock(q.data, q.dataUpdatedAt);
  const act = useChallengeAction(sessionId);
  const root = useRef<HTMLDivElement>(null);
  const fs = useFullscreen(root);
  const mounted = useSyncExternalStore(noopSubscribe, () => true, () => false);

  useEffect(() => {
    if (!fs.supported) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.key.toLowerCase() !== "f" || e.ctrlKey || e.metaKey || e.altKey) return;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      fs.toggle();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!mounted) return null;
  const view = q.data;
  const exitHref = view?.lessonId ? `/app/lessons/${view.lessonId}` : "/app";
  return createPortal(
    <div ref={root} className="ch-root" dir={dir} data-status={view?.status ?? "LOADING"} data-mode={view?.mode}>
      <header className="ch-strip">
        <b className="ch-lesson">{view?.lessonTitle ?? ""}</b>
        {view ? (
          <>
            <span className="ch-pill">
              {t("ca.code")} <bdi dir="ltr" className="ch-code">{view.joinCode}</bdi>
            </span>
            <span className="ch-pill">
              <Users className="ic" aria-hidden="true" />
              {t("ca.joined", { n: view.joined })}
            </span>
          </>
        ) : null}
        <span className="ch-sp" />
        {fs.supported ? (
          <button type="button" className="ch-tool" aria-pressed={fs.active} aria-keyshortcuts="F" title={fs.active ? t("ca.fullscreen.exit") : t("ca.fullscreen")} onClick={fs.toggle}>
            {fs.active ? <Minimize2 className="ic" aria-hidden="true" /> : <Maximize2 className="ic" aria-hidden="true" />}
            {t("ca.fullscreen")}
          </button>
        ) : null}
        <Link className="ch-tool" href={exitHref}>
          {t("ca.exit")}
        </Link>
      </header>
      <Async query={q} label={t("ca.loading")}>
        {(data) => <Arena view={data} left={left} act={act} fullscreen={fs.active} />}
      </Async>
    </div>,
    document.body,
  );
}

function Arena({ view, left, act, fullscreen }: { view: ChallengeViewX; left: number; act: Action; fullscreen: boolean }) {
  const { t, locale } = useI18n();
  const key = `${view.status}:${view.currentRound}`;
  const [seen, setSeen] = useState({ key, status: view.status });
  const [note, setNote] = useState("");
  const [intro, setIntro] = useState(false);
  const [confirm, setConfirm] = useState(false);
  if (seen.key !== key) {
    setSeen({ key, status: view.status });
    setNote(announce(view, t));
    setConfirm(false);
    if (seen.status === "LOBBY" && view.status === "ROUND") setIntro(true);
  }

  const primary = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!intro) (primary.current ?? heading.current)?.focus();
  }, [key, intro]);

  // The clock hit zero and the server has not ended the round yet: end it once (the server treats a repeat as a no-op).
  const autoEnded = useRef(-2);
  const { mutate, reset } = act;
  useEffect(() => {
    if (view.status !== "ROUND" || !view.roundEndsAt || left > 0 || autoEnded.current === view.currentRound) return;
    autoEnded.current = view.currentRound;
    mutate("endRound", { onError: () => reset() });
  }, [view.status, view.roundEndsAt, view.currentRound, left, mutate, reset]);

  const game = currentGame(view);
  const gameLabel = game ? gameName(game, locale, t) : "";
  const last = view.currentRound >= view.rounds.length - 1;
  const need = view.mode === "DUEL" ? 2 : 1;
  const busy = act.isPending;
  const run = (action: ChallengeAction) => () => act.mutate(action);
  const done = view.leaderboard.filter((e) => e.finishedCurrentRound).length;

  return (
    <>
      <p className="sr" role="status">
        {note}
      </p>
      <main className="ch-stage" id="ch-stage" data-fs={fullscreen ? "1" : undefined}>
        {view.status === "LOBBY" ? <Lobby view={view} heading={heading} /> : null}
        {view.status === "ROUND" ? (
          <section className="ch-round" aria-labelledby="ch-h">
            <div className="ch-side">
              <h1 id="ch-h" ref={heading} tabIndex={-1} className="ch-h">
                {t("ca.round", { n: view.currentRound + 1, total: view.rounds.length, game: gameLabel })}
              </h1>
              <TimerRing seconds={left} total={view.roundSeconds} label={t("ca.timer.caption")} />
              <p className="ch-done">{t("ca.done", { done, total: view.leaderboard.length })}</p>
            </div>
            <div className="ch-main">{view.mode === "DUEL" && view.duels ? <DuelBars duels={view.duels} /> : <LeaderboardList entries={view.leaderboard} mode={view.mode} />}</div>
          </section>
        ) : null}
        {view.status === "BETWEEN" ? (
          <section className="ch-between" aria-labelledby="ch-h">
            <h1 id="ch-h" ref={heading} tabIndex={-1} className="ch-h">
              {t("ca.standings", { n: view.currentRound + 1 })}
            </h1>
            {!last && view.rounds[view.currentRound + 1] ? <p className="ch-next">{t("ca.next", { game: gameName(view.rounds[view.currentRound + 1].game, locale, t) })}</p> : null}
            <div className="ch-main">{view.mode === "DUEL" && view.duels ? <DuelBars duels={view.duels} /> : <LeaderboardList entries={view.leaderboard} mode={view.mode} />}</div>
          </section>
        ) : null}
        {view.status === "FINISHED" ? (
          <section className="ch-finished" aria-labelledby="ch-h">
            <h1 id="ch-h" ref={heading} tabIndex={-1} className="ch-h big">
              {t("ca.champions")}
            </h1>
            <Podium entries={view.leaderboard} mode={view.mode} />
          </section>
        ) : null}
        <AnimatePresence>{intro ? <CountdownOverlay onDone={() => setIntro(false)} /> : null}</AnimatePresence>
      </main>

      <footer className="ch-controls">
        {act.isError ? (
          <p className="ch-err" role="alert">
            {t("ca.error.action", { msg: errorMessage(act.error) })}
            <Button size="sm" variant="secondary" onClick={() => act.variables && act.mutate(act.variables)}>
              {t("ca.retry")}
            </Button>
          </p>
        ) : null}
        {confirm ? (
          <InlineConfirm message={t("ca.finish.confirm")} confirmLabel={t("ca.finish.yes")} cancelLabel={t("common.cancel")} busy={busy} onConfirm={run("finish")} onCancel={() => setConfirm(false)} />
        ) : (
          <div className="ch-acts">
            {view.status === "LOBBY" ? (
              <>
                <Button ref={primary} size="big" disabled={busy || view.joined < need} onClick={run("start")}>
                  {t("ca.start")}
                </Button>
                {view.mode === "TEAMS" ? (
                  <Button variant="secondary" size="big" disabled={busy} onClick={run("reshuffleTeams")}>
                    <Shuffle className="ic flip" aria-hidden="true" />
                    {t("ca.shuffle")}
                  </Button>
                ) : null}
                {view.joined < need ? <span className="ch-hint">{t("ca.start.need", { n: need })}</span> : null}
              </>
            ) : null}
            {view.status === "ROUND" ? (
              <>
                <Button ref={primary} size="big" disabled={busy} onClick={run("endRound")}>
                  {t("ca.endRound")}
                </Button>
                <Button variant="secondary" size="big" onClick={() => setConfirm(true)}>
                  {t("ca.finishNow")}
                </Button>
              </>
            ) : null}
            {view.status === "BETWEEN" ? (
              <>
                <Button ref={primary} size="big" disabled={busy} onClick={run(last ? "finish" : "nextRound")}>
                  {last ? t("ca.champions.show") : t("ca.nextRound")}
                </Button>
                {last ? null : (
                  <Button variant="secondary" size="big" onClick={() => setConfirm(true)}>
                    {t("ca.finishNow")}
                  </Button>
                )}
              </>
            ) : null}
            {view.status === "FINISHED" ? (
              <ButtonLink size="big" href="/app">
                {t("ca.back")}
              </ButtonLink>
            ) : null}
          </div>
        )}
      </footer>
    </>
  );
}

/** A QR code (SVG string) for the join link; empty until it is drawn. */
function useQr(link: string): string {
  const [svg, setSvg] = useState("");
  useEffect(() => {
    if (!link) return;
    let off = false;
    QRCode.toString(link, { type: "svg", margin: 0, color: { dark: "#24185F", light: "#FFFFFF" } })
      .then((s) => !off && setSvg(s))
      .catch(() => undefined);
    return () => {
      off = true;
    };
  }, [link]);
  return svg;
}

function Lobby({ view, heading }: { view: ChallengeViewX; heading: React.RefObject<HTMLHeadingElement | null> }) {
  const { t, locale } = useI18n();
  const origin = useSyncExternalStore(noopSubscribe, () => window.location.origin, () => "");
  const link = origin ? `${origin}/join?code=${view.joinCode}` : "";
  const svg = useQr(link);
  const teams = view.mode === "TEAMS";
  return (
    <section className="ch-lobby" aria-labelledby="ch-h">
      <div className="ch-join">
        <h1 id="ch-h" ref={heading} tabIndex={-1} className="ch-h">
          {t("ca.lobby.title")}
        </h1>
        <p className="ch-label">{t("ca.code")}</p>
        <p className="ch-bigcode">
          <bdi dir="ltr">{view.joinCode}</bdi>
        </p>
        <div className="ch-qr">
          {svg ? <div role="img" aria-label={t("ca.qr")} dangerouslySetInnerHTML={{ __html: svg.replace("<svg", '<svg style="display:block;width:100%;height:100%"') }} /> : <div className="ch-qr-wait" />}
        </div>
        <p className="ch-label">{t("ca.scan")}</p>
        {origin ? <p className="ch-url">{t("ca.openAt", { url: `${origin.replace(/^https?:\/\//, "")}/join` })}</p> : null}
        <p className="ch-summary">{tn(t, "ca.summary", view.rounds.length, { mode: t(`ca.mode.${view.mode}`), rounds: view.rounds.length, time: formatClock(view.roundSeconds) })}</p>
        <ol className="ch-games" aria-label={t("ca.rounds")}>
          {view.rounds.map((r, i) => {
            const Icon = GAME_ICONS[r.game];
            return (
              <li key={i}>
                <Icon className="ic" aria-hidden="true" />
                {gameName(r.game, locale, t)}
              </li>
            );
          })}
        </ol>
      </div>
      <div className="ch-players">
        <h2 className="ch-h2">
          {teams ? t("ca.lobby.teams") : t("ca.lobby.players")} <span className="ch-n"><bdi dir="ltr">{view.joined}</bdi></span>
        </h2>
        {view.leaderboard.length === 0 ? (
          <EmptyState title={t("ca.lobby.title")}>{t("ca.lobby.empty")}</EmptyState>
        ) : (
          <ul className={teams ? "ch-teams" : "ch-chips"}>
            <AnimatePresence initial={false}>
              {view.leaderboard.map((e) => (
                <motion.li key={e.id} layout="position" className={teams ? "ch-team" : "ch-chip"} initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} transition={SPRING.snappy}>
                  <span className="ch-emoji" aria-hidden="true">{e.emoji ?? ""}</span>
                  <b>{e.name}</b>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        )}
      </div>
    </section>
  );
}
