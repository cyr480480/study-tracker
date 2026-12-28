import {fixture} from './tests/db.mjs'
import {client,baseState} from './tests/v182-helpers.mjs'
const c=client(fixture()),state=t=>baseState({courses:Array.from({length:125},(_,i)=>({id:'c'+i,title:t+i,episodes:[]}))})
await c.putStudy('sim',state('now'))
const b={account:'sim',modules:['study'],mode:'merge',data:{study:{state:state('old')}},backupStatus:{study:{status:'complete'}}}
const p=await (await c.preview('sim',b)).json()
console.log('total',p.study?.totalConflicts,'visible',p.study?.conflicts.length)
const r=await c.restore('sim',{...b,previewId:p.previewId,requestId:'audit-125-conflicts',expectedRevision:1,conflictChoices:Object.fromEntries(p.study.conflicts.map(x=>[x.path,'current']))})
const j=await r.json(); if(p.study.conflicts.length!==125||!r.ok)throw Error('conflict regression'); console.log(r.status,j.error,j.totalConflicts)
