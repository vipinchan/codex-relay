import type { PairingSessionStore } from "./pairing-store.js";

const expoPushEndpoint = "https://exp.host/--/api/v2/push/send";
const expoPushChunkSize = 100;

export type PushNotificationIntent = "turn_terminal" | "action_required" | "workflow_update";
export type WorkflowNotificationState =
  | "waiting_review"
  | "waiting_collaboration"
  | "waiting_manual"
  | "waiting_script"
  | "blocked"
  | "completed";

export type RelayPushNotification = {
  body: string;
  data: {
    intent: PushNotificationIntent;
    threadId?: string;
    turnId?: string;
    workflowRunId?: string;
    relayFingerprint?: string;
    workflowState?: WorkflowNotificationState;
  };
  title: string;
  to: string;
};

export type PushNotificationEvent =
  | {
      intent: "turn_terminal" | "action_required";
      threadId: string;
      threadTitle?: string;
      turnId?: string;
    }
  | { intent: "workflow_update"; workflowRunId: string; workflowState: WorkflowNotificationState };

export type PushNotificationDelivery = {
  invalidExpoPushTokens: readonly string[];
};

export type PushNotificationSender = {
  send(notifications: readonly RelayPushNotification[]): Promise<PushNotificationDelivery>;
};

export type PushNotificationDispatcher = {
  dispatch(event: PushNotificationEvent): Promise<void>;
};

export function createExpoPushNotificationSender(
  fetchImpl: typeof fetch = fetch,
): PushNotificationSender {
  return {
    async send(notifications) {
      const invalidExpoPushTokens = new Set<string>();
      for (const chunk of chunks(notifications, expoPushChunkSize)) {
        const response = await fetchImpl(expoPushEndpoint, {
          body: JSON.stringify(
            chunk.map((notification) => ({
              body: notification.body,
              channelId: "default",
              data: notification.data,
              priority: "high",
              sound: "default",
              title: notification.title,
              to: notification.to,
            })),
          ),
          headers: {
            accept: "application/json",
            "content-type": "application/json",
          },
          method: "POST",
        });
        const body: unknown = await response.json().catch(() => undefined);
        if (!response.ok) {
          throw new Error(`Expo push service returned ${response.status}.`);
        }

        const tickets = expoPushTickets(body);
        for (const [index, ticket] of tickets.entries()) {
          const notification = chunk[index];
          if (notification && isDeviceNotRegistered(ticket)) {
            invalidExpoPushTokens.add(notification.to);
          }
        }
      }

      return { invalidExpoPushTokens: [...invalidExpoPushTokens] };
    },
  };
}

export function createPushNotificationDispatcher(input: {
  readRemainingUsagePercent?: () => Promise<number | undefined>;
  relayFingerprint?: string;
  sender: PushNotificationSender;
  sessions: PairingSessionStore;
}): PushNotificationDispatcher {
  return {
    async dispatch(event) {
      const subscriptions = await input.sessions.listActivePushNotificationSubscriptions();
      const selectedSubscriptions = new Map(
        subscriptions
          .filter((subscription) => notificationEnabled(subscription, event.intent))
          .map((subscription) => [subscription.expoPushToken, subscription]),
      );
      if (selectedSubscriptions.size === 0) {
        return;
      }

      const shouldReadRemainingUsage =
        event.intent === "turn_terminal" &&
        [...selectedSubscriptions.values()].some(
          (subscription) => subscription.includeRemainingUsage,
        );
      const remainingUsagePercent = shouldReadRemainingUsage
        ? await input.readRemainingUsagePercent?.().catch(() => undefined)
        : undefined;

      const delivery = await input.sender.send(
        [...selectedSubscriptions.values()].map((subscription) =>
          notificationForEvent(
            subscription.expoPushToken,
            event,
            subscription.includeRemainingUsage ? remainingUsagePercent : undefined,
            input.relayFingerprint,
          ),
        ),
      );
      await Promise.all(
        delivery.invalidExpoPushTokens.map((expoPushToken) =>
          input.sessions.deletePushNotificationSubscriptionsByExpoPushToken(expoPushToken),
        ),
      );
    },
  };
}

function notificationEnabled(
  subscription: { actionRequired: boolean; turnTerminal: boolean; workflowUpdates?: boolean },
  intent: PushNotificationIntent,
) {
  if (intent === "workflow_update") return subscription.workflowUpdates === true;
  return intent === "action_required" ? subscription.actionRequired : subscription.turnTerminal;
}

function notificationForEvent(
  expoPushToken: string,
  event: PushNotificationEvent,
  remainingUsagePercent?: number,
  relayFingerprint?: string,
): RelayPushNotification {
  if (event.intent === "workflow_update") {
    const body =
      event.workflowState === "completed"
        ? "Workflow completed."
        : event.workflowState === "blocked"
          ? "Workflow needs attention."
          : "Workflow is waiting for your action.";
    return {
      body,
      title: "Workflow",
      data: {
        intent: event.intent,
        workflowRunId: event.workflowRunId,
        workflowState: event.workflowState,
        ...(relayFingerprint ? { relayFingerprint } : {}),
      },
      to: expoPushToken,
    };
  }
  return {
    body:
      event.intent === "action_required"
        ? "Codex needs your attention."
        : remainingUsagePercent === undefined
          ? "Finished working."
          : `Finished working. Remaining usage: ${remainingUsagePercent}%`,
    data: {
      intent: event.intent,
      threadId: event.threadId,
      ...(event.turnId ? { turnId: event.turnId } : {}),
    },
    title: event.threadTitle?.trim() || event.threadId,
    to: expoPushToken,
  };
}

function expoPushTickets(value: unknown) {
  if (!value || typeof value !== "object") {
    return [];
  }
  const data = (value as { data?: unknown }).data;
  return Array.isArray(data) ? data : [];
}

function isDeviceNotRegistered(ticket: unknown) {
  if (!ticket || typeof ticket !== "object") {
    return false;
  }
  const record = ticket as { details?: unknown; status?: unknown };
  if (record.status !== "error" || !record.details || typeof record.details !== "object") {
    return false;
  }
  return (record.details as { error?: unknown }).error === "DeviceNotRegistered";
}

function chunks<T>(items: readonly T[], size: number) {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    result.push(items.slice(index, index + size));
  }
  return result;
}
