#!/usr/bin/env node
// Node 24. No installation or implicit project commands.
import fs from 'node:fs';
import path from 'node:path';
import {createHash, randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';

function requireThat(value, message) {
  if (!value) throw new Error(message);
}
const sha = value => createHash('sha256').update(value).digest('hex');
function safe(root, name, directory=false, optional=false) {
  requireThat(typeof name==='string' && name.length, '缺少相对路径');
  let file=root;
  const parts=name.split('/');
  for (const [i,segment] of parts.entries()) {
    requireThat(segment && !/^[.]{1,2}$|[\\:*?"<>|\x00-\x1f]|[. ]$|^(?:\.env(?:\.|$)|\.git$|node_modules$|\.npmrc$|con$|aux$|nul$|prn$|com\d$|lpt\d$)/i.test(segment),'路径不安全');
    file=path.join(file,segment);
    const stat=fs.lstatSync(file,{throwIfNoEntry:false});
    const last=i===parts.length-1;
    if (!stat && optional && last) return file;
    requireThat(stat && !stat.isSymbolicLink() &&
      ((!last || directory) ? stat.isDirectory() : stat.isFile() && stat.nlink===1),'缺少文件或发现链接 '+name);
  }
  return file;
}
const read=f=>fs.readFileSync(f,'utf8').replace(/^\uFEFF/,'');
function replace(file,text) {
  const tmp=file+'.'+randomUUID();
  fs.writeFileSync(tmp,text,{flag:'wx',mode:0o600});
  fs.renameSync(tmp,file);
}
function parse(argv) {
  const args={};
  for (let i=0;i<argv.length;i++) {
    const flag=argv[i];
    requireThat(!Object.hasOwn(args,flag),'重复参数 '+flag);
    if (['--plan','--finish'].includes(flag)) args[flag]=true;
    else {
      requireThat(['--target','--task','--docs-root','--approved'].includes(flag) &&
        argv[i+1] && !argv[i+1].startsWith('--'),'无效参数 '+flag);
      args[flag]=argv[++i];
    }
  }
  requireThat(args['--target'] && /^[\p{L}\p{N}][\p{L}\p{N}._-]*$/u.test(args['--task'] || ''),'需要 --target 和安全的 --task');
  requireThat(!(args['--plan'] && args['--finish']),'--plan 与 --finish 互斥');
  return args;
}
function validate(c) {
  const lists=['sourceRoots','parityScope','mockChecks','flows','visualChecks'];
  const commands=['buildCommand','typecheckCommand','e2eCommand'];
  const allowed=['profile','candidate','bannedPackages','forbiddenText',...lists,...commands];
  requireThat(c && Object.keys(c).every(k=>allowed.includes(k)),'未知配置字段');
  requireThat(['web','vue2-to-vue3'].includes(c.profile) && typeof c.candidate==='string' && c.candidate.trim(),'缺少 profile 或 candidate');
  for (const key of [...lists,'bannedPackages','forbiddenText']) {
    const a=c[key] ?? (lists.includes(key)?null:[]);
    requireThat(Array.isArray(a) && (!lists.includes(key) || a.length) &&
      new Set(a).size===a.length && a.every(x=>typeof x==='string' && x.trim() && x===x.trim() && !/[|\r\n]/.test(x)),key+' 必须是有效且无重复的清单');
  }
  for (const f of c.parityScope) requireThat(!/(^|\/)\.{1,2}(\/|$)|^\/|\\|:|\/\/|\/$/.test(f),'旧文件路径不合法');
  for (const key of commands) {
    const a=c[key];
    requireThat(Array.isArray(a) && a.every(s=>typeof s==='string' && s.length && !/[\0\r\n]/.test(s)) &&
      ((a[0]==='node' && a.length>=2 && !a[1].startsWith('-') && /\.(?:[cm]?js)$/.test(a[1])) ||
       (['npm','pnpm','yarn'].includes(a[0]) && a.length===3 && a[1]==='run' && /^[a-z0-9][\w:.-]*$/i.test(a[2]))),
       key+' 需要明确的 node 脚本或包管理器 run 命令');
  }
}
function command(target,args) {
  const [tool,...parts]=args;
  if (tool==='node') return [process.execPath,safe(target,parts[0]),...parts.slice(1)];
  const pkg=JSON.parse(read(safe(target,'package.json')));
  requireThat(Object.hasOwn(pkg.scripts || {},parts[1]) && pkg.scripts[parts[1]].trim(),'找不到脚本 '+parts[1]);
  if (process.platform!=='win32') return args;
  const locations={npm:['npm/bin/npm-cli.js'],pnpm:['pnpm/bin/pnpm.cjs','corepack/dist/pnpm.js'],yarn:['yarn/bin/yarn.js','corepack/dist/yarn.js']};
  const cli=locations[tool].map(f=>path.join(path.dirname(process.execPath),'node_modules',f)).find(f=>fs.existsSync(f));
  requireThat(cli,'未定位包管理器，请用已审的 Node 脚本');
  return [process.execPath,cli,...parts];
}
function scan(root,c) {
  const rules=c.profile==='vue2-to-vue3' ? [
    ['旧版 Vue API',/\$(?:set|delete|on|off)\b|Vue\.(?:filter|use)\s*\(|new Vue\s*\(|\bfilters\s*:/],
    ['旧版生命周期或插槽',/\b(?:beforeDestroy|destroyed|slot-scope)\b/]
  ] : [];
  for (const pkg of c.bannedPackages ?? []) {
    const key=pkg.replace(/[.*+?^$(){}|[\]\\]/g,'\\$&');
    rules.push([pkg,new RegExp('(?:from\\s*|import\\s*\\(?\\s*|require\\s*\\(\\s*)[\\x22\\x27]'+key+'(?:/|[\\x22\\x27])')]);
  }
  const files=new Map(),problems=[];
  function walk(dir) {
    for (const ent of fs.readdirSync(safe(root,dir,true),{withFileTypes:true})) {
      if (['node_modules','dist','.git','coverage','.next','.nuxt','.output'].includes(ent.name)) continue;
      const name=dir+'/'+ent.name;
      requireThat(!ent.isSymbolicLink(),'源码链接需单独核实 '+name);
      if (ent.isDirectory()) walk(name);
      else if (/\.(?:vue|[cm]?[jt]sx?|svelte|html|css|less|scss|sass|json)$/i.test(name) && !/^\.env(?:\.|$)/i.test(ent.name)) {
        const text=read(safe(root,name));
        files.set(name,sha(text));
        for (const [rule,re] of rules) if (re.test(text)) problems.push({name,rule});
        for (const literal of c.forbiddenText ?? []) if (text.includes(literal)) problems.push({name,rule:'禁用文本'});
      }
    }
  }
  for (const dir of c.sourceRoots) {
    const n=files.size;
    walk(dir);
    requireThat(files.size>n,'空或重复源码范围 '+dir);
  }
  return {count:files.size,digest:sha(JSON.stringify([...files].sort())),problems:problems.slice(0,50)};
}
function evidence(docs,c) {
  const tables=[['03_MOCK_PLAN.md',c.mockChecks],['06_FLOW_PARITY.md',c.flows],
    ['07_PARITY_LEDGER.md',c.parityScope],['08_VISUAL.md',c.visualChecks]];
  for (const [name,required] of tables) {
    const seen=new Set();
    const lines=read(safe(docs,name)).split(/\r?\n/).map(l=>l.trim()).filter(l=>l.startsWith('|'));
    const header=name.startsWith('07')?'旧文件':'ID';
    const cells=line=>line.slice(1,-1).split('|').map(x=>x.trim());
    requireThat(lines.length>=3 && cells(lines[0]).join('|')===header+'|状态|证据' &&
      cells(lines[1]).length===3 && cells(lines[1]).every(x=>/^:?-{3,}:?$/.test(x)),name+' 表头无效');
    for (const line of lines.slice(2)) {
      const [id,status,proof,...extra]=cells(line);
      requireThat(line.endsWith('|') && !extra.length && id && !seen.has(id) && status==='PASS' &&
        proof && !/^(?:-|—|todo|pending|n\/a|待补|无)$/i.test(proof),name+' 证据缺失、重复或未通过 '+id);
      seen.add(id);
    }
    requireThat(required.length===seen.size && required.every(x=>seen.has(x)),name+' 覆盖范围不一致');
  }
}
function main() {
  const args=parse(process.argv.slice(2));
  const target=fs.realpathSync(args['--target']);
  const task=safe(fs.realpathSync(args['--docs-root'] || '.'),'migration/'+args['--task'],true);
  const config=()=>read(safe(task,'scan-gate.config.json'));
  const raw=config(), c=JSON.parse(raw);
  validate(c);
  const jobs=['buildCommand','typecheckCommand','e2eCommand'].map(k=>[k,command(target,c[k])]);
  function fingerprint() {
    const scripts=jobs.map(([,a])=>a[0]===process.execPath && a[1].startsWith(target+path.sep) ? sha(read(safe(target,path.relative(target,a[1]).split(path.sep).join('/')))) : null);
    const pkg=jobs.some(([k])=>c[k][0]!=='node')?sha(read(safe(target,'package.json'))):null;
    return sha(JSON.stringify([target,task,config(),scripts,pkg]));
  }
  const source=scan(target,c);
  const approved=sha(fingerprint()+source.digest);
  if (args['--plan']) {
    console.log(JSON.stringify({target,task,approved,config:c,source},null,2));
    return;
  }
  requireThat(args['--approved']===approved,'需使用外部保存的已审计划摘要，配置或命令变化须重新核实');
  const docs=safe(task,'docs',true);
  const report=safe(docs,'scan-report.json',false,true);
  const state=safe(docs,'00_MIGRATION_STATE.md');
  const current=read(state);
  requireThat(/^状态: IN_PROGRESS\r?$/m.test(current) && current.match(/^状态:/gm)?.length===1,'状态应为 IN_PROGRESS，先核对任务与候选');
  const finish=!!args['--finish'];
  const row={time:new Date().toISOString(),candidate:c.candidate,approved,finish,checks:[],pass:false};
  try {
    row.scan=source;
    requireThat(!row.scan.problems.length,'源码含禁用规则');
    for (const [id,[bin,...argv]] of jobs) {
      if (id==='e2eCommand' && !finish) break;
      requireThat(sha(fingerprint()+source.digest)===approved,'计划已改变');
      const r=spawnSync(bin,argv,{cwd:target,encoding:'utf8',timeout:600000,windowsHide:true,maxBuffer:8*1024*1024});
      const out=(r.stdout || '')+'\n'+(r.stderr || '');
      const data=out.replace(/\x1B\[[0-9;]*m/g,'');
      row.checks.push({id,exit:r.status});
      requireThat(r.status===0 && !r.error,id+' 未成功');
      if (id==='e2eCommand') {
        requireThat(/\b[1-9]\d* passed\b|^(?:#|ℹ) pass [1-9]\d*\b/m.test(data) &&
          !/no tests?|no matching|[1-9]\d* (?:failed|skipped|pending|flaky)|^(?:#|ℹ) (?:fail|skipped|todo) [1-9]/im.test(data),'E2E 缺少通过计数、存在失败或跳过');
      }
    }
    if (finish) evidence(docs,c);
    requireThat(sha(fingerprint()+source.digest)===approved && scan(target,c).digest===source.digest,'执行期间源码或配置发生变化');
    row.pass=true;
  } catch (e) {
    row.error=e.message;
  }
  requireThat(safe(task,'docs',true)===docs,'证据目录变化');
  const history=fs.existsSync(report)?JSON.parse(read(safe(docs,'scan-report.json'))).history:[];
  requireThat(Array.isArray(history),'报告损坏，请保留原件并核对');
  replace(report,JSON.stringify({history:[...history.slice(-49),row]},null,2)+'\n');
  if (!row.pass) { console.error(row.error); process.exitCode=1; return; }
  if (finish) {
    requireThat(read(safe(docs,'00_MIGRATION_STATE.md'))===current,'状态发生变化');
    replace(state,current.replace(/^状态: IN_PROGRESS/m,'状态: FINISHED')+'\n门禁 '+approved+' 源码 '+row.scan.digest+'\n');
  }
  console.log(finish?'FINISHED，待人工验收':'扫描通过，尚未完成验收');
}
try { main(); } catch (err) { console.error(err.message); process.exitCode=2; }
