import {test} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdtempSync,readdirSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {stamp,valid,invoiceLine,total,stats,project,appendEvent,refundQuote,uid} from '../public/model.js'
import {credentials,sign,unlock} from '../public/auth.js'
import {makeServer} from '../server.js'

const product=stamp('product',{key:'p',name:'عصير',unit:'قطعة',category:'بقالة',cost:1000,price:3000,wholesale:2200,packWholesale:20000,packSize:12,open:10000,min:0,code:'A'})
const invoice=(type,lines)=>stamp(type,{lines,party:'',paid:total(lines)})
const buy=invoice('buy',[{...invoiceLine(product,false,false),price:2000,expiry:'2025-01-01'}])
function refund(events,source,qty){
 const items=[{index:0,before:0,qty}]
 const {amount,paid}=refundQuote(project(events),source.id,items)
 return stamp('refund',{original:source.id,items,amount,paid,reason:'مراجعة'})
}
test('fractional pieces, numeric units, pack wholesale and previous data',()=>{
 assert.equal(valid({...product,unit:'500'}),false)
 assert.equal(valid({...product,unit:'500',v:undefined}),true)
 const half=invoice('sale',[invoiceLine(product,false,true,500)])
 assert.equal(valid(half),false)
 assert.equal(valid({...half,v:undefined}),true)
 assert.throws(()=>project([product,{...product,id:uid(),unit:'كجم'}]))
 assert.equal(invoiceLine(product,false,true,1000,true).price,2200)
 assert.equal(invoiceLine(product,true,true,1000,true).price,20000)
 assert.throws(()=>invoiceLine({...product,packWholesale:null},true,true,1000,true))
 assert.equal(valid({...product,expiry:'2025-02-29'}),false)
})
test('a returned purchase restores prior cost and every piastre is allocated to pieces',()=>{
 const events=[product,buy]
 events.push(refund(events,buy,1000))
 let m=project(events)
 assert.equal(m.products[0].cost,1000)
 appendEvent(m,invoice('sale',[invoiceLine(m.products[0],false,true)]))
 assert.equal(stats(m.journal).profit,2000)
 const empty={...product,open:0,packCost:10000,price:1200}
 const cases=[empty,invoice('buy',[invoiceLine(empty,true,false)])]
 const pieces=Array.from({length:12},()=>invoice('sale',[invoiceLine(empty,false,true)]))
 assert.equal(stats(project([...cases,...pieces]).journal).profit,4400)
 assert.equal(stats(project([...cases,invoice('sale',[invoiceLine(empty,true,true)])]).journal).profit,4400)
})
test('earliest expiry first, original lot restored, waste reduces profit and does not move cash',()=>{
 const sale=invoice('sale',[invoiceLine(product,false,true)])
 const events=[product,buy,sale]
 assert.equal(project(events).products[0].lots[0].expiry,'')
 events.push(refund(events,sale,1000))
 assert.equal(project(events).products[0].lots[0].expiry,'2025-01-01')
 const waste=stamp('waste',{key:'p',kind:'تالف',expiry:'2025-01-01',qty:1000,reason:'انتهاء'})
 events.push(waste)
 const m=project(events)
 assert.ok(events.every(valid))
 assert.equal(m.products[0].stock,10000)
 assert.equal(m.journal.find(x=>x.id===waste.id).cash,0)
 assert.equal(stats(m.journal).profit,-2000)
 appendEvent(m,{...waste,id:uid()})
 assert.equal(m.issues.size,1)
 assert.equal(m.products[0].stock,10000)
})
test('offline counts, duplicate barcode, overpayment and old price are visible on both peers',()=>{
 const count=()=>stamp('count',{key:'p',before:10000,after:8000})
 const customer=stamp('party',{key:'c',kind:'customer',name:'أحمد',phone:''})
 const pay=()=>stamp('payment',{party:'c',amount:3000})
 const change={...product,id:uid(),price:3200}
 const sale=stamp('sale',{party:'c',lines:[invoiceLine(product,false,true)],paid:0})
 const events=[product,count(),count(),{...product,key:'p2',id:uid()},customer,change,sale,pay(),pay()]
 const m=project(events)
 assert.equal(m.issues.size,4)
 assert.equal(m.goods.get('p').stock,7000)
 assert.equal(m.goods.get('p2').code,'')
 assert.equal(m.invoices.get(sale.id).sum,3000)
 assert.equal(m.people.get('c').balance,0)
 assert.equal(m.people.get('c').advance,3000)
 assert.ok(m.audit.some(a=>a.changes.some(([k,x,y])=>k==='price'&&x===3000&&y===3200)))
 const next=project([])
 for(const event of events)appendEvent(next,event)
 assert.deepEqual(m,next)
})
test('admin can recover a remote shift once with a reason and matching drawer',()=>{
 const owner=stamp('staff',{key:'a',name:'مالك',role:'manager',active:true,auth:{pub:'owner'},actor:'a'})
 const shift=stamp('open',{actor:'a',device:'old',amount:10000})
 const end=stamp('close',{actor:'a',device:'new',amount:10000,expected:10000,shift:shift.id,remote:true,note:'استعادة'})
 const m=project([owner,shift])
 assert.throws(()=>appendEvent(m,{...end,note:''}))
 assert.throws(()=>appendEvent(m,{...end,expected:5000}))
 appendEvent(m,end)
 assert.equal(m.active.size,0)
 assert.equal(m.shifts.get(shift.id).difference,0)
 assert.throws(()=>appendEvent(m,{...end,remote:false,device:'old',id:uid()}))
})
test('signed recovery is single use, rejected forgeries roll back, terminal revocation is selective, daily SQLite copy opens',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'baqala-upgrade-')),secret=uid()
 const server=makeServer(folder,secret).listen(0,'127.0.0.1')
 await once(server,'listening')
 const request=async(key,events=[],enroll)=>{
   const response=await fetch('http://127.0.0.1:'+server.address().port+'/sync',{method:'POST',headers:{Authorization:'Bearer '+key},body:JSON.stringify({events,since:0,enroll})})
   return {status:response.status,...await response.json()}
 }
 try{
   const a={id:uid(),token:uid()+uid(),name:'A'},b={id:uid(),token:uid()+uid(),name:'B'}
   await request(secret,[],a);await request(secret,[],b)
   const pw=uid(),code=uid(),next=uid()
   const manager=stamp('staff',{key:'owner',role:'manager',active:true,name:'Manager',auth:await credentials(pw),rev:''})
   const login=await unlock(manager,pw)
   const setup=await sign(stamp('recovery',{auth:await credentials(code)}),login)
   const reset=stamp('recover',{rev:setup.id,auth:await credentials(next)})
   const session=await unlock({key:manager.key,auth:setup.auth},code)
   assert.equal((await request(a.token,[await sign(manager,login),setup])).status,200)
   assert.equal((await request(a.token,[await sign(reset,login)])).status,409)
   const result=await request(a.token,[await sign(reset,session)])
   assert.equal(result.status,200)
   const m=project(result.rows.map(r=>r.event))
   assert.equal(m.recovery,null)
   assert.equal(JSON.stringify(m.audit).includes('sealed'),false)
   const renewed=await unlock(m.staff.get('owner'),next)
   await assert.rejects(unlock(m.staff.get('owner'),pw))
   assert.equal((await request(a.token,[await sign({...reset,id:uid()},session)])).status,409)
   const block=stamp('device',{key:b.id,device:a.id,blocked:true})
   assert.equal((await request(a.token,[await sign(block,renewed)])).status,200)
   assert.equal((await request(b.token)).status,403)
   assert.equal((await request(secret,[],b)).status,403)
   assert.equal((await request(a.token)).status,200)
   assert.equal((await request(a.token,[await sign({...block,id:uid(),blocked:false},renewed)])).status,200)
   assert.equal((await request(b.token)).status,200)
   let files
   for(let i=0;i<60;i++){
     files=readdirSync(join(folder,'backups')).filter(x=>x.endsWith('.sqlite'))
     if(files.length)break
     await new Promise(r=>setTimeout(r,100))
   }
   assert.equal(files.length,1)
   const db=new DatabaseSync(join(folder,'backups',files[0]),{readOnly:true})
   assert.ok(db.prepare('SELECT count(*) AS n FROM events').get().n>=2)
   db.close()
 }finally{
   server.close();await once(server,'close')
   rmSync(folder,{recursive:true,force:true})
 }
})
