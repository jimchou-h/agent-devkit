import {delta} from './cost.mjs'
const limits={
  docs:[20000,5000,3],check:[50000,10000,8],regular:[100000,30000,15],
  complex:[200000,80000,30],review:[100000,30000,15]
}
export function profile(role,strong,custom={}){
  const kind=role==='implement'?(strong?'complex':'regular'):role in limits?role:'review'
  const [uncached,output,minutes]=limits[kind]
  if(!custom||typeof custom!=='object'||Array.isArray(custom)||Object.entries(custom).some(([k,v])=>
    !['uncached','output','minutes','context'].includes(k)||!Number.isSafeInteger(v)||v<=0))throw Error('invalid soft budget')
  return {uncached,output,minutes,context:10000000,...custom}
}

export function assess(usage,elapsed,limits,spent={}) {
  const u=delta(usage)
  const flags=[]
  if(!u||spent.unknown)flags.push('usage_unknown')
  if(u&&u.input>=limits.context)flags.push('session_input')
  for(const k of ['uncached','output'])if(spent[k]>=limits[k])flags.push(k)
  if(elapsed>=limits.minutes*60000)flags.push('elapsed')
  return flags
}

export function continuation(old,job,limits){
  const reviewer=['spec','adversarial','design'].includes(job.role)
  if(reviewer&&(job.sameReviewer!==true||job.handoff!==undefined))
    throw Error('reviewer change requires a fresh independent review')
  const spent=old.spent||delta(old.usage)||{}
  const alerts=assess(old.usage,spent.ms??old.ms,limits,spent)
  if(old.alerts?.length||old.extended)alerts.push('prior_review_required')
  const handoff=job.handoff
  if(handoff!==undefined&&(!handoff||typeof handoff!=='string'||handoff.length>1200))throw Error('invalid handoff')
  if(job.extend!==undefined||job.extensionApproval!==undefined){
    const ref=job.extensionApproval
    if(!alerts.length||handoff||old.extended||typeof job.extend!=='string'||!job.extend.trim()||job.extend.length>240||
      typeof ref!=='string'||!/^[a-z0-9][a-z0-9_.:#-]{0,95}$/i.test(ref))
      throw Error('one short extension requires verified approval reference and reason')
    return {session:old.session,previous:old.usage,spent,extension:true,extensionApproval:ref}
  }
  if(!alerts.length&&!handoff)return {session:old.session,previous:old.usage,spent}
  if(reviewer)throw Error('review budget: justify short extension for same reviewer or start fresh independent review')
  if(!handoff||!handoff.trim()||!old.summary?.candidate)throw Error('budget review: default to a fresh session with verified handoff; only an approved short finish may extend')
  return {spent,rotation:true,context:'新会话交接，先核实候选与证据，沿用原权限和失败轮次。候选 '+old.summary.candidate+
    '。核准交接摘要 '+handoff+'。剩余任务 '}
}
