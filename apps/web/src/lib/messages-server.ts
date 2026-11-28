import type { Locale } from "@helpo/shared";
import en from "../../messages/en.json";
import ar from "../../messages/ar.json";
import { registerMessages, type Dictionary } from "./messages";

/**
 * Server side only (layouts, metadata): both catalogs are registered for server rendering, and the layout passes the
 * visitor's one to the client provider. Never import this from a client component: it would ship both catalogs.
 */
const CATALOGS: Record<Locale, Dictionary> = { en: en as Dictionary, ar: ar as Dictionary };
registerMessages("en", CATALOGS.en);
registerMessages("ar", CATALOGS.ar);

export function messagesFor(locale: Locale): Dictionary {
  return CATALOGS[locale];
}
