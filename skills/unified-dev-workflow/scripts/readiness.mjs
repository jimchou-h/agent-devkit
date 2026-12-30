import fs from 'node:fs'
import {inside,keys,list,nonempty,requireOK} from './preflight.mjs'
import {local,summarize} from './local.mjs'
import {load,checked,signature,reusable} from './evidence.mjs'
import {passPrefix} from './node-test-reporter.mjs'

// A journey needs both an exact title and its project-relative source file.
export function passedCases(text){
  const cases=new Set()
  const duplicates=new Set()
  for(const raw of text.replace(/\x1B\[[0-9;]*m/g,'').split(/\r?\n/)){
    const line=raw.trim()
    let result
    if(line.startsWith(passPrefix)){
      try{result=JSON.parse(line.slice(passPrefix.length))}catch{continue}
      if(!Array.isArray(result)||result.length!==2||!result.every(nonempty))continue
    }else{
      const browser=line.match(/^✓\s+\d+\s+((?:\[[^\]]+\] › )?(.+?):\d+:\d+ › .+?)(?:\s+\([\d.]+\s*(?:ms|s|m)\))?$/)
      if(!browser || /\s+#\s*(?:SKIP|TODO)\b/i.test(browser[1]))continue
      result=[browser[2].replaceAll('\\','/').replace(/^\.\//,''),browser[1]]
    }
    const key=JSON.stringify(result)
    if(cases.has(key))duplicates.add(key)
    cases.add(key)
  }
  for(const key of duplicates)cases.delete(key)
  return cases
}

// The supervisor supplies the original approved requirements, never the worker's subset.
export function readiness(spec,base){
  const gaps=[]
  const check=(ok,reason)=>{if(!ok)gaps.push(reason)}
  try{
    keys(spec,'plan proof level stage required ac coverage e2e implementers reviewers')
    const {plan,level,stage}=spec
    requireOK(['L1','L2','L3'].includes(level)&&['before','delivery'].includes(stage),'invalid stage or level')
    requireOK(nonempty(plan.environment),'missing environment fingerprint')
    const jobs=local(plan,base,true)
    const cwd=fs.realpathSync(plan.cwd)
    const result=load(base,spec.proof)
    check(result.state==='received','unresolved checks')
    check(result.cwd===cwd && result.candidate===plan.candidate && result.environment===plan.environment,'candidate or environment mismatch')
    check(result.checks.length===jobs.length,'scope mismatch')
    const commands=new Map(jobs.map(j=>[j.cmd,j]))
    requireOK(list(spec.required).length && list(spec.ac).length,'empty required scope')
    const journeys=level==='L1' && spec.e2e===undefined?[]:spec.e2e
    requireOK(Array.isArray(journeys) && (level!=='L3'||journeys.length),'missing E2E scope')
    requireOK(Array.isArray(spec.coverage),'missing AC coverage')
    for(const journey of journeys){
      keys(journey,'id file test cmd')
      const {id,file,test,cmd}=journey
      const job=commands.get(cmd)
      requireOK(nonempty(test) && spec.ac.includes(id) && spec.required.includes(cmd) &&
        job?.kind==='test' && spec.coverage.some(c=>c.id===id && c.commands.includes(cmd)),'unmapped E2E case')
      requireOK(fs.statSync(inside(cwd,file)).isFile() &&
        job.inputs.some(p=>file===p||file.startsWith(p+'/')),'E2E file outside check inputs')
    }
    for(const cmd of spec.required)check(commands.get(cmd)?.optional===false,'missing mandatory check '+cmd)
    for(const job of jobs){
      const row=result.checks.find(r=>r.cmd===job.cmd)
      try{
        requireOK(row && row.kind===job.kind && job.inputs.length,'missing check or input scope')
        requireOK(row.signature===signature({...plan,cwd},job),'stale input or altered plan')
        const log=checked(base,row,summarize)
        const cases=journeys.filter(j=>j.cmd===job.cmd)
        if(cases.length){
          const passed=passedCases(log)
          for(const j of cases)check(passed.has(JSON.stringify([j.file,j.test])),'missing E2E pass '+j.id+' '+j.file)
        }
        if(row.reused){
          requireOK(reusable(plan,job) && !spec.required.includes(job.cmd),'mandatory rerun required')
          const {id,sha256}=row.reused
          const source=load(base,{id,sha256})
          requireOK(source.state==='received' && source.candidate===row.reused.candidate,'invalid source')
          const origin=source.checks.find(x=>x.cmd===job.cmd)
          requireOK(origin && !origin.reused && origin.signature===row.signature && origin.logHash===row.logHash,'invalid provenance')
          checked(base,origin,summarize)
        }
      }catch(e){gaps.push(job.cmd+' '+e.message)}
    }
    const seen=new Set()
    for(const item of spec.coverage){
      keys(item,'id commands candidate status evidence')
      check(!seen.has(item.id) && spec.ac.includes(item.id),'unknown or duplicate AC')
      seen.add(item.id)
      check(item.status==='pass' && item.candidate===plan.candidate && nonempty(item.evidence) &&
        list(item.commands).length && item.commands.every(cmd=>commands.has(cmd)),'unverified AC '+item.id)
    }
    for(const id of spec.ac)check(seen.has(id),'missing AC '+id)
    if(level!=='L1'){
      const actors=new Set(list(spec.implementers))
      requireOK(actors.size && Array.isArray(spec.reviewers),'missing identities')
      const roles=level==='L3'?['spec','adversarial']:['spec']
      const required=stage==='delivery'?roles.length:1
      check(spec.reviewers.length>=required && spec.reviewers.length<=roles.length,'review count')
      let end=0
      for(const [i,r] of spec.reviewers.entries()){
        keys(r,'id role candidate status started ended evidence')
        check(nonempty(r.id)&&!actors.has(r.id)&&r.role===roles[i]&&r.candidate===plan.candidate,'review identity, role or candidate')
        actors.add(r.id)
        if(stage==='delivery'||i<spec.reviewers.length-1){
          const start=Date.parse(r.started),finish=Date.parse(r.ended)
          check(r.status==='pass' && nonempty(r.evidence) && start>=end && finish>start && finish<=Date.now(),'review evidence or order')
          end=finish
        }else check(r.status==='planned','expected next independent reviewer')
      }
    }
  }catch(e){gaps.push(e.code?'unavailable evidence or environment':e.message)}
  return {state:gaps.length?'attention':'consistent',gaps}
}
