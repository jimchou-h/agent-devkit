import {watch,decode,observe,handoff} from './progress.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { envFor, redact, checkCommand } from './guard.mjs'
import { cleanupStatus, scratch } from './scratch.mjs'
import { scoped } from './scoped-edit.mjs'
import { ensure,environment,probe } from './preflight.mjs'
import { readiness } from './readiness.mjs'
import { local } from './local.mjs'
import { report, delta } from './cost.mjs'
import { profile, assess, continuation } from './budget.mjs'
import os from 'node:os'
import { spawn, spawnSync } from 'node:child_process'
import { randomUUID, createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'

const DS = 'deepseek-v4.1-flash', HY = 'hy4.1-flash'
const matches=(a,m)=>a===m||(m===HY&&a===HY+'-free')
const extensionFile=(base,session)=>path.join(base,createHash('sha256').update('extension:'+session).digest('hex')+'.used')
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
// 精简终端输出，不裁掉验收证据。完整状态由 status 按 run 回读。
function hasSession(task){
  return ['received','attention'].includes(task.state)&&task.outcome!=='timeout'&&
    !task.reason?.startsWith('timeout')&&validId(task.session)&&str(task.model)&&matches(task.actual,task.model)
}
// attention 交给主控分流。提示不改变证据结论或续接权限。
function followUp({state,reason}){
  if(state!=='attention')return
  if(reason?.startsWith('environment:'))return 'resolve-environment'
  if(reason?.startsWith('not started:'))return 'check-dependencies'
  switch(reason){
    case 'missing or invalid structured receipt': return 'verify-receipt'
    case 'notes require classification': return 'classify-risk'
    case 'incomplete checks': case 'partial': return 'verify-checks'
    case 'permission denied': case 'blocked': return 'check-scope'
    case 'needs_decision': return 'review-decision'
    default: return 'inspect-run'
  }
}
export function brief({run,state,tasks}){
  return {run,state,tasks:tasks.map(task=>{
    const {id,role,actual,state,outcome,reason,exit,ms,delta,alerts,summary}=task
    // 计划只引用运行记录。真实会话 ID 留在 status，执行时仍逐项核验。
    const resume=hasSession(task)?run:undefined
    return {id,role,actual,resume,state,outcome,reason,next:followUp(task),exit,ms,delta,alerts,summary,...(task.retainedTemp?{retainedTemp:task.retainedTemp}:{})}
  })}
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
import {schedule,graph,overlaps} from './schedule.mjs'
export function plan(input, base=root) {
  return prepare(input,base,ensure)
}

// 预览要求全批就绪。执行先校验输入，实际缺项在每项启动前重查，允许前序生成依赖。
function prepare(input,base,precheck) {
  fields(input,'mode level serial timeoutMs tasks')
  const {mode,level,serial=false,timeoutMs=3600000,tasks}=input
  check(['low','hybrid','ds'].includes(mode) && ['L1','L2','L3'].includes(level),'unsupported mode or level')
  check(typeof serial==='boolean' && Number.isSafeInteger(timeoutMs) && timeoutMs>0 && timeoutMs<=86400000,'invalid timing')
  check(Array.isArray(tasks) && tasks.length && (level!=='L1'||tasks.length===1),'invalid batch')
  const ids=new Set(), sessions=new Set()
  const jobs=tasks.map(t=>{
    fields(t,'id cwd role prompt complex model commands resume ticket budget handoff finish extend extensionApproval sameReviewer needs dependsOn resources')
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
    // 原目录由 graph 按路径、资源和依赖自动串行，执行时仍持有目录锁。
    check(Array.isArray(commands)&&commands.every(str),'only concrete approved commands')
    check(!review||!commands.length,'review sessions are read-only')
    commands.forEach(checkCommand)
    precheck(cwd,t.needs,commands)
    const ticket=t.ticket??id
    check(validId(ticket),'bad ticket')
    const fresh='fresh independent review required: omit resume, extend, handoff and sameReviewer'
    if(review){
      check(t.handoff===undefined,fresh)
      check(t.resume===undefined?t.sameReviewer===undefined:t.sameReviewer===true,fresh)
    }else check(t.sameReviewer===undefined,'sameReviewer is for independent reviewers only')
    if(t.finish!==undefined)check(t.finish===true&&t.resume!==undefined&&t.budget===undefined,'finish requires resume and unchanged budget')
    let limits
    let link={}
    check((t.handoff===undefined&&t.extend===undefined&&t.extensionApproval===undefined)||t.resume!==undefined,'resume run required')
    if(t.resume!==undefined){
      const recovery='verify processes, locks, candidate and evidence before fresh dispatch without resume, extend or handoff'
      const file=path.join(dirOf(base,t.resume),id+'.json')
      check(fs.existsSync(file),recovery)
      const old=read(file)
      check(!['queued','running'].includes(old.state),'still in progress: check status, do not retry')
      check(hasSession(old),recovery)
      const session=old.session
      check((old.ticket??id)===ticket&&old.id===id&&old.cwd===cwd&&old.role===role&&old.level===level&&old.model===model&&
        !sessions.has(session),'incompatible or duplicate resume')
      if(t.finish)check(old.budget&&old.delta&&old.ticketPrior&&!old.ticketHistory&&
        ['completed','completed_with_notes','partial'].includes(old.outcome)&&
        commands.every(c=>old.commandHashes?.includes(createHash('sha256').update(c).digest('hex'))),
        'finish requires verified usage, candidate and original commands')
      if(typeof t.handoff==='string'){
        check(redact(t.handoff)===t.handoff,'sensitive handoff')
        if(t.handoff.trimStart().startsWith('{')){
          const transfer=JSON.parse(t.handoff)
          handoff(transfer)
          check(transfer.candidate===old.summary?.candidate,'stale handoff')
        }
      }
      check(t.handoff===undefined||t.extend===undefined,'choose either handoff or extend')
      sessions.add(session)
      limits=profile(role,strong,{...old.budget,...t.budget})
      if(fs.existsSync(extensionFile(base,session)))old.extended=true
      link=continuation(old,t,limits)
    }else limits=profile(role,strong,t.budget)
    const compact=level!=='L3'&&!complex&&['implement','docs'].includes(role)
    return {id,ticket,role,cwd,model,compact,dependsOn:t.dependsOn??[],resources:t.resources??[],needs:t.needs,...link,limits,commands,write:['implement','docs'].includes(role),prompt:(link.context||'')+t.prompt}
  })
  return {mode,level,timeoutMs,parallel:serial?1:2,waves:graph(jobs,serial),jobs}
}

export function cliArgs(job) {
  const tools=['Read','Glob','Grep',...(job.write?['Edit','Write']:[])]
  const allow=[...tools,...job.commands.map(c=>'Bash('+c+')')]
  if(job.commands.length) tools.push('Bash')
  // 文件规则是额外防线，不能限制获准项目脚本自行加载环境。
  const deny=tools.filter(tool=>['Read','Edit','Write','Grep'].includes(tool))
    .flatMap(tool=>['.env*','**/.env*'].map(pattern=>tool+'('+pattern+')'))
  const receipt=job.compact
    ? '仅报 status、changes(路径数组)、checks(数组，含 cmd/exit，测试加 pass/fail/skip)、risks(数组，仅已核实历史警告可用 {baseline:证据位置,note:说明})、decision(无则 null)。需交接或未完成补 candidate 和 evidence。'
    : '字段 candidate、status、ac（逐项结论对象，已通过写“通过”）、changes（路径数组）、checks（数组，每项 cmd、exit、pass、fail、skip）、repairs（次数）、risks（数组）、evidence（证据位置或可复核实测）、decision（无待决策填 null）。'
  const instructions='原目录操作，保留未提交修改，冲突暂停。禁止读取、搜索、输出或改动真实凭证；禁止沿链接越界，仅按必要路径定位，限制搜索与命令输出，禁止反复拉取全日志。软预算 '+JSON.stringify(job.limits)+'，接近预算时保留候选、证据和未完成项，避免无效重试。'+'你是 UW 受派执行者，禁止递归派工。仅按授权和任务范围执行，禁止泄露敏感内容。'+
    (job.write?'同一范围内完成自测、诊断、修复、复验及获准的文档和证据更新。技术缺口先在授权内自修，同因两轮未解交主控。':'只核对分配的范围，不修改实现。')+
    (job.role==='design'?'纯只读设计评审用 checks:[]，evidence 写核对位置，发现的问题列入 risks，勿虚构命令。':'')+
    '临时资源先约定回收，结束后核实，残留在 risks 报主控。缺权限或缺证列未验。仅返回脱敏 JSON，最多 1800 字符。status 用 done、blocked 或 partial。'+receipt+'不得附原始日志。任务如下。\n'
  return [...(job.session?['--resume',job.session]:[]),'-p',instructions+job.prompt,'--model',job.model,
    '--strict-mcp-config','--output-format','stream-json','--permission-mode','dontAsk',
    '--tools',tools.join(','),'--allowedTools',...allow,'--disallowedTools',...deny]
}

function findCLI(){
  if(process.platform!=='win32') return ['codebuddy']
  const entry=path.join(path.dirname(process.execPath),'node_modules','@tencent-ai','codebuddy-code','bin','codebuddy')
  check(fs.existsSync(entry),'CodeBuddy npm entry not found beside Node')
  return [process.execPath,entry]
}
// 仅文档的同一条已授权规格校验允许修复后复验。历史尝试保留在原回执。
function verified(job,v){
  if(v.ac&&Object.values(v.ac).some(x=>x!=='通过'&&x!=='pass'))return false
  if(job.role==='design'&&v.changes.length)return false
  if(!v.checks.length)return job.role==='design'
  const passed=new Set()
  for(let i=v.checks.length-1;i>=0;i--){
    const c=v.checks[i]
    if(!str(c?.cmd)||c.skip!==undefined&&c.skip!==0)return false
    if(c.exit!==0||c.fail!==undefined&&c.fail!==0){
      if(job.role==='docs' && v.repairs>0 && v.ac!==undefined && Number.isInteger(c.exit) && c.exit>0 &&
         /^openspec validate [\w-]+ --strict$/.test(c.cmd) &&
         job.commands?.includes(c.cmd) && passed.has(c.cmd))continue
      return false
    }
    if(/(?:^|\s)(?:--test|test|vitest|jest|pytest)(?:$|[:\s])/i.test(c.cmd) &&
       (!Number.isSafeInteger(c.pass)||c.pass<1||c.fail!==0||c.skip!==0))return false
    passed.add(c.cmd)
  }
  return true
}

export function collect(raw,job,code) {
  const list=Array.isArray(raw)?raw:[raw], last=list.at(-1)
  const current=list.slice(Math.max(0,list.findLastIndex(x=>x?.role==='user')))
  const models=new Set([last?.model,...current.flatMap(x=>[x?.providerData?.model,x?.message?.model])].filter(Boolean))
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
    const short=job.compact&&v.ac===undefined
    const evidence=str(v.evidence)||(Array.isArray(v.evidence)&&v.evidence.length&&v.evidence.every(str))
    check(Array.isArray(v.checks)&&Array.isArray(v.changes)&&v.changes.every(str)&&Array.isArray(v.risks)&&
      ['done','blocked','partial'].includes(v.status),'bad receipt')
    if(short){
      check((v.repairs===undefined||Number.isSafeInteger(v.repairs)&&v.repairs>=0)&&(v.decision===null||str(v.decision))&&v.checks.every(c=>job.commands.includes(c?.cmd))&&
        (v.candidate===undefined||str(v.candidate))&&(v.evidence===undefined||evidence),'bad short receipt')
    }else check(str(v.candidate)&&evidence&&object(v.ac)&&Object.keys(v.ac).length&&
      Number.isInteger(v.repairs)&&v.repairs>=0,'bad receipt')
    out.summary=JSON.parse(JSON.stringify(v,(key,value)=>typeof value==='string'?redact(value):value))
    if(!actual) out.reason='model unverified'
    else if(v.status!=='done') out.reason=v.status
    else if(v.decision) out.reason='needs_decision'
    else if(!verified(job,v)) out.reason='incomplete checks'
    else if(v.risks.length&&!(short&&v.risks.every(r=>object(r)&&str(r.baseline)&&str(r.note)&&Object.keys(r).length===2))) out.reason='notes require classification'
    return out
  }catch{return {...out,reason:'missing or invalid structured receipt'}}
}

export function outcome(s){
  if(s.timedOut||s.reason?.startsWith('timeout'))return 'timeout'
  if(s.reason==='notes require classification')return 'completed_with_notes'
  if(s.reason==='incomplete checks')return 'partial'
  if(['needs_decision','blocked','partial'].includes(s.reason))return s.reason
  if(s.reason?.startsWith('environment:')||s.reason?.includes('permission')||s.reason?.startsWith('busy')||s.reason?.startsWith('not started'))return 'blocked'
  return s.reason?'invalid_receipt':'completed'
}
function execute(cli,job,dir,tmp,timeoutMs,started,update){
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
    const stop=watch(path.join(dir,job.id+'.out'),job,update)
    child.once('error',e=>{clearTimeout(timer);stop();reject(e)})
    child.once('close',code=>{clearTimeout(timer);stop();resolve({code,timedOut})})
    if(child.pid){try{started(child.pid)}catch{child.kill();reject(Error('state write failed'))}}
  })
}

export async function run(spec,base=root,cli=findCLI(),announce=()=>{}){
  const {jobs,mode,level,waves,timeoutMs}=prepare(spec,base,environment)
  const run=randomUUID(),dir=dirOf(base,run)
  fs.mkdirSync(dir,{recursive:true,mode:0o700})
  const states=jobs.map(({id,ticket,role,cwd,model})=>({id,ticket,role,cwd,model,level,state:'queued'}))
  function persist(s){save(path.join(dir,s.id+'.json'),s)}
  states.forEach(persist)
  save(path.join(dir,'run.json'),{run,mode,level,pid:process.pid,ids:jobs.map(j=>j.id),started:new Date()})
  announce(run)
  const index=new Map(jobs.map((j,i)=>[j.id,i]))
  async function worker(id){
      const i=index.get(id),j=jobs[i],s=states[i],start=Date.now(),locks=[]
      const blocked=j.dependsOn.some(d=>states[index.get(d)].state!=='received')
      const conflict=states.some((x,k)=>x.state==='attention'&&
        (overlaps(x.cwd,j.cwd)||j.resources.some(r=>jobs[k].resources.includes(r))))
      if(blocked||conflict){
        s.state='attention'
        s.reason=blocked?'not started: dependency needs review':'not started: workspace needs review'
        s.outcome='blocked'
        persist(s)
        return
      }
      const {gaps}=environment(j.cwd,j.needs,j.commands)
      if(gaps.length){
        s.state='attention'
        s.reason='environment: '+redact(gaps.join(', ')).slice(0,400)
        s.outcome='blocked'
        persist(s)
        return
      }
      try{
        for(const key of ['cwd:'+j.cwd,...j.resources.map(r=>'resource:'+r),...(j.session?['session:'+j.session]:[])]){
          const file=path.join(base,createHash('sha256').update(key).digest('hex')+'.lock')
          fs.writeFileSync(file,run,{flag:'wx',mode:0o600})
          locks.push(file)
        }
        if(j.session){
          const used=extensionFile(base,j.session)
          check(!fs.existsSync(used),'short extension already used')
          if(j.extension)fs.writeFileSync(used,run,{flag:'wx',mode:0o600})
        }
        s.state='running'
        const tmp=scratch(dir,{base,cwd:j.cwd,task:j.id})
        s.retainedTemp=tmp.dir
        const {code,timedOut}=await execute(cli,j,dir,tmp.dir,timeoutMs,pid=>{s.pid=pid;persist(s)},progress=>{s.progress=progress;persist(s)})
        if(timedOut || code===null)tmp.retain(timedOut?'timeout':'exit unconfirmed')
        else if(tmp.release())delete s.retainedTemp
        s.exit=code
        if(timedOut)s.reason='timeout: check processes, locks and candidate; no automatic retry or resume; use fresh dispatch after verification'
        else{
          const file=path.join(dir,s.id+'.out')
          if(fs.statSync(file).size>32*1024*1024)s.reason='oversized output'
          else Object.assign(s,collect(decode(fs.readFileSync(file,'utf8')),j,code))
        }
      }catch(e){s.reason=e.code==='EEXIST'?'busy: check prior run':'launch or JSON failure'}
      finally{
        if(s.retainedTemp)s.reason??='check remaining temporary directory'
        s.ms=Date.now()-start
        s.delta=j.session&&!j.previous?null:delta(s.usage,j.previous)
        s.spent={unknown:!!j.spent?.unknown,ms:(j.spent?.ms||0)+s.ms}
        for(const key of ['uncached','output'])s.spent[key]=(j.spent?.[key]||0)+(s.delta?.[key]||0)
        s.budget=j.limits
        s.commandHashes=j.commands.map(c=>createHash('sha256').update(c).digest('hex'))
        try{
          const group=report(base,s.ticket).find(g=>g.cwd===s.cwd&&g.ticket===s.ticket)
          if(group){
            s.ticketPrior={uncached:group.uncached,output:group.output}
            // 当前任务还没持久化终态，只检查其他尝试的缺测。
            if(group.attempts.some(a=>!a.usage&&(a.run!==run||a.id!==s.id)))s.ticketHistory='unknown'
          }
        }catch{s.ticketHistory='unknown'}
        s.alerts=assess(s.usage,s.spent.ms,j.limits,s.spent)
        for(const k of ['uncached','output'])if(s.ticketPrior&&s.ticketPrior[k]+(s.delta?.[k]||0)>=s.budget[k])s.alerts.push('ticket_'+k)
        if(s.ticketHistory==='unknown')s.alerts.push('history_unknown')
        if(!s.delta&&!s.alerts.includes('usage_unknown'))s.alerts.push('usage_unknown')
        if(j.rotation)s.rotated=true
        if(j.extension){s.extended=true;s.extensionApproval=j.extensionApproval;if(j.finish)s.finish=true}
        if(!s.delta)s.spent.unknown=true
        s.outcome=outcome(s)
        s.state=s.reason?'attention':'received'
        if(JSON.stringify(s.summary||{}).length>1800){
          save(path.join(dir,s.id+'.receipt.json'),s.summary)
          s.summary={status:s.summary.status,candidate:s.summary.candidate?.slice(0,120),detail:s.id+'.receipt.json',checks:s.summary.checks.length,risks:s.summary.risks.length,repairs:s.summary.repairs}
        }
        persist(s)
        for(const file of locks)fs.unlinkSync(file)
      }
  }
  for(const wave of waves)await Promise.all(wave.map(worker))
  return status(run,base)
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const [action,arg,...extra]=process.argv.slice(2)
  try{
    check(arg&&!extra.length&&['schedule','observe','handoff','probe','ready','edit-plan','edit','run','run-brief','plan','status','report','local','local-plan','cleanup-status'].includes(action),'usage: node dispatch.mjs plan|run|run-brief|schedule|observe|handoff|probe|ready|edit-plan|edit|local-plan|local <file.json> or status <run-id> or report <ticket|cwd|run> or cleanup-status <absolute-cwd>')
    let result
    if(action==='schedule')result=schedule(read(arg))
    else if(action==='observe')result=observe(read(arg))
    else if(action==='handoff')result=handoff(read(arg))
    else if(action==='probe')result=probe(read(arg))
    else if(action==='ready')result=readiness(read(arg),root)
    else if(action==='edit'||action==='edit-plan')result=scoped(read(arg),action==='edit-plan')
    else if(action==='report') result=report(root,arg)
    else if(action==='local'||action==='local-plan')result=local(read(arg),root,action==='local-plan')
    else if(action==='status') result=status(arg)
    else if(action==='cleanup-status') result=cleanupStatus(root,arg)
    else if(action==='plan'){
      const {jobs,...options}=plan(read(arg))
      result={...options,cli:findCLI(),jobs:jobs.map(({prompt,context,...j})=>j)}
    }else result=await run(read(arg),root,findCLI(),id=>console.error('UW run '+id))
    console.log(JSON.stringify(action==='run-brief'?brief(result):result))
    if(['attention','interrupted'].includes(result.state))process.exitCode=1
  }catch(e){console.error(e instanceof SyntaxError?'invalid JSON':e.message);process.exitCode=2}
}
