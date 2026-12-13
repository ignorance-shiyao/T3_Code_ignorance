#!/usr/bin/env bash
set -euo pipefail

# T3 Code Ignorance Edition — 统一质量门禁入口 (apps/web 纯前端边界)
ROOT_DIR="$(cd "$(dirname "$0")/../../.." && pwd)"
cd "$ROOT_DIR"
VP="./node_modules/.bin/vp"

echo "[gate 1/6] Non-web upstream boundary check (excluding local root AGENTS.md)"
NON_WEB="$(git diff --name-only 561a03aee5 -- ':!apps/web' ':!AGENTS.md' || true)"
if [ -n "$NON_WEB" ]; then
  echo "FAIL: Detected non-web upstream modifications:" >&2
  echo "$NON_WEB" >&2
  exit 1
fi

echo "[gate 2/6] Format & Lint"
"$VP" format --check apps/web/src/workspace/*.ts apps/web/src/workspace/*.tsx apps/web/src/workspace/*.css apps/web/src/workspace/fleet/*.ts apps/web/src/workspace/fleet/*.tsx apps/web/src/workspace/liquid-glass-ui/T3LiquidGlassAdapter.tsx apps/web/src/components/activity apps/web/src/components/agentBoard/boardWorkflow.ts apps/web/src/components/agentBoard/boardWorkflow.test.ts
"$VP" lint apps/web/src/workspace/*.ts apps/web/src/workspace/*.tsx apps/web/src/workspace/fleet/*.ts apps/web/src/workspace/fleet/*.tsx apps/web/src/workspace/liquid-glass-ui/T3LiquidGlassAdapter.tsx apps/web/src/components/activity apps/web/src/components/agentBoard/boardWorkflow.ts apps/web/src/components/agentBoard/boardWorkflow.test.ts apps/web/src/components/settings/AppearanceSettingsPanel.tsx apps/web/src/components/sidebar/SidebarChrome.tsx

echo "[gate 3/6] Typecheck (@t3tools/web)"
"$VP" run @t3tools/web#typecheck

echo "[gate 4/6] Business unit tests"
"$VP" test run \
  apps/web/src/workspace/extensionRegistry.test.ts \
  apps/web/src/workspace/workspaceBackup.test.ts \
  apps/web/src/workspace/uiStyleStore.test.ts \
  apps/web/src/workspace/opticalGlassEngine.test.ts \
  apps/web/src/workspace/decisionQueue.test.ts \
  apps/web/src/workspace/spacesStore.test.ts \
  apps/web/src/workspace/harnessStore.test.ts \
  apps/web/src/workspace/reviewCenterStore.test.ts \
  apps/web/src/workspace/pulseAdapters.test.ts \
  apps/web/src/workspace/fleet/fleetGraph.test.ts \
  apps/web/src/components/usage/SidebarFooterQuotaPill.logic.test.ts \
  apps/web/src/components/activity/activityCenter.logic.test.ts \
  apps/web/src/components/agentBoard/boardWorkflow.test.ts \
  apps/web/src/components/Sidebar.drag.test.ts

echo "[gate 5/6] i18n catalog check"
"$VP" run i18n:check

echo "[gate 6/6] Production build (@t3tools/web)"
"$VP" run @t3tools/web#build

echo "QUALITY_GATE_PASSED"
