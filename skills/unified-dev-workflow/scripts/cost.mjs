import fs from 'node:fs'
import path from 'node:path'

export function delta(now,old) {
  const keys=['input_tokens','cache_read_input_tokens','output_tokens']
  if(keys.some(k=>!Number.isSafeInteger(now?.[k])||now[k]<0||old&&(!Number.isSafeInteger(old[k])||old[k]<0||now[k]<old[k])))return null
  const [input,cached,output]=keys.map(k=>now[k]-(old?.[k]??0))
  return cached>input?null:{input,cached,uncached:input-cached,output}
}

export function rollup(rows,select=()=>true){
  const groups=new Map(),last=new Map()
  for(const t of rows.slice().sort((a,b)=>a.started.localeCompare(b.started))){
    const key=JSON.stringify([t.cwd,t.ticket||t.id])
    if(!groups.has(key))groups.set(key,{cwd:t.cwd,ticket:t.ticket||t.id,runs:0,ms:0,missing:0,input:0,cached:0,uncached:0,output:0,attempts:[]})
    const g=groups.get(key)
    const prev=t.session?last.get(t.session):null
    const usage=t.delta===null?null:prev?delta(t.usage,prev):t.delta??delta(t.usage)
    if(t.session&&t.usage)last.set(t.session,t.usage)
    if(!select(t))continue
    g.runs++
    g.ms+=t.ms||0
    if(!usage)g.missing++
    else for(const k of ['input','cached','uncached','output'])g[k]+=usage[k]
    g.attempts.push({run:t.run,id:t.id,actual:t.actual??null,session:t.session??null,ms:t.ms??null,repairs:t.summary?.repairs??null,outcome:t.outcome||t.reason||t.state,usage,alerts:t.alerts})
  }
  return [...groups.values()].filter(g=>g.runs)
}
export function report(base,filter){
  const rows=[]
  for(const d of fs.readdirSync(base)){
    if(!/^[0-9a-f-]{36}$/.test(d))continue
    const dir=path.join(base,d)
    if(!fs.existsSync(path.join(dir,'run.json')))continue
    const meta=JSON.parse(fs.readFileSync(path.join(dir,'run.json'),'utf8'))
    for(const id of meta.ids){
      if(!/^[a-zA-Z0-9_-]+$/.test(id))throw Error('bad task id')
      const t=JSON.parse(fs.readFileSync(path.join(dir,id+'.json'),'utf8'))
      rows.push({...t,run:d,started:meta.started})
    }
  }
  const selected=rollup(rows,t=>t.ticket===filter||t.id===filter||t.run===filter||t.cwd===filter)
  if(!selected.length)throw Error('no matching runs')
  return selected
}
