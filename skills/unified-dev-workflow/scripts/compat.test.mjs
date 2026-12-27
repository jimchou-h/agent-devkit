import {test,after} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {scoped} from './scoped-edit.mjs'
import {local} from './local.mjs'
import {plan,cliArgs,run} from './dispatch.mjs'
import {dockerCheck} from './docker.mjs'
const root=fs.mkdtempSync(path.join(os.tmpdir(),'uw-inplace-')),base=path.join(root,'store')
after(()=>fs.rmSync(root,{recursive:true,force:true}))
const cwd=path.join(root,'project'),candidate='fixture'
fs.mkdirSync(path.join(cwd,'src'),{recursive:true})
const write=(d,f,s)=>fs.writeFileSync(path.join(d,f),s)
write(root,'.env','synthetic')
write(cwd,'.env','synthetic')
write(cwd,'src/.env.local','synthetic')
write(cwd,'src/a.js','dirty')
const job=(dir,cmd)=>plan({level:'L1',mode:'low',tasks:[{id:'x',cwd:dir,model:'hy4.1-flash',role:'implement',prompt:'test',commands:[cmd]}]},base)
test('original project, ambient config and uncommitted work coexist',()=>{
 const j=job(cwd,'pnpm test:unit').jobs[0]
 assert.equal(j.cwd,fs.realpathSync(cwd))
 assert.equal(fs.existsSync(base),false)
 assert.equal(fs.readFileSync(path.join(cwd,'src/a.js'),'utf8'),'dirty')
 const args=cliArgs(j)
 assert.ok(args.includes('--disallowedTools'))
 for(const tool of ['Read','Edit','Write'])assert.ok(args.includes(tool+'(**/.env*)'))
 for(const cmd of ['pnpm test .env','git diff src/.env.local'])assert.throws(()=>job(cwd,cmd))
})
test('two jobs use the original checkout and its dependencies without staging a tree',async()=>{
 const dir=fs.mkdtempSync(path.join(root,'same-'))
 fs.mkdirSync(path.join(dir,'node_modules'))
 write(dir,'node_modules/fixture.txt','installed')
 write(dir,'.env','synthetic')
 write(dir,'note.md','user')
 const mock=path.join(root,'worker.cjs')
 fs.writeFileSync(mock,`
   const fs=require('node:fs'), assert=require('node:assert/strict')
   const step=process.argv[process.argv.indexOf('-p')+1].endsWith('first')?'first':'second'
   assert.equal(fs.readFileSync('node_modules/fixture.txt','utf8'),'installed')
   assert.equal(fs.readFileSync('note.md','utf8'),step==='first'?'user':'user:first')
   fs.appendFileSync('note.md',':'+step)
   console.log(JSON.stringify({type:'result',subtype:'success',is_error:false,model:'hy4.1-flash',session_id:step,
     usage:{input_tokens:100,cache_read_input_tokens:0,output_tokens:5},
     result:{status:'done',candidate:'fixture',changes:['note.md'],checks:[{cmd:'verify note',exit:0}],
       repairs:0,risks:[],ac:{order:'pass'},evidence:'fixture',decision:null}}))
 `)
 const tasks=['first','second'].map(id=>({id,cwd:dir,prompt:id,role:'docs'}))
 const result=await run({level:'L2',mode:'low',tasks},base,[process.execPath,mock])
 assert.equal(result.state,'received')
 assert.ok(result.tasks.every(j=>j.cwd===fs.realpathSync(dir)))
 assert.equal(fs.readFileSync(path.join(dir,'note.md'),'utf8'),'user:first:second')
 assert.equal(fs.readFileSync(path.join(dir,'.env'),'utf8'),'synthetic')
 assert.ok(!fs.readdirSync(base,{recursive:true}).some(f=>['note.md','fixture.txt','.env','manifest.json'].includes(path.basename(f))))
})
test('retired copy commands reject before opening the plan',()=>{
 for(const cmd of ['isolate','sync-plan','sync']){
   const p=spawnSync(process.execPath,[fileURLToPath(new URL('./dispatch.mjs',import.meta.url)),cmd,'missing.json'],{cwd,encoding:'utf8'})
   assert.equal(p.status,2)
   assert.match(p.stderr,/usage:/)
 }
})
test('scoped edits reject hard links, directory redirects and private names',()=>{
 const dir=fs.realpathSync(fs.mkdtempSync(path.join(root,'edits-')))
 write(dir,'a.js','dirty')
 fs.linkSync(path.join(dir,'a.js'),path.join(dir,'alias.js'))
 fs.symlinkSync(cwd,path.join(dir,'redirect'),'junction')
 for(const file of ['alias.js','redirect/src/a.js','src/.ENV.local','.env','../x.md','c:/x','a:b','a\\b','.git/config','secret.pem','.npmrc'])
   assert.throws(()=>scoped({cwd:dir,candidate,edits:[{file,from:'dirty',to:'fixed'}]},true),/unsafe|unsupported/)
})
const clean=path.join(root,'clean')
fs.mkdirSync(clean)
test('worker permits scoped pnpm names only',()=>{
 for(const c of ['pnpm test:unit','pnpm run lint:src','pnpm test:e2e:ci'])job(clean,c)
 for(const c of ['docker ps','pnpm run deploy:prod','pnpm test::x','pnpm test:unit --env-file z','pnpm test:unit & node','npm test:x','pnpm test C:/x','pnpm test:x:y;echo'])
   assert.throws(()=>job(clean,c))
})
test('local pnpm script runs and records evidence',()=>{
 write(clean,'package.json',JSON.stringify({name:'fixture',scripts:{'test:unit':'node --test sample.test.cjs','lint:src':'node --check sample.test.cjs'}}))
 write(clean,'sample.test.cjs',"require('node:test')('ok',()=>{})")
 const spec={cwd:clean,candidate,checks:[{cmd:'pnpm test:unit',kind:'test'},{cmd:'pnpm run lint:src',kind:'quality'}]}
 assert.throws(()=>local({...spec,checks:[{cmd:'pnpm test:unit',kind:'quality'}]},base,true))
 const result=local(spec,base)
 assert.equal(result.state,'received',JSON.stringify(result))
 assert.equal(result.checks[0].pass,1)
 assert.ok(fs.existsSync(path.join(path.dirname(result.checks[0].file),'checks.md')))
})
test('Docker authorization, exact syntax and hash binding, no daemon invocation',()=>{
 const cmd='docker exec uw-test pnpm test:unit'
 const spec={cwd:clean,candidate,checks:[{cmd,kind:'test'}]}
 assert.throws(()=>local(spec,base,true),/authorization/)
 assert.throws(()=>local({...spec,approvedDocker:['docker ps']},base,true),/authorization/)
 assert.equal(dockerCheck(clean,cmd,'test',[cmd]),null)
 const compose='docker compose -p uwtest -f compose.test.yml exec -T app pnpm test:unit'
 const txt='services: {}'
 write(clean,'compose.test.yml',txt)
 const digest=createHash('sha256').update(txt).digest('hex')
 assert.equal(dockerCheck(clean,compose,'test',[compose]),digest)
 const approved={...spec,checks:[{cmd:compose,kind:'test'}],approvedDocker:[compose],composeSha256:digest}
 try{assert.equal(local(approved,base,true)[0].argv.at(-1),'test:unit')}catch(e){if(e.message!=='trusted Docker CLI missing')throw e}
 write(clean,'compose.test.yml',txt+'\n')
 assert.throws(()=>local(approved,base,true),/digest/)
 for(const c of ['docker run test','docker exec --privileged a npm test','docker exec a sh','docker exec a pnpm test;id','docker compose up','docker compose -p a -f ../compose.yml exec -T b npm test','docker exec a npm test --env-file x'])
   assert.throws(()=>dockerCheck(clean,c,'test',[c]))
})
