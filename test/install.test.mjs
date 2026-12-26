import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, copyFileSync, realpathSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';

function fixture(t) {
  const tmp = mkdtempSync(join(realpathSync.native(tmpdir()),'devkit-'));
  t.after(()=>rmSync(tmp,{recursive:true,force:true}));
  const root=join(tmp,'工具 kit');
  mkdirSync(root);
  const src=dirname(import.meta.dirname);
  for (const dir of ['scripts','skills']) {
    for (const item of readdirSync(join(src,dir),{recursive:true,withFileTypes:true})) {
      if (!item.isFile()) continue;
      const dest=join(root,item.parentPath.slice(src.length),item.name);
      mkdirSync(dirname(dest),{recursive:true});
      copyFileSync(join(item.parentPath,item.name),dest);
    }
  }
  copyFileSync(join(src,'skills.json'),join(root,'skills.json'));
  const home=join(tmp,'home');
  const file=join(home,'.codex/skills/skill-eval/SKILL.md');
  function run(tool,...args) {
    const env={...process.env,HOME:home,USERPROFILE:home,CODEX_HOME:join(home,'.codex'),SKILL_EVAL_HOME:tool};
    assert.equal(spawnSync(process.execPath,['-p',"require('node:os').homedir()"],{env,encoding:'utf8'}).stdout.trim(),home);
    const r=spawnSync(process.execPath,[join(root,'scripts/skills.mjs'),...args],{cwd:tmp,env,encoding:'utf8'});
    assert.equal(r.status,0,r.stderr);
    return r.stdout+r.stderr;
  }
  function create(name,pkg='skill-eval') {
    const dir=join(tmp,name);
    mkdirSync(dir);
    writeFileSync(join(dir,'package.json'),JSON.stringify({name:pkg}));
    writeFileSync(join(dir,'cli.cjs'),"throw Error('doctor must not execute the evaluator')");
    mkdirSync(join(dir,'skills/skill-eval'),{recursive:true});
    writeFileSync(join(dir,'skills/skill-eval/SKILL.md'),'---\nname: skill-eval\n---\nExternal fixture\n评测仓库相对本文件所在目录为 `../..`。\n');
    return dir;
  }
  return {file,run,create};
}
for(const mode of ['sibling','env']) test(mode+' lookup and idempotent installation',t=>{
  const {file,run,create}=fixture(t);
  const sibling=create('skill-eval');
  const dir=mode==='env'?create('外部 eval'):sibling;
  const env=mode==='env'?dir:'';
  run(env,'--install');
  const entry=readFileSync(file,'utf8');
  assert.match(entry,/External fixture/);
  assert(entry.includes('评测仓库根目录为 '+JSON.stringify(dir.replaceAll('\\','/'))+'。'));
  assert.doesNotMatch(run(env),/有差异|待安装/);
  writeFileSync(file,'existing legacy installation');
  run(env,'--install');
  assert.equal(readFileSync(file,'utf8'),'existing legacy installation');
});
test('missing tool and invalid explicit paths never bind a different repository',t=>{
  const {file,run,create}=fixture(t);
  assert.match(run(''),/评测工具未定位/);
  create('skill-eval');
  assert.match(run(create('wrong','other'),'--install'),/SKILL_EVAL_HOME 无效/);
  assert.equal(existsSync(file),false);
  assert(existsSync(join(dirname(dirname(file)),'project-quality/SKILL.md')));
});
