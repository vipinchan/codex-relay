import type { ViewProps } from "react-native";
type Props = ViewProps & {
  uri: string;
  onLoad?: (event: { nativeEvent: { pageCount: number } }) => void;
  onError?: (event: { nativeEvent: { message: string } }) => void;
};
export function WorkflowPdfPreviewView(_props: Props) {
  return null;
}
