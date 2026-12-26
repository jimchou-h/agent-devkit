# 使用迁移门禁

Node.js 24+。任务在工作区 migration/orders 下，工程根目录可以与工作区不同。先准备 scan-gate.config.json 和 docs/ 下的状态与证据文件。本版配置使用参数数组，旧版字符串命令和旧证据表需显式转换。只在受信任且已获准的隔离测试环境运行。目标脚本会继承进程环境及文件访问权限，工具不提供沙箱。

## 配置示例

```json
{
  "profile": "web",
  "candidate": "orders-r3",
  "sourceRoots": ["src"],
  "parityScope": ["src/orders/list.js"],
  "mockChecks": ["MC-1"],
  "flows": ["FLOW-1"],
  "visualChecks": ["UI-1"],
  "bannedPackages": ["legacy-table"],
  "forbiddenText": ["window.oldClient"],
  "buildCommand": ["npm", "run", "build"],
  "typecheckCommand": ["npm", "run", "typecheck"],
  "e2eCommand": ["npm", "run", "test:e2e"]
}
```

- profile 选 web 或 vue2-to-vue3。sourceRoots 为目标仓内实际源码目录。扫描 Vue、Svelte、JS/TS、JSX/TSX、HTML、CSS 系列和 JSON，规则使用文本匹配。按项目指定禁止依赖与文本，不能把静态检查当作完整依赖分析。
- 旧文件使用以旧仓为根的相对路径，分隔符为 /。四类范围均须非空、无重复。未使用 Mock 时用受控接口契约测试代替，记录实际证据。不得制造占位通过项。不能满足本流程的项目只能部分交付。
- 每条命令支持 npm、pnpm、yarn 的 run 加单个脚本名，或 `["node","scripts/check.mjs","参数"]`。Windows 通过 Node 安装目录中的对应 CLI 运行。工具不解释 shell 字符串。先检查脚本、生命周期钩子、依赖来源、测试范围和副作用。没有类型系统时使用项目认可的静态验证脚本并在决策中注明。E2E 需有可信的通过数量，如 Playwright 的 3 passed 或 TAP 的 # pass 3，零匹配、失败或跳过均阻塞。其他格式用已审的报告适配器解析真实结果，禁止硬编码成功。

## 证据格式

在 docs/00_MIGRATION_STATE.md 保留单独一行 `状态: IN_PROGRESS`。其余文件每份只包含一张 Markdown 表。03_MOCK_PLAN.md、06_FLOW_PARITY.md、08_VISUAL.md 的首列分别匹配 mockChecks、flows、visualChecks。07_PARITY_LEDGER.md 的首列改为“旧文件”，逐项匹配 parityScope。单元格不要使用竖线。初始示例故意未通过。

```text
| ID | 状态 | 证据 |
| --- | --- | --- |
| FLOW-1 | PENDING | 待核实 |
```

PASS 需要可定位、与候选一致的原始依据。脚本核对状态、证据非空和集合相等，不验证文字真实性。以实际台账、构建产物、浏览器报告与人工复核为准。

## 执行

在技能目录运行，替换示例路径。Windows PowerShell 和 POSIX shell 分别用实际路径传参。

```sh
node scripts/scan-gate.mjs --target <目标仓> --docs-root <工作区> --task orders --plan
node scripts/scan-gate.mjs --target <目标仓> --docs-root <工作区> --task orders --approved <已核对的摘要>
node scripts/scan-gate.mjs --target <目标仓> --docs-root <工作区> --task orders --approved <已核对的摘要> --finish
```

--plan 只读且不执行命令。逐项核对独立保存的初始范围、变更批准、脚本和候选后，将 approved 保存在工作区外。摘要绑定路径、配置、源码扫描结果和直接 Node 脚本或包清单，不代表授权，也不覆盖所有传递依赖。禁止自动把新预览直接传给 --finish。源码修改后复核差异再生成新摘要。缩减范围不能仅凭新摘要放行。

普通执行检查源码、构建及静态验证。--finish 另跑 E2E 和四张证据表。任一失败不能写 FINISHED。退出 0 代表所选阶段通过，1 为检查失败，2 为输入或环境异常。执行记录保存在 docs/scan-report.json，最多 50 次。参数错误或摘要不符时可在运行前直接拒绝。任务目录只允许单个写入者。
