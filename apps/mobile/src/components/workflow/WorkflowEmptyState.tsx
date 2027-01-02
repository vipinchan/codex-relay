import type { ReactNode } from "react";
import { Text } from "@/components/ui/text";
import { useTheme } from "@/hooks/use-theme";

export function WorkflowEmptyState({ children }: { children: ReactNode }) {
  const theme = useTheme();
  return <Text style={{ color: theme.textSecondary, textAlign: "center" }}>{children}</Text>;
}
