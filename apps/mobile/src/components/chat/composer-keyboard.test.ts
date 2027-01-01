import { expect, it } from "vitest";
import { shouldSendFromComposerKey } from "./composer-keyboard";
it("only the native Mac submit event sends, when the normal send action is enabled", () => {
  expect(shouldSendFromComposerKey("RelaySubmit", true, true)).toBe(true);
  expect(shouldSendFromComposerKey("RelaySubmit", true, false)).toBe(false);
  expect(shouldSendFromComposerKey("RelaySubmit", false, true)).toBe(false);
  expect(shouldSendFromComposerKey("Enter", true, true)).toBe(false);
  expect(shouldSendFromComposerKey("Shift+Enter", true, true)).toBe(false);
});
