import { afterEach, expect, it, vi } from "vitest";
import { Alert } from "./platform-alert.web";

afterEach(() => vi.unstubAllGlobals());

it("requires explicit confirmation for the exact action", () => {
  const start = vi.fn<() => void>();
  const cancel = vi.fn<() => void>();
  const confirm = vi
    .fn<(message: string) => boolean>()
    .mockReturnValueOnce(false)
    .mockReturnValueOnce(true);
  vi.stubGlobal("window", { confirm });
  const prompt = () =>
    Alert.alert("Start?", "Test run", [
      { text: "Back", style: "cancel", onPress: cancel },
      { text: "Start", onPress: start },
    ]);
  prompt();
  expect(start).not.toHaveBeenCalled();
  expect(cancel).toHaveBeenCalledOnce();
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining("Test run"));
  prompt();
  expect(start).toHaveBeenCalledOnce();
});

it("shows informational alerts and runs single-button confirmation", () => {
  const alert = vi.fn<(message: string) => void>();
  const acknowledged = vi.fn<() => void>();
  vi.stubGlobal("window", { alert });
  Alert.alert("Heads up", "Something happened");
  expect(alert).toHaveBeenLastCalledWith("Heads up\n\nSomething happened");
  Alert.alert("Heads up", "Acknowledge", [{ text: "OK", onPress: acknowledged }]);
  expect(alert).toHaveBeenLastCalledWith("Heads up\n\nAcknowledge\n\nOK");
  expect(acknowledged).toHaveBeenCalledOnce();
});

it("rejects ambiguous multi-action alerts instead of silently choosing", () => {
  vi.stubGlobal("window", { confirm: vi.fn<() => boolean>() });
  expect(() =>
    Alert.alert("Choose", "Ambiguous", [
      { text: "One", onPress: vi.fn<() => void>() },
      { text: "Two", onPress: vi.fn<() => void>() },
    ]),
  ).toThrow("Expected a single confirm action");
});
