import fs from 'node:fs'
import path from 'node:path'
import {createHash,randomUUID} from 'node:crypto'

const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
function indexDir(base,cwd,create){
  if(!path.isAbsolute(cwd))throw Error('absolute cwd required')
  // A temporary worktree can be gone by the time its run is reviewed.
  let workspace
  try{workspace=fs.realpathSync(cwd)}catch(e){
    if(create || e.code!=='ENOENT')throw e
    workspace=path.resolve(cwd)
  }
  const key=createHash('sha256').update(workspace).digest('hex')
  let dir=path.resolve(base)
  for(const name of ['cleanup',key]){
    dir=path.join(dir,name)
    if(create)fs.mkdirSync(dir,{recursive:true,mode:0o700})
    const stat=fs.lstatSync(dir,{throwIfNoEntry:false})
    if(!stat)return
    if(!stat.isDirectory())throw Error('invalid cleanup index')
  }
  return dir
}

function identity(dir){
  const s=fs.lstatSync(dir,{bigint:true,throwIfNoEntry:false})
  if(!s)return null
  if(!s.isDirectory() || !s.ino || fs.realpathSync(dir)!==dir)throw Error('unverified directory')
  return [s.dev,s.ino,s.birthtimeNs].join(':')
}

// Only this live owner can release its directory. The index is for observation only.
export function scratch(parent,owner){
  const root=fs.realpathSync(parent),id=randomUUID(),dir=path.join(root,'tmp-'+id)
  let record,entry
  function persist(){
    const tmp=record+'.'+randomUUID()
    fs.writeFileSync(tmp,JSON.stringify(entry),{flag:'wx',mode:0o600})
    fs.renameSync(tmp,record)
  }
  if(owner){
    const {base,cwd,task,local=false}=owner
    const run=path.basename(root)
    if(!uuid.test(run)||path.join(fs.realpathSync(base),local?'local':'',run)!==root)throw Error('invalid run directory')
    record=path.join(indexDir(base,cwd,true),id+'.json')
    entry={run,local,task,created:new Date().toISOString(),reason:'unconfirmed'}
    persist()
  }
  fs.mkdirSync(dir,{mode:0o700})
  const original=identity(dir)
  if(entry){entry.identity=original;persist()}
  function retain(reason){
    if(entry){
      entry.reason=reason
      try{persist()}catch{/* The prior record still signals an unresolved directory. */}
    }
    return false
  }
  return {dir,retain,release(){
    try{
      if(!original || identity(dir)!==original)return retain('identity changed')
      fs.rmSync(dir,{recursive:true})
      if(identity(dir)!==null)return retain('still present')
      if(record)fs.unlinkSync(record)
      return true
    }catch(e){return retain(e.code||'unverified')}
  }}
}

// Never execute a cleanup action from saved paths. Inspect one workspace's index only.
export function cleanupStatus(base,cwd){
  const index=indexDir(base,cwd,false),items=[]
  for(const name of index?fs.readdirSync(index):[]){
    if(!name.endsWith('.json'))continue
    const id=name.slice(0,-5),file=path.join(index,name)
    try{
      const stat=fs.lstatSync(file)
      if(!uuid.test(id)||!stat.isFile()||stat.nlink!==1||stat.size>4096)throw Error()
      const {run,task,local,created,reason,identity:expected}=JSON.parse(fs.readFileSync(file,'utf8'))
      if(typeof run!=='string'||!uuid.test(run)||typeof local!=='boolean')throw Error()
      const parent=path.join(fs.realpathSync(base),local?'local':'',run)
      const dir=path.join(parent,'tmp-'+id)
      const item={run,task,local,created,reason,dir,status:'unknown'}
      items.push(item)
      try{
        if(fs.realpathSync(parent)!==parent)continue
        const current=identity(dir)
        if(current===null)item.status='absent'
        else if(current===expected)item.status='present'
      }catch{/* A redirected or inaccessible directory is not proof of release. */}
    }catch{items.push({record:name,status:'unknown',reason:'unreadable cleanup record'})}
  }
  return {state:items.some(i=>i.status!=='absent')?'attention':'received',items}
}
