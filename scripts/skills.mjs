import { readFileSync, readdirSync, existsSync, mkdirSync, lstatSync, writeFileSync, statSync, copyFileSync, constants } from 'node:fs';
import { homedir } from 'node:os';
import { resolve, join, dirname, sep, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';

const root = fileURLToPath(new URL('../', import.meta.url));
const config = JSON.parse(readFileSync(join(root, 'skills.json'), 'utf8'));
const args = process.argv.slice(2);
const action = args.shift() || '--doctor';
if (!['--doctor','--install','--list','--export'].includes(action)) throw Error('未知操作 '+action);
const output = action === '--export' ? args.shift() : null;
if (action === '--export' && (!output || !args.length)) throw Error('用法 npm run export:skills -- <新目录> <技能名...>');
const requested = new Set(args);
const selected = [];
for (const item of readdirSync(join(root,'skills'),{withFileTypes:true})) {
  if (item.isDirectory() && !Object.hasOwn(config.skills,item.name)) throw Error('未登记的技能 '+item.name);
}
const paths = { agents: join(homedir(), '.agents/skills'), codex: join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'skills') };
const configured = process.env[config.tools['skill-eval']];
const evaluator = resolve(configured || join(root,'../skill-eval'));
function isEvaluator(dir) {
  try {
    return statSync(join(dir,'cli.cjs')).isFile() &&
      lstatSync(join(dir,'skills/skill-eval')).isDirectory() &&
      lstatSync(join(dir,'skills/skill-eval/SKILL.md')).isFile() &&
      JSON.parse(readFileSync(join(dir,'package.json'),'utf8')).name === 'skill-eval';
  } catch { return false; }
}
const available = isEvaluator(evaluator);
if (available) console.log('已定位评测工具',evaluator);
else console.warn(configured ? 'SKILL_EVAL_HOME 无效，请核对包名、cli.cjs 和技能入口' : '评测工具未定位，请设置 SKILL_EVAL_HOME');

function installedEntry(text) {
  const relative = '评测仓库相对本文件所在目录为 `../..`。';
  if (!text.includes(relative)) throw Error('评测入口缺少仓库标记');
  const marker = '评测仓库根目录为 ' + JSON.stringify(evaluator.replaceAll('\\','/')) + '。';
  return text.replace(relative, () => marker);
}
const missing = [];
const locations = name => Object.values(paths).map(base => join(base,name)).filter(p => lstatSync(p,{throwIfNoEntry:false}));
function hash(dir, entry) {
  if (!lstatSync(dir).isDirectory()) throw Error('拒绝链接 '+dir);
  const h = createHash('sha256');
  for (const file of readdirSync(dir,{recursive:true}).sort()) {
    const path = join(dir,file);
    const stat = lstatSync(path);
    if (stat.isDirectory()) continue;
    if (!stat.isFile()) throw Error('Unexpected link or special file: ' + path);
    const raw = file === 'SKILL.md' && entry !== undefined ? Buffer.from(entry) : readFileSync(path);
    const content = /\.(?:md|json|txt|m?js|cjs|ts|css|less)$/i.test(file) ? raw.toString('utf8').replaceAll('\r\n','\n') : raw;
    h.update(file).update('\0').update(content).update('\0');
  }
  return h.digest('hex');
}
const sources = Object.entries(config.skills).map(([name,target])=>[name,target,join(root,'skills',name)]);
if (available && !output) sources.push(['skill-eval','codex',join(evaluator,'skills/skill-eval')]);
for (const key of requested) {
  if (!sources.some(([name])=>name===key)) throw Error('未知或不可用的技能 '+key);
}
if (action==='--list') console.log('名称 | 安装位置 | 来源 | 题数 | 本机状态');
for (const [name, target, src] of sources) {
  if (requested.size && !requested.has(name)) continue;
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name) || !Object.hasOwn(paths,target)) throw Error(name);
  if (!lstatSync(src).isDirectory()) throw Error('Unexpected skill directory: '+name);
  const entries = readdirSync(src,{recursive:true});
  for (const f of entries) {
    const info=lstatSync(join(src,f));
    if (!(info.isFile() || info.isDirectory()) ||
      /(^|[\\/])(\.env(?:\..*)?|\.npmrc|\.git|\.memory|node_modules|runs|.*\.(pem|key|pfx|p12))($|[\\/])/i.test(f))
      throw Error('禁止分发私有文件、链接或依赖目录 '+f);
  }
  const questions=join(src,'test-prompts.json');
  let count=0;
  if (existsSync(questions)) {
    const rows=JSON.parse(readFileSync(questions,'utf8').replace(/^\uFEFF/,''));
    if (!Array.isArray(rows) || !rows.length || rows.some(x=>!x || !String(x.id??'').trim() ||
      typeof x.prompt!=='string' || !x.prompt.trim() || typeof x.expected!=='string' || !x.expected.trim()) ||
      new Set(rows.map(x=>String(x.id))).size!==rows.length) throw Error(name+' 题库缺字段或题号重复');
    count=rows.length;
  }
  const text = readFileSync(join(src,'SKILL.md'),'utf8');
  if (!text.split(/\r?\n/).includes('name: '+name)) throw Error('Unexpected skill name: '+name);
  for (const file of readdirSync(src,{recursive:true}).filter(f=>f.endsWith('.md'))) {
    const path = join(src,file);
    for (const [,link] of readFileSync(path,'utf8').matchAll(/\]\(([^)#\s]+)/g)) {
      if (!/^https?:/.test(link) && !existsSync(resolve(dirname(path),link))) throw Error(file+' -> '+link);
    }
  }
  const entry = name === 'skill-eval' ? installedEntry(text) : undefined;
  const current = hash(src,entry);
  const found = locations(name);
  if (output) {
    selected.push([src,join(resolve(output),name),undefined]);
    continue;
  }
  if (action==='--list') {
    const state=!found.length?'未安装':found.length>1?'多份安装':hash(found[0])===current?'一致':'有差异';
    console.log([name,target,entry===undefined?'内置':'外部',count,state].join(' | '));
    continue;
  }
  if (!found.length) {
    missing.push([src,join(paths[target],name),entry]);
    console.log('待安装',name);
  } else {
    if (found.length > 1) console.warn('发现同名副本',name);
    for (const path of found) console.log(hash(path) === current ? '一致' : '有差异',path);
  }
}
if (action==='--doctor') for (const name of config.optional) {
  if (!locations(name).some(p=>existsSync(join(p,'SKILL.md')))) console.warn('按需补充',name);
}
const command = process.platform === 'win32' ? 'where.exe' : 'which';
if (action==='--doctor' && spawnSync(command,['openspec']).status !== 0) console.warn('规格工具未定位，请检查 PATH');
if (output) {
  const dest=resolve(output);
  const skillsDir=join(root,'skills');
  if (dest===skillsDir || dest.startsWith(skillsDir+sep)) throw Error('请在 skills 目录外导出');
  mkdirSync(dirname(dest),{recursive:true});
  mkdirSync(dest);
  copyFileSync(join(root,'LICENSE'),join(dest,'LICENSE'),constants.COPYFILE_EXCL);
}
if (action==='--install' || output) {
  // 已有副本可能含尚未同步的个人修改，只安装缺失项。
  for (const [from,to,entry] of (output ? selected : missing)) {
    mkdirSync(dirname(to),{recursive:true});
    mkdirSync(to);
    for (const file of readdirSync(from,{recursive:true})) {
      const source = join(from,file);
      const target = join(to,file);
      const stat = lstatSync(source);
      if (stat.isDirectory()) continue;
      if (!stat.isFile()) throw Error('Unexpected link or special file: ' + source);
      mkdirSync(dirname(target),{recursive:true});
      if (file === 'SKILL.md' && entry !== undefined) writeFileSync(target,entry,{flag:'wx'});
      else copyFileSync(source,target,constants.COPYFILE_EXCL);
    }
    if (hash(to) !== hash(from,entry)) throw Error('安装校验失败 ' + to);
    console.log(output?'已导出':'已安装',to);
  }
}
if (output) {
  const skills=selected.map(([,to])=>{
    const name=basename(to);
    const files=Object.fromEntries(readdirSync(to,{recursive:true}).sort()
      .filter(f=>lstatSync(join(to,f)).isFile())
      .map(f=>[f.split(sep).join('/'),createHash('sha256').update(readFileSync(join(to,f))).digest('hex')]));
    return {name,target:config.skills[name],files};
  });
  writeFileSync(join(output,'manifest.json'),JSON.stringify({algorithm:'sha256',skills},null,2)+'\n',{flag:'wx'});
}
