import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
vi.stubGlobal("React", React);
vi.mock("react-native", () => ({
  Platform: { select: (v: { default: unknown }) => v.default },
  ActivityIndicator: () => null,
  Keyboard: { dismiss: vi.fn() },
  Pressable: ({ children }: { children: React.ReactNode }) => children,
  RefreshControl: () => null,
  ScrollView: ({ children }: { children: React.ReactNode }) => children,
  TextInput: () => null,
  View: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("react-native-unistyles", () => ({ StyleSheet: { create: () => ({}) } }));
vi.mock("expo-router", () => ({ router: { push: vi.fn() } }));
vi.mock("@legendapp/list/react-native", () => ({ LegendList: () => null }));
vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({ data: { files: [], parentDirectory: null } }),
}));
vi.mock("@/hooks/use-computer-operations", () => ({ useComputerOperations: (x: unknown) => x }));
vi.mock("@/hooks/use-theme", () => ({ useTheme: () => ({}) }));
vi.mock("@/components/themed-text", () => ({
  ThemedText: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("@/components/ui/icon", () => ({ Icon: () => null }));
vi.mock("@/lib/codex-relay-api", () => ({
  getWorkspaceFileContent: vi.fn(),
  listWorkspaceFiles: vi.fn(),
  getCodexRelayCacheIdentity: () => "fixture",
}));
vi.mock("@/lib/haptics", () => ({ hapticSelection: vi.fn() }));
vi.mock("./WorkspaceFileContentView", () => ({ WorkspaceFileContentView: () => null }));
vi.mock("./WorkspaceCodeWebView", () => ({ WorkspaceCodeWebView: () => null }));
import { FileWorkspacePreviewTab } from "./FileWorkspacePreviewTab";
it("hides the Edit action for a locked Workflow workspace while leaving ordinary file browsing available", () => {
  const locked = renderToStaticMarkup(
    <FileWorkspacePreviewTab workspacePath="/fixture" readOnly />,
  );
  expect(locked).toContain("Explorer");
  expect(locked).toContain("Read only");
  expect(locked).not.toContain("Edit");
  expect(renderToStaticMarkup(<FileWorkspacePreviewTab workspacePath="/fixture" />)).toContain(
    "Edit",
  );
});
