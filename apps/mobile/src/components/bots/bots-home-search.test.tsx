import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";

type Input = { autoFocus?: boolean; value: string; onChangeText: (value: string) => void };
type Action = { accessibilityLabel?: string; onPress: () => void; children: React.ReactNode };

const ui = vi.hoisted(() => ({
  state: [] as unknown[],
  sessions: [] as unknown[],
  desktop: false,
  cursor: 0,
  actions: {} as Record<string, () => void>,
  input: undefined as Input | undefined,
  dismiss: vi.fn<() => void>(),
  push: vi.fn<(route: unknown) => void>(),
}));

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof React>()),
  useState: (initial: unknown) => {
    const index = ui.cursor++;
    if (!(index in ui.state)) ui.state[index] = initial;
    return [
      ui.state[index],
      (value: unknown) =>
        (ui.state[index] = typeof value === "function" ? value(ui.state[index]) : value),
    ];
  },
}));
vi.mock("react-native", () => ({
  ActivityIndicator: () => null,
  Alert: {},
  Keyboard: { dismiss: ui.dismiss },
  Platform: { select: (values: { default: unknown }) => values.default },
  Pressable: ({ accessibilityLabel, onPress, children }: Action) => {
    if (accessibilityLabel) ui.actions[accessibilityLabel] = onPress;
    return children;
  },
  ScrollView: ({ children }: { children: React.ReactNode }) => children,
  TextInput: (input: Input) => {
    ui.input = input;
    return null;
  },
  View: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("react-native-unistyles", async () => {
  const { appearanceDark } = await import("@/constants/appearance");
  return {
    StyleSheet: { create: (styles: (theme: unknown) => unknown) => styles(appearanceDark) },
  };
});
vi.mock("@/hooks/use-theme", async () => {
  const { appearanceDark } = await import("@/constants/appearance");
  return { useTheme: () => appearanceDark };
});
vi.mock("expo-router", () => ({ router: { push: ui.push }, useFocusEffect: () => undefined }));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({}),
  useQuery: ({ queryKey }: { queryKey: string[] }) => ({
    data:
      queryKey[0] === "bots"
        ? [{ id: "muse", name: "Muse", instructions: "内容编辑" }]
        : queryKey[0] === "bot-conversations"
          ? [
              { id: "editors", kind: "group", name: "编辑组", botIds: ["muse"] },
              { id: "other", kind: "group", name: "其他组", botIds: [] },
            ]
          : undefined,
  }),
}));
vi.mock("@/components/chat/desktop-navigation-context", () => ({
  useDesktopNavigation: () => ui.desktop ? { activeTab: "bots", onSelectTab: vi.fn() } : undefined,
}));
vi.mock("@/components/chat/DesktopNavigationRail", () => ({
  DesktopNavigationRail: () => <span>Desktop navigation</span>,
}));
vi.mock("@/hooks/use-computer-operations", () => ({ useComputerOperations: (operations: unknown) => operations }));
vi.mock("@/lib/codex-relay-api", () => ({
  getCodexRelayCacheIdentity: () => "test",
  hasCodexRelaySession: () => true,
  createBotConversation: () => undefined,
  listBotConversations: async () => ui.sessions,
  listBots: () => undefined,
  listBotsIncludingArchived: () => undefined,
  listThreads: () => undefined,
}));
vi.mock("@/lib/app-locale", () => ({ appLocale: "en-US", isChineseAppLocale: false }));
vi.mock("@/lib/haptics", () => ({ hapticSelection: () => undefined }));
vi.mock("@/components/ui/bottom-sheet", () => ({
  AppBottomSheet: () => null,
  AppBottomSheetTextInput: () => null,
  SheetActionRow: () => null,
  SheetSelectedDot: () => null,
}));
vi.mock("@/components/ui/icon", () => ({ Icon: () => null }));
vi.mock("@/components/ui/text", () => ({
  Text: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("./bot-ui", () => ({
  BotAvatar: () => null,
  BotPrimaryButton: () => null,
  BotRow: ({ title, onPress }: { title: string; onPress: () => void }) => {
    ui.actions[title] = onPress;
    return title;
  },
  botText: (_zh: string, en: string) => en,
  botError: String,
}));

import { BotsHome } from "./BotsHome";

function renderHome() {
  ui.cursor = 0;
  ui.actions = {};
  ui.input = undefined;
  return renderToStaticMarkup(<BotsHome />);
}

afterEach(() => vi.unstubAllGlobals());

it("opens search on demand, retains the filter after selecting a result, and clears on close", async () => {
  vi.stubGlobal("React", React);
  expect(renderHome()).not.toContain("其他组");
  expect(ui.input).toBeUndefined();
  expect(ui.actions["Create a BOT"]).toBeTypeOf("function");

  ui.actions["Search BOTs"]();
  renderHome();
  expect(ui.input?.autoFocus).toBe(true);
  ui.input!.onChangeText("MUSE");
  const results = renderHome();
  expect(results).toContain("Muse");
  expect(results).not.toContain("编辑组");
  expect(results).not.toContain("其他组");

  expect(ui.actions["编辑组"]).toBeUndefined();
  expect(ui.input?.value).toBe("MUSE");

  ui.actions["Clear search"]();
  expect(renderHome()).not.toContain("其他组");
  expect(ui.input?.value).toBe("");
  ui.input!.onChangeText("no match");
  renderHome();
  ui.actions["Close search"]();
  expect(ui.dismiss).toHaveBeenCalledTimes(1);
  expect(renderHome()).not.toContain("其他组");
  expect(ui.input).toBeUndefined();

  ui.actions["Search BOTs"]();
  renderHome();
  expect(ui.input?.value).toBe("");
  await ui.actions.Muse();
  expect(ui.push).toHaveBeenCalledWith({ pathname: "/bot/[botId]", params: { botId: "muse" } });
});

it("uses one BOT identity in desktop sidebar and cards, with a shared search and separate create entry", async () => {
  vi.stubGlobal("React", React);
  ui.state = [];
  ui.desktop = true;
  try {
    const markup = renderHome();
    expect(markup).toContain("BOT management");
    expect(markup).toContain("Desktop navigation");
    expect(ui.actions["Open BOT Muse"]).toBeTypeOf("function");
    // Both desktop presentations call the same open action.
    await ui.actions["Open BOT Muse"]();
    expect(ui.push).toHaveBeenLastCalledWith({ pathname: "/bot/[botId]", params: { botId: "muse" } });
    expect(ui.actions["Create a BOT"]).toBeTypeOf("function");
    ui.actions["Search BOTs"]();
    renderHome();
    ui.input!.onChangeText("no match");
    expect(renderHome()).not.toContain("Muse");
    ui.actions["Close search"]();
    expect(renderHome()).toContain("Muse");
  } finally { ui.desktop = false; ui.state = []; }
});

it.each([false,true])("opens the newest independent session rather than the BOT profile (desktop=%s)", async (desktop) => {
  vi.stubGlobal("React", React);
  ui.desktop = desktop;
  ui.state = [];
  ui.sessions = [
    {id:"old",kind:"direct",botId:"muse",updatedAt:"2026-12-01T00:00:00Z"},
    {id:"pipeline",kind:"direct",botId:"muse",updatedAt:"2026-12-04T00:00:00Z",workflow:{runId:"r"}},
    {id:"latest",kind:"direct",botId:"muse",updatedAt:"2026-12-02T00:00:00Z"},
  ];
  try {
    renderHome();
    await ui.actions[desktop ? "Open BOT Muse" : "Muse"]();
    expect(ui.push).toHaveBeenLastCalledWith({pathname:"/bot-chat/[conversationId]",params:{conversationId:"latest"}});
  } finally { ui.desktop = false; ui.state = []; ui.sessions = []; }
});
