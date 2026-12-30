import { requireNativeViewManager } from "expo-modules-core";
import type { ViewProps } from "react-native";
type Props = ViewProps & {
  uri: string;
  onLoad?: (event: { nativeEvent: { pageCount: number } }) => void;
  onError?: (event: { nativeEvent: { message: string } }) => void;
};
export const WorkflowPdfPreviewView = requireNativeViewManager<Props>("WorkflowPdfPreview");
