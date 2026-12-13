# Changelog — T3 Code Ignorance Edition (Custom Frontend)

本项目遵循纯前端定制架构（仅修改 `apps/web`，不修改 `apps/server`、`packages/contracts`、`apps/desktop`、`apps/mobile` 或 Electron Bridge）。

## v0.7.0-ade (Phase 7 — Product Maturity & Daily Driver)
- **常驻左侧窄图标导航栏（`WorkspaceNavRail`）**：固定在窗口最左侧 44px（`fixed left-0 z-30`），集成首页（带实时 Needs You 红点角标）、项目空间、任务看板、审查中心、PR、问题、用量与底部设置，支持在设置中独立开关并在禁用时回退到底部齿轮菜单。
- **桌面端布局防遮挡修复**：展开/折叠/拖拽侧边栏时严格避让左侧 44px 图标栏无叠加；侧边栏收起时自定义页面顶栏自动避让 macOS 红绿灯与展开按钮。
- **页面顶栏减噪**：移除 Home / Spaces / Review Center 顶栏与左侧导航栏重复的跳转按钮。
- **非敏感配置备份**：新增 [workspaceBackup.ts](src/workspace/workspaceBackup.ts)（严格白名单导出/校验导入 UI Style、扩展开关与 Agent Harness，绝不含会话或凭证），在设置页提供一键复制配置 JSON。

## v0.6.0-ade (Phase 6 — Release Engineering & Continuous Integration)
- **Composer 草稿保护**：[ReviewCenterPage.tsx](src/workspace/ReviewCenterPage.tsx) 发送反馈到目标会话前检测已有未发送草稿，提供「追加 / 替换 / 取消」确认条，杜绝静默覆盖。
- **自定义前端版本信息**：新增 [buildMeta.ts](src/workspace/buildMeta.ts)，在设置页低侵入展示版本、上游基线与回退路径。
- **工程化维护工具链**：落盘可版本化的 [t3c.candidate.sh](release-engineering/t3c.candidate.sh)、[test-t3c-candidate.sh](release-engineering/test-t3c-candidate.sh)、[quality-gate.sh](release-engineering/quality-gate.sh) 与 [ci-patch-verify.candidate.yml](release-engineering/ci-patch-verify.candidate.yml)。

## v0.5.0-ade (Phase 5 — Frontend Excellence & Sustainable Evolution)
- 新增独立扩展开关（[extensionRegistry.ts](src/workspace/extensionRegistry.ts)），禁用仅隐藏入口不删数据。
- 将 Agent Harness 规则、验收清单与尝试预算注入 Agent Board 真实执行 Prompt。
- 打通 Review Center -> 原生 Lexical Composer 发送闭环。
- 优化 Liquid Glass 合成层性能：移除滚动卡片逐卡 `backdrop-filter`，240 帧实测回到 60Hz 满帧（`P50 16.7ms / P95 17.5ms / 0% 掉帧`）。

## v0.4.0-ade (Phase 4 — Agent Harness & Control Plane)
- 双视觉体系 2.0：新增 `reducedMotion` 与独立 `iMessage` 对话气泡风格。
- Home 决策队列 2.0：支持事项类型/项目筛选、`1h` 定时稍后提醒与一键唤醒；修复活动中心徽标与「全部」计数同步。
- Agent Harness 三级继承（Global -> Project -> Task）、Spaces 2.0 Catch-up 摘要、Review Center（`/review-center`）与 Usage 页 Project Pulse。

## v0.3.0-ade (Phase 3 — Adaptive Agent Workspace)
- 建立 `T3 Flat` / `Liquid Glass` 独立双视觉体系、Home 决策工作台（`/home`）与 Spaces 持久化项目空间（`/spaces`）。

## v0.2.0-ade (Phase 2 — Multi-Agent Orchestration 2.0 & Unified Activity Center)
- 升级 Agent Board 五阶段工作流与交接摘要提取；合并侧边栏顶部统一活动中心并修复去重、徽标可读性与 z-index 问题；将侧边栏「稍后处理」置顶。

## v0.1.0-ade (Phase 1 — Audit & P0 Fixes)
- 修复今日用量窗口、连续活跃天数、配额胶囊国际化与任务看板状态稳定性。

---

## 回退指南（Restore Bundled Frontend）
- 如需立即切回 T3 Code 官方内置前端，在桌面端点击菜单：`View -> Restore Bundled Frontend`。该操作不会影响任何用户会话、项目或数据库。
- 宿主机 60 分钟长稳内存监测建议：在独立隔离窗口打开 `http://localhost:5733` 并使用 Chrome DevTools Performance / Memory Monitor 记录 60 分钟 JS Heap 与 DOM 节点趋势（单次短会话内不以模拟定时器伪造 60 分钟驻留结果）。
