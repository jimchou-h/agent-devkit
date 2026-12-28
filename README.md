# Agent DevKit

个人 Skill 管理与分发中心。这里维护可跨项目复用的 Skill、脚本、参考资料和合成场景题。安装目录是运行副本。项目专属配置留在业务仓库，真实答卷、评测成绩和回归基线由 [Skill Eval](https://github.com/jimchou-h/skill-eval) 管理。

[升级与交接](#升级与交接) · [选择技能](#按需选择-skill) · [管理与分发](#管理与分发) · [Web 迁移](#web-迁移) · [技能清单](skills.json) · [MIT](LICENSE)

## 升级与交接

每个内置 Skill 的 CHANGELOG.md 记录版本演进。日常调用无需加载。换窗口维护时先看对应日志最近一条，按需追溯历史，再核对当前文件、Git 状态与本机副本。

[项目知识导图](skills/project-mindmap/CHANGELOG.md) · [UW](skills/unified-dev-workflow/CHANGELOG.md) · [架构治理](skills/architecture-governance/CHANGELOG.md) · [架构审查](skills/project-architecture/CHANGELOG.md) · [代码质量](skills/project-quality/CHANGELOG.md) · [项目记忆](skills/project-memory/CHANGELOG.md) · [浏览器验收](skills/browser-acceptance/CHANGELOG.md) · [Web 迁移](skills/web-code-move-gated/CHANGELOG.md)

| 需要接续的信息 | 去哪里查 |
|---|---|
| 新增或优化 Skill 的方法与验证要求 | [维护约定](AGENTS.md#新增与优化-skill) · [写作参考](lib/writing-great-skills/SKILL.md) · [术语表](lib/writing-great-skills/GLOSSARY.md) |
| 升级原因、行为变化、兼容性和未验证事项 | 对应 Skill 的 CHANGELOG.md |
| 为什么这样设计、哪些约束需要保留 | [设计决策](docs/DECISIONS.md) |
| 使用中发现的问题、修复状态与证据边界 | [使用反馈](docs/FEEDBACK.md) |
| 下一步做什么、什么时候启动、怎样判断效果 | [后续计划](docs/ROADMAP.md) |
| 当前用法、安装目标和分发差异 | SKILL.md、skills.json、npm run doctor |
| 具体代码变化和回退依据 | Git 提交与版本差异 |
| 题库、实际成绩、失败案例及回归基线 | 独立 skill-eval 仓库的 suites 目录 |
| 业务决策、当前候选、验证证据和阻塞事项 | 原项目的流程记录、决策记录或项目记忆 |

日志随技能分发。仅写可共享的摘要，私有项目数据、真实用量明细及凭据留在原环境。历史授权不能自动转为新任务授权。

## 管理与分发

在仓库根目录使用 Node.js 24+。管理脚本只依赖 Node 内置模块。技能内部可能另需项目工具。

| 操作 | 命令 |
| --- | --- |
| 查看内置及已定位的外部技能、题数和安装差异 | `npm run list:skills` |
| 核对登记、名称、文档链接、题库和副本 | `npm run doctor` |
| 只安装指定技能，可空格分隔多个名称 | `npm run install:skills -- web-code-move-gated` |
| 安装全部缺失项，保留已有副本 | `npm run install:skills` |
| 将内置技能导出到不存在的新目录 | `npm run export:skills -- ./runs/web-kit web-code-move-gated browser-acceptance` |
| 创建并登记新技能 | `npm run new:skill -- example-tool agents "检查示例项目的约定"` |
| 在临时工作区测试分发与迁移门禁 | `npm test` |

导出目录包含所选技能、本仓库 LICENSE 和记录安装位置及逐文件 SHA-256 的 manifest.json。交付前仍需核对第三方资产授权。导出不会安装，已有目录不会被覆盖。安装位置取自清单。检测到同名副本时先对比并备份，保留个人修改，确认后由维护者迁出旧副本再安装。

### 收录新技能

1. 通用技能用小写短横线名称，目标选 `agents` 或 `codex`。新建命令生成草稿、升级日志模板和 [skills.json](skills.json) 登记。已有目录可直接手动登记。私有业务规则、固定账号、域名和项目路径留在项目内。
2. 完善 `skills/<名称>/SKILL.md` 的版本、触发场景、输入、权限、执行和验收，按需添加 references、scripts 和 test-prompts.json。每题包含唯一 id、prompt、expected，可选 fixture。题面使用合成数据。
3. 添加下方使用示例。运行 doctor 和测试，审查全部将分发的文件；文件名检查无法识别所有私密内容。正式评测使用独立的 skill-eval 仓库。不要把 runs、个人工作区、依赖目录或真实答卷复制到技能目录。
4. 有独立运行框架的工具可保留独立仓库。Skill Eval 通过外部入口集成，不在这里维护副本。

## Web 迁移

[web-code-move-gated 2.0.0](skills/web-code-move-gated/SKILL.md) 按旧版、参考实现和目标工程逐模块迁移。默认 web 配置不指定组件库；Vue 2 到 Vue 3 可选专门规则。先确认范围与依赖，再对照接口、流程、旧文件和各页面视觉。

```text
$web-code-move-gated 先只读评估旧订单列表，参考目标工程的商品列表，列出依赖阻塞和验收范围。
$web-code-move-gated 继续 orders 任务，核对上次候选和证据，只处理已批准范围，完成后交人工签收。
```

[迁移门禁](skills/web-code-move-gated/references/gate.md) 先用 --plan 只读预览，复核范围和命令后再用外部保留的摘要执行。--finish 还要求 E2E 有实际通过数、四类证据完整且源码未变。FINISHED 之后仍待人工签收。旧项目配置需按新格式转换。查看[合成场景题](skills/web-code-move-gated/test-prompts.json)和评测仓库中的 `suites/web-code-move-gated/` 验证记录。

## 同样是修 Bug，什么时候需要独立验收？

| 任务 | 工作流会怎么做 |
| --- | --- |
| 修复复制按钮（L1） | 复现问题，做最小修改，核对剪贴板实际内容和失败提示 |
| 新增订单导出（L2） | 明确验收条件，先写失败测试再实现，交给独立会话核对需求 |
| 防止重复退款（L3） | 除了正常流程，还要验证越权、重复提交和并发请求，分别做规格验收与对抗验收 |

工作流按改动风险分级。比如订单导出涉及敏感信息或权限变化时，会升级为 L3。主会话负责决策和核对证据，子任务回传改动位置、验证结果与未完成项。宿主不支持独立验收时，报告会标出缺口。

## UW V7.4.1

例如 `uw --low 按确认方案实施并验收，完成后给我结果`。主控在已批范围内准备和清理临时测试环境，处理技术异常，继续独立任务。生产操作、外发、付费与远端写入仍按具体授权执行，最终签收由用户完成。

单独输入 `uw` 会显示状态和模式菜单。明确 L1 如 `uw 修复按钮错位` 直接在当前会话完成，指定 `--low` 则一次外派。其他新任务未指定模式时先确认，续办沿用该变更已选的模式。查询状态直接回答。四种模式共用[执行清单](skills/unified-dev-workflow/references/execution.md)，覆盖离线预检、补充验证复用、验收前核证、进度和预算提醒、精简交接与依赖排程。

各级沿用项目与 CI 必检。需要额外审计时，可在归档前另开会话调用 `$project-quality`。

普通 L2 一次方案确认，一人完成开发、自测、修复和整合全检，原生模式可由主会话实施。L2 保留独立规格验收，L3 先做规格验收，再由另一名验收者做对抗验收。

| 模式 | 适用场景 |
| --- | --- |
| `uw --hybrid` | 按角色和复杂度分配原生与 CodeBuddy 任务 |
| `uw --native` | 只使用宿主原生能力 |
| `uw --ds` | CodeBuddy DS Flash 负责实施、自测与返工，独立验收走原生 |
| `uw --low` | 子任务使用 CodeBuddy 的 DS Flash 和 Hy4.1 Flash，按角色分工，仍可能消耗额度 |

外部派工需要已登录的 CodeBuddy CLI 和相应授权。调度器按票记录用量和耗时，默认用 `run-brief` 取回执，完整记录仍可查。轻微超额可在原授权内用 `finish` 收尾一次。四种模式默认使用原项目目录与现有依赖，同目录任务自动串行，同轮复验由原独立验收者补差。续接用简报中的 `resume`，原始会话 ID 可查 `status`。保留未提交修改，冲突停止。配置文件存在不阻断开发；执行脚本前核对是否会自动读取敏感配置、联网或写入。旧版临时目录不自动迁移或删除。宿主拒绝操作时，优先查找已授权且安全性等效的替代路径，确无替代方案才申请最小必要权限。相关锁文件变化后强制重新实测。支持 `pnpm test:unit` 等脚本和明确授权的 Docker 检查。详见[调用示例](skills/unified-dev-workflow/PROMPT.md)和[调度、预算与权限](skills/unified-dev-workflow/references/external-dispatch.md)。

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
| [维护项目架构规则](skills/architecture-governance/SKILL.md) | `$architecture-governance init` 建立 ARCHITECTURE.md 和 AGENTS.md 导航，职责、依赖或不变量改变后用 `sync` 更新。只读抽查用 `audit`，核对单次方案用 `check`。 |
| [审查与管理技术债](skills/project-architecture/SKILL.md) | `$project-architecture 只读审查本次变更，分开列出值得修的问题和可沉淀的规则。允许零发现。` |
| [换会话继续工作](skills/project-memory/SKILL.md) | `$project-memory 记录本轮决策、验证结果和下一步。` |
| [项目知识导图](skills/project-mindmap/SKILL.md) | `$project-mindmap 从项目提炼一个知识点，讲清原理，自己检索 ./maps 下的导图，只预览值得补充的部分。` 已覆盖时不新增，归属不明先追问。多层子树确认后整棵追加。需 PowerShell 7.5+，默认读取 `~/Desktop/个人/思维导图` 下的现代 XMind 文件。 |
| [迁移 Web 应用](skills/web-code-move-gated/SKILL.md) | `$web-code-move-gated 只读核对旧工程和目标范例，先给出迁移范围。` |
| [验证页面流程和布局](skills/browser-acceptance/SKILL.md) | `$browser-acceptance 用测试数据检查手机宽度下结算按钮是否被遮挡。` |
| [评测一个 Skill](https://github.com/jimchou-h/skill-eval) | `$skill-eval 检查我的开发工作流有没有失效链接。` |

### 代码质量与技术债审查

想知道这次改动是否容易读懂、同一条业务规则是否在多处重复实现，可以用 `$project-quality` 做[代码设计复核](skills/project-quality/references/code-design.md)。它只读相关差异和必要调用方。需要扫描时可同时提出，扫描结果与设计判断分开报告。

```text
$project-quality 只复核这次价格筛选的设计，检查列表和导出有没有重复实现同一规则。
$project-quality 扫描本次改动，并单独列出可读性和复用方面的问题。
```

在目标项目里手动调用。架构文档先列通用原则 R1–R10，再用「职责与依赖」「架构不变量」说明项目边界和验证场景。已有等价内容原位保留，旧版 AGENTS.md 中的约束默认引用，迁移需明确指定。纯改名且无失效引用时无需同步。UW 按需查阅项目规则，无需加载此技能。

```text
$architecture-governance init 建立项目架构文档并补充按需阅读入口。
$architecture-governance sync 只更新报表模块迁移后失效的规则。
$architecture-governance audit 抽查共享入口是否仍符合约定。
$architecture-governance check 列表和导出准备分别判断截止日，是否符合现有约束？
```

需要追踪跨需求的技术债时，用 `$project-architecture`。默认 `review`，它和 `revisit` 都只读。只有 `record` 可以写入已确认的文档条目。三个模式可独立使用，UW 不会自动调用。

```text
$project-architecture revisit 这次要开放新的导出权限，哪些已登记的技术债会影响方案？
$project-architecture review 只看本次改动引入或放大的技术债，允许零发现。
$project-architecture record 只登记已确认的 D-3，先不改 AGENTS.md，也不处理其他建议。
```

架构审查的[12 道场景题](skills/project-architecture/test-prompts.json)覆盖上述三种模式。[Skill Eval 评测说明](https://github.com/jimchou-h/skill-eval/tree/main/suites/project-architecture)提供分组题库、评分标准和历史记录。

项目记忆按工作树保存在本地。浏览器验收需要宿主提供浏览器操作能力。OpenSpec、代码检查工具和第三方技能按任务使用，见[依赖清单](skills.json)。安装脚本不会自动安装这些工具。

## 连接 Skill Eval（可选）

本仓库维护开发与验收相关的 Skill。独立的 `skill-eval` 仓库维护评测入口并提供评分、模型接入、版本对比和历史评测数据。不使用 `$skill-eval` 时可以跳过这一步。

- **同级目录**　将 `agent-devkit` 和 `skill-eval` 放在同一父目录。在评测仓库运行 `npm ci --ignore-scripts`，再回到本仓库运行快速开始中的两条命令。
- **不同目录**　在评测仓库装好依赖后，用 PowerShell 执行 `$env:SKILL_EVAL_HOME = (Get-Location).Path`。在同一终端切换到本仓库，再运行检查和安装命令。

安装时从评测仓库读取 `skills/skill-eval/SKILL.md`，将核验过的仓库路径写入本机副本。找不到评测仓库或入口时只跳过该可选项。若已安装但未绑定路径，请在启动客户端前设置 `SKILL_EVAL_HOME`。已有旧版入口时，先备份到技能扫描目录之外，再按需迁移。

## 安装位置与维护

| 目录 | 技能 |
| --- | --- |
| `~/.agents/skills` | unified-dev-workflow、architecture-governance、project-architecture、project-memory、browser-acceptance、web-code-move-gated、project-mindmap |
| `~/.codex/skills` | project-quality、可选的外部 skill-eval。设置了 `CODEX_HOME` 时使用其下的 `skills` 目录 |

维护时从 [skills/](skills/) 修改源文件，新增技能需同步 [skills.json](skills.json)。运行 `npm test` 在临时目录验证安装行为，再用 `npm run doctor` 对照本机副本。升级已有技能前请先比较差异并备份。

文件检查通过只能说明结构符合要求。要验证工作流实际如何处理任务，可以从 [UW 的 137 道测试题](skills/unified-dev-workflow/test-prompts.json) 开始。

在新会话中说“评测一下 UW”，Skill Eval 会先展示抽题方案和预计调用量，确认后再采集。查看[历史成绩与回归基线](https://github.com/jimchou-h/skill-eval/tree/main/suites/uw/regression)。
