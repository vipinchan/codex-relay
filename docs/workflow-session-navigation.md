# V1.5.0 Session entry ownership (2026-12-30, owner-approved)

The UI is task-centric, the runtime remains Session-centric. The Sessions tab lists free Codex threads only (including the desktop sidebar); only an explicit nonempty search includes managed sessions. Native thread IDs are deduplicated using existing BOT session bindings; a missing binding index does not silently classify managed threads as free. Clearing search restores the free inbox. Existing project/time grouping, paging, workspace preview and creation are reused.

BOT list rows on mobile and desktop resolve the newest **independent** direct conversation for the selected role by updatedAt, excluding Group and Pipeline. No history opens the role profile; a load error is not treated as no history. Archived role opens the profile. Role configuration remains reachable via the conversation title/settings and associated BOT link. The independent BOT detail/history and search exclude managed sessions. Group members and Pipeline attempts/reviewers remain navigable from their own Workflow Run. Global search retains the original Thread and association. No new storage, migrations, or execution logic.

Acceptance: free default; no redundant source controls; cross-source search; newest independent BOT even with unordered history, no independent history -> profile; Workflow sessions not in BOT history; original workflow and gate behavior; mobile and desktop parity. PRD and interactive prototype V1.5.0 are in the local project management deliverables; prior V1.4.9 is preserved.

## Desktop shell consistency (owner screenshot feedback, 2026-12-30 23:00)

BOT is the approved visual reference. All four desktop root tabs use DesktopWorkspaceShell: one safe-area reservation for the native titlebar (add only missing minimum inset), identical brand/header positioning, shared sidebar width/collapse state in the existing desktop navigation provider, compact footer/rail and main surface. Session resize updates the shared width, not a separate module sidebar. Each module supplies its own content and primary actions. Settings uses the same shell and retains all existing settings sections, with optional category navigation on desktop. Mobile/iPad paths remain unchanged. No runtime/API or session ownership changes. Acceptance: actual macOS window controls do not obscure brand/actions, same sidebar and tab positions across all four, collapse/expand survives tab switch, existing content remains usable.

### 桌面详情常驻侧栏（2026-12-31）

以「会话」入口为基准，BOT 和 Workflow 的会话、角色/模板/实例及相关详情保留本模块的左侧栏和底部四入口，右侧展示真实详情路由；侧栏宽度与折叠状态在根导航共享。复用当前路由与原生会话 ID，不增加会话或改动执行引擎。窄屏继续全屏页面。

2026-12-31 08:12 反馈修正：BOT 列表点击不再 push/replace 整页路由。与自由会话相同，桌面主页内以选中 BOT 的右侧面板状态渲染原会话或无历史时角色详情，左侧组件不卸载、不重建，搜索/滚动/折叠状态保留，选中项高亮。快速点击以最新请求为准；移动路由不变。

### Workflow 桌面分类及右侧联动（2026-12-31）

左侧三类：全部（Pipeline + Group）、工作流（仅 Pipeline）、群组协作（仅 Group）。右侧保留实例/模板切换、筛选、对应新建及列表/看板；实例和模板均遵循所选分类。点击分类返回同一工作区列表；打开 Pipeline/Group、模板、创建、节点会话、会话配置及成果详情通过右侧内容导航栈展示，复用原有页面、实际 ID 和后端，返回不重建左侧。窄屏仍走原路由；跨模块链接仍可进入原模块。
