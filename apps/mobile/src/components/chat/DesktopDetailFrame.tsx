import type { ReactNode } from "react";
import { useDesktopNavigation } from "./desktop-navigation-context";
import { DesktopDetailInsetProvider } from "./desktop-detail-insets";
import { BotsHome } from "@/components/bots/BotsHome";
import { WorkflowHome } from "@/components/workflow/WorkflowHome";

export function DesktopDetailFrame({
  children,
  owner,
}: {
  children: ReactNode;
  owner?: "bots" | "workflow";
}) {
  const desktop = useDesktopNavigation();
  if (!desktop) return <>{children}</>;
  const content = <DesktopDetailInsetProvider>{children}</DesktopDetailInsetProvider>;
  const tab = owner ?? (desktop.activeTab === "workflow" ? "workflow" : "bots");
  return tab === "workflow" ? (
    <WorkflowHome detailContent={content} />
  ) : (
    <BotsHome detailContent={content} />
  );
}
