import { pickTemplateJson } from "./template-file-io";
import { useState } from "react";
import { TextInput, View } from "react-native";
import { BotRow, botError, botText } from "@/components/bots/bot-ui";
import { Text } from "@/components/ui/text";
import { useTheme } from "@/hooks/use-theme";
import { parsePortableTemplate } from "./workflow-portable-template";
import type { WorkflowPortableTemplate } from "codex-relay/api-schema";
export function WorkflowTemplateImport({
  kind,
  onImport,
  initiallyOpen = false,
}: {
  kind: WorkflowPortableTemplate["kind"];
  onImport: (data: WorkflowPortableTemplate) => void;
  initiallyOpen?: boolean;
}) {
  const [open, setOpen] = useState(initiallyOpen),
    [input, setInput] = useState(""),
    [error, setError] = useState("");
  const theme = useTheme();
  return (
    <View style={{ gap: 8 }}>
      <BotRow
        title={botText("导入模板 JSON", "Import template JSON")}
        onPress={() => setOpen(!open)}
      />
      {open ? (
        <View style={{ gap: 8 }}>
          <Text style={{ color: theme.textSecondary }}>
            {botText(
              "仅导入草稿配置。需核对本机 BOT、指令、脚本及门禁；不会自动发布或运行。",
              "Draft configuration only. Review local BOTs, instructions, scripts and gates; nothing is published or run.",
            )}
          </Text>
          <BotRow
            title={botText("选择 JSON 文件", "Choose JSON file")}
            onPress={() =>
              void pickTemplateJson().then(
                (text) => {
                  if (text !== undefined) {
                    setInput(text);
                    setError("");
                  }
                },
                (e) => setError(botError(e)),
              )
            }
          />
          <TextInput
            accessibilityLabel="模板 JSON"
            multiline
            value={input}
            onChangeText={setInput}
            style={{
              minHeight: 100,
              padding: 12,
              color: theme.text,
              backgroundColor: theme.backgroundElement,
            }}
          />
          {error ? <Text style={{ color: theme.danger }}>{error}</Text> : null}
          <BotRow
            title={botText("加载为新草稿", "Load into new draft")}
            disabled={!input.trim()}
            onPress={() => {
              try {
                onImport(parsePortableTemplate(input, kind));
                setInput("");
                setError("");
                setOpen(false);
              } catch (e) {
                setError(botError(e));
              }
            }}
          />
        </View>
      ) : null}
    </View>
  );
}
