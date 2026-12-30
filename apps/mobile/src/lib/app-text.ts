import { isChineseAppLocale } from "./app-locale";

/** Localize UI copy without changing user-supplied content or state identifiers. */
export function appText(zh: string, en: string): string {
  return isChineseAppLocale ? zh : en;
}
