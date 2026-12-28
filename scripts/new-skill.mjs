import {existsSync, mkdirSync, readFileSync, renameSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';

const root=fileURLToPath(new URL('../',import.meta.url));
const [name,target,description,...extra]=process.argv.slice(2);
if (extra.length || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name??'') ||
    /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(name) ||
    !['agents','codex'].includes(target) || !description?.trim() || /[\r\n]/.test(description))
  throw Error('用法 npm run new:skill -- <小写短横线名称> <agents|codex> "<单行用途>"');
const file=join(root,'skills.json'), dir=join(root,'skills',name);
const original=readFileSync(file,'utf8'),config=JSON.parse(original);
if (existsSync(dir) || Object.hasOwn(config.skills,name) || Object.hasOwn(config.vendor,name) ||
    name.startsWith('openspec-') || config.optional.includes(name) || Object.hasOwn(config.tools,name))
  throw Error('名称已登记或目录已存在，未覆盖');
mkdirSync(dir);
writeFileSync(join(dir,'SKILL.md'),[
  '---','name: '+name,'description: '+JSON.stringify(description.trim()),'version: "0.1.0"','---','',
  '# '+name,'',description.trim(),'','## 适用范围','','请补充触发条件、所需输入和权限边界。','',
  '## 执行与验证','','请补充处理步骤、退出条件和可核验证据。',''
].join('\n'),{flag:'wx'});
writeFileSync(join(dir,'CHANGELOG.md'),[
  '# '+name+' 升级记录','','## 未发布 · 0.1.0','','- 背景与目标待补充。',
  '- 行为变化与兼容性待补充。','- 尚未验证。发布前记录结果和遗留事项。',''
].join('\n'),{flag:'wx'});
config.skills[name]=target;
const tmp=join(root,randomUUID()+'.tmp');
writeFileSync(tmp,JSON.stringify(config,null,2)+'\n',{flag:'wx'});
if (readFileSync(file,'utf8')!==original) throw Error('清单发生变化，请核对新目录后手动登记');
renameSync(tmp,file);
console.log('已创建并登记',dir,'。分发前请完善说明、补充场景题并更新 README。');
