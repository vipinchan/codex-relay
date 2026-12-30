import type { MessageFileRequest } from "codex-relay/api-schema";
import { CodexRelayApiError, createMessageFileDownload } from "./codex-relay-api";
import { onConnectionInvalidated } from "./connection-context";
import { MessageFileTransferError, transferMessageFile } from "./message-file-transfer";

type DownloadState =
  | { status: "preparing" }
  | { status: "downloading" | "verifying"; size: number; written: number }
  | { status: "ready"; size: number; blob: Blob; name: string }
  | { status: "error"; code?: string; savedBytes?: number };
const states = new Map<string, DownloadState>();
const listeners = new Set<() => void>();
let active: { key: string; controller: AbortController } | undefined;
export function subscribeMessageFiles(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export function messageFileKey(request: MessageFileRequest) {
  return JSON.stringify([request.source, request.conversationId, request.messageId, request.path]);
}
export function getMessageFileState(key: string) {
  return states.get(key);
}
export function getActiveMessageFile() {
  return active?.key;
}
function publish() {
  for (const listener of listeners) listener();
}
function setState(key: string, state?: DownloadState) {
  if (state) states.set(key, state);
  else states.delete(key);
  publish();
}
onConnectionInvalidated(() => {
  active?.controller.abort();
  states.clear();
  publish();
});
export function cancelMessageFile(key: string) {
  if (active?.key === key) active.controller.abort();
}
export async function downloadMessageFile(request: MessageFileRequest) {
  if (active) return;
  const key = messageFileKey(request),
    job = { key, controller: new AbortController() };
  active = job;
  setState(key, { status: "preparing" });
  let download: ReturnType<typeof createMessageFileDownload> | undefined;
  try {
    download = createMessageFileDownload(job.controller.signal);
    const metadata = await download.prepare(request);
    const chunks: ArrayBuffer[] = [];
    await transferMessageFile(metadata, {
      read: download.read,
      write: (bytes) => {
        chunks.push(Uint8Array.from(bytes).buffer);
      },
      progress: (written) => setState(key, { status: "downloading", size: metadata.size, written }),
      verifying: () =>
        setState(key, { status: "verifying", size: metadata.size, written: metadata.size }),
      assertActive: download.assertActive,
    });
    download.assertActive();
    // Use the same chunk/hash checker; only the local save mechanism differs by platform.
    const blob = new Blob(chunks, { type: "application/octet-stream" });
    if (blob.size !== metadata.size) throw new MessageFileTransferError("download_integrity");
    for (const [id, state] of states) if (state.status === "ready" && id !== key) states.delete(id);
    setState(key, { status: "ready", blob, size: metadata.size, name: metadata.name });
  } catch (error) {
    if (active === job)
      setState(
        key,
        job.controller.signal.aborted
          ? undefined
          : {
              status: "error",
              code:
                error instanceof CodexRelayApiError || error instanceof MessageFileTransferError
                  ? error.code
                  : "download_storage",
            },
      );
  } finally {
    download?.close();
    if (active === job) {
      active = undefined;
      publish();
    }
  }
}
export async function shareMessageFile(key: string) {
  const state = states.get(key);
  if (state?.status !== "ready") return;
  const url = URL.createObjectURL(state.blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = state.name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
