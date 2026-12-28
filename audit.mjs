import {fixture} from './tests/db.mjs'
import {client,baseState} from './tests/v182-helpers.mjs'
for (const race of [false,true]) {
 const e=fixture(), c=client(e), u='sim'
 await c.putStudy(u,baseState())
 const seed=(name)=>e.sql.prepare('INSERT OR REPLACE INTO weread_accounts(account,api_key,conn_id,refreshed_at,payload) VALUES(?,?,?,?,?)').run(u,'wrk-dummy-'+name,name,2000,JSON.stringify({books:[{id:name,title:name}]}))
 seed('OLD')
 const exp=(await c.exportBackup(u)).body
 seed('NEW')
 if(race)e.sql.exec("UPDATE weread_accounts SET api_key='wrk-dummy-OLD'")
 const b={requestId:'audit-restore-182',account:u,expectedRevision:1,mode:'overwrite',confirm:true,modules:race?['study','weread']:['weread'],backupStatus:exp.moduleStatus,data:exp.modules}
 const preview=await (await c.preview(u,b)).json()
 b.previewId=preview.previewId
 const orig=e.DB.batch
 let injected=false
 e.DB.batch=(items)=>{if(race&&items.length>=4){injected=true;e.sql.exec('UPDATE study_records SET revision=revision+1')}return orig(items)}
 const res=await c.restore(u,b),r=await res.json()
 const wr=e.sql.prepare('SELECT payload,conn_id FROM weread_accounts').get()
 if(JSON.parse(wr.payload).books[0].title!=='NEW'||res.status!==409||injected!==race||r.error!==(race?'revision_changed':'weread_binding'))throw Error('restore regression')
 console.log({race,injected,preview:!!b.previewId,status:res.status,error:r.error,rolledBack:r.rolledBack,connection:wr.conn_id,shelf:JSON.parse(wr.payload).books[0].title})
}
