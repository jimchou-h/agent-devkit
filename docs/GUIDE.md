# Agent DevKit 使用指南

[返回首页](../README.md) · [安装](#安装与检查) · [开发与验收](#开发与验收) · [调用示例](#调用示例) · [管理与分发](#管理与分发) · [连接 Skill Eval](#连接-skill-eval可选)

## 安装与检查

准备 Node.js 24+ 和 npm，在仓库根目录执行。只检查环境可以单独运行第二条。

```sh
npm run setup
npm run doctor
```

`setup` 安装缺失的内置技能、[8 个 Matt Pocock 英文技能](../vendor/README.md)和 OpenSpec 入口。默认安装到用户的 `.agents/skills`，标为 codex 的技能安装到 `CODEX_HOME/skills` 或 `.codex/skills`。已定位的 Skill Eval 仍按原约定接入。已有副本即使有差异也会保留。

- **安装中断**　单个技能复制并校验完成后才放入安装目录。复制失败后可重跑原命令补齐缺失项。旧版留下的副本如果显示“有差异”，先核对并备份，再将它移出技能搜索目录后重跑。
- **OpenSpec**　版本和工作流见 [skills.json](../skills.json)。PATH 缺少 CLI 时通过 npm 全局安装 `@fission-ai/openspec@2.4.2`，需要联网和 npm 全局目录写权限。已有其他版本或安装失败时保留现场，继续安装本地技能，最后返回非零。按提示处理版本或 PATH 后重新运行。
- **升级已有安装**　先备份个人修改，运行 `npm install -g @fission-ai/openspec@2.4.2`，核对 `openspec --version`。将确认要替换的旧 OpenSpec 技能目录移到技能搜索路径之外，再运行 `npm run setup` 和 `npm run doctor`。升级无需改现有项目配置。
- **生成范围**　使用官方 CLI 在临时目录生成通用入口和 12 个工作流，包含 Verify。仅将缺失的技能装入用户目录。不会初始化业务仓库或修改个人 OpenSpec 配置。项目自己的规格与配置仍由项目维护。
- **归档检查**　新增能力时在规格增量的 `## Purpose` 写清用途，归档后用 `openspec validate --specs --strict` 核对主规格，避免留下占位文本。
- **环境检查**　`doctor` 检查 CLI 版本、技能名称、文档链接、题库和副本。用匹配的 CLI 临时生成内容做比对，退出时清理。看到“待安装”或“按需补充 openspec”可重跑 setup，看到“有差异”先核对个人修改。离线只装仓库里的技能可用 `npm run install:skills`。

| 目录 | 技能 |
| --- | --- |
| `~/.agents/skills` | 除 project-quality 外的内置技能、第三方快照和 OpenSpec 生成的技能 |
| `~/.codex/skills` | project-quality、可选的外部 skill-eval。设置了 `CODEX_HOME` 时使用其下的 `skills` 目录 |

## 开发与验收

| 任务 | 工作流会怎么做 |
| --- | --- |
| 修复复制按钮（L1） | 复现问题，做最小修改，核对剪贴板实际内容和失败提示 |
| 新增订单导出（L2） | 明确验收条件，先写失败测试再实现，交给独立会话核对需求 |
| 防止重复退款（L3） | 除了正常流程，还要验证越权、重复提交和并发请求，依次做独立规格验收和独立风险验收 |

订单导出若涉及敏感数据或权限变化，按 L3 处理。普通 L2 一人实施、自测、修复和整合，另由 A 从用户入口独立验收。L3 待 A 通过后，另由 B 自选风险反例实测。两人分别从空白会话开始，先交初判，主控再对照证据。宿主不支持独立验收时列明未验项。

### Change 开发就绪评审

规划窗口完成方案后，可在未参与方案撰写的会话中调用 `$change-review`。首次按 C1–C7 核对需求、用户体验、架构、可行性、异常恢复、任务依赖与验收。增量复核只看原阻塞、变化和受影响的路径。

例如导出要求包含全部匹配项，设计却只读取当前页，51 条记录、每页 50 条就能说明丢行风险。方案修订后对照原反例核实数据来源和完整行集断言，其他已核结论可沿用。

默认只读。结论为 Ready、需修订或待核实。Ready 只判断方案能否开工。记录评审时可明确指定已有方案文档。该技能可单独使用，无需启动 UW。

### 从规划接续到开发

可以说 `uw --native 只规划 export-orders，生成 tasks.md`。先看哪些用户操作会变、哪些结果应保持不变，以及还有什么需要你决定。下方的清单参考 `to-tickets`，按用户能验证的结果拆任务，标出前置编号和必需产物。排程与整合验收安排用普通段落，避免计入任务进度。例如“导出全部匹配订单”这一项包含界面、接口和文件行集验证。单独规划无需配置工单系统。[拆分示例](../skills/unified-dev-workflow/PROMPT.md#从已有-change-开工)

已规划的变更可直接说 `uw --native 开发 export-orders，按已确认范围做到本地技术验收`。UW 从 [OpenSpec 状态与原任务](../skills/unified-dev-workflow/references/ssot-and-artifacts.md#已有变更)接续。原生 ready 表示有任务可取，实施仍按用户授权。已勾选的任务按候选核证，避免重复实现。实施者调用 `/tdd`，从已确认的公开入口一次验证一个行为，看到预期失败后写最小实现，复跑通过再做下一项。

L3、改变评测判据的 L2，以及跨层共享契约且效果难观察的 L2，方案确认前需独立设计评审。UW 复用有效结论，缺口由未参与设计的人参照 `change-review` 核对。已有结论只复核变化与原阻塞。普通 L2 默认不加评审。

例如跨页导出是关键流程时，评审人先看方案能否抓住漏行。交付时主控核对项目内的自动化用例、回归命令及候选通过记录，确认用例从列表导出并校验全部 51 个编号。只手动下载过一次不能签收。独立验收人 A 仍需自己实测，再按 Verify 核对完整性、正确性和一致性。

UW 在创建临时环境前确定谁负责回收、何时释放、怎样核实。最后使用后主控逐项回查，清理失败进入待办。续办、交接和归档会复查旧记录。比如测试库已停但数据卷还在，UW 会在授权范围内补清。宿主拒绝删除时停止该项，保留位置、占用、原因和恢复条件。未处理的残留暂停归档。演示环境可指定保留范围和时间。

可直接问 `uw 上次验收还留了哪些临时资源？`。如需单查 UW 本地检查和外派脚本的专用临时目录，在原工作区执行以下只读命令。它按工作区列出记录，需结合运行 ID 区分各任务。容器、工作树和旧版记录仍由主控分别核实。

```powershell
$dispatch = Join-Path $HOME '.agents/skills/unified-dev-workflow/scripts/dispatch.mjs'
node $dispatch cleanup-status (Get-Location).Path
```

明确要求 `uw 归档 export-orders` 时，UW 在签收和交付条件满足后同步规格、归档，并在本地提交本次变更，报告提交哈希及剩余改动。已有的个人暂存内容会保留。只想移动归档可说 `uw 归档 export-orders，先不要提交`。项目另有限制时按项目执行。推送仍需单独授权。询问“现在能归档了吗”只查状态。

连续开发可用 `uw --native 按已确认的顺序完成导入和报表两个 Change`。同项返工优先续原人，独立任务需另派时使用新会话。中断后核对现场，只恢复仍需处理的工作。[续办示例](../skills/unified-dev-workflow/PROMPT.md#连续开发与中断恢复)涵盖在途测试与独立补验。

原生子任务首次派工时查宿主角色表。宿主要求明确授权时，可用 `uw --native 继续导入功能，允许按 UW 角色表指定子 Agent 的模型和推理强度`。自办、续接原人和 `--low` 跳过原生选模。见[派工示例](../skills/unified-dev-workflow/PROMPT.md)。

用 `uw --native 只规划默认地址 Change` 时，在现有验收场景写明设置保存和结算回读要满足的条件，例如默认地址只能有一个，切换失败后原默认地址仍可用。关联受影响的下单测试。

### 执行模式

| 模式 | 适用场景 |
| --- | --- |
| `uw --hybrid` | 按角色和复杂度分配原生与 CodeBuddy 任务 |
| `uw --native` | 只使用宿主原生能力 |
| `uw --ds` | CodeBuddy DS Flash 负责实施、自测与返工，独立验收走原生 |
| `uw --low` | 子任务使用 CodeBuddy 的 DS Flash 和 Hy4.1 Flash，按角色分工，仍可能消耗额度 |

单独输入 `uw` 会显示状态和模式菜单。明确 L1 如 `uw 修复按钮错位` 直接在当前会话完成，指定 `--low` 则一次外派。其他新任务未指定模式时先确认，续办沿用该变更已选的模式。查询状态直接回答。四种模式共用[执行清单](../skills/unified-dev-workflow/references/execution.md)。

派工后，执行者负责排障与修复。主控先推进独立工作，再等通知或长等待。Codex 可用[原生等待](../skills/unified-dev-workflow/references/codex-dispatch.md#原生等待)，CodeBuddy 按宿主能力等待。两者均无需额外配置全局 Hook。长时间中断后用原任务记录核对现场，能独立交接的余项只带必要上下文，活跃任务或同轮复验优先找原人。各级沿用项目与 CI 必检。需要额外审计时，可在归档前另开会话调用 `$project-quality`。

### 外部派工

例如 `uw --low 按确认方案实施并验收，完成后给我结果`。主控在已批范围内准备和清理临时测试环境，处理技术异常，继续独立任务。生产操作、外发、付费与远端写入仍按具体授权执行，最终签收由用户完成。

外部派工需要已登录的 CodeBuddy CLI 和相应授权。调度器按票记录用量和耗时，默认用 `run-brief` 取回执，完整记录仍可查。轻微超额可在原授权内用 `finish` 收尾一次。

四种模式默认使用原项目目录与现有依赖，同目录任务自动串行，同轮复验由原独立验收者补差。续接用简报中的 `resume`，原始会话 ID 可查 `status`。保留未提交修改，冲突停止。

执行脚本前核对是否会自动读取敏感配置、联网或写入。旧版临时目录不自动迁移或删除。宿主拒绝操作时，优先查找已授权且安全性等效的替代路径，确无替代方案才申请最小必要权限。相关锁文件变化后强制重新实测。支持 `pnpm test:unit` 等脚本和明确授权的 Docker 检查。详见[调用示例](../skills/unified-dev-workflow/PROMPT.md)和[调度、预算与权限](../skills/unified-dev-workflow/references/external-dispatch.md)。

## 调用示例

| 想做什么 | 可以这样问 |
| --- | --- |
| [初始化新项目](../vendor/setup-matt-pocock-skills/SKILL.md) | `$setup-matt-pocock-skills 核对已有工单及领域文档配置，先展示建议。仅使用中文沟通。` 已配置的项目无需重复执行。 |
| [澄清需求](../vendor/grill-me/SKILL.md) | `$grill-me 帮我梳理订单导出需求，按轮次列出待确认的问题和建议。` 自动带上 [grilling](../vendor/grilling/SKILL.md)。 |
| [澄清并记录领域决策](../vendor/grill-with-docs/SKILL.md) | `$grill-with-docs 讨论“导出当前页”和“导出筛选结果”的区别，沿用项目已有词汇表。` 内含 [domain-modeling](../vendor/domain-modeling/SKILL.md) 的建模步骤。 |
| 规划 OpenSpec 变更 | `$openspec-propose 规划订单导出，参考 to-tickets 按可独立验证的用户路径拆分 tasks.md，标明依赖，只做规划。` |
| [发布已确认的工单](../vendor/to-tickets/SKILL.md) | `$to-tickets 根据已确认的 tasks.md 与现有工单核对映射，按授权范围发布，保留任务编号和依赖。` |
| [定位疑难缺陷](../vendor/diagnosing-bugs/SKILL.md) | `$diagnosing-bugs 导出 51 条偶尔漏掉最后一条，先建立可重复的失败用例。` |
| [测试驱动开发](../vendor/tdd/SKILL.md) | `$tdd 先写一个失败的订单筛选测试，再实现这一条行为。` |
| [开发前评审 Change](../skills/change-review/SKILL.md) | `$change-review 首次评审 export-orders，能开工吗？` 修订后用 `$change-review 增量复核 export-orders，对照上轮阻塞项和父版变化。` |
| [规划、开发与验收](../skills/unified-dev-workflow/SKILL.md) | `$unified-dev-workflow 给订单列表增加导出功能，先列验收条件。` |
| [检查代码质量](../skills/project-quality/SKILL.md) | `$project-quality 检查这次改动，把新增问题和历史问题分开。` |
| [维护项目架构规则](../skills/architecture-governance/SKILL.md) | `$architecture-governance init` 建立 ARCHITECTURE.md 和 AGENTS.md 导航，职责、依赖或不变量改变后用 `sync` 更新。只读抽查用 `audit`，核对单次方案用 `check`。 |
| [审查与管理技术债](../skills/project-architecture/SKILL.md) | `$project-architecture 只读审查本次变更，分开列出值得修的问题和可沉淀的规则。允许零发现。` |
| [换会话继续工作](../skills/project-memory/SKILL.md) | `$project-memory 记录本轮决策、验证结果和下一步。` |
| [项目知识导图](../skills/project-mindmap/SKILL.md) | `$project-mindmap 从项目提炼一个知识点，讲清原理，自己检索 ./maps 下的导图，只预览值得补充的部分。` 已覆盖时不新增，归属不明先追问。多层子树确认后整棵追加。需 PowerShell 7.5+，默认读取 `~/Desktop/个人/思维导图` 下的现代 XMind 文件。 |
| [迁移 Web 应用](../skills/web-code-move-gated/SKILL.md) | `$web-code-move-gated 只读核对旧工程和目标范例，先给出迁移范围。` |
| [验证页面流程和布局](../skills/browser-acceptance/SKILL.md) | `$browser-acceptance 用测试数据检查手机宽度下结算按钮是否被遮挡。` |
| [评测一个 Skill](https://github.com/jimchou-h/skill-eval) | `$skill-eval 检查我的开发工作流有没有失效链接。` |

### 代码质量审查

想知道这次改动是否容易读懂、同一条业务规则是否在多处重复实现，可以用 `$project-quality` 做[代码设计复核](../skills/project-quality/references/code-design.md)。它只读相关差异和必要调用方。需要扫描时可同时提出，扫描结果与设计判断分开报告。

```text
$project-quality 只复核这次价格筛选的设计，检查列表和导出有没有重复实现同一规则。
$project-quality 扫描本次改动，并单独列出可读性和复用方面的问题。
```

### 架构规则与技术债

在目标项目里手动调用。ARCHITECTURE.md 保留 R1–R10、职责与依赖、架构不变量。AGENTS.md 简述核心约束和高风险提醒，按任务指定设计或动手前必读的章节。旧版独有规则原位引用，迁移需明确指定。纯改名且无失效引用时无需同步。

例如，只改按钮错字可跳过架构文档，改导出截止日先查筛选契约，引入新的导出适配器再查相关设计原则。已有项目要更新阅读入口，可用下面的 `sync` 示例。UW 沿用项目约定，无需加载治理技能。

如果列表和导出共用关账判定，UW 规划时点明复用处即可。需要独立设计评审时，C3 推演下次关账日变化。验收者 A 先打开导出文件核对结果，再确认导出确实走共用判定，避免样本全对却复制了规则。

若经批准将关账职责移交结算模块，实施时同步受影响的架构条款和导航。沿用项目 ADR 或在现有 `design.md` 说明取舍，归档前核对实现与文档，归档后仍可按变更编号和小节查到依据。

```text
$architecture-governance init 建立架构文档，在 AGENTS.md 补核心约束和各类任务必读的章节。
$architecture-governance sync 只升级 AGENTS.md 的旧架构导航，沿用实际章节和现有安全规则。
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

架构审查的[12 道场景题](../skills/project-architecture/test-prompts.json)覆盖上述三种模式。[Skill Eval 评测说明](https://github.com/jimchou-h/skill-eval/tree/main/suites/project-architecture)提供分组题库、评分标准和历史记录。

项目记忆按工作树保存在本地。浏览器验收需要宿主提供浏览器操作能力。代码检查等其他工具按项目需要准备，见[依赖清单](../skills.json)。

## Web 迁移

[web-code-move-gated 2.0.0](../skills/web-code-move-gated/SKILL.md) 按旧版、参考实现和目标工程逐模块迁移。默认 web 配置不指定组件库。Vue 2 到 Vue 3 可选专门规则。先确认范围与依赖，再对照接口、流程、旧文件和各页面视觉。

```text
$web-code-move-gated 先只读评估旧订单列表，参考目标工程的商品列表，列出依赖阻塞和验收范围。
$web-code-move-gated 继续 orders 任务，核对上次候选和证据，只处理已批准范围，完成后交人工签收。
```

[迁移门禁](../skills/web-code-move-gated/references/gate.md) 先用 --plan 只读预览，复核范围和命令后再用外部保留的摘要执行。--finish 还要求 E2E 有实际通过数、四类证据完整且源码未变。FINISHED 之后仍待人工签收。旧项目配置需按新格式转换。查看[合成场景题](../skills/web-code-move-gated/test-prompts.json)和评测仓库中的 `suites/web-code-move-gated/` 验证记录。

## 管理与分发

在仓库根目录使用 Node.js 24+。管理脚本只依赖 Node 内置模块。技能内部可能另需项目工具。

| 操作 | 命令 |
| --- | --- |
| 一键补齐本机开发工具链 | `npm run setup` |
| 查看内置及已定位的外部技能、题数和安装差异 | `npm run list:skills` |
| 核对登记、名称、文档链接、题库和副本 | `npm run doctor` |
| 只装指定技能及依赖 | `npm run install:skills -- grill-me tdd` |
| 补齐仓库技能和已定位的评测入口，跳过 OpenSpec | `npm run install:skills` |
| 将内置技能或第三方快照导出到新目录 | `npm run export:skills -- ./runs/web-kit web-code-move-gated browser-acceptance` |
| 创建并登记新技能 | `npm run new:skill -- example-tool agents "检查示例项目的约定"` |
| 在临时工作区测试分发与迁移门禁 | `npm test` |
| 运行 UW 回归，含从 CLI 实测到交付核证 | `npm run test:uw` |

导出目录包含所选技能及依赖、本仓库 LICENSE 和记录安装位置及逐文件 SHA-256 的 manifest.json。导出第三方快照时附带 LICENSE.mattpocock。OpenSpec 由目标机器生成。交付前仍需核对第三方资产授权。导出不会安装，已有目录不会被覆盖。安装位置取自清单。检测到同名副本时先对比并备份，保留个人修改，确认后由维护者迁出旧副本再安装。

### 收录新技能

1. 通用技能用小写短横线名称，目标选 `agents` 或 `codex`。新建命令生成草稿、升级日志模板和 [skills.json](../skills.json) 登记。已有目录可直接手动登记。私有业务规则、固定账号、域名和项目路径留在项目内。
2. 完善 `skills/<名称>/SKILL.md` 的版本、触发场景、输入、权限、执行和验收，按需添加 references、scripts 和 test-prompts.json。每题包含唯一 id、prompt、expected，可选 fixture。题面使用合成数据。

3. 在首页添加入口和升级日志，在本指南补充示例。运行 doctor 和测试，审查全部将分发的文件。私有数据、依赖目录和真实答卷留在仓库外。
4. 有独立运行框架的工具可保留独立仓库。Skill Eval 通过外部入口集成，不在这里维护副本。

## 连接 Skill Eval（可选）

本仓库维护开发与验收相关的 Skill。独立的 `skill-eval` 仓库维护评测入口并提供评分、模型接入、版本对比和历史评测数据。不使用 `$skill-eval` 时可以跳过这一步。

- **同级目录**　将 `agent-devkit` 和 `skill-eval` 放在同一父目录。在评测仓库运行 `npm ci --ignore-scripts`，再回到本仓库运行安装与检查中的两条命令。
- **不同目录**　在评测仓库装好依赖后，用 PowerShell 执行 `$env:SKILL_EVAL_HOME = (Get-Location).Path`。在同一终端切换到本仓库，再运行检查和安装命令。

安装时从评测仓库读取 `skills/skill-eval/SKILL.md`，将核验过的仓库路径写入本机副本。找不到评测仓库或入口时只跳过该可选项。若已安装但未绑定路径，请在启动客户端前设置 `SKILL_EVAL_HOME`。已有旧版入口时，先备份到技能扫描目录之外，再按需迁移。

## 升级与交接

每个内置 Skill 的 CHANGELOG.md 记录版本演进。日常调用无需加载。换窗口维护时先看对应日志最近一条，按需追溯历史，再核对当前文件、Git 状态与本机副本。

| 需要接续的信息 | 去哪里查 |
|---|---|
| 新增或优化 Skill 的方法与验证要求 | [维护约定](../AGENTS.md#新增与优化-skill) · [写作参考](../lib/writing-great-skills/SKILL.md) · [术语表](../lib/writing-great-skills/GLOSSARY.md) |
| 升级原因、行为变化、兼容性和未验证事项 | 对应 Skill 的 CHANGELOG.md |
| 为什么这样设计、哪些约束需要保留 | [设计决策](DECISIONS.md) |
| 使用中发现的问题、修复状态与证据边界 | [使用反馈](FEEDBACK.md) |
| 下一步做什么、什么时候启动、怎样判断效果 | [后续计划](ROADMAP.md) |
| 当前用法、安装目标和分发差异 | SKILL.md、skills.json、npm run doctor |
| 具体代码变化和回退依据 | Git 提交与版本差异 |
| 题库、实际成绩、失败案例及回归基线 | 独立 skill-eval 仓库的 suites 目录 |
| 业务决策、当前候选、验证证据和阻塞事项 | 原项目的流程记录、决策记录或项目记忆 |

日志随技能分发。仅写可共享的摘要，私有项目数据、真实用量明细及凭据留在原环境。历史授权不能自动转为新任务授权。

维护时从 [skills/](../skills/) 修改源文件，新增技能需同步 [skills.json](../skills.json)。运行 `npm test` 在临时目录验证安装行为，再用 `npm run doctor` 对照本机副本。升级已有技能前请先比较差异并备份。

文件检查通过只能说明结构符合要求。要验证工作流实际如何处理任务，可以从 [UW 情境题库](../skills/unified-dev-workflow/test-prompts.json) 开始。

在新会话中说“评测一下 UW”，Skill Eval 会先展示抽题方案和预计调用量，确认后再采集。查看[历史成绩与回归基线](https://github.com/jimchou-h/skill-eval/tree/main/suites/uw/regression)。
