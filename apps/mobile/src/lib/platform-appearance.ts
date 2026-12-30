import type { ThemeMode } from "@/constants/theme";

/** React Native Web observes system appearance but cannot set it. */
export function applyPlatformAppearance(
  appearance: { setColorScheme?: (scheme: "unspecified" | "light" | "dark") => void },
  mode: ThemeMode,
) {
  appearance.setColorScheme?.(mode === "system" ? "unspecified" : mode);
}
