import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = path => readFileSync(new URL('../skills/' + path, import.meta.url), 'utf8')
const phases = read('unified-dev-workflow/references/workflow-phases.md')

test('project navigation routes design choices to relevant principles and keeps the static exception', () => {
  const guide = read('architecture-governance/references/principles.md')
  const navigation = guide.split('## 架构阅读入口')[1].split('```markdown')[1].split('```')[0]
  for (const title of ['设计原则', '职责与依赖', '架构不变量']) {
    assert.ok(navigation.includes('(ARCHITECTURE.md#' + title + ')'))
    assert.ok(guide.includes('## ' + title))
  }
  assert.match(navigation, /抽象.*设计原则.*相关/)
  assert.match(navigation, /静态.*行为不变.*跳过/)
})

test('C3 checks a concrete future change without making ADR paperwork a gate', () => {
  const review = read('change-review/SKILL.md')
  const c3 = review.split('| C3 ')[1].split('| C4 ')[0]
  assert.match(c3, /下次.*变化/)
  assert.match(c3, /重大.*取舍/)
  assert.match(review, /不因.*ADR.*阻塞/)
})

test('UW keeps architecture checks in planning, candidate preparation, A and archive', () => {
  const entry = read('unified-dev-workflow/SKILL.md')
  assert.match(entry, /规划\*\*.*架构影响/)
  assert.match(entry, /实施\*\*.*架构.*冻结候选/)
  const impact = phases.split('### 架构影响')[1].split('### ')[0]
  assert.match(impact, /无.*不.*初始化/)
  assert.match(impact, /ADR.*design\.md/)
  const a = phases.split('**A 规格验收**')[1].split('**B 独立风险验收**')[0]
  assert.match(a, /先黑盒.*同轮.*一致性.*候选差异.*调用路径/s)
  const archive = phases.split('## 归档前检查')[1]
  assert.match(archive.split('**同步与归档**')[0], /架构.*决策/)
  assert.match(archive.split('**同步与归档**')[1], /回读.*决策/)
})
