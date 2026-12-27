import {test} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {makeServer} from '../server.js'
import {uid,stamp,invoiceLine,project} from '../public/model.js'
import {fromEmployeeView} from '../public/scope.js'
import {credentials,unlock,sign} from '../public/auth.js'

test('staff login, restricted sync, idempotent offline sale, role changes and device revocation',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'baqala-login-'))
  const secret=uid(),server=makeServer(dir,secret).listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(async()=>{
    const closed=once(server,'close')
    server.close()
    await closed
    rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:150})
  })
  const url='http://127.0.0.1:'+server.address().port
  async function post(path,token,body){
    const res=await fetch(url+path,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)})
    return {status:res.status,...await res.json()}
  }
  const device=uid(),token=uid()+uid(),ownerDevice={id:uid(),token:uid()+uid(),name:'Desktop'}
  const password=uid(),ownerPassword=uid()
  const login=(changes={})=>post('/staff-login',token,{name:'Cashier',password,device,...changes})
  const push=(events=[],since=0,staff='cashier')=>post('/sync',token,{since,events,staff})
  const manage=(...events)=>post('/sync',ownerDevice.token,{events,since:0})
  assert.equal((await login()).status,401)
  const owner=stamp('staff',{key:'owner',name:'Owner',role:'manager',active:true,rev:'',auth:await credentials(ownerPassword)})
  const clerk=stamp('staff',{key:'cashier',name:'Cashier',role:'cashier',active:true,rev:'',auth:await credentials(password)})
  const manager=await unlock(owner,ownerPassword),user=await unlock(clerk,password)
  const setup=[
    stamp('product',{key:'milk',name:'Milk',category:'food',code:'123',unit:'قطعة',open:8000,min:1000,price:500,cost:375}),
    stamp('expense',{name:'Private expense',amount:12345}),
    stamp('party',{key:'client',kind:'customer',name:'Buyer',phone:'987654321'}),
    await sign(owner,manager),await sign(clerk,manager)
  ]
  const initial=await post('/sync',secret,{since:0,events:setup,enroll:ownerDevice})
  assert.equal(initial.status,200)
  assert.equal((await login({password:'incorrect'})).status,401)
  assert.equal((await login({name:'Not a user'})).status,401)
  assert.equal((await manage()).devices.length,1)
  assert.equal((await push()).status,401)
  const account=await login({name:' CASHIER '})
  assert.equal(account.status,200)
  assert.equal(account.actor,clerk.key)
  assert.equal(account.store,initial.store)
  assert.equal((await login()).status,200)
  assert.equal((await manage()).devices.length,2)
  const data=await push()
  assert.equal(data.status,200)
  assert.deepEqual(data.rows,[])
  assert.equal(data.devices,undefined)
  assert.equal(data.reviews,undefined)
  assert.equal(data.scope.user.key,clerk.key)
  assert.equal(data.scope.products[0].cost,0)
  assert.equal(data.scope.products[0].lots[0].value,0)
  assert.equal(data.scope.parties[0].phone,'')
  assert.equal(data.scope.journal.length,0)
  assert.ok(!JSON.stringify(data).includes(owner.auth.sealed))
  assert.equal((await push([],data.upto)).scope,undefined)
  assert.equal((await push([],0,'owner')).status,403)
  const adminOnly=stamp('expense',{device,name:'Restricted',amount:100})
  assert.equal((await push([await sign(adminOnly,manager)])).status,403)
  assert.equal((await push([await sign(adminOnly,user)])).status,409)
  const shift=await sign(stamp('open',{device,amount:10000}),user)
  const line=invoiceLine(data.scope.products[0],false,true)
  const sale=await sign(stamp('sale',{device,shift:shift.id,party:'',paid:line.price,lines:[line]}),user)
  const pending=[shift,sale]
  const local=fromEmployeeView(data.scope,pending)
  assert.equal(local.goods.get('milk').stock,7000)
  assert.equal(local.active.get(device).expected,10500)
  const res=await push(pending,data.upto)
  assert.equal(res.status,200)
  assert.equal(res.scope.journal.length,1)
  assert.equal(res.scope.journal[0].profit,0)
  assert.equal(res.scope.journal[0].lines[0].allocations[0].value,0)
  assert.equal((await push(pending,res.upto)).upto,res.upto)
  assert.equal(project((await manage()).rows.map(r=>r.event)).journal.find(r=>r.id===sale.id).profit,125)
  assert.equal((await login({name:'Owner',password:ownerPassword,pendingActor:clerk.key})).status,409)
  const block=blocked=>sign(stamp('device',{key:device,device:ownerDevice.id,blocked}),manager)
  assert.equal((await manage(await block(true))).status,200)
  assert.equal((await push()).revoked,true)
  assert.equal((await login()).revoked,true)
  assert.equal((await manage(await block(false))).status,200)
  const close=await sign(stamp('close',{device,shift:shift.id,amount:10500,note:''}),user)
  assert.equal((await push([close])).status,200)
  const disabled=stamp('staff',{...clerk,rev:clerk.id,active:false})
  assert.equal((await manage(await sign(disabled,manager))).status,200)
  assert.equal((await push()).reauth,true)
  assert.equal((await login()).status,401)
  const stock=stamp('staff',{...clerk,rev:disabled.id,role:'employee',permissions:['stock']})
  assert.equal((await manage(await sign(stock,manager))).status,200)
  assert.equal((await push()).reauth,true)
  assert.equal((await login()).status,200)
  const updated=await push()
  assert.equal(updated.scope.products[0].stock,7000)
  assert.deepEqual(updated.scope.journal,[])
  const item=await sign(stamp('product',{device:ownerDevice.id,key:'tea',name:'Tea',category:'food',code:'765',unit:'قطعة',open:0,min:0,price:200,cost:100}),manager)
  assert.equal((await manage(item)).status,200)
  const archive=stamp('productStatus',{device:ownerDevice.id,key:item.key,rev:item.id,archived:true})
  assert.equal((await push([await sign({...archive,device},user)])).status,409)
  assert.equal((await manage(await sign(archive,manager))).status,200)
  const deleted=await push()
  assert.deepEqual(deleted.scope.products.map(p=>p.key),['milk'])
  assert.equal(fromEmployeeView(deleted.scope,[]).goods.has(item.key),false)
  const restore=stamp('productStatus',{device:ownerDevice.id,key:item.key,rev:archive.id,archived:false})
  assert.equal((await manage(await sign(restore,manager))).status,200)
  assert.deepEqual((await push([],deleted.upto)).scope.products.map(p=>p.key),['milk','tea'])
  assert.equal((await login({name:'Owner',password:ownerPassword})).status,200)
  assert.equal((await push([],0,'owner')).rows.length,15)
})
