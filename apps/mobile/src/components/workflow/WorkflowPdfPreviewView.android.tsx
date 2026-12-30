import { requireNativeViewManager } from "expo-modules-core";
import { useEffect, useState } from "react";
import { Pressable, View, type ViewProps } from "react-native";
import { Text } from "@/components/ui/text";
import { Icon } from "@/components/ui/icon";
import { botText } from "@/components/bots/bot-ui";
import { useTheme } from "@/hooks/use-theme";
type Props = ViewProps & {
  uri: string;
  onLoad?: (event: { nativeEvent: { pageCount: number } }) => void;
  onError?: (event: { nativeEvent: { message: string } }) => void;
};
const NativePdfView = requireNativeViewManager<Props & { pageIndex: number }>("WorkflowPdfPreview");
export function WorkflowPdfPreviewView({ uri, onLoad, onError, style, ...rest }: Props) {
  const [page, setPage] = useState(0),
    [count, setCount] = useState<number>();
  const theme = useTheme();
  useEffect(() => {
    setPage(0);
    setCount(undefined);
  }, [uri]);
  return (
    <View style={style}>
      <NativePdfView
        {...rest}
        key={uri}
        uri={uri}
        pageIndex={page}
        style={{ flex: 1 }}
        onLoad={(event) => {
          setCount(event.nativeEvent.pageCount);
          onLoad?.(event);
        }}
        onError={onError}
      />
      {count !== undefined && count > 1 ? (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            padding: 8,
            borderTopWidth: 1,
            borderTopColor: theme.borderSubtle,
          }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={botText("上一页", "Previous page")}
            disabled={page === 0}
            onPress={() => setPage((p) => Math.max(0, p - 1))}
            style={{ opacity: page === 0 ? 0.35 : 1, padding: 8 }}
          >
            <Icon name="back" size={20} tintColor={theme.accent} />
          </Pressable>
          <Text style={{ fontSize: 13, color: theme.textSecondary }}>
            {page + 1} / {count}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={botText("下一页", "Next page")}
            disabled={page >= count - 1}
            onPress={() => setPage((p) => Math.min(count - 1, p + 1))}
            style={{ opacity: page >= count - 1 ? 0.35 : 1, padding: 8 }}
          >
            <Icon name="forward" size={20} tintColor={theme.accent} />
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}
