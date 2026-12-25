# Changelog — T3 Code Ignorance Edition (Custom Frontend)

本项目遵循纯前端定制架构（仅修改 `apps/web`，不修改 `apps/server`、`packages/contracts`、`apps/desktop`、`apps/mobile` 或 Electron Bridge）。

## v0.8.5-ade（上游基线 v0.1.18-nightly.20261222.6627）
- **任务编排与审查合并**：顶部新增 5 张 KPI 概览卡片与整体进度条栏，任务卡片补充模型与推理强度标签、已完成绿角标与空列快捷添加；任务详情改为居中弹出式弹框，避免挤压原始看板布局；审查中心合并进任务详情，手动创建的会话发消息后自动纳管为任务，支持多端同步完成与重开状态。
- **项目与模型选择**：编排页的新建任务、项目筛选与底部快速发起栏均支持直接选择或添加项目；底部快速发起栏新增模型与推理强度选择，发送时同步写入新会话草稿。
- **多账号用量独立显示**：同类智能体存在多个账号时，侧栏、用量页、模型选择器与活动中心改为按独立账号分别展示剩余额度、重置时间、低额度告警与读取失败提示，不再合并平均值。
- **系统浏览器与回复草稿**：线程服务地址与 HTML/PDF 预览支持一键在系统默认浏览器打开；看板决策条的回复草稿在离开看板后保留，切换项目或处理完成后清除过期提示。
- **无障碍与玻璃样式**：修复降低透明度下深色输入框、按钮与开关滑块的可读性，以及输入框出错边框和供应商嵌套设置组阴影。

## v0.8.4-ade（上游基线 v0.1.18-nightly.20261222.6627）
- **上游同步**：自定义前端移到上游 `28f2c2db5c`（v0.1.18-nightly.20261222.6627），翻译目录合入上游新增词条，补丁序列为 10 个。
- **会话来源**：点击发送者名称即可直接打开对应会话，原来的「打开会话」按钮移除；来自其他环境的消息仍显示环境名称；来源环境未知时，父会话可以经当前主机打开。
- **排队消息**：消息中的模型引用显示为模型标签；只读权限下的限制保留。
- **其他**：已保存视图、机器负载、分支命名和模型筛选跟随上游更新；设置页显示的上游基线更新为 6627。

## v0.8.3-ade（上游基线 v0.1.18-nightly.20261220.6546）
- **输入框高亮**：命令（如 `/goal`、`/side`、`/model`）、技能、模型、文件、图片和 MCP 名称各有颜色与底色，和普通文字区分；深浅色主题均适配，发送的文本不变。
- **工作流状态**：筛选或主机更新延迟时，待办的回复与审批状态保持稳定；快速发问只追加到对应项目的草稿；切换看板与拓扑后刷新仍回到原视图。
- **编辑与权限**：重命名标签和终端时，未确认的输入法候选不会被保存；只读环境显示权限提示并隐藏排队消息的操作；切到后台时立即保存草稿。
- **界面修复**：预览地址栏的未提交内容不再串到其他标签；新建任务失败时在弹窗内显示原因；修正问题页与工作流筛选框的玻璃样式。

## v0.8.2-ade（上游基线 v0.1.18-nightly.20261220.6546）
- **上游同步**：自定义前端移到上游 `4c66f86f10`（v0.1.18-nightly.20261220.6546），翻译目录合入上游新增词条。
- **附件按钮**：上游新增的「添加密钥」菜单与自定义的焦点保持逻辑合并，连接状态切换后焦点仍回到附件按钮。
- **其他**：设置页显示的上游基线更新为 6546。

## v0.8.1-ade（上游基线 v0.1.18-nightly.20261220.6517）
- **上游同步**：自定义前端移到上游 `3f4e5a2182`（v0.1.18-nightly.20261220.6517），补丁序列重排为 4 个。
- **决策条**：任务编排顶部的决策条逐条列出每个会话的全部待批准和待回答请求；「恢复已隐藏」「恢复已推迟」只恢复当前看板显示过的卡片，不再影响其他项目；回复草稿按请求保存，隐藏卡片后草稿和提交中的状态保留。
- **其他修复**：预览栏的配置名徽标按文字方向显示；设置页显示的上游基线更新为 6517；清理任务编排中未使用的引用。

## v0.8.0-ade (Phase 8 — Agent Productivity & Experience / Liquid Glass 4.0 WebGL2 — `PASSED`)
- **OneMoreThink WebGL2 光学渲染引擎接入（MIT，Commit `ce60ac1563`，零新增 npm 依赖）**：
  - 在 [liquid-glass-ui/](src/workspace/liquid-glass-ui/UPSTREAM_SOURCE.md) 原样复用共享单 WebGL2 Context 渲染引擎（`engine.ts`、`dom-snapshot.ts`、`glass-layer.tsx`、`glass-lens.tsx`、`glass-popup.tsx`、`glass-card.tsx`），通过 [T3LiquidGlassAdapter.tsx](src/workspace/liquid-glass-ui/T3LiquidGlassAdapter.tsx) 实现 WebGL2 优先、DPR 感知动态 SVG `<feDisplacementMap>` 回退、CSS 基础降级的三级互斥体系（严防滤镜叠加）。
  - 完成核心组件 WebGL2 光学材质适配：Usage 顶部悬浮工具栏 + 全站分段 `ToggleGroup`（`<T3GlassLens>` 放大折射滑动透镜）、Chat Floating Composer、左侧固定图标栏（含连续滑动指示胶囊）、模型思考强度拉伸折射滑杆（`ModelEffortSlider`）、`Switch` 玻璃滑块、`ActivityCenterPopover` 液态筛选栏、设置页分段透镜与可交互 WebGL2 对比试验台（[OpticalRefractionBench.tsx](src/workspace/OpticalRefractionBench.tsx)）。
  - Usage KPI、趋势图、环形图、代码、终端（`.xterm`）与 Diff 保持清晰实底（`backdropFilter: none`），并提供真实图表可拖动「光学透镜」验真工具；切回 `T3 Flat` 后 `glassHostsAfterFlat = 0`、`glassReadyAfterFlat = 0`、`svgFiltersAfterFlat = 0`。
- **总览个性化与左侧栏精简**：总览（`/home`）新增 `Running` / `Spaces` 区块显示开关并持久化；移除左侧固定栏底部重复的侧边栏折叠按钮。
- **任务编排融合多机拓扑画布（参考 `Lxvi101/t3-grid`）**：将多机多智能体拓扑画布（[fleetGraph.ts](src/workspace/fleet/fleetGraph.ts)、[FleetPage.tsx](src/workspace/fleet/FleetPage.tsx)）合入 `/agent-board` 并全局统一更名为「任务编排」，支持「看板 / 拓扑画布」顶部分段切换、真实主机 CPU/RAM 负载（35s 过期保护）、同机血缘与跨机委派虚线、项目分组框、搜索保父上下文、节点拖拽持久化、固定卡片与底部托盘。
- **左侧栏 6 段圆角分段圆环用量指示器**：重构 [SidebarFooterQuotaPill.tsx](src/components/usage/SidebarFooterQuotaPill.tsx) 左侧纵向样式，默认展示 5h 剩余额度（6 段圆角分段圆环内嵌 Logo 与纯数值），单击切换周限额（7d），再次点击或失焦恢复 5h，双击进入 `/usage` 详情页。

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
