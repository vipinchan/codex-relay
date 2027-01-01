import { describe, expect, it } from "vitest";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import { workflowNotificationComputer } from "./workflow-notification-routing";

const a = { id: "a", serverPublicKey: "test-relay-key-a" };
const b = { id: "b", serverPublicKey: "test-relay-key-b" };
const fingerprint = (key: string) => bytesToHex(sha256(utf8ToBytes(key)));

describe("workflow notification routing", () => {
  it("resolves a known paired Relay, independent of which computer is active", () => {
    expect(workflowNotificationComputer(fingerprint(b.serverPublicKey), [a, b], "a", false)).toBe(
      "b",
    );
    expect(workflowNotificationComputer(fingerprint(a.serverPublicKey), [a, b], "a", false)).toBe(
      "a",
    );
  });
  it("rejects malformed, unpaired, and ambiguous fingerprints without a legacy fallback", () => {
    expect(workflowNotificationComputer("malformed", [a], "a", true)).toBeUndefined();
    expect(
      workflowNotificationComputer(fingerprint(b.serverPublicKey), [a], "a", true),
    ).toBeUndefined();
    expect(
      workflowNotificationComputer(
        fingerprint(a.serverPublicKey),
        [a, { ...a, id: "other" }],
        "a",
        false,
      ),
    ).toBeUndefined();
  });
  it("keeps old single-computer notifications and does not route ambiguous legacy pushes", () => {
    expect(workflowNotificationComputer(undefined, [a], "a", true)).toBe("a");
    expect(workflowNotificationComputer(undefined, [a, b], "a", false)).toBeUndefined();
    expect(workflowNotificationComputer(undefined, [a], "a", false)).toBeUndefined();
  });
});
