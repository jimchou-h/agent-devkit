import fs from 'node:fs'
import {createHash} from 'node:crypto'
import {StringDecoder} from 'node:string_decoder'
import {profile,assess} from './budget.mjs'
import {delta} from './cost.mjs'
import {keys,list,nonempty,requireOK} from './preflight.mjs'
import {redact} from './guard.mjs'

export function monitor(job){
  let progress=0,last=0,errors=0,key,usage,events=0
  function feed(e,ms){
    if(!e)return
    events++
    if(e.type==='result'||e.type==='usage')usage=e.usage
    const items=e.message?.content??e.content
    for(const item of Array.isArray(items)?items:[e]){
      if(!['tool_result','milestone'].includes(item?.type))continue
      if(item.is_error){
        const hash=createHash('sha256').update(JSON.stringify(item.content??item.error??'').slice(0,1024).replace(/\d+/g,'#')).digest('hex')
        errors=hash===key?errors+1:1
        key=hash
      }else{progress++;last=ms;errors=0;key=null}
    }
  }
  function snapshot(ms){
    const d=delta(usage,job.previous),spent=job.spent||{}
    const alerts=assess(usage,ms+(spent.ms||0),job.limits,{unknown:spent.unknown||!d,
      uncached:(spent.uncached||0)+(d?.uncached||0),output:(spent.output||0)+(d?.output||0)})
    if(errors>=2)alerts.push('repeat_error')
    if(ms-last>=300000)alerts.push('no_progress_signal')
    return {ms,events,progress,quietMs:ms-last,errors,alerts}
  }
  return {feed,snapshot}
}
export function observe({events,ms,budget,role='implement',complex=false}){
  const m=monitor({limits:profile(role,complex,budget)})
  let last=0
  for(const e of events){
    requireOK(Number.isSafeInteger(e.ms)&&e.ms>=last&&e.ms<=ms,'invalid event clock')
    m.feed(e,last=e.ms)
  }
  requireOK(Number.isSafeInteger(ms)&&ms>=0,'invalid clock')
  return m.snapshot(ms)
}
export function handoff(data){
  keys(data,'candidate completed decisions remaining attempts evidence next')
  for(const k of ['completed','decisions','remaining','attempts','evidence'])list(data[k])
  const s=JSON.stringify(data)
  requireOK(nonempty(data.candidate)&&nonempty(data.next)&&data.remaining.length&&s.length<=1200&&redact(s)===s,'invalid, sensitive or oversized handoff')
  return {handoff:s}
}
export function decode(raw){
  try{return JSON.parse(raw)}catch{return raw.trim().split(/\r?\n/).filter(Boolean).map(s=>JSON.parse(s)).flat()}
}
// Read each byte once, never send event bodies to the supervisor.
export function watch(file,job,save){
  const begin=Date.now(),m=monitor(job),decoder=new StringDecoder(),seen=new Set()
  let offset=0,line=''
  function sample(final=false){
    const ms=Date.now()-begin
    try{
      const size=fs.statSync(file).size
      if(size>32*1024*1024)throw Error()
      if(size>offset){
        const chunk=Buffer.alloc(Math.min(size-offset,1024*1024)),fd=fs.openSync(file,'r')
        try{const n=fs.readSync(fd,chunk,0,chunk.length,offset);offset+=n;line+=decoder.write(chunk.subarray(0,n))}
        finally{fs.closeSync(fd)}
      }
      const rows=line.split('\n')
      line=final&&offset===size?'':rows.pop()
      for(const row of rows)if(row.trim()){
        try{for(const e of [JSON.parse(row)].flat())m.feed(e,ms)}catch{seen.add('stream_unknown')}
      }
    }catch{seen.add('stream_unknown')}
    const state=m.snapshot(ms)
    for(const flag of state.alerts)if(!seen.has(flag)){
      if(flag!=='usage_unknown'&&!final)console.error('UW '+job.id+' '+flag)
      seen.add(flag)
    }
    try{save({...state,observed:[...seen]})}catch{seen.add('monitor_write_failed')}
  }
  const timer=job.compact?undefined:setInterval(sample,5000)
  return ()=>{clearInterval(timer);sample(true)}
}
