import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'

// Trusted local plan only. Never add Docker to worker Bash permissions.
export function dockerCheck(cwd,cmd,kind,approvals){
  if(!Array.isArray(approvals)||!approvals.includes(cmd)||/[\r\n]/.test(cmd))
    throw Error('exact Docker authorization required')
  const inspect=cmd==='docker ps'
  const compose=/^docker compose -p ([a-z0-9][a-z0-9_-]*) -f (compose(?:[.-][\w-]+)?\.ya?ml) (?:ps|exec -T )/.exec(cmd)
  const target=compose?cmd.slice(compose[0].length):cmd.slice('docker exec '.length)
  const status=inspect||compose&&compose[0]===cmd&&cmd.endsWith(' ps')
  if(status?kind!=='inspect':kind!=='test'||!(compose?compose[0].endsWith(' -T '):cmd.startsWith('docker exec '))||
     !/^[a-zA-Z0-9][\w.-]* (?:pnpm (?:run )?(?:test|vitest)(?::[\w][\w-]*)*|npm test|yarn test|node --test)$/.test(target))
    throw Error('unsupported Docker check')
  if(compose){
    const file=path.join(cwd,compose[2])
    if(!fs.lstatSync(file).isFile()||fs.statSync(file).nlink!==1)throw Error('invalid Compose file')
    return createHash('sha256').update(fs.readFileSync(file)).digest('hex')
  }
  return null
}
export function dockerTool(){
  const file=(process.platform==='win32'?[path.join(process.env.ProgramFiles,'Docker','Docker','resources','bin','docker.exe')]:
    ['/usr/bin/docker','/usr/local/bin/docker','/opt/homebrew/bin/docker']).find(f=>fs.existsSync(f))
  if(!file)throw Error('trusted Docker CLI missing')
  return [file]
}
