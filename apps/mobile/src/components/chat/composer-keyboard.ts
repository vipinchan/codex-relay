/** Native Catalyst emits a separate event, after consuming physical Return. */
export function shouldSendFromComposerKey(key: string, isMac: boolean, canSend: boolean) {
  return isMac && canSend && key === "RelaySubmit";
}
