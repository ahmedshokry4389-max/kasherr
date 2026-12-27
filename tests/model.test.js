import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {once} from 'node:events'
import {makeServer} from '../server.js'
import {stamp,valid,project,stats,customerStatement,day} from '../public/model.js'
const product=stamp('product',{key:'p',name:'وزن',category:'خضار',code:'001',unit:'كجم',open:1000,min:500,cost:1500,price:2300})
const customer=stamp('party',{key:'c',kind:'customer',name:'محمد',phone:''})
const item={key:'p',name:'وزن',unit:'كجم',qty:500,cost:1500,price:2300}
const sale=stamp('sale',{party:'c',paid:1000,lines:[item]})
test('partial payment, fractional quantities, count, restock and cost history',()=>{
 const events=[product,customer,sale,stamp('payment',{party:'c',amount:150}),stamp('count',{key:'p',before:500,after:0}),stamp('buy',{party:'',paid:1800,lines:[{...item,price:1800,qty:1000}]}),stamp('expense',{name:'كهرباء',amount:50})]
 assert.ok(events.every(valid))
 const m=project(events)
 assert.equal(m.goods.get('p').stock,1000)
 assert.equal(m.goods.get('p').cost,1800)
 assert.equal(m.people.get('c').balance,0)
 assert.deepEqual(stats(m.journal),{sale:1150,buy:1800,profit:350,expense:50})
 assert.equal(valid({...sale,party:''}),false)
 assert.equal(valid({...sale,lines:[{...item,qty:-1}]}),false)
})
test('a customer statement carries opening debt, separates payments and refunds, and keeps advances',()=>{
 const first=new Date(2025,4,10,23,59).getTime(),second=new Date(2025,4,11,0,1).getTime()
 const firstSale={...sale,time:first}
 const cash={...stamp('sale',{party:'c',paid:1150,lines:[item]}),time:second}
 const payment={...stamp('payment',{party:'c',amount:50}),time:second}
 const refund={...stamp('refund',{original:firstSale.id,reason:'تجربة',amount:1150,paid:1050,items:[{index:0,before:0,qty:500}]}),time:second+1}
 const advance={...stamp('payment',{party:'c',amount:200}),time:second+86400000}
 const other=stamp('party',{...customer,key:'another'})
 const m=project([product,customer,other,firstSale,cash,payment,refund,advance,stamp('sale',{...sale,party:'another'})])
 const ids=m.journal.map(r=>r.id)
 const period=customerStatement(m.journal,'c',day(second),day(second))
 assert.deepEqual(period.entries.map(e=>[e.row.id,e.change,e.balance]),[[refund.id,-100,0],[payment.id,-50,100],[cash.id,0,150]])
 assert.deepEqual([period.opening,period.netSales,period.netCash,period.balance],[150,0,150,0])
 const all=customerStatement(m.journal,'c')
 assert.equal(all.entries.length,5)
 assert.equal(all.balance,-200)
 assert.equal(all.balance,m.people.get('c').balance-m.people.get('c').advance)
 assert.equal(customerStatement(m.journal,'c','2030-01-01').opening,-200)
 assert.deepEqual(customerStatement(m.journal,'unknown').entries,[])
 assert.deepEqual(m.journal.map(r=>r.id),ids)
})
test('offline oversell is retained and flagged',()=>{
 const m=project([product,customer,sale,stamp('sale',{...sale,lines:[{...item,qty:1000}]})])
 assert.equal(m.low[0].stock,-500)
 assert.ok(valid(stamp('count',{key:'p',before:-500,after:0})))
})
test('sync authentication, duplicate retry, rollback, pagination and persistence',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'baqala-test-')),key='a'.repeat(40)
 let server
 async function start(){
  server=makeServer(folder,key).listen(0,'127.0.0.1')
  await once(server,'listening')
 }
 const post=(events,since=0,auth=key,storeId='')=>fetch('http://127.0.0.1:'+server.address().port+'/sync',{method:'POST',headers:{Authorization:'Bearer '+auth},body:JSON.stringify({events,since,storeId})})
 try{
  await start()
  assert.equal((await fetch('http://127.0.0.1:'+server.address().port+'/health')).status,200)
  assert.equal((await post([],0,'bad')).status,401)
  const data=await (await post([product,customer,sale])).json()
  assert.equal(data.rows.length,3)
  assert.equal((await (await post([sale],2)).json()).rows.length,1)
  assert.equal((await post([],0,key,'other')).status,409)
  assert.equal((await post([stamp('expense',{name:'x',amount:5}),{...sale,paid:3}])).status,400)
  assert.equal((await (await post([])).json()).rows.length,3)
  for(let i=0;i<2;i++)await post(Array.from({length:100},()=>stamp('expense',{name:'x',amount:1})))
  assert.ok((await (await post([])).json()).more)
  server.close();await once(server,'close')
  await start()
  const tail=await (await post([],200,key,data.store)).json()
  assert.equal(tail.rows.length,3)
 }finally{
  if(server.listening){server.close();await once(server,'close')}
  rmSync(folder,{recursive:true,force:true})
 }
})
