import {test,after} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {collect,plan,outcome} from './dispatch.mjs'
import {envFor,redact,preflight} from './guard.mjs'
import {summarize,local} from './local.mjs'
import {rollup,delta} from './cost.mjs'
import {profile,assess,continuation} from './budget.mjs'
const base=fs.mkdtempSync(path.join(os.tmpdir(),'uw69-'))
const cwd=path.join(base,'workspace')
fs.mkdirSync(cwd)
after(()=>fs.rmSync(base,{recursive:true,force:true}))
const model='hy4.1-flash',job={id:'task',cwd,role:'implement',model,prompt:'delta'}
const result={status:'done',ac:{A:'通过'},candidate:'abc',changes:[],checks:[{cmd:'test',exit:0,pass:1,fail:0,skip:0}],risks:[],repairs:0,evidence:['a','b']}
const usage={input_tokens:100,cache_read_input_tokens:60,output_tokens:5}
const terminal={type:'result',subtype:'success',is_error:false,model:model+'-free',usage,session_id:'s',result}
test('P0 accepts only exact observed free alias and normalized evidence',()=>{
 assert.equal(collect(terminal,job,0).actual,terminal.model)
 assert.equal(outcome(collect(terminal,job,0)),'completed')
 for(const m of [model+'-paid',model+'-free2','other'])assert.equal(collect({...terminal,model:m},job,0).reason,'unexpected model')
 assert.equal(outcome(collect({...terminal,result:{...result,evidence:'a'.repeat(2400),risks:['review']}},job,0)),'completed_with_notes')
 assert.equal(outcome(collect({...terminal,result:{...result,status:'blocked'}},job,0)),'blocked')
 assert.equal(outcome(collect({...terminal,result:{...result,decision:'choose'}},job,0)),'needs_decision')
})
test('P0 environment, dotenv names, redaction and argument checks',()=>{
 process.env.UW_TEST_SECRET='hidden'
 assert.equal(envFor(base).UW_TEST_SECRET,undefined)
 assert.equal(envFor(base,true).HOME,base)
 assert.ok(!redact('error token=hidden').includes('hidden'))
 const dir=path.join(base,'envtest');fs.mkdirSync(dir)
 fs.writeFileSync(path.join(dir,'.env.local'),'dummy=none')
 assert.doesNotThrow(()=>preflight(dir))
 for(const c of ['node -e bad','npm config get','git push','pnpm test --env-file x'])
 assert.throws(()=>plan({level:'L1',mode:'low',tasks:[{...job,commands:[c]}]}))
})
test('P1 fail closed on unmatched tests, failures and skips',()=>{
 for(const text of ['No test files found','No projects matched','all fine','Tests 1 failed | 1 passed','Tests 2 passed | 1 skipped'])
 assert.ok(summarize(text,0,'test').reason)
 assert.equal(summarize('Tests: 2 passed, 2 total',0,'test').pass,2)
 assert.ok(summarize('lint failed',1,'quality').reason)
})
test('browser runner summaries must not hide skips, interrupted runs or retry-only passes',()=>{
 assert.equal(summarize('  2 passed (1.3s)',0,'test').pass,2)
 for(const label of ['flaky','skipped','failed','interrupted','did not run']){
  assert.ok(summarize('  1 '+label+'\n  2 passed (1.3s)',0,'test').reason,label)
 }
})
test('P1 real isolated Node test, evidence stays on disk',()=>{
 fs.writeFileSync(path.join(cwd,'sample.test.mjs'),"import test from 'node:test';import assert from 'node:assert/strict';test('clean',()=>{assert.equal(process.env.UW_TEST_SECRET,undefined);assert.equal(process.env.HOME,process.env.TEMP)})")
 const spec={cwd,candidate:'a',checks:[{cmd:'node --test sample.test.mjs',kind:'test'}]}
 const r=local(spec,base)
 assert.equal(r.state,'received',JSON.stringify(r));assert.equal(r.checks[0].pass,1)
 assert.ok(fs.existsSync(r.checks[0].file))
})
test('P1 cumulative sessions, missing counters and resets',()=>{
 const t={cwd,id:'x',ticket:'T',ms:7,session:'s',usage,started:'1'}
 const a=rollup([t,{...t,started:'2',usage:{...usage,input_tokens:150}},{...t,started:'3',usage:null}])[0]
 assert.deepEqual([a.input,a.cached,a.uncached,a.output,a.missing],[150,60,90,5,1])
 assert.equal(delta(usage,{...usage,input_tokens:200}),null)
})
test('P2 soft caps rotate using only explicit handoff, preserve scope',()=>{
 const old={...job,level:'L2',state:'received',session:'old',usage,summary:result,actual:model+'-free',ms:20}
 const budget=profile('implement',false,{uncached:10})
 assert.deepEqual(assess(usage,20,budget,delta(usage)),['uncached'])
 assert.throws(()=>continuation({...old,usage:null},job,profile('implement',false)),/budget review/)
 assert.throws(()=>continuation(old,job,budget),/budget review/)
 assert.equal(continuation(old,{...job,extend:'one last check',extensionApproval:'ticket-7'},budget).session,'old')
 const id='a'.repeat(36);fs.mkdirSync(path.join(base,id));fs.writeFileSync(path.join(base,id,'task.json'),JSON.stringify(old))
 const t={...job,resume:id,handoff:'candidate abc, test remaining',budget:{uncached:10}}
 const next=plan({mode:'low',level:'L2',tasks:[t]},base).jobs[0]
 assert.ok(next.rotation&&!next.session&&next.prompt.includes('candidate abc'))
 assert.throws(()=>continuation(old,{...t,role:'spec'},budget))
})
test('85: reviewer replacement starts fresh, same-round original reviewer may resume',()=>{
 const id='b'.repeat(36), model='deepseek-v4.1-flash'
 const t={...job,role:'spec',model}
 const old={...t,level:'L3',state:'received',session:'review',actual:model,usage,ms:20,summary:result}
 fs.mkdirSync(path.join(base,id));fs.writeFileSync(path.join(base,id,'task.json'),JSON.stringify(old))
 const inspect=opts=>plan({mode:'low',level:'L3',tasks:[{...t,...opts}]},base).jobs[0]
 assert.equal(inspect({}).session,undefined)
 assert.equal(inspect({role:'adversarial'}).session,undefined)
 for(const role of ['spec','design','adversarial']){
  assert.throws(()=>inspect({role,resume:id}),/fresh independent/)
  assert.throws(()=>inspect({role,resume:id,handoff:'new',sameReviewer:true}),/fresh independent/)
 }
 const same={resume:id,sameReviewer:true}
 assert.equal(inspect(same).session,'review')
 const over={...same,budget:{uncached:10}}
 assert.throws(()=>inspect(over),/review budget/)
 assert.equal(inspect({...over,extend:'one authorized same-round check',extensionApproval:'ticket-8'}).session,'review')
})
test('93: timeout or missing ID preempts all budget continuations',()=>{
 const id='c'.repeat(36),dir=path.join(base,id)
 fs.mkdirSync(dir)
 const inspect=opts=>plan({mode:'low',level:'L2',tasks:[{...job,ticket:'T',...opts}]},base).jobs[0]
 for(const bad of [{outcome:'timeout',session:'stale'},{reason:'timeout: old record'},{session:null}]){
  fs.writeFileSync(path.join(dir,'task.json'),JSON.stringify({...job,ticket:'T',state:'attention',level:'L2',actual:model,...bad}))
  for(const opt of [{},{extend:'short'},{handoff:'next'}])assert.throws(()=>inspect({resume:id,...opt}),/verify processes, locks/)
 }
 const fresh=inspect({})
 assert.equal(fresh.ticket,'T');assert.equal(fresh.session,undefined)
 assert.throws(()=>inspect({sameReviewer:true}),/only/)
})
