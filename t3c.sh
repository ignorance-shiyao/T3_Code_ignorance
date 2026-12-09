#!/usr/bin/env bash
set -euo pipefail

# 用法:
#   ./t3c.sh apply [上游 ref]  在工作区按上游 ref 重建 custom 分支并打上 patches/，然后构建 apps/web
#                              不给 ref 时用 UPSTREAM 文件里的提交；给 latest 时用上游最新 nightly tag
#   ./t3c.sh export            把工作区 custom 分支上 apps/web 的提交导出成 patches/
#   ./t3c.sh build             只构建工作区的 apps/web
# 工作区默认 ../t3code-custom-frontend，可用 WORK_DIR 覆盖；不存在时自动克隆上游。

REPO="$(cd "$(dirname "$0")" && pwd)"
WORK_DIR="${WORK_DIR:-$REPO/../t3code-custom-frontend}"
UPSTREAM_URL="https://github.com/pingdotgg/t3code.git"

ensure_work() {
  if [ ! -d "$WORK_DIR/.git" ]; then
    git clone "$UPSTREAM_URL" "$WORK_DIR"
    git -C "$WORK_DIR" remote rename origin upstream
  fi
  WORK_DIR="$(cd "$WORK_DIR" && pwd)"
}

build() {
  local vp="$WORK_DIR/node_modules/.bin/vp"
  # vp 只装在仓库的 node_modules 里，新克隆先用 pnpm 装一次
  [ -x "$vp" ] || (cd "$WORK_DIR" && corepack pnpm install)
  (cd "$WORK_DIR" && "$vp" i)
  (cd "$WORK_DIR/apps/web" && "$vp" build)
  echo "构建完成。在 T3 Code Desktop 里通过 View -> Use Custom Frontend 选择:"
  echo "  $WORK_DIR/apps/web/dist"
}

cmd="${1:-}"
case "$cmd" in
  apply)
    ensure_work
    ref="${2:-$(cat "$REPO/UPSTREAM")}"
    git -C "$WORK_DIR" fetch upstream --tags
    if [ "$ref" = "latest" ]; then
      ref="$(git -C "$WORK_DIR" tag -l 'v*-nightly.*' --sort=-creatordate | head -n 1)"
    fi
    if [ -n "$(git -C "$WORK_DIR" status --porcelain)" ]; then
      echo "工作区有未提交的改动，先提交或 export 再 apply。" >&2
      exit 1
    fi
    base="$(git -C "$WORK_DIR" rev-parse "$ref^{commit}")"
    echo "$base" > "$REPO/UPSTREAM"
    git -C "$WORK_DIR" checkout -B custom "$base"
    if ! git -C "$WORK_DIR" am -3 "$REPO"/patches/*.patch; then
      echo "补丁有冲突。到 $WORK_DIR 解决后 git am --continue，全部打完再运行 ./t3c.sh export。" >&2
      exit 1
    fi
    build
    ;;
  export)
    ensure_work
    base="$(cat "$REPO/UPSTREAM")"
    rm -f "$REPO"/patches/*.patch
    git -C "$WORK_DIR" format-patch -q -o "$REPO/patches" "$base..HEAD" -- apps/web
    echo "已导出 $(ls "$REPO"/patches/*.patch | wc -l | tr -d ' ') 个补丁，基于 $base"
    ;;
  build)
    ensure_work
    build
    ;;
  *)
    sed -n '4,10p' "$0"
    exit 1
    ;;
esac
