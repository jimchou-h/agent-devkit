import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import * as dispatch from './dispatch.mjs'
import {continuation,profile} from './budget.mjs'
import {environment} from './preflight.mjs'
import {preflight} from './guard.mjs'

test('preflight leaves config files untouched and checks links only on requested paths',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'uw-slim-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const work=path.join(dir,'work')
  fs.mkdirSync(work)
  for(const name of ['.env.production.example','.env.dev.sample','.env.test.template']) fs.writeFileSync(path.join(work,name),'')
  preflight(work)
  for(const name of ['.env.test','.env.local','.env.example.local','.env.production.example.bak','../.env']){
    const file=path.join(work,name)
    fs.writeFileSync(file,'')
    preflight(work)
    assert.equal(fs.statSync(file).size,0)
    fs.unlinkSync(file)
  }
  const cache=path.join(work,'.pnpm-store','v10','projects')
  fs.mkdirSync(cache,{recursive:true})
  fs.symlinkSync(dir,path.join(cache,'other-project'),'junction')
  preflight(work)
  fs.symlinkSync(dir,path.join(work,'outside'),'junction')
  assert.equal(environment(work).state,'ready')
  for(const key of ['paths','writable'])
    assert.equal(environment(work,{[key]:['outside']}).state,'attention')
})

const cmd='openspec validate demo --strict'
const ok={cmd,exit:0},bad={cmd,exit:1}
function receipt(role,checks,extra={}){
  const result={status:'done',candidate:'abc',changes:[],checks,ac:{a:'通过'},evidence:'doc line 3',risks:[],repairs:1,...extra}
  return dispatch.collect({model:'hy4.1-flash',type:'result',subtype:'success',is_error:false,session_id:'s',result},
    {role,commands:role==='docs'?[cmd]:[],model:'hy4.1-flash'},0)
}
test('design can complete by inspection, actual acceptance retains evidence gates',()=>{
  assert.equal(receipt('design',[]).reason,undefined)
  for(const role of ['spec','adversarial','check','implement','docs']) assert.ok(receipt(role,[]).reason)
  assert.ok(receipt('design',[],{changes:['a']} ).reason)
  assert.ok(receipt('design',[],{ac:{}}).reason)
  assert.ok(receipt('design',[],{status:'partial'}).reason)
  assert.ok(receipt('design',[],{risks:['finding']}).reason)
})
test('only approved corrected document validation counts, preserving attempts',()=>{
  const r=receipt('docs',[bad,ok])
  assert.equal(r.reason,undefined)
  assert.equal(r.summary.checks.length,2)
  for(const checks of [[ok,bad],[{...bad,cmd:'other'},ok],[{cmd,exit:null,skip:1},ok],[bad,{...ok,skip:1}]])
    assert.ok(receipt('docs',checks).reason)
  assert.ok(receipt('implement',[bad,ok]).reason)
  for(const c of ['pnpm test','pnpm test:unit','node --test','npm run test:web'])
    assert.ok(receipt('implement',[{cmd:c,exit:0,pass:0,skip:0,fail:0}]).reason)
})
test('soft limit finish requires a known narrow overrun and never extends reviews',()=>{
  const job={role:'docs',finish:true}, limits=profile('docs',false)
  const old={session:'s',summary:{candidate:'abc'},alerts:['output','ticket_output'],usage:{input_tokens:100,cache_read_input_tokens:10,output_tokens:5100},spent:{uncached:90,output:5100,ms:5000}}
  const next=continuation(old,job,limits)
  assert.equal(next.session,'s')
  assert.equal(next.extension,true)
  assert.equal(next.spent,old.spent)
  for(const change of [{usage:null},{extended:true},{alerts:['history_unknown']},{spent:{...old.spent,output:6300}},{ticketPrior:{uncached:0,output:4000},delta:{uncached:90,output:5100}}])
    assert.throws(()=>continuation({...old,...change},job,limits))
  assert.throws(()=>continuation(old,{...job,role:'design',sameReviewer:true},limits))
  assert.throws(()=>continuation(old,{...job,handoff:'new'},limits))
  assert.throws(()=>continuation(old,{role:'docs'},limits))
})
test('compact output retains decisions, risks, failures and audit pointers',()=>{
  const summary={candidate:'a',status:'done',ac:{a:'通过'},checks:[bad],risks:['x'],decision:'choose',evidence:'trace'}
  const raw={run:'r',state:'attention',tasks:[{id:'docs',state:'attention',reason:'needs_decision',summary,progress:{noise:true},alerts:['output']}]}
  const out=dispatch.brief(raw)
  assert.equal(out.tasks[0].summary,summary)
  assert.equal(out.tasks[0].reason,'needs_decision')
  assert.equal(out.tasks[0].progress,undefined)
  assert.equal(raw.tasks[0].progress.noise,true)
  assert.equal(out.run,'r')
})

test('single finish reuses the session and cannot add commands, change limits or replay',async t=>{
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'uw-finish-'))
  t.after(()=>fs.rmSync(base,{recursive:true,force:true}))
  const cwd=path.join(base,'work')
  fs.mkdirSync(cwd)
  const mock=path.join(base,'mock.cjs')
  const event={type:'result',subtype:'success',session_id:'session-finish',model:'hy4.1-flash',is_error:false,
    usage:{input_tokens:110,cache_read_input_tokens:0,output_tokens:1},
    result:{status:'done',candidate:'v1',ac:{A:'pass'},evidence:'proof',changes:[],checks:[ok],risks:[],repairs:0}}
  fs.writeFileSync(mock,'console.log(JSON.stringify('+JSON.stringify(event)+'))')
  const job={id:'doc',role:'docs',cwd,prompt:'one check',commands:[cmd],budget:{uncached:100}}
  const spec={mode:'low',level:'L2',tasks:[job]}
  const start=await dispatch.run(spec,base,[process.execPath,mock])
  assert.equal(start.state,'received')
  job.resume=start.run
  job.finish=true
  assert.throws(()=>dispatch.plan(spec,base),/unchanged budget/)
  delete job.budget
  job.commands=['pnpm build']
  assert.throws(()=>dispatch.plan(spec,base),/original commands/)
  job.commands=[cmd]
  const end=await dispatch.run(spec,base,[process.execPath,mock])
  assert.equal(end.tasks[0].finish,true)
  assert.equal(end.tasks[0].spent.uncached,110)
  assert.throws(()=>dispatch.plan(spec,base),/finish/)
})

test('compact receipts are limited to simple execution and require real checks',()=>{
  const task={id:'a',role:'implement',cwd:process.cwd(),prompt:'fix',commands:[cmd]}
  function job(level='L2',role='implement',complex=false){
    return dispatch.plan({mode:'low',level,tasks:[{...task,role,complex,commands:role==='spec'?[]:[cmd]}]}).jobs[0]
  }
  const small={status:'done',changes:['file'],checks:[ok],risks:[],decision:null}
  const send=(j,extra={})=>dispatch.collect({type:'result',subtype:'success',is_error:false,session_id:'s',model:j.model,result:{...small,...extra}},j,0)
  for(const j of [job('L1'),job(),job('L2','docs')]){
    assert.equal(send(j).reason,undefined)
    assert.ok(!dispatch.cliArgs(j).join(' ').includes('repairs'))
    for(const bad of [{decision:'confirm'},{status:'blocked'},{checks:[]},{checks:[{cmd,exit:1}]},{checks:[{...ok,skip:1}]},{checks:[{...ok,cmd:'other'}]},{risks:['unknown']},{ac:{x:'未验'}},{decision:false}])
      assert.ok(send(j,bad).reason)
    assert.equal(send(j,{risks:[{baseline:'reports/base#1',note:'unchanged warning'}]}).reason,undefined)
  }
  for(const j of [job('L3'),job('L2','spec'),job('L2','implement',true),job('L2','check')])assert.ok(send(j).reason)
})
test('elapsed time alone is advisory for ordinary work',()=>{
  const old={session:'s',alerts:['elapsed'],usage:{input_tokens:25,cache_read_input_tokens:0,output_tokens:4},spent:{uncached:25,output:4,ms:210000}}
  assert.equal(continuation(old,{role:'docs'},profile('docs',false)).session,'s')
  assert.throws(()=>continuation({...old,alerts:['elapsed','history_unknown']},{role:'docs'},profile('docs',false)))
})
