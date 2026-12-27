import { OK } from "./skin";

/**
 * Languages. Okpad is offered in English and in Simplified Chinese; the other sites are English only.
 * The choice is kept in this browser. A visitor who has not chosen gets Chinese when their device asks for it.
 * Changing the language loads the page again, so every part of it is drawn in one language from the start.
 */
export type Lang = "en" | "zh";
export const I18N = OK;
const KEY = "ok.lang";

function pick(): Lang {
  if (!I18N) return "en";
  try {
    const s = localStorage.getItem(KEY);
    if (s === "en" || s === "zh") return s;
  } catch { /* private mode: fall through to the device's language */ }
  return typeof navigator !== "undefined" && /^zh\b/i.test(navigator.language ?? "") ? "zh" : "en";
}

export const lang: Lang = pick();
export const LANGS: { value: Lang; label: string }[] = [{ value: "en", label: "English" }, { value: "zh", label: "中文" }];

export function setLang(l: Lang) {
  if (l === lang) return;
  try { localStorage.setItem(KEY, l); } catch { /* the choice lasts for this page only */ }
  location.reload();
}

/**
 * Starts the Chinese pages: the words are swapped in the page as it is drawn (see i18n/dom.ts).
 * Resolves once that is ready, so the first paint is already in Chinese. Does nothing in English.
 */
export async function startI18n(): Promise<void> {
  if (!I18N || lang !== "zh") return;
  document.documentElement.lang = "zh-CN";
  const { translatePage } = await import("../i18n/dom");
  translatePage();
}
