import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { plan } from '../skills/unified-dev-workflow/scripts/dispatch.mjs'

const doc = file => readFileSync(new URL('../skills/unified-dev-workflow/' + file, import.meta.url), 'utf8')
const entry = doc('SKILL.md').split('## 执行索引')[0]
const codex = doc('references/codex-dispatch.md')

test('the developer uses /tdd across levels and receives the agreed test boundary', () => {
  const common = entry.split('## 3.')[0]
  assert.match(common, /各级.*实施者.*\/tdd.*先红后绿/)
  assert.match(entry.split('## 4. 派工与续接')[1], /首次派工.*测试边界.*\/tdd/)
  const loop = doc('references/vertical-slice-and-tdd.md').split('## 验证先行')[1]
  assert.match(loop, /公开入口.*一个.*测试.*最小实现.*下一/)
  assert.match(loop, /等价重构.*同条件复跑/)
})

// 仅做静态契约检查。宿主是否采纳参数要看真实派工记录。
test('first native dispatch selects a role in the main flow, including mixed modes', () => {
  const gate = entry.split('\n').find(line => line.includes('首次原生派工'))
  assert.ok(gate, 'missing native dispatch trigger before reference index')
  for (const token of ['--hybrid', '--ds', 'codex-dispatch.md#原生角色', 'model', 'reasoning_effort', 'fork_turns="none"']) {
    assert.ok(gate.includes(token), 'missing ' + token)
  }
  assert.match(codex, /list_agent_models/)
  assert.match(codex, /spawn_agent/)
  assert.doesNotMatch(entry, /gpt-6\./)
})

test('Codex role defaults keep implementation, testing and independent reviews separate', () => {
  const rows = codex.split('\n').filter(line => line.startsWith('|')).map(line =>
    line.split('|').slice(1, -1).map(s => s.replaceAll(String.fromCharCode(96), '').trim()))
  for (const [role, model, effort] of [
    ['常规功能', 'gpt-6.1-terra', 'high'],
    ['独立执行测试', 'gpt-6.1-terra', 'medium'],
    ['独立设计评审', 'gpt-6.1-terra', 'high'],
    ['独立规格验收', 'gpt-6.1-terra', 'high'],
    ['独立风险验收', 'gpt-6.2-sol', 'high'],
    ['机械文档', 'gpt-6-luna', 'medium']
  ]) {
    assert.deepEqual(rows.filter(([work]) => work.includes(role)).map(row => row.slice(1)), [[model, effort]], role)
  }
})

test('the four UW modes send only external roles to the CodeBuddy planner', () => {
  function route(mode, role, level = 'L2') {
    const task = { id: 'case1', role, cwd: import.meta.dirname, prompt: 'fixture' }
    return plan({ mode, level, tasks: [task] }).jobs[0].model
  }
  assert.throws(() => route('native', 'implement'), /unsupported mode/)
  for (const mode of ['hybrid', 'ds']) {
    assert.equal(route(mode, 'implement'), 'deepseek-v4.1-flash')
    for (const role of ['design', 'spec', 'adversarial']) {
      assert.throws(() => route(mode, role, 'L3'), /independent reviewers/)
    }
  }
  assert.equal(route('hybrid', 'check'), 'hy4.1-flash')
  assert.equal(route('low', 'spec'), 'hy4.1-flash')
  for (const role of ['spec', 'adversarial']) assert.equal(route('low', role, 'L3'), 'deepseek-v4.1-flash')
})

// 静态检查入口的决策位置，实际选人、耗时和缺陷发现仍需看执行记录。
test('resume and dispatch point to the same handoff decision before waking workers', () => {
  const progress = doc('references/task-progress.md')
  const link = 'references/task-progress.md#执行者与交接'
  const resume = entry.split('\n').find(line => line.includes('**继续**'))
  const dispatch = entry.split('## 4. 派工与续接')[1]
  assert.ok(resume?.includes(link), 'missing resume gate')
  assert.ok(dispatch?.includes(link), 'missing dispatch gate')
  const section = progress.split('## 执行者与交接')[1]?.split('\n## ')[0]
  assert.ok(section, 'missing handoff section')
  for (const term of ['在途', '原执行者', '新会话', '失败轮次', '原验收者', '独立重验', 'external-dispatch.md#恢复顺序']) {
    assert.ok(section.includes(term), 'missing lifecycle boundary ' + term)
  }
})

test('a wait timeout alone does not trigger a status check or duplicate work', () => {
  const dispatch = entry.split('## 4. 派工与续接')[1]
  assert.match(dispatch, /等待超时.*长等/)
  assert.match(dispatch, /单一写入者|同一写点.*一人/)
  assert.match(dispatch, /告警.*截止|截止.*告警/)
  assert.ok(doc('references/execution.md').includes('五分钟无有效信号'))
})

test('native waits specify an event-driven window bounded by the host and deadline', () => {
  const wait = entry.split('**等待**')[1]?.split('\n')[0] ?? ''
  assert.ok(wait.includes('references/codex-dispatch.md#原生等待'))
  const native = codex.split('## 原生等待')[1]?.split('\n## ')[0] ?? ''
  const args = native.match(/wait_agent\((\{[^}]+\})\)/)?.[1]
  assert.ok(args, 'missing explicit wait_agent call')
  assert.deepEqual(JSON.parse(args), { timeout_ms: 600000 })
  assert.match(native, /300000.*900000/)
  assert.match(wait, /短轮询|短间隔轮询/)
  assert.match(wait, /宿主上限.*剩余期限/)
  assert.match(native, /提前返回/)
})

test('CodeBuddy and hosts without global hooks can wait without querying a model', () => {
  const wait = entry.split('**等待**')[1]?.split('\n')[0] ?? ''
  assert.match(wait, /先做独立.*通知.*原句柄/)
  assert.match(wait, /外层等待覆盖内层/)
  const buddy = doc('references/codebuddy-dispatch.md')
  assert.match(buddy, /完成通知.*阻塞等待/)
  assert.doesNotMatch(buddy, /wait_agent|\.codex|SessionStart/)
  assert.match(doc('references/external-dispatch.md'), /同一进程句柄.*截止点/)
  assert.match(doc('references/execution.md'), /每 5 秒.*不唤醒模型/)
})

test('dispatch passes reporting triggers to a fresh worker without losing its final receipt', () => {
  const dispatch = entry.split('## 4. 派工与续接')[1]
  const reporting = dispatch.split('**汇报**')[1]?.split('\n')[0] ?? ''
  for (const term of ['派工', '阻塞', '关键风险', '决策', '立即', '常规进度', '完成', '回执']) {
    assert.ok(reporting.includes(term), 'missing worker reporting instruction ' + term)
  }
})

test('dispatch keeps implementation, integration and independent acceptance separate', () => {
  const dispatch = entry.split('## 4. 派工与续接')[1]
  assert.match(dispatch, /首次派工.*AC.*执行者.*验证脚本.*文档.*不代做已派工作/)
  assert.match(dispatch, /实施者兼任.*大型 L3.*冻结后.*新会话.*不得兼任 A\/B/)
  assert.match(entry, /定向回归.*冒烟.*自测.*停写后才冻结候选.*全检/)
  assert.match(dispatch, /长日志.*退出码.*首个失败.*证据位置/)
})

test('only difficult repairs route the original worker to optional diagnosing-bugs', () => {
  const rule = entry.split('\n').find(line => line.includes('diagnosing-bugs'))
  assert.match(rule ?? '', /原执行者.*仅.*根因难明.*偶发.*并发.*性能回退.*同因两轮未解.*加载.*diagnosing-bugs.*缺失沿原流程/)
  assert.match(entry, /两轮未解先由主控复盘.*授权内等效路径/)
  assert.equal(entry.match(/diagnosing-bugs/g)?.length, 1)
  assert.doesNotMatch(doc('references/vertical-slice-and-tdd.md'), /diagnosing-bugs/)
  const { dependencies } = JSON.parse(readFileSync(new URL('../skills.json', import.meta.url), 'utf8'))
  assert.ok(!dependencies['unified-dev-workflow']?.includes('diagnosing-bugs'))
})
