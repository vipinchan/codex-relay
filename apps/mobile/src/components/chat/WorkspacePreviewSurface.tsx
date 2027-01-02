import { useTheme } from "@/hooks/use-theme";
import type { WebPreviewTarget, WorkspaceChangesResponse } from "codex-relay/api-schema";
import { useSelector } from "@legendapp/state/react";
import { useEffect, useRef, useState } from "react";
import { InteractionManager, Pressable, ScrollView, View } from "react-native";
import Animated, { FadeIn, FadeOut, LinearTransition } from "react-native-reanimated";
import { StyleSheet } from "react-native-unistyles";
import { SafeAreaView } from "react-native-safe-area-context";

import { ThemedText } from "@/components/themed-text";
import { AppBottomSheet, SheetActionRow } from "@/components/ui/bottom-sheet";
import { type AppIconName, Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { Fonts, Spacing } from "@/constants/theme";
import { hapticSelection } from "@/lib/haptics";
import {
  addWorkspacePreviewTab,
  DEFAULT_WORKSPACE_PREVIEW_TABS,
  removeWorkspacePreviewTab,
  setActiveWorkspacePreviewTab,
  WORKSPACE_PREVIEW_TABS,
  type WorkspacePreviewTab,
  workspacePreviewStore$,
  workspacePreviewKey,
} from "@/state/workspace-preview-store";

import { readOnlyPreviewTabs } from "../bots/bound-session-preview";
import { FileWorkspacePreviewTab } from "./workspace-preview/FileWorkspacePreviewTab";
import { GitWorkspacePreviewTab } from "./workspace-preview/GitWorkspacePreviewTab";
import type { WorkspaceMarkdownPreviewTarget } from "./workspace-preview/markdown-target";
import { MarkdownWorkspacePreviewTab } from "./workspace-preview/MarkdownWorkspacePreviewTab";
import { WorkspaceSshTerminalTab } from "./workspace-preview/WorkspaceSshTerminalTab";
import { WebWorkspacePreviewTab } from "./workspace-preview/WebWorkspacePreviewTab";

type WorkspacePreviewTabDefinition = {
  icon: AppIconName;
  label: string;
  subtitle: string;
};

const GIT_TAB_AUTO_REFRESH_STALE_TIME_MS = 15_000;
const CLOSED_TAB_UNMOUNT_DELAY_MS = 360;

const WORKSPACE_PREVIEW_TAB_DEFINITIONS: Record<
  WorkspacePreviewTab,
  WorkspacePreviewTabDefinition
> = {
  git: {
    icon: "branch",
    label: "Git",
    subtitle: "Review and publish workspace changes.",
  },
  files: {
    icon: "folder",
    label: "Files",
    subtitle: "Explore files and preview code or Markdown.",
  },
  markdown: {
    icon: "file",
    label: "Markdown",
    subtitle: "Read Markdown documents from chat attachments.",
  },
  web: {
    icon: "web",
    label: "Web",
    subtitle: "Open a local browser preview.",
  },
  ssh: {
    icon: "terminal",
    label: "SSH",
    subtitle: "Open a workspace terminal and connect with ssh.",
  },
};

export function WorkspacePreviewSurface({
  isFocused,
  isRunning,
  isLoadingChanges,
  serverUrl,
  workspaceChanges,
  workspaceChangesError,
  workspacePath,
  markdownPreviewTarget,
  webPreviewTarget,
  onClose,
  showCloseButton = true,
  readOnly = false,
  embedded = false,
  onCheckoutBranch,
  onCommitPush,
  onCreatePullRequest,
  onRefreshChanges,
}: {
  isFocused: boolean;
  isRunning: boolean;
  isLoadingChanges: boolean;
  serverUrl: string;
  workspaceChanges?: WorkspaceChangesResponse;
  workspaceChangesError?: string;
  workspacePath?: string;
  markdownPreviewTarget?: WorkspaceMarkdownPreviewTarget;
  webPreviewTarget?: WebPreviewTarget;
  onClose: () => void;
  showCloseButton?: boolean;
  readOnly?: boolean;
  embedded?: boolean;
  onCheckoutBranch: (branch: string) => Promise<void> | void;
  onCommitPush: () => Promise<void> | void;
  onCreatePullRequest: () => Promise<void> | void;
  onRefreshChanges: (options?: { staleTime?: number }) => Promise<void> | void;
}) {
  const theme = useTheme();
  const workspaceKey = workspacePreviewKey(workspacePath);
  const storedPreviewTabs = useSelector(
    () =>
      workspacePreviewStore$.tabsByWorkspacePath[workspaceKey].get() ??
      DEFAULT_WORKSPACE_PREVIEW_TABS,
  );
  const storedActivePreviewTab = useSelector(() =>
    workspacePreviewStore$.activeTabByWorkspacePath[workspaceKey].get(),
  );
  const [boundTabs, setBoundTabs] = useState<WorkspacePreviewTab[]>(() =>
    readOnlyPreviewTabs(DEFAULT_WORKSPACE_PREVIEW_TABS),
  );
  const [boundActive, setBoundActive] = useState<WorkspacePreviewTab>("files");
  const previewTabs = readOnly ? boundTabs : storedPreviewTabs;
  const activePreviewTab = readOnly ? boundActive : storedActivePreviewTab;
  const addableTabs = readOnly
    ? readOnlyPreviewTabs(availableTabs(previewTabs))
    : availableTabs(previewTabs);
  useEffect(() => {
    if (readOnly && markdownPreviewTarget?.path) {
      setBoundTabs((tabs) => (tabs.includes("markdown") ? tabs : [...tabs, "markdown"]));
      setBoundActive("markdown");
    }
  }, [readOnly, markdownPreviewTarget?.path]);
  const activeTab =
    activePreviewTab && previewTabs.includes(activePreviewTab) ? activePreviewTab : previewTabs[0];
  const previewTabsRef = useRef(previewTabs);
  const lastAutoAddedPreviewUrlRef = useRef<string | undefined>(undefined);
  const lastGitAutoRefreshRef = useRef({ at: 0, workspaceKey: "" });
  const closedTabCleanupTasksRef = useRef<Array<{ cancel: () => void }>>([]);
  const [isAddTabSheetOpen, setAddTabSheetOpen] = useState(false);
  const [retainedClosedTabs, setRetainedClosedTabs] = useState<WorkspacePreviewTab[]>([]);
  const [mountedTabs, setMountedTabs] = useState<WorkspacePreviewTab[]>(() =>
    activeTab ? [activeTab] : [],
  );

  useEffect(
    () => () => {
      closedTabCleanupTasksRef.current.forEach((task) => task.cancel());
      closedTabCleanupTasksRef.current = [];
    },
    [],
  );

  useEffect(() => {
    previewTabsRef.current = previewTabs;
  }, [previewTabs]);

  useEffect(() => {
    if (
      readOnly ||
      !webPreviewTarget?.url ||
      lastAutoAddedPreviewUrlRef.current === webPreviewTarget.url
    ) {
      return;
    }

    lastAutoAddedPreviewUrlRef.current = webPreviewTarget.url;
    addWorkspacePreviewTab(workspacePath, "web", { activate: false });
  }, [webPreviewTarget?.url, workspacePath, readOnly]);

  useEffect(() => {
    setMountedTabs((current) => {
      const retainedTabs = new Set([...previewTabs, ...retainedClosedTabs]);
      const openMountedTabs = current.filter((tab) => retainedTabs.has(tab));
      if (!activeTab || openMountedTabs.includes(activeTab)) {
        return openMountedTabs.length === current.length ? current : openMountedTabs;
      }
      return [...openMountedTabs, activeTab];
    });
  }, [activeTab, previewTabs, retainedClosedTabs]);

  useEffect(() => {
    if (!isFocused || activeTab !== "git" || isLoadingChanges) {
      return;
    }

    const now = Date.now();
    const lastRefresh = lastGitAutoRefreshRef.current;
    if (
      lastRefresh.workspaceKey === workspaceKey &&
      now - lastRefresh.at < GIT_TAB_AUTO_REFRESH_STALE_TIME_MS
    ) {
      return;
    }

    lastGitAutoRefreshRef.current = { at: now, workspaceKey };
    void onRefreshChanges({ staleTime: GIT_TAB_AUTO_REFRESH_STALE_TIME_MS });
  }, [activeTab, isFocused, isLoadingChanges, onRefreshChanges, workspaceKey]);

  function selectTab(nextTab: WorkspacePreviewTab) {
    if (readOnly) setBoundActive(nextTab);
    else setActiveWorkspacePreviewTab(workspacePath, nextTab);
    hapticSelection();
  }

  function addTab(nextTab: WorkspacePreviewTab) {
    hapticSelection();
    if (readOnly) {
      if (!readOnlyPreviewTabs([nextTab]).length) return;
      setBoundTabs((current) => (current.includes(nextTab) ? current : [...current, nextTab]));
      setBoundActive(nextTab);
    } else addWorkspacePreviewTab(workspacePath, nextTab);
    setAddTabSheetOpen(false);
  }

  function closeTab(tab: WorkspacePreviewTab) {
    hapticSelection();
    setRetainedClosedTabs((current) => (current.includes(tab) ? current : [...current, tab]));
    if (readOnly) setBoundTabs((current) => current.filter((candidate) => candidate !== tab));
    else removeWorkspacePreviewTab(workspacePath, tab);
    scheduleClosedTabCleanup(tab);
  }

  function scheduleClosedTabCleanup(tab: WorkspacePreviewTab) {
    const timeout = setTimeout(() => {
      const task = InteractionManager.runAfterInteractions(() => {
        if (previewTabsRef.current.includes(tab)) {
          return;
        }
        setRetainedClosedTabs((current) => current.filter((candidate) => candidate !== tab));
        setMountedTabs((current) => current.filter((candidate) => candidate !== tab));
      });
      closedTabCleanupTasksRef.current.push(task);
    }, CLOSED_TAB_UNMOUNT_DELAY_MS);

    closedTabCleanupTasksRef.current.push({ cancel: () => clearTimeout(timeout) });
  }

  return (
    <SafeAreaView
      edges={embedded ? [] : ["top", "left", "right", "bottom"]}
      style={[styles.screen, { backgroundColor: theme.background }]}
    >
      <View style={styles.header}>
        {showCloseButton ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back from workspace preview"
            onPress={onClose}
            style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
          >
            <Icon name="back" size={18} tintColor={theme.text} />
          </Pressable>
        ) : null}
        <View style={styles.titleGroup}>
          <ThemedText type="smallBold" style={styles.title} numberOfLines={1}>
            Preview
          </ThemedText>
          <ThemedText
            type="code"
            themeColor="textSecondary"
            style={styles.subtitle}
            numberOfLines={1}
          >
            {workspaceChanges?.workspacePath ?? workspacePath ?? "Workspace"}
          </ThemedText>
        </View>
        <View style={styles.headerSpacer} />
      </View>

      <View style={styles.tabStrip}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.tabStripScroller}
          contentContainerStyle={styles.tabStripContent}
        >
          {previewTabs.map((tab) => (
            <WorkspaceTab
              key={tab}
              active={tab === activeTab}
              tab={tab}
              onClose={() => closeTab(tab)}
              onPress={() => selectTab(tab)}
            />
          ))}
        </ScrollView>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add workspace preview tab"
          onPress={() => {
            hapticSelection();
            setAddTabSheetOpen(true);
          }}
          style={({ pressed }) => [styles.addTabButton, pressed && styles.pressed]}
        >
          <Icon name="newThread" size={17} tintColor={theme.text} />
        </Pressable>
      </View>

      <View style={styles.tabContentViewport}>
        {!activeTab ? (
          <View style={styles.contentPane}>
            <View style={styles.emptyState}>
              <ThemedText type="smallBold">No preview tabs</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {readOnly
                  ? "查看 Git、文件和 Markdown（只读）"
                  : "Add Git, Files, Markdown, Web, or SSH to this workspace preview."}
              </ThemedText>
            </View>
          </View>
        ) : (
          mountedTabs
            .filter((tab) => !readOnly || readOnlyPreviewTabs([tab]).length > 0)
            .map((tab) => (
              <Animated.View
                key={tab}
                entering={workspacePreviewTabEnterTransition}
                exiting={workspacePreviewTabExitTransition}
                layout={workspacePreviewTabLayoutTransition}
                pointerEvents={tab === activeTab ? "auto" : "none"}
                style={[styles.tabContentPage, tab !== activeTab && styles.tabContentPageInactive]}
              >
                {tab === "git" ? (
                  <GitWorkspacePreviewTab
                    readOnly={readOnly}
                    isRunning={isRunning}
                    isLoadingChanges={isLoadingChanges}
                    workspaceChanges={workspaceChanges}
                    workspaceChangesError={workspaceChangesError}
                    onCheckoutBranch={onCheckoutBranch}
                    onCommitPush={onCommitPush}
                    onCreatePullRequest={onCreatePullRequest}
                    onRefreshChanges={onRefreshChanges}
                  />
                ) : tab === "files" ? (
                  <FileWorkspacePreviewTab workspacePath={workspacePath} readOnly={readOnly} />
                ) : tab === "markdown" ? (
                  <MarkdownWorkspacePreviewTab
                    target={markdownPreviewTarget}
                    workspacePath={workspacePath}
                  />
                ) : tab === "web" ? (
                  <WebWorkspacePreviewTab
                    serverUrl={serverUrl}
                    workspacePath={workspacePath}
                    webPreviewTarget={webPreviewTarget}
                  />
                ) : (
                  <WorkspaceSshTerminalTab workspacePath={workspacePath} />
                )}
              </Animated.View>
            ))
        )}
      </View>
      <AppBottomSheet
        title="Add Tab"
        subtitle={workspaceChanges?.workspacePath ?? workspacePath ?? "Workspace"}
        onClose={() => setAddTabSheetOpen(false)}
        visible={isAddTabSheetOpen}
      >
        <View style={styles.addTabSheetContent}>
          {addableTabs.map((tab) => (
            <SheetActionRow
              key={tab}
              accessibilityLabel={`Add ${previewTabLabel(tab)} tab`}
              icon={previewTabIcon(tab)}
              onPress={() => addTab(tab)}
              subtitle={previewTabSubtitle(tab)}
              title={previewTabLabel(tab)}
            />
          ))}
          {addableTabs.length === 0 ? (
            <View
              accessible
              accessibilityLabel="All available tabs are already open."
              style={styles.addTabEmpty}
            >
              <ThemedText type="small" themeColor="textSecondary">
                All available tabs are already open.
              </ThemedText>
            </View>
          ) : null}
        </View>
      </AppBottomSheet>
    </SafeAreaView>
  );
}

function WorkspaceTab({
  active,
  tab,
  onClose,
  onPress,
}: {
  active: boolean;
  tab: WorkspacePreviewTab;
  onClose: () => void;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      accessibilityLabel={`Show ${previewTabLabel(tab)} tab`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.workspaceTab,
        active && styles.workspaceTabActive,
        pressed && styles.pressed,
      ]}
    >
      <Icon
        name={previewTabIcon(tab)}
        size={14}
        tintColor={active ? theme.text : theme.textSecondary}
      />
      <Text
        numberOfLines={1}
        style={[styles.workspaceTabText, active && styles.workspaceTabTextActive]}
      >
        {previewTabLabel(tab)}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Close ${previewTabLabel(tab)} tab`}
        hitSlop={8}
        onPress={(event) => {
          event.stopPropagation();
          onClose();
        }}
        style={({ pressed }) => [styles.workspaceTabClose, pressed && styles.pressed]}
      >
        <Icon name="x" size={13} tintColor={theme.textSecondary} />
      </Pressable>
    </Pressable>
  );
}

function availableTabs(openTabs: WorkspacePreviewTab[]) {
  return WORKSPACE_PREVIEW_TABS.filter((tab) => !openTabs.includes(tab));
}

function previewTabIcon(tab: WorkspacePreviewTab): AppIconName {
  return WORKSPACE_PREVIEW_TAB_DEFINITIONS[tab].icon;
}

function previewTabLabel(tab: WorkspacePreviewTab) {
  return WORKSPACE_PREVIEW_TAB_DEFINITIONS[tab].label;
}

function previewTabSubtitle(tab: WorkspacePreviewTab) {
  return WORKSPACE_PREVIEW_TAB_DEFINITIONS[tab].subtitle;
}

const workspacePreviewTabEnterTransition = FadeIn.duration(110);
const workspacePreviewTabExitTransition = FadeOut.duration(80);
const workspacePreviewTabLayoutTransition = LinearTransition.duration(120);

const styles = StyleSheet.create((theme) => ({
  screen: {
    backgroundColor: theme.background,
    flex: 1,
  },
  header: {
    alignItems: "center",
    flexDirection: "row",
    gap: Spacing.two,
    paddingBottom: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.one,
  },
  iconButton: {
    alignItems: "center",
    backgroundColor: theme.tintSoft,
    borderColor: theme.border,
    borderRadius: 18,
    borderWidth: 1,
    height: 36,
    justifyContent: "center",
    width: 36,
  },
  headerSpacer: {
    height: 36,
    width: 36,
  },
  titleGroup: {
    alignItems: "center",
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontSize: 17,
    lineHeight: 22,
  },
  subtitle: {
    fontSize: 10,
    lineHeight: 14,
  },
  tabStrip: {
    alignItems: "center",
    backgroundColor: theme.tintMuted,
    borderColor: theme.border,
    borderRadius: 8,
    borderWidth: 1,
    flexDirection: "row",
    gap: Spacing.one,
    marginBottom: Spacing.two,
    marginHorizontal: Spacing.three,
    minHeight: 46,
    padding: 3,
  },
  tabStripScroller: {
    flex: 1,
    minWidth: 0,
  },
  tabStripContent: {
    alignItems: "center",
    gap: Spacing.one,
    minHeight: 38,
  },
  workspaceTab: {
    alignItems: "center",
    backgroundColor: "transparent",
    borderColor: "transparent",
    borderRadius: 6,
    borderWidth: 1,
    flexDirection: "row",
    gap: Spacing.one,
    height: 38,
    maxWidth: 150,
    minWidth: 96,
    paddingLeft: Spacing.two,
    paddingRight: Spacing.one,
  },
  workspaceTabActive: {
    backgroundColor: theme.tintStrong,
    borderColor: theme.border,
  },
  workspaceTabText: {
    color: theme.textSecondary,
    flex: 1,
    fontFamily: Fonts.sansBold,
    fontSize: 13,
    lineHeight: 18,
    minWidth: 0,
  },
  workspaceTabTextActive: {
    color: theme.text,
  },
  workspaceTabClose: {
    alignItems: "center",
    borderRadius: 12,
    height: 24,
    justifyContent: "center",
    width: 24,
  },
  addTabButton: {
    alignItems: "center",
    backgroundColor: theme.tintSoft,
    borderColor: "transparent",
    borderRadius: 6,
    borderWidth: 1,
    height: 38,
    justifyContent: "center",
    width: 38,
  },
  contentPane: {
    flex: 1,
    marginHorizontal: Spacing.three,
  },
  tabContentViewport: {
    flex: 1,
    overflow: "hidden",
    position: "relative",
  },
  tabContentPage: {
    flex: 1,
  },
  tabContentPageInactive: {
    display: "none",
  },
  addTabSheetContent: {
    gap: Spacing.one,
  },
  addTabEmpty: {
    alignItems: "center",
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.four,
  },
  emptyState: {
    backgroundColor: theme.tintMuted,
    borderColor: theme.border,
    borderRadius: 8,
    borderWidth: 1,
    gap: Spacing.one,
    padding: Spacing.three,
  },
  pressed: {
    opacity: 0.7,
  },
}));
