import { createContext, useContext, type ReactNode } from "react";
import { router as nativeRouter, type Href } from "expo-router";

export type DesktopPaneRoute = { pathname: string; params: Record<string, string> };
const allowed = new Set([
  "/workflow-run/[id]",
  "/workflow-run/new",
  "/workflow-template/[id]",
  "/workflow-template/new",
  "/workflow-group/new",
  "/workflow-group/template",
  "/workflow-artifact",
  "/bot-chat/[conversationId]",
  "/bot-preview/[conversationId]",
]);

export function resolveDesktopPaneRoute(href: Href | string): DesktopPaneRoute | undefined {
  const [pathname, query] = typeof href === "string" ? href.split("?", 2) : [href.pathname, ""];
  if (!allowed.has(pathname)) return undefined;
  const params: Record<string, string> = {};
  if (typeof href !== "string") {
    for (const [k, v] of Object.entries(href.params ?? {})) {
      if (typeof v === "string" || typeof v === "number") params[k] = String(v);
    }
  } else
    new URLSearchParams(query).forEach((v, k) => {
      params[k] = v;
    });
  return { pathname, params };
}

const PaneContext = createContext<typeof nativeRouter | undefined>(undefined);
export function DesktopPaneRouterProvider({
  value,
  children,
}: {
  value: typeof nativeRouter;
  children: ReactNode;
}) {
  return <PaneContext.Provider value={value}>{children}</PaneContext.Provider>;
}
/** The ordinary router is untouched outside a desktop content pane. */
export function useDesktopPaneRouter() {
  return useContext(PaneContext) ?? nativeRouter;
}
