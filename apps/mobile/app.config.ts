import type { ConfigContext, ExpoConfig } from "expo/config";
import { config } from "dotenv";

import appearanceConfig from "./src/constants/appearance-config.json";

config({ path: ".env.hotupdater", quiet: true });

const hotUpdaterApiKey =
  process.env.EXPO_PUBLIC_HOT_UPDATER_API_KEY?.trim() || process.env.HOT_UPDATER_API_KEY?.trim();

export default function appConfig(_context: ConfigContext): ExpoConfig {
  const androidBuildNumber = process.env.CODEX_RELAY_ANDROID_BUILD_NUMBER;
  const androidArch = process.env.CODEX_RELAY_ANDROID_ARCH;
  const androidR8 = process.env.CODEX_RELAY_ANDROID_R8 === "true";
  const releaseChannel = process.env.CODEX_RELAY_RELEASE_CHANNEL;
  const isolatedTest = process.env.CODEX_RELAY_LIGHT_TEST === "1";

  return {
    name: isolatedTest ? "Codex Relay Light Test" : "Codex Relay",
    slug: "codex-relay",
    version: process.env.CODEX_RELAY_ANDROID_VERSION ?? "1.6.0",
    orientation: "portrait",
    icon: "./assets/images/icon.png",
    scheme: isolatedTest ? "codex-relay-light-test" : "codex-relay",
    userInterfaceStyle: "automatic",
    ios: {
      icon: "./assets/images/icon.png",
      bundleIdentifier: isolatedTest
        ? "com.gronstudio.codexrelay.lighttest"
        : "com.gronstudio.codexrelay",
      deploymentTarget: "16.4",
      supportsTablet: true,
      infoPlist: {
        CFBundleLocalizations: ["zh-Hans", "zh-Hant", "en"],
        NSAppTransportSecurity: {
          NSAllowsArbitraryLoads: true,
          NSAllowsLocalNetworking: true,
        },
        ITSAppUsesNonExemptEncryption: false,
        NSLocalNetworkUsageDescription:
          "Codex Relay uses the local network to connect this device to the Codex Relay server running on your computer.",
        "UISupportedInterfaceOrientations~ipad": [
          "UIInterfaceOrientationPortrait",
          "UIInterfaceOrientationPortraitUpsideDown",
          "UIInterfaceOrientationLandscapeLeft",
          "UIInterfaceOrientationLandscapeRight",
        ],
      },
    },
    android: {
      versionCode: androidBuildNumber ? Number(androidBuildNumber) : undefined,
      adaptiveIcon: {
        backgroundColor: appearanceConfig.imageBackground,
        foregroundImage: "./assets/images/android-icon-foreground.png",
        monochromeImage: "./assets/images/android-icon-monochrome.png",
      },
      predictiveBackGestureEnabled: false,
      package: isolatedTest ? "com.gronstudio.codexrelay.lighttest" : "com.gronstudio.codexrelay",
      permissions: ["android.permission.CAMERA", "android.permission.POST_NOTIFICATIONS"],
    },
    web: {
      output: process.env.CODEX_RELAY_LIGHT_WEB === "1" ? "single" : "static",
      favicon: "./assets/images/favicon.png",
    },
    plugins: [
      "expo-router",
      [
        "expo-dev-client",
        {
          launchMode: "most-recent",
        },
      ],
      [
        "expo-splash-screen",
        {
          backgroundColor: appearanceConfig.splashLightBackground,
          dark: {
            backgroundColor: appearanceConfig.splashDarkBackground,
          },
          image: "./assets/images/splash-icon.png",
          imageWidth: 112,
          android: {
            image: "./assets/images/splash-icon.png",
            imageWidth: 112,
          },
        },
      ],
      [
        "expo-camera",
        {
          cameraPermission:
            "Codex Relay uses the camera to scan QR codes that contain your local relay server address, for example to connect this device to the Codex Relay server running on your computer.",
          microphonePermission: false,
          recordAudioAndroid: false,
          barcodeScannerEnabled: true,
        },
      ],
      [
        "expo-image-picker",
        {
          photosPermission:
            "Codex Relay uses photo library access so you can attach images to a Codex chat, for example to ask Codex to inspect a screenshot.",
          microphonePermission: false,
        },
      ],
      "expo-font",
      "expo-image",
      "expo-notifications",
      "expo-system-ui",
      "expo-web-browser",
      process.env.CODEX_RELAY_MACOS_BUILD === "1"
        ? "./plugins/with-mac-catalyst.cjs"
        : [
            "@hot-updater/expo",
            {
              channel:
                process.env.EXPO_PUBLIC_CODEX_RELAY_ENABLE_OTA !== "1"
                  ? "workflow-local"
                  : releaseChannel === "beta" || releaseChannel === "preview"
                    ? "beta"
                    : "production",
              publicKeyPath: "./keys/public-key.pem",
            },
          ],
      [
        "expo-secure-store",
        {
          faceIDPermission: false,
        },
      ],
      [
        "expo-build-properties",
        {
          android: {
            usesCleartextTraffic: true,
            ...(androidArch && {
              buildArchs:
                androidArch === "arm64-v8a"
                  ? ["arm64-v8a"]
                  : ["armeabi-v7a", "arm64-v8a", "x86", "x86_64"],
              enableBundleCompression: true,
              useLegacyPackaging: true,
              enableMinifyInReleaseBuilds: androidR8,
              enableShrinkResourcesInReleaseBuilds: androidR8,
            }),
          },
        },
      ],
    ],
    experiments: {
      typedRoutes: true,
      reactCompiler: true,
    },
    extra: {
      hotUpdaterApiKey,
      router: {},
      eas: {
        projectId: "6659e28f-2ac7-4055-8f56-7b4ca5e65847",
      },
    },
  };
}
