# Workflow 架构与维护边界

## 服务端职责

Relay 复用 Codex Session/Thread/Turn，不创建独立 Agent 执行引擎。原 Workflow Store 对外接口由 workflow-light-store.ts 组装；同一 DB、事务以及原有状态机规则不变。

- store-migrations：DDL、幂等升级和重启后不确定回执恢复。
- store-support / store-roles：共享类型、工作区身份及输入引用校验、角色与模板约束。
- store-templates：模板草稿、发布版本、归档及引用。
- store-preflight：启动前检查、冻结输入、实例创建。
- store-queries / store-events：只读实例投影、历史与事件记录。
- store-execution-core：事务内候选确认、阶段推进、真实执行预留。注入 fan-out 端口，不直接管理数据库连接。
- store-fanout：任务清单、并发/共用会话分配、汇总及单项返工。
- store-review-reservation / store-reviews / store-attempts：审核预留、原生回执、审批和核对；复用核心阶段转换。
- store-collaboration / store-clarification：待确认事项、原会话补充及明确提交。
- store-manual-script / store-run-controls / store-revisions：人工/脚本、实例生命周期、修订影响范围。
- store-storage / storage-capacity：容量和历史索引统计、写入前可用磁盘空间检查，不自动删除。

模块通过显式工厂端口共享同一 DB；事务内方法使用调用方传入的 Tx，不重新开启嵌套事务。运行时依赖保持无环；不从业务仓储反向引用 HTTP 或 BOT Runtime。新增可选存储只读 API 不改变原审批、状态机、工作流协议及数据库 schema。

## 客户端

WorkflowRunDetail 是页面容器；useWorkflowRunDetailController 管理同一份查询、导航、选择、操作状态和缓存刷新。workflow-run-commands 将写操作绑定到已展示的实例及 revision，修订沿用已审核的 preview revision，不替换为当前值。

页面分为：阶段导航/概览、实例设置及文件、当前节点任务、人工/脚本操作、成果、审核操作及审核证据、历史。各组件以明确的输入和回调复用现有 BotPage、BotRow、ArtifactPreview、WorkflowArtifactScreen、StageHistory 等。自由/BOT/Group/Pipeline 关联会话继续通过既有 BotChatScreen、ChatComposer、真实 Thread 导航；没有新造会话执行器。页面和组件不得直接调用 Workflow 写 API，控制器是统一入口。

## 成果管理

实例「工作区文件」按需查询成果索引统计：原始材料引用、输出文件、历史独有文件、已验收文件、补充材料及受管文件逻辑字节数。以 snapshotPath 去重，聚合重复引用不重复计数；历史与已验收可能有交集，不应将子集相加。空间是工作区文件系统可用容量，逻辑统计不是 APFS 物理分配量，也不扫描项目的无关文件。磁盘容量检查失败时保留既有写入失败处理；不解除文件大小、路径、哈希和权限校验。

保持已有每次快照 30 文件、128 MiB，人工上传单文件 4 MiB、合计 8 MiB。历史版本保持可按阶段查看；归档是业务状态，不是删除。已验收、历史审核及仍被其他成果引用的快照不得自动清除。若后续确需进行清理，先以引用核验生成清单，并由用户确认政策及操作；普通模式不声称强隔离。严格隔离和复杂 DAG 仍后置。

## 质量门禁

scripts/workflow-architecture.test.mjs 检查服务端模块运行时无环、仓储不依赖 HTTP/Runtime，及页面组件不直接引入变更 API；改动应保持原测试、原生交互及真实会话记录。禁止以文件行数代替代码职责和行为验证。

### 独立复审后的整改

- 状态展示函数移动至纯 presentation helper，页面不反向引用首页；架构门禁覆盖 Workflow 目录全部静态运行时依赖（包括 re-export）。
- 历史成果入口只展示实际索引中的历史 attempt ID；通用运行历史仍显示全部尝试，支持多任务当前版本标识。
- 存储摘要用短只读一致性事务读取记录，JSON 解析和容量查询在事务外进行；真实查询错误可重试，旧版本 404 保持原文件页。
- 控制器内部状态不直接暴露给页面，按 page、实例设置/文件、阶段外壳及各执行子面板生成精确的 view-model 端口，读写状态和命令仍由单一拥有者管理。
