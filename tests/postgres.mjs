import {test} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {DatabaseSync} from 'node:sqlite'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {PGlite} from '@electric-sql/pglite'
import {createSyncServer} from '../server.js'
import {openPostgres,postgresOptions} from '../database.js'
import {stamp,uid,project} from '../public/model.js'
import {credentials,sign,unlock,verifySignature} from '../public/auth.js'

test('cloud connections require TLS and preserve escaped credentials',()=>{
  const opts=postgresOptions('postgresql://postgres.test:a%40b%3Ac%23@db.example.com:5432/postgres?sslmode=disable','a\\nb')
  assert.equal(opts.password,'a@b:c#')
  assert.equal(opts.ssl.rejectUnauthorized,true)
  assert.equal(opts.ssl.ca,'a\nb')
  assert.equal(opts.user,'postgres.test')
  assert.throws(()=>postgresOptions('postgresql://example.com'))
})

test('PostgreSQL schema, offline retries, concurrent batches, rollback, signed replay and recovery copy',async t=>{
  // Embedded PostgreSQL, isolated from the configured store even when DATABASE_URL is set.
  const pg=new PGlite()
  const tmp=mkdtempSync(join(tmpdir(),'baqala-postgres-'))
  let server,failInsert=false,failHealth=false
  const pool={
    query:sql=>{if(failHealth)throw Error('offline');return pg.query(sql)},
    connect:async()=>({
      query(sql,params){
        if(failInsert&&sql.startsWith('INSERT INTO events'))throw Error('interrupted')
        return params?pg.query(sql,params):pg.exec(sql)
      },
      release(){}
    }),
    async end(){}
  }
  const key=uid(),a={id:uid(),name:'A',token:uid()+uid()},b={id:uid(),name:'B',token:uid()+uid()}
  let url
  async function start(){
    const db=await openPostgres(pool)
    server=createSyncServer(db,key).listen(0,'127.0.0.1')
    await once(server,'listening')
    url='http://127.0.0.1:'+server.address().port
    return db
  }
  async function stop(){
    if(server?.listening){server.close();await once(server,'close')}
  }
  t.after(async()=>{await stop();await pg.close();rmSync(tmp,{recursive:true,force:true})})
  const push=async(token,events=[],extra={})=>{
    const response=await fetch(url+'/sync',{method:'POST',headers:{Authorization:'Bearer '+token},body:JSON.stringify({since:0,events,...extra})})
    return {status:response.status,...await response.json()}
  }
  await start()
  const schema=await pg.query("SELECT relname,relrowsecurity FROM pg_class WHERE relnamespace='kasherr'::regnamespace AND relkind='r' ORDER BY relname")
  assert.deepEqual(schema.rows.map(r=>r.relname),['events','meta','reviews','terminals'])
  assert.ok(schema.rows.every(r=>r.relrowsecurity))
  assert.equal((await push('bad')).status,401)
  const init=await push(key,[],{enroll:a})
  assert.equal(init.status,200)
  assert.equal(init.backupDisabled,true)
  assert.equal((await push(key,[],{enroll:b})).devices.length,2)
  assert.equal((await push(a.token,[],{storeId:'other'})).status,409)
  const expense=()=>stamp('expense',{name:'نقل',amount:100})
  const row=expense()
  assert.equal((await push(a.token,[row,row])).rows.length,1)
  assert.equal((await push(b.token,[expense(),{...row,amount:101}])).status,400)
  failInsert=true
  assert.equal((await push(a.token,[expense()])).status,503)
  failInsert=false
  assert.equal((await push(a.token)).rows.length,1)
  const group=()=>Array.from({length:100},expense)
  const results=await Promise.all([push(a.token,group()),push(b.token,group())])
  assert.ok(results.every(r=>r.status===200))
  const page=await push(a.token)
  assert.equal(page.more,true)
  assert.deepEqual(page.rows.map(r=>r.seq),Array.from({length:200},(_,i)=>i+1))
  const password=uid()
  const admin=stamp('staff',{key:'owner',role:'manager',active:true,name:'Owner',auth:await credentials(password),rev:''})
  const session=await unlock(admin,password)
  const manager=await sign(admin,session)
  const change=await sign(expense(),session)
  const rejected=await push(a.token,[manager,{...change,amount:300}])
  assert.equal(rejected.status,409)
  assert.equal(rejected.rejected,change.id)
  assert.equal((await push(b.token,[],{since:201})).rows.length,0)
  assert.equal((await push(a.token,[manager,change])).status,200)
  await stop()
  const db=await start()
  const tail=await push(b.token,[change],{since:200})
  assert.equal(tail.store,init.store)
  assert.deepEqual(tail.rows.map(r=>r.seq),[201,202,203])
  assert.equal(typeof tail.devices[0].seen,'number')
  assert.equal(typeof tail.reviews[0].time,'number')
  await verifySignature(tail.rows[2].event,admin.auth.pub)
  const revoke=await sign(stamp('device',{key:b.id,device:a.id,blocked:true}),session)
  assert.equal((await push(a.token,[revoke])).status,200)
  assert.equal((await push(b.token)).status,403)
  const file=join(tmp,'store.sqlite')
  await db.copy(file)
  const copy=new DatabaseSync(file,{readOnly:true})
  try{
    const rows=copy.prepare('SELECT body FROM events ORDER BY seq').all().map(r=>JSON.parse(r.body))
    assert.equal(rows.length,204)
    assert.ok(project(rows).blocked.has(b.id))
    assert.equal(copy.prepare("SELECT v FROM meta WHERE k='store'").get().v,init.store)
    assert.equal(copy.prepare('SELECT count(*) AS n FROM terminals').get().n,2)
  }finally{copy.close()}
  const token=uid()+uid(),device=uid()
  const login=await fetch(url+'/staff-login',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify({device,name:admin.name,password,storeId:init.store})})
  assert.equal(login.status,200)
  assert.equal((await login.json()).actor,admin.key)
  const limited=stamp('staff',{key:'warehouse',name:'Warehouse',role:'employee',permissions:['stock'],active:true,rev:'',auth:await credentials(uid())})
  const created=await sign({...limited,device},session)
  assert.equal((await push(token,[created],{staff:admin.key})).status,200)
  assert.equal((await push(token,[],{staff:limited.key})).status,403)
  assert.equal((await push(a.token,[],{since:204})).rows[0].event.key,limited.key)
  failHealth=true
  assert.equal((await fetch(url+'/health')).status,503)
  failHealth=false
  assert.equal((await fetch(url+'/health')).status,200)
})
