import React, { useMemo } from "react";
import {
  View,
  Pressable,
  Text,
  useWindowDimensions,
  StyleSheet as RNStyleSheet,
} from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { GestureDetector, Gesture } from "react-native-gesture-handler";
import Animated from "react-native-reanimated";
import { useSelector } from "@legendapp/state/react";
import { chatStore$, setActiveThread, requestThreadStreamReconnect } from "@/state/chat-store";
import { useTheme } from "@/hooks/use-theme";
import { hapticSelection } from "@/lib/haptics";
import { ConversationsHome } from "./ConversationsHome";
import { ChatScreen } from "./ChatScreen";
import { NewChatWorkspaceScreen } from "./NewChatWorkspaceScreen";
import { useIpadSplitLayout } from "./ipad-split-layout";
import { clampSidebarWidth } from "./workspace-layout";
import { useDesktopNavigation } from "./desktop-navigation-context";
import { DesktopNavigationRail } from "./DesktopNavigationRail";
import { Icon } from "@/components/ui/icon";
import { BotChatScreen } from "@/components/bots/BotChatScreen";
import type { SessionListItem } from "./session-list-model";

const SIDEBAR_RESIZE_HANDLE_WIDTH = 10;

export function SessionsWorkspace() {
  const theme = useTheme();
  const desktop = useDesktopNavigation();
  const { width } = useWindowDimensions();
  const { isSidebarVisible, sidebarWidth, beginSidebarResize, resizeSidebar, toggleSidebar } =
    useIpadSplitLayout();

  const activeThreadId = useSelector(() => chatStore$.activeThreadId.get());
  const hasPairedSession = useSelector(() => chatStore$.hasPairedSession.get());

  const clampedWidth = useMemo(() => clampSidebarWidth(sidebarWidth, width), [sidebarWidth, width]);

  const sidebarResizeGesture = useMemo(
    () =>
      Gesture.Pan()
        .runOnJS(true)
        .onBegin(() => {
          beginSidebarResize();
          hapticSelection();
        })
        .onUpdate((event) => {
          resizeSidebar(event.translationX);
        }),
    [beginSidebarResize, resizeSidebar],
  );

  const selectSession = (item: SessionListItem) => {
    if (!desktop) return;
    desktop.setPanel({ kind: "session", item });
    if (!item.binding) {
      setActiveThread(item.id);
      requestThreadStreamReconnect(item.id);
    }
  };
  const newSession = () => {
    setActiveThread(undefined);
    desktop?.setPanel({ kind: "new" });
  };
  const showList = () => desktop?.setPanel({ kind: "list" });
  const chosen = desktop?.panel.kind === "session" ? desktop.panel.item : undefined;
  const binding = chosen?.binding;
  const desktopMain = desktop ? (
    !hasPairedSession ? (
      <ChatScreen embedded />
    ) : binding ? (
      <BotChatScreen
        key={chosen!.id}
        embedded
        onBack={showList}
        conversationId={binding.conversationId}
        memberBotId={binding.kind === "group" ? binding.botId : undefined}
        memberThreadId={binding.kind === "group" ? (binding.threadId ?? undefined) : undefined}
      />
    ) : chosen || (desktop.panel.kind === "new" && activeThreadId) ? (
      <ChatScreen key={activeThreadId} embedded />
    ) : desktop.panel.kind === "new" ? (
      <NewChatWorkspaceScreen
        embedded
        onCancel={showList}
        onShowSidebar={isSidebarVisible ? undefined : toggleSidebar}
      />
    ) : (
      <ConversationsHome onSelectSession={selectSession} onCreateNewChat={newSession} />
    )
  ) : null;
  const desktopFooter = desktop ? (
    <DesktopNavigationRail
      activeTab={desktop.activeTab}
      onSelectTab={desktop.onSelectTab}
      layout={isSidebarVisible ? "footer" : "rail"}
    />
  ) : null;

  return (
    <View style={styles.container}>
      {isSidebarVisible ? (
        <View style={[styles.sidebarPane, { width: clampedWidth }]}>
          {desktop ? (
            <View style={styles.desktopBrand}>
              <Text style={{ color: theme.text, fontWeight: "700", fontSize: 14, flex: 1 }}>
                Codex Relay
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="All conversations"
                onPress={showList}
                style={styles.brandButton}
              >
                <Icon name="menu" size={16} tintColor={theme.textSecondary} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Collapse sidebar"
                onPress={toggleSidebar}
                style={styles.brandButton}
              >
                <Icon name="sidebarHide" size={18} tintColor={theme.textSecondary} />
              </Pressable>
            </View>
          ) : null}
          <ConversationsHome
            variant="sidebar"
            selectedThreadId={desktop ? chosen?.id : activeThreadId}
            onSelectSession={desktop ? selectSession : undefined}
            onSelectThread={(thread) => {
              setActiveThread(thread.id);
              requestThreadStreamReconnect(thread.id);
            }}
            onCreateNewChat={newSession}
          />
          {desktopFooter}
        </View>
      ) : desktop ? (
        <View style={styles.collapsedPane}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Expand sidebar"
            onPress={toggleSidebar}
            style={styles.brandButton}
          >
            <Icon name="sidebarShow" size={20} tintColor={theme.textSecondary} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="All conversations"
            onPress={showList}
            style={styles.brandButton}
          >
            <Icon name="menu" size={20} tintColor={theme.textSecondary} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="New chat"
            onPress={newSession}
            style={styles.brandButton}
          >
            <Icon name="newChat" size={20} tintColor={theme.accent} />
          </Pressable>
          <View style={{ flex: 1 }} />
          {desktopFooter}
        </View>
      ) : null}

      {isSidebarVisible ? (
        <GestureDetector gesture={sidebarResizeGesture}>
          <Animated.View
            accessibilityLabel="Resize thread sidebar"
            style={[
              styles.resizeHandle,
              { cursor: "col-resize" } as RNStyleSheet.NamedStyles<unknown>,
            ]}
          >
            <View style={[styles.resizeGrip, { backgroundColor: theme.borderSubtle }]} />
          </Animated.View>
        </GestureDetector>
      ) : null}

      <View style={styles.mainPane}>
        {desktop ? (
          desktopMain
        ) : !hasPairedSession ? (
          <ChatScreen embedded />
        ) : activeThreadId ? (
          <ChatScreen key={activeThreadId} embedded />
        ) : (
          <NewChatWorkspaceScreen
            embedded
            onShowSidebar={isSidebarVisible ? undefined : toggleSidebar}
          />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  container: {
    flex: 1,
    flexDirection: "row",
    backgroundColor: theme.background,
  },
  desktopBrand: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: theme.backgroundAlt,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.borderSubtle,
  },
  brandButton: {
    width: 34,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 7,
  },
  collapsedPane: {
    width: 56,
    backgroundColor: theme.backgroundAlt,
    alignItems: "center",
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: theme.borderSubtle,
    paddingTop: 8,
  },
  sidebarPane: {
    height: "100%",
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: theme.borderSubtle,
    backgroundColor: theme.background,
    overflow: "hidden",
  },
  resizeHandle: {
    width: SIDEBAR_RESIZE_HANDLE_WIDTH,
    height: "100%",
    justifyContent: "center",
    alignItems: "center",
    zIndex: 10,
    backgroundColor: "transparent",
  },
  resizeGrip: {
    width: 2,
    height: 36,
    borderRadius: 1,
  },
  mainPane: {
    flex: 1,
    height: "100%",
    minWidth: 0,
    backgroundColor: theme.background,
  },
}));
