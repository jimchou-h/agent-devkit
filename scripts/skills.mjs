import { readFileSync, readdirSync, existsSync, mkdirSync, lstatSync, writeFileSync, statSync, copyFileSync, constants } from 'node:fs';
import { homedir } from 'node:os';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';

const root = fileURLToPath(new URL('../', import.meta.url));
const config = JSON.parse(readFileSync(join(root, 'skills.json'), 'utf8'));
const args = process.argv.slice(2);
if (args.length && (args.length !== 1 || args[0] !== '--install')) throw Error('Use --install or no arguments');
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
  const h = createHash('sha256');
  for (const file of readdirSync(dir,{recursive:true}).sort()) {
    const path = join(dir,file);
    const stat = lstatSync(path);
    if (stat.isDirectory()) continue;
    if (!stat.isFile()) throw Error('Unexpected link or special file: ' + path);
    const content = file === 'SKILL.md' && entry !== undefined ? entry : readFileSync(path,'utf8');
    h.update(file).update('\0').update(content.replaceAll('\r\n','\n')).update('\0');
  }
  return h.digest('hex');
}
const sources = Object.entries(config.skills).map(([name,target])=>[name,target,join(root,'skills',name)]);
if (available) sources.push(['skill-eval','codex',join(evaluator,'skills/skill-eval')]);
for (const [name, target, src] of sources) {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name) || !Object.hasOwn(paths,target)) throw Error(name);
  if (!lstatSync(src).isDirectory()) throw Error('Unexpected skill directory: '+name);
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
  if (!found.length) {
    missing.push([src,join(paths[target],name),entry]);
    console.log('待安装',name);
  } else {
    if (found.length > 1) console.warn('发现同名副本',name);
    for (const path of found) console.log(hash(path) === current ? '一致' : '有差异',path);
  }
}
for (const name of config.optional) {
  if (!locations(name).some(p=>existsSync(join(p,'SKILL.md')))) console.warn('按需补充',name);
}
const command = process.platform === 'win32' ? 'where.exe' : 'which';
if (spawnSync(command,['openspec']).status !== 0) console.warn('规格工具未定位，请检查 PATH');
if (args.includes('--install')) {
  // 已有副本可能含尚未同步的个人修改，只安装缺失项。
  for (const [from,to,entry] of missing) {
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
    console.log('已安装',to);
  }
}
