import {
  readFileSync, readdirSync, existsSync, mkdirSync, lstatSync, writeFileSync, statSync,
  copyFileSync, constants, mkdtempSync, renameSync, rmSync, realpathSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { resolve, join, dirname, sep, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { openSpecSources } from './openspec.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const config = JSON.parse(readFileSync(join(root, 'skills.json'), 'utf8'));
const args = process.argv.slice(2);
const action = args.shift() || '--doctor';
if (!['--doctor','--install','--list','--export','--setup'].includes(action)) throw Error('未知操作 '+action);
const output = action === '--export' ? args.shift() : null;
if (action === '--export' && (!output || !args.length)) throw Error('用法 npm run export:skills -- <新目录> <技能名...>');
const setup = action==='--setup';
if (setup && args.length) throw Error('按名称安装请用 npm run install:skills -- <技能名>');
const requested = new Set(args);
for (const name of requested) {
  if (Object.hasOwn(config.dependencies,name)) for (const dep of config.dependencies[name]) requested.add(dep);
}
const selected = [];
const sources = [];
for (const dir of ['skills','vendor']) {
  for (const item of readdirSync(join(root,dir),{withFileTypes:true})) {
    if (item.isDirectory() && !Object.hasOwn(config[dir],item.name)) throw Error('未登记的技能 '+item.name);
  }
  for (const [name,target] of Object.entries(config[dir])) {
    if (dir==='vendor' && Object.hasOwn(config.skills,name)) throw Error('技能重名 '+name);
    sources.push([name,target,join(root,dir,name),dir==='vendor'?'第三方':'内置']);
  }
}
for (const [name,deps] of Object.entries(config.dependencies)) {
  for (const id of [name,...deps]) {
    if (!sources.some(([key])=>key===id)) throw Error('未登记的依赖 '+id);
  }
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
function copySkill(from,to,entry) {
  for (const file of readdirSync(from,{recursive:true})) {
    const source=join(from,file);
    const target=join(to,file);
    const stat=lstatSync(source);
    if (stat.isDirectory()) continue;
    if (!stat.isFile()) throw Error('Unexpected link or special file: ' + source);
    mkdirSync(dirname(target),{recursive:true});
    if (file==='SKILL.md' && entry!==undefined) writeFileSync(target,entry,{flag:'wx'});
    else copyFileSync(source,target,constants.COPYFILE_EXCL);
  }
  if (hash(to)!==hash(from,entry)) throw Error('复制校验失败 '+from);
}
if (available && !output) sources.push(['skill-eval','codex',join(evaluator,'skills/skill-eval'),'外部']);
if (setup || action==='--doctor' || (action==='--list' && (!requested.size || args.some(n=>n.startsWith('openspec'))))) {
  try {
    sources.push(...openSpecSources(config.tools.openspec,setup));
  } catch (error) {
    console.warn('OpenSpec 未就绪',error.message);
    if (setup) process.exitCode=1;
  }
}
for (const key of requested) {
  if (!sources.some(([name])=>name===key)) throw Error('未知或不可用的技能 '+key);
}
if (action==='--list') console.log('名称 | 安装位置 | 来源 | 题数 | 本机状态');
for (const [name, target, src, origin] of sources) {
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
    // 围栏里的 Markdown 示例可能指向示例项目，正文链接仍需逐条核对。
    const prose = readFileSync(path,'utf8').replace(/^ {0,3}(`{3,}|~{3,})[^\r\n]*\r?\n[\s\S]*?^ {0,3}\1[ \t]*\r?$/gm,'');
    for (const [,link] of prose.matchAll(/\]\(([^)#\s]+)/g)) {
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
    console.log([name,target,origin,count,state].join(' | '));
    continue;
  }
  if (!found.length) {
    missing.push([src,join(paths[target],name),entry]);
    if (origin==='OpenSpec' && action==='--doctor') console.log('按需补充',name,'(npm run setup)');
    else console.log('待安装',name);
  } else {
    if (found.length > 1) console.warn('发现同名副本',name);
    for (const path of found) console.log(hash(path) === current ? '一致' : '有差异',path);
  }
}
if (setup || action==='--doctor') for (const name of config.optional) {
  if (!locations(name).some(p=>existsSync(join(p,'SKILL.md')))) console.warn('按需补充',name);
}
if (output) {
  const dest=resolve(output);
  for (const dir of ['skills','vendor']) {
    const source=join(root,dir);
    if (dest===source || dest.startsWith(source+sep)) throw Error('请在 '+dir+' 目录外导出');
  }
  mkdirSync(dirname(dest),{recursive:true});
  mkdirSync(dest);
  copyFileSync(join(root,'LICENSE'),join(dest,'LICENSE'),constants.COPYFILE_EXCL);
  if ([...requested].some(name=>Object.hasOwn(config.vendor,name)))
    copyFileSync(join(root,'vendor/LICENSE.mattpocock'),join(dest,'LICENSE.mattpocock'),constants.COPYFILE_EXCL);
}
if (setup || action==='--install' || output) {
  // 已有副本可能含尚未同步的个人修改，只安装缺失项。
  for (const [from,to,entry] of (output ? selected : missing)) {
    mkdirSync(dirname(to),{recursive:true});
    if (output) {
      mkdirSync(to);
      copySkill(from,to,entry);
    } else {
      // 先在技能扫描目录之外复制，校验完成后发布整个目录。
      const parent=realpathSync(dirname(to));
      const target=join(parent,basename(to));
      const staged=mkdtempSync(join(dirname(parent),'.agent-devkit-install-'));
      try {
        copySkill(from,staged,entry);
        if (lstatSync(target,{throwIfNoEntry:false})) throw Error('安装期间出现同名副本，已保留 '+to);
        renameSync(staged,target);
      } catch (error) {
        rmSync(staged,{recursive:true,force:true});
        throw error;
      }
    }
    console.log(output?'已导出':'已安装',to);
  }
}
if (output) {
  const skills=selected.map(([,to])=>{
    const name=basename(to);
    const files=Object.fromEntries(readdirSync(to,{recursive:true}).sort()
      .filter(f=>lstatSync(join(to,f)).isFile())
      .map(f=>[f.split(sep).join('/'),createHash('sha256').update(readFileSync(join(to,f))).digest('hex')]));
    return {name,target:config.skills[name] ?? config.vendor[name],files};
  });
  writeFileSync(join(output,'manifest.json'),JSON.stringify({algorithm:'sha256',skills},null,2)+'\n',{flag:'wx'});
}
