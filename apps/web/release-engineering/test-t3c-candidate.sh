#!/usr/bin/env bash
set -euo pipefail

# 自动化端到端测试脚本：在隔离临时目录验证 t3c.candidate.sh 全部核心子命令与失败回滚路径。
ROOT_DIR="$(cd "$(dirname "$0")/../../.." && pwd)"
CANDIDATE="$ROOT_DIR/apps/web/release-engineering/t3c.candidate.sh"
TMP="$(mktemp -d /tmp/t3c-candidate-e2e.XXXXXX)"
trap 'rm -rf "$TMP"' EXIT

mkdir -p "$TMP/repo" "$TMP/work"
git -C "$ROOT_DIR" archive origin/main | tar -x -C "$TMP/repo"
cp "$CANDIDATE" "$TMP/repo/t3c.sh"
chmod +x "$TMP/repo/t3c.sh"

git clone --quiet --no-checkout --shared "$ROOT_DIR" "$TMP/work"
BASE="$(cat "$TMP/repo/UPSTREAM")"
git -C "$TMP/work" checkout --quiet -B custom "$BASE"

echo "1. status / check / doctor / verify"
WORK_DIR="$TMP/work" "$TMP/repo/t3c.sh" status
WORK_DIR="$TMP/work" "$TMP/repo/t3c.sh" check
WORK_DIR="$TMP/work" "$TMP/repo/t3c.sh" doctor >/dev/null
WORK_DIR="$TMP/work" "$TMP/repo/t3c.sh" verify

echo "2. dry-run apply & real apply"
SKIP_FETCH=1 SKIP_BUILD=1 WORK_DIR="$TMP/work" "$TMP/repo/t3c.sh" apply --dry-run
SKIP_FETCH=1 SKIP_BUILD=1 WORK_DIR="$TMP/work" "$TMP/repo/t3c.sh" apply

echo "3. upgrade compatibility check on current baseline"
WORK_DIR="$TMP/work" "$TMP/repo/t3c.sh" upgrade "$BASE"

echo "4. dirty worktree blocks export"
echo "// dirty-marker" >> "$TMP/work/apps/web/src/index.css"
if WORK_DIR="$TMP/work" "$TMP/repo/t3c.sh" export 2>/dev/null; then
  echo "FAIL: dirty worktree was not blocked" >&2
  exit 1
fi
git -C "$TMP/work" checkout -- apps/web/src/index.css

echo "5. atomic export succeeds on clean worktree"
WORK_DIR="$TMP/work" "$TMP/repo/t3c.sh" export

echo "6. deliberate patch conflict triggers clean rollback without mutating UPSTREAM"
ORIG_HEAD="$(git -C "$TMP/work" rev-parse HEAD)"
cat <<'EOF' > "$TMP/repo/patches/9999-deliberate-conflict.patch"
From 0000000000000000000000000000000000000000 Mon Sep 17 00:00:00 2001
From: Test <test@example.com>
Date: Sat, 12 Dec 2026 00:00:00 +0800
Subject: [PATCH] deliberate conflict

---
 apps/web/src/index.css | 2 +-
 1 file changed, 1 insertion(+), 1 deletion(-)

diff --git a/apps/web/src/index.css b/apps/web/src/index.css
index 1111111..2222222 100644
--- a/apps/web/src/index.css
+++ b/apps/web/src/index.css
@@ -1,1 +1,1 @@
-NON_EXISTENT_LINE_FOR_CONFLICT_TEST
+CONFLICT_REPLACEMENT
EOF

if SKIP_FETCH=1 SKIP_BUILD=1 WORK_DIR="$TMP/work" "$TMP/repo/t3c.sh" apply 2>/dev/null; then
  echo "FAIL: deliberate conflict did not fail" >&2
  exit 1
fi
rm -f "$TMP/repo/patches/9999-deliberate-conflict.patch"
AFTER_CONFLICT_HEAD="$(git -C "$TMP/work" rev-parse HEAD)"
[ "$ORIG_HEAD" = "$AFTER_CONFLICT_HEAD" ] || { echo "FAIL: HEAD changed after conflict rollback" >&2; exit 1; }
[ "$(cat "$TMP/repo/UPSTREAM")" = "$BASE" ] || { echo "FAIL: UPSTREAM mutated after conflict" >&2; exit 1; }

echo "7. rollback command restores backup branch"
WORK_DIR="$TMP/work" "$TMP/repo/t3c.sh" rollback --dry-run
WORK_DIR="$TMP/work" "$TMP/repo/t3c.sh" rollback

echo "ALL_T3C_CANDIDATE_E2E_TESTS_PASSED"
