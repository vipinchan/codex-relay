// Set only by the local Mac Release build, which embeds its own JS bundle.
export const isMacLocalBuild = process.env.EXPO_PUBLIC_MAC_LOCAL_BUILD === "1";

// Local fork distribution must not fetch an inherited upstream OTA update.
export const isRelayOtaEnabled =
  !isMacLocalBuild &&
  process.env.EXPO_PUBLIC_CODEX_RELAY_ENABLE_OTA === "1" &&
  !!process.env.EXPO_PUBLIC_HOT_UPDATER_BASE_URL?.trim();
