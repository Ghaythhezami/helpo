"use client";
import { useEffect } from "react";
import { AlertTriangle, BookOpen, Footprints, Lightbulb, Printer, Target } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import type { SummaryCard } from "@/lib/summary-card";

/** Prints only the summary card (browser "Save as PDF" works in both languages, Arabic shaping included). */
export function printSummaryCard() {
  document.body.classList.add("print-sumcard");
  const done = () => {
    document.body.classList.remove("print-sumcard");
    window.removeEventListener("afterprint", done);
  };
  window.addEventListener("afterprint", done);
  window.print();
}

/** One page: the big idea, key ideas, words to know, the steps, what to watch out for and the "I can" goals. */
export function SummaryCardView({ card }: { card: SummaryCard }) {
  const { t } = useI18n();
  useEffect(() => () => document.body.classList.remove("print-sumcard"), []);
  return (
    <article className="sumcard" aria-labelledby="sumcard-title">
      <header className="sc-head">
        <p className="sc-kicker">{t("sumcard.kicker")}</p>
        <h4 id="sumcard-title">{card.title}</h4>
        {card.meta ? <p className="sc-meta">{card.meta}</p> : null}
      </header>
      {card.bigIdea ? (
        <section className="sc-big" aria-label={t("sumcard.bigIdea")}>
          <Lightbulb className="ic" aria-hidden="true" />
          <p>{card.bigIdea}</p>
        </section>
      ) : null}
      <div className="sc-grid">
        {card.keyIdeas.length > 0 && (
          <section className="sc-box">
            <h5><BookOpen className="ic" aria-hidden="true" />{t("sumcard.keyIdeas")}</h5>
            <ul>
              {card.keyIdeas.map((k) => (
                <li key={k.name}><b>{k.name}</b> {k.text}</li>
              ))}
            </ul>
          </section>
        )}
        {card.words.length > 0 && (
          <section className="sc-box">
            <h5><span className="sc-abc" aria-hidden="true">Aa</span>{t("sumcard.words")}</h5>
            <dl>
              {card.words.map((w) => (
                <div key={w.term}>
                  <dt>{w.term}</dt>
                  <dd>{w.meaning}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}
        {card.steps && (
          <section className="sc-box">
            <h5><Footprints className="ic" aria-hidden="true" />{card.steps.name}</h5>
            <ol>
              {card.steps.steps.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ol>
          </section>
        )}
        {card.watchOut.length > 0 && (
          <section className="sc-box sc-warn">
            <h5><AlertTriangle className="ic" aria-hidden="true" />{t("sumcard.watchOut")}</h5>
            <ul>
              {card.watchOut.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          </section>
        )}
      </div>
      {card.goals.length > 0 && (
        <section className="sc-goals">
          <h5><Target className="ic" aria-hidden="true" />{t("sumcard.goals")}</h5>
          <ul>
            {card.goals.map((g) => (
              <li key={g}>{g}</li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}

export function PrintSummaryButton() {
  const { t } = useI18n();
  return (
    <button type="button" className="btn sm sec" onClick={printSummaryCard}>
      <Printer className="ic" aria-hidden="true" />
      {t("sumcard.print")}
    </button>
  );
}
