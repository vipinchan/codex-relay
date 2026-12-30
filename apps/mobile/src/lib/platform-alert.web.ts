import type { AlertButton } from "react-native";

function messageText(title?: string, message?: string) {
  return [title, message].filter(Boolean).join("\n\n");
}

function confirmAction(
  title: string | undefined,
  message: string | undefined,
  buttons: AlertButton[],
) {
  const actions = buttons.filter((button) => button.style !== "cancel");
  if (actions.length !== 1) throw new Error("Expected a single confirm action");
  const action = actions[0];
  const text = [messageText(title, message), action.text].filter(Boolean).join("\n\n");
  if (window.confirm(text)) action.onPress?.();
  else buttons.find((button) => button.style === "cancel")?.onPress?.();
}

export const Alert = {
  alert(title: string, message?: string, buttons?: AlertButton[]) {
    if (!buttons?.length) {
      window.alert(messageText(title, message));
      return;
    }
    if (buttons.length === 1) {
      window.alert([messageText(title, message), buttons[0].text].filter(Boolean).join("\n\n"));
      buttons[0].onPress?.();
      return;
    }
    confirmAction(title, message, buttons);
  },
};
