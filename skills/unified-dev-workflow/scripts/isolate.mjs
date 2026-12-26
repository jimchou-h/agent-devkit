import fs from 'node:fs'
import path from 'node:path'
import {randomUUID,createHash} from 'node:crypto'
import {preflight,redact} from './guard.mjs'

const hash=data=>createHash('sha256').update(data).digest('hex')
function requireOK(ok,msg='invalid isolation plan'){if(!ok)throw Error(msg)}
const under=(root,file)=>{
  const rel=path.relative(root,file)
  return !path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep)
}
function validate(files){
  requireOK(Array.isArray(files)&&files.length&&files.every(f=>typeof f==='string'))
  requireOK(new Set(files.map(f=>f.toLowerCase())).size===files.length)
  for(const file of files)for(const part of file.split('/')){
    requireOK(part&&!/[\\:*?"<>|~\x00-\x1f]|[. ]$|^ |^(?:aux|con|prn|nul|com\d|lpt\d)(?:\.|$)/i.test(part)
      &&! /^(?:\.env.*|\.git|node_modules|\.aws|\.ssh|\.gnupg|\.docker|\.codebuddy|\.codex|\.uw-dispatch|\.npmrc|\.netrc|\.yarnrc.*|\.pypirc|id_rsa.*|id_ed25519.*|credentials.*|secrets?|.*\.(?:pem|key|pfx|p12))$/i.test(part),'unsafe path')
  }
}
// Walk each parent before accessing the next component. No recursive source reads.
function inspect(root,file){
  let p=root
  const parts=file.split('/')
  for(const [i,part] of parts.entries()){
    p=path.join(p,part)
    const s=fs.lstatSync(p,{throwIfNoEntry:false})
    if(!s)return null
    requireOK(!s.isSymbolicLink()&&under(root,fs.realpathSync(p))&&
      (i===parts.length-1?s.isFile()&&s.nlink===1:s.isDirectory()),'unsafe link or file')
  }
  const data=fs.readFileSync(p)
  return {data,sha:hash(data),mode:fs.statSync(p).mode&0o777}
}
export function isolate(spec,base){
  requireOK(Object.keys(spec).every(k=>['cwd','files','candidate'].includes(k))&&path.isAbsolute(spec.cwd)&&typeof spec.candidate==='string'&&spec.candidate.trim())
  validate(spec.files)
  const source=fs.realpathSync(spec.cwd)
  requireOK(!source.split(path.sep).some(p=>/^\.env(?:$|\.)/i.test(p))&&fs.statSync(source).isDirectory(),'unsafe source')
  requireOK(!under(source,path.resolve(base)),'use external storage')
  fs.mkdirSync(base,{recursive:true,mode:0o700})
  requireOK(!under(source,fs.realpathSync(base)),'use external storage')
  const id=randomUUID(),dir=path.join(base,id),cwd=path.join(dir,'work')
  fs.mkdirSync(dir,{mode:0o700})
  fs.mkdirSync(cwd,{mode:0o700})
  preflight(cwd)
  const entries=[]
  for(const file of spec.files){
    const src=inspect(source,file)
    entries.push([file,src?.sha??null])
    const dst=path.join(cwd,file)
    fs.mkdirSync(path.dirname(dst),{recursive:true})
    if(src)fs.writeFileSync(dst,src.data,{flag:'wx',mode:src.mode})
  }
  preflight(cwd)
  const raw=JSON.stringify({source,cwd,candidate:spec.candidate,entries})
  fs.writeFileSync(path.join(dir,'manifest.json'),raw,{flag:'wx',mode:0o600})
  return {id,cwd,candidate:spec.candidate,manifest:hash(raw),newFiles:entries.filter(x=>!x[1]).map(x=>x[0])}
}
export function sync(spec,base,preview){
  requireOK(Object.keys(spec).every(k=>['id','manifest','files','candidate',...(preview?[]:['approved'])].includes(k))&&/^[a-f0-9-]{36}$/.test(spec.id))
  validate(spec.files)
  const dir=path.join(base,spec.id)
  requireOK(fs.lstatSync(dir).isDirectory()&&fs.lstatSync(path.join(dir,'manifest.json')).isFile(),'unsafe manifest')
  const raw=fs.readFileSync(path.join(dir,'manifest.json'),'utf8')
  requireOK(hash(raw)===spec.manifest,'manifest mismatch')
  const {source,cwd,candidate,entries}=JSON.parse(raw)
  requireOK(candidate===spec.candidate&&cwd===path.join(dir,'work')&&fs.realpathSync(source)===source&&fs.realpathSync(cwd)===cwd,'candidate or root changed')
  preflight(cwd)
  const original=new Map(entries)
  function verify(file){
    requireOK(original.has(file),'outside scope')
    const before=inspect(source,file)?.sha??null
    requireOK(before===original.get(file),'source conflict: '+file)
    const next=inspect(cwd,file)
    requireOK(next,'missing file: '+file)
    return {file,before,after:next.sha}
  }
  const changes=spec.files.map(verify).filter(x=>x.before!==x.after)
  const approved=hash(JSON.stringify([spec.manifest,changes]))
  if(preview)return {candidate,changes,approved}
  requireOK(approved===spec.approved,'preview changed')
  const applied=[]
  for(const {file,before,after} of changes){
    const dst=path.join(source,file),src=inspect(cwd,file)
    requireOK(src?.sha===after,'copy changed')
    fs.mkdirSync(path.dirname(dst),{recursive:true})
    requireOK(verify(file).after===after,'candidate changed')
    if(before===null)fs.writeFileSync(dst,src.data,{flag:'wx',mode:0o600})
    else{
      const tmp=dst+'.uw-'+randomUUID()
      fs.writeFileSync(tmp,src.data,{flag:'wx',mode:fs.statSync(dst).mode&0o777})
      requireOK(verify(file).after===after,'candidate changed')
      fs.renameSync(tmp,dst)
    }
    requireOK(inspect(source,file)?.sha===after,'verify sync')
    applied.push(file)
  }
  return {candidate,applied,approved}
}

// Exact, host-reviewed edits only. No project commands, directory walks or model access.
export function scoped(spec,preview){
  requireOK(Object.keys(spec).every(k=>['cwd','candidate','edits',...(preview?[]:['approved'])].includes(k))&&
    path.isAbsolute(spec.cwd)&&typeof spec.candidate==='string'&&spec.candidate.trim()&&
    Array.isArray(spec.edits)&&spec.edits.length,'invalid scoped edit plan')
  const root=fs.realpathSync(spec.cwd)
  requireOK(path.resolve(spec.cwd)===root&&fs.statSync(root).isDirectory()&&
    !root.split(path.sep).some(s=>/^\.env/i.test(s)),'unsafe source')
  validate(spec.edits.map(e=>e.file))
  const prepared=spec.edits.map(e=>{
    const {file,from,to}=e
    requireOK(Object.keys(e).every(k=>['file','from','to'].includes(k))&&
      /\.(?:md|txt|rst|css|scss|html|vue|svelte|[cm]?[jt]sx?|py|rs|go|java|kt|cs|cpp|h)$/i.test(file)&&
      !file.split('/').some(s=>s.startsWith('.')||/(?:^|[._-])(?:secrets?|credentials?|passwords?|tokens?|private|config)(?:[._-]|$)/i.test(s))&&
      typeof from==='string'&&from.length&&typeof to==='string'&&redact(to)===to&&from!==to&&!to.includes('\0'),'unsupported scoped edit')
    const src=inspect(root,file)
    requireOK(src&&src.data.length<=2097152,'need existing small text file')
    const text=src.data.toString('utf8'),i=text.indexOf(from)
    requireOK(redact(text)===text&&!text.includes('\0')&&Buffer.from(text).equals(src.data)&&i>=0&&i===text.lastIndexOf(from),'missing or ambiguous edit')
    const updated=text.slice(0,i)+to+text.slice(i+from.length)
    requireOK(redact(updated)===updated,'sensitive edit')
    const data=Buffer.from(updated)
    requireOK(data.length<=2097152,'oversize edit')
    return {file,before:src.sha,after:hash(data),data,mode:src.mode}
  })
  const changes=prepared.map(({file,before,after})=>({file,before,after}))
  const approved=hash(JSON.stringify([root,spec.candidate,changes]))
  if(preview)return {candidate:spec.candidate,changes,approved}
  requireOK(approved===spec.approved,'scoped preview changed')
  const applied=[]
  for(const row of prepared){
    const dst=path.join(root,row.file),tmp=dst+'.uw-'+randomUUID()
    const verify=()=>requireOK(inspect(root,row.file)?.sha===row.before,'source conflict: '+row.file)
    verify()
    fs.writeFileSync(tmp,row.data,{flag:'wx',mode:row.mode})
    try{verify();fs.renameSync(tmp,dst)}catch(e){fs.unlinkSync(tmp);throw e}
    requireOK(inspect(root,row.file)?.sha===row.after,'verify edit')
    applied.push(row.file)
  }
  return {candidate:spec.candidate,applied,approved}
}
