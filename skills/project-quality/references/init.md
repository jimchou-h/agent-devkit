# 接入 code-lint-fs

1. 先看现有 ESLint、Stylelint、Markdownlint、Prettier、Git hooks、包管理器和 CI。记录原有改动。已有规范可直接复用时，优先保留项目自己的入口。
2. 使用主文档的 probe 检查实际构建。仅在 `initPreview=true` 时继续。检查 package.json 的 bin 和 `init --help`。相同版本号的构建可能提供不同参数。
3. 按实际运行环境选预设。纯 JS 用 `index`，纯 TS 用 `typescript`。React、Vue、Node 分别用 `react`、`vue`、`node`，TypeScript 版本用 `typescript/react`、`typescript/vue`、`typescript/node`。混合项目按包预览，无法确定时说明影响再决定。
4. 在目标包执行预览。下面是 TypeScript React 项目的示例，入口以刚才核实的 bin 为准。

```sh
node "<包目录>/lib/cli.js" init --non-interactive --preset typescript/react --dry-run
```

按项目需要显式使用 `--[no-]stylelint`、`--[no-]markdownlint`、`--[no-]prettier` 中的实际开关，例如 `--no-stylelint`。编辑器配置仅按需开启。预览后核对工作树，列出将新增或修改的文件、依赖、脚本、钩子与冲突。若预览失败，停止写入并说明原因。

5. 默认到预览为止。明确要求落地时，按已确认范围移除 `--dry-run`。有冲突先保留现有配置，不强制覆盖或清空未提交内容。对照执行前后的差异，异常只处理本次产生且归属明确的改动。
6. 非交互生成配置后检查实际依赖声明。开发版可用不代表生成的依赖版本具备相同能力。安装获授权后使用项目原有包管理器，检查锁文件与生命周期脚本。用项目安装的版本重新 probe、audit 并验证既有脚本。未安装时写明“配置已生成，尚未验证”。CI 复用已验证的项目命令，不依赖个人目录或本技能。
