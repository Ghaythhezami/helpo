import { DEFAULT_LOCALE, type Locale } from "@helpo/shared";
import type EN from "../../messages/en.json";

export type MessageKey = keyof typeof EN;
export type Dictionary = Record<string, string>;

/**
 * Loaded catalogs. The server reads both (messages-server.ts) and hands only the visitor's language to the client
 * provider, so a page ships ONE catalog instead of both; a language switch loads the other on demand.
 */
const DICTIONARIES: Partial<Record<Locale, Dictionary>> = {};

export function registerMessages(locale: Locale, dict: Dictionary): void {
  DICTIONARIES[locale] = dict;
}

/** The catalog for `locale`, loaded (as its own chunk) the first time it is needed. */
export async function loadMessages(locale: Locale): Promise<Dictionary> {
  const cached = DICTIONARIES[locale];
  if (cached) return cached;
  const mod = locale === "ar" ? await import("../../messages/ar.json") : await import("../../messages/en.json");
  const dict = ((mod as { default?: unknown }).default ?? mod) as Dictionary;
  registerMessages(locale, dict);
  return dict;
}

export type Vars = Record<string, string | number>;

/** Looks a key up in the locale dictionary (falls back to English, then to the key) and fills {placeholders}. */
export function translate(locale: Locale, key: string, vars?: Vars): string {
  const template = DICTIONARIES[locale ?? DEFAULT_LOCALE]?.[key] ?? DICTIONARIES.en?.[key] ?? key;
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_, name: string) => (name in vars ? String(vars[name]) : `{${name}}`));
}

export type TFunction = (key: MessageKey, vars?: Vars) => string;

/** Count-aware lookup: uses "<key>.one" when n is 1, else "<key>". Arabic dictionaries provide their own wording. */
export function tn(t: TFunction, key: string, n: number, vars?: Vars): string {
  const one = `${key}.one`;
  const k = (n === 1 && t(one as MessageKey) !== one ? one : key) as MessageKey;
  return t(k, { n, ...vars });
}
