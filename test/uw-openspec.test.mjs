import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'

const doc = file => readFileSync(new URL('../skills/unified-dev-workflow/' + file, import.meta.url), 'utf8')
const entry = doc('SKILL.md').split('## 执行索引')[0]
const artifacts = doc('references/ssot-and-artifacts.md')
const phases = doc('references/workflow-phases.md')

test('existing Change has an execution route distinct from planning and authorization', () => {
  assert.ok(entry.includes('ssot-and-artifacts.md#已有变更'))
  assert.ok(entry.includes('ssot-and-artifacts.md#规划完成标准'))
  const route = artifacts.split('## 已有变更')[1]?.split('\n## ')[0] ?? ''
  for (const token of ['openspec status --change', 'openspec instructions apply --change', 'contextFiles',
      'progress', 'tasks', 'blocked', 'ready', 'all_done', '授权', '独立验收']) {
    assert.ok(route.includes(token), 'missing OpenSpec route guard ' + token)
  }
})

test('design review reuse checks independence, baseline and outstanding blockers', () => {
  const review = phases.split('### 独立设计评审')[1].split('\n## ')[0]
  for (const token of ['change-review', '自审', '父版', 'P0/P1', '增量', '未参与设计']) {
    assert.ok(review.includes(token), 'missing reuse condition ' + token)
  }
})

test('Verify belongs to A and follows independent user-facing checks', () => {
  const acceptance = phases.split('## 分级验收')[1].split('\n## ')[0]
  const a = acceptance.slice(acceptance.indexOf('**A '), acceptance.indexOf('**B '))
  assert.ok(a.indexOf('黑盒') >= 0 && a.indexOf('openspec-verify-change') > a.indexOf('黑盒'))
  for (const token of ['完整性', '正确性', '一致性', '实测']) assert.ok(a.includes(token), token)
  assert.ok(acceptance.includes('A、B 必须不同'))
})

// 可选 CLI 合约测试。仅在临时项目中读取命令输出，无须建立真实 Change 或安装各宿主的 Skill。
test('OpenSpec CLI exposes missing materials, pending tasks and a fully checked list', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'devkit-openspec-'))
  t.after(() => rmSync(cwd, {recursive: true, force: true}))
  const name = 'test-ledger'
  const change = join(cwd, 'openspec', 'changes', name)
  mkdirSync(join(change, 'specs', 'ledger'), {recursive: true})
  writeFileSync(join(cwd, 'openspec', 'config.yaml'), 'schema: spec-driven\n')
  writeFileSync(join(change, '.openspec.yaml'), 'schema: spec-driven\n')
  const run = (...args) => {
    const win = process.platform === 'win32'
    return spawnSync(win ? 'powershell.exe' : 'openspec',
      win ? ['-NoProfile', '-NonInteractive', '-Command', 'openspec ' + args.join(' ') + '; exit $LASTEXITCODE'] : args,
      { cwd, encoding: 'utf8', timeout: 20000, env: {...process.env, OPENSPEC_TELEMETRY: '0'} })
  }
  const version = run('--version')
  if (version.error?.code === 'ENOENT' || version.stderr?.includes('CommandNotFoundException')) {
    return t.skip('OpenSpec CLI is optional')
  }
  assert.equal(version.status, 0, version.stderr)
  const query = (...args) => {
    const result = run(...args, '--change', name, '--json')
    assert.equal(result.status, 0, result.stderr)
    return JSON.parse(result.stdout)
  }
  const apply = () => query('instructions', 'apply')
  writeFileSync(join(change, 'proposal.md'), '## Why\nExport all filtered rows.\n')
  writeFileSync(join(change, 'design.md'), '## Decisions\nUse the existing reader.\n')
  writeFileSync(join(change, 'specs', 'ledger', 'spec.md'), '## ADDED Requirements\n### Requirement: Export\nExport SHALL cover all rows.\n#### Scenario: Multiple pages\n- **WHEN** exporting\n- **THEN** all matching rows are present\n')
  assert.equal(apply().state, 'blocked')
  const tasks = join(change, 'tasks.md')
  writeFileSync(tasks, '- [x] 1.1 Read all pages\n- [ ] 2.1 Check exported rows\n')
  assert.equal(query('status').isComplete, true)
  const pending = apply()
  assert.equal(pending.state, 'ready')
  assert.equal(pending.progress.remaining, 1)
  assert.ok(pending.contextFiles.tasks)
  assert.deepEqual(pending.tasks.filter(task => !task.done).map(task => task.description), ['2.1 Check exported rows'])
  writeFileSync(tasks, '- [x] 1.1 Read all pages\n- [x] 2.1 Check exported rows\n')
  assert.equal(apply().state, 'all_done')
})
