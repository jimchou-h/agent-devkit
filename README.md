# Agent DevKit

[快速开始](#快速开始) · [技能清单](skills.json) · [Skill Eval](https://github.com/jimchou-h/skill-eval) · [MIT](LICENSE)

一套给编程 Agent 用的开发工具，覆盖需求拆解、代码检查、浏览器验收、跨会话交接和 Skill 评测。可以用 `$unified-dev-workflow` 走完整流程，也可以单独调用某个 Skill。

## 同样是修 Bug，什么时候需要独立验收？

| 任务 | 工作流会怎么做 |
| --- | --- |
| 修复复制按钮（L1） | 复现问题，做最小修改，核对剪贴板实际内容和失败提示 |
| 新增订单导出（L2） | 明确验收条件，先写失败测试再实现，交给独立会话核对需求 |
| 防止重复退款（L3） | 除了正常流程，还要验证越权、重复提交和并发请求，分别做规格验收与对抗验收 |

工作流按改动风险分级。比如订单导出涉及敏感信息或权限变化时，会升级为 L3。主会话负责决策和核对证据，子任务回传改动位置、验证结果与未完成项。宿主不支持独立验收时，报告会标出缺口。

## 快速开始

准备 Node.js 24 或更高版本。安装脚本只用 Node.js 内置模块，在仓库根目录直接运行。

```sh
npm run doctor
npm run install:skills
```

1. `doctor` 只读检查技能名称、文档链接、安装副本和部分工具。首次使用看到“待安装”是正常的。
2. `install:skills` 只安装缺失的技能。看到“有差异”时，已有副本会保留。
3. 在 Codex 中新开会话，进入你的项目，试试下面的请求。

```text
$unified-dev-workflow 复制订单号后页面提示成功，但剪贴板是空的。请先复现，再修复并验证。
```

如果只想了解项目，可以把请求改为“只分析问题和验证方法，先不修改代码”。

## 按需选择 Skill

| 想做什么 | 可以这样问 |
| --- | --- |
| [规划、开发与验收](skills/unified-dev-workflow/SKILL.md) | `$unified-dev-workflow 给订单列表增加导出功能，先列验收条件。` |
| [检查代码质量](skills/project-quality/SKILL.md) | `$project-quality 检查这次改动，把新增问题和历史问题分开。` |
| [换会话继续工作](skills/project-memory/SKILL.md) | `$project-memory 记录本轮决策、验证结果和下一步。` |
| [验证页面流程和布局](skills/browser-acceptance/SKILL.md) | `$browser-acceptance 用测试数据检查手机宽度下结算按钮是否被遮挡。` |
| [评测一个 Skill](skills/skill-eval/SKILL.md) | `$skill-eval 检查我的开发工作流有没有失效链接。` |

项目记忆按工作树保存在本地。浏览器验收需要宿主提供浏览器操作能力。OpenSpec、代码检查工具和第三方技能按任务使用，见[依赖清单](skills.json)。安装脚本不会自动安装这些工具。

## 连接 Skill Eval（可选）

本仓库维护五个 Skill 的日常入口。独立的 `skill-eval` 仓库提供评分、模型接入、版本对比和历史评测数据。只用前四个 Skill 时可以跳过这一步。

- **同级目录**　将 `agent-devkit` 和 `skill-eval` 放在同一父目录。在评测仓库运行 `npm ci --ignore-scripts`，再回到本仓库运行快速开始中的两条命令。
- **不同目录**　在评测仓库装好依赖后，用 PowerShell 执行 `$env:SKILL_EVAL_HOME = (Get-Location).Path`。在同一终端切换到本仓库，再运行检查和安装命令。

安装时会将核验过的评测仓库路径写入本机副本。若已安装但未绑定路径，请在启动客户端前设置 `SKILL_EVAL_HOME`。已有旧版入口时，先备份到技能扫描目录之外，再按需迁移。

## 安装位置与维护

| 目录 | 技能 |
| --- | --- |
| `~/.agents/skills` | unified-dev-workflow、project-memory、browser-acceptance |
| `~/.codex/skills` | project-quality、skill-eval。设置了 `CODEX_HOME` 时使用其下的 `skills` 目录 |

维护时从 [skills/](skills/) 修改源文件，新增技能需同步 [skills.json](skills.json)。运行 `npm test` 在临时目录验证安装行为，再用 `npm run doctor` 对照本机副本。升级已有技能前请先比较差异并备份。

文件检查通过只能说明结构符合要求。要验证工作流实际如何处理任务，可以从 [UW 的 66 道测试题](skills/unified-dev-workflow/test-prompts.json) 开始。
