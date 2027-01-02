import { memo } from "react";
import { useTheme } from "@/hooks/use-theme";
import { appText } from "@/lib/app-text";

/** A browser-safe static preview. Do not give document contents the Relay app's origin or execute scripts. */
export const WorkspaceFileContentView = memo(function WorkspaceFileContentView({
  base64Content,
  content,
  isImage,
  mimeType,
  viewMode,
}: {
  base64Content: string;
  content: string;
  isImage: boolean;
  mimeType: string | null;
  viewMode: "render" | "source";
}) {
  const theme = useTheme();
  if (viewMode !== "render") return null;
  if (isImage) {
    return (
      <img
        src={`data:${mimeType ?? "application/octet-stream"};base64,${base64Content}`}
        alt={appText("图片预览", "Image preview")}
        style={{ width: "100%", maxHeight: 520, objectFit: "contain" }}
      />
    );
  }
  const policy =
    "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'\">";
  return (
    <div style={{ minWidth: 0 }}>
      <iframe
        title={appText("HTML 静态预览", "Static HTML preview")}
        sandbox=""
        srcDoc={policy + content}
        style={{
          width: "100%",
          height: 420,
          border: `1px solid ${theme.border}`,
          background: theme.background,
        }}
      />
      <div style={{ color: theme.textSecondary, fontSize: 12 }}>
        {appText(
          "静态预览不运行脚本或加载外部资源。",
          "Static preview does not run scripts or load external resources.",
        )}
      </div>
    </div>
  );
});
