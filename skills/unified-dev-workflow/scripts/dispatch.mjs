import fs from 'node:fs'
import path from 'node:path'
import { preflight, envFor, redact, checkCommand } from './guard.mjs'
import { isolate, sync } from './isolate.mjs'
import { local } from './local.mjs'
import { report, delta } from './cost.mjs'
import { profile, assess, continuation } from './budget.mjs'
import os from 'node:os'
import { spawn, spawnSync } from 'node:child_process'
import { randomUUID, createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'

const DS = 'deepseek-v4.1-flash', HY = 'hy4.1-flash'
const matches=(a,m)=>a===m||(m===HY&&a===HY+'-free')
const root = path.join(os.homedir(), '.uw-dispatch')
const read = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
const str = x => typeof x === 'string' && x.trim().length > 0
const object = x => x && typeof x === 'object' && !Array.isArray(x)
const validId = x => str(x) && /^[a-zA-Z0-9][a-zA-Z0-9_:-]{0,159}$/.test(x)
function check(ok, why) { if (!ok) throw Error(why) }
function fields(x, keys) {
  check(object(x) && Object.keys(x).every(k => keys.split(' ').includes(k)), 'invalid or unknown option')
}
function save(file, data) {
  const tmp = file + '.' + randomUUID()
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { flag:'wx', mode:0o600 })
  fs.renameSync(tmp, file)
}
function dirOf(base, run) {
  check(typeof run === 'string' && /^[0-9a-f-]{36}$/.test(run), 'bad run id')
  return path.join(base, run)
}
export function status(run, base=root) {
  const dir = dirOf(base,run)
  const meta = read(path.join(dir,'run.json'))
  const tasks = meta.ids.map(id => read(path.join(dir,id+'.json')))
  let active = false
  try { process.kill(meta.pid,0); active = true } catch {}
  const pending = tasks.some(t => ['running','queued'].includes(t.state))
  return {run, state: pending ? (active?'running':'interrupted') :
    tasks.every(t => t.state==='received') ? 'received' : 'attention', tasks}
}

// Only external work enters this executable. Native roles stay with the host.
function overlaps(a,b) {
  return [[a,b],[b,a]].some(([parent,child])=>{
    const rel=path.relative(parent,child)
    return !rel || (!path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep))
  })
}
export function plan(input, base=root) {
  fields(input,'mode level serial timeoutMs tasks')
  const {mode,level,serial=false,timeoutMs=3600000,tasks}=input
  check(['low','hybrid','ds'].includes(mode) && ['L1','L2','L3'].includes(level),'unsupported mode or level')
  check(typeof serial==='boolean' && Number.isSafeInteger(timeoutMs) && timeoutMs>0 && timeoutMs<=86400000,'invalid timing')
  check(Array.isArray(tasks) && tasks.length && (level!=='L1'||tasks.length===1),'invalid batch')
  const ids=new Set(), dirs=[],sessions=new Set()
  const jobs=tasks.map(t=>{
    fields(t,'id cwd role prompt complex model commands resume ticket budget handoff extend sameReviewer')
    const {id,role,complex=false,commands=[]}=t
    check(str(id)&&/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,55}$/.test(id)&&!['run','con','prn','aux','nul'].includes(id.toLowerCase())&&!ids.has(id.toLowerCase()),'bad or duplicate task id')
    ids.add(id.toLowerCase())
    check(str(t.prompt)&&!t.prompt.includes('\0')&&t.prompt.length<=16000,'invalid prompt')
    check(typeof complex==='boolean'&&['implement','docs','check','design','spec','adversarial'].includes(role),'invalid role')
    const review=['design','spec','adversarial'].includes(role)
    check(!review || (mode==='low'&&tasks.length===1),'independent reviewers require separate low runs')
    check(level==='L3'||role!=='adversarial','adversarial requires L3')
    check(level!=='L1'||role==='implement','L1 single implementer')
    if(mode==='ds') check(role==='implement','DS mode delegates only implementation here')
    if(mode==='hybrid') check(!review && (role!=='implement'||(!complex&&level!=='L3')),'use native role')
    const strong=role==='design'||(complex&&role==='implement')||((role==='implement'||review)&&level==='L3')
    const model=t.model??(mode==='ds'||strong||(mode==='hybrid'&&role==='implement'&&level==='L2')?DS:HY)
    check([HY,DS].includes(model)&&(mode!=='ds'||model===DS),'model not allowed')
    check(path.isAbsolute(t.cwd),'absolute cwd required')
    const cwd=fs.realpathSync(t.cwd)
    check(fs.statSync(cwd).isDirectory(),'invalid cwd')
    check(serial||dirs.every(d=>!overlaps(d,cwd)),'overlapping workspaces require serial')
    preflight(cwd)
    dirs.push(cwd)
    check(Array.isArray(commands)&&commands.every(str),'only concrete approved commands')
    check(!review||!commands.length,'review sessions are read-only')
    commands.forEach(checkCommand)
    const ticket=t.ticket??id
    check(validId(ticket),'bad ticket')
    const fresh='fresh independent review required: omit resume, extend, handoff and sameReviewer'
    if(review){
      check(t.handoff===undefined,fresh)
      check(t.resume===undefined?t.sameReviewer===undefined:t.sameReviewer===true,fresh)
    }else check(t.sameReviewer===undefined,'sameReviewer is for independent reviewers only')
    let limits
    let link={}
    check((t.handoff===undefined&&t.extend===undefined)||t.resume!==undefined,'resume run required')
    if(t.resume!==undefined){
      const recovery='verify processes, locks, candidate and evidence before fresh dispatch without resume, extend or handoff'
      const file=path.join(dirOf(base,t.resume),id+'.json')
      check(fs.existsSync(file),recovery)
      const old=read(file)
      check(!['queued','running'].includes(old.state),'still in progress: check status, do not retry')
      check(old.outcome!=='timeout' && !old.reason?.startsWith('timeout') && validId(old.session),recovery)
      const session=old.session
      check((old.ticket??id)===ticket&&old.id===id&&old.cwd===cwd&&old.role===role&&old.level===level&&old.model===model&&matches(old.actual,model)&&
        ['received','attention'].includes(old.state)&&validId(session)&&!sessions.has(session),'incompatible or duplicate resume')
      check(t.handoff===undefined||t.extend===undefined,'choose either handoff or extend')
      sessions.add(session)
      limits=profile(role,strong,{...old.budget,...t.budget})
      link=continuation(old,t,limits)
    }else limits=profile(role,strong,t.budget)
    return {id,ticket,role,cwd,model,...link,limits,commands,write:['implement','docs'].includes(role),prompt:(link.context||'')+t.prompt}
  })
  return {mode,level,timeoutMs,parallel:serial?1:2,jobs}
}

export function cliArgs(job) {
  const tools=['Read','Glob','Grep',...(job.write?['Edit','Write']:[])]
  const allow=[...tools,...job.commands.map(c=>'Bash('+c+')')]
  if(job.commands.length) tools.push('Bash')
  const instructions='仅按必要路径定位，限制搜索与命令输出，禁止反复拉取全日志。软预算 '+JSON.stringify(job.limits)+'，接近预算时保留候选、证据和未完成项，避免无效重试。'+'你是 UW 受派执行者，禁止递归派工。仅按授权和任务范围执行，禁止泄露敏感内容。'+
    (job.write?'同一范围内完成自测、诊断、修复、复验及获准的文档和证据更新。同因两轮未解停止并上报。':'只核对分配的范围，不修改实现。')+
    '缺权限或缺证列未验。仅返回脱敏 JSON 对象，最多 1800 字符。status 用 done、blocked 或 partial。字段 candidate、status、ac（逐项结论对象，已通过写“通过”）、changes（路径数组）、checks（数组，每项 cmd、exit、pass、fail、skip）、repairs（次数）、risks（数组）、evidence（证据位置或可复核实测）、decision（无待决策填 null）。不得附原始日志。任务如下。\n'
  return [...(job.session?['--resume',job.session]:[]),'-p',instructions+job.prompt,'--model',job.model,
    '--strict-mcp-config','--output-format','json','--permission-mode','dontAsk',
    '--tools',tools.join(','),'--allowedTools',...allow]
}

function findCLI(){
  if(process.platform!=='win32') return ['codebuddy']
  const entry=path.join(path.dirname(process.execPath),'node_modules','@tencent-ai','codebuddy-code','bin','codebuddy')
  check(fs.existsSync(entry),'CodeBuddy npm entry not found beside Node')
  return [process.execPath,entry]
}
export function collect(raw,job,code) {
  const list=Array.isArray(raw)?raw:[raw], last=list.at(-1)
  const current=list.slice(Math.max(0,list.findLastIndex(x=>x?.role==='user')))
  const models=new Set([last?.model,...current.map(x=>x?.providerData?.model)].filter(Boolean))
  const actual=last?.model??[...models].at(-1)??null
  const out={actual:typeof actual==='string'&&/^[A-Za-z0-9._-]{1,96}$/.test(actual)?actual:null,usage:last?.usage?Object.fromEntries(['input_tokens','output_tokens','cache_read_input_tokens','cache_creation_input_tokens']
    .map(k=>[k,Number.isSafeInteger(last.usage[k])?last.usage[k]:null])):null}
  if(code!==0||last?.type!=='result'||last.subtype!=='success'||last.is_error!==false||
    !validId(last.session_id)||job.session&&last.session_id!==job.session) return {...out,reason:'bad terminal event or session'}
  if(last.permission_denials!=null&&(!Array.isArray(last.permission_denials)||last.permission_denials.length)) return {...out,reason:'permission denied',denied:Array.isArray(last.permission_denials)?last.permission_denials.length:null}
  if([...models].some(m=>!matches(m,job.model))) return {...out,reason:'unexpected model'}
  out.session=last.session_id
  try{
    const v=str(last.result)?JSON.parse(last.result.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/gi,'')):last.result
    fields(v,'status candidate ac changes checks repairs risks evidence decision')
    check(str(v.candidate)&&(str(v.evidence)||(Array.isArray(v.evidence)&&v.evidence.length&&v.evidence.every(str)))&&object(v.ac)&&Object.keys(v.ac).length&&
      Array.isArray(v.checks)&&Array.isArray(v.changes)&&Array.isArray(v.risks)&&Number.isInteger(v.repairs)&&v.repairs>=0&&
      ['done','blocked','partial'].includes(v.status),'bad receipt')
    out.summary=JSON.parse(JSON.stringify(v,(key,value)=>typeof value==='string'?redact(value):value))
    if(!actual) out.reason='model unverified'
    else if(v.status!=='done') out.reason=v.status
    else if(v.decision) out.reason='needs_decision'
    else if(!v.checks.length||v.checks.some(c=>!str(c?.cmd)||c.exit!==0||c.fail>0||c.skip>0)||
      Object.values(v.ac).some(x=>x!=='通过'&&x!=='pass')) out.reason='incomplete checks'
    else if(v.risks.length) out.reason='notes require classification'
    return out
  }catch{return {...out,reason:'missing or invalid structured receipt'}}
}

export function outcome(s){
  if(s.timedOut||s.reason?.startsWith('timeout'))return 'timeout'
  if(s.reason==='notes require classification')return 'completed_with_notes'
  if(s.reason==='incomplete checks')return 'partial'
  if(['needs_decision','blocked','partial'].includes(s.reason))return s.reason
  if(s.reason?.includes('permission')||s.reason?.startsWith('busy')||s.reason?.startsWith('not started'))return 'blocked'
  return s.reason?'invalid_receipt':'completed'
}
function execute(cli,job,dir,timeoutMs,started){
  const tmp=fs.mkdtempSync(path.join(dir,job.id+'-tmp-'))
  const logs=['out','err'].map(ext=>fs.openSync(path.join(dir,job.id+'.'+ext),'wx',0o600))
  return new Promise((resolve,reject)=>{
    let child
    try{
      child=spawn(cli[0],[...cli.slice(1),...cliArgs(job)],{cwd:job.cwd,windowsHide:true,env:envFor(tmp),
        detached:process.platform!=='win32',stdio:['ignore',...logs]})
    }finally{logs.forEach(fd=>fs.closeSync(fd))}
    let timedOut=false
    const timer=setTimeout(()=>{
      timedOut=true
      if(!child.pid)return
      if(process.platform==='win32'){
        const result=spawnSync(path.join(process.env.SystemRoot,'System32','taskkill.exe'),['/PID',String(child.pid),'/T','/F'],{windowsHide:true})
        if(result.status!==0)child.kill()
      }else{try{process.kill(-child.pid,'SIGKILL')}catch{child.kill()}}
    },timeoutMs)
    child.once('error',reject)
    child.once('close',code=>{clearTimeout(timer);resolve({code,timedOut})})
    if(child.pid){try{started(child.pid)}catch{child.kill();reject(Error('state write failed'))}}
  })
}

export async function run(spec,base=root,cli=findCLI(),announce=()=>{}){
  const {jobs,mode,level,parallel,timeoutMs}=plan(spec,base)
  const run=randomUUID(),dir=dirOf(base,run)
  fs.mkdirSync(dir,{recursive:true,mode:0o700})
  const states=jobs.map(({id,ticket,role,cwd,model})=>({id,ticket,role,cwd,model,level,state:'queued'}))
  function persist(s){save(path.join(dir,s.id+'.json'),s)}
  states.forEach(persist)
  save(path.join(dir,'run.json'),{run,mode,level,pid:process.pid,ids:jobs.map(j=>j.id),started:new Date()})
  announce(run)
  let next=0
  async function worker(){
    while(next<jobs.length){
      const i=next++,j=jobs[i],s=states[i],start=Date.now(),locks=[]
      if(parallel===1 && states.slice(0,i).some(x=>x.state==='attention'&&overlaps(x.cwd,j.cwd))){
        s.state='attention'
        s.reason='not started: workspace needs review'
        s.outcome='blocked'
        persist(s)
        continue
      }
      try{
        for(const key of ['cwd:'+j.cwd,...(j.session?['session:'+j.session]:[])]){
          const file=path.join(base,createHash('sha256').update(key).digest('hex')+'.lock')
          fs.writeFileSync(file,run,{flag:'wx',mode:0o600})
          locks.push(file)
        }
        preflight(j.cwd)
        s.state='running'
        const {code,timedOut}=await execute(cli,j,dir,timeoutMs,pid=>{s.pid=pid;persist(s)})
        s.exit=code
        if(timedOut)s.reason='timeout: check processes, locks and candidate; no automatic retry or resume; use fresh dispatch after verification'
        else{
          const file=path.join(dir,s.id+'.out')
          if(fs.statSync(file).size>32*1024*1024)s.reason='oversized output'
          else Object.assign(s,collect(read(file),j,code))
        }
      }catch(e){s.reason=e.code==='EEXIST'?'busy: check prior run':'launch or JSON failure'}
      finally{
        s.ms=Date.now()-start
        s.delta=j.session&&!j.previous?null:delta(s.usage,j.previous)
        s.spent={unknown:!!j.spent?.unknown,ms:(j.spent?.ms||0)+s.ms}
        for(const key of ['uncached','output'])s.spent[key]=(j.spent?.[key]||0)+(s.delta?.[key]||0)
        s.budget=j.limits
        try{
          const group=report(base,s.ticket).find(g=>g.cwd===s.cwd&&g.ticket===s.ticket)
          if(group){s.ticketPrior={uncached:group.uncached,output:group.output}}
        }catch{s.ticketHistory='unknown'}
        s.alerts=assess(s.usage,s.spent.ms,j.limits,s.spent)
        for(const k of ['uncached','output'])if(s.ticketPrior&&s.ticketPrior[k]+(s.delta?.[k]||0)>=s.budget[k])s.alerts.push('ticket_'+k)
        if(s.ticketHistory==='unknown')s.alerts.push('history_unknown')
        if(!s.delta&&!s.alerts.includes('usage_unknown'))s.alerts.push('usage_unknown')
        if(j.rotation)s.rotated=true
        if(j.extension)s.extended=true
        if(!s.delta)s.spent.unknown=true
        s.outcome=outcome(s)
        s.state=s.reason?'attention':'received'
        if(JSON.stringify(s.summary||{}).length>1800){
          save(path.join(dir,s.id+'.receipt.json'),s.summary)
          s.summary={status:s.summary.status,candidate:s.summary.candidate.slice(0,120),detail:s.id+'.receipt.json',checks:s.summary.checks.length,risks:s.summary.risks.length,repairs:s.summary.repairs}
        }
        persist(s)
        for(const file of locks)fs.unlinkSync(file)
      }
    }
  }
  await Promise.all(Array.from({length:Math.min(parallel,jobs.length)},worker))
  return status(run,base)
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const [action,arg,...extra]=process.argv.slice(2)
  try{
    check(arg&&!extra.length&&['isolate','sync-plan','sync','run','plan','status','report','local','local-plan'].includes(action),'usage: node dispatch.mjs plan|run|isolate|sync-plan|sync|local-plan|local <file.json> or status <run-id> or report <ticket|cwd|run>')
    let result
    if(action==='isolate')result=isolate(read(arg),root)
    else if(action==='sync-plan'||action==='sync')result=sync(read(arg),root,action==='sync-plan')
    else if(action==='report') result=report(root,arg)
    else if(action==='local'||action==='local-plan')result=local(read(arg),root,action==='local-plan')
    else if(action==='status') result=status(arg)
    else if(action==='plan'){
      const {jobs,...options}=plan(read(arg))
      result={...options,cli:findCLI(),jobs:jobs.map(({prompt,context,...j})=>j)}
    }else result=await run(read(arg),root,findCLI(),id=>console.error('UW run '+id))
    console.log(JSON.stringify(result))
    if(['attention','interrupted'].includes(result.state))process.exitCode=1
  }catch(e){console.error(e instanceof SyntaxError?'invalid JSON':e.message);process.exitCode=2}
}
