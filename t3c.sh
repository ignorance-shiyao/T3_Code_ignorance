#!/usr/bin/env bash
set -euo pipefail

# T3 Code Ignorance Edition — 安全维护脚本候选版 (t3c.candidate.sh)
# 仅在审阅并获明确授权后替换补丁仓库根目录的 t3c.sh。
#
# 子命令:
#   status               检查上游基线、补丁数量、工作区状态与版本漂移
#   check                检查环境依赖、仓库结构、补丁完整性与 apps/web 安全边界
#   verify               在隔离临时克隆中验证当前 UPSTREAM + patches/ 能否干净应用
#   apply [--dry-run] [ref]   预检查 -> 备份分支 -> 临时分支打补丁 -> 全部成功后再原子更新 custom 与 UPSTREAM
#   export [--dry-run]   拦截未提交改动 -> 临时目录导出 -> 边界校验 -> 原子替换 patches/
#   upgrade <ref>        在隔离临时克隆中试跑目标上游 ref 兼容性，不改动正式工作区
#   rollback [branch]    恢复到最近一个 backup/custom-* 备份分支
#   build                执行 apps/web 生产构建
#   doctor               输出脱敏的环境诊断与修复建议

REPO="$(cd "$(dirname "$0")" && pwd)"
WORK_DIR="${WORK_DIR:-$REPO/../t3code-custom-frontend}"
UPSTREAM_URL="https://github.com/pingdotgg/t3code.git"
LOCK_DIR="${TMPDIR:-/tmp}/t3c-ignorance.lock"
DRY_RUN=0

die() {
  echo "[t3c] ERROR: $*" >&2
  exit 1
}

info() {
  echo "[t3c] $*"
}

acquire_lock() {
  if ! mkdir "$LOCK_DIR" 2>/dev/null; then
    die "检测到并发执行锁 ($LOCK_DIR)，请等待另一任务完成或确认无残留后手动移除。"
  fi
  trap 'rmdir "$LOCK_DIR" 2>/dev/null || true' EXIT
}

ensure_work() {
  if [ ! -d "$WORK_DIR/.git" ]; then
    [ "$DRY_RUN" -eq 1 ] && { info "[dry-run] 将克隆 $UPSTREAM_URL 到 $WORK_DIR"; return; }
    git clone "$UPSTREAM_URL" "$WORK_DIR"
    git -C "$WORK_DIR" remote rename origin upstream
  fi
  WORK_DIR="$(cd "$WORK_DIR" && pwd)"
}

assert_clean_worktree() {
  local dirty
  dirty="$(git -C "$WORK_DIR" status --porcelain)"
  if [ -n "$dirty" ]; then
    die "工作区存在未提交改动，拒绝覆盖或遗漏导出。请先提交或暂存。"
  fi
}

check_patches_boundary() {
  local dir="$1"
  shopt -s nullglob
  local files=("$dir"/*.patch)
  shopt -u nullglob
  [ "${#files[@]}" -gt 0 ] || die "未找到任何 .patch 文件: $dir"
  local bad
  bad="$(grep -hE '^diff --git a/' "${files[@]}" | grep -vE '^diff --git a/apps/web/' || true)"
  if [ -n "$bad" ]; then
    die "检测到越界补丁（包含非 apps/web 路径）: $bad"
  fi
  # 简单敏感凭据模式检查
  local secret_hits
  secret_hits="$(grep -nE '^\+.*(ghp_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16})' "${files[@]}" || true)"
  if [ -n "$secret_hits" ]; then
    die "检测到疑似凭据字面量，拒绝继续。"
  fi
}

do_build() {
  local vp="$WORK_DIR/node_modules/.bin/vp"
  if [ "$DRY_RUN" -eq 1 ]; then
    info "[dry-run] 将执行 $vp run @t3tools/web#build"
    return
  fi
  [ -x "$vp" ] || (cd "$WORK_DIR" && corepack pnpm install)
  (cd "$WORK_DIR" && "$vp" run @t3tools/web#build)
  info "构建完成。T3 Code Desktop 入口: View -> Use Custom Frontend -> $WORK_DIR/apps/web/dist"
  info "如需回退到官方内置前端: View -> Restore Bundled Frontend"
}

cmd="${1:-}"
shift || true
if [ "${1:-}" = "--dry-run" ]; then
  DRY_RUN=1
  shift
fi

case "$cmd" in
  status)
    ensure_work
    base="$(cat "$REPO/UPSTREAM")"
    patch_count="$(find "$REPO/patches" -maxdepth 1 -name '*.patch' 2>/dev/null | wc -l | tr -d ' ')"
    head_sha="$(git -C "$WORK_DIR" rev-parse --short HEAD)"
    branch="$(git -C "$WORK_DIR" rev-parse --abbrev-ref HEAD)"
    dirty_count="$(git -C "$WORK_DIR" status --porcelain | wc -l | tr -d ' ')"
    echo "UPSTREAM=$base"
    echo "PATCH_COUNT=$patch_count"
    echo "WORK_BRANCH=$branch"
    echo "WORK_HEAD=$head_sha"
    echo "WORK_DIRTY_FILES=$dirty_count"
    ;;
  check)
    ensure_work
    [ -f "$REPO/UPSTREAM" ] || die "缺少 UPSTREAM 文件"
    check_patches_boundary "$REPO/patches"
    command -v git >/dev/null || die "缺少 git"
    command -v node >/dev/null || die "缺少 node"
    info "CHECK_OK patches=$(find "$REPO/patches" -maxdepth 1 -name '*.patch' | wc -l | tr -d ' ') boundary=apps/web-only"
    ;;
  verify)
    ensure_work
    check_patches_boundary "$REPO/patches"
    base="$(cat "$REPO/UPSTREAM")"
    tmp_verify="$(mktemp -d)"
    trap 'rm -rf "$tmp_verify"' EXIT
    git clone --quiet --no-checkout --shared "$WORK_DIR" "$tmp_verify/work"
    git -C "$tmp_verify/work" checkout --quiet -B verify-custom "$base"
    git -C "$tmp_verify/work" am -3 --quiet "$REPO"/patches/*.patch
    non_web="$(git -C "$tmp_verify/work" diff --name-only "$base..HEAD" -- ':!apps/web' | wc -l | tr -d ' ')"
    count="$(git -C "$tmp_verify/work" rev-list --count "$base..HEAD")"
    echo "VERIFY_OK commits=$count non_web=$non_web base=$base"
    ;;
  apply)
    acquire_lock
    ensure_work
    assert_clean_worktree
    check_patches_boundary "$REPO/patches"
    ref="${1:-$(cat "$REPO/UPSTREAM")}"
    if [ "${SKIP_FETCH:-0}" != "1" ] && [ "$DRY_RUN" -eq 0 ]; then
      git -C "$WORK_DIR" fetch upstream --tags
    fi
    if [ "$ref" = "latest" ]; then
      ref="$(git -C "$WORK_DIR" tag -l 'v*-nightly.*' --sort=-creatordate | head -n 1)"
    fi
    base="$(git -C "$WORK_DIR" rev-parse "$ref^{commit}")"
    if [ "$DRY_RUN" -eq 1 ]; then
      info "[dry-run] 将备份 custom，基于 $base 应用补丁并原子更新 UPSTREAM"
      exit 0
    fi
    orig_branch="$(git -C "$WORK_DIR" rev-parse --abbrev-ref HEAD)"
    ts="$(date +%Y%m%d-%H%M%S)"
    backup_branch="backup/custom-$ts"
    tmp_branch="tmp/apply-$ts"

    if git -C "$WORK_DIR" show-ref --verify --quiet refs/heads/custom; then
      git -C "$WORK_DIR" branch -f "$backup_branch" custom
    fi
    git -C "$WORK_DIR" checkout --quiet -B "$tmp_branch" "$base"
    if ! git -C "$WORK_DIR" am -3 "$REPO"/patches/*.patch; then
      info "补丁冲突，正在自动回滚..."
      git -C "$WORK_DIR" am --abort || true
      git -C "$WORK_DIR" checkout --quiet "$orig_branch" || true
      git -C "$WORK_DIR" branch -D --quiet "$tmp_branch" || true
      die "已回滚到 $orig_branch，UPSTREAM 保持不变（备份分支: $backup_branch）。"
    fi
    git -C "$WORK_DIR" branch -f custom "$tmp_branch"
    git -C "$WORK_DIR" checkout --quiet custom
    git -C "$WORK_DIR" branch -D --quiet "$tmp_branch"
    printf '%s\n' "$base" > "$REPO/UPSTREAM"
    if [ "${SKIP_BUILD:-0}" != "1" ]; then
      do_build
    fi
    info "APPLY_OK base=$base backup=$backup_branch"
    ;;
  export)
    acquire_lock
    ensure_work
    assert_clean_worktree
    base="$(cat "$REPO/UPSTREAM")"
    if [ "$DRY_RUN" -eq 1 ]; then
      count="$(git -C "$WORK_DIR" rev-list --count "$base..HEAD" -- apps/web)"
      info "[dry-run] 将原子导出 $count 个 apps/web 提交为补丁（基线 $base）"
      exit 0
    fi
    tmp_dir="$(mktemp -d)"
    trap 'rm -rf "$tmp_dir"; rmdir "$LOCK_DIR" 2>/dev/null || true' EXIT
    git -C "$WORK_DIR" format-patch -q -o "$tmp_dir" "$base..HEAD" -- apps/web
    check_patches_boundary "$tmp_dir"
    mkdir -p "$REPO/patches"
    rm -f "$REPO"/patches/*.patch
    mv "$tmp_dir"/*.patch "$REPO/patches/"
    count="$(find "$REPO/patches" -maxdepth 1 -name '*.patch' | wc -l | tr -d ' ')"
    info "EXPORT_OK patches=$count base=$base"
    ;;
  upgrade)
    ensure_work
    target_ref="${1:-}"
    [ -n "$target_ref" ] || die "请指定目标上游 ref，例如: ./t3c.sh upgrade <commit-or-tag>"
    check_patches_boundary "$REPO/patches"
    target_sha="$(git -C "$WORK_DIR" rev-parse "$target_ref^{commit}")"
    tmp_upg="$(mktemp -d)"
    trap 'rm -rf "$tmp_upg"' EXIT
    git clone --quiet --no-checkout --shared "$WORK_DIR" "$tmp_upg/work"
    git -C "$tmp_upg/work" checkout --quiet -B upgrade-test "$target_sha"
    if ! git -C "$tmp_upg/work" am -3 --quiet "$REPO"/patches/*.patch; then
      git -C "$tmp_upg/work" am --abort --quiet || true
      die "UPGRADE_CONFLICT target=$target_sha（正式工作区未受影响）"
    fi
    echo "UPGRADE_COMPATIBLE target=$target_sha commits=$(git -C "$tmp_upg/work" rev-list --count "$target_sha..HEAD")"
    ;;
  rollback)
    acquire_lock
    ensure_work
    assert_clean_worktree
    target_backup="${1:-$(git -C "$WORK_DIR" for-each-ref --sort=-committerdate --format='%(refname:short)' refs/heads/backup/custom-* | head -n 1)}"
    [ -n "$target_backup" ] || die "未找到可回滚的 backup/custom-* 分支。"
    if [ "$DRY_RUN" -eq 1 ]; then
      info "[dry-run] 将把 custom 回滚到 $target_backup"
      exit 0
    fi
    git -C "$WORK_DIR" checkout --quiet -B custom "$target_backup"
    info "ROLLBACK_OK restored=$target_backup head=$(git -C "$WORK_DIR" rev-parse --short HEAD)"
    ;;
  build)
    ensure_work
    do_build
    ;;
  doctor)
    echo "=== T3 Code Ignorance Edition Doctor (sanitized) ==="
    echo "git: $(git --version 2>/dev/null || echo missing)"
    echo "node: $(node --version 2>/dev/null || echo missing)"
    echo "repo_has_upstream: $(test -f "$REPO/UPSTREAM" && echo yes || echo no)"
    echo "repo_patch_count: $(find "$REPO/patches" -maxdepth 1 -name '*.patch' 2>/dev/null | wc -l | tr -d ' ')"
    echo "work_dir_exists: $(test -d "$WORK_DIR/.git" && echo yes || echo no)"
    echo "lock_present: $(test -d "$LOCK_DIR" && echo yes || echo no)"
    echo "restore_bundled_frontend: T3 Code Desktop -> View -> Restore Bundled Frontend"
    ;;
  *)
    sed -n '4,16p' "$0"
    exit 1
    ;;
esac
