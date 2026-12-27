import {test,after} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {probe} from './preflight.mjs'
import {local} from './local.mjs'
import {readiness} from './readiness.mjs'
import {run,plan} from './dispatch.mjs'
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'uw7-'))
after(()=>fs.rmSync(tmp,{recursive:true,force:true}))
const base=path.join(tmp,'store')
const dir=name=>{const d=path.join(tmp,name);fs.mkdirSync(d);return d}
const cwd=dir('work')
const put=(file,data)=>fs.writeFileSync(path.join(cwd,file),data)
put('a.cjs',"require('node:test')('example',()=>{})")
put('b.cjs',"require('node:test')('example',()=>{})")
const check=(file,optional=false)=>({cmd:'node --test '+file,kind:'test',inputs:[file],optional})
const initial={cwd,candidate:'v1',environment:'fixture-1',checks:[check('a.cjs'),check('b.cjs',true)]}
test('offline probe aggregates missing tooling, dependencies, stale permissions without running commands',()=>{
  const needs={tools:['node','uw-no-such-tool'],paths:['a.cjs','missing'],writable:['.'],capabilities:[{name:'network',verified:true,evidence:'ci',expires:'2000-01-01'}]}
  assert.deepEqual(probe({cwd,needs}).gaps,['tool uw-no-such-tool','paths missing','unverified network'])
  assert.throws(()=>local({...initial,needs},base,true))
  assert.throws(()=>local({...initial,checks:[{...check('a.cjs'),inputs:['../bad']}]},base,true))
})
test('reuse only scoped optional evidence, detect changes, enforce independent ordered reviews',()=>{
  const old=local(initial,base)
  put('a.cjs',"require('node:test')('new',()=>{})")
  const next={...initial,candidate:'v2',reuse:old.proof}
  const result=local(next,base)
  assert.equal(result.state,'received')
  assert.ok(!result.checks[0].reused && result.checks[1].reused)
  const reviewer={role:'spec',id:'r1',candidate:'v2',status:'planned'}
  const pre={plan:next,proof:result.proof,level:'L3',stage:'before',required:[check('a.cjs').cmd],
    ac:['A'],coverage:[{id:'A',commands:next.checks.map(c=>c.cmd),candidate:'v2',evidence:'trace',status:'pass'}],
    implementers:['dev'],reviewers:[reviewer]}
  const ok=s=>readiness(s,base).state==='consistent'
  assert.ok(ok(pre),JSON.stringify(readiness(pre,base)))
  assert(!ok({...pre,ac:['A','B']}))
  assert(!ok({...pre,required:pre.coverage[0].commands}))
  assert(!ok({...pre,implementers:['r1']}))
  assert(!ok({...pre,stage:'delivery'}))
  const spec={...reviewer,status:'pass',evidence:'url',started:'2020-01-01',ended:'2020-01-02'}
  const adversarial={...spec,id:'r2',role:'adversarial',started:'2020-01-03',ended:'2020-01-04'}
  assert(ok({...pre,stage:'delivery',reviewers:[spec,adversarial]}))
  assert(!ok({...pre,stage:'delivery',reviewers:[spec,{...adversarial,started:spec.started}]}))
  assert(!ok({...pre,plan:{...next,candidate:'v3'}}))
  assert(!local({...next,environment:'new'},base).checks[1].reused)
  fs.appendFileSync(result.checks[1].file,'\n# fail 2\n')
  assert(!ok(pre))
  assert(!local(next,base).checks[1].reused)
  const fresh=local(initial,base)
  put('package-lock.json','{}')
  assert(!local({...next,reuse:fresh.proof},base).checks[1].reused)
})

import {observe,handoff,decode} from './progress.mjs'
test('stream and native monitor distinguish quiet, repeated failures and budgets',()=>{
 const e={ms:1,type:'tool_result',is_error:true,content:'failed 23'}
 const events=[e,{...e,ms:2,content:'failed 44'}]
 const state=observe({ms:310000,events,budget:{minutes:4}})
 for(const key of ['repeat_error','no_progress_signal','elapsed','usage_unknown'])assert.ok(state.alerts.includes(key))
 assert.ok(!JSON.stringify(state).includes('failed'))
 events.push({ms:300000,type:'milestone'},{type:'usage',ms:310000,usage:{input_tokens:10,cache_read_input_tokens:2,output_tokens:4}})
 assert.deepEqual(observe({ms:310000,events,budget:{uncached:8}}).alerts,['uncached'])
 assert.deepEqual(decode('{"x":1}\n{"y":2}\n'),[{x:1},{y:2}])
 assert.throws(()=>decode('oops\n{}'))
})
test('compact handoff rejects sensitive or oversized context',()=>{
 const h={candidate:'v1',completed:[],decisions:[],remaining:['B'],attempts:['A'],evidence:['log1'],next:'run B'}
 assert.deepEqual(JSON.parse(handoff(h).handoff),h)
 for(const next of ['secret=foobar','a'.repeat(1200),''])assert.throws(()=>handoff({...h,next}))
})

import {schedule} from './schedule.mjs'
const task=(id,cwd,dependsOn=[],resources=[])=>({id,cwd,dependsOn,resources,role:'implement'})
const a=dir('a'),b=dir('b'),c=dir('c')
test('all modes honor graph, capacity, collisions and serial',()=>{
 for(const mode of ['native','ds','hybrid','low']){
  const spec={mode,level:'L2',tasks:[task('C',c,['A']),task('A',a),task('B',b)]}
  assert.deepEqual(schedule(spec).waves,[['A','B'],['C']])
  assert.equal(schedule({...spec,serial:true}).waves.length,3)
  for(const tasks of [[task('A',a),task('B',a)],[task('A',a,[],['db']),task('B',b,[],['db'])]])
    assert.equal(schedule({...spec,tasks}).waves.length,2)
  for(const tasks of [[task('A',a,['B'])],[task('A',a,['B']),task('B',b,['A'])],[task('A',a),{...task('B',b),role:'spec'}]])
    assert.throws(()=>schedule({...spec,tasks}))
 }
})
test('streamed result permits unrelated work but blocks failed descendants',async()=>{
 const mock=path.join(tmp,'stream.cjs')
 const result={type:'result',subtype:'success',session_id:'s2',model:'hy4.1-flash',is_error:false,result:{status:'done',candidate:'abc',ac:{A:'pass'},evidence:'log',changes:[],checks:[{cmd:'npm test',pass:1,fail:0,skip:0,exit:0}],risks:[],repairs:0}}
 fs.writeFileSync(mock,'console.log(JSON.stringify({type:"milestone"}));if(!process.cwd().endsWith("a"))console.log(JSON.stringify('+JSON.stringify(result)+'))')
 const tasks=[task('C',c,['A']),task('A',a),task('B',b)].map(t=>({...t,prompt:'test'}))
 const r=await run({mode:'low',level:'L2',tasks},base,[process.execPath,mock])
 assert.equal(r.tasks[0].outcome,'blocked')
 assert.equal(r.tasks[2].state,'received')
 assert.equal(r.tasks[2].progress.progress,1)
})

import {watch} from './progress.mjs'
test('live monitor emits redacted warnings before terminal result',{timeout:14000},async()=>{
 const file=path.join(tmp,'live.out')
 const line=JSON.stringify({type:'tool_result',is_error:true,content:'private text'})
 fs.writeFileSync(file,line+'\n'+line+'\n')
 let stop
 const state=await new Promise(resolve=>{
   stop=watch(file,{id:'test',limits:{minutes:1}},resolve)

 })
 stop()
 assert.ok(state.ms>=4900)
 assert.ok(state.observed.includes('repeat_error'))
 assert.ok(!JSON.stringify(state).includes('private text'))
})

import {scoped} from './scoped-edit.mjs'
import {continuation,profile} from './budget.mjs'
import {signature} from './evidence.mjs'
test('701 scoped batch preserves dotenv and rejects stale plans before writing',()=>{
 const root=dir('dirty')
 const f=x=>path.join(root,x)
 for(const file of ['a.md','b.ts','.env'])fs.writeFileSync(f(file),'old')
 const spec={cwd:fs.realpathSync(root),candidate:'r',edits:['a.md','b.ts'].map(file=>({file,from:'old',to:'new'}))}
 const {approved}=scoped(spec,true)
 assert.equal(probe({cwd:root}).state,'ready')
 assert.equal(plan({mode:'low',level:'L1',tasks:[{id:'a',cwd:root,prompt:'edit',role:'implement'}]}).jobs[0].cwd,spec.cwd)
 assert.throws(()=>scoped({...spec,approved,commands:[]},false))
 fs.writeFileSync(f('b.ts'),'old plus')
 assert.throws(()=>scoped({...spec,approved},false),/preview/)
 assert.equal(fs.readFileSync(f('a.md'),'utf8'),'old')
 fs.writeFileSync(f('b.ts'),'old')
 assert.equal(scoped({...spec,approved},false).applied.length,2)
 assert.equal(fs.readFileSync(f('.env'),'utf8'),'old')
 for(const file of ['.env','.env.local.md','.git/hook.js','../a.md','a.md:stream','secrets/key.md','config.ts','node_modules/x.md']){
   assert.throws(()=>scoped({...spec,edits:[{file,from:'old',to:'new'}]},true),/unsafe|unsupported/)
 }
})
test('701 nested lock change invalidates associated proof without touching unrelated package',()=>{
 const root=dir('packages')
 for(const name of ['web','api']){
   fs.mkdirSync(path.join(root,name))
   fs.writeFileSync(path.join(root,name,'src.ts'),'hello')
 }
 const key=name=>signature({cwd:root,environment:'v1'},{inputs:[name+'/src.ts'],argv:[],cmd:'npm test',kind:'test',optional:true})
 const web=key('web'),api=key('api')
 const lock=path.join(root,'web','pnpm-lock.yaml')
 fs.writeFileSync(lock,'1')
 const added=key('web')
 assert.notEqual(web,added)
 fs.writeFileSync(lock,'2')
 assert.notEqual(added,key('web'))
 assert.equal(api,key('api'))
})
test('701 over-budget rotation and one authorized short finish',()=>{
 const limits=profile('implement',true)
 const old={alerts:['uncached'],session:'s',summary:{candidate:'abcd'},spent:{uncached:5},usage:{input_tokens:5,cache_read_input_tokens:0,output_tokens:1}}
 const job={role:'implement'}
 assert.throws(()=>continuation(old,job,limits),/fresh session/)
 const next=continuation(old,{...job,handoff:'approved remaining check'},limits)
 assert.ok(next.rotation&&!next.session&&next.spent.uncached===5)
 const short={...job,extend:'one check',extensionApproval:'AC-7'}
 assert.throws(()=>continuation(old,{...job,extend:'one check'},limits),/approval/)
 assert.equal(continuation(old,short,limits).session,'s')
 assert.throws(()=>continuation({...old,extended:true},short,limits))
})

test('701 actual short extension cannot be replayed via original run',async()=>{
 const folder=dir('extend')
 const store=dir('extension-store')
 const spec={mode:'low',level:'L2',tasks:[{id:'e',role:'implement',cwd:folder,prompt:'finish',budget:{uncached:1}}]}
 const mock=path.join(tmp,'extension.cjs')
 const event={type:'result',subtype:'success',session_id:'session-extend',model:'hy4.1-flash',is_error:false,usage:{input_tokens:10,cache_read_input_tokens:2,output_tokens:1},result:{status:'done',candidate:'v1',ac:{A:'pass'},evidence:'proof',changes:[],checks:[{cmd:'npm test',pass:1,fail:0,skip:0,exit:0}],risks:[],repairs:0}}
 fs.writeFileSync(mock,'console.log(JSON.stringify('+JSON.stringify(event)+'))')
 const start=await run(spec,store,[process.execPath,mock])
 Object.assign(spec.tasks[0],{resume:start.run,extend:'last check',extensionApproval:'AC-1'})
 const done=await run(spec,store,[process.execPath,mock])
 assert.equal(done.tasks[0].extended,true)
 assert.throws(()=>plan(spec,store),/approval/)
})
