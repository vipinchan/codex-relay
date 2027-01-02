import { expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
vi.mock("@/hooks/use-theme", () => ({
  useTheme: () => ({ text: "#222", background: "#fff", textSecondary: "#888", border: "#ddd" }),
}));
vi.mock("@/lib/app-text", () => ({ appText: (zh: string, _en: string) => zh }));
import { WorkspaceCodeWebView } from "./WorkspaceCodeWebView.web";
it("shows exact source safely without a native WebView, and provides an explicit editor", () => {
  const value = "# proof\n<script>not executable</script>\n";
  const viewer = renderToStaticMarkup(
    <WorkspaceCodeWebView language="markdown" mode="viewer" value={value} lineNumbers />,
  );
  expect(viewer).toContain("&lt;script&gt;not executable&lt;/script&gt;");
  expect(viewer).not.toContain("<script>");
  expect(viewer).toContain("文件源码");
  const editor = renderToStaticMarkup(
    <WorkspaceCodeWebView
      language="markdown"
      mode="editor"
      value={value}
      onChangeText={() => {}}
    />,
  );
  expect(editor).toContain("<textarea");
  expect(editor).toContain("&lt;script&gt;not executable&lt;/script&gt;");
});
