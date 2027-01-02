import { appText } from "@/lib/app-text";
import { useTheme } from "@/hooks/use-theme";
import { useSelector } from "@legendapp/state/react";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Alert, Pressable, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { ThemedText } from "@/components/themed-text";
import {
  AppBottomSheet,
  AppBottomSheetTextInput,
  SheetActionRow,
} from "@/components/ui/bottom-sheet";
import {
  activateComputer,
  addComputerAddress,
  getActiveComputer,
  getComputerProfilesSnapshot,
  removeComputer,
  removeComputerAddress,
  replaceComputerAddress,
  renameComputer,
  setComputerConnectionMode,
  subscribeComputerProfiles,
  type ComputerProfile,
} from "@/lib/computer-profiles";
import { computerAddressType } from "@/lib/computer-addresses";
import { pairWithQrPayload } from "@/lib/codex-relay-api";
import { chatStore$ } from "@/state/chat-store";

type Editor = { kind: "name" | "address"; computer: ComputerProfile; previousAddress?: string };

export function ComputerSettings() {
  const theme = useTheme();
  const snapshot = useSyncExternalStore(
    subscribeComputerProfiles,
    getComputerProfilesSnapshot,
    getComputerProfilesSnapshot,
  );
  const active = getActiveComputer();
  const connection = useSelector(() => chatStore$.connection.get());
  const [managedId, setManagedId] = useState<string>();
  const managed = snapshot.computers.find((c) => c.id === managedId);
  const [adding, setAdding] = useState(false);
  const [pairingLink, setPairingLink] = useState("");
  const [approvalCode, setApprovalCode] = useState<string>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [cameraVisible, setCameraVisible] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();
  const [editor, setEditor] = useState<Editor>();
  const [value, setValue] = useState("");
  const [replaceId, setReplaceId] = useState<string>();
  const pending = useRef<AbortController | undefined>(undefined);
  const addingRef = useRef(false);

  function closePairing() {
    pending.current?.abort();
    pending.current = undefined;
    addingRef.current = false;
    setAdding(false);
    setCameraVisible(false);
    setBusy(false);
    setApprovalCode(undefined);
    setError(undefined);
    setPairingLink("");
    setReplaceId(undefined);
  }

  useEffect(
    () => () => {
      pending.current?.abort();
    },
    [],
  );
  const pairRef = useRef(pair);
  pairRef.current = pair;
  useEffect(() => {
    if (!adding) return;
    const listener = CameraView.onModernBarcodeScanned((result) => {
      if (!addingRef.current || pending.current || result.type !== "qr") return;
      void CameraView.dismissScanner().catch(() => undefined);
      void pairRef.current(result.data);
    });
    return () => listener.remove();
  }, [adding]);

  function openPairing(replaceComputerId?: string) {
    setManagedId(undefined);
    setReplaceId(replaceComputerId);
    addingRef.current = true;
    setAdding(true);
  }

  async function pair(link: string) {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError(undefined);
    setCameraVisible(false);
    try {
      await pairWithQrPayload(link, {
        signal: controller.signal,
        replaceComputerId: replaceId,
        onApprovalCode: (code) => {
          if (!controller.signal.aborted) setApprovalCode(code);
        },
      });
      if (!controller.signal.aborted) closePairing();
    } catch (caught) {
      if (!controller.signal.aborted) {
        setError(
          caught instanceof Error ? caught.message : appText("配对失败。", "Pairing failed."),
        );
        setBusy(false);
        setApprovalCode(undefined);
      }
    } finally {
      if (pending.current === controller) pending.current = undefined;
    }
  }

  async function scan() {
    const allowed = permission?.granted || (await requestPermission()).granted;
    if (!allowed) {
      setError(
        appText("请允许相机访问或粘贴配对链接。", "Allow camera access or paste the pairing link."),
      );
      return;
    }
    if (CameraView.isModernBarcodeScannerAvailable) {
      try {
        await CameraView.launchScanner({ barcodeTypes: ["qr"] });
        return;
      } catch {}
    }
    setCameraVisible(true);
  }

  function attempt(action: () => void) {
    try {
      action();
      setError(undefined);
    } catch (caught) {
      Alert.alert(
        appText("无法更新电脑", "Could not update computer"),
        caught instanceof Error ? caught.message : appText("请重试。", "Try again."),
      );
    }
  }
  function edit(next: Editor, text = "") {
    setManagedId(undefined);
    setValue(text);
    setEditor(next);
  }
  function saveEdit() {
    if (!editor) return;
    attempt(() => {
      if (editor.kind === "name") renameComputer(editor.computer.id, value);
      else {
        if (editor.previousAddress)
          replaceComputerAddress(editor.computer.id, editor.previousAddress, value);
        else addComputerAddress(editor.computer.id, value);
      }
      setEditor(undefined);
      setManagedId(editor.computer.id);
    });
  }
  function confirmRemoval(computer: ComputerProfile) {
    Alert.alert(
      appText("移除此电脑？", "Remove computer?"),
      appText(
        `从本设备移除 ${computer.name} 的配对及本地会话状态？Mac 上的任务会继续运行。`,
        `Remove ${computer.name} and its pairing and local chat state from this phone? Tasks on the Mac keep running.`,
      ),
      [
        { text: appText("取消", "Cancel"), style: "cancel" },
        {
          text: appText("移除", "Remove"),
          style: "destructive",
          onPress: () => {
            setManagedId(undefined);
            removeComputer(computer.id);
          },
        },
      ],
    );
  }

  return (
    <View style={styles.section}>
      <ThemedText type="small" themeColor="textSecondary">
        {appText("电脑", "Computers")}
      </ThemedText>
      <View style={styles.panel}>
        {snapshot.computers.map((computer) => {
          const selected = computer.id === active?.id;
          return (
            <View key={computer.id} style={[styles.computer, selected && styles.selected]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Use ${computer.name}`}
                onPress={() => activateComputer(computer.id)}
                style={styles.copy}
              >
                <ThemedText type="smallBold" numberOfLines={1}>
                  {computer.name}
                </ThemedText>
                <ThemedText type="code" themeColor="textSecondary" numberOfLines={1}>
                  {computer.activeUrl}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {selected
                    ? connection === "connected"
                      ? appText("已连接", "CONNECTED")
                      : connection === "checking"
                        ? appText("连接中", "CHECKING")
                        : appText("离线", "OFFLINE")
                    : appText("已保存", "SAVED")}
                  {selected
                    ? ` · ${computer.connectionMode === "auto" ? appText("自动选择", "Automatic") : appText("固定地址", "Fixed address")}`
                    : ""}
                </ThemedText>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Manage ${computer.name}`}
                onPress={() => setManagedId(computer.id)}
                style={styles.button}
              >
                <ThemedText type="smallBold">{appText("管理", "Manage")}</ThemedText>
              </Pressable>
            </View>
          );
        })}
        <SheetActionRow
          icon="newChat"
          title={appText("添加电脑", "Add computer")}
          accessibilityLabel={appText("添加电脑", "Add computer")}
          subtitle={appText("扫描二维码或粘贴配对链接", "Scan a QR code or paste a pairing link")}
          onPress={() => openPairing()}
        />
      </View>

      <AppBottomSheet
        visible={!!managed}
        title={managed?.name ?? appText("电脑", "Computer")}
        onClose={() => setManagedId(undefined)}
      >
        {managed ? (
          <>
            {managed.id !== active?.id ? (
              <SheetActionRow
                icon="check"
                title={appText("使用此电脑", "Use this computer")}
                accessibilityLabel={appText("使用此电脑", "Use this computer")}
                onPress={() => {
                  activateComputer(managed.id);
                  setManagedId(undefined);
                }}
              />
            ) : null}
            <SheetActionRow
              icon="refresh"
              title={appText("自动选择地址", "Automatic address selection")}
              subtitle={appText(
                "优先局域网，其次 Tailscale，再使用公网",
                "LAN first, then Tailscale, then public",
              )}
              selected={managed.connectionMode === "auto"}
              accessibilityLabel={appText("使用自动地址选择", "Use automatic address selection")}
              onPress={() => setComputerConnectionMode(managed.id, "auto")}
            />
            {managed.addresses.map((address) => (
              <View key={address}>
                <SheetActionRow
                  icon="web"
                  title={appText(
                    `${computerAddressType(address)} 地址`,
                    `${computerAddressType(address)} address`,
                  )}
                  subtitle={address}
                  subtitleNumberOfLines={2}
                  selected={managed.activeUrl === address}
                  accessibilityLabel={`Use fixed address ${address}`}
                  onPress={() => setComputerConnectionMode(managed.id, "manual", address)}
                />
                <View style={styles.addressActions}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Edit ${address}`}
                    onPress={() =>
                      edit(
                        { kind: "address", computer: managed, previousAddress: address },
                        address,
                      )
                    }
                  >
                    <ThemedText type="small">{appText("编辑", "Edit")}</ThemedText>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${address}`}
                    onPress={() => attempt(() => removeComputerAddress(managed.id, address))}
                  >
                    <ThemedText type="small" themeColor="textSecondary">
                      {appText("移除", "Remove")}
                    </ThemedText>
                  </Pressable>
                </View>
              </View>
            ))}
            <SheetActionRow
              icon="newChat"
              title={appText("添加地址", "Add address")}
              accessibilityLabel={appText("添加服务地址", "Add server address")}
              onPress={() => edit({ kind: "address", computer: managed })}
            />
            <SheetActionRow
              icon="newChat"
              title={appText("重命名", "Rename")}
              accessibilityLabel={appText("重命名电脑", "Rename computer")}
              onPress={() => edit({ kind: "name", computer: managed }, managed.name)}
            />
            {!managed.serverPublicKey ? (
              <SheetActionRow
                icon="refresh"
                title={appText("重新配对", "Pair again")}
                subtitle={appText(
                  "审批后替换迁移的配对",
                  "Replace this migrated pairing after approval",
                )}
                accessibilityLabel={appText("替换迁移的配对", "Replace migrated pairing")}
                onPress={() => openPairing(managed.id)}
              />
            ) : null}
            <SheetActionRow
              icon="archive"
              title={appText("移除电脑", "Remove computer")}
              accessibilityLabel={appText("移除电脑", "Remove computer")}
              onPress={() => confirmRemoval(managed)}
            />
          </>
        ) : null}
      </AppBottomSheet>

      <AppBottomSheet
        visible={!!editor}
        title={
          editor?.kind === "name"
            ? appText("重命名电脑", "Rename computer")
            : appText("服务地址", "Server address")
        }
        onClose={() => {
          setEditor(undefined);
          setManagedId(editor?.computer.id);
        }}
      >
        <AppBottomSheetTextInput
          value={value}
          onChangeText={setValue}
          style={styles.input}
          accessibilityLabel={
            editor?.kind === "name"
              ? appText("电脑名称", "Computer name")
              : appText("服务地址", "Server URL")
          }
          autoCapitalize="none"
          autoCorrect={false}
          placeholder={
            editor?.kind === "name"
              ? appText("电脑名称", "Computer name")
              : "https://host.example.com:18787"
          }
          placeholderTextColor={theme.textSecondary}
        />
        <SheetActionRow
          icon="check"
          title={appText("保存", "Save")}
          accessibilityLabel={appText("保存电脑设置", "Save computer changes")}
          onPress={saveEdit}
        />
      </AppBottomSheet>

      <AppBottomSheet
        visible={adding}
        title={appText("添加电脑", "Add computer")}
        onClose={closePairing}
      >
        {approvalCode ? (
          <View style={styles.approval}>
            <ThemedText type="small">
              {appText(
                "在要添加的 Mac 上确认此验证码：",
                "Approve this code on the Mac you are adding:",
              )}
            </ThemedText>
            <ThemedText type="code">{approvalCode}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {appText(
                "等待审批，成功前保留当前配对。",
                "Waiting for approval. Your current pairing is kept until this succeeds.",
              )}
            </ThemedText>
          </View>
        ) : (
          <>
            <AppBottomSheetTextInput
              value={pairingLink}
              onChangeText={setPairingLink}
              style={styles.input}
              accessibilityLabel={appText("配对链接", "Pairing link")}
              autoCapitalize="none"
              autoCorrect={false}
              editable={!busy}
              placeholder="codex-relay://pair..."
              placeholderTextColor={theme.textSecondary}
            />
            <SheetActionRow
              icon="check"
              title={
                busy
                  ? appText("连接中…", "Connecting…")
                  : appText("使用链接配对", "Pair using link")
              }
              accessibilityLabel={appText("使用链接配对", "Pair using link")}
              disabled={busy || !pairingLink.trim()}
              onPress={() => void pair(pairingLink)}
            />
            <SheetActionRow
              icon="attach"
              title={appText("扫描二维码", "Scan QR code")}
              accessibilityLabel={appText("扫描电脑二维码", "Scan computer QR code")}
              disabled={busy}
              onPress={() => void scan()}
            />
            {cameraVisible ? (
              <CameraView
                style={styles.camera}
                barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
                onBarcodeScanned={({ data }) => {
                  if (!pending.current) void pair(data);
                }}
              />
            ) : null}
          </>
        )}
        {error ? (
          <ThemedText type="small" style={styles.error}>
            {error}
          </ThemedText>
        ) : null}
        <SheetActionRow
          icon="back"
          title={appText("取消", "Cancel")}
          accessibilityLabel={appText("取消配对", "Cancel pairing")}
          onPress={closePairing}
        />
      </AppBottomSheet>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  section: { gap: 12 },
  panel: {
    backgroundColor: theme.backgroundElement,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: theme.backgroundElement,
    padding: 12,
    gap: 10,
  },
  computer: { flexDirection: "row", alignItems: "center", borderRadius: 12, padding: 12, gap: 10 },
  selected: {
    backgroundColor: theme.successSoft,
    borderColor: theme.successBorder,
    borderWidth: 1,
  },
  copy: { flex: 1, gap: 5 },
  button: { padding: 10 },
  addressActions: { flexDirection: "row", gap: 24, paddingLeft: 54, paddingBottom: 12 },
  input: {
    color: theme.text,
    backgroundColor: theme.backgroundInput,
    borderRadius: 10,
    padding: 14,
    marginVertical: 12,
    fontSize: 15,
  },
  approval: { gap: 16, paddingVertical: 16 },
  camera: { height: 240, borderRadius: 12, overflow: "hidden" },
  error: { color: theme.danger, padding: 12 },
}));
