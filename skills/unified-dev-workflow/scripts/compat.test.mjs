import {test,after} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {isolate,sync} from './isolate.mjs'
import {local} from './local.mjs'
import {plan} from './dispatch.mjs'
import {dockerCheck} from './docker.mjs'
const root=fs.mkdtempSync(path.join(os.tmpdir(),'uw692-')),base=path.join(root,'store')
after(()=>fs.rmSync(root,{recursive:true,force:true}))
const cwd=path.join(root,'project'),candidate='fixture',files=['src/a.js','docs/record.md']
fs.mkdirSync(path.join(cwd,'src'),{recursive:true})
const write=(d,f,s)=>fs.writeFileSync(path.join(d,f),s)
write(cwd,'.env','fake')
write(cwd,'src/.env.local','fake')
write(cwd,files[0],'dirty')
const prepare=()=>isolate({cwd,candidate,files},base)
const job=(dir,cmd)=>plan({level:'L1',mode:'low',tasks:[{id:'x',cwd:dir,model:'hy4.1-flash',role:'implement',prompt:'test',commands:[cmd]}]},base)
test('dotenv direct blocked, isolated tracked and new file sync',()=>{
 assert.throws(()=>job(cwd,'pnpm test:unit'),/dotenv/)
 const copy=prepare(),{id,manifest}=copy
 assert.deepEqual(fs.readdirSync(path.join(copy.cwd,'src')),['a.js'])
 assert.equal(fs.existsSync(path.join(copy.cwd,'.env')),false)
 write(copy.cwd,files[0],'fixed')
 write(copy.cwd,files[1],'facts')
 const req={id,manifest,files,candidate},preview=sync(req,base,true)
 assert.equal(preview.changes.length,2)
 assert.throws(()=>sync(req,base,false))
 assert.throws(()=>sync({...req,manifest:'bad'},base,true))
 assert.throws(()=>sync({...req,files:['other']},base,true))
 assert.deepEqual(sync({...req,approved:preview.approved},base,false).applied,files)
 assert.equal(fs.readFileSync(path.join(cwd,files[0]),'utf8'),'fixed')
 assert.equal(fs.statSync(path.join(cwd,'.env')).size,4)
})
test('never overwrite conflicting changes or accept stale preview',()=>{
 const copy=prepare(),{id,manifest}=copy,req={id,manifest,files,candidate}
 write(copy.cwd,files[0],'next')
 const {approved}=sync(req,base,true)
 write(copy.cwd,files[0],'different')
 assert.throws(()=>sync({...req,approved},base,false),/preview/)
 write(cwd,files[1],'user')
 assert.throws(()=>sync(req,base,true),/conflict/)
 assert.equal(fs.readFileSync(path.join(cwd,files[0]),'utf8'),'fixed')
})
test('reject unsafe names, traversal, hard links and directory redirects',()=>{
 fs.linkSync(path.join(cwd,files[0]),path.join(cwd,'alias'))
 fs.symlinkSync(path.join(cwd,'docs'),path.join(cwd,'redirect'),'junction')
 for(const f of ['alias','redirect/record.md','src/.ENV.local','.env','../x','c:/x','a:b','a\\b','.git/config','secret.pem','.npmrc'])
   assert.throws(()=>isolate({cwd,candidate,files:[f]},base),/unsafe/)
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
