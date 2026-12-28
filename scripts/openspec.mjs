import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Windows 上的 npm 入口是 .cmd。所有 CLI 参数都是固定值，路径由 cwd 传入。
const win = process.platform === 'win32'
function cli(args, cwd, env) {
  return spawnSync(win ? 'cmd.exe' : 'openspec', win ? ['/d','/c','openspec',...args] : args,
    {cwd, env, encoding:'utf8', timeout:30000, windowsHide:true})
}

function checkVersion(version, setup, cwd, env) {
  const probe = spawnSync(win ? 'where.exe' : 'which', ['openspec'], {cwd,env})
  if (probe.status !== 0 && probe.status !== 1) throw Error('无法检查 PATH，已跳过 CLI 安装')
  if (probe.status === 1) {
    if (!setup) throw Error('PATH 未找到 openspec，可运行 npm run setup')
    const npm = process.env.npm_execpath
    if (!npm) throw Error('缺少 npm 入口，请用 npm run setup')
    const pkg = '@fission-ai/openspec@' + version
    console.log('安装全局 CLI',pkg)
    const result = spawnSync(process.execPath,[npm,'install','--global','--no-audit','--no-fund',pkg],
      {stdio:'inherit', timeout:180000, windowsHide:true})
    if (result.status !== 0) throw Error('全局安装失败，请检查 npm 网络或安装目录权限')
  }
  const result = cli(['--version'],cwd,env)
  if (result.status !== 0) throw Error('无法执行 openspec --version，请检查 PATH')
  const actual = result.stdout.trim()
  if (actual !== version) throw Error('当前版本 '+actual+'，要求 '+version+'，保留已有 CLI')
  console.log('OpenSpec CLI '+version)
}

export function openSpecSources({version,workflows}, setup) {
  // 隔离配置、工具目录与项目登记，只取官方生成的 Skill，统一交给原安装器比对。
  const dir = mkdtempSync(join(tmpdir(),'agent-devkit-'))
  process.once('exit',()=>rmSync(dir,{recursive:true,force:true}))
  const cwd = join(dir,'work')
  mkdirSync(cwd)
  const env = {...process.env, HOME:dir, USERPROFILE:dir, CODEX_HOME:join(dir,'.codex'),
    APPDATA:dir, LOCALAPPDATA:dir, XDG_CONFIG_HOME:dir, XDG_DATA_HOME:dir,
    OPENSPEC_TELEMETRY:'0', CI:'true'}
  checkVersion(version, setup, cwd, env)
  mkdirSync(join(dir,'openspec'),{recursive:true})
  writeFileSync(join(dir,'openspec/config.json'), JSON.stringify({profile:'custom',workflows,delivery:'skills'}))
  const result = cli(['init','.','--scope','project','--tools','agents','--profile','custom','--no-animation'],cwd,env)
  if (result.status !== 0) throw Error('生成失败 '+(result.error?.message || result.stderr.trim()))
  const base = join(cwd,'.agents/skills')
  const names = readdirSync(base).filter(n=>n==='openspec' || n.startsWith('openspec-'))
  if (names.length !== workflows.length+1 || !names.includes('openspec-verify-change'))
    throw Error('生成的入口或工作流不完整，请核对 skills.json 和 CLI 版本')
  return names.map(name=>[name,'agents',join(base,name),'OpenSpec'])
}
