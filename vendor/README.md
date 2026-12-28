# Matt Pocock 英文技能

从 [mattpocock/skills 的提交 a4351dd](https://github.com/mattpocock/skills/tree/a4351dd7ce7ab86cc94a183efb05abaccbae2470/skills) 原样收录以下 8 个目录，保留 [MIT 许可](LICENSE.mattpocock)。用同一提交替换原有 3 个中文快照，便于换机复现和核对更新。安装使用仓库里的文件，不跟随上游分支自动变化。

| 技能 | 用途 | 单独安装或导出时附带 |
| --- | --- | --- |
| [setup-matt-pocock-skills](setup-matt-pocock-skills/SKILL.md) | 在项目中配置工单、分诊标签和领域文档 | 跟踪工具及领域文档模板 |
| [grill-me](grill-me/SKILL.md) | 追问需求和取舍 | grilling |
| [grilling](grilling/SKILL.md) | 按依赖分轮提问 | — |
| [grill-with-docs](grill-with-docs/SKILL.md) | 讨论需求并沉淀术语和架构决定 | grilling、domain-modeling |
| [domain-modeling](domain-modeling/SKILL.md) | 明确领域概念、边界和决策 | 词汇表与 ADR 模板 |
| [to-tickets](to-tickets/SKILL.md) | 拆分可验收任务，按批准范围发布工单 | setup-matt-pocock-skills |
| [tdd](tdd/SKILL.md) | 从公开行为的失败测试开始实现 | 测试和模拟示例 |
| [diagnosing-bugs](diagnosing-bugs/SKILL.md) | 复现复杂缺陷、排查性能退化 | 人工协助复现的 Bash 模板 |

## 安装与升级

- `npm run setup` 补齐缺失项。只装部分技能可用 `npm run install:skills -- grill-with-docs to-tickets`。安装本身不会执行项目初始化、创建工单或改动业务仓库。见[中文调用示例](../docs/GUIDE.md#调用示例)。
- 旧版升级先用 `npm run list:skills` 比对，把确认要替换的旧目录完整移至技能搜索路径之外，再按名称安装并运行 `npm run doctor`。避免混入已移除的 `tdd/refactoring.md` 或旧词汇表模板。
- 新版默认使用 `GLOSSARY.md`。已有 `CONTEXT.md` 的项目可在调用时指定沿用原文件。若要迁移，先核实用途，再同步修改项目引用，避免同时维护两套词汇表。

## 更新来源

维护者从同一上游提交的 `skills/productivity/` 取 grill-me、grilling，其余取自 `skills/engineering/`。核对完整目录、许可、引用和依赖，更新这里的提交链接及 [skills.json](../skills.json)，再运行 `npm test` 和 `npm run doctor`。导出会附带许可。
