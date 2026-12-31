import {
  Archive,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowRightToLine,
  ArrowUp,
  Asterisk,
  Atom,
  Bot,
  Workflow,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  CircleAlert,
  CircleCheck,
  Copy,
  ExternalLink,
  File,
  FileDiff,
  Folder,
  Gem,
  GitBranch,
  GitPullRequest,
  Globe,
  Hand,
  Image,
  Laptop,
  LoaderCircle,
  LogOut,
  Menu,
  Mic,
  MoreHorizontal,
  PanelRightClose,
  PanelRightOpen,
  PanelLeftClose,
  PanelLeftOpen,
  Pin,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  Shell,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Square,
  SquarePen,
  Terminal,
  Trash2,
  Upload,
  Users,
  X,
  Zap,
} from "lucide-react-native";
import type { ComponentProps, ComponentType } from "react";

export type AppIconName =
  | "agentAsterisk"
  | "agentAtom"
  | "bot"
  | "workflow"
  | "users"
  | "agentGem"
  | "agentShell"
  | "archive"
  | "attach"
  | "branch"
  | "closeMenu"
  | "chevronRight"
  | "check"
  | "clock"
  | "controls"
  | "copy"
  | "down"
  | "expand"
  | "externalLink"
  | "fast"
  | "file"
  | "fileDiff"
  | "folder"
  | "goal"
  | "web"
  | "menu"
  | "moreHorizontal"
  | "model"
  | "newChat"
  | "newThread"
  | "permissions"
  | "permissionsAuto"
  | "permissionsDefault"
  | "permissionsFull"
  | "pin"
  | "preview"
  | "previewHide"
  | "pullRequest"
  | "refresh"
  | "rewind"
  | "running"
  | "search"
  | "send"
  | "sendToLine"
  | "sidebarHide"
  | "sidebarShow"
  | "back"
  | "forward"
  | "settings"
  | "signOut"
  | "stop"
  | "terminal"
  | "trash"
  | "up"
  | "upload"
  | "voice"
  | "warning"
  | "workspace"
  | "x";

type LucideComponent = ComponentType<ComponentProps<typeof Search>>;

const iconComponents: Record<AppIconName, LucideComponent> = {
  agentAsterisk: Asterisk,
  agentAtom: Atom,
  bot: Bot,
  workflow: Workflow,
  users: Users,
  agentGem: Gem,
  agentShell: Shell,
  archive: Archive,
  attach: Image,
  branch: GitBranch,
  check: Check,
  clock: Clock,
  closeMenu: Menu,
  chevronRight: ChevronRight,
  controls: SlidersHorizontal,
  copy: Copy,
  down: ArrowDown,
  expand: ChevronDown,
  externalLink: ExternalLink,
  fast: Zap,
  file: File,
  fileDiff: FileDiff,
  folder: Folder,
  goal: CircleCheck,
  web: Globe,
  menu: Menu,
  moreHorizontal: MoreHorizontal,
  model: Sparkles,
  newChat: SquarePen,
  newThread: Plus,
  permissions: Shield,
  permissionsAuto: Zap,
  permissionsDefault: Hand,
  permissionsFull: ShieldCheck,
  pin: Pin,
  preview: PanelRightOpen,
  previewHide: PanelRightClose,
  pullRequest: GitPullRequest,
  refresh: RefreshCw,
  rewind: RotateCcw,
  running: LoaderCircle,
  search: Search,
  send: ArrowUp,
  sendToLine: ArrowRightToLine,
  sidebarHide: PanelLeftClose,
  sidebarShow: PanelLeftOpen,
  back: ArrowLeft,
  forward: ArrowRight,
  settings: Settings,
  signOut: LogOut,
  stop: Square,
  terminal: Terminal,
  trash: Trash2,
  up: ArrowUp,
  upload: Upload,
  voice: Mic,
  warning: CircleAlert,
  workspace: Laptop,
  x: X,
};

type IconProps = Omit<ComponentProps<typeof Search>, "color"> & {
  name: AppIconName;
  tintColor?: string;
};

function Icon({ name, size = 16, tintColor, strokeWidth = 2, ...props }: IconProps) {
  const Component = iconComponents[name];
  return <Component color={tintColor} size={size} strokeWidth={strokeWidth} {...props} />;
}

export { Icon };
