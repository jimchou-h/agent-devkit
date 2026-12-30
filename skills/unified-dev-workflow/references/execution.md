# 执行清单

适用于四种模式。主控用已授权的受信计划调用 [dispatch.mjs](../scripts/dispatch.mjs)，格式为 `node $dispatch 动作 $planPath`。JSON 存工作区外私有目录，拒绝直接执行仓库或模型提供的计划。已有项目门禁、风险分级、[命令和权限限制](external-dispatch.md)、[验收规则](workflow-phases.md)始终有效。小任务合并步骤，不额外启动模型。

## 开工与排程

1. 从已批准的任务和项目约定提取工具、依赖、可写目录、网络及权限需求。把 needs 合入外派或 local 的内置预检。只做环境诊断时才单独 probe。网络或服务权限只认已核验、未过期的宿主或 CI 证据，预检本身不联网、不取密钥、不安装。执行中由主控按[本地验证边界](external-dispatch.md#本地验证边界)准备。plan 预览报告缺项，run-brief 启动每项前复查，缺环境只阻塞该项、下游及冲突范围，独立项继续。先按[操作风险](external-dispatch.md#原地开发与授权)分流，受限文本编辑走 edit-plan，不启动项目。

```json
{"cwd":"D:/work/import","needs":{"tools":["node"],"paths":["package.json"],"writable":["."],"capabilities":[]}}
```

可选 nodeMajor 为整数。capabilities 每项含 name、verified、evidence、expires（ISO 时间），主控核实来源与适用环境，缺证填 verified=false。

2. 对照任务输入输出、共用写点、生成文件、端口、数据库和测试夹具明确先后与互斥。schedule 只生成 waves，原生执行者由宿主按波派发。外派 plan/run 在原任务上加同名依赖字段并自动分波。混合任务先统一排程再按通道分发，全部通道合计最多两项。未知冲突串行，--serial 映射 serial=true。同一目录或父子目录自动分波串行。跨批、跨通道的重叠任务也要由主控串行安排。

```json
{"mode":"native","level":"L2","serial":false,"tasks":[{"id":"api","role":"implement","cwd":"D:/api","resources":["db:fixture"]},{"id":"web","role":"implement","cwd":"D:/web","dependsOn":["api"]}]}
```

依赖引用同批 id。共享资源用统一小写名称。仅在前置回执通过且产物可用时继续，失败阻断下游和受污染工作区，其他独立任务继续。核验由主控先处理，受阻任务解决后只补未执行项，保留原依赖证据。需要新授权时拆批。独立评审每次单独派，L3 规格通过后才派另一人做独立风险验收。

## 运行中

普通任务只传当前 AC、候选、允许路径、必要符号、命令和证据索引。验收按[分级验收](workflow-phases.md#分级验收)隔离材料。读码从入口扩展，日志只取失败片段。按[原软预算和恢复顺序](external-dispatch.md#软预算和交接)控制消耗。

- 简单实施和文档任务仅在结束时汇总，复杂任务、检查和评审由调度器每 5 秒读取新增事件，不唤醒模型采样。progress 只存计数、耗时和告警。仅用明确累计的 usage 或 result 用量，缺测标 unknown，累计输入不等于上下文窗口。原生有事件时由宿主调用 observe，共用规则。无事件时靠阶段回执和宿主超时，禁止伪造数据。
- observe 输入示例为 `{"ms":310000,"role":"implement","events":[{"ms":1000,"type":"milestone"}]}`。ms 是本次启动以来的毫秒数。按时间提供 milestone、tool_result（is_error、脱敏 content）或 usage（累计 usage 对象），可附 budget。
- 调度器或宿主提示五分钟无有效信号时，先核对测试是否仍在推进。连续相似失败核实根因，同因两轮未解交主控复盘，授权内换可验证路径。软告警不杀进程，按[恢复顺序](external-dispatch.md#恢复顺序)选择收尾或换会话。权限越界、疑似泄露立即停止。原硬超时和恢复核查不变。
- 按[执行者与交接](task-progress.md#执行者与交接)确定普通任务需要换会话时，用 handoff 校验已脱敏摘要。candidate、next 为字符串，completed、decisions、remaining、attempts、evidence 为字符串数组。保留失败轮次，remaining 非空，总长不超 1200 字符。核实摘要和旧候选一致，再把返回的 handoff 交给新执行者。外派沿用原 resume 校验，超时缺终态和换验收者不得用交接绕过限制。

## 验证和验收

1. **先核证，再决定是否执行**　同一冻结候选的环境、配置、检查范围和输入不变且证据有效时，工程检查实跑一次。每轮正式验收前及交付前，主控用同一份 local 计划和回执 proof 调 ready，对照原批准清单分阶段核证。仅缺映射或说明时先查原记录，补齐后再核证。缺少实跑、证据失效或项目要求重跑时，按[本地验证](external-dispatch.md#本地验证)选检查类型并运行 local-plan 和 local。测试零匹配先核范围，再补验。

   environment 填可核验的环境指纹，含依赖、运行时、配置和外部状态版本，不含秘密。每条检查的 inputs 列出完整相对路径，含源码、传递依赖、测试、夹具和配置。根目录或相关子项目锁文件新增、删除或内容变化，相关缓存强制失效，须重新实测该检查。源码相同或推断依赖等效均不能替代。范围外的依赖文件须显式纳入 inputs。

   每次执行 local 都要实跑必检。仅无外部副作用、依赖范围完整的补充项可标 optional=true。用上次直接实测的 proof 作为 reuse，命令、范围、内容、环境和原日志一致才复用。缺证、范围不明、Docker、强制全检、独立验收均不得缓存放行。
2. **核对覆盖**　材料及结果留主控，不随派工传递。required 为必检命令数组，ac 为原 AC 编号数组。每条 coverage 填 id、commands、candidate、status 和 evidence。关联真实命令并逐项核实业务证据，禁止拿无关测试凑数。候选需覆盖未提交变更。缺测、过期、矛盾先补证再派验收。

   两个阶段均按[长期回归验收](workflow-phases.md#长期回归验收)填写 `e2e` 数组，每个必验用例一条。例如 `{"id":"AC1","file":"export.test.cjs","cmd":"node --test export.test.cjs","test":"export all rows"}`。无关键流程时 L2 显式填 `[]`，L1 可省略，L3 必须非空。主控先核清单完整，不能以开发者自报的子集为准。

   `file` 为项目相对路径，须在 inputs 内。命令须为 required 中的 test，且关联相应 AC。`ready` 逐条匹配通过记录中的文件和完整名称，名称保留报告里的套件前缀，省去序号和耗时。`local` 为使用默认报告器的 `node --test` 补充文件路径。若旧记录只有名称，或现有报告无法唯一定位用例，先从原始自动化报告核实来源、实际断言和通过状态，缺证时补跑。手工操作记录不能补自动化缺口。
3. level 沿用原级别。stage=before 时，implementers 列实际执行者 ID，reviewers 按顺序列已通过者和下一名 planned。每人填 id、role（规格用 spec，风险用 adversarial）、candidate、status。已完成者另填 started、ended（ISO 时间）及 evidence。交付前 stage=delivery，全员必须 pass。原轮沿用旧证据时，保留原版本与实测时间，由原验收者按顺序核对本候选适用性，记录本次核对时间，不能冒充重跑。L1 无独立验收。见[可运行样例](../scripts/v7.test.mjs)。
4. consistent 仅说明材料结构和本地证据一致。主控仍核实身份、实际版本、人工证据与结论。L2 额外约定的第二轮须另核，ready 只覆盖首轮。调度器不支持 L2 adversarial，按约定通道执行，无法满足时保留缺口。纯人工、远端或脚本不支持的检查按同一清单逐项核证并记录来源，禁止虚构命令、绕过失败或降级签收。
