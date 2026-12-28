# 仓库与制品

## 只读探测与初始化

确定仓库根目录与项目约定，按当前阶段检查 OpenSpec。有票时再检查 tracker。`uw 状态` 和其他只读请求只读取配置和已有记录，发现缺项就汇报。未定位到目标仓库时，报告所需的仓库路径。

沿用仓库配置的 OpenSpec。若用户或仓库已指定注册 store，先核实 store 标识，在支持的命令上沿用同一 `--store <id>`。使用已解析的规划根处理制品。目标不明确时先定位，无需在当前目录另行初始化。

只有已获授权且当前写入阶段确实需要时，才初始化 OpenSpec 或修订仓库配置。缺 OpenSpec 时，在确认的仓库根目录执行 `openspec init`，按当前宿主选择项目级配置。需要建立或调整 tracker、triage 标签或领域约定时，参照 `setup-matt-pocock-skills` 的配置步骤。必要配置仍缺失时，说明受影响的阶段和所缺能力，继续当前可独立完成的部分。

## 已有变更

实施和续办从原项目取任务。已指定 store 时两条命令均沿用 `--store <id>`。同版同条件结果可复用。

1. `openspec status --change <change> --json` 核对目标、schema、规划根与制品路径。优先用返回的 `planningHome`、`changeRoot`、`artifactPaths`。`isComplete` 只指规划制品齐备。
2. `openspec instructions apply --change <change> --json` 取得任务和操作指引。按 `contextFiles` 的实际路径读取当前制品，已读且未变的复用。结合项目约定、`tasks`、`progress`、实际差异和证据定位剩余工作。按原任务编号、来源和 AC 映射，勿把 CLI 顺序号当成原编号或票号。更新原任务源，勾选按[交付约定](task-progress.md#跟踪实际交付)，不复制清单。
3. 区分 `state`。`blocked` 暂停实施，只补授权内的缺项，补后重查。`taskTrackingConfigured=false` 时按项目任务来源核实，忽略空列表的完成信号。启用跟踪时，`ready` 仅表示可取任务。`all_done` 先核勾选与候选是否相符，转入尚缺的整合、独立验收或交付，不自动签收或归档。未知状态、路径错配或数据冲突先查清，不从空列表推断完成。
4. 开工前对照已确认的范围、当前父版与未提交差异、AC、依赖、风险、[设计评审](workflow-phases.md#独立设计评审)和操作授权。指引、进度与评审结论均不授予权限。核对[严格校验](#制品约定)及项目门禁，未变部分沿用有效证据。按[原执行路径](vertical-slice-and-tdd.md#选择执行路径)推进，已实现但未勾的先对账，已勾但缺证的定向核实。实质变化只重开受影响部分。

未用 OpenSpec 的项目直接按现有任务和验收契约执行。已用但缺 CLI 时核实原制品，按[制品约定](#制品约定)标明未执行项。缺必需能力按[调用约定](#调用约定)处理，不为续办自动初始化、安装或改 schema。

## 调用约定

文中的 `/opsx:*` 和 `/to-tickets` 等写法表示工作流入口。有对应 Skill 时仅复用当前步骤，直接读取原生 JSON 无需额外启动 Skill。缺可选 Skill 时按下表职责和项目约定处理。实际 shell 命令以 `openspec` 开头，按本机帮助确认命令与参数。

| OpenSpec 入口 | 对应 skill | 在本流程中的用途 |
| --- | --- | --- |
| `/opsx:explore` | `openspec-explore` | 澄清影响行为的决定 |
| `/opsx:propose` | `openspec-propose` | 取 schema、模板和制品生成顺序，起草后回本流程确认范围 |
| `/opsx:apply` | `openspec-apply-change` | 按[已有变更](#已有变更)消费原生状态和任务，实施和交付由 UW 协调 |
| `/opsx:verify` | `openspec-verify-change` | 由[规格验收 A](workflow-phases.md#分级验收)核完整性、正确性和一致性 |
| 规格同步 | `openspec-sync-specs` | 按已获批 delta 更新主规格并核验结果 |
| `/opsx:archive` | `openspec-archive-change` | 严格按[归档前检查](workflow-phases.md#归档前检查)复用归档步骤 |

对已选定的 change 显式传名。共享状态写入沿用仓库的交付路径和用户已有授权。所引用的 skill 不可用但本流程已有相应规则时，按本流程继续。缺少当前路径必需的命令或执行能力时，记录缺口并停在相应门槛。一般制品校验的人工降级见下文。

## 制品约定

- 进行中的规格集中在当前 change 目录。proposal 写目标与非目标，delta spec 写行为，design 放技术决定，tasks 管任务和进度。读取适用的项目约定、`CONTEXT.md`、相关 ADR 和实际代码。已有 PRD 与技术方案沿用为输入。
- 除用户明确要求或仓库约定外，对话、issue、新制品用中文。保留 OpenSpec schema 标题、SHALL/MUST、API、路径和代码标识，既有英文文档保持原语言。
- 对 OpenSpec 变更执行 `openspec validate <change> --strict`，失败则报告问题，在获准范围修正后重跑。仅 CLI 不可用且能获得项目实际 schema 时，人工逐项核对，并在[流程记录](workflow-phases.md#流程记录)中写明人工结果和 `validate=skipped`。缺 schema 时报告校验阻塞。项目必需的 CLI 校验未通过前，人工核对不能代替该项。
- 规格、设计、实现冲突时，以已确认行为为准。产品确认改变口径后，在当前 change 同步规格、任务、已有原票和期望。实质变化按[一次方案确认](workflow-phases.md#一次方案确认)只补差异。已归档或已合入行为的变更用修正 change 追踪。归档后以仓库主规格为准。

## 规划完成标准

仅新建、明确委托规划或补缺时查本节。遵循[制品约定](#制品约定)，按项目 OpenSpec 的 schema、模板和生成规则起草。可用 `openspec-propose`，沿用现有决定。

- 已确认的用户结果优先于相冲突的实现建议。先核对现有入口与约束，必要时用 `openspec-explore` 澄清会改变用户结果的决定。分支规则给出命中与放行样例。批处理用同一批混合正常、边界和无效输入，列出具体输出与失败行号。
- 每项任务写明编号、可独立验收的路径、涉及层级、依赖、AC 和验证入口。按[验收契约](workflow-phases.md#验收契约)在原 AC 写清[关键旅程](workflow-phases.md#关键旅程)、不变量与反例，关联长期 E2E 和受影响的旧流程。共享入口先核[旧行为基线](legacy-impact.md)。
- 按 schema、仓库和用户要求编写设计。涉及新模块、跨层契约、复杂状态或技术取舍时，给出实际接入点、备选与依据，先用最小样例核实关键假设。记录未决项影响哪些任务。按[独立设计评审](workflow-phases.md#独立设计评审)处理必要评审，严格校验后将范围、依赖、工单、分工、验证与授权[一次确认](workflow-phases.md#一次方案确认)。只交规划或未获准开工时停在清单。
