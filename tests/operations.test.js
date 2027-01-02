import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {makeServer} from '../server.js'
import {credentials,unlock,sign,verifySignature} from '../public/auth.js'
import {stamp,project,refundQuote,stats,valid,percentageDiscount,partyStatement,supplierTotals} from '../public/model.js'

const item=stamp('product',{key:'p',name:'جبنة',unit:'كجم',open:5000,code:'123',category:'ألبان',min:1000,cost:765,price:1235})
const customer=stamp('party',{key:'c',name:'عميل',phone:'',kind:'customer'})
const vendor=stamp('party',{key:'v',name:'مورد',phone:'',kind:'supplier'})
const line={key:'p',name:'جبنة',unit:'كجم',price:1235,cost:765,qty:1000}
const sale=stamp('sale',{lines:[line],paid:600,party:'c'})
test('saved prices follow the sale unit and tier, ignore invoice discount and protect newer revisions',()=>{
 const p={...item,unit:'قطعة',packSize:2,packPrice:2400,wholesale:1100,packWholesale:2100,open:20000}
 const single={...line,unit:p.unit,priceRev:p.id,price:1300,savePrice:true}
 const bulk={...single,packSize:2,unit:'كرتونة',baseUnit:p.unit,price:2150,wholesale:true}
 const e=stamp('sale',{party:'',lines:[single,bulk],method:'cash',discount:50,paid:3400})
 const m=project([p,e]),updated=m.goods.get(p.key)
 assert.deepEqual([updated.price,updated.packPrice,updated.wholesale,updated.packWholesale,updated.cost],[1300,2400,1100,2150,p.cost])
 assert.equal(m.versions.get(updated.id).price,1300)
 assert.equal(m.versions.get(p.id).price,1235)
 const late=stamp('sale',{party:'',lines:[{...single,price:1400}],paid:1400})
 const next=project([p,e,late])
 assert.equal(next.goods.get(p.key).price,1300)
 assert.ok(next.issues.has(late.id))
})
function refund(events,source,qty){
 const m=project(events)
 const items=[{index:0,before:m.invoices.get(source.id).returned[0],qty}]
 const {amount,paid}=refundQuote(m,source.id,items)
 return stamp('refund',{original:source.id,items,amount,paid,reason:'مراجعة'})
}
test('partial weighted returns split debt and cash, preserve historical cost and reverse exactly',()=>{
 const events=[item,customer,sale,stamp('payment',{party:'c',amount:200}),stamp('product',{...item,id:randomUUID(),cost:845})]
 const first=refund(events,sale,500)
 assert.equal(first.amount,618)
 assert.equal(first.paid,183)
 events.push(first)
 assert.equal(project(events).people.get('c').balance,0)
 assert.throws(()=>project([...events,{...first,id:randomUUID()}]))
 events.push(refund(events,sale,500))
 const m=project(events)
 assert.equal(m.goods.get('p').stock,5000)
 assert.equal(m.goods.get('p').cost,845)
 assert.equal(m.journal.reduce((a,r)=>a+r.cash,0),0)
 assert.deepEqual(stats(m.journal),{sale:0,buy:0,expense:0,profit:0})
 assert.throws(()=>refund(events,sale,1))
 assert.ok(events.every(valid))
})
test('card and prorated discounted refunds stay outside the drawer down to the last piastre',()=>{
 const start=stamp('open',{device:'one',amount:10000})
 const tag={device:'one',shift:start.id}
 const card=stamp('sale',{...tag,method:'card',party:'c',lines:[line,{...line,qty:2000}],discount:101,paid:3604})
 const events=[item,customer,start,card]
 const sold=project(events)
 assert.equal(sold.invoices.get(card.id).card,3604)
 assert.equal(sold.people.get('c').balance,0)
 assert.equal(stats(sold.journal).profit,1309)
 assert.deepEqual(sold.invoices.get(card.id).lines.map(l=>l.discount),[34,67])
 for(const qty of [333,333,334])events.push({...refund(events,card,qty),...tag})
 const items=[{index:1,qty:2000,before:0}]
 const {amount,paid}=refundQuote(project(events),card.id,items)
 assert.equal(amount,2403)
 events.push(stamp('refund',{...tag,original:card.id,items,amount,paid,reason:'رد للبطاقة'}))
 const m=project(events)
 assert.ok(events.every(valid))
 assert.equal(m.journal.reduce((s,r)=>s+(r.card||0),0),0)
 assert.ok(m.journal.every(r=>r.cash===0))
 assert.equal(m.shifts.get(start.id).expected,10000)
 assert.equal(m.people.get('c').balance,0)
 assert.deepEqual(stats(m.journal),{sale:0,buy:0,expense:0,profit:0})
})
test('payment rules use the discounted net and partial collects cash only',()=>{
 const partial={...sale,method:'partial',discount:135}
 assert.ok(valid(partial))
 const m=project([item,customer,partial])
 assert.equal(m.people.get('c').balance,500)
 assert.equal(m.invoices.get(partial.id).cash,600)
 for(const fields of [{method:'cash'},{method:'card'},{method:'credit'},{method:'other'},{paid:0},{paid:1100},{party:''},{discount:-5},{discount:1236},{discount:0.1}]){
  assert.equal(valid({...partial,...fields}),false)
 }
})
test('purchase discount reduces lot cost and vendor balance, card purchases and refunds never enter the drawer',()=>{
 const start=stamp('open',{device:'one',amount:10000})
 const tag={device:'one',shift:start.id}
 const buy=stamp('buy',{...tag,method:'card',party:'v',lines:[{...line,qty:2000}],discountRate:1250,discount:309,paid:2161})
 assert.ok(valid(buy))
 assert.equal(percentageDiscount(2470,1250),309)
 assert.equal(percentageDiscount(1,5000),1)
 const tiny=stamp('buy',{...tag,method:'cash',party:'v',lines:[{...line,price:1}],paid:1,discount:0,discountRate:100})
 const tinyReceipt=project([item,vendor,start,tiny]).invoices.get(tiny.id)
 assert.equal(tinyReceipt.discount,0)
 assert.equal(tinyReceipt.sum,1)
 for(const fields of [{discount:310,paid:2160},{discountRate:10001},{discountRate:1250.1},{discountRate:-1},{method:'partial'}]){
  assert.equal(valid({...buy,...fields}),false)
 }
 const events=[item,vendor,start,buy]
 let m=project(events)
 assert.equal(m.invoices.get(buy.id).card,-2161)
 assert.equal(m.goods.get('p').cost,1081)
 assert.equal(m.goods.get('p').lots.find(l=>l.source===buy.id).value,2161)
 assert.equal(stats(m.journal).profit,0)
 assert.deepEqual(supplierTotals(m.journal,m.people).get('v'),{purchases:2161,paid:2161})
 for(const qty of [500,1500])events.push({...refund(events,buy,qty),...tag})
 m=project(events)
 assert.equal(m.shifts.get(start.id).expected,10000)
 assert.ok(m.journal.every(r=>r.cash===0))
 assert.equal(m.journal.reduce((s,r)=>s+(r.card||0),0),0)
 assert.deepEqual(supplierTotals(m.journal,m.people).get('v'),{purchases:0,paid:0})
 assert.equal(m.people.get('v').balance,0)
 assert.equal(m.goods.get('p').cost,765)
 const part=stamp('buy',{...tag,method:'partial',party:'v',lines:[line],discount:235,paid:300})
 m=project([...events,part])
 assert.equal(m.people.get('v').balance,700)
 assert.equal(m.shifts.get(start.id).expected,9700)
 assert.equal(m.goods.get('p').cost,1000)
 assert.equal(partyStatement(m.journal,m.people.get('v')).balance,700)
 assert.equal(valid({...part,party:''}),false)
})
test('drawer counts real cash on just one device including supplier refunds',()=>{
 const device='one'
 const start=stamp('open',{device,amount:10000})
 const tag={device,shift:start.id}
 const buy=stamp('buy',{...tag,lines:[line],paid:1000,party:'v'})
 const events=[item,customer,vendor,start,buy,{...sale,...tag},stamp('payment',{...tag,party:'c',amount:300}),stamp('payment',{...tag,party:'v',amount:100}),stamp('expense',{...tag,amount:500,name:'نقل'}),stamp('expense',{device:'other',amount:800,name:'صيانة'})]
 events.push({...refund(events,buy,1000),...tag})
 const close=stamp('close',{...tag,amount:10200,note:'عجز'})
 const m=project([...events,close])
 const s=m.shifts.get(start.id)
 assert.equal(m.goods.get('p').stock,4000)
 assert.equal(m.people.get('v').balance,0)
 assert.equal(s.expected,10400)
 assert.equal(s.difference,-200)
 assert.equal(s.rows.length,6)
 assert.equal(m.active.size,0)
 assert.throws(()=>project([...events,close,{...sale,...tag}]))
 assert.throws(()=>project([...events,stamp('open',{device,amount:0})]))
 assert.throws(()=>project([...events,{...close,device:'other'}]))
})
test('server enforces signatures, role, shift and deactivation, rolls back conflicting refunds',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'baqala-permissions-')),secret=randomUUID(),password=randomUUID()
 const server=makeServer(dir,secret).listen(0,'127.0.0.1')
 await once(server,'listening')
 async function push(events){
  const res=await fetch('http://127.0.0.1:'+server.address().port+'/sync',{method:'POST',headers:{Authorization:'Bearer '+secret},body:JSON.stringify({since:0,events})})
  const body=await res.json()
  return {status:res.status,...body}
 }
 try{
  const manager=stamp('staff',{key:'a',name:'مدير',role:'manager',active:true,auth:await credentials(password)})
  const managerLogin=await unlock(manager,password)
  await assert.rejects(unlock(manager,'wrong'))
  const clerk=stamp('staff',{key:'b',name:'كاشير',role:'cashier',active:true,auth:await credentials(password)})
  const clerkLogin=await unlock(clerk,password)
  const init=[item,customer,await sign(manager,managerLogin),await sign(clerk,managerLogin)]
  assert.equal((await push(init)).status,200)
  assert.equal((await push([sale])).status,409)
  assert.equal((await push([await sign(sale,clerkLogin)])).status,409)
  assert.equal((await push([await sign(stamp('shop',{name:'متجر',owner:'موظف'}),clerkLogin)])).status,409)
  const start=await sign(stamp('open',{device:'one',amount:0}),clerkLogin)
  const invoice=await sign({...sale,shift:start.id,device:'one'},clerkLogin)
  await verifySignature(invoice,clerk.auth.pub)
  assert.equal((await push([start,{...invoice,paid:400}])).status,409)
  assert.equal((await push([start,invoice])).status,200)
  const back=await sign(refund([...init,start,invoice],invoice,900),managerLogin)
  assert.equal((await push([back])).status,200)
  assert.equal((await push([back])).status,200)
  const duplicate=await sign({...back,id:randomUUID()},managerLogin)
  const expense=await sign(stamp('expense',{amount:100,name:'نقل'}),managerLogin)
  const conflict=await push([expense,duplicate])
  assert.equal(conflict.rejected,duplicate.id)
  assert.equal((await push([])).rows.length,7)
  const change=await sign({...clerk,id:randomUUID(),role:'employee',permissions:['expense'],rev:clerk.id},managerLogin)
  assert.equal((await push([change])).status,200)
  assert.equal((await push([await sign({...expense,id:randomUUID()},clerkLogin)])).status,200)
  assert.equal((await push([await sign({...invoice,id:randomUUID()},clerkLogin)])).status,409)
  const revoke=await sign({...change,id:randomUUID(),rev:change.id,active:false},managerLogin)
  assert.equal((await push([revoke])).status,200)
  assert.equal((await push([await sign({...invoice,id:randomUUID()},clerkLogin)])).status,409)
 }finally{
  server.close();await once(server,'close')
  rmSync(dir,{recursive:true,force:true})
 }
})
