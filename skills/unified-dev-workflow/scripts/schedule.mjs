import fs from 'node:fs'
import path from 'node:path'
import {keys,list,requireOK} from './preflight.mjs'

export function overlaps(a,b){
  return [[a,b],[b,a]].some(([parent,child])=>{
    const rel=path.relative(parent,child)
    return !rel || (!path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep))
  })
}
export function graph(jobs,serial){
  const pending=new Map(),done=new Set(),waves=[]
  for(const j of jobs){
    requireOK(typeof j.id==='string'&&/^[a-z0-9][a-z0-9_-]{0,55}$/i.test(j.id)&&!pending.has(j.id.toLowerCase()),'invalid or duplicate id')
    pending.set(j.id.toLowerCase(),j)
    list(j.dependsOn??[])
    list(j.resources??[])
    requireOK((j.resources??[]).every(r=>/^[a-z0-9][a-z0-9_.:-]{0,79}$/.test(r)),'invalid resource')
  }
  while(pending.size){
    const wave=[]
    for(const j of pending.values()){
      if(!(j.dependsOn??[]).every(d=>done.has(d)))continue
      if(wave.some(w=>overlaps(j.cwd,w.cwd)||w.resources?.some(r=>j.resources?.includes(r))))continue
      wave.push(j)
      if(serial||wave.length===2)break
    }
    requireOK(wave.length,'cycle or unknown dependency')
    waves.push(wave.map(j=>j.id))
    for(const j of wave){done.add(j.id);pending.delete(j.id.toLowerCase())}
  }
  return waves
}
// Host-only planning. Never launches an external provider.
export function schedule(input){
  keys(input,'mode level tasks serial')
  const {mode,level,tasks,serial=false}=input
  requireOK(['native','low','ds','hybrid'].includes(mode)&&['L1','L2','L3'].includes(level)&&typeof serial==='boolean','invalid scheduling options')
  requireOK(Array.isArray(tasks)&&tasks.length&&(level!=='L1'||tasks.length===1),'invalid batch')
  const jobs=tasks.map(t=>{
    keys(t,'id role cwd dependsOn resources')
    requireOK(['implement','docs','check','design','spec','adversarial'].includes(t.role)&&(level!=='L1'||t.role==='implement')&&
      (t.role!=='adversarial'||level==='L3')&&(!['design','spec','adversarial'].includes(t.role)||tasks.length===1),'separate independent review required')
    requireOK(path.isAbsolute(t.cwd)&&fs.statSync(t.cwd).isDirectory(),'absolute directory required')
    return {...t,cwd:fs.realpathSync(t.cwd)}
  })
  return {waves:graph(jobs,serial)}
}
