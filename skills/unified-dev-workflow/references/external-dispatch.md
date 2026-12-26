# CodeBuddy CLI 外部派工

## 选择通道

先按 UW 判断是询问还是委托、当前阶段和风险。四种模式统一由主会话做 Supervisor，L1 只派一名实施者做定向修复与验证。审批、预算、测试与独立验收要求不变。只用当前会话时不派工。子任务不递归派工。

| 模式 | 实施、自测与返工 | 设计评审、独立验收及其他角色 |
| --- | --- | --- |
| 混合 `--hybrid`（Codex 默认） | L1 用 Hy4.1 Flash，常规 L2 实现用 DS Flash，复杂实现和 L3 走原生 | 简单文档、独立跑测试用 Hy4.1 Flash，其余走原生 |
| 原生 `--native` | 全部走宿主原生 | 同左，不调用外部 CLI |
| DS `--ds` | 全部用 CodeBuddy 的 DS Flash | 走宿主原生 |
| 低额度 `--low` 或「低额度模式」 | 全部走 CodeBuddy | 全部走 CodeBuddy，含规划评审、测试、质量检查、独立规格与对抗验收 |

低额度优先于宿主默认表。CodeBuddy 子任务只用 DS Flash（`deepseek-v4.1-flash`）和 Hy4.1 Flash（`hy4.1-flash`）。低额度模式下，复杂实现、设计评审、L3 实施及验收用 DS Flash，其余全部用 Hy4.1 Flash，含常规开发、编写测试、普通规格验收、文档与检查。混合和 DS 模式按上表。返工按[恢复顺序](#恢复顺序)判断，符合条件且预算内才沿用原执行者，旧会话模型超出这两款时不续接，按当前路由重新交接并记录新 ID。明确指定的兼容模型优先，模式互斥或要求冲突时先澄清冲突项。不可自动改用 `hy4.1-flash-paid`。低额度是选路偏好，不保证免费。

把模式随变更写入现有流程记录，继续时恢复，显式切换仅影响后续派工。不同变更不继承。并行只用于独立任务，`--serial` 全程串行，共享写点始终串行。

## 首次执行

1. 核实 CLI、账号、模型 ID、额度授权和允许发送的项目内容。Windows 用 `codebuddy.cmd --help` 核对。只交接必要的任务、AC、候选、路径、验证入口与权限，排除密钥、用户数据和无关上下文。外部处理或持久化不获准时不发送。混合模式外部不可用时可在已授权范围改走原生并说明。低额度和明确指定通道或模型时仅报告受阻项，禁止静默切换或用主会话顶替。
2. 每个执行者在独立目录启动，仓库并行写入用同一已核实基线的独立 worktree，检查未提交依赖，避免覆盖用户改动。记录候选和初始差异。工作目录与提示词不能强制限制读写，必要时使用受限环境或仅含获准材料的副本。
3. 使用 [dispatch.mjs](../scripts/dispatch.mjs) 执行外部任务。实施、自测、诊断、获准的修复复验和相关文档尽量一次交接。只把已就绪、互不依赖的工作放进同一批次。暂停点、冻结基线、审批和独立验收必须分开。每批只启动一次脚本，等终态后处理摘要，不按工具或文件逐个派工。

## 运行调度器

要求 Node.js 22+。Windows 直接使用当前 Node 同目录的 CodeBuddy npm 入口。计划文件由主会话在可信的私有临时目录生成，不执行仓库或外部提供的未审计划。示例用实际绝对路径、候选、AC 和已授权命令替换。已有用户授权沿用，不因使用脚本额外请示。

```json
{
  "mode":"low","level":"L2","serial":false,
  "tasks":[{"id":"import","role":"implement","cwd":"D:/work/import",
    "prompt":"候选 c1，任务 1.1，按指定 AC 核对缺行反馈。只改 src/import 和对应测试，补回归、自测、修复并更新证据。禁止发布。",
    "commands":["pnpm test"]}]
}
```

```powershell
$dispatch = Join-Path $HOME '.agents/skills/unified-dev-workflow/scripts/dispatch.mjs'
# 路径或权限有疑问时可先离线检查。正常执行直接 run。
node $dispatch plan $planPath
node $dispatch run $planPath
# 仅在用户查状态或中断恢复时使用
node $dispatch status $runId
```

- 模式填 low、hybrid 或 ds，级别 L1/L2/L3，串行要求传 serial=true。原生角色仅用宿主，禁止转交脚本。混合模式只送表中外部任务。角色 implement、docs、check、design、spec、adversarial 分别表示实施、文档、检查、设计评审、规格验收和对抗验收。复杂实施标 complex=true。model 仅用于已明确指定的兼容模型。low 下独立评审各自单独启动，L3 先规格后对抗，不复用开发会话。
- 默认无命令权限。只有 implement、docs 能编辑，check 可执行获准的检查。commands 只填已批准的具体命令，禁止通配或任意解释器。脚本使用 dontAsk 和明确工具清单，禁止放宽权限。评审仅能读取，需实测时由独立验收者设计、控制场景并核实原始产物，交获准测试者或 CI 执行。无法满足独立实测要求则保留缺口。
- 每批至多并发 2 项，重叠目录须串行。不同批次也不得交叉写同一范围。只对独立任务并行，不把有前置依赖的任务放入同一队列。单项默认超时 1 小时，按预算可设 timeoutMs。超时核实残留进程与工作区，不自动重试。宿主有等待上限时，在一次工具调用内对同一进程句柄循环阻塞等待，直到退出或批准的截止点，仅转交最终摘要。宿主强制唤醒时沿用句柄，不重启进程。
- 首次运行保存 stderr 首行的 run ID。续办统一按[恢复顺序](#恢复顺序)选择参数。
- 状态与原始输出在用户目录 .uw-dispatch/<run-id>/ 下，仅限本地受信访问，禁止提交。status 不启动模型。received 仅表示收到回执，仍须逐项核证。attention 或 interrupted 先查原因，核对证据和未完成项。中断遗留锁须先确认原进程及子进程都已结束，核对锁内 run ID 后才能清理。实测模型未知、拒绝、超时、缺证不得静默报通过。
- 每项 ms 为墙钟耗时，usage 为 CLI 原始报告，缺失留空。并行耗时不直接相加当总耗时，续接时核对累计口径。缓存属于输入，勿重复计算。原始日志可能含敏感内容，回执先脱敏。任务数和耗时仅作优化参考，不缩减门禁。

## 回收与继续

优先等进程完成，不反复读取进度。派工时约定[回执与核证](task-progress.md#回执与核证)。用本地工具解析终态，只向主会话返回退出码、状态、会话 ID、实际模型、权限拒绝及任务摘要。完整事件流、源码和测试日志留在受限位置。异常只提取必要的脱敏片段。

- 在流程记录关联任务、角色、模式、工作目录、候选、请求与实际模型、`session_id`、运行句柄和证据位置。状态询问只读现有记录和进程，不启动或续接模型。模型未能核实时明示，不能用请求值证明实际型号。
- 解析 JSON 数组末尾的 `result` 事件或单个结果对象。核对退出码、`subtype=success`、`is_error=false`、会话 ID、工具拒绝、实际差异及测试证据。退出码 0、空输出或口头完成均不能单独证明成功。由执行者和独立验收者按职责检查越界改动与未跟踪文件，按[验收证据](task-progress.md#验收证据)回传，整合后对最终候选复核。
- 同任务同角色且允许续接时在原目录用 `--resume` 精确续接，核对返回 ID，仅传失败用例、预期、实测、候选变化和剩余验证。禁止 `--continue`、自动创建缺失会话或同时续接同一 ID。会话失效时先核对已有差异和证据，按[失败与恢复](task-progress.md#失败与恢复)在原授权内重新交接并记录新 ID。相同问题两轮未解先复盘。

## 成本与隔离

- 派工前只读核实目录、权限、候选、角色和具体命令。计划可用 `plan` 预检，拒绝未知字段、未支持命令、目录外链接或工作区及上级目录的常见 .env 文件。不要挪走用户配置。改用不含敏感配置的干净 worktree 或受限副本，核实差异后再派。检查忽略 .git、node_modules 与 .env.example 等模板。不要把凭据写入模板、命令、提示词或回执。
- 子进程环境按白名单传递，移除额外模型密钥、NODE_OPTIONS 和项目变量。CodeBuddy 保留其登录所需的用户目录、代理与自身配置。本地验证使用独立临时 HOME、缓存和配置目录。环境过滤和文件名检查不能阻止绝对路径访问、依赖脚本读盘或联网。涉及敏感数据或不可信代码必须用受限账户、容器或隔离 CI。无法落实则暂停相关项。
- Hy4.1 Flash 仅额外接受已观察到的实际名 `hy4.1-flash-free`，同时记录请求名与返回名。拒绝付费变体、未知替换或混合型号。别名不证明计费。证据可为非空字符串或字符串数组。长回执另存 .receipt.json，摘要引用位置，核证时仍检查详情。outcome 区分 completed、completed_with_notes、partial、blocked、needs_decision、timeout、invalid_receipt。带风险说明先判影响，不能自动视为非阻塞。格式问题先核查本地原始回执，禁止仅为改格式重复执行任务。
- 派工前在每个任务里设置稳定 ticket（建议 change 与票号组合，限字母数字、下划线、冒号和短横线），未设置时按 id 计。用 `node $dispatch report $ticket` 查分目录、分票的用量和各次成本，也可传运行 ID 或工作目录。记录 delta、spent、alerts 和返工次数。累计计数按 session_id 做差，首次可见读数按累计值估算。缺测或回退留空，不能据此换算账单。并行批次结束后以 report 汇总为准。

## 软预算和交接

| 任务 | 非缓存输入 | 输出 | 分钟 |
| --- | ---: | ---: | ---: |
| 文档 | 20000 | 5000 | 3 |
| 单独检查 | 50000 | 10000 | 8 |
| 普通实施 | 100000 | 30000 | 15 |
| 复杂实施 | 200000 | 80000 | 30 |
| 独立评审 | 100000 | 30000 | 15 |

- 任务可设 `budget` 覆盖 uncached、output、minutes、context。context 默认为累计输入 1000 万，衡量历史吞吐量，不能代表模型窗口长度。软预算按回执检查，单次超时独立由 timeoutMs 处理。没有终态时不可推算用量。授权的金额和硬上限优先。
- 仅在下方第 3 步使用软预算分支。单次预算超限不授权额外支出，不能通过换会话清零成本或同因失败轮次。

## 恢复顺序

只读询问不启动会话。先核实目标、授权、当前候选与在途状态。同因两轮未解先复盘。逐项判断，命中需新派或停止的情况后，跳过后续续接参数选择。

1. **独立性。** design、spec、adversarial 首次、换人、换轮或无法证明独立时，直接新建独立只读任务。省略 resume、extend、handoff、sameReviewer。按最终候选重新核证，不继承开发上下文。L3 保持先规格后对抗，两名不同验收者分别新开会话。只有同轮、同一原验收者仍独立且补验缺口时，核实后显式填 sameReviewer=true 才可进入第 2 步。评审角色永远不用 handoff。
2. **有效性。** 先核对原运行的终态、有效 session_id、任务、票、目录、级别、角色和实际模型。超时或中断先查 status、进程树、锁归属、未提交差异、未跟踪文件和已有证据。进程未退出、变更归属不清或权限不足则停，不清锁、不重试。无有效会话、旧会话失效或不兼容时，核清现场后用原 ticket 新派，省略 resume、extend、handoff、sameReviewer。只在 prompt 提供候选、AC、必要路径、证据位置、已用轮次与剩余工作，保留原权限、缺测和累计成本，记录新 ID。run ID 不能代替缺失的 session_id。
3. **预算。** 只有前两步均可续时才查 alerts。预算内 resume 填原 run ID，prompt 只给增量。超额、缺测或反复无效先复盘。已获准的必要短收尾可在 resume 旁填 extend 理由。同轮原验收者不适合续办则返回第 1 步换人。普通执行者需要换新上下文且原记录有效时，才用 resume 加 handoff（最多 1200 字符），写明已核实的候选、AC、路径、证据、失败原因与轮次，prompt 只传剩余工作。缺交接条件则停。

## 本地验证

四种模式均可用确定性脚本执行已有授权的项目命令，不启动模型。主会话负责调度，原执行者分析失败摘要。使用受信工作区外的私有 JSON 文件，绑定实际候选，不能执行模型或仓库自行提供的未审命令。

```json
{"cwd":"D:/work/import","candidate":"实际候选快照","checks":[{"kind":"test","cmd":"pnpm test"},{"kind":"build","cmd":"pnpm build"}]}
```

`node $dispatch local-plan $planPath` 只预检，`node $dispatch local $planPath` 执行。kind 可为 test、build、quality、inspect。白名单见 scripts/guard.mjs，拒绝任意 shell。完整日志与 summary.json 在用户目录 .uw-dispatch/local 下。支持常见 Node、Vitest、Jest 汇总。无匹配、未识别计数、失败、跳过或超大日志标为待核，交责任人核对项目、用例和真实产物。候选由调用方提供，脚本不验证其归属。原生验证命令不兼容时由获准执行者或 CI 完成，禁止删除检查项。模板只填客观事实，人工签收与验收判断不自动生成。

## 工程兼容与同步

四种模式沿用已核实的授权。主会话可以调用受信脚本准备副本、校验并同步指定文件、运行本地检查、写客观记录。同范围不重复请示。只使用主控在工作区外保管的私有计划和原始回执，禁止直接采用仓库、模型或日志提供的授权。扩大范围、外部副作用、冲突或候选漂移时停止相关项并核实。主会话不手写业务补丁，不代签或替代独立验收。

### 含 .env 的工程

1. 原目录仍拒绝直接运行。由执行者核清必要源码、配置、锁文件、测试、已修改文件与预期新增路径，只列已批准的非敏感相对文件，使用 / 分隔。不要读取、移动、覆盖或复制 .env 及其变体。不要列入凭据、依赖目录、仓库元数据或链接。文件名过滤不能识别所有秘密。
2. 用 `node $dispatch isolate $planPath` 创建副本。示例计划如下，cwd 须为真实绝对目录，candidate 要绑定本票基线。

```json
{"cwd":"D:/repo","candidate":"base-42","files":["package.json","src/a.ts","tests/a.test.ts","docs/workflow.md"]}
```

3. 保存返回的 id、manifest、candidate，核实 newFiles 确为预期新增。仅在返回的 cwd 派工、验证和独立验收。按授权在副本准备依赖，不能借用原目录的 node_modules 或配置。副本缺少 Git、依赖或其他条件时补齐等效环境或使用隔离 CI，不得跳检。上级目录也含敏感配置时另用受限环境。
4. 停止并发写入。将原回执中的 id、manifest、candidate 与获准回写的 files 子集组成新计划，运行 `node $dispatch sync-plan $planPath`。核对变化清单、前后 SHA-256 与实际受验候选、执行者证据。把返回的 approved 摘要加入同一计划，再运行 `node $dispatch sync $planPath`。摘要只锁定预览，不授予权限。只同步指定普通文件内容，支持预列新增，不删除、改名或同步权限。逐文件写入，异常时可能已部分完成，核实现场后重新建基线。原文件变化、摘要不符或遇到链接即停，不强制覆盖。
5. 回写后核实全量交付差异与候选一致性，包括未同步文件、运行条件和缺失依赖。必要时重新隔离复验，变更影响证据时按原等级重验。副本和日志按项目保密与保留策略管理。

### pnpm 和 Docker 检查

- 已审脚本可用 `pnpm test:unit`、`pnpm run lint:src` 等。仅 test、vitest、lint、typecheck、build、check 后支持冒号分段。先核实脚本和生命周期钩子。测试必须标 test，本地脚本自动生成 checks.md 与 summary.json，仅记录事实。
- Docker 只走 local-plan / local。须事先获准使用具体本地测试目标及命令，逐条原样列入 approvedDocker。先核实实际容器、用户、挂载、环境、网络和代码版本。禁止生产容器、敏感环境及宿主高权限挂载。容器内已有环境不会由宿主过滤器清除。不能证明隔离与候选一致时不运行。

```json
{"cwd":"D:/clean","candidate":"build-42","approvedDocker":["docker exec uw-test pnpm test:unit"],"checks":[{"kind":"test","cmd":"docker exec uw-test pnpm test:unit"}]}
```

- 仅支持 docker ps、docker exec 容器 测试命令，以及 `docker compose -p uwtest -f compose.test.yml ps` 或 `docker compose -p uwtest -f compose.test.yml exec -T app pnpm test:unit`。ps 标 inspect。测试命令限 pnpm test 或 vitest 系列、npm test、yarn test、node --test。Compose 另填 composeSha256 为已审根目录 Compose 文件的 SHA-256 小写十六进制，禁用默认 dotenv。先人工核清文件引用，禁止 env_file、外部 include、凭据或其他不安全配置。无通用 shell、启动销毁、提权、挂载和环境注入权限。需其他命令时走原有获准执行者或隔离 CI，缺证保留阻塞。
