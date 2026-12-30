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
  for (const dir of ['scripts','skills','vendor']) {
    for (const item of readdirSync(join(src,dir),{recursive:true,withFileTypes:true})) {
      if (!item.isFile()) continue;
      const dest=join(root,item.parentPath.slice(src.length),item.name);
      mkdirSync(dirname(dest),{recursive:true});
      copyFileSync(join(item.parentPath,item.name),dest);
    }
  }
  copyFileSync(join(src,'skills.json'),join(root,'skills.json'));
  copyFileSync(join(src,'LICENSE'),join(root,'LICENSE'));
  const home=join(tmp,'home');
  const file=join(home,'.codex/skills/skill-eval/SKILL.md');
  function run(tool,...args) {
    const env={...process.env,HOME:home,USERPROFILE:home,CODEX_HOME:join(home,'.codex'),SKILL_EVAL_HOME:tool,npm_execpath:join(tmp,'no-install.cjs')};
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
  function invoke(script,args,code=0) {
    const env={...process.env,HOME:home,USERPROFILE:home,CODEX_HOME:join(home,'.codex'),SKILL_EVAL_HOME:''};
    const r=spawnSync(process.execPath,[join(root,'scripts',script),...args],{cwd:tmp,env,encoding:'utf8'});
    assert.equal(r.status,code,r.stderr);
    return r.stdout+r.stderr;
  }
  return {file,run,create,invoke,root,tmp,home};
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

test('catalog, selective distribution and export do not overwrite',t=>{
  const {run,invoke,home,tmp}=fixture(t);
  const name='web-code-move-gated';
  assert.match(run('','--list'),/web-code-move-gated .*内置 .*\d+/);
  run('','--install',name);
  const dir=join(home,'.agents/skills');
  assert.deepEqual(readdirSync(dir),[name]);
  const installed=join(dir,name,'SKILL.md');
  writeFileSync(installed,'local');
  run('','--install',name);
  assert.equal(readFileSync(installed,'utf8'),'local');
  const dest=join(tmp,'导出');
  run('','--export',dest,name);
  assert(existsSync(join(dest,name,'scripts/scan-gate.mjs')));
  assert(existsSync(join(dest,'LICENSE')));
  const manifest=JSON.parse(readFileSync(join(dest,'manifest.json'),'utf8'));
  assert.deepEqual(manifest.skills.map(s=>s.name),[name]);
  assert.match(manifest.skills[0].files['SKILL.md'],/^[a-f0-9]{64}$/);
  invoke('skills.mjs',['--export',dest,name],1);
  invoke('skills.mjs',['--install','unknown-skill'],1);
});

test('an interrupted copy leaves the skill eligible for a clean retry', t => {
  const {run,home,tmp,root}=fixture(t);
  const hook=join(tmp,'copy-failure.cjs');
  writeFileSync(hook,`
    const fs = require('node:fs');
    const original = fs.copyFileSync;
    fs.copyFileSync = (from, to, flags) => {
      if (from.endsWith('dispatch.mjs')) throw Error('simulated interrupted copy');
      return original(from, to, flags);
    };
    require('node:module').syncBuiltinESMExports();
  `);
  const env={...process.env,HOME:home,USERPROFILE:home,CODEX_HOME:join(home,'.codex'),SKILL_EVAL_HOME:''};
  const skill=join(home,'.agents/skills/unified-dev-workflow');
  const interrupted=spawnSync(process.execPath,['--require',hook,join(root,'scripts/skills.mjs'),'--install','unified-dev-workflow'],
    {cwd:tmp,env,encoding:'utf8'});
  assert.equal(interrupted.status,1);
  assert.match(interrupted.stderr,/simulated interrupted copy/);
  assert.equal(existsSync(skill),false);
  assert.deepEqual(readdirSync(join(home,'.agents')),['skills']);
  run('','--install','unified-dev-workflow');
  assert.deepEqual(readFileSync(join(skill,'scripts/dispatch.mjs')),readFileSync(join(root,'skills/unified-dev-workflow/scripts/dispatch.mjs')));
});
test('new local skills require safe names and private files cannot ship',t=>{
  const {invoke,run,root}=fixture(t);
  const args=['example-tool','agents','示例'];
  invoke('new-skill.mjs',['../bad','agents','test'],1);
  invoke('new-skill.mjs',['skill-eval','codex','test'],1);
  invoke('new-skill.mjs',args);
  invoke('new-skill.mjs',args,1);
  assert.match(run('','--list'),/example-tool/);
  const dir=join(root,'skills/example-tool');
  assert.match(readFileSync(join(dir,'CHANGELOG.md'),'utf8'),/未发布 · 0\.1\.0/);
  writeFileSync(join(dir,'test-prompts.json'),'[]');
  invoke('skills.mjs',['--install','example-tool'],1);
  writeFileSync(join(dir,'test-prompts.json'),'[{"id":1,"prompt":"x","expected":"y"}]');
  writeFileSync(join(dir,'.env'),'fake');
  assert.match(invoke('skills.mjs',['--install','example-tool'],1),/禁止分发/);
});

test('vendor install, dependency, export and local edits', t => {
  const {run,invoke,home,tmp}=fixture(t)
  const skills=join(home,'.agents/skills')
  run('','--install','grill-me')
  assert.deepEqual(readdirSync(skills).sort(),['grill-me','grilling'])
  const local=join(skills,'grilling/SKILL.md')
  writeFileSync(local,'personal')
  assert.match(run('','--install','grill-me'),/有差异/)
  assert.equal(readFileSync(local,'utf8'),'personal')
  run('','--install','tdd')
  assert.match(run('','--list','tdd'),/tdd .*第三方 .*一致/)
  const dest=join(tmp,'vendor-kit')
  run('','--export',dest,'grill-me','tdd')
  const rows=JSON.parse(readFileSync(join(dest,'manifest.json'))).skills
  assert.deepEqual(rows.map(r=>r.name).sort(),['grill-me','grilling','tdd'])
  assert.ok(rows.every(r=>r.target==='agents'))
  assert.deepEqual(Object.keys(rows.find(r=>r.name==='tdd').files).sort(),['SKILL.md','agents/openai.yaml','mocking.md','tests.md'])
  assert.match(readFileSync(join(dest,'LICENSE.mattpocock'),'utf8'),/Matt Pocock/)
  invoke('new-skill.mjs',['grilling','agents','重复'],1)
})

test('standalone UW ships its review, browser and test skills without tracker setup', t => {
  const {run,home,tmp}=fixture(t)
  const expected=['browser-acceptance','change-review','tdd','unified-dev-workflow']
  run('','--install','unified-dev-workflow')
  assert.deepEqual(readdirSync(join(home,'.agents/skills')).sort(),expected)
  const cli=join(home,'.agents/skills/unified-dev-workflow/scripts/dispatch.mjs')
  const query=spawnSync(process.execPath,[cli,'cleanup-status',tmp],{encoding:'utf8',env:{...process.env,HOME:home,USERPROFILE:home}})
  assert.equal(query.status,0,query.stderr)
  assert.deepEqual(JSON.parse(query.stdout).items,[])
  assert.ok(!existsSync(join(home,'.uw-dispatch')))
  const dest=join(tmp,'uw-kit')
  run('','--export',dest,'unified-dev-workflow')
  const rows=JSON.parse(readFileSync(join(dest,'manifest.json'))).skills
  assert.deepEqual(rows.map(r=>r.name).sort(),expected)
  assert.ok(rows.find(r=>r.name==='unified-dev-workflow').files['scripts/scratch.mjs'])
  const reference=join(dest,'unified-dev-workflow/references/workflow-phases.md')
  const browserLink=readFileSync(reference,'utf8').match(/\[browser-acceptance\]\(([^)]+)\)/)
  assert.ok(browserLink && existsSync(join(dirname(reference),browserLink[1])))
})

test('Matt Pocock snapshots ship with their dependencies and support files', t => {
  const {run,invoke,home,tmp,root}=fixture(t)
  const names=["grill-me","grilling","tdd","grill-with-docs","domain-modeling","diagnosing-bugs","to-tickets","setup-matt-pocock-skills"]
  run('','--install','grill-with-docs')
  const skills=join(home,'.agents/skills')
  assert.deepEqual(readdirSync(skills).sort(),['domain-modeling','grill-with-docs','grilling'])
  run('','--install','to-tickets')
  assert.ok(existsSync(join(skills,'setup-matt-pocock-skills/issue-tracker-github.md')))
  const dest=join(tmp,'matt')
  run('','--export',dest,'grill-me','grill-with-docs','to-tickets','tdd','diagnosing-bugs')
  const rows=JSON.parse(readFileSync(join(dest,'manifest.json'))).skills
  assert.deepEqual(rows.map(r=>r.name).sort(),names.sort())
  for (const {name,files} of rows) {
    assert.ok(files['agents/openai.yaml'],name)
    assert.deepEqual(readFileSync(join(dest,name,'SKILL.md')),readFileSync(join(root,'vendor',name,'SKILL.md')))
  }
  for (const file of ['domain-modeling/GLOSSARY-FORMAT.md','domain-modeling/ADR-FORMAT.md',
    'diagnosing-bugs/scripts/hitl-loop.template.sh','setup-matt-pocock-skills/domain.md']) {
    assert.ok(existsSync(join(dest,file)),file)
  }
  // The glossary template contains example links in a code fence. Real links must still resolve.
  const doc=join(root,'vendor/domain-modeling/GLOSSARY-FORMAT.md')
  writeFileSync(doc,'\n[missing](./missing.md)\n',{flag:'a'})
  assert.match(invoke('skills.mjs',['--list','domain-modeling'],1),/missing\.md/)
})

test('setup uses the official generator without touching projects or replacing local skills', t => {
  const {run,home,tmp,root}=fixture(t)
  const report=run('')
  const {tools, vendor}=JSON.parse(readFileSync(join(root,'skills.json'),'utf8'))
  const {version, workflows}=tools.openspec
  if (!report.includes('OpenSpec CLI '+version)) return t.skip('requires OpenSpec '+version)
  const dir=join(home,'.agents/skills')
  run('','--setup')
  const generated=readdirSync(dir).filter(n=>n.startsWith('openspec-'))
  const suffixes={sync:'sync-specs', explore:'explore', propose:'propose', onboard:'onboard'}
  const expected=workflows.map(w=>'openspec-'+(suffixes[w] ?? w+'-change'))
  assert.deepEqual(generated.sort(),expected.sort())
  for (const name of ['openspec',...generated,...Object.keys(vendor)]) {
    assert.ok(existsSync(join(dir,name,'SKILL.md')),name)
  }
  for (const file of ['openspec/references/answers.md','openspec/references/project-config.md',
    'openspec/references/where-things-stand.md','openspec-explore/references/create-change.md',
    'openspec-explore/references/project-recovery.md']) {
    assert.ok(readFileSync(join(dir,file),'utf8').trim(),file)
  }
  const verify=join(dir,'openspec-verify-change/SKILL.md')
  writeFileSync(verify,'local')
  assert.match(run('','--setup'),/有差异.*openspec-verify-change/)
  assert.equal(readFileSync(verify,'utf8'),'local')
  assert.ok(!existsSync(join(tmp,'openspec')) && !existsSync(join(root,'openspec')))
})

test('doctor never installs a CLI and setup leaves a different version intact', t => {
  const {tmp,root,home}=fixture(t)
  const bin=join(tmp,'bin')
  mkdirSync(bin)
  const win=process.platform==='win32'
  const env={...process.env, HOME:home, USERPROFILE:home, CODEX_HOME:join(home,'.codex'),
    SKILL_EVAL_HOME:'', npm_execpath:join(tmp,'forbidden.cjs')}
  const key=Object.keys(env).find(k=>k.toLowerCase()==='path')
  env[key]=win ? bin+';'+join(env.SystemRoot,'System32') : bin+':/usr/bin:/bin'
  const log=join(tmp,'npm-attempt')
  writeFileSync(env.npm_execpath,"require('node:fs').writeFileSync("+JSON.stringify(log)+",'npm')")
  const run=action=>spawnSync(process.execPath,[join(root,'scripts/skills.mjs'),action],{cwd:tmp,env,encoding:'utf8'})
  const before=run('--doctor')
  assert.equal(before.status,0,before.stderr)
  assert.ok(!existsSync(log) && !existsSync(join(home,'.agents/skills')))
  const cli=join(bin,win?'openspec.cmd':'openspec')
  writeFileSync(cli,win?'@echo 1.0.0\r\n':'#!/bin/sh\necho 1.0.0\n',{mode:0o755})
  const result=run('--setup')
  assert.equal(result.status,1)
  assert.match(result.stderr,/当前版本 1\.0\.0.*保留已有 CLI/)
  assert.ok(!existsSync(log))
  assert.ok(existsSync(join(home,'.agents/skills/tdd/SKILL.md')))
  assert.ok(!existsSync(join(home,'.agents/skills/openspec')))
})
