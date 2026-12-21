// Node 18.18+，不依赖全局命令、联网下载或当前仓库的脚本别名。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { parseArgs } from 'node:util';

const root = process.cwd();
const read = file => fs.readFileSync(file, 'utf8');
const digest = value => createHash('sha256').update(value).digest('hex');
const print = data => console.log(JSON.stringify(data, null, 2));
const ensure = (ok, message) => { if (!ok) throw new Error(message); };
const count = n => Number.isSafeInteger(n) && n >= 0;

function execute(bin, args) {
  const p = spawnSync(bin, args, { encoding: 'utf8', shell: false, windowsHide: true,
    timeout: 120000, maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  ensure(!p.error && p.status !== null, '命令未完成，请检查运行环境、超时及报告大小');
  return p;
}

function resolveTool(explicit) {
  let source = explicit ? 'explicit' : 'project';
  let dir = explicit ? path.resolve(explicit) : path.join(root, 'node_modules', 'code-lint-fs');
  // 已声明但未安装的项目依赖须显式修复，避免用个人工具掩盖 CI 环境差异。
  if (!explicit && !fs.existsSync(dir)) {
    const manifest = path.join(root,'package.json');
    const project = fs.existsSync(manifest) ? JSON.parse(read(manifest).replace(/^\uFEFF/,'')) : {};
    ensure(!['devDependencies','dependencies','optionalDependencies','peerDependencies'].some(k =>
      Object.hasOwn(project[k] || {},'code-lint-fs')), '项目声明的 code-lint-fs 未安装，请检查工作区依赖或用 --tool 指定提升安装位置');
    const home = process.platform === 'win32' ? path.join(os.homedir(),'AppData','Local')
      : process.env.XDG_DATA_HOME || path.join(os.homedir(),'.local','share');
    dir = path.join(home,'project-quality','tools','code-lint-fs-3.0.0','node_modules','code-lint-fs');
    source = 'user';
  }
  ensure(fs.existsSync(path.join(dir, 'package.json')), '未找到本地 code-lint-fs。可用 --tool 指定受信包目录');
  const pkg = JSON.parse(read(path.join(dir, 'package.json')));
  ensure(pkg.name === 'code-lint-fs' && typeof pkg.version === 'string', '工具包身份不符');
  if (source === 'user') ensure(pkg.version === '3.0.0', '个人工具目录的版本与锁定版本不一致');
  const entry = path.resolve(dir, typeof pkg.bin === 'string' ? pkg.bin : pkg.bin?.['code-lint-fs'] || '');
  ensure(entry.startsWith(dir + path.sep) && fs.existsSync(entry) && fs.statSync(entry).isFile(), '缺少已构建的 CLI');
  const run = args => execute(process.execPath, [entry, ...args]);
  const help = run(['scan', '--help']);
  ensure(!help.status, 'CLI 无法启动，请核对构建、依赖和 Node 版本');
  ensure(help.stdout.includes('--json'), '此 CLI 缺少 scan --json，已停在能力检查');
  return { run, tool: { source, version: pkg.version,
    ...(source === 'user' ? {lockHash:digest(read(path.join(dir,'../../package-lock.json')))} : {}),
    entryHash: digest(read(entry)).slice(0, 16) } };
}

// CLI 可能与本地源码同版本但不同构建。核对实际协议，不能只看版本或进程返回值。
const engines = ['eslint','stylelint','markdownlint'];
function context() {
  // 同机同目录对照。工具链或接入配置变化时重新建立基线。
  const files = fs.readdirSync(root,{withFileTypes:true}).filter(f=>f.isFile() &&
    /^(?:package\.json|pnpm-lock\.yaml|package-lock\.json|yarn\.lock|bun\.lockb?|(?:eslint|stylelint|markdownlint)\.config\..+|\.(?:eslint|stylelint|markdownlint).*)$/i.test(f.name))
    .map(f=>f.name).sort();
  return digest(JSON.stringify([root,process.version,...files.map(f=>[f,digest(fs.readFileSync(f))])]));
}

function verify(r, code) {
  ensure(r?.schemaVersion === 1 && r.exitCode === code &&
    [0,1,2].includes(code) && ['passed','failed','error'][code] === r.status &&
    Array.isArray(r.results) && Array.isArray(r.runErrors) &&
    count(r.errorCount) && count(r.warningCount), '报告版本、字段或进程退出码不匹配');
  let checked = 0;
  for (const name of engines) {
    const e = r.engines?.[name];
    ensure(e && count(e.checkedFiles) &&
      ['completed','disabled','empty','error','skipped'].includes(e.state), '缺少有效引擎状态 ' + name);
    if (code !== 2) ensure(e.checkedFiles ? e.state === 'completed' : ['empty','disabled'].includes(e.state),
      '检查数量与引擎状态不一致');
    checked += e.checkedFiles;
  }
  ensure(code === 2 ? r.runErrors.length > 0 :
    checked > 0 && !r.runErrors.length && code === Number(r.errorCount > 0), '空扫描或报告判定不一致');
  let errors = 0, warnings = 0;
  for (const item of r.results) {
    ensure(typeof item.filePath === 'string' && item.filePath && Array.isArray(item.messages)
      && count(item.errorCount) && count(item.warningCount), '文件诊断结构无效');
    ensure(item.messages.every(m => typeof m?.errored === 'boolean') &&
      item.messages.filter(m=>m.errored).length === item.errorCount &&
      item.messages.length === item.errorCount + item.warningCount, '诊断条数与严重度不一致');
    errors += item.errorCount;
    warnings += item.warningCount;
  }
  ensure(errors === r.errorCount && warnings === r.warningCount, '文件统计与全局计数不匹配');
}

function changes() {
  function git(args) {
    const p = execute('git', ['--no-optional-locks', ...args]);
    ensure(!p.status, '无法读取 Git 范围，请用 audit 或核对仓库权限');
    return p.stdout.split('\0').filter(Boolean);
  }
  // 合并暂存、工作区及未忽略的新文件，只用于定位。扫描结论始终属于整个包。
  return new Set([...git(['diff','--no-ext-diff','--name-only','--diff-filter=ACMRT','--relative','-z','HEAD','--','.']),
    ...git(['ls-files','-z','--others','--exclude-standard','--','.'])]);
}

function summarize(r, changed) {
  const { results, schemaVersion, status, exitCode, errorCount, warningCount } = r;
  const summary = {schemaVersion,status,exitCode,errorCount,warningCount,
    engines:Object.fromEntries(engines.map(k=>[k,{state:r.engines[k].state,checkedFiles:r.engines[k].checkedFiles}])),
    runErrors:r.runErrors.map(e=>({engine:e?.engine,code:e?.code}))};
  const issues = [];
  for (const f of results) {
    if (changed && !changed.has(f.filePath)) continue;
    for (const m of f.messages) {
      if (issues.length >= 8) break;
      issues.push({ file: f.filePath, line: m.line, column: m.column, rule: m.rule, error: m.errored });
    }
  }
  if (changed) {
    const rows = results.filter(f => changed.has(f.filePath));
    summary.changed = { paths: changed.size, filesWithIssues: rows.length,
      errors: rows.reduce((n,f)=>n+f.errorCount,0), warnings: rows.reduce((n,f)=>n+f.warningCount,0) };
  }
  return { ...summary, samples: issues };
}

function main() {
  const {positionals:[mode, ...files], values} = parseArgs({allowPositionals:true,
    options:{tool:{type:'string'}, save:{type:'string'}, include:{type:'string'}}});
  const include = values.include;
  if (include !== undefined) {
    ensure(['check','audit','baseline'].includes(mode) && include &&
      !path.isAbsolute(include) && !include.startsWith('-') && !include.split(/[\\/]/).includes('..'),
      '--include 仅用于扫描项目内的相对目录');
  }
  if (mode === 'report') {
    ensure([1,2].includes(files.length) && !values.tool && !values.save, 'report 需要一份原始报告或一至两份基线');
    const [report,next] = files.map(f=>JSON.parse(read(f).replace(/^\uFEFF/, '')));
    if (report?.kind === 'project-quality-baseline-v1') {
      for (const item of files.length === 2 ? [report,next] : [report]) {
        ensure(item?.kind === report.kind && item.schemaVersion === 1 && count(item.errorCount) &&
          count(item.warningCount) && [0,1].includes(item.exitCode) && item.tool?.entryHash &&
          typeof item.context === 'string' && item.context.length === 64 &&
          item.exitCode === Number(item.errorCount>0) && item.status === ['passed','failed'][item.exitCode] &&
          engines.every(k=>count(item.engines?.[k]?.checkedFiles) && (item.engines[k].checkedFiles ?
            item.engines[k].state==='completed' : ['disabled','empty'].includes(item.engines[k].state))) &&
          engines.some(k=>item.engines[k].checkedFiles>0) && item.rules && Object.values(item.rules).every(count) &&
          Object.values(item.rules).reduce((a,b)=>a+b,0) === item.errorCount+item.warningCount, '基线格式无效');
      }
      if (!next) { print(report); return 0; }
      const shape = x => JSON.stringify([x.context,x.scope,x.tool,...engines.map(n=>x.engines[n].state)]);
      ensure(shape(report) === shape(next), '项目、配置、工具或引擎状态不同，无法直接对照');
      print({scope:'counts-only', before:report.engines, after:next.engines,
        errorDelta:next.errorCount-report.errorCount,warningDelta:next.warningCount-report.warningCount});
      return 0;
    }
    ensure(files.length === 1, '只有两份基线摘要能做计数对照');
    verify(report, report.exitCode);
    print(summarize(report));
    return report.exitCode;
  }
  ensure(['audit','check','baseline','probe'].includes(mode) && !files.length, '用法：probe | audit | check | baseline --save 文件 | report 文件');
  ensure(mode === 'baseline' ? values.save : values.save === undefined, '仅 baseline 需要 --save');
  const {run, tool} = resolveTool(values.tool);
  if (mode === 'probe') {
    const init = run(['init','--help']);
    print({tool, scanJSON:true, initPreview:!init.status &&
      ['--non-interactive','--preset','--dry-run'].every(flag => init.stdout.includes(flag))});
    return 0;
  }
  const scope = include ? path.relative(root,path.resolve(root,include)).split(path.sep).join('/') : '';
  const changed = mode === 'check' ? new Set([...changes()].filter(f=>!scope || f.startsWith(scope+'/'))) : undefined;
  const p = run(['scan','--json',...(include ? ['--include',include] : [])]);
  let report;
  try { report = JSON.parse(p.stdout); } catch { throw new Error('未收到单个 JSON 报告，请核对 CLI 构建和依赖'); }
  verify(report,p.status);
  const summary = { tool, scope:scope ? 'directory:'+scope : 'package', ...summarize(report,changed) };
  if (mode === 'baseline' && p.status !== 2) {
    // 基线只保存计数、规则分布和工具标识，避免把诊断正文、绝对路径或业务代码带出项目。
    const {samples, ...snapshot} = summary;
    const rules = new Map();
    for (const f of report.results) for (const m of f.messages) {
      const rule = String(m.rule || '(unknown)');
      rules.set(rule,(rules.get(rule) || 0) + 1);
    }
    const data = {kind:'project-quality-baseline-v1', createdAt:new Date().toISOString(),
      ...snapshot, context:context(), rules:Object.fromEntries(rules)};
    fs.writeFileSync(values.save, JSON.stringify(data,null,2)+'\n', {flag:'wx',mode:0o600});
    summary.saved = true;
  }
  print(summary);
  return p.status;
}

try { process.exitCode = main(); }
catch (error) {
  print({status:'error',exitCode:2,reason:error.code || (error instanceof SyntaxError ? 'JSON 无效' : error.message)});
  process.exitCode = 2;
}
