import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";

type PairedRelay = { id: string; serverPublicKey?: string };

export function workflowNotificationComputer(
  fingerprint: unknown,
  computers: readonly PairedRelay[],
  activeId: string | undefined,
  allowLegacy: boolean,
): string | undefined {
  // Legacy pushes never guess which of several saved computers sent the notification.
  if (fingerprint === undefined) {
    return allowLegacy && computers.length === 1 && computers[0]?.id === activeId
      ? activeId
      : undefined;
  }
  if (typeof fingerprint !== "string" || !/^[a-f0-9]{64}$/.test(fingerprint)) return undefined;
  const matching = computers.filter(
    (computer) =>
      computer.serverPublicKey &&
      bytesToHex(sha256(utf8ToBytes(computer.serverPublicKey))) === fingerprint,
  );
  return matching.length === 1 ? matching[0]!.id : undefined;
}
