import { I18nManager, NativeModules, Platform, Settings } from "react-native";
import { resolvePreferredLocale } from "./app-locale-preference";

function readLocale(): string {
  let preferred: unknown;
  let nativeLocale: unknown;
  if (Platform.OS === "ios") {
    const settings = NativeModules.SettingsManager?.settings;
    // The New Architecture exposes these constants through Settings.get(),
    // not necessarily through the legacy NativeModules object.
    try {
      preferred = Settings.get("AppleLanguages");
      nativeLocale = Settings.get("AppleLocale");
    } catch {
      // Older runtimes can still expose legacy settings.
    }
    preferred ??= settings?.AppleLanguages;
    nativeLocale ??= settings?.AppleLocale;
  } else if (Platform.OS === "web" && typeof navigator !== "undefined") {
    preferred = navigator.languages;
    nativeLocale = navigator.language;
  }
  if (!nativeLocale) {
    try {
      nativeLocale = I18nManager.getConstants?.().localeIdentifier;
    } catch {
      // A JS/web shim may not expose native constants.
    }
  }
  return resolvePreferredLocale(
    preferred,
    nativeLocale,
    Intl.DateTimeFormat().resolvedOptions().locale,
  );
}

export const appLocale = readLocale();
export const isChineseAppLocale = appLocale.toLowerCase().startsWith("zh");
