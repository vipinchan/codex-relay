import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { MessageListController } from "./use-message-list-controller";
vi.stubGlobal("React", React);
vi.mock("@/lib/app-locale", () => ({ isChineseAppLocale: false }));
vi.mock("@/hooks/use-theme", () => ({ useTheme: () => ({ textSecondary: "#666" }) }));
vi.mock("@/components/ui/text", () => ({
  Text: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
}));
vi.mock("react-native", () => ({
  View: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  ActivityIndicator: () => null,
  Pressable: () => null,
}));
vi.mock("react-native-reanimated", () => ({
  useSharedValue: (value: number) => ({ value }),
  withTiming: (value: number) => value,
  Easing: { out: () => null, cubic: null },
}));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock("react-native-unistyles", () => ({ StyleSheet: { create: () => ({}) } }));
vi.mock("./MessageJumpNavigation", () => ({ MessageJumpNavigation: () => null }));
const observed = vi.hoisted(() => vi.fn());
vi.mock("@legendapp/list/keyboard", () => ({
  KeyboardAwareLegendList: (props: {
    extraData?: unknown;
    data: string[];
    renderItem: (args: { item: string }) => React.ReactElement;
  }) => {
    observed(props.extraData);
    return <>{props.data.map((item) => props.renderItem({ item }))}</>;
  },
}));
import { MessageList } from "./MessageList";
it("invalidates cached message rows on disclosure changes without replacing row data", () => {
  const rows = ["task"];
  const controller = {
    rows,
    timelineKey: "same-thread",
    isAtLatest: true,
    sourceStatus: "idle",
  } as unknown as MessageListController<string>;
  const draw = (expanded: boolean) =>
    renderToStaticMarkup(
      <MessageList
        controller={controller}
        extraData={expanded}
        renderItem={({ item }) => (
          <span key={item}>
            {item}
            {expanded ? " full instruction" : ""}
          </span>
        )}
      />,
    );
  expect(draw(false)).not.toContain("full instruction");
  expect(draw(true)).toContain("full instruction");
  expect(draw(false)).not.toContain("full instruction");
  expect(observed.mock.calls.map(([value]) => value)).toEqual([false, true, false]);
  expect(controller.rows).toBe(rows);
});
