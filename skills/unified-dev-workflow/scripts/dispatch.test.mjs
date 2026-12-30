import { test,after } from 'node:test'
import {checkCommand} from './guard.mjs'
import {cleanupStatus} from './scratch.mjs'
import {report} from './cost.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { plan, run, status, brief, cliArgs, collect } from './dispatch.mjs'
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'uw-test-'))
after(()=>fs.rmSync(tmp,{recursive:true,force:true}))
const dir=name=>{const d=path.join(tmp,name);fs.mkdirSync(d);return d}
const base=dir('states'),cwd=dir('a'),other=dir('b')
const task={id:'impl',cwd,role:'implement',prompt:'中文 "quoted" & a|b'}
const spec={mode:'low',level:'L2',tasks:[task]}
const preset=(opts={},fields={})=>({...spec,...opts,tasks:[{...task,...fields}]})
const first=s=>plan(s,base).jobs[0]
const hy='hy4.1-flash',ds='deepseek-v4.1-flash'
const summary={status:'done',candidate:'tree1',ac:{A:'通过'},evidence:'log',risks:[],changes:[],checks:[{cmd:"npm test",exit:0,pass:1,fail:0,skip:0}],repairs:0}
const ok={type:'result',session_id:'s1',subtype:'success',is_error:false,model:hy,result:JSON.stringify(summary),usage:{input_tokens:300,cache_read_input_tokens:100,output_tokens:5}}
const mock=path.join(tmp,'mock.cjs')
fs.writeFileSync(mock,`
const a=process.argv, p=a[a.indexOf('-p')+1]
if(p.endsWith('empty'))process.exit(0)
if(p.endsWith('sleep'))setTimeout(()=>{},8000)
else if(p.endsWith('closed'))process.exit(7)
else {
 console.error('only in stderr')
 const r=${JSON.stringify(ok)}
 if(p.endsWith('long')||p.endsWith('long-follow'))r.session_id='longid'
 if(a.includes('--resume')&&a[a.indexOf('--resume')+1]!==r.session_id)process.exit(2)
 if(p.endsWith('long'))r.result=JSON.stringify({...JSON.parse(r.result),evidence:['x'.repeat(2400)]})
 if(p.endsWith('partial'))r.result=r.result.replace('done','partial')
 setTimeout(()=>console.log(JSON.stringify([{type:'message',content:'not returned'},r])),100)
}`)
const runMock=(s,cb)=>run(s,base,[process.execPath,mock],cb)
test('native roles never start CodeBuddy',()=>{
 for(const s of [{...spec,mode:'native'},preset({mode:'hybrid',level:'L3'}),preset({mode:'ds'},{role:'spec'}),preset({mode:'hybrid'},{role:'design'})])assert.throws(()=>first(s))
})
test('route only approved Flash models',()=>{
 assert.equal(first(spec).model,hy)
 for(const mode of ['hybrid','ds'])assert.equal(first({...spec,mode}).model,ds)
 assert.equal(first(preset({level:'L3'})).model,ds)
 assert.equal(first(preset({level:'L3'},{role:'docs'})).model,hy)
 for(const model of ['hy4.1-flash-paid','deepseek-v4-pro'])assert.throws(()=>first(preset({},{model})))
})
test('independent roles cannot write or share batches',()=>{
 for(const role of ['spec','adversarial','design']){
  const s=preset({level:'L3'},{role})
  assert.equal(first(s).model,ds)
  assert.ok(!cliArgs(first(s)).join(' ').includes('Edit'))
  assert.throws(()=>first({...s,tasks:[task,{...s.tasks[0],id:'r',cwd:other}]}))
  assert.throws(()=>first(preset({level:'L3'},{role,commands:['npm test']})))
 }
})
test('fail closed on unknown fields, ambiguous paths and command patterns',()=>{
 for(const opts of [{typo:1},{cwd:'.'},{commands:['npm *']},{commands:['npm test & echo x']},{id:'../file'}])assert.throws(()=>first(preset({},opts)))
 const args=cliArgs(first(preset({},{commands:['pnpm test']})))
 assert.ok(args.includes('Bash(pnpm test)')&&args.includes('dontAsk')&&args.includes('--strict-mcp-config'))
 assert.ok(args[1].endsWith(task.prompt))
})
test('single or array receipts, missing and conflicting models',()=>{
 const j=first(spec)
 assert.equal(collect(ok,j,0).reason,undefined)
 assert.equal(collect([{providerData:{model:hy}},{...ok,model:null}],j,0).actual,hy)
 for(const row of [{result:{...summary,checks:[{cmd:"npm test",exit:0,fail:0,skip:0}]}},{model:ds},{model:null},{type:'message'},{session_id:''},{is_error:true},{permission_denials:[{}]},{result:'DONE'},{result:{...summary,checks:[]}},{result:{...summary,ac:{A:'未验'}}},{result:'{}'},{result:{...summary,checks:[{exit:1}]} }])
  assert.ok(collect({...ok,...row},j,0).reason)
 assert.ok(collect(ok,j,1).reason)
 assert.ok(collect(ok,{...j,session:'other'},0).reason)
})
test('combined output, read-only status and exact resume',async()=>{
 const r=await runMock(spec)
 assert.equal(r.state,'received')
 assert.deepEqual(status(r.run,base),r)
 assert.equal(r.tasks[0].usage.input_tokens,300)
 assert.ok(!JSON.stringify(r).includes('not returned'))
 const {resume}=brief(r).tasks[0]
 assert.equal(resume,r.run)
 assert.equal(status(resume,base).tasks[0].session,'s1')
 assert.throws(()=>first(preset({},{resume:'s1'})))
 const s=preset({},{resume,prompt:'delta'})
 assert.equal(first(s).session,'s1')
 assert.equal((await runMock(s)).state,'received')
 for(const fields of [{role:'docs'},{cwd:other},{model:ds}])assert.throws(()=>first(preset({},{resume:r.run,...fields})))
})
test('brief never offers a resume reference for invalid or unfinished sessions',()=>{
 for(const change of [{session:null},{state:'running'},{outcome:'timeout'},{actual:null},{actual:ds}]){
   const item={id:'a',model:hy,actual:hy,session:'s1',state:'received',...change}
   assert.equal(brief({run:'r',tasks:[item]}).tasks[0].resume,undefined)
 }
})
test('overlapping jobs serialize automatically and independent directories can run together',async()=>{
 const s={...spec,tasks:[task,{...task,id:'second'}]}
 assert.deepEqual(plan(s).waves,[[task.id],['second']])
 assert.equal(plan({...s,serial:true}).parallel,1)
 s.tasks[1].cwd=other
 const result=await runMock(s)
 assert.equal(result.tasks.length,2)
 assert.equal(result.state,'received')
})
test('interrupted jobs and stale sessions cannot be resumed',()=>{
 const id='00000000-0000-0000-0000-000000000001'
 const d=path.join(base,id)
 fs.mkdirSync(d)
 fs.writeFileSync(path.join(d,'run.json'),JSON.stringify({ids:['impl'],pid:2147483647}))
 fs.writeFileSync(path.join(d,'impl.json'),JSON.stringify({id:'impl',state:'running'}))
 assert.equal(status(id,base).state,'interrupted')
 assert.throws(()=>first(preset({},{resume:id})))
})
test('busy directory, timeout, invalid output and partial receipt',async()=>{
 let id
 const pending=runMock(preset({timeoutMs:500},{prompt:'sleep'}),x=>id=x)
 assert.equal(status(id,base).state,'running')
 assert.match((await runMock(spec)).tasks[0].reason,/busy/)
 const timed=await pending
 assert.match(timed.tasks[0].reason,/timeout/)
 const kept=brief(timed).tasks[0].retainedTemp
 assert.equal(path.dirname(kept),fs.realpathSync(path.join(base,id)))
 assert.ok(fs.statSync(kept).isDirectory())
 assert.ok(cleanupStatus(base,cwd).items.some(row=>row.dir===kept && row.run===id && row.reason==='timeout'))
 for(const prompt of ['closed','empty','partial'])assert.equal((await runMock(preset({},{prompt}))).state,'attention')
})

test('ticket cost dedup, long receipt retained and supervisor output bounded',async()=>{
 const job={...task,ticket:'demo-42',prompt:'long'}
 const r=await runMock({...spec,tasks:[job]})
 const s=r.tasks[0]
 assert.equal(s.summary.detail,'impl.receipt.json')
 assert.equal(JSON.parse(fs.readFileSync(path.join(base,r.run,s.summary.detail))).evidence[0].length,2400)
 assert.equal(s.delta.uncached,200)
 const follow=await runMock({...spec,tasks:[{...job,resume:r.run,prompt:'long-follow'}]})
 assert.equal(follow.tasks[0].delta.input,0)
 const g=report(base,job.ticket)[0]
 assert.equal(g.runs,2); assert.equal(g.input,300); assert.equal(g.uncached,200)
})
test('serial workspace holds further writes after missing receipt',async()=>{
 const r=await runMock({...spec,serial:true,tasks:[{...task,prompt:'empty'},{...task,id:'second'}]})
 assert.match(r.tasks[1].reason,/not started/)
 assert.equal(r.tasks[1].pid,undefined)
})

test('missing environment pauses just the affected branch, including shared resources',async()=>{
 const missing={...task,needs:{paths:['missing-local-dependency']},resources:['db']}
 const child=(id,extra={})=>({...task,id,cwd:dir(id),...extra})
 const batch={...spec,tasks:[missing,child('independent'),child('dependent',{dependsOn:[task.id]}),
    child('shared',{resources:['db']}),{...task,id:'same'}]}
 assert.throws(()=>plan(batch,base),/environment/)
 const result=await runMock(batch)
 const [blocked,independent,...others]=brief(result).tasks
 assert.equal(blocked.outcome,'blocked')
 assert.equal(blocked.next,'resolve-environment')
 assert.match(blocked.reason,/missing-local-dependency/)
 assert.equal(independent.state,'received')
 for(const t of others)assert.equal(t.outcome,'blocked')
 assert.equal(result.tasks.filter(t=>t.pid).length,1)
 assert.equal(result.state,'attention')
})
test('technical follow-up stays with supervisor and never changes the verdict',()=>{
 for(const [reason,next] of [['missing or invalid structured receipt','verify-receipt'],
    ['notes require classification','classify-risk'],['incomplete checks','verify-checks'],
    ['permission denied','check-scope'],['needs_decision','review-decision'],
    ['timeout: check processes','inspect-run']]){
   const [item]=brief({run:'r',tasks:[{id:'t',state:'attention',reason}]}).tasks
   assert.equal(item.next,next)
   assert.equal(item.state,'attention')
 }
})
test('valid extra repair count in a compact receipt preserves evidence and gates',()=>{
 const j=first(preset({},{commands:['npm test']}))
 const data={status:'done',changes:[],risks:[],decision:null,repairs:1,checks:summary.checks}
 assert.equal(collect({...ok,result:data},j,0).reason,undefined)
 for(const extra of [{repairs:-1},{checks:[]},{checks:[{...summary.checks[0],skip:1}]},{risks:['unclassified']},{decision:'expand'}])
   assert.ok(collect({...ok,result:{...data,...extra}},j,0).reason)
 assert.ok(collect({...ok,result:data},first(preset({level:'L3'},{role:'spec'})),0).reason)
})
test('reviewed npm and yarn named checks work without allowing lifecycle or shell commands',()=>{
 for(const cmd of ['npm run test:unit','yarn run lint:src','npm run check:types'])
   assert.doesNotThrow(()=>checkCommand(cmd))
 const cmd='npm run test:unit'
 assert.ok(cliArgs(first(preset({},{commands:[cmd]}))).includes('Bash('+cmd+')'))
 for(const cmd of ['npm run deploy:prod','npm install','npm run lint:src && whoami','npm run test:unit --env-file .env','docker run postgres','yarn run test::unit'])
   assert.throws(()=>checkCommand(cmd))
})
