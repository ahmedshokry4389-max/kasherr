import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {once} from 'node:events'
import {makeServer} from '../server.js'
import {stamp,valid,project,stats} from '../public/model.js'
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
