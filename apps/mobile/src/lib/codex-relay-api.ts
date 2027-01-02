function assertNotAborted(signal?: AbortSignal) {
  if (signal?.aborted) {
    if (typeof signal.throwIfAborted === "function") {
      signal.throwIfAborted();
    }
    throw new Error("This operation was aborted");
  }
}

import "react-native-get-random-values";

import {
  createComputerId,
  getActiveComputer,
  getComputerToken,
  removeComputer,
  savePairedComputer,
  rememberComputerAddress,
} from "./computer-profiles";
import {
  captureConnection,
  invalidateConnection,
  onConnectionInvalidated,
  ConnectionChangedError,
} from "./connection-context";
import { connectComputerAddress } from "./computer-addresses";

import { errorMessage } from "./api-error-message";
import { firstReachablePairingUrl } from "./pairing-reachability";

import {
  WorkflowLightTemplateCreateSchema,
  WorkflowPublishedVersionsResponseSchema,
  WorkflowBotTemplateReferencesSchema,
  WorkflowVersionInstancesResponseSchema,
  WorkflowLightTemplateEditSchema,
  WorkflowLightPublishSchema,
  WorkflowLightRunCreateSchema,
  WorkflowLightDraftCancelSchema,
  WorkflowLightDecisionSchema,
  WorkflowSupplementSchema,
  WorkflowCollaborationSubmitSchema,
  WorkflowCollaborationMaterialSchema,
  WorkflowSupplementResponseSchema,
  WorkflowLightTemplatesResponseSchema,
  WorkflowLightTemplateResponseSchema,
  WorkflowLightRunsResponseSchema,
  WorkflowLightRunResponseSchema,
  WorkflowStorageSummaryResponseSchema,
  WorkflowLightAttemptsResponseSchema,
  WorkflowArtifactPreviewSchema,
  WorkflowManualSubmitSchema,
  WorkflowRevisionPreviewSchema,
  WorkflowRevisionApplySchema,
  WorkflowRunMetadataSchema,
  WorkflowRunEventsResponseSchema,
  WorkflowRunArchiveSchema,
  WorkflowPreflightRequestSchema,
  WorkflowPreflightResponseSchema,
  type WorkflowPreflightRequest,
  type WorkflowManualUpload,
  WorkflowGroupTemplateCreateSchema,
  WorkflowGroupTemplateEditSchema,
  WorkflowGroupTemplateResponseSchema,
  WorkflowGroupTemplatesResponseSchema,
  type WorkflowGroupTemplateCreate,
  type WorkflowGroupTemplateEdit,
  type WorkflowLightTemplateCreate,
  type WorkflowLightTemplateEdit,
  type WorkflowLightRunCreate,
  type WorkflowLightDecision,
  EncryptedPayloadSchema,
  ArchiveThreadResponseSchema,
  BotConversationResponseSchema,
  BotSessionBindingsResponseSchema,
  BotConversationRuntimeResponseSchema,
  BotDefinitionResponseSchema,
  BotMemoryResponseSchema,
  BotResponseSchema,
  CreateBotConversationRequestSchema,
  CreateBotMemoryRequestSchema,
  CreateBotRequestSchema,
  CheckoutWorkspaceBranchRequestSchema,
  CommitPushWorkspaceRequestSchema,
  CreateThreadResponseSchema,
  InterruptThreadRunResponseSchema,
  ImageAttachmentUploadResponseSchema,
  ListModelsResponseSchema,
  ListBotConversationsResponseSchema,
  ListBotMemoriesResponseSchema,
  ListBotMessagesResponseSchema,
  ListBotsResponseSchema,
  ListBotPluginsResponseSchema,
  ListQueuedThreadInputsResponseSchema,
  ListSkillsResponseSchema,
  ListThreadsResponseSchema,
  ListWorkspaceFilesResponseSchema,
  MessageFileChunkRequestSchema,
  MessageFileChunkResponseSchema,
  MessageFileResponseSchema,
  type MessageFileRequest,
  ListWorkspaceDirectoriesResponseSchema,
  PairResponseSchema,
  PushNotificationSettingsResponseSchema,
  QueuedThreadInputActionResponseSchema,
  RateLimitsResponseSchema,
  SearchBotHistoryResponseSchema,
  SendBotMessageResponseSchema,
  RegenerateThreadTitleRequestSchema,
  RegenerateThreadTitleResponseSchema,
  RenameThreadRequestSchema,
  RenameThreadResponseSchema,
  ResolveApprovalResponseSchema,
  RewindThreadRequestSchema,
  RuntimePreferencesResponseSchema,
  ResetBotConversationContextResponseSchema,
  RunThreadResponseSchema,
  StatusResponseSchema,
  SubmitThreadInputResponseSchema,
  ThreadContextWindowResponseSchema,
  ThreadDetailResponseSchema,
  ThreadGoalResponseSchema,
  ThreadMessageDetailResponseSchema,
  RegisterPushNotificationRequestSchema,
  UpdateThreadGoalRequestSchema,
  UpdateBotConversationRequestSchema,
  UpdateBotConversationPreferencesRequestSchema,
  UpdateBotDefinitionRequestSchema,
  UpdateBotMemoryRequestSchema,
  UpdateBotRequestSchema,
  UpdateWorkspaceFileContentRequestSchema,
  UpdateRuntimePreferencesRequestSchema,
  VersionResponseSchema,
  WorkspaceFileContentResponseSchema,
  WorkspaceChangesResponseSchema,
  WorkspaceGitActionResponseSchema,
  WorkspaceTailscaleServeRequestSchema,
  WorkspaceTailscaleServeResponseSchema,
  WorkspaceTerminalOutputResponseSchema,
  WorkspaceTerminalSessionResponseSchema,
  apiPaths,
  type ArchiveThreadResponse,
  type Bot,
  type BotConversation,
  type BotMemory,
  type BotMessage,
  type PromptAttachment,
  type PromptSkill,
  type CheckoutWorkspaceBranchRequest,
  type CommitPushWorkspaceRequest,
  type CreateThreadRequest,
  type CreateThreadResponse,
  type ImageAttachmentUploadResponse,
  type ListModelsResponse,
  type ListQueuedThreadInputsResponse,
  type ListSkillsResponse,
  type ListThreadsResponse,
  type ListWorkspaceFilesResponse,
  type ListWorkspaceDirectoriesResponse,
  type PushNotificationSettingsResponse,
  type QueuedThreadInputActionResponse,
  type RateLimitsResponse,
  type RegenerateThreadTitleResponse,
  type RenameThreadRequest,
  type RenameThreadResponse,
  type ResolveApprovalRequest,
  type ResolveApprovalResponse,
  type RewindThreadRequest,
  type RuntimePreferencesResponse,
  type RegisterPushNotificationRequest,
  type RunThreadRequest,
  type RunThreadResponse,
  type StatusResponse,
  type StreamThreadRunRequest,
  type StreamThreadRunEvent,
  type SubmitThreadInputResponse,
  type ThreadContextWindowResponse,
  type ThreadDetailResponse,
  type ThreadGoalResponse,
  type ThreadMessageDetailField,
  type ThreadMessageDetailResponse,
  type UpdateThreadGoalRequest,
  type UpdateWorkspaceFileContentRequest,
  type UpdateRuntimePreferencesRequest,
  type VersionResponse,
  type WorkspaceFileContentResponse,
  type WorkspaceChangesResponse,
  type WorkspaceGitActionResponse,
  type WorkspaceSelectionRequest,
  type WorkspaceTailscaleServeRequest,
  type WorkspaceTailscaleServeResponse,
  type WorkspaceTerminalOutputResponse,
  type WorkspaceTerminalSessionResponse,
} from "codex-relay/api-schema";

import { Platform } from "react-native";
import { dfetch, dfetchStream, nitroFetch } from "./relay-fetch-adapter";
import EventSource from "react-native-sse";
import {
  attachApprovalCode,
  clearSecureSession,
  completeSecurePairing,
  createSecurePairingAttempt,
  decryptResponsePayload,
  encryptRequestPayload,
} from "./secure-transport";
import { startPairingTrialIfNeeded } from "./pairing-trial";
import {
  createThreadRunSseDispatcher,
  parseThreadRunStreamPayload,
  threadRunStreamEventTypes,
} from "./thread-run-stream";
import { requestWithNetworkTimeout, withTimeout } from "./network-timeout";
import {
  codexRelayStorage as storage,
  dedupeServerUrls,
  fallbackCodexRelayServerUrl,
  getCodexRelayServerUrl,
  getCodexRelayServerUrlCandidates,
  isCarrierGradePrivateIPv4Host,
  isLocalIPv6Host,
  isPrivateIPv4Host,
  normalizeServerUrl,
  setCodexRelayServerUrl,
  type CodexRelayServerUrlCandidate,
} from "./codex-relay-server-url-storage";

const skillsPath = "/v1/skills";
const skillsRequestTimeoutMs = 8000;
const clientSessionIdStorageKey = "codex-relay.client-session-id";
const legacyClientTokenExpiresAtStorageKey = "codex-relay.client-token-expires-at";
const pairingConnectTimeoutMs = 2500;
const streamRequestTimeoutMs = 10 * 60 * 1000;
const terminalStreamRequestTimeoutMs = 24 * 60 * 60 * 1000;

type NetworkRequestInit = RequestInit & {
  timeoutMs?: number;
};

type PairingQrPayload = {
  serverPublicKey: string;
  serverUrl: string;
  serverUrls: string[];
};

export {
  fallbackCodexRelayServerUrl,
  getCodexRelayServerUrl,
  getCodexRelayServerUrlCandidates,
  normalizeServerUrl,
  setCodexRelayServerUrl,
};
export type { CodexRelayServerUrlCandidate };

export class CodexRelayApiError extends Error {
  code: string | undefined;
  status: number;

  constructor(message: string, status: number, code: string | undefined) {
    super(message);
    this.name = "CodexRelayApiError";
    this.status = status;
    this.code = code;
  }
}

class PairingCandidateConnectionError extends Error {
  serverUrl: string;

  constructor(serverUrl: string, cause: unknown) {
    super(`Could not reach ${serverUrl}: ${errorMessage(cause, "network error")}`);
    this.name = "PairingCandidateConnectionError";
    this.serverUrl = serverUrl;
  }
}

class PairingQrPayloadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PairingQrPayloadError";
  }
}

export function isPairingQrPayloadError(error: unknown) {
  return error instanceof PairingQrPayloadError;
}

export function pairingLinkMatchesActiveComputer(payload: string) {
  try {
    return getActiveComputer()?.serverPublicKey === parsePairingQrPayload(payload).serverPublicKey;
  } catch {
    return false;
  }
}

export function resolveCodexRelayUrl(url: string) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(url)) {
    return url;
  }
  return `${getCodexRelayServerUrl()}${url.startsWith("/") ? "" : "/"}${url}`;
}

export function resolveCodexRelayImageUrl(url: string) {
  return resolveCodexRelayUrl(url);
}

export function codexRelayImageRequestHeaders() {
  const headers: Record<string, string> = {
    accept: "image/*",
    "x-codex-relay-client-session-id": getClientSessionId(),
  };
  const clientToken = getComputerToken();
  if (clientToken) {
    headers.authorization = `Bearer ${clientToken}`;
  }
  return headers;
}

export function signOutCodexRelaySession() {
  const active = getActiveComputer();
  if (active) removeComputer(active.id);
}

export function hasCodexRelaySession() {
  return Boolean(getComputerToken());
}

export async function pairWithQrPayload(
  payload: unknown,
  handlers?: {
    onApprovalCode?: (approvalCode: string, serverUrl: string) => void;
    signal?: AbortSignal;
    replaceComputerId?: string;
  },
) {
  assertNotAborted(handlers?.signal);
  const pairingContext = captureConnection();
  const pairingPayload = parsePairingQrPayload(payload);
  const connectionErrors: PairingCandidateConnectionError[] = [];

  const reachableUrl = await firstReachablePairingUrl(
    pairingPayload.serverUrls,
    async (serverUrl) => {
      const response = await fetchWithNetworkContext(`${serverUrl}${apiPaths.version}`, {
        timeoutMs: pairingConnectTimeoutMs,
        signal: handlers?.signal,
      });
      if (!response.ok || !VersionResponseSchema.safeParse(await response.json()).success) {
        throw new Error(`No Codex Relay found at ${serverUrl}.`);
      }
    },
  ).catch(() => {
    throw new Error(
      "Could not reach your computer. Check that the relay is running and both devices are on the same LAN or connected to Tailscale.",
    );
  });
  const serverUrls = [
    reachableUrl,
    ...pairingPayload.serverUrls.filter((url) => url !== reachableUrl),
  ];
  for (const serverUrl of serverUrls) {
    try {
      const paired = await pairWithApproval(serverUrl, pairingPayload.serverPublicKey, {
        ...handlers,
        serverUrls: pairingPayload.serverUrls,
        pairingContext,
      });
      return {
        ...pairingPayload,
        serverUrl: paired.serverUrl,
      };
    } catch (error) {
      if (!(error instanceof PairingCandidateConnectionError)) {
        throw error;
      }
      connectionErrors.push(error);
    }
  }

  throw new Error(pairingCandidateFailureMessage(connectionErrors));
}

async function pairWithApproval(
  serverUrl: string,
  serverPublicKey: string,
  handlers: {
    onApprovalCode?: (approvalCode: string, serverUrl: string) => void;
    signal?: AbortSignal;
    replaceComputerId?: string;
    serverUrls: string[];
    pairingContext: ReturnType<typeof captureConnection>;
  },
) {
  assertNotAborted(handlers.signal);
  handlers.pairingContext.assertCurrent();
  const normalizedServerUrl = normalizeServerUrl(serverUrl);
  const securePairing = createSecurePairingAttempt({
    serverPublicKey,
    serverUrl: normalizedServerUrl,
  });

  const pairUrl = `${normalizedServerUrl}${apiPaths.pair}`;
  const response = await fetchWithNetworkContext(pairUrl, {
    method: "POST",
    signal: handlers.signal,
    timeoutMs: pairingConnectTimeoutMs,
    headers: {
      accept: "application/json",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      clientSessionId: getClientSessionId(),
      clientName: "Codex Relay mobile",
      secure: {
        clientEphemeralPublicKey: securePairing.clientEphemeralPublicKey,
        clientNonce: securePairing.clientNonce,
        protocolVersion: 1,
      },
    }),
  }).catch((error) => {
    throw new PairingCandidateConnectionError(normalizedServerUrl, error);
  });
  const responsePayload = await response.json().catch(() => undefined);

  if (!response.ok) {
    throw new Error(
      errorMessage(responsePayload, `Codex Relay server returned ${response.status}`),
    );
  }

  const parsed = PairResponseSchema.parse(responsePayload);
  if (!parsed.approvalCode) {
    throw new Error("Pairing response did not include an approval code.");
  }

  attachApprovalCode(securePairing, parsed.approvalCode);
  handlers?.onApprovalCode?.(parsed.approvalCode, normalizedServerUrl);
  const approved = await waitForPairingApproval(
    normalizedServerUrl,
    parsed.approvalCode,
    handlers.signal,
  );
  assertNotAborted(handlers.signal);
  handlers.pairingContext.assertCurrent();
  const credentialId = createComputerId();
  const session = completeSecurePairing(securePairing, approved, credentialId);
  try {
    savePairedComputer({
      serverPublicKey,
      clientToken: session.clientToken,
      credentialId,
      serverUrl: normalizedServerUrl,
      serverUrls: handlers.serverUrls,
      replaceComputerId: handlers.replaceComputerId,
    });
  } catch (error) {
    clearSecureSession(credentialId);
    throw error;
  }
  await startPairingTrialIfNeeded();
  return { approvalCode: parsed.approvalCode, serverUrl: normalizedServerUrl };
}

async function waitForPairingApproval(
  serverUrl: string,
  approvalCode: string,
  signal?: AbortSignal,
) {
  const deadline = Date.now() + 5 * 60 * 1000;
  while (Date.now() < deadline) {
    assertNotAborted(signal);
    const response = await fetchWithNetworkContext(
      `${serverUrl}${apiPaths.pairApproval(approvalCode)}`,
      {
        signal,
        headers: {
          accept: "application/json",
        },
      },
    );
    const responsePayload = await response.json().catch(() => undefined);
    if (response.status === 202) {
      await sleep(1000);
      continue;
    }
    if (!response.ok) {
      throw new Error(
        errorMessage(responsePayload, `Codex Relay server returned ${response.status}`),
      );
    }
    return PairResponseSchema.parse(responsePayload);
  }

  throw new Error("Pairing approval timed out.");
}

async function fetchWithNetworkContext(url: string, init?: NetworkRequestInit) {
  if (isLocalhostUrl(url)) {
    try {
      return await requestWithNetworkTimeout(fetch(url, init), init?.timeoutMs);
    } catch (error) {
      throw new Error(
        `Network request failed via fetch for ${url}: ${errorMessage(error, "network error")}`,
      );
    }
  }

  const useDirectFetch = shouldUseDirectFetch(url, init);
  const transport = useDirectFetch ? "dfetch" : "nitroFetch";
  try {
    if (useDirectFetch) {
      return await requestWithNetworkTimeout(dfetch(url, init), init?.timeoutMs);
    }
    return await requestWithNetworkTimeout(nitroFetch(url, init), init?.timeoutMs);
  } catch (error) {
    throw new Error(
      `Network request failed via ${transport} for ${url}: ${errorMessage(error, "network error")}`,
    );
  }
}

function shouldUseDirectFetch(url: string, init?: NetworkRequestInit) {
  if (Platform.OS !== "ios") {
    return false;
  }
  if (!isDirectFetchSupportedBody(init?.body)) {
    return false;
  }

  try {
    const host = new URL(url).hostname.toLowerCase();
    return (
      host.endsWith(".local") ||
      host.endsWith(".ts.net") ||
      host.endsWith(".beta.tailscale.net") ||
      isPrivateIPv4Host(host) ||
      isCarrierGradePrivateIPv4Host(host) ||
      isLocalIPv6Host(host)
    );
  } catch {
    return false;
  }
}

function isDirectFetchSupportedBody(body: NetworkRequestInit["body"] | undefined) {
  if (body == null || typeof body === "string") {
    return true;
  }
  if (typeof FormData !== "undefined" && body instanceof FormData) {
    return true;
  }
  if (typeof URLSearchParams !== "undefined" && body instanceof URLSearchParams) {
    return true;
  }
  if (typeof Blob !== "undefined" && body instanceof Blob) {
    return true;
  }
  if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) {
    return true;
  }
  return false;
}

function isLocalhostUrl(url: string) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host === "localhost" || host === "127.0.0.1" || host === "::1";
  } catch {
    return false;
  }
}

export async function refreshSession() {
  storage.remove(legacyClientTokenExpiresAtStorageKey);
  return hasCodexRelaySession();
}

function parsePairingQrPayload(payload: unknown): PairingQrPayload {
  if (typeof payload !== "string" || !payload.trim()) {
    throw new PairingQrPayloadError(`Pairing QR payload was empty (${String(payload)}).`);
  }

  let parsed: URL;
  try {
    parsed = new URL(payload.trim());
  } catch {
    throw new PairingQrPayloadError("Scan the pairing QR from the Codex Relay server.");
  }
  if (parsed.protocol !== "codex-relay:" || parsed.hostname !== "pair") {
    throw new PairingQrPayloadError("Scan the pairing QR from the Codex Relay server.");
  }

  const serverUrl = parsed.searchParams.get("serverUrl");
  const serverPublicKey = parsed.searchParams.get("serverPublicKey")?.trim();
  if (!serverUrl || !serverPublicKey) {
    throw new PairingQrPayloadError("Pairing QR code is missing connection details.");
  }

  let normalizedServerUrl: string;
  try {
    normalizedServerUrl = normalizeServerUrl(serverUrl);
  } catch {
    throw new PairingQrPayloadError("Pairing QR code has an invalid server URL.");
  }

  return {
    serverPublicKey,
    serverUrl: normalizedServerUrl,
    serverUrls: parsePairingServerUrls(parsed, normalizedServerUrl),
  };
}

function parsePairingServerUrls(parsed: URL, fallbackServerUrl: string) {
  const urls = [
    fallbackServerUrl,
    ...parseCompactPairingHosts(parsed.searchParams.get("h"), fallbackServerUrl),
    ...parseCompactPairingHosts(parsed.searchParams.get("serverHosts"), fallbackServerUrl),
    ...parsePairingServerUrlsParam(parsed.searchParams.get("serverUrls")),
  ];
  return dedupeServerUrls(urls);
}

function parseCompactPairingHosts(value: string | null, fallbackServerUrl: string) {
  if (!value) {
    return [];
  }

  try {
    const fallback = new URL(fallbackServerUrl);
    const port = fallback.port ? `:${fallback.port}` : "";
    return value
      .split(",")
      .map((host) => host.trim())
      .filter(Boolean)
      .map((host) => `${fallback.protocol}//${host}${port}`);
  } catch {
    return [];
  }
}

function parsePairingServerUrlsParam(value: string | null) {
  if (!value) {
    return [];
  }

  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed)
      ? parsed.filter((url): url is string => typeof url === "string")
      : [];
  } catch {
    return [];
  }
}

function pairingCandidateFailureMessage(errors: PairingCandidateConnectionError[]) {
  const attemptedUrls = errors.map((error) => error.serverUrl).join(", ");
  return attemptedUrls
    ? `Could not reach any server URL from the pairing QR. Tried: ${attemptedUrls}. Make sure this device is on the same network or Tailscale is connected.`
    : "Could not reach the server URL from the pairing QR.";
}

export async function getStatus(): Promise<StatusResponse> {
  return request(apiPaths.status, undefined, StatusResponseSchema.parse);
}

export async function getVersion(): Promise<VersionResponse> {
  return request(apiPaths.version, undefined, VersionResponseSchema.parse);
}

export type BotDraft = Pick<Bot, "name" | "color" | "instructions"> &
  Partial<
    Pick<
      Bot,
      | "model"
      | "reasoningEffort"
      | "serviceTier"
      | "runtimeMode"
      | "preferredSkills"
      | "preferredPlugins"
    >
  >;

const workflowPath = "/v1/workflow";
export async function listWorkflowGroupTemplates() {
  return (
    await request(
      workflowPath + "/group-templates",
      undefined,
      WorkflowGroupTemplatesResponseSchema.parse,
    )
  ).templates;
}
export async function getWorkflowGroupTemplate(id: string) {
  return (
    await request(
      workflowPath + "/group-templates/" + encodeURIComponent(id),
      undefined,
      WorkflowGroupTemplateResponseSchema.parse,
    )
  ).template;
}
export async function createWorkflowGroupTemplate(input: WorkflowGroupTemplateCreate) {
  return (
    await request(
      workflowPath + "/group-templates",
      {
        method: "POST",
        body: encryptRequestPayload(WorkflowGroupTemplateCreateSchema.parse(input)),
      },
      WorkflowGroupTemplateResponseSchema.parse,
    )
  ).template;
}
export async function editWorkflowGroupTemplate(id: string, input: WorkflowGroupTemplateEdit) {
  return (
    await request(
      workflowPath + "/group-templates/" + encodeURIComponent(id) + "/draft",
      { method: "PUT", body: encryptRequestPayload(WorkflowGroupTemplateEditSchema.parse(input)) },
      WorkflowGroupTemplateResponseSchema.parse,
    )
  ).template;
}
export async function publishWorkflowGroupTemplate(id: string, expectedRevision: number) {
  return (
    await request(
      workflowPath + "/group-templates/" + encodeURIComponent(id) + "/publish",
      {
        method: "POST",
        body: encryptRequestPayload(WorkflowLightPublishSchema.parse({ expectedRevision })),
      },
      WorkflowGroupTemplateResponseSchema.parse,
    )
  ).template;
}
export async function archiveWorkflowGroupTemplate(id: string, expectedRevision: number) {
  return (
    await request(
      workflowPath + "/group-templates/" + encodeURIComponent(id) + "/archive",
      {
        method: "POST",
        body: encryptRequestPayload(WorkflowLightPublishSchema.parse({ expectedRevision })),
      },
      WorkflowGroupTemplateResponseSchema.parse,
    )
  ).template;
}
export async function createWorkflowGroupInstance(input: WorkflowLightRunCreate) {
  return (
    await request(
      workflowPath + "/group-instances",
      { method: "POST", body: encryptRequestPayload(WorkflowLightRunCreateSchema.parse(input)) },
      BotConversationResponseSchema.parse,
    )
  ).conversation;
}
export async function listWorkflowTemplates() {
  return (
    await request(
      workflowPath + "/templates",
      undefined,
      WorkflowLightTemplatesResponseSchema.parse,
    )
  ).templates;
}
export async function listBotWorkflowTemplateReferences(botId: string) {
  return (
    await request(
      workflowPath + "/bots/" + encodeURIComponent(botId) + "/template-references",
      undefined,
      WorkflowBotTemplateReferencesSchema.parse,
    )
  ).templates;
}
export async function listWorkflowVersionInstances(id: string, version: number) {
  return request(
    workflowPath + "/templates/" + encodeURIComponent(id) + "/versions/" + version + "/instances",
    undefined,
    WorkflowVersionInstancesResponseSchema.parse,
  );
}
export async function listWorkflowTemplateVersions(id: string) {
  return (
    await request(
      workflowPath + "/templates/" + encodeURIComponent(id) + "/versions",
      undefined,
      WorkflowPublishedVersionsResponseSchema.parse,
    )
  ).versions;
}
export async function getWorkflowTemplate(id: string) {
  return (
    await request(
      workflowPath + "/templates/" + encodeURIComponent(id),
      undefined,
      WorkflowLightTemplateResponseSchema.parse,
    )
  ).template;
}
export async function createWorkflowTemplate(input: WorkflowLightTemplateCreate) {
  return (
    await request(
      workflowPath + "/templates",
      {
        method: "POST",
        body: encryptRequestPayload(WorkflowLightTemplateCreateSchema.parse(input)),
      },
      WorkflowLightTemplateResponseSchema.parse,
    )
  ).template;
}
export async function editWorkflowTemplate(id: string, input: WorkflowLightTemplateEdit) {
  return (
    await request(
      workflowPath + "/templates/" + encodeURIComponent(id) + "/draft",
      { method: "PUT", body: encryptRequestPayload(WorkflowLightTemplateEditSchema.parse(input)) },
      WorkflowLightTemplateResponseSchema.parse,
    )
  ).template;
}
export async function publishWorkflowTemplate(id: string, expectedRevision: number) {
  return (
    await request(
      workflowPath + "/templates/" + encodeURIComponent(id) + "/publish",
      {
        method: "POST",
        body: encryptRequestPayload(WorkflowLightPublishSchema.parse({ expectedRevision })),
      },
      WorkflowLightTemplateResponseSchema.parse,
    )
  ).template;
}
export async function archiveWorkflowTemplate(id: string, expectedRevision: number) {
  return (
    await request(
      workflowPath + "/templates/" + encodeURIComponent(id) + "/archive",
      {
        method: "POST",
        body: encryptRequestPayload(WorkflowLightPublishSchema.parse({ expectedRevision })),
      },
      WorkflowLightTemplateResponseSchema.parse,
    )
  ).template;
}
export async function deleteWorkflowTemplateDraft(
  id: string,
  expectedRevision: number,
  kind: "pipeline" | "group",
) {
  await request(
    workflowPath +
      "/" +
      (kind === "group" ? "group-templates" : "templates") +
      "/" +
      encodeURIComponent(id) +
      "/delete-draft",
    {
      method: "POST",
      body: encryptRequestPayload(WorkflowLightPublishSchema.parse({ expectedRevision })),
    },
    (value) => value,
  );
}
export async function listWorkflowRuns() {
  return (await request(workflowPath + "/runs", undefined, WorkflowLightRunsResponseSchema.parse))
    .runs;
}
export async function getWorkflowStorageSummary(id: string) {
  return (
    await request(
      workflowPath + "/runs/" + encodeURIComponent(id) + "/storage",
      undefined,
      WorkflowStorageSummaryResponseSchema.parse,
    )
  ).storage;
}
export async function getWorkflowRun(id: string) {
  return (
    await request(
      workflowPath + "/runs/" + encodeURIComponent(id),
      undefined,
      WorkflowLightRunResponseSchema.parse,
    )
  ).run;
}
export async function sendWorkflowSupplement(
  attemptId: string,
  input: { conversationId: string; expectedTurnId: string; requestId: string; text: string },
) {
  return request(
    workflowPath + "/attempts/" + encodeURIComponent(attemptId) + "/supplement",
    { method: "POST", body: encryptRequestPayload(WorkflowSupplementSchema.parse(input)) },
    WorkflowSupplementResponseSchema.parse,
  );
}
export async function uploadWorkflowCollaborationMaterial(
  attemptId: string,
  input: {
    conversationId: string;
    expectedTurnId: string;
    requestId: string;
    upload: WorkflowManualUpload;
  },
) {
  return request(
    workflowPath + "/attempts/" + encodeURIComponent(attemptId) + "/collaboration-material",
    {
      method: "POST",
      body: encryptRequestPayload(WorkflowCollaborationMaterialSchema.parse(input)),
    },
    (data) => data as { ok: boolean },
  );
}
export async function submitWorkflowCollaboration(
  attemptId: string,
  input: { conversationId: string; expectedTurnId: string },
) {
  return request(
    workflowPath + "/attempts/" + encodeURIComponent(attemptId) + "/submit-collaboration",
    { method: "POST", body: encryptRequestPayload(WorkflowCollaborationSubmitSchema.parse(input)) },
    (data) => data as { ok: boolean },
  );
}
export async function getWorkflowArtifactPreview(attemptId: string, index: number) {
  return request(
    workflowPath + "/attempts/" + encodeURIComponent(attemptId) + "/artifacts/" + index,
    undefined,
    WorkflowArtifactPreviewSchema.parse,
  );
}
export async function getWorkflowMaterialPreview(runId: string, index: number) {
  return request(
    workflowPath + "/runs/" + encodeURIComponent(runId) + "/materials/" + index,
    undefined,
    WorkflowArtifactPreviewSchema.parse,
  );
}
export async function listWorkflowAttempts(stageId: string) {
  return (
    await request(
      workflowPath + "/stages/" + encodeURIComponent(stageId) + "/attempts",
      undefined,
      WorkflowLightAttemptsResponseSchema.parse,
    )
  ).attempts;
}
export async function createWorkflowRun(input: WorkflowLightRunCreate) {
  return (
    await request(
      workflowPath + "/runs",
      { method: "POST", body: encryptRequestPayload(WorkflowLightRunCreateSchema.parse(input)) },
      WorkflowLightRunResponseSchema.parse,
    )
  ).run;
}
export async function checkWorkflowPreflight(input: WorkflowPreflightRequest) {
  return request(
    workflowPath + "/preflight",
    { method: "POST", body: encryptRequestPayload(WorkflowPreflightRequestSchema.parse(input)) },
    WorkflowPreflightResponseSchema.parse,
  );
}
export async function previewWorkflowRevision(id: string, stageId: string) {
  return request(
    workflowPath +
      "/runs/" +
      encodeURIComponent(id) +
      "/revision-preview/" +
      encodeURIComponent(stageId),
    undefined,
    WorkflowRevisionPreviewSchema.parse,
  );
}
export async function applyWorkflowRevision(
  id: string,
  input: { stageId: string; expectedRevision: number; note: string },
) {
  return (
    await request(
      workflowPath + "/runs/" + encodeURIComponent(id) + "/revise",
      { method: "POST", body: encryptRequestPayload(WorkflowRevisionApplySchema.parse(input)) },
      WorkflowLightRunResponseSchema.parse,
    )
  ).run;
}
export async function submitWorkflowManual(
  id: string,
  input: {
    expectedRevision: number;
    attemptId: string;
    text: string;
    uploads?: WorkflowManualUpload[];
  },
) {
  return (
    await request(
      workflowPath + "/runs/" + encodeURIComponent(id) + "/manual",
      { method: "POST", body: encryptRequestPayload(WorkflowManualSubmitSchema.parse(input)) },
      WorkflowLightRunResponseSchema.parse,
    )
  ).run;
}
export async function listWorkflowRunEvents(id: string, before?: number) {
  return request(
    workflowPath +
      "/runs/" +
      encodeURIComponent(id) +
      "/events" +
      (before ? "?before=" + before : ""),
    undefined,
    WorkflowRunEventsResponseSchema.parse,
  );
}
export async function updateWorkflowRunMetadata(
  id: string,
  input: { expectedRevision: number; name: string; description: string },
) {
  return (
    await request(
      workflowPath + "/runs/" + encodeURIComponent(id) + "/metadata",
      { method: "PATCH", body: encryptRequestPayload(WorkflowRunMetadataSchema.parse(input)) },
      WorkflowLightRunResponseSchema.parse,
    )
  ).run;
}
export async function setWorkflowRunArchived(
  id: string,
  input: { expectedRevision: number; archive: boolean },
) {
  return (
    await request(
      workflowPath + "/runs/" + encodeURIComponent(id) + "/archive",
      { method: "POST", body: encryptRequestPayload(WorkflowRunArchiveSchema.parse(input)) },
      WorkflowLightRunResponseSchema.parse,
    )
  ).run;
}
export async function controlWorkflowRun(
  id: string,
  action:
    | "start"
    | "retry"
    | "cancel"
    | "pause"
    | "resume"
    | "reconcile"
    | "execute-script"
    | "retry-task"
    | "rework-task"
    | "return-collaboration",
  expectedRevision: number,
  taskId?: string,
) {
  return (
    await request(
      workflowPath + "/runs/" + encodeURIComponent(id) + "/actions",
      {
        method: "POST",
        body: encryptRequestPayload(
          WorkflowLightDraftCancelSchema.parse({ action, expectedRevision, taskId }),
        ),
      },
      WorkflowLightRunResponseSchema.parse,
    )
  ).run;
}
export async function decideWorkflowRun(id: string, input: WorkflowLightDecision) {
  return (
    await request(
      workflowPath + "/runs/" + encodeURIComponent(id) + "/decisions",
      { method: "POST", body: encryptRequestPayload(WorkflowLightDecisionSchema.parse(input)) },
      WorkflowLightRunResponseSchema.parse,
    )
  ).run;
}

export async function listBots(): Promise<Bot[]> {
  return (await request(apiPaths.bots, undefined, ListBotsResponseSchema.parse)).bots;
}

export async function listBotsIncludingArchived(): Promise<Bot[]> {
  return (
    await request(`${apiPaths.bots}?includeArchived=true`, undefined, ListBotsResponseSchema.parse)
  ).bots;
}

export async function archiveBot(botId: string): Promise<Bot> {
  return (await request(apiPaths.botArchive(botId), { method: "POST" }, BotResponseSchema.parse))
    .bot;
}

export async function restoreBot(botId: string): Promise<Bot> {
  return (await request(apiPaths.botRestore(botId), { method: "POST" }, BotResponseSchema.parse))
    .bot;
}

export async function createBot(draft: BotDraft): Promise<Bot> {
  return (
    await request(
      apiPaths.bots,
      { method: "POST", body: encryptRequestPayload(CreateBotRequestSchema.parse(draft)) },
      BotResponseSchema.parse,
    )
  ).bot;
}

export type BotPatch = Partial<Omit<BotDraft, "model" | "reasoningEffort" | "serviceTier">> & {
  [K in "model" | "reasoningEffort" | "serviceTier"]?: Bot[K] | null;
} & { expectedRevision: string };

export async function updateBot(botId: string, draft: BotPatch): Promise<Bot> {
  return (
    await request(
      apiPaths.bot(botId),
      { method: "PATCH", body: encryptRequestPayload(UpdateBotRequestSchema.parse(draft)) },
      BotResponseSchema.parse,
    )
  ).bot;
}

export async function deleteBot(botId: string): Promise<void> {
  await request(apiPaths.bot(botId), { method: "DELETE" }, () => undefined);
}

export async function getBotDefinition(botId: string) {
  return request(apiPaths.botDefinition(botId), undefined, BotDefinitionResponseSchema.parse);
}

export async function updateBotDefinition(
  botId: string,
  body: { content: string; expectedRevision: string },
) {
  return request(
    apiPaths.botDefinition(botId),
    { method: "PUT", body: encryptRequestPayload(UpdateBotDefinitionRequestSchema.parse(body)) },
    BotDefinitionResponseSchema.parse,
  );
}

export async function listBotPlugins() {
  return request(apiPaths.botPlugins, undefined, ListBotPluginsResponseSchema.parse);
}

export async function listBotConversations(): Promise<BotConversation[]> {
  return (
    await request(apiPaths.botConversations, undefined, ListBotConversationsResponseSchema.parse)
  ).conversations;
}

export async function listBotSessionBindings() {
  return (await request("/v1/session-bindings", undefined, BotSessionBindingsResponseSchema.parse))
    .sessions;
}
export async function getBotConversation(conversationId: string): Promise<BotConversation> {
  return (
    await request(
      apiPaths.botConversation(conversationId),
      undefined,
      BotConversationResponseSchema.parse,
    )
  ).conversation;
}

export async function getBotConversationRuntime(conversationId: string) {
  return request(
    apiPaths.botConversationRuntime(conversationId),
    undefined,
    BotConversationRuntimeResponseSchema.parse,
  );
}

export type BotConversationPreferencesPatch = {
  model?: string | null;
  reasoningEffort?: string | null;
  serviceTier?: string | null;
  runtimeMode?: Bot["runtimeMode"] | null;
};

export async function updateBotConversationPreferences(
  conversationId: string,
  preferences: BotConversationPreferencesPatch,
): Promise<BotConversation> {
  return (
    await request(
      apiPaths.botConversationPreferences(conversationId),
      {
        method: "PATCH",
        body: encryptRequestPayload(
          UpdateBotConversationPreferencesRequestSchema.parse(preferences),
        ),
      },
      BotConversationResponseSchema.parse,
    )
  ).conversation;
}

export async function resetBotConversationPreferences(
  conversationId: string,
): Promise<BotConversation> {
  return (
    await request(
      apiPaths.botConversationPreferencesReset(conversationId),
      { method: "POST" },
      BotConversationResponseSchema.parse,
    )
  ).conversation;
}

export async function resetBotConversationContext(conversationId: string) {
  return request(
    apiPaths.botConversationContextReset(conversationId),
    { method: "POST" },
    ResetBotConversationContextResponseSchema.parse,
  );
}

export async function createBotConversation(
  draft:
    | { kind: "direct"; botId: string; workspacePath?: string }
    | {
        kind: "group";
        name: string;
        workspacePath: string;
        botIds: string[];
        defaultBotId: string;
      },
): Promise<BotConversation> {
  return (
    await request(
      apiPaths.botConversations,
      {
        method: "POST",
        body: encryptRequestPayload(CreateBotConversationRequestSchema.parse(draft)),
      },
      BotConversationResponseSchema.parse,
    )
  ).conversation;
}

export async function updateBotConversation(
  conversationId: string,
  draft: { name?: string; workspacePath?: string; botIds?: string[]; defaultBotId?: string },
): Promise<BotConversation> {
  return (
    await request(
      apiPaths.botConversation(conversationId),
      {
        method: "PATCH",
        body: encryptRequestPayload(UpdateBotConversationRequestSchema.parse(draft)),
      },
      BotConversationResponseSchema.parse,
    )
  ).conversation;
}

export async function deleteBotConversation(conversationId: string): Promise<void> {
  await request(apiPaths.botConversation(conversationId), { method: "DELETE" }, () => undefined);
}

export async function stopBotConversation(
  conversationId: string,
  member?: { botId: string; threadId: string },
): Promise<void> {
  const query = member
    ? "?" +
      new URLSearchParams({ memberBotId: member.botId, memberThreadId: member.threadId }).toString()
    : "";
  await request(apiPaths.botStop(conversationId) + query, { method: "POST" }, () => undefined);
}

export async function listBotMessages(conversationId: string, cursor?: string) {
  const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
  return request(
    `${apiPaths.botMessages(conversationId)}${query}`,
    undefined,
    ListBotMessagesResponseSchema.parse,
  );
}

export async function sendBotMessage(
  conversationId: string,
  message: {
    requestId: string;
    text: string;
    mentionBotIds?: string[];
    expectedMemberThreadId?: string;
    attachments?: PromptAttachment[];
    skills?: PromptSkill[];
  },
): Promise<{ message: BotMessage; replies: BotMessage[] }> {
  return request(
    apiPaths.botMessages(conversationId),
    { method: "POST", body: encryptRequestPayload(message), timeoutMs: streamRequestTimeoutMs },
    SendBotMessageResponseSchema.parse,
  );
}

export async function searchBotHistory(botId: string, query: string, cursor?: string) {
  const params = new URLSearchParams({ query });
  if (cursor) params.set("cursor", cursor);
  return request(
    `${apiPaths.botHistory(botId)}?${params.toString()}`,
    undefined,
    SearchBotHistoryResponseSchema.parse,
  );
}

export async function listBotMemories(botId: string): Promise<BotMemory[]> {
  return (
    await request(apiPaths.botMemories(botId), undefined, ListBotMemoriesResponseSchema.parse)
  ).memories;
}

export async function createBotMemory(botId: string, content: string): Promise<BotMemory> {
  return (
    await request(
      apiPaths.botMemories(botId),
      {
        method: "POST",
        body: encryptRequestPayload(CreateBotMemoryRequestSchema.parse({ content })),
      },
      BotMemoryResponseSchema.parse,
    )
  ).memory;
}

export async function updateBotMemory(
  botId: string,
  memoryId: string,
  content: string,
): Promise<BotMemory> {
  return (
    await request(
      apiPaths.botMemory(botId, memoryId),
      {
        method: "PATCH",
        body: encryptRequestPayload(UpdateBotMemoryRequestSchema.parse({ content })),
      },
      BotMemoryResponseSchema.parse,
    )
  ).memory;
}

export async function deleteBotMemory(botId: string, memoryId: string): Promise<void> {
  await request(apiPaths.botMemory(botId, memoryId), { method: "DELETE" }, () => undefined);
}

export async function updateRuntimePreferences(
  body: UpdateRuntimePreferencesRequest,
): Promise<RuntimePreferencesResponse> {
  return request(
    apiPaths.preferences,
    {
      method: "PATCH",
      body: encryptRequestPayload(UpdateRuntimePreferencesRequestSchema.parse(body)),
    },
    RuntimePreferencesResponseSchema.parse,
  );
}

export async function getPushNotificationSettings(): Promise<PushNotificationSettingsResponse> {
  return request(
    apiPaths.pushNotifications,
    undefined,
    PushNotificationSettingsResponseSchema.parse,
  );
}

export async function registerPushNotifications(
  body: RegisterPushNotificationRequest,
): Promise<PushNotificationSettingsResponse> {
  return request(
    apiPaths.pushNotifications,
    {
      body: encryptRequestPayload(RegisterPushNotificationRequestSchema.parse(body)),
      method: "PUT",
    },
    PushNotificationSettingsResponseSchema.parse,
  );
}

export async function unregisterPushNotifications(): Promise<PushNotificationSettingsResponse> {
  return request(
    apiPaths.pushNotifications,
    { method: "DELETE" },
    PushNotificationSettingsResponseSchema.parse,
  );
}

export async function listThreads(
  options: { cursor?: string; limit?: number } = {},
): Promise<ListThreadsResponse> {
  const params = new URLSearchParams({ limit: String(options.limit ?? 20) });
  if (options.cursor !== undefined) params.set("cursor", options.cursor);
  return request(`${apiPaths.threads}?${params}`, undefined, ListThreadsResponseSchema.parse);
}

export async function archiveThread(threadId: string): Promise<ArchiveThreadResponse> {
  return request(
    apiPaths.threadArchive(threadId),
    { method: "DELETE" },
    ArchiveThreadResponseSchema.parse,
  );
}

export async function renameThread(
  threadId: string,
  body: RenameThreadRequest,
): Promise<RenameThreadResponse> {
  return request(
    apiPaths.threadName(threadId),
    {
      method: "POST",
      body: encryptRequestPayload(RenameThreadRequestSchema.parse(body)),
    },
    RenameThreadResponseSchema.parse,
  );
}

export async function regenerateThreadTitle(
  threadId: string,
): Promise<RegenerateThreadTitleResponse> {
  return request(
    apiPaths.threadTitleRegenerate(threadId),
    {
      method: "POST",
      body: encryptRequestPayload(RegenerateThreadTitleRequestSchema.parse({})),
    },
    RegenerateThreadTitleResponseSchema.parse,
  );
}

export async function listModels(): Promise<ListModelsResponse> {
  return request(apiPaths.models, undefined, ListModelsResponseSchema.parse);
}

export async function listSkills(workspacePath?: string): Promise<ListSkillsResponse> {
  const query = workspacePath ? `?workspacePath=${encodeURIComponent(workspacePath)}` : "";
  return withTimeout(
    request(`${skillsPath}${query}`, undefined, ListSkillsResponseSchema.parse),
    skillsRequestTimeoutMs,
  );
}

export async function listWorkspaceFiles(
  input: { directory?: string; query?: string; workspacePath?: string } = {},
): Promise<ListWorkspaceFilesResponse> {
  const params = new URLSearchParams();
  if (input.directory) {
    params.set("directory", input.directory);
  }
  if (input.query) {
    params.set("query", input.query);
  }
  if (input.workspacePath) {
    params.set("workspacePath", input.workspacePath);
  }
  const query = params.toString();
  return request(
    `${apiPaths.workspaceFiles}${query ? `?${query}` : ""}`,
    undefined,
    ListWorkspaceFilesResponseSchema.parse,
  );
}

export async function getWorkspaceFileContent(input: {
  path: string;
  workspacePath?: string;
}): Promise<WorkspaceFileContentResponse> {
  const params = new URLSearchParams();
  params.set("path", input.path);
  if (input.workspacePath) {
    params.set("workspacePath", input.workspacePath);
  }
  return request(
    `${apiPaths.workspaceFileContent}?${params.toString()}`,
    undefined,
    WorkspaceFileContentResponseSchema.parse,
  );
}

export async function updateWorkspaceFileContent(
  body: UpdateWorkspaceFileContentRequest,
): Promise<WorkspaceFileContentResponse> {
  return request(
    apiPaths.workspaceFileContent,
    {
      body: encryptRequestPayload(UpdateWorkspaceFileContentRequestSchema.parse(body)),
      method: "PUT",
    },
    WorkspaceFileContentResponseSchema.parse,
  );
}

export async function listWorkspaceDirectories(
  path?: string,
): Promise<ListWorkspaceDirectoriesResponse> {
  const query = path ? `?path=${encodeURIComponent(path)}` : "";
  return request(
    `${apiPaths.workspaceDirectories}${query}`,
    undefined,
    ListWorkspaceDirectoriesResponseSchema.parse,
  );
}

export async function getWorkspaceChanges(
  input?: WorkspaceSelectionRequest & { rootOnly?: boolean },
): Promise<WorkspaceChangesResponse> {
  const workspacePath = input?.workspacePath?.trim();
  const params = new URLSearchParams();
  if (workspacePath) params.set("workspacePath", workspacePath);
  if (input?.rootOnly) params.set("rootOnly", "1");
  const query = params.size ? "?" + params.toString() : "";
  return request(
    `${apiPaths.workspaceChanges}${query}`,
    undefined,
    WorkspaceChangesResponseSchema.parse,
  );
}

export async function checkoutWorkspaceBranch(
  body: CheckoutWorkspaceBranchRequest,
): Promise<WorkspaceGitActionResponse> {
  return request(
    apiPaths.workspaceCheckout,
    {
      method: "POST",
      body: encryptRequestPayload(CheckoutWorkspaceBranchRequestSchema.parse(body)),
    },
    WorkspaceGitActionResponseSchema.parse,
  );
}

export async function commitPushWorkspace(
  body: CommitPushWorkspaceRequest,
): Promise<WorkspaceGitActionResponse> {
  return request(
    apiPaths.workspaceCommitPush,
    {
      method: "POST",
      body: encryptRequestPayload(CommitPushWorkspaceRequestSchema.parse(body)),
    },
    WorkspaceGitActionResponseSchema.parse,
  );
}

export async function startWorkspaceTailscaleServe(
  body: WorkspaceTailscaleServeRequest,
): Promise<WorkspaceTailscaleServeResponse> {
  return request(
    apiPaths.workspaceTailscaleServe,
    {
      method: "POST",
      body: encryptRequestPayload(WorkspaceTailscaleServeRequestSchema.parse(body)),
    },
    WorkspaceTailscaleServeResponseSchema.parse,
  );
}

export async function createWorkspaceTerminalSession(body: {
  cols: number;
  rows: number;
  workspacePath?: string;
}): Promise<WorkspaceTerminalSessionResponse> {
  return request(
    apiPaths.workspaceTerminalSessions,
    {
      method: "POST",
      body: encryptRequestPayload(body),
    },
    WorkspaceTerminalSessionResponseSchema.parse,
  );
}

export async function readWorkspaceTerminalOutput(
  sessionId: string,
  since: number,
): Promise<WorkspaceTerminalOutputResponse> {
  return request(
    `${apiPaths.workspaceTerminalOutput(sessionId)}?since=${encodeURIComponent(String(since))}`,
    undefined,
    WorkspaceTerminalOutputResponseSchema.parse,
  );
}

export function streamWorkspaceTerminalOutput(
  sessionId: string,
  since: number,
  handlers: {
    onOutput: (response: WorkspaceTerminalOutputResponse) => void;
    onError: (error: Error) => void;
  },
) {
  const context = captureRequestContext();
  const requestUrl =
    `${getCodexRelayServerUrl()}${apiPaths.workspaceTerminalOutputStream(sessionId)}` +
    `?since=${encodeURIComponent(String(since))}`;
  let closed = false;
  const dispatcher = createTerminalOutputSseDispatcher(handlers, (payload) =>
    decryptForContext(payload, context),
  );

  function fail(error: Error) {
    if (closed || !context.isCurrent()) {
      return;
    }
    closed = true;
    handlers.onError(error);
  }

  dfetchStream(
    requestUrl,
    {
      method: "GET",
      headers: streamRequestHeaders({ jsonContentType: false }),
      timeoutMs: terminalStreamRequestTimeoutMs,
    },
    (text) => {
      if (closed || !context.isCurrent() || !dispatcher.push(text)) {
        closed = true;
      }
    },
  )
    .then((response) => {
      if (closed || !context.isCurrent()) {
        return;
      }
      if (!response.ok) {
        void response.text().then((text) => {
          let payload: unknown = text;
          try {
            payload = decryptForContext(JSON.parse(text), context);
          } catch {}
          fail(new Error(errorMessage(payload, `Codex Relay server returned ${response.status}`)));
        });
        return;
      }
      if (!dispatcher.flush()) {
        closed = true;
      }
    })
    .catch((error: unknown) => {
      fail(new Error(errorMessage(error, "Codex Relay terminal stream failed.")));
    });

  return bindStreamToConnection(context, () => {
    closed = true;
  });
}

function createTerminalOutputSseDispatcher(
  handlers: {
    onOutput: (response: WorkspaceTerminalOutputResponse) => void;
    onError: (error: Error) => void;
  },
  decrypt = decryptResponsePayload,
) {
  let pendingChunk = "";
  let closed = false;

  return {
    push(text: string) {
      if (closed) {
        return false;
      }
      pendingChunk += text;
      const parts = pendingChunk.split(/\r?\n\r?\n/);
      pendingChunk = parts.pop() ?? "";
      for (const part of parts) {
        if (!dispatchTerminalOutputSseChunk(part, handlers, decrypt)) {
          closed = true;
          return false;
        }
      }
      return true;
    },
    flush() {
      if (closed) {
        return false;
      }
      if (pendingChunk.trim() && !dispatchTerminalOutputSseChunk(pendingChunk, handlers, decrypt)) {
        closed = true;
        return false;
      }
      pendingChunk = "";
      return true;
    },
  };
}

function dispatchTerminalOutputSseChunk(
  chunk: string,
  handlers: {
    onOutput: (response: WorkspaceTerminalOutputResponse) => void;
    onError: (error: Error) => void;
  },
  decrypt: typeof decryptResponsePayload,
) {
  const data = chunk
    .split(/\r?\n/)
    .reduce<string[]>((lines, line) => {
      if (line.startsWith("data:")) {
        lines.push(line.slice("data:".length).trimStart());
      }
      return lines;
    }, [])
    .join("\n");
  if (!data) {
    return true;
  }

  try {
    const payload = decrypt(JSON.parse(data));
    handlers.onOutput(WorkspaceTerminalOutputResponseSchema.parse(payload));
    return true;
  } catch {
    handlers.onError(new Error("Codex Relay server returned invalid terminal output."));
    return false;
  }
}

export async function writeWorkspaceTerminalInput(sessionId: string, data: string) {
  if (!data) {
    return { ok: true };
  }
  await requestNoContent(apiPaths.workspaceTerminalInput(sessionId), {
    method: "POST",
    body: encryptRequestPayload({ data, input: data }),
  });
  return { ok: true };
}

export async function resizeWorkspaceTerminalSession(
  sessionId: string,
  size: { cols: number; rows: number },
) {
  await requestNoContent(apiPaths.workspaceTerminalResize(sessionId), {
    method: "POST",
    body: encryptRequestPayload(size),
  });
  return { ok: true };
}

export async function closeWorkspaceTerminalSession(sessionId: string) {
  await requestNoContent(apiPaths.workspaceTerminalSession(sessionId), {
    method: "DELETE",
  });
  return { ok: true };
}

async function requestNoContent(path: string, init: RequestInit) {
  const context = captureRequestContext();
  const headers = requestHeaders(init.headers, undefined, context);
  const response = await fetchForContext(path, { ...init, headers }, context);
  if (response.ok) {
    return;
  }

  const payload = decryptForContext(await response.json().catch(() => undefined), context);
  const message = errorMessage(payload, `Codex Relay server returned ${response.status}`);
  throw new CodexRelayApiError(message, response.status, errorCode(payload));
}

export async function getRateLimits(): Promise<RateLimitsResponse> {
  return request(apiPaths.rateLimits, undefined, RateLimitsResponseSchema.parse);
}

export async function getThread(
  threadId: string,
  options: { refresh?: boolean; cursor?: string } = {},
): Promise<ThreadDetailResponse> {
  const params = new URLSearchParams({ limit: "5" });
  if (options.refresh) {
    params.set("refresh", "true");
  }
  if (options.cursor) {
    params.set("cursor", options.cursor);
  }
  const path = `${apiPaths.thread(threadId)}?${params.toString()}`;
  return request(path, undefined, ThreadDetailResponseSchema.parse);
}

export async function rewindThread(
  threadId: string,
  body: RewindThreadRequest,
): Promise<ThreadDetailResponse> {
  return request(
    apiPaths.threadRollback(threadId),
    {
      method: "POST",
      body: encryptRequestPayload(RewindThreadRequestSchema.parse(body)),
    },
    ThreadDetailResponseSchema.parse,
  );
}

export async function getThreadMessageDetail(
  threadId: string,
  messageId: string,
  field: ThreadMessageDetailField,
): Promise<ThreadMessageDetailResponse> {
  return request(
    apiPaths.threadMessageDetail(threadId, messageId, field),
    undefined,
    ThreadMessageDetailResponseSchema.parse,
  );
}

export async function getThreadContextWindow(
  threadId: string,
): Promise<ThreadContextWindowResponse> {
  return request(
    apiPaths.threadContextWindow(threadId),
    undefined,
    ThreadContextWindowResponseSchema.parse,
  );
}

export async function getThreadGoal(threadId: string): Promise<ThreadGoalResponse> {
  return request(apiPaths.threadGoal(threadId), undefined, ThreadGoalResponseSchema.parse);
}

export async function updateThreadGoal(
  threadId: string,
  body: UpdateThreadGoalRequest,
): Promise<ThreadGoalResponse> {
  return request(
    apiPaths.threadGoal(threadId),
    {
      method: "POST",
      body: encryptRequestPayload(UpdateThreadGoalRequestSchema.parse(body)),
    },
    ThreadGoalResponseSchema.parse,
  );
}

export async function clearThreadGoal(threadId: string): Promise<ThreadGoalResponse> {
  return request(
    apiPaths.threadGoal(threadId),
    {
      method: "DELETE",
    },
    ThreadGoalResponseSchema.parse,
  );
}

export async function createThread(body: CreateThreadRequest): Promise<CreateThreadResponse> {
  return request(
    apiPaths.threads,
    {
      method: "POST",
      body: encryptRequestPayload(body),
    },
    CreateThreadResponseSchema.parse,
  );
}

export function streamThreadRun(
  threadId: string,
  body: StreamThreadRunRequest,
  handlers: {
    onEvent: (event: StreamThreadRunEvent) => void;
    onError: (error: Error) => void;
    onClose?: () => void;
  },
) {
  const context = captureRequestContext();
  const requestUrl = `${getCodexRelayServerUrl()}${apiPaths.threadRunStream(threadId)}`;
  const requestBody = encryptRequestPayload(body);
  if (shouldUseDirectFetch(requestUrl, { body: requestBody })) {
    return streamThreadRunWithDirectFetch(requestUrl, requestBody, handlers, context);
  }

  const source = new EventSource<StreamThreadRunEvent["type"]>(requestUrl, {
    method: "POST",
    headers: {
      accept: "text/event-stream",
      ...authorizationHeader(),
      "content-type": "application/json",
    },
    body: requestBody,
    pollingInterval: 0,
  });

  for (const type of threadRunStreamEventTypes) {
    source.addEventListener(type, (event) => {
      if (!context.isCurrent() || !event.data) {
        return;
      }

      try {
        handlers.onEvent(
          parseThreadRunStreamPayload(event.data, (payload) => decryptForContext(payload, context)),
        );
      } catch {
        handlers.onError(new Error("Codex Relay server returned an invalid stream event."));
      }
    });
  }

  source.addEventListener("error", (event) => {
    if (!context.isCurrent()) return;
    const message = "message" in event ? event.message : "Codex Relay stream failed.";
    handlers.onError(new Error(message));
  });
  source.addEventListener("close", () => {
    if (context.isCurrent()) handlers.onClose?.();
  });

  return bindStreamToConnection(context, () => source.close());
}

function streamThreadRunWithDirectFetch(
  requestUrl: string,
  requestBody: string,
  handlers: {
    onEvent: (event: StreamThreadRunEvent) => void;
    onError: (error: Error) => void;
    onClose?: () => void;
  },
  context: RequestContext,
) {
  let closed = false;
  const dispatcher = createThreadRunSseDispatcher(handlers, (payload) =>
    decryptForContext(payload, context),
  );

  function close() {
    if (closed || !context.isCurrent()) {
      return;
    }
    closed = true;
    handlers.onClose?.();
  }

  function fail(error: Error) {
    if (closed || !context.isCurrent()) {
      return;
    }
    closed = true;
    handlers.onError(error);
  }

  function processText(text: string) {
    if (closed || !context.isCurrent()) {
      return;
    }
    if (!dispatcher.push(text)) {
      closed = true;
    }
  }

  dfetchStream(
    requestUrl,
    {
      method: "POST",
      headers: streamRequestHeaders(),
      body: requestBody,
      timeoutMs: streamRequestTimeoutMs,
    },
    processText,
  )
    .then((response) => {
      if (closed || !context.isCurrent()) {
        return;
      }
      if (!response.ok) {
        void response.text().then((text) => {
          let payload: unknown = text;
          try {
            payload = decryptForContext(JSON.parse(text), context);
          } catch {}
          fail(new Error(errorMessage(payload, `Codex Relay server returned ${response.status}`)));
        });
        return;
      }
      if (!dispatcher.flush()) {
        closed = true;
        return;
      }
      close();
    })
    .catch((error: unknown) => {
      fail(new Error(errorMessage(error, "Codex Relay stream failed.")));
    });

  return bindStreamToConnection(context, () => {
    closed = true;
  });
}

function streamRequestHeaders(options: { jsonContentType?: boolean } = {}) {
  const headers = new Headers({
    accept: "text/event-stream",
  });
  if (options.jsonContentType !== false) {
    headers.set("content-type", "application/json");
  }
  const authorization = authorizationHeader().authorization;
  if (authorization) {
    headers.set("authorization", authorization);
  }
  return headers;
}

export async function runThread(
  threadId: string,
  body: RunThreadRequest,
): Promise<RunThreadResponse> {
  return request(
    apiPaths.threadRuns(threadId),
    {
      method: "POST",
      body: encryptRequestPayload(body),
    },
    RunThreadResponseSchema.parse,
  );
}

export async function uploadImageAttachments(
  images: Array<{ mimeType?: string; name?: string; uri: string }>,
): Promise<ImageAttachmentUploadResponse> {
  const formData = new FormData();
  images.forEach((image, index) => {
    formData.append("images", {
      name: image.name ?? `image-${index + 1}.jpg`,
      type: image.mimeType ?? "image/jpeg",
      uri: image.uri,
    } as never);
  });

  return request(
    apiPaths.imageAttachments,
    {
      method: "POST",
      body: formData as never,
    },
    ImageAttachmentUploadResponseSchema.parse,
    { jsonContentType: false },
  );
}

export async function submitThreadInput(
  threadId: string,
  body: RunThreadRequest,
): Promise<SubmitThreadInputResponse> {
  return request(
    apiPaths.threadInput(threadId),
    {
      method: "POST",
      body: encryptRequestPayload(body),
    },
    SubmitThreadInputResponseSchema.parse,
  );
}

export async function interruptThreadRun(threadId: string) {
  return request(
    apiPaths.threadRunInterrupt(threadId),
    {
      method: "POST",
    },
    InterruptThreadRunResponseSchema.parse,
  );
}

export async function listQueuedThreadInputs(
  threadId: string,
): Promise<ListQueuedThreadInputsResponse> {
  return request(
    apiPaths.threadInput(threadId),
    undefined,
    ListQueuedThreadInputsResponseSchema.parse,
  );
}

export async function removeQueuedThreadInput(
  threadId: string,
  inputId: string,
): Promise<QueuedThreadInputActionResponse> {
  return request(
    apiPaths.threadQueuedInput(threadId, inputId),
    {
      method: "DELETE",
    },
    QueuedThreadInputActionResponseSchema.parse,
  );
}

export async function steerQueuedThreadInput(
  threadId: string,
  inputId: string,
): Promise<QueuedThreadInputActionResponse> {
  return request(
    apiPaths.threadQueuedInputSteer(threadId, inputId),
    {
      method: "POST",
    },
    QueuedThreadInputActionResponseSchema.parse,
  );
}

export async function resolveApproval(
  approvalId: string,
  body: ResolveApprovalRequest,
): Promise<ResolveApprovalResponse> {
  try {
    return await request(
      apiPaths.approval(approvalId),
      {
        method: "POST",
        body: encryptRequestPayload(body),
      },
      ResolveApprovalResponseSchema.parse,
    );
  } catch (error) {
    if (isResolvedApprovalRace(error)) {
      return ResolveApprovalResponseSchema.parse({ ok: true });
    }
    throw error;
  }
}

function bindStreamToConnection(context: RequestContext, stop: () => void) {
  const unsubscribe = onConnectionInvalidated(stop);
  if (!context.isCurrent()) stop();
  return () => {
    unsubscribe();
    stop();
  };
}

type RequestContext = ReturnType<typeof captureConnection> & {
  computerId?: string;
  credentialId?: string;
  token?: string;
  url: string;
};

function captureRequestContext(): RequestContext {
  const computer = getActiveComputer();
  return {
    ...captureConnection(),
    computerId: computer?.id,
    credentialId: computer?.credentialId,
    token: getComputerToken(computer),
    url: getCodexRelayServerUrl(),
  };
}

let validatedGeneration: number | undefined;
let connecting: { generation: number; promise: Promise<void> } | undefined;
onConnectionInvalidated(() => {
  validatedGeneration = undefined;
  connecting = undefined;
});

async function ensureComputerConnection(context: RequestContext) {
  if (!context.computerId || !context.token) throw new Error("Pair with a computer to continue.");
  if (validatedGeneration === context.generation) return;
  if (connecting?.generation !== context.generation) {
    const computer = getActiveComputer()!;
    const promise = (async () => {
      const url = await connectComputerAddress(
        computer,
        async (candidate, signal) => {
          const response = await fetchWithNetworkContext(`${candidate}${apiPaths.status}`, {
            signal,
            headers: requestHeaders(undefined, undefined, context),
            timeoutMs: 2500,
          });
          context.assertCurrent();
          if (!response.ok) throw new Error("The saved pairing was not accepted.");
          const envelope = EncryptedPayloadSchema.parse(await response.json());
          context.assertCurrent();
          StatusResponseSchema.parse(decryptResponsePayload(envelope, context.credentialId));
        },
        context.signal,
      );
      context.assertCurrent();
      if (url !== computer.activeUrl) {
        rememberComputerAddress(computer.id, url);
        invalidateConnection();
        throw new ConnectionChangedError();
      }
      validatedGeneration = context.generation;
    })();
    connecting = { generation: context.generation, promise };
  }
  try {
    await connecting.promise;
  } finally {
    if (connecting?.generation === context.generation) connecting = undefined;
  }
  context.assertCurrent();
  context.url = getCodexRelayServerUrl();
}

function decryptForContext(payload: unknown, context: RequestContext) {
  context.assertCurrent();
  return decryptResponsePayload(payload, context.credentialId);
}

export function createMessageFileDownload(signal: AbortSignal) {
  const context = captureRequestContext();
  const controller = new AbortController();
  const requestTimeoutMs = 30_000;
  let prepared:
    | { request: MessageFileRequest; ticket: ReturnType<typeof MessageFileResponseSchema.parse> }
    | undefined;
  const abort = () => controller.abort();
  signal.addEventListener("abort", abort);
  context.signal.addEventListener("abort", abort);
  if (signal.aborted || context.signal.aborted) abort();

  const assertActive = () => {
    context.assertCurrent();
    assertNotAborted(controller.signal);
  };
  async function call(path: string, input?: object) {
    assertActive();
    const body = input ? encryptRequestPayload(input, context.credentialId) : undefined;
    if (body) EncryptedPayloadSchema.parse(JSON.parse(body));
    const signal = controller.signal;
    let rejectOnAbort: () => void = () => undefined;
    const cancelled = new Promise<never>((_, reject) => {
      rejectOnAbort = () => reject(new Error("File download cancelled."));
      signal.addEventListener("abort", rejectOnAbort);
    });
    let result: { response: Response; rawPayload: unknown };
    try {
      result = await Promise.race([
        withTimeout(
          (async () => {
            const response = await fetchForContext(
              path,
              {
                method: input ? "POST" : "GET",
                headers: requestHeaders(undefined, undefined, context),
                body,
                signal,
                timeoutMs: requestTimeoutMs,
              },
              context,
            );
            const rawPayload: unknown = await response.json();
            return { response, rawPayload };
          })(),
          requestTimeoutMs,
        ),
        cancelled,
      ]);
    } catch {
      assertActive();
      throw new CodexRelayApiError("File download connection interrupted.", 0, "download_network");
    } finally {
      signal.removeEventListener("abort", rejectOnAbort);
    }
    assertActive();
    const { response, rawPayload } = result;
    let payload: unknown;
    try {
      payload = decryptForContext(
        response.ok ? EncryptedPayloadSchema.parse(rawPayload) : rawPayload,
        context,
      );
    } catch {
      assertActive();
      throw new CodexRelayApiError(
        "Could not verify the encrypted file response.",
        response.status,
        "download_response",
      );
    }
    if (!response.ok) {
      throw new CodexRelayApiError(
        errorMessage(payload, "File download failed."),
        response.status,
        errorCode(payload),
      );
    }
    return payload;
  }

  async function callWithRetry(path: string, input?: object) {
    for (let attempt = 0; ; attempt++) {
      try {
        return await call(path, input);
      } catch (error) {
        assertActive();
        const transient =
          error instanceof CodexRelayApiError &&
          (error.code === "download_network" ||
            error.code === "download_response" ||
            [408, 429, 500, 502, 503, 504].includes(error.status) ||
            (path === apiPaths.messageFileChunk &&
              error.status === 400 &&
              error.code === "invalid_request"));
        if (!transient || attempt === 4) throw error;
        await sleep(400 * 2 ** attempt);
      }
    }
  }

  async function prepareTicket(input: MessageFileRequest) {
    return MessageFileResponseSchema.parse(await callWithRetry(apiPaths.messageFile, input));
  }

  async function readChunk(downloadId: string, offset: number) {
    const input = MessageFileChunkRequestSchema.parse({ downloadId, offset });
    return MessageFileChunkResponseSchema.parse(
      await callWithRetry(apiPaths.messageFileChunk, input),
    );
  }

  return {
    assertActive,
    async prepare(input: MessageFileRequest) {
      const status = StatusResponseSchema.parse(await callWithRetry(apiPaths.status));
      if (!status.messageFileDownloads) {
        throw new CodexRelayApiError(
          "Update the Relay on your computer to download this file.",
          0,
          "file_download_unsupported",
        );
      }
      const ticket = await prepareTicket(input);
      prepared = { request: input, ticket };
      return ticket;
    },
    async read(offset: number) {
      if (!prepared) throw new Error("File download was not prepared.");
      const { request, ticket } = prepared;
      try {
        return await readChunk(ticket.downloadId, offset);
      } catch (error) {
        if (!(error instanceof CodexRelayApiError) || error.code !== "download_expired")
          throw error;
        const renewed = await prepareTicket(request);
        if (renewed.size !== ticket.size || renewed.sha256 !== ticket.sha256) {
          throw new CodexRelayApiError(
            "The original file changed during download.",
            409,
            "file_changed",
          );
        }
        prepared = { request, ticket: renewed };
        return readChunk(renewed.downloadId, offset);
      }
    },
    close() {
      signal.removeEventListener("abort", abort);
      context.signal.removeEventListener("abort", abort);
    },
  };
}

async function fetchForContext(
  path: string,
  init: NetworkRequestInit | undefined,
  context: RequestContext,
) {
  await ensureComputerConnection(context);
  context.assertCurrent();
  try {
    const response = await fetchWithNetworkContext(`${context.url}${path}`, {
      ...init,
      signal: init?.signal ?? context.signal,
    });
    context.assertCurrent();
    return response;
  } catch (error) {
    if (!context.isCurrent()) throw new ConnectionChangedError();
    // A later connection attempt may select another address. Never replay this operation.
    validatedGeneration = undefined;
    throw error;
  }
}

async function request<T>(
  path: string,
  init: NetworkRequestInit | undefined,
  parse: (payload: unknown) => T,
  options?: { jsonContentType?: boolean },
) {
  const context = captureRequestContext();
  const headers = requestHeaders(init?.headers, options, context);
  const response = await fetchForContext(path, { ...init, headers }, context);
  const payload = decryptForContext(await response.json().catch(() => undefined), context);

  if (!response.ok) {
    const message = errorMessage(payload, `Codex Relay server returned ${response.status}`);
    throw new CodexRelayApiError(message, response.status, errorCode(payload));
  }

  return parse(payload);
}

function requestHeaders(
  initHeaders: HeadersInit | undefined,
  options: { jsonContentType?: boolean } = {},
  context = captureRequestContext(),
) {
  const headers = new Headers({
    accept: "application/json",
  });
  if (options.jsonContentType !== false) {
    headers.set("content-type", "application/json");
  }
  for (const [key, value] of new Headers(initHeaders)) {
    headers.set(key, value);
  }

  const clientToken = context.token;
  if (clientToken && !headers.has("authorization")) {
    headers.set("authorization", `Bearer ${clientToken}`);
  }
  if (!headers.has("x-codex-relay-client-session-id")) {
    headers.set("x-codex-relay-client-session-id", getClientSessionId());
  }

  return headers;
}

export function getCodexRelayCacheIdentity() {
  return getActiveComputer()?.id ?? getCodexRelayServerUrl();
}

export function getCodexRelayPairingIdentity() {
  return getActiveComputer()?.pairingIdentity ?? "unpaired";
}

function getClientSessionId() {
  const key = `${clientSessionIdStorageKey}:${getActiveComputer()?.id ?? "unpaired"}`;
  const existing = storage.getString(key);
  if (existing) {
    return existing;
  }

  const next = createUuidV4();
  storage.set(key, next);
  return next;
}

export function createUuidV4() {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0"));
  return `${hex.slice(0, 4).join("")}-${hex.slice(4, 6).join("")}-${hex
    .slice(6, 8)
    .join("")}-${hex.slice(8, 10).join("")}-${hex.slice(10, 16).join("")}`;
}

function authorizationHeader() {
  const clientToken = getComputerToken();
  return clientToken ? { authorization: `Bearer ${clientToken}` } : {};
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function errorCode(payload: unknown) {
  return payload &&
    typeof payload === "object" &&
    "error" in payload &&
    payload.error &&
    typeof payload.error === "object" &&
    "code" in payload.error
    ? String(payload.error.code)
    : undefined;
}

function isResolvedApprovalRace(error: unknown) {
  return (
    error instanceof CodexRelayApiError &&
    error.status === 404 &&
    error.code === "not_found" &&
    error.message.includes("no longer pending")
  );
}
