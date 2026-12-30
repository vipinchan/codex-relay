import { expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  pick: vi.fn(),
  create: vi.fn(),
  write: vi.fn(),
  share: vi.fn(),
  remove: vi.fn(),
  available: vi.fn(),
}));
vi.mock("expo-file-system", () => ({
  Paths: { cache: "cache" },
  Directory: class {
    exists = true;
    create = mocks.create;
    delete = mocks.remove;
  },
  File: class {
    static pickFileAsync = mocks.pick;
    uri = "file://selected/workflow-template.json";
    create = mocks.create;
    write = mocks.write;
  },
}));
vi.mock("expo-sharing", () => ({ isAvailableAsync: mocks.available, shareAsync: mocks.share }));
import { pickTemplateJson, exportTemplateJson } from "./template-file-io";
it("only reads a selected bounded JSON file and does not read a cancelled or oversized selection", async () => {
  const read = vi.fn().mockResolvedValue('{"format":"relay-workflow-template-v1"}');
  mocks.pick
    .mockResolvedValueOnce({ canceled: true })
    .mockResolvedValueOnce({ canceled: false, result: { size: 1000001, text: read } })
    .mockResolvedValueOnce({ canceled: false, result: { size: 44, text: read } });
  expect(await pickTemplateJson()).toBeUndefined();
  await expect(pickTemplateJson()).rejects.toThrow("1 MB");
  expect(read).not.toHaveBeenCalled();
  expect(await pickTemplateJson()).toBe('{"format":"relay-workflow-template-v1"}');
  expect(read).toHaveBeenCalledTimes(1);
});
it("writes exactly the selected configuration to a temporary file and invokes the native save/share chooser", async () => {
  mocks.available.mockResolvedValue(true);
  mocks.share.mockResolvedValue(undefined);
  await exportTemplateJson('{"draft":true}');
  expect(mocks.write).toHaveBeenCalledWith('{"draft":true}');
  expect(mocks.share).toHaveBeenCalledWith("file://selected/workflow-template.json", {
    mimeType: "application/json",
  });
  expect(mocks.remove).toHaveBeenCalledTimes(1);
});
