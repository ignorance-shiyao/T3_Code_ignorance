# T3 Code Custom Frontend (ADE) Roadmap

## 1. Architecture & Upstream Compatibility Boundary

- **Upstream baseline (`UPSTREAM`)**: `561a03aee5f1a6ce9889d5f455a1261ee071ce4f` (`pingdotgg/t3code`)
- **Patch repository**: `https://github.com/ignorance-shiyao/T3_Code_ignorance` (`UPSTREAM` + `patches/` + `t3c.sh`)
- **Change boundary**: 100% of custom changes live under `apps/web`. Zero modifications to `apps/server`, `packages/contracts`, or wire protocols.
- **Protocol limitations (explicitly documented, never faked)**:
  - Unattended server-side multi-stage DAG execution across browser close requires `apps/server` orchestration changes and is intentionally out of scope. All Agent Board states are derived from real `OrchestrationV2ShellThreadStatus` and thread projections.
  - Provider subscription quota windows, token counts, and cost estimates remain strictly per-provider from real server telemetry.

## 2. Phase 1 & Phase 2 Progress

### Phase 1 (Completed)
- [x] Audited 87 customized files on `custom` branch.
- [x] Unified `SidebarFooterQuotaPill` today window (`makeTodayHourlyUsageWindow`), 182d refresh, `QuotaResetCelebration` callback stability, window key uniqueness, and theme-aware heatmap colors.
- [x] Fixed `UsagePage` narrow-screen custom date popover, corrupted persisted date fallback (`isValidIsoDay`), `All`/`Custom` heatmap window branching, shared `computeTrailingStreak`, and `DualAreaChart` hover alignment / label deduplication.
- [x] Eliminated `AgentBoardPage` `Atom.family(snapshot)` memory leak, fixed 7-day completion trend, KPI counts, workflow step progress (`activeWorkflowStepIndex`), drag target validation (`canDropBoardTask`), running turn interrupt, task search/sort, `EmbeddedRunHistory` status/error/step-spin handling, and `BoardModelChip` custom model/effort resolution.
- [x] Moved the sidebar `Snoozed` shelf to the very top (`Sidebar.tsx`, `Sidebar.logic.ts`, `Sidebar.drag.ts`).

### Phase 2 (Completed)
- [x] **P0-1 Multi-Agent Orchestration 2.0**:
  - Decomposed `AgentBoardPage.tsx` by extracting `boardWorkflow.ts` (115 lines) and `BoardDatePicker.tsx` (154 lines); reduced `AgentBoardPage.tsx` from 2,734 lines to ~2,650 lines while adding full Orchestration 2.0 features.
  - Expanded workflow roles to 5 (`plan`, `implementation`, `review`, `test`, `fix`) with 4 templates including `Plan + Build + Review + Test`, inline role switching, `+ Add stage` / remove stage, and drag reordering.
  - Implemented real **Stage Context Handoff** (`extractStageHandoffSummary` from `useThreadProjection`), one-click `Advance to <stage>`, editable handoff context, **Delivery Summary** strip (worktree isolation + attempt counter), and **Concurrency & Attempt Budget Guardrails** (`evaluateBoardBudget` with explicit override checkbox).
  - Fixed 5-column board horizontal overflow when the task details drawer is open (`overflow-x-auto` + `lg:min-w-[920px]`).
  - Verified end-to-end with real `Replay (dev)` provider: create task -> dispatch stage 1 -> real approval/streaming state -> real `Stop` interrupt -> `Blocked` state + retry ready.
- [x] **P0-2 Unified Top Activity Center**:
  - Built `activityCenter.logic.ts` + `ActivityCenterPopover.tsx`, merged the former standalone needs-you bell into a single unified notification bell next to the top sidebar search bar, aggregating Needs You, Running, Failed/Interrupted, and Low-Quota alerts with one-click navigation and sidebar filter toggle.
- [x] **P0-3 Performance & Rendering Hygiene**:
  - `UsagePage`: skipped redundant `collectPeriodExtras` passes when `showingLimits` is active (2 full bucket scans -> 0 on Limits tab); replaced legacy 2-column `UsageSkeleton` with matching 6-KPI + full-width chart skeleton to eliminate CLS.
  - `BoardModelPicker`: added non-intrusive low-quota warning badge (`<= 15%`) without auto-switching providers; enabled `preResolvedEntries` on `BoardModelChip`.
- [x] **P0-4 `t3c.sh` Patch Workflow Audit**:
  - Audited `origin/main:t3c.sh` (`apply`, `export`, `build`). Identified 4 operational risks to watch when upgrading `UPSTREAM`:
    1. `apply` overwrites `UPSTREAM` before `git am` succeeds (rollback needs `git checkout -- UPSTREAM` if aborted);
    2. `export` deletes `patches/*.patch` before `format-patch` and ignores uncommitted worktree edits;
    3. `apply` uses `git checkout -B custom "$base"`, which force-resets any local unexported commits on `custom`;
    4. `git push` over HTTPS OAuth fails if upstream history touches `.github/workflows/*` without `workflow` scope (use patch-only `origin/main` or SSH).
  - Confirmed 0 files modified outside `apps/web` (`git diff --stat 561a03aee5 -- ':!apps/web'` is empty).

### Phase 3 / P2 Backlog (Deferred)
- [ ] Converge remaining bespoke controls in `AgentBoardPage.tsx` (`BoardSelect`, raw `<textarea>`) onto `components/ui` primitives and split `CreateTaskModal` / `TaskDetails` into separate files.
- [ ] Server-side durable multi-agent DAG execution across browser close (requires `apps/server` & `packages/contracts` authorization).

## Phase 3: Adaptive Agent Workspace (Completed)

### Delivered (`apps/web/src/workspace/` — zero edits outside `apps/web`)
- **Dual Visual System (`T3 Flat` & `Apple Liquid Glass`)**:
  - `apps/web/src/workspace/uiStyleStore.ts` & `uiStyleStore.test.ts`: independent `uiStyle` (`flat` default, `liquid-glass` opt-in) and `reducedTransparency` persisted under `t3code:ui-style:v1`, applied before first paint via `appInit.tsx`.
  - `apps/web/src/workspace/liquidGlass.css`: scoped CSS material approximation for web/Electron (`html[data-ui-style="liquid-glass"]`), decoupled from Light/Dark/System and custom themes, with `reducedTransparency` solid fallback and opaque code/diff/terminal surfaces.
  - Wired into `AppearanceSettingsPanel.tsx`, `HomePage.tsx`, and `CommandPalette.tsx` (`Toggle UI style`).
- **Decision Queue & Home Decision Workspace (`/home`)**:
  - `apps/web/src/workspace/decisionQueue.ts` & `decisionQueue.test.ts`: unified priority queue (`approval > question > board_review > failed > low_quota`), stable entity deduplication, shared dismiss/restore state with `ActivityCenterPopover.tsx` plus optional ignore reasons.
  - `apps/web/src/workspace/HomePage.tsx` & `apps/web/src/routes/_chat.home.tsx`: inline real approval (`accept`, `acceptForSession`, `decline`) and user-input response cards wired directly to `threadEnvironment.respondToApproval` / `respondToUserInput`, action receipts, running sessions, and project space shortcuts.
- **Spaces Persistent Project Workspaces (`/spaces`)**:
  - `apps/web/src/workspace/spacesStore.ts` & `spacesStore.test.ts`: persistent per-project (`environmentId:projectId`) storage for `leadThreadId` and `decisions`.
  - `apps/web/src/workspace/SpacesPage.tsx` & `apps/web/src/routes/_chat.spaces.tsx`: project space directory, Lead Agent thread switcher preserving tasks/threads/decisions, Needs You banner, linked threads, Agent Board tasks, and real `handoffSummary` archive.
- **Navigation & i18n**:
  - Added `/home` and `/spaces` to `SidebarChrome.tsx`, `ActivityCenterPopover.tsx`, `CommandPalette.tsx`, and `mainAppLocation.ts`.
  - Generated i18n catalogs and translated 61 Simplified Chinese entries in `zh.json`; `vp run i18n:check` passes.

### Remaining P2 / Protocol-Bounded Items
- [ ] Optional external Pulse data adapters (gateway health, API balance) with explicit opt-in config.
- [ ] Browser Design Mode element inspector & visual annotation bridge (subject to cross-origin / CSP boundaries).
- [ ] Optional iMessage-style chat bubble theme decoupled from Liquid Glass.
- [ ] Server-side durable multi-agent DAG execution & background decision scanner (requires `apps/server` & `packages/contracts` authorization).

## Phase 4: Agent Harness & Control Plane (Completed)

### Delivered (`apps/web/src/workspace/` — zero edits outside `apps/web`)
- **Dual Visual System 2.0**:
  - Extended `uiStyleStore.ts` & `liquidGlass.css` with `reducedMotion` (`html[data-reduced-motion="true"]` + `prefers-reduced-motion`) and decoupled `chatBubbleTheme` (`default` / `imessage`), plus refined glass surfaces for floating composer, menus, dialogs, and toasts.
  - Measured same-environment 10-frame average paint time on `/home`: `Flat = 15.04ms` vs `Liquid Glass = 18.29ms` (`reducedTransparency` removes `backdrop-filter`).
- **Home Decision Queue 2.0**:
  - Added kind & project filters, timed snooze (`1h` with automatic expiry and one-click wake), and synchronized badge count (`deriveActivityBadge` matches Activity Center "All" total including running threads).
- **Agent Harness & Spaces 2.0**:
  - `harnessStore.ts` & `harnessStore.test.ts`: Global -> Project -> Task precedence inheritance with explicit source tracking and secret-stripping JSON import/export.
  - Integrated traceable Catch-up summary & project Harness editor into `SpacesPage.tsx`.
- **Review Center & Design Feedback (`/review-center`)**:
  - `reviewCenterStore.ts`, `reviewCenterStore.test.ts`, `ReviewCenterPage.tsx`, `_chat.review-center.tsx`: unified lifecycle (`pending -> in_progress -> needs_reverify -> resolved -> reopened`) for code diff comments, design annotations (safe CSP/cross-origin fallback), and acceptance checks, with structured agent feedback prompt export.
- **Pulse & Resource Observability**:
  - `pulseAdapters.ts`, `pulseAdapters.test.ts`, `PulseProjectStrip.tsx`: real per-project active/running/needs-you/task pulse integrated into `UsagePage.tsx`, plus opt-in external adapter interface with offline degradation.
- **Patch Governance & Isolation Verification**:
  - Verified all 35 patches from `origin/main` apply cleanly onto upstream `561a03aee5f1a6ce9889d5f455a1261ee071ce4f` (`NON_WEB=0`), and verified deliberate conflict detection + `git am --abort` + backup-branch rollback without modifying `UPSTREAM`.

### Remaining Protocol-Bounded Items
- [ ] Server-side durable background DAG scheduler & unattended multi-agent orchestration (requires `apps/server` & `packages/contracts` authorization).
- [ ] Deep cross-origin DOM inspection inside sandboxed Preview webviews (requires Electron bridge / preload extension).
- [ ] Apply hardened `t3c.sh` directly to patch repo `origin/main` upon explicit user approval to push.

## Phase 5: Frontend Excellence & Sustainable Evolution (Completed)

### Acceptance Matrix
| Capability | Status | Verification Evidence |
| --- | --- | --- |
| Pure frontend boundary (`apps/web` only) | PASS | `git diff --stat 561a03aee5 -- ':!apps/web'` empty |
| Extension feature flags & native regression | PASS | `extensionRegistry.test.ts` + Settings toggle E2E (`true -> false -> true`, zero data loss) |
| Agent Harness real execution injection | PASS | `boardWorkflow.ts` & `AgentBoardPage.tsx` inject `rulesMarkdown`, `acceptanceChecklist`, and `maxAttemptsPerTask` into live attempt prompts & budget guardrails (`boardWorkflow.test.ts`) |
| Review Center -> native Composer feedback loop | PASS | Real browser E2E: `/review-center` -> `Send to composer` -> navigated to thread with structured feedback injected into Lexical composer (user confirms before send) |
| Liquid Glass compositor optimization (60Hz) | PASS | Removed per-card `backdrop-filter`; 240-frame scroll benchmark (60 frames × 4 modes): Flat `P50 16.7ms / P95 17.8ms / 0% drop`, Liquid Glass `P50 16.7ms / P95 17.5ms / 0% drop` (improved from `18.29ms` avg) |
| Hardened `t3c.safe.sh` candidate & isolated verification | PASS | Isolated run: `VERIFY_OK commits=35 non_web=0`, backup branch created, `DIRTY_BLOCKED=yes`, atomic `export` of 35 patches |
| Server-side unattended DAG / cross-origin DOM bridge | BLOCKED (by pure-frontend boundary) | Documented safe frontend-only degradation; requires explicit authorization to modify `apps/server`, `packages/contracts`, or Electron preload |

### Rollback & Restore Bundled Frontend
- In T3 Code Desktop: open `View -> Restore Bundled Frontend` to revert immediately to upstream built-in UI without touching user data or threads.

## Phase 6: Release Engineering & Continuous Integration (Completed)

### Frozen Acceptance Matrix
| Area | Status | Evidence / Boundary Note |
| --- | --- | --- |
| Full candidate patch rebuild (40 logical patches) | PASS | `FULL_CANDIDATE_VERIFY TOTAL_PATCHES=40 NON_WEB_DIFF=0 SECRET_HITS=0` rebuilt cleanly on pinned upstream `561a03aee5f1a6ce9889d5f455a1261ee071ce4f` |
| Hardened maintenance script (`t3c.candidate.sh`) | PASS | `./apps/web/release-engineering/test-t3c-candidate.sh` -> `ALL_T3C_CANDIDATE_E2E_TESTS_PASSED` (`status/check/verify/apply/upgrade/dirty-block/conflict-rollback/rollback/doctor`) |
| Unified quality gate (`quality-gate.sh`) | PASS | Runs boundary check + format + lint + typecheck + 10 business unit test suites + `i18n:check` + `@t3tools/web#build` |
| Composer unsent-draft protection in Review Center | PASS | Unit test (`mergeComposerFeedbackDraft`) + real browser E2E (`conflictShown: true`, `preservedOldAndAppendedNew: true`) |
| Custom frontend build metadata & version changelog | PASS | `buildMeta.ts` (`0.6.0-ade`), Settings Appearance metadata row, `apps/web/CHANGELOG.md` |
| Patch-repo minimal CI workflow candidate | PASS | `apps/web/release-engineering/ci-patch-verify.candidate.yml` (ready for user review & authorization before pushing) |
| 60-minute continuous soak memory test | PARTIAL (host runbook provided) | Cannot wait 60 wall-clock minutes inside a single interactive turn; documented reproducible host soak verification steps in `apps/web/CHANGELOG.md` |
| Live git commit / push / patch-repo overwrite | BLOCKED (awaiting explicit user authorization) | All changes preserved cleanly in local working tree and candidate patch directory |

## Phase 7: Product Maturity & Daily Driver (Completed)

### Frozen Acceptance Matrix
| Area | Status | Evidence / Notes |
| --- | --- | --- |
| Fixed left icon rail (`WorkspaceNavRail`) & overlay fix | PASS | `fixed inset-y-0 left-0 z-30 w-11`, sidebar strictly offset (`left: 2.75rem !important` expanded / off-screen collapsed), live Needs You badge on Home icon, independent `navRail` toggle |
| Collapsed-sidebar header inset (macOS traffic lights) | PASS | `.ade-page-header` dynamically clears `--workspace-controls-left + --workspace-titlebar-control-size` when sidebar is collapsed |
| Header de-cluttering across Home / Spaces / Review Center | PASS | Removed redundant cross-page header buttons now served by the persistent left icon rail |
| Non-sensitive workspace config backup & schema validation | PASS | `workspaceBackup.ts` & `workspaceBackup.test.ts` + one-click Copy config JSON in Settings |
| Unified quality gate + full 40-patch rebuild | PASS | `./apps/web/release-engineering/quality-gate.sh` -> `QUALITY_GATE_PASSED` (11 business unit test suites + typecheck + lint + format + i18n + production build) |
| 60-minute continuous soak memory test | PARTIAL (host runbook) | Cannot block an interactive turn for 60 wall-clock minutes; reproducible host DevTools instructions documented in `apps/web/CHANGELOG.md` |

## Phase 8: Agent Productivity & Experience — Liquid Glass 4.0 (`PASSED`)

> **Final acceptance gate**: User visual review passed in T3 Code Desktop (`apps/web/dist`).

### Optical Material Engine & Quality Gate
| Area | Status | Evidence / Notes |
| --- | --- | --- |
| macOS window controls and Usage navigation | PASS | Rail and sidebar glass clear the 52 px titlebar; bottom quota dial refactored to 20-tick open-bottom segmented ring (default 5h, click to toggle 7d, blur/re-click back to 5h, double-click to `/usage`); user desktop visual review confirmed. |
| Navigation and workspace surfaces | PASS | Active rail pill alignment (< 0.5 px), dark rail tone, reduced transparency, and return to Flat verified; user desktop visual review confirmed. |
| Chat alignment with inline thread details | PASS | Message and composer edges aligned (`ChatView.browser.test.tsx`); user desktop visual review confirmed. |
| OneMoreThink WebGL2 Optical Engine (`liquid-glass-ui/vendor/` @ `ce60ac1563`) | PASS | MIT-licensed zero-dependency shared WebGL2 context vendored verbatim; bridged via `T3LiquidGlassAdapter.tsx` with strict WebGL2 / SVG SDF / CSS 3-tier mutex (zero filter stacking). |
| DPR-Aware Dynamic SDF Fallback (`opticalGlassEngine.ts` + `OpticalGlassDefs.tsx`) | PASS | Dynamic SVG displacement maps adapt to size, radius, and DPR; dynamic 9-point DOM readability protection switches overlays opaque over dense content. |
| Core WebGL2 Controls & Task Orchestration Merge | PASS | Wired `<T3GlassLayer>` / `<T3GlassLens>` across Usage, Composer, Nav Rail, `ModelEffortSlider`, `Switch`, `ActivityCenterPopover`, Settings, and unified Task Orchestration (`/agent-board`, combining Board + multi-host Fleet Topology canvas with real CPU/RAM telemetry and bidirectional task links). |
| Flat Mode Isolation & Zero-Overhead Cleanup | PASS | Switching back to `T3 Flat` yields `glassHostsAfterFlat = 0`, `glassReadyAfterFlat = 0`, `svgFiltersAfterFlat = 0`. |
| Unified quality gate & production build (`apps/web/dist`) | PASS | `./apps/web/release-engineering/quality-gate.sh` -> `QUALITY_GATE_PASSED` (14 test suites, 44 tests, 0 lint/type errors, `i18n:check` PASS, `built in 14.79s`). |
| 60-minute continuous soak test | PARTIAL (host runbook) | Documented in `apps/web/CHANGELOG.md`; not faked inside an interactive turn. |

### Liquid Glass 4.0 Full UI Coverage Matrix (18 Areas)
| # | UI Surface | Material Tier | Target Selector / Component | Verification |
| --- | --- | --- | --- | --- |
| 1 | Left Fixed Icon Rail | Optical Glass (`#lg-optical-rail`) | `.ade-glass-rail` (`WorkspaceNavRail.tsx`) | Computed `url("#lg-optical-rail")` + Light/Dark screenshots |
| 2 | Project & Thread Sidebar | Navigation Glass | `[data-slot="sidebar-inner"][data-sidebar="sidebar"]` | Light/Dark screenshots (Overview, Chat, Spaces, Board, Usage) |
| 3 | Home (`/`) | Ambient Canvas + Floating Composer | `[data-slot="sidebar-inset"]`, `[data-chat-composer-main-surface]` | Shared route shell + optical composer |
| 4 | Overview (`/home`) | Navigation Glass + Tinted Cards | `.ade-workspace-canvas`, `.ade-glass-bar`, `.ade-glass-surface` | Real browser Light screenshot inspected |
| 5 | Chat View & Header | Navigation Glass + Solid Prose/Code | `header[data-chat-header]`, `pre` opaque protection | Real browser Light & Dark screenshots inspected |
| 6 | Floating Composer | Optical Glass (`#lg-optical-composer`) | `[data-chat-composer-main-surface="true"]` | Computed `url("#lg-optical-composer")` + Light/Dark screenshots |
| 7 | Model Picker | Optical Floating Glass (`#lg-optical-popover`) | `[data-slot="popover-popup"]` / `[data-slot="select-popup"]` | Covered by optical popover rules + CSS fallback |
| 8 | Effort Slider | Interactive Glass | `input[type="range"]`, `[data-slot="toggle-group"]` | Covered by interactive control tokens |
| 9 | Spaces (`/spaces`) | Navigation Glass + Tinted Cards | `.ade-workspace-canvas`, `.ade-glass-bar`, `.ade-glass-surface` | Real browser Light screenshot inspected |
| 10 | Agent Board (`/agent-board`) | Navigation Glass + Tinted Cards | `[data-agent-board-page]`, `.ade-glass-bar`, board columns/cards | Real browser Light screenshot inspected |
| 11 | Review Center (`/review-center`) | Navigation Glass + Tinted Cards | `.ade-workspace-canvas`, `.ade-glass-bar`, `.ade-glass-surface` | Shared workspace glass tokens |
| 12 | Usage (`/usage`) | Navigation Glass + Solid Charts | `.ade-workspace-canvas`, `.ade-glass-bar`, `.recharts-wrapper` opaque | Real browser Light screenshot inspected (charts crisp) |
| 13 | Context Insights (Right Panel) | Navigation Glass + Tinted Cards | `[data-thread-details-panel="inline"]`, `[data-thread-details-context-panel]` | Scoped CSS rules applied; opaque code/metrics preserved |
| 14 | Settings Modal & All Subpages | Optical Dialog + Tinted Sections + Bench | `[data-slot="dialog-popup"]`, `[data-settings-scroll-target]`, `[data-settings-section]` | Real browser Light & Dark screenshots inspected (`/settings/appearance`) |
| 15 | Preview Toolbar & Mini Player | Navigation Glass + Floating Glass | `[data-surface-subheader]`, `[data-preview-url-input]`, `[data-preview-mini-player]` | Scoped CSS rules applied; iframe content untouched |
| 16 | Terminal & Diff Toolbars | Navigation Glass + Solid Content | `[data-diffs-header]`, `[data-surface-subheader]`, `.xterm` opaque | Scoped CSS rules applied; `.xterm` & diff code stay crisp |
| 17 | Popover / Menu / Dialog / Select / Tooltip / Toast | Optical Floating Glass (`#lg-optical-popover`) | `[data-slot="*-popup"]`, `[data-slot="toast*"]`, `[data-slot="tooltip-popup"]` | Covered across all Base UI / Radix overlay primitives |
| 18 | Switch / Buttons / Segmented Controls | Interactive Glass | `[data-slot="switch"]`, `[data-slot="toggle-group"]`, `[role="radiogroup"]` | Verified in Settings Appearance & Agent Board screenshots |
