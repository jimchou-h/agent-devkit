import fs from 'node:fs'
import path from 'node:path'

export function preflight(cwd) {
  // Look at names only. Never move or rename a user's credentials.
  const inspect = dir => {
    const files = fs.readdirSync(dir,{withFileTypes:true})
    if(files.some(f=>/^\.env(?:$|\.)/i.test(f.name) && !/^\.env\.(example|sample|template)$/i.test(f.name)))
      throw Error('dotenv present: use a clean worktree or isolated copy')
    return files
  }
  for(let d=path.dirname(cwd);;d=path.dirname(d)){
    inspect(d)
    if(path.dirname(d)===d) break
  }
  const walk = d => {
    for(const f of inspect(d)){
      if(['node_modules','.git'].includes(f.name))continue
      if(f.isSymbolicLink()){
        const target=path.relative(cwd,fs.realpathSync(path.join(d,f.name)))
        if(target.startsWith('..')||path.isAbsolute(target))throw Error('external link in workspace')
      }else if(f.isDirectory()) walk(path.join(d,f.name))
    }
  }
  walk(cwd)
}

export function envFor(dir,local=false) {
  const keys=['PATH','SystemRoot','ComSpec','PATHEXT','WINDIR','LANG','LC_ALL','TERM','NUMBER_OF_PROCESSORS','PROCESSOR_ARCHITECTURE','ProgramFiles','ProgramFiles(x86)']
  if(!local) keys.push('USERPROFILE','HOME','APPDATA','LOCALAPPDATA','HOMEDRIVE','HOMEPATH','HTTP_PROXY','HTTPS_PROXY','NO_PROXY')
  const env=Object.fromEntries(keys.filter(k=>process.env[k]).map(k=>[k,process.env[k]]))
  for(const k of ['TMP','TEMP','TMPDIR'])env[k]=dir
  if(local){
    for(const k of ['HOME','USERPROFILE','APPDATA','LOCALAPPDATA','XDG_CONFIG_HOME','XDG_CACHE_HOME','NPM_CONFIG_CACHE'])env[k]=dir
    env.CI='true'
    env.GIT_CONFIG_NOSYSTEM='1'
    env.NPM_CONFIG_USERCONFIG=path.join(dir,'empty.npmrc')
  }
  return env
}

export function redact(s){
  return s.replace(/(?:sk-|ghp_|github_pat_)[\w-]{12,}/gi,'[redacted]')
    .replace(/((?:password|api[_-]?key|secret|token|authorization|cookie)["']?\s*[:=]\s*["']?)(?:bearer\s+)?[^"'\s,;]+/gi,'$1[redacted]')
    .replace(/(https?:\/\/)[^/\s@]+@/gi,'$1[redacted]@')
}

export function checkCommand(c) {
  // Only the pnpm script name may carry colon-separated segments.
  if(typeof c==='string'&&/^pnpm (?:run )?(?:test|lint|typecheck|build|check|vitest)(?::[a-zA-Z0-9_][\w-]*)+(?= |$)/.test(c))
    c=c.replace(/:[\w-]+(?::[\w-]+)*(?= |$)/,'')
  if(typeof c!=='string'||! /^(?:pnpm|npm|yarn|git|node|openspec)(?: [\w./-]+)+$/.test(c) ||
    !/^(?:(?:pnpm|npm|yarn) (?:run )?(?:test|lint|typecheck|build|check|vitest)|git (?:status|diff|ls-files|rev-parse)|node --test|openspec validate)(?: |$)/.test(c) ||
    /(?:\.\.| --(?:exec|config|prefix|cwd|require|import|env|output|ext-diff|textconv)| -[Cre] | \/|\.env)/i.test(c))
    throw Error('unsupported command: use a reviewed local check or CI')
}
