import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {inside,keys,list,nonempty,requireOK} from './preflight.mjs'

const digest=x=>createHash('sha256').update(x).digest('hex')
const fingerprint=x=>digest(JSON.stringify(x))
export const fileHash=file=>digest(fs.readFileSync(file))
const configuration=/^(?:package\.json|.*lock.*|npm-shrinkwrap\.json|go\.sum|Package\.resolved|shrinkwrap\.yaml|.*\.config\.[\w.-]+|tsconfig.*\.json|go\.(mod|sum)|Cargo\.toml|pyproject\.toml|requirements.*\.txt|pom\.xml|\.node-version|\.nvmrc)$/i

// An explicit, complete dependency scope permits reuse across unrelated edits.
export function signature(spec,job){
  const {cwd,environment,needs}=spec
  const files=new Map()
  function add(name){
    const file=inside(cwd,name)
    if(fs.statSync(file).isDirectory()){
      requireOK(!name.split('/').includes('node_modules'),'use lockfile and dependency fingerprint')
      for(const child of fs.readdirSync(file).sort())add(name+'/'+child)
    }else files.set(name,fileHash(file))
  }
  // Include package-level lockfiles even for a single nested source input.
  const dirs=new Set([''])
  for(const name of list(job.inputs??[])){
    add(name)
    const parts=name.split('/')
    for(let i=1;i<parts.length;i++)dirs.add(parts.slice(0,i).join('/'))
  }
  for(const dir of dirs){
    const location=dir?inside(cwd,dir):cwd
    for(const entry of fs.readdirSync(location,{withFileTypes:true})){
      if(!configuration.test(entry.name))continue
      requireOK(!entry.isSymbolicLink(),'linked verification configuration')
      if(entry.isFile())add(dir?dir+'/'+entry.name:entry.name)
    }
  }
  const executables=job.argv.filter(p=>path.isAbsolute(p)&&fs.existsSync(p)&&fs.statSync(p).isFile()).map(p=>{
    const s=fs.statSync(p)
    return [p,s.size,s.mtimeMs]
  })
  return fingerprint([cwd,job.cmd,job.kind,job.argv,job.inputs,job.optional===true,environment,needs,
    process.platform,process.arch,process.version,process.env.PATH,executables,[...files].sort()])
}
export function seal(dir,result){
  const data=JSON.stringify(result,null,2)
  fs.writeFileSync(path.join(dir,'summary.json'),data,{flag:'wx',mode:0o600})
  return {id:path.basename(dir),sha256:digest(data)}
}
function regular(file){
  const stat=fs.lstatSync(file)
  requireOK(stat.isFile()&&stat.nlink===1,'invalid artifact')
  return file
}
export function load(base,proof){
  keys(proof,'id sha256')
  requireOK(typeof proof.id==='string'&&/^[a-f0-9-]{36}$/.test(proof.id),'invalid run')
  const dir=path.join(base,'local',proof.id)
  requireOK(fs.lstatSync(dir).isDirectory(),'invalid run directory')
  const data=fs.readFileSync(regular(path.join(dir,'summary.json')))
  requireOK(digest(data)===proof.sha256,'changed summary')
  return JSON.parse(data)
}
export function checked(base,row,summarize){
  const log=path.resolve(row.file)
  const rel=path.relative(path.resolve(base,'local'),log).split(path.sep)
  requireOK(rel.length===2 && /^[a-f0-9-]{36}$/.test(rel[0]) && /^\d+\.log$/.test(rel[1]) &&
    fs.lstatSync(path.dirname(log)).isDirectory(),'invalid log path')
  requireOK(fileHash(regular(log))===row.logHash,'changed log')
  const text=fs.readFileSync(log,'utf8')
  const actual=summarize(text,row.exit,row.kind)
  requireOK(row.exit===0 && !row.reason && !actual.reason &&
    ['pass','skip','fail'].every(k=>actual[k]===row[k]),'failed or contradictory evidence')
  return text
}
export function reusable(spec,job){
  return job.optional===true && job.inputs?.length>0 && nonempty(spec.environment) &&
    ['test','quality','build'].includes(job.kind) && !job.cmd.startsWith('docker ')
}
export function reuse(base,proof,spec,job,key,summarize){
  if(!proof || !reusable(spec,job))return
  try{
    const old=load(base,proof)
    if(old.state!=='received'||old.cwd!==spec.cwd || old.environment!==spec.environment)return
    const row=old.checks.find(c=>c.signature===key && c.cmd===job.cmd && c.kind===job.kind)
    if(!row || row.reused)return
    checked(base,row,summarize)
    return {...row,ms:0,reused:{...proof,candidate:old.candidate}}
  }catch{return} // A stale record is a miss, never permission to skip.
}
