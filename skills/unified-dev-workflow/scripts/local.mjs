import {dockerCheck,dockerTool} from './docker.mjs'
import fs from 'node:fs'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {preflight,envFor,redact,checkCommand} from './guard.mjs'

export function summarize(text,exit,kind) {
  const clean=text.replace(/\x1B\[[0-9;]*m/g,'')
  const lines=clean.split(/\r?\n/)
  const failures=lines.filter(x=>/\b(error|failed|fail|not ok|exception|warning)\b|^✖/i.test(x)&&x.trim()).slice(0,6)
  let pass=0,fail=0,skip=0
  for(const line of lines){
    if(!/^\s*(Tests?\s*[: ]|# |ℹ )/i.test(line))continue
    const count=name=>Number(line.match(new RegExp('(\\d+) '+name+'\\b','i'))?.[1]||line.match(new RegExp('\\b'+name+' (\\d+)','i'))?.[1]||0)
    pass+=count('pass(?:ed)?');fail+=count('fail(?:ed)?');skip+=count('skipped')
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
  if(!spec||Object.keys(spec).some(k=>!['cwd','candidate','checks','approvedDocker','composeSha256'].includes(k))||!path.isAbsolute(spec.cwd)||typeof spec.candidate!=='string'||!spec.candidate.trim()||!Array.isArray(spec.checks)||!spec.checks.length)throw Error('invalid local plan')
  const cwd=fs.realpathSync(spec.cwd)
  preflight(cwd)
  function verifyDocker(cmd,kind){
    const digest=dockerCheck(cwd,cmd,kind,spec.approvedDocker)
    if(digest&&digest!==spec.composeSha256)throw Error('Compose digest mismatch')
  }
  const jobs=spec.checks.map(({cmd,kind,...rest})=>{
    if(typeof cmd==='string'&&cmd.startsWith('docker ')) verifyDocker(cmd,kind)
    else checkCommand(cmd)
    if(Object.keys(rest).length||!['test','quality','build','inspect'].includes(kind))throw Error('invalid local check')
    if(/(?:^|[ -])(?:test|vitest)(?:[: ]|$)/.test(cmd)&&kind!=='test')throw Error('test summary required')
    const [name,...args]=cmd.split(' ')
    return {cmd,kind,argv:[...resolveTool(name),...args]}
  })
  if(preview)return jobs
  const dir=path.join(base,'local',randomUUID())
  fs.mkdirSync(dir,{recursive:true,mode:0o700})
  const checks=[]
  for(const {cmd,kind,argv} of jobs){
    preflight(cwd)
    if(cmd.startsWith('docker ')) verifyDocker(cmd,kind)
    const start=Date.now()
    const file=path.join(dir,checks.length+'.log'),fd=fs.openSync(file,'wx',0o600)
    let p
    try{p=spawnSync(argv[0],argv.slice(1),{cwd,env:{...envFor(fs.mkdtempSync(path.join(dir,'tmp-')),true),...(cmd.startsWith('docker ')?{COMPOSE_DISABLE_ENV_FILE:'1'}:{})},timeout:1800000,windowsHide:true,stdio:['ignore',fd,fd]})}
    finally{fs.closeSync(fd)}
    const info=fs.statSync(file).size>16777216?{exit:p.status,reason:'oversize log: inspect locally'}:summarize(fs.readFileSync(file,'utf8'),p.status,kind)
    checks.push({cmd,kind,ms:Date.now()-start,file,...info})
  }
  const result={cwd,candidate:spec.candidate,checks,state:checks.some(x=>x.reason)?'attention':'received'}
  fs.writeFileSync(path.join(dir,'summary.json'),JSON.stringify(result,null,2),{mode:0o600})
  fs.writeFileSync(path.join(dir,'checks.md'),['# UW checks', 'Candidate '+JSON.stringify(spec.candidate).replace(/[<>]/g,''), ...checks.map(c=>'- '+c.cmd+' | exit '+c.exit+' | passed '+(c.pass??'?')+' | failed '+(c.fail??'?')+' | skipped '+(c.skip??'?')+' | '+(c.reason||'received'))].join('\n'),{mode:0o600})
  return result
}
