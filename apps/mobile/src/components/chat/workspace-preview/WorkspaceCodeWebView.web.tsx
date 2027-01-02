import type { CSSProperties } from "react";
import { useTheme } from "@/hooks/use-theme";
import { appText } from "@/lib/app-text";
import type { WorkspaceCodeEditorMode } from "./workspace-code-editor-bridge";

/** RN WebView has no browser implementation. Keep the same viewer/editor contract on Web. */
export function WorkspaceCodeWebView({
  fill,
  language: _language,
  lineNumbers,
  mode,
  value,
  onChangeText,
}: {
  fill?: boolean;
  language: string;
  lineNumbers?: boolean;
  mode: WorkspaceCodeEditorMode;
  value: string;
  onChangeText?: (value: string) => void;
}) {
  const theme = useTheme();
  const codeStyle: CSSProperties = {
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
    fontSize: 13,
    lineHeight: "20px",
    color: theme.text,
    background: theme.background,
    margin: 0,
    padding: 12,
    whiteSpace: "pre",
    boxSizing: "border-box",
  };
  const surface: CSSProperties = {
    display: "flex",
    width: "100%",
    minWidth: 0,
    minHeight: fill ? 0 : 280,
    flex: fill ? 1 : undefined,
    overflow: "auto",
    border: `1px solid ${theme.border}`,
    borderRadius: 8,
    background: theme.background,
  };
  if (mode === "editor") {
    return (
      <textarea
        aria-label={appText("编辑文件源码", "Edit file source")}
        value={value}
        onChange={(event) => onChangeText?.(event.currentTarget.value)}
        spellCheck={false}
        wrap="off"
        style={{ ...surface, ...codeStyle, resize: "vertical", minHeight: 280 }}
      />
    );
  }
  return (
    <div style={surface} aria-label={appText("文件源码", "File source")}>
      {lineNumbers ? (
        <pre
          aria-hidden="true"
          style={{ ...codeStyle, color: theme.textSecondary, userSelect: "none" }}
        >
          {value
            .split("\n")
            .map((_, index) => index + 1)
            .join("\n")}
        </pre>
      ) : null}
      <pre style={{ ...codeStyle, flex: 1, overflowX: "auto" }}>{value}</pre>
    </div>
  );
}
