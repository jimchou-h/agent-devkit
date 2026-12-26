import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
const gate=join(import.meta.dirname,'../skills/web-code-move-gated/scripts/scan-gate.mjs');
function setup(t) {
  const root=fs.mkdtempSync(join(os.tmpdir(),'web gate-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const target=join(root,'目标'),task=join(root,'migration/orders'),docs=join(task,'docs');
  fs.mkdirSync(docs,{recursive:true});
  fs.mkdirSync(join(target,'src'),{recursive:true});
  const put=(dir,file,s)=>fs.writeFileSync(join(dir,file),s);
  const doc=(f,s)=>put(docs,f,s);
  const cfg={candidate:'test-r1',profile:'web',sourceRoots:['src'],parityScope:['src/a.js','src/b.js'],
    mockChecks:['MC-1'],flows:['FLOW-1'],visualChecks:['UI-1'],bannedPackages:['old-ui'],
    buildCommand:['node','check.cjs'],typecheckCommand:['node','check.cjs'],e2eCommand:['node','test.cjs']};
  function configure(){put(task,'scan-gate.config.json',JSON.stringify(cfg));}
  configure();
  const source=s=>put(target,'src/App.tsx',s);
  source('export const App = () => <div>Hello</div>');
  put(target,'check.cjs',"require('node:fs').writeFileSync('ran','yes')");
  const e2e=s=>put(target,'test.cjs',s);
  e2e("require('node:test')('example',()=>{})");
  const state='00_MIGRATION_STATE.md';
  doc(state,'状态: IN_PROGRESS\n');
  const evidence=(f,id,s='PASS')=>doc(f,'| ID | 状态 | 证据 |\n| --- | --- | --- |\n| '+id+' | '+s+' | proof-1 |\n');
  evidence('03_MOCK_PLAN.md','MC-1');
  evidence('06_FLOW_PARITY.md','FLOW-1');
  evidence('08_VISUAL.md','UI-1');
  const ledger=rows=>doc('07_PARITY_LEDGER.md','| 旧文件 | 状态 | 证据 |\n| --- | --- | --- |\n'+rows.map(f=>'| '+f+' | PASS | proof-2 |').join('\n'));
  ledger(cfg.parityScope);
  function run(code,...extra) {
    const r=spawnSync(process.execPath,[gate,'--target',target,'--task','orders','--docs-root',root,...extra],{encoding:'utf8',timeout:20000,env:{...process.env,NODE_TEST_CONTEXT:undefined}});
    assert.equal(r.status,code,r.stderr+r.stdout);
    const finished=code===0 && extra.includes('--finish');
    assert.equal(fs.readFileSync(join(docs,state),'utf8').includes('FINISHED'),finished);
    return r.stdout+r.stderr;
  }
  const plan=()=>JSON.parse(run(0,'--plan')).approved;
  const finish=(code,digest=plan())=>run(code,'--approved',digest,'--finish');
  return {run,plan,finish,configure,cfg,ledger,evidence,e2e,source,ran:()=>fs.existsSync(join(target,'ran'))};
}
test('plan has no side effects, scan does not finish, complete evidence finishes',t=>{
  const f=setup(t),approved=f.plan();
  assert(!f.ran());
  f.run(0,'--approved',approved);
  assert(f.ran());
  f.finish(0,approved);
});
test('scope shrink, empty scope, missing E2E and traversal fail before execution',t=>{
  const f=setup(t),digest=f.plan();
  f.cfg.parityScope.pop();f.configure();f.ledger(f.cfg.parityScope);f.finish(2,digest);
  f.cfg.parityScope=[];f.configure();f.run(2,'--plan');
  f.cfg.parityScope=['a'];delete f.cfg.e2eCommand;f.configure();f.run(2,'--plan');
  f.cfg.e2eCommand=['node','../other.cjs'];f.configure();f.run(2,'--plan');
  assert(!f.ran());
});
test('evidence must cover the exact file set and contain no pending rows',t=>{
  const f=setup(t),digest=f.plan();
  f.ledger(['src/a.js']);assert.match(f.finish(1,digest),/覆盖范围/);
  f.ledger(f.cfg.parityScope);f.evidence('08_VISUAL.md','UI-1','PENDING');assert.match(f.finish(1,digest),/08_VISUAL/);
});
test('zero matching or skipped tests block delivery',t=>{
  const f=setup(t);
  f.e2e("console.log('No tests found')");f.finish(1);
  f.e2e("console.log('3 passed 1 skipped')");f.finish(1);
});
test('candidate drift and old framework or package residue fail',t=>{
  const f=setup(t),digest=f.plan();
  f.source("import x from 'old-ui/button'");f.finish(2,digest);f.finish(1);
  f.cfg.profile='vue2-to-vue3';f.configure();f.source('new Vue({})');f.finish(1);
  assert(!f.ran());
});
