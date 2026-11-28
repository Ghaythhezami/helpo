"use client";
import { useId, useState } from "react";
import { CHALLENGE_LIMITS, GAME_KINDS, challengeModeAllowed, type Band, type ChallengeMode, type GameKind } from "@helpo/shared";
import { Swords, Trophy, Users } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { GAME_ICONS, gameName } from "@/components/student/practice-hub";

export interface ChallengeSetupValue {
  rounds: GameKind[];
  roundSeconds: number;
  challengeMode: ChallengeMode;
  teams: number;
}

/** Round lengths offered (seconds); the API accepts 30 to 600. */
export const ROUND_LENGTHS = [60, 120, 180, 300] as const;
export const DEFAULT_ROUNDS = 3;

/** The default rounds: the top thinking games the lesson can play (GAME_KINDS order), up to three. */
export const defaultRounds = (available: readonly GameKind[]): GameKind[] => GAME_KINDS.filter((g) => available.includes(g)).slice(0, DEFAULT_ROUNDS);

const MODES: { mode: ChallengeMode; icon: typeof Users }[] = [
  { mode: "TEAMS", icon: Users },
  { mode: "INDIVIDUAL", icon: Trophy },
  { mode: "DUEL", icon: Swords },
];

/** The Live challenge options in the Share dialog: rounds (1 to 6 games), round length and how students compete. */
export function ChallengeSetup({ band, available, busy, error, onBack, onCreate }: { band: Band; available: GameKind[]; busy: boolean; error?: string | null; onBack: () => void; onCreate: (value: ChallengeSetupValue) => void }) {
  const { t, locale } = useI18n();
  const uid = useId();
  const [picked, setPicked] = useState<GameKind[]>(() => defaultRounds(available));
  const [roundSeconds, setRoundSeconds] = useState<number>(CHALLENGE_LIMITS.roundSeconds.default);
  const [mode, setMode] = useState<ChallengeMode>("TEAMS");
  const [teams, setTeams] = useState<number>(4);
  const rounds = GAME_KINDS.filter((g) => picked.includes(g) && available.includes(g));
  const max = CHALLENGE_LIMITS.rounds.max;
  const forced = (m: ChallengeMode) => challengeModeAllowed(m, band) !== m;
  const effectiveMode = challengeModeAllowed(mode, band);
  const submit = () => onCreate({ rounds, roundSeconds, challengeMode: effectiveMode, teams });

  return (
    <div className="share-step cx">
      <div className="cx-head">
        <b>{t("cx.title")}</b>
        <button type="button" className="lnk" onClick={onBack}>{t("cx.back")}</button>
      </div>

      <fieldset className="share-games">
        <legend>{t("cx.rounds")}</legend>
        <p className="muted small">{t("cx.rounds.hint", { min: CHALLENGE_LIMITS.rounds.min, max })}</p>
        <div className="sg-list">
          {available.map((g) => {
            const Icon = GAME_ICONS[g];
            const on = picked.includes(g);
            const index = rounds.indexOf(g);
            const full = !on && rounds.length >= max;
            return (
              <label key={g} className={`sg-item ${on ? "on" : ""}`} aria-disabled={full || undefined}>
                <input type="checkbox" checked={on} disabled={full} onChange={(e) => setPicked(e.target.checked ? [...picked, g] : picked.filter((x) => x !== g))} />
                <Icon className="ic" aria-hidden="true" />
                <span>{gameName(g, locale, t)}</span>
                <b className="sg-pts">{on && index >= 0 ? t("cx.round.n", { n: index + 1 }) : ""}</b>
              </label>
            );
          })}
        </div>
        <p className="sg-sum" role="status" aria-live="polite">{rounds.length === 0 ? t("cx.rounds.none") : t("cx.rounds.count", { n: rounds.length })}</p>
      </fieldset>

      <div className="field">
        <span className="lab" id={`${uid}-len`}>{t("cx.length")}</span>
        <div className="stk2" role="radiogroup" aria-labelledby={`${uid}-len`}>
          {ROUND_LENGTHS.map((s) => (
            <button key={s} type="button" role="radio" aria-checked={roundSeconds === s} onClick={() => setRoundSeconds(s)}>{t("cx.minutes", { n: s / 60 })}</button>
          ))}
        </div>
      </div>

      <div className="field">
        <span className="lab" id={`${uid}-mode`}>{t("cx.mode")}</span>
        <div className="stk2 cx-modes" role="radiogroup" aria-labelledby={`${uid}-mode`}>
          {MODES.map(({ mode: m, icon: Icon }) => (
            <button key={m} type="button" role="radio" aria-checked={effectiveMode === m} aria-disabled={forced(m) ? true : undefined} onClick={() => !forced(m) && setMode(m)}>
              <Icon className="ic" aria-hidden="true" />
              {t(`cx.mode.${m}` as "cx.mode.TEAMS")}
            </button>
          ))}
        </div>
        <p className="hint">{band === "EXPLORER" ? t("cx.mode.reason") : t(`cx.mode.${effectiveMode}.text` as "cx.mode.TEAMS.text")}</p>
      </div>

      {effectiveMode === "TEAMS" && (
        <div className="field">
          <label htmlFor={`${uid}-teams`}>{t("cx.teams")}</label>
          <select id={`${uid}-teams`} value={teams} onChange={(e) => setTeams(Number(e.target.value))} style={{ maxWidth: 200 }}>
            {Array.from({ length: CHALLENGE_LIMITS.teams.max - CHALLENGE_LIMITS.teams.min + 1 }, (_, i) => CHALLENGE_LIMITS.teams.min + i).map((n) => <option key={n} value={n}>{t("cx.teams.n", { n })}</option>)}
          </select>
        </div>
      )}

      {error && <p className="err" role="alert">{error}</p>}
      <Button size="big" disabled={rounds.length === 0 || busy} aria-busy={busy || undefined} onClick={submit}>{t("cx.create")}</Button>
    </div>
  );
}
