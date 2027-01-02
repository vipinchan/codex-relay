import { Activity, type ReactNode } from "react";
import { View } from "react-native";
import type { DesktopPaneRoute } from "@/components/chat/desktop-pane-router";
import { WorkflowPaneScreen } from "./WorkflowPaneScreen";

/**
 * The desktop detail pane is a navigation stack, not a route switch.
 * Hidden Activity boundaries preserve local selections and suspend effects.
 * Popping a route restores the same parent screen (including Task/Settings/History).
 */
export function WorkflowPaneStack({
  pane,
  rootDetail,
  home,
}: {
  pane: DesktopPaneRoute[];
  rootDetail?: ReactNode;
  home: ReactNode;
}) {
  return (
    <>
      {rootDetail ? (
        <Activity key="root-detail" mode={pane.length ? "hidden" : "visible"}>
          <View style={{ flex: 1, minHeight: 0 }}>{rootDetail}</View>
        </Activity>
      ) : pane.length === 0 ? (
        home
      ) : null}
      {pane.map((route, index) => (
        <Activity
          key={index + ":" + JSON.stringify(route)}
          mode={index === pane.length - 1 ? "visible" : "hidden"}
        >
          <View style={{ flex: 1, minHeight: 0 }}>
            <WorkflowPaneScreen route={route} />
          </View>
        </Activity>
      ))}
    </>
  );
}
