import { describe, expect, it } from "vitest";
import { createWorkspaceCodeHighlighter, supportedLanguages } from "./highlighter";

describe("offline workspace code highlighter", () => {
  it("loads every existing supported language with both themes", async () => {
    const highlighter = await createWorkspaceCodeHighlighter();
    try {
      expect(supportedLanguages).toHaveLength(21);
      for (const lang of supportedLanguages) {
        expect(highlighter.getLoadedLanguages()).toContain(lang);
        for (const theme of ["github-light-default", "github-dark-default"]) {
          expect(highlighter.codeToTokens("sample", { lang, theme }).tokens.length).toBeGreaterThan(
            0,
          );
        }
      }
    } finally {
      highlighter.dispose();
    }
  });
});
