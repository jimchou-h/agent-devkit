import fs from 'node:fs'
import path from 'node:path'
import {preflight} from './guard.mjs'

export const nonempty = s=>typeof s==='string' && !!s.trim()
export function requireOK(ok,message){ if(!ok) throw Error(message) }
export function keys(value,names){
  requireOK(value && typeof value==='object' && !Array.isArray(value) &&
    Object.keys(value).every(k=>names.split(' ').includes(k)),'unknown field or invalid object')
}
export function list(a){
  requireOK(Array.isArray(a)&&a.every(nonempty)&&new Set(a).size===a.length,'invalid or duplicate entries')
  return a
}
export function inside(root,name){
  let file=root
  requireOK(nonempty(name),'invalid path')
  for(const part of name.split('/')){
    requireOK(part && !/[\\:*?"<>|~\x00-\x1f]|[. ]$|^ |^(?:\.env.*|\.git|\.npmrc|\.ssh|\.aws|\.netrc|\.docker|\.codebuddy|\.codex|\.uw-dispatch|credentials.*|secrets?|.*\.(?:key|pem|pfx|p12)|con|prn|aux|nul|com\d|lpt\d)$/i.test(part),'unsafe input path')
    file=path.join(file,part)
    const stat=fs.lstatSync(file)
    requireOK(stat.isDirectory() || stat.isFile() && stat.nlink===1,'unsupported link or file')
  }
  return file
}
function tool(name){
  requireOK(/^[a-zA-Z0-9][\w.-]*$/.test(name),'invalid tool')
  if(name==='node')return process.execPath
  for(const dir of (process.env.PATH||'').split(path.delimiter).filter(path.isAbsolute)){
    for(const suffix of process.platform==='win32'?['.exe','.cmd','.bat','']:['']){
      const file=path.join(dir,name+suffix)
      try{
        fs.accessSync(file,fs.constants.X_OK)
        if(fs.statSync(file).isFile())return fs.realpathSync(file)
      }catch{}
    }
  }
}
// Never run a project binary to learn its version or contact an endpoint.
export function environment(cwd,needs={},commands=[]){
  keys(needs,'tools paths writable capabilities nodeMajor')
  preflight(cwd)
  const gaps=[],tools={}
  const automatic=commands.map(cmd=>cmd.split(' ')[0])
  for(const name of new Set([...list(needs.tools??[]),...automatic])){
    const binary=tool(name)
    if(!binary)gaps.push('tool '+name)
    else tools[name]=binary
  }
  if(needs.nodeMajor!==undefined && needs.nodeMajor!==Number(process.versions.node.split('.')[0]))gaps.push('node version')
  for(const group of ['paths','writable']){
    for(const name of list(needs[group]??[])){
      try{
        const file=name==='.'?cwd:inside(cwd,name)
        fs.accessSync(file,group==='paths'?fs.constants.R_OK:fs.constants.W_OK)
      }catch{gaps.push(group+' '+name)}
    }
  }
  // A time-limited attestation from the authorized host/CI, never a network probe.
  requireOK(Array.isArray(needs.capabilities??[]),'invalid capability list')
  for(const item of needs.capabilities??[]){
    keys(item,'name verified evidence expires')
    requireOK(nonempty(item.name),'missing capability name')
    if(item.verified!==true || !nonempty(item.evidence) || !(Date.parse(item.expires)>Date.now()))
      gaps.push('unverified '+item.name)
  }
  return {state:gaps.length?'attention':'ready',gaps,tools,node:process.version}
}
export function ensure(cwd,needs,commands){
  const result=environment(cwd,needs,commands)
  requireOK(!result.gaps.length,'environment: '+result.gaps.join(', '))
  return result
}
export function probe(spec){
  keys(spec,'cwd needs')
  requireOK(path.isAbsolute(spec.cwd),'absolute cwd required')
  return environment(fs.realpathSync(spec.cwd),spec.needs)
}
