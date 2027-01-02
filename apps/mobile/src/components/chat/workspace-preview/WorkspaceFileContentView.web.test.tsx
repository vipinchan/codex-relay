import { expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
vi.mock("@/hooks/use-theme", () => ({
  useTheme: () => ({ text: "#222", background: "#fff", textSecondary: "#888", border: "#ddd" }),
}));
vi.mock("@/lib/app-text", () => ({ appText: (zh: string, _en: string) => zh }));
import { WorkspaceFileContentView } from "./WorkspaceFileContentView.web";
it("renders static HTML in an isolated iframe without granting scripts or same-origin access", () => {
  const result = renderToStaticMarkup(
    <WorkspaceFileContentView
      base64Content=""
      content="<h1>proof</h1><script>alert(1)</script>"
      isImage={false}
      mimeType={null}
      viewMode="render"
    />,
  );
  expect(result).toContain('sandbox=""');
  expect(result).toContain("default-src &#x27;none&#x27;");
  expect(result).not.toContain("allow-scripts");
  expect(result).not.toContain("allow-same-origin");
});
