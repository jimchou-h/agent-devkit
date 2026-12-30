# Agent DevKit

一套给 AI 编程助手用的研发工具。用 OpenSpec 记录需求，开发前检查方案，开发后让独立的 Agent 从用户入口验收。也可以只装一个 Skill，解决代码审查、浏览器验证或跨会话交接等具体问题。

[快速开始](#快速开始) · [订单导出示例](#验收订单导出) · [9 个内置 Skill](#按需选择-skill) · [使用指南](docs/GUIDE.md) · [MIT](LICENSE)

## 快速开始

需要 Node.js 24+ 和 npm。

```sh
git clone https://github.com/jimchou-h/agent-devkit.git
cd agent-devkit
npm run setup
npm run doctor
```

`setup` 只补缺失项，保留已有副本和个人配置。它会安装内置技能、[8 个 Matt Pocock 英文技能](vendor/README.md)和 OpenSpec 工作流。若本机没有 OpenSpec，会通过 npm 全局安装 `@fission-ai/openspec@2.4.2`。若版本不同，会提示并保留现有版本。

只想试用开发工作流？在仓库根目录运行 `npm run install:skills -- unified-dev-workflow`，会一并安装 `tdd`、`change-review` 和 `browser-acceptance`，跳过 OpenSpec 安装。

安装后，在支持这些技能的编程助手中打开业务项目，新建会话发送以下请求。

```text
$unified-dev-workflow 修复复制按钮失效的问题。先复现，再验证剪贴板内容和失败提示。
```

## 验收订单导出

用户筛出了 51 条订单，页面只显示前 50 条。怎么发现导出文件漏了最后一条？

在已使用 OpenSpec 的项目中，分三步发起请求。用独立会话评审方案，确认后再授权开发。

| 阶段 | 可以这样说 |
| --- | --- |
| 规划 | `uw --native 只规划 export-orders，导出所有符合筛选条件的订单，保留当前权限范围。` |
| 评审 | `$change-review 评审 export-orders。每页 50 条、命中 51 条时，现有方案会漏行吗？` |
| 实施 | `uw --native 按已确认的 export-orders 方案开发，做到本地技术验收。` |

验收者独立准备数据，从页面导出并打开文件，核对 51 个订单号与预期集合完全一致，确认不符合条件的订单未混入。若漏了第 51 条，任务仍未通过。

**工作量随风险调整。** 局部小修（L1）直接复现和验证。普通功能（L2）由独立验收者核对规格。涉及权限、关键写入或并发语义的改动（L3），再由另一名验收者独立检查风险。缺少必要证据时标明未验项。[查看分级和执行模式](docs/GUIDE.md#开发与验收)

## 按需选择 Skill

| 我想做什么 | 入口 | 版本记录 |
| --- | --- | --- |
| 检查方案能否开工，复核修订项 | [change-review](skills/change-review/SKILL.md) | [日志](skills/change-review/CHANGELOG.md) |
| 分级开发、自测和独立验收 | [unified-dev-workflow](skills/unified-dev-workflow/SKILL.md) | [日志](skills/unified-dev-workflow/CHANGELOG.md) |
| 验证浏览器交互和响应式布局 | [browser-acceptance](skills/browser-acceptance/SKILL.md) | [日志](skills/browser-acceptance/CHANGELOG.md) |
| 审查本次改动的代码质量 | [project-quality](skills/project-quality/SKILL.md) | [日志](skills/project-quality/CHANGELOG.md) |
| 建立架构约束，指定各类改动必读的章节 | [architecture-governance](skills/architecture-governance/SKILL.md) | [日志](skills/architecture-governance/CHANGELOG.md) |
| 评估技术债及其对后续需求的影响 | [project-architecture](skills/project-architecture/SKILL.md) | [日志](skills/project-architecture/CHANGELOG.md) |
| 换会话时接续项目决策和进度 | [project-memory](skills/project-memory/SKILL.md) | [日志](skills/project-memory/CHANGELOG.md) |
| 把项目知识整理进 XMind | [project-mindmap](skills/project-mindmap/SKILL.md) | [日志](skills/project-mindmap/CHANGELOG.md) |
| 分阶段迁移 Web 应用 | [web-code-move-gated](skills/web-code-move-gated/SKILL.md) | [日志](skills/web-code-move-gated/CHANGELOG.md) |

可直接用中文提问。澄清需求用 `$grill-me`，需要同时整理领域术语和架构决定时改用 `$grill-with-docs`。UW 生成 `tasks.md` 时参考 `to-tickets` 拆分可独立验收的路径。需独立设计评审时按 `change-review` 核对。实施者用 `/tdd` 开发，疑难排障按需用 `$diagnosing-bugs`。交付时核实关键业务流程有可重复运行且已通过的 E2E 用例。明确执行 `uw 归档` 时默认本地提交本次变更，推送另需授权。[更多调用示例](docs/GUIDE.md#调用示例)

## 升级与交接

用 `npm run list:skills` 查看安装位置、题数和文件差异。升级前先比对并备份个人修改。详见[安装与分发](docs/GUIDE.md#管理与分发)、[维护约定](AGENTS.md)和[设计决策](docs/DECISIONS.md)。

## 连接 Skill Eval（可选）

[Skill Eval](https://github.com/jimchou-h/skill-eval) 是独立评测工具，可对照两个版本的回答、耗时和 Token 用量。运行本仓库的技能无需安装它。[连接方法](docs/GUIDE.md#连接-skill-eval可选) · [UW 情境题库](skills/unified-dev-workflow/test-prompts.json)
