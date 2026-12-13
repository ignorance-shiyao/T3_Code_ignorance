# T3 Code Ignorance Edition (Custom Frontend Patch Repo)

纯前端定制补丁维护仓库（仅修改 `apps/web`，严格不修改 `apps/server`、`packages/contracts`、`apps/desktop`、`apps/mobile` 或 Electron Bridge）。

- **当前版本**：`v0.8.0-ade`
- **上游基线 (`UPSTREAM`)**：`561a03aee5f1a6ce9889d5f455a1261ee071ce4f`（[pingdotgg/t3code](https://github.com/pingdotgg/t3code)）
- **补丁数量**：47（位于 `patches/0001..0047`）
- **变更日志**：见 [CHANGELOG.md](CHANGELOG.md)

## 快速使用

```bash
# 检查状态与补丁安全边界
./t3c.sh status
./t3c.sh check

# 在隔离环境验证补丁能否干净应用
./t3c.sh verify

# 安全应用补丁并构建 apps/web/dist（自动创建备份分支，冲突自动回滚）
./t3c.sh apply

# 回滚到最近一次备份分支
./t3c.sh rollback
```

在 T3 Code Desktop 中通过 `View -> Use Custom Frontend` 选择构建产出的 `apps/web/dist`；如需回退官方内置前端，点击 `View -> Restore Bundled Frontend`。
