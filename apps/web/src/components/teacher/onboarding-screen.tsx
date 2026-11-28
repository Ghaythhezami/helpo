"use client";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent, type KeyboardEvent } from "react";
import type { Me, OnboardingInput } from "@helpo/shared";
import { api, errorMessage } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { qk } from "@/lib/queries";
import { Button } from "@/components/ui/button";

/** Stored in English (stable for the API and the AI); shown translated. */
const PRESETS = [
  ["Science", "onb.subject.science"],
  ["Math", "onb.subject.math"],
  ["English", "onb.subject.english"],
  ["Arabic", "onb.subject.arabic"],
  ["ICT / Computing", "onb.subject.ict"],
  ["History", "onb.subject.history"],
  ["Geography", "onb.subject.geography"],
  ["Islamic studies", "onb.subject.islamic"],
  ["French", "onb.subject.french"],
  ["Other", "onb.subject.other"],
] as const;
const GRADES = Array.from({ length: 12 }, (_, i) => i + 1);
const MAX_SUBJECTS = 8;

function toCount(raw: string, max: number): number | null {
  if (raw.trim() === "") return null;
  const n = Math.round(Number(raw));
  return Number.isFinite(n) ? Math.min(max, Math.max(0, n)) : null;
}

/** One screen, no scrolling: what and how many you teach. Both buttons lead to Create; Skip saves an empty profile. */
export function OnboardingScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [subjects, setSubjects] = useState<string[]>([]);
  const [grades, setGrades] = useState<number[]>([]);
  const [custom, setCustom] = useState("");
  const [classes, setClasses] = useState("");
  const [students, setStudents] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleSubject = (name: string) => setSubjects((cur) => (cur.includes(name) ? cur.filter((s) => s !== name) : cur.length < MAX_SUBJECTS ? [...cur, name] : cur));
  const toggleGrade = (g: number) => setGrades((cur) => (cur.includes(g) ? cur.filter((x) => x !== g) : [...cur, g].sort((a, b) => a - b)));
  const customTrim = custom.trim().slice(0, 40);
  const atLimit = subjects.length >= MAX_SUBJECTS;
  const addCustom = () => {
    if (!customTrim) return;
    if (!subjects.some((s) => s.toLowerCase() === customTrim.toLowerCase()) && !atLimit) setSubjects((cur) => [...cur, customTrim]);
    setCustom("");
  };
  const onCustomKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    addCustom();
  };

  async function save(body: Partial<OnboardingInput>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const me = await api<Me>("/me/onboarding", { method: "PUT", body });
      queryClient.setQueryData(qk.me, me);
      router.replace("/app");
    } catch (cause) {
      setError(errorMessage(cause));
      setBusy(false);
    }
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const pending = customTrim && !atLimit && !subjects.some((s) => s.toLowerCase() === customTrim.toLowerCase()) ? [...subjects, customTrim] : subjects;
    void save({ subjects: pending, gradesTaught: grades, classesTaught: toCount(classes, 50), studentsTaught: toCount(students, 2000) });
  }

  const customSubjects = subjects.filter((s) => !PRESETS.some(([name]) => name === s));

  return (
    <div className="onb">
      <form className="onb-card" onSubmit={onSubmit} aria-labelledby="onb-title" noValidate>
        <header className="onb-head">
          <h1 id="onb-title">{t("onb.title")}</h1>
          <p className="muted">{t("onb.sub")}</p>
        </header>

        <div className="onb-cols">
          <fieldset className="onb-set">
            <legend>{t("onb.subjects")}</legend>
            <div className="onb-chips">
              {PRESETS.map(([name, key]) => (
                <button key={name} type="button" className="onb-chip" aria-pressed={subjects.includes(name)} onClick={() => toggleSubject(name)}>
                  {t(key)}
                </button>
              ))}
              {customSubjects.map((name) => (
                <button key={name} type="button" className="onb-chip" aria-pressed="true" onClick={() => toggleSubject(name)}>
                  {name}
                </button>
              ))}
            </div>
            <div className="onb-add">
              <label htmlFor="onb-custom" className="sr-only">{t("onb.custom.label")}</label>
              <input id="onb-custom" value={custom} maxLength={40} placeholder={t("onb.custom.placeholder")} onChange={(e) => setCustom(e.target.value)} onKeyDown={onCustomKey} />
              <Button type="button" variant="secondary" disabled={!customTrim || atLimit} onClick={addCustom}>{t("onb.custom.add")}</Button>
            </div>
          </fieldset>

          <div className="onb-side">
            <fieldset className="onb-set">
              <legend>{t("onb.grades")}</legend>
              <div className="onb-grades">
                {GRADES.map((g) => (
                  <button key={g} type="button" className="onb-chip" aria-pressed={grades.includes(g)} aria-label={t("onb.grade.label", { n: g })} onClick={() => toggleGrade(g)}>
                    {g}
                  </button>
                ))}
              </div>
            </fieldset>
            <div className="onb-nums">
              <div className="field">
                <label htmlFor="onb-classes">{t("onb.classes")}</label>
                <input id="onb-classes" type="number" inputMode="numeric" min={0} max={50} value={classes} onChange={(e) => setClasses(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="onb-students">{t("onb.students")}</label>
                <input id="onb-students" type="number" inputMode="numeric" min={0} max={2000} value={students} onChange={(e) => setStudents(e.target.value)} />
              </div>
            </div>
          </div>
        </div>

        <div aria-live="polite">{error && <p className="err" role="alert">{error}</p>}</div>
        <div className="onb-actions">
          <Button type="submit" size="big" disabled={busy}>{busy ? t("onb.saving") : t("onb.continue")}</Button>
          <Button type="button" variant="secondary" disabled={busy} onClick={() => void save({})}>{t("onb.skip")}</Button>
        </div>
      </form>
    </div>
  );
}
