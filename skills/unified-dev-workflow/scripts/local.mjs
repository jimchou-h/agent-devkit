import {dockerCheck,dockerTool} from './docker.mjs'
import {signature,seal,reuse,fileHash} from './evidence.mjs'
import {ensure,list,nonempty} from './preflight.mjs'
import fs from 'node:fs'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {envFor,redact,checkCommand} from './guard.mjs'
import {scratch} from './scratch.mjs'

const nodeReporters = ['--test-reporter=spec','--test-reporter-destination=stdout',
  '--test-reporter='+new URL('./node-test-reporter.mjs',import.meta.url).href,'--test-reporter-destination=stdout']

export function summarize(text,exit,kind) {
  const clean=text.replace(/\x1B\[[0-9;]*m/g,'')
  const lines=clean.split(/\r?\n/)
  const failures=lines.filter(x=>/\b(error|failed|fail|not ok|exception|warning)\b|^✖/i.test(x)&&x.trim()).slice(0,6)
  let pass=0,fail=0,skip=0
  for(const line of lines){
    const browser=line.match(/^\s*(\d+) (passed|failed|flaky|skipped|interrupted|did not run)(?: \([^)]+\))?\s*$/)
    if(browser){
      if(browser[2]==='passed')pass+=Number(browser[1])
      else if(browser[2]==='skipped')skip+=Number(browser[1])
      else fail+=Number(browser[1])
      continue
    }
    if(!/^\s*(Tests?\s*[: ]|# |ℹ )/i.test(line))continue
    const count=name=>Number(line.match(new RegExp('(\\d+) '+name+'\\b','i'))?.[1]||line.match(new RegExp('\\b'+name+' (\\d+)','i'))?.[1]||0)
    pass+=count('pass(?:ed)?');fail+=count('fail(?:ed)?');skip+=count('skipped')+count('todo')
  }
  const unmatched=/no test (files|suites)|no tests (found|matched)|no projects? (matched|found)|no matching projects?|0 tests? matched/i.test(clean)
  const reason=exit!==0?'nonzero exit or timeout':unmatched?'no matching scope':
    kind==='test'&&(!pass||fail||skip)?'verify coverage, failures or skips':null
  return {exit,pass,fail,skip,reason,diagnostics:failures.map(x=>redact(x.slice(0,250)))}
}

function resolveTool(name){
  if(name==='docker')return dockerTool()
  if(name==='node')return [process.execPath]
  if(name==='git'||process.platform!=='win32')return [name]
  const bin=path.dirname(process.execPath)
  for(const rel of ({npm:['npm/bin/npm-cli.js'],pnpm:['pnpm/bin/pnpm.cjs','corepack/dist/pnpm.js'],yarn:['yarn/bin/yarn.js','corepack/dist/yarn.js'],openspec:['@fission-ai/openspec/bin/openspec.js']})[name]||[]){
    const file=path.join(bin,'node_modules',rel)
    if(fs.existsSync(file))return [process.execPath,file]
  }
  throw Error('unsupported local executable')
}

export function local(spec,base,preview=false){
  if(!spec||Object.keys(spec).some(k=>!['cwd','candidate','checks','needs','environment','reuse','approvedDocker','composeSha256'].includes(k))||!path.isAbsolute(spec.cwd)||typeof spec.candidate!=='string'||!spec.candidate.trim()||!Array.isArray(spec.checks)||!spec.checks.length)throw Error('invalid local plan')
  const cwd=fs.realpathSync(spec.cwd)
  spec={...spec,cwd}
  ensure(cwd,spec.needs)
  if(spec.environment!==undefined&&!nonempty(spec.environment))throw Error('invalid environment')
  list(spec.checks.map(x=>x.cmd))
  function verifyDocker(cmd,kind){
    const digest=dockerCheck(cwd,cmd,kind,spec.approvedDocker)
    if(digest&&digest!==spec.composeSha256)throw Error('Compose digest mismatch')
  }
  const jobs=spec.checks.map(({cmd,kind,inputs=[],optional=false,...rest})=>{
    list(inputs)
    if(typeof optional!=='boolean')throw Error('invalid optional flag')
    if(typeof cmd==='string'&&cmd.startsWith('docker ')) verifyDocker(cmd,kind)
    else checkCommand(cmd)
    if(Object.keys(rest).length||!['test','quality','build','inspect'].includes(kind))throw Error('invalid local check')
    if(/(?:^|[ -])(?:test|vitest)(?:[: ]|$)/.test(cmd)&&kind!=='test')throw Error('test summary required')
    const [name,...args]=cmd.split(' ')
    const job={cmd,kind,inputs,optional,argv:[...resolveTool(name),...args]}
    if(preview)signature(spec,job)
    return job
  })
  if(preview)return jobs
  const dir=path.join(base,'local',randomUUID())
  fs.mkdirSync(dir,{recursive:true,mode:0o700})
  const checks=[]
  for(const job of jobs){
    const {cmd,kind,argv:[bin,...args],inputs,optional}=job
    ensure(cwd,spec.needs)
    if(cmd.startsWith('docker ')) verifyDocker(cmd,kind)
    const key=signature(spec,job)
    const hit=reuse(base,spec.reuse,spec,job,key,summarize)
    if(hit){checks.push(hit);continue}
    const start=Date.now()
    const file=path.join(dir,checks.length+'.log'),tmp=scratch(dir,{base,cwd,task:String(checks.length),local:true})
    // Keep the command signature independent of the diagnostic output format.
    const reportSource=cmd.startsWith('node --test') && !args.some(arg=>arg.startsWith('--test-reporter'))
    let p,fd,retainedTemp
    try{
      fd=fs.openSync(file,'wx',0o600)
      p=spawnSync(bin,reportSource?[...nodeReporters,...args]:args,{cwd,env:{...envFor(tmp.dir,true),...(cmd.startsWith('docker ')?{COMPOSE_DISABLE_ENV_FILE:'1'}:{})},timeout:1800000,windowsHide:true,stdio:['ignore',fd,fd]})
    }finally{
      if(fd!==undefined)fs.closeSync(fd)
      const released=p?.pid && (p.error || p.status===null)
        ?tmp.retain(p.error?.code||'exit unconfirmed'):tmp.release()
      if(!released)retainedTemp=tmp.dir
    }
    const info=fs.statSync(file).size>16777216?{exit:p.status,reason:'oversize log: inspect locally'}:summarize(fs.readFileSync(file,'utf8'),p.status,kind)
    if(signature(spec,job)!==key)info.reason='inputs changed during check'
    if(retainedTemp){
      info.retainedTemp=retainedTemp
      info.reason??='check remaining temporary directory'
    }
    checks.push({cmd,kind,inputs,optional,signature:key,logHash:fileHash(file),ms:Date.now()-start,file,...info})
  }
  const result={cwd,candidate:spec.candidate,environment:spec.environment,checks,state:checks.some(x=>x.reason)?'attention':'received'}
  result.proof=seal(dir,result)
  fs.writeFileSync(path.join(dir,'checks.md'),['# UW checks', 'Candidate '+JSON.stringify(spec.candidate).replace(/[<>]/g,''), ...checks.map(c=>'- '+c.cmd+(c.reused?' (reused)':'')+' | exit '+c.exit+' | passed '+(c.pass??'?')+' | failed '+(c.fail??'?')+' | skipped '+(c.skip??'?')+' | '+(c.reason||'received'))].join('\n'),{mode:0o600})
  return result
}
