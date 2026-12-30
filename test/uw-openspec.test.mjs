import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'

const doc = file => readFileSync(new URL('../skills/unified-dev-workflow/' + file, import.meta.url), 'utf8')
const entry = doc('SKILL.md').split('## 执行索引')[0]
const artifacts = doc('references/ssot-and-artifacts.md')
const phases = doc('references/workflow-phases.md')

test('explicit archive includes scoped local delivery with independent push permissions', () => {
  const archive = phases.split('## 归档前检查')[1]
  assert.match(entry, /明确.*归档.*本地提交.*推送/)
  assert.match(archive, /用户或项目.*不提交/)
  assert.match(archive, /暂存.*未跟踪/)
  assert.match(archive, /主规格.*归档.*提交/)
  assert.match(archive, /提交.*哈希.*剩余/)
  assert.match(archive, /已归档.*待提交/)
})

test('cleanup is part of ending a run even when no archive is requested', () => {
  const cleanup = doc('references/external-dispatch.md').split('## 环境收尾')[1]?.split('\n## ')[0] ?? ''
  assert.match(entry, /环境收尾.*残留/)
  assert.match(cleanup, /失败.*取消.*中断/)
  assert.match(cleanup, /worktree.*未提交/)
  assert.match(cleanup, /回查.*残留/)
})

test('archive rechecks temporary resources before sync, move or commit and reports retained space', () => {
  const archive = phases.split('## 归档前检查')[1]
  const gate = archive.split('**划定提交范围**')[0]
  const cleanup = doc('references/external-dispatch.md').split('## 环境收尾')[1].split('\n## ')[0]
  assert.match(entry, /\*\*归档\*\*.*环境.*同步/)
  assert.ok(gate.includes('external-dispatch.md#环境收尾'))
  assert.match(gate, /retainedTemp.*回查/)
  assert.match(gate, /已清理.*明确保留.*暂停归档/)
  assert.match(cleanup, /位置.*占用.*未知/)
  assert.match(cleanup, /不跟随.*链接/)
  assert.match(archive.split('**确认终态**')[1], /环境.*占用/)
})

test('plan recovery before provisioning and carry unresolved cleanup into the next handoff', () => {
  const cleanup = doc('references/external-dispatch.md').split('## 环境收尾')[1].split('\n## ')[0]
  assert.match(entry, /创建临时资源前.*回收方式.*主控.*待办/)
  assert.match(cleanup, /创建前.*自动释放.*没有安全回收路径.*先不创建/)
  assert.match(cleanup, /blocked by policy.*停止.*不换命令/)
  assert.match(cleanup, /续办.*交接.*归档.*主控核实释放后才关闭/)
  assert.match(cleanup, /cleanup-status.*只读.*运行 ID/)
  assert.match(doc('references/task-progress.md'), /交接与续办.*待回收资源.*retainedTemp/)
  assert.match(phases, /各轮运行记录.*待回收项.*回查/)
})

test('Change planning borrows vertical slices without publishing tickets', () => {
  const planning = artifacts.split('## 规划完成标准')[1] ?? ''
  assert.match(entry, /tasks\.md.*to-tickets.*垂直切片/)
  for (const token of ['to-tickets', 'tasks.md', '独立验收', '阻塞', 'AC', '验证入口', '不建票']) {
    assert.ok(planning.includes(token), 'missing planning rule ' + token)
  }
  assert.match(planning, /扩展.*迁移.*收缩/)
})

test('task dependencies name a required output and keep scheduling separate', () => {
  const planning = artifacts.split('## 规划完成标准')[1] ?? ''
  assert.match(planning, /前置.*产物.*排程/)
  assert.match(planning, /迁移.*只依赖.*扩展.*全部.*收缩/)
  assert.match(planning, /新旧.*预期/)
  assert.match(planning, /不变.*回读|回读.*不变/)
  assert.match(planning, /普通段落.*复选框/)
})

const example = doc('PROMPT.md').split('```md')[1].split('```')[0].trim()
test('each example checkbox identifies a deliverable, dependencies and observable AC', () => {
  const rows = example.split(/(?=^- \[[ x]\] )/m).filter(line => line.startsWith('- ['))
  assert.equal(rows.length, 3)
  assert.ok(example.indexOf('## 需求') === 0 && example.indexOf('## 任务') > 0)
  for (const [i, line] of rows.entries()) {
    assert.ok(line.startsWith('- [ ] 1.' + (i + 1) + ' '))
    assert.match(line, /前置(无| 1\.1).*\r?\n  - AC\d/)
  }
  assert.match(rows[2], /前置无/)
  assert.equal(example.match(/^\s*- \[[ x]\]/gm)?.length, 3)
})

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
  assert.match(review, /\[change-review\]\(\.\.\/\.\.\/change-review\/SKILL\.md\).*C1–C7/)
  assert.match(review, /C7.*长期回归验收/)
  for (const token of ['change-review', '自审', '父版', 'P0/P1', '增量', '未参与设计']) {
    assert.ok(review.includes(token), 'missing reuse condition ' + token)
  }
})

test('key journey automation is planned and checked separately from independent acceptance', () => {
  const gate = phases.split('### 长期回归验收')[1].split('### 独立设计评审')[0]
  assert.match(entry, /关键业务流程.*长期回归验收.*不得签收/)
  assert.match(example, /E2E.*AC1.*回归命令/)
  assert.match(gate, /项目交付范围.*回归命令或 CI/)
  assert.match(gate, /验收前.*交付时.*独立验收/)
  assert.match(gate, /跳过.*重试.*不得签收/)
})

test('Verify belongs to A and follows independent user-facing checks', () => {
  const acceptance = phases.split('## 分级验收')[1].split('\n## ')[0]
  const a = acceptance.slice(acceptance.indexOf('**A '), acceptance.indexOf('**B '))
  assert.ok(a.indexOf('黑盒') >= 0 && a.indexOf('openspec-verify-change') > a.indexOf('黑盒'))
  for (const token of ['完整性', '正确性', '一致性', '实测']) assert.ok(a.includes(token), token)
  assert.ok(acceptance.includes('A、B 必须不同'))
})

// 仅操作临时项目和其中新建的 Git 仓库。
test('OpenSpec CLI exposes progress and supports a scoped local archive commit', t => {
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
  writeFileSync(join(change, 'proposal.md'), '## Why\nExport all filtered rows.\n\n## What Changes\n- Export all pages.\n')
  writeFileSync(join(change, 'design.md'), '## Decisions\nUse the existing reader.\n')
  writeFileSync(join(change, 'specs', 'ledger', 'spec.md'), '## ADDED Requirements\n### Requirement: Export\nExport SHALL cover all rows.\n#### Scenario: Multiple pages\n- **WHEN** exporting\n- **THEN** all matching rows are present\n')
  assert.equal(apply().state, 'blocked')
  const tasks = join(change, 'tasks.md')
  const partial = example.replace('- [ ] 1.1', '- [x] 1.1')
  writeFileSync(tasks, partial)
  assert.equal(query('status').isComplete, true)
  const pending = apply()
  assert.equal(pending.state, 'ready')
  assert.equal(pending.progress.remaining, 2)
  assert.ok(pending.contextFiles.tasks)
  assert.equal(pending.tasks.length, 3)
  assert.match(pending.tasks.find(task => !task.done).description, /^1\.2 .*前置 1\.1/)
  assert.match(pending.tasks[2].description, /^1\.3 .*前置无/)
  writeFileSync(tasks, partial.replaceAll('- [ ]', '- [x]'))
  assert.equal(apply().state, 'all_done')

  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_/i.test(k)))
  env.GIT_CONFIG_NOSYSTEM = '1'
  env.GIT_CONFIG_GLOBAL = join(cwd, 'empty.gitconfig')
  const git = (...args) => {
    const result = spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', ...args],
      { cwd, env, encoding: 'utf8', windowsHide: true })
    assert.equal(result.status, 0, result.stderr)
    return result.stdout.trim()
  }
  git('init', '-q')
  git('add', '--', 'openspec')
  git('commit', '-qm', 'Plan ledger export')
  writeFileSync(join(cwd, 'personal.md'), 'user staged\n')
  git('add', '--', 'personal.md')
  writeFileSync(join(cwd, 'personal.md'), 'user unstaged\n')
  const staged = git('diff', '--cached', '--', 'personal.md')
  writeFileSync(join(cwd, 'export.js'), 'export const rows = pages => pages.flat()\n')
  writeFileSync(join(cwd, 'export.test.js'), 'import {rows} from "./export.js"\n')
  const spec = 'openspec/specs/ledger/spec.md'
  mkdirSync(join(cwd, 'openspec/specs/ledger'), {recursive: true})
  const delta = readFileSync(join(change, 'specs/ledger/spec.md'), 'utf8')
  writeFileSync(join(cwd, spec), '# Ledger Specification\n\n## Purpose\nAllow finance teams to export every matching ledger row across all pages for reconciliation.\n\n'+delta.replace('## ADDED Requirements','## Requirements'))
  for (const args of [['validate',name,'--strict'], ['archive',name,'--skip-specs','-y'], ['validate','--specs','--strict']]) {
    const result = run(...args)
    assert.equal(result.status, 0, result.stderr + result.stdout)
  }
  const archived = readdirSync(join(cwd, 'openspec/changes/archive')).find(f => f.endsWith('-'+name))
  assert.ok(archived)
  const scope = ['export.js','export.test.js',spec,'openspec/changes/'+name,'openspec/changes/archive/'+archived]
  git('add','--',...scope)
  git('commit','--only','-qm','Deliver and archive ledger export','--',...scope)
  const committed = git('ls-tree','-r','--name-only','HEAD').split(/\r?\n/)
  for (const file of [...scope.slice(0,3),scope[4]+'/tasks.md']) assert.ok(committed.includes(file),file)
  assert.ok(!committed.some(f => f.startsWith(scope[3]+'/') || f === 'personal.md'))
  assert.equal(git('diff','--cached','--','personal.md'),staged)
  assert.equal(git('status','--porcelain'),'AM personal.md')
  assert.equal(readFileSync(join(cwd,'personal.md'),'utf8'),'user unstaged\n')
})
