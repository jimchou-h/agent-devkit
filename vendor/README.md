# 第三方技能快照

这三份中文技能取自已在使用的本机版本。上游项目是 [Matt Pocock / skills](https://github.com/mattpocock/skills)，原作者许可见 [MIT 声明](LICENSE.mattpocock)。本机安装记录没有对应的上游提交号。以本仓库 Git 记录标识快照版本，保留已有翻译及示例，未改写技能正文。

| 本地入口 | 上游对照 | 需要一起保留的文件 |
| --- | --- | --- |
| [grill-me](grill-me/SKILL.md) | [原入口](https://github.com/mattpocock/skills/tree/main/skills/productivity/grill-me) | 调用 grilling，安装和导出自动带上 |
| [grilling](grilling/SKILL.md) | [访谈](https://github.com/mattpocock/skills/tree/main/skills/productivity/grilling) | 单文件 |
| [tdd](tdd/SKILL.md) | [测试驱动开发](https://github.com/mattpocock/skills/tree/main/skills/engineering/tdd) | tests.md、mocking.md、refactoring.md |

更新时核对上游版本、许可和中文差异，用 `npm run doctor` 检查引用与安装状态，用 `npm test` 验证安装和导出。单独分发时保留第三方许可。OpenSpec 由官方 CLI 临时生成，配置见 [skills.json](../skills.json)。
