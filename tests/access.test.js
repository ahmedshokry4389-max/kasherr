import {test} from 'node:test'
import assert from 'node:assert/strict'
import {can,validAccess,rights,presets,permissions,jobName} from '../public/access.js'
import {stamp,project,authorize} from '../public/model.js'

// These tests exercise the policy during replay. Server tests cover signatures.
const user=(key,role,actor,grants)=>stamp('staff',{key,role,actor,active:true,name:key,permissions:grants,auth:{pub:key},rev:''})
const owner=user('owner','manager','owner')
const admin=user('admin','admin','owner')
const limited=user('worker','employee','admin',['sale','shifts','stock'])
const all=[owner,admin,limited]
const change=(u,actor,data)=>stamp('staff',{key:u.key,actor,role:u.role,name:u.name,permissions:u.permissions,auth:u.auth,active:true,rev:u.id,...data})

test('only the primary admin can delegate administration and cannot be disabled or replaced',()=>{
 const next=user('next','admin','admin')
 assert.throws(()=>project([...all,next]))
 assert.throws(()=>project([...all,change(owner,'owner',{active:false})]))
 assert.throws(()=>project([...all,change(owner,'admin',{name:'changed'})]))
 assert.throws(()=>project([...all,change(admin,'admin',{role:'employee',permissions:['expense']})]))
 assert.throws(()=>project([...all,change(limited,'admin',{role:'admin',permissions:undefined})]))
 assert.throws(()=>project([...all,change(limited,'worker',{permissions:rights})]))
 const promotion=change(limited,'owner',{role:'admin',permissions:undefined})
 assert.equal(project([...all,promotion]).staff.get('worker').role,'admin')
 const lower=change(promotion,'owner',{role:'employee',permissions:['stock']})
 assert.equal(can(project([...all,promotion,lower]).staff.get('worker'),'sale'),false)
 assert.throws(()=>project([...all,promotion,lower,change(limited,'admin',{active:false})]))
})
test('presets are consistent, old cashiers retain access, and grants require their dependencies',()=>{
 for(const [name,grants] of Object.values(presets)){
  const u=user('worker','employee','owner',grants)
  assert.ok(validAccess(u))
  assert.equal(jobName(u),name)
 }
 for(const grants of [[],['price'],['sale'],['stock','stock'],['admin'],['collect'],['counts']]){
  assert.equal(validAccess(user('x','employee','owner',grants)),false)
 }
 const legacy=user('c','cashier','owner')
 assert.deepEqual(permissions(legacy),['sale','shifts','credit'])
 assert.equal(can(legacy,'price'),false)
 assert.equal(can({...owner,active:false},'sale'),false)
})
test('sale, credit, price overrides and shift checks are independent',()=>{
 const m=project(all)
 m.goods.set('milk',{price:1000})
 const event={type:'sale',actor:'worker',shift:'s',paid:1000,lines:[{key:'milk',price:1000,qty:1000}]}
 authorize(m,event)
 assert.throws(()=>authorize(m,{...event,shift:''}))
 assert.throws(()=>authorize(m,{...event,paid:0}))
 const cheap={...event,lines:[{key:'milk',price:900,qty:1000}],paid:900}
 assert.throws(()=>authorize(m,cheap))
 const discounted={...event,method:'card',discount:100,paid:900}
 assert.throws(()=>authorize(m,discounted))
 authorize(m,{...event,method:'card'})
 m.staff.set('worker',{...limited,permissions:[...limited.permissions,'price']})
 authorize(m,cheap)
 authorize(m,discounted)
 assert.throws(()=>authorize(m,{...discounted,method:'partial',paid:500}))
 assert.throws(()=>authorize(m,{...cheap,paid:0}))
})
test('write permissions apply to the correct ledger, refund kind and shift',()=>{
 const m=project(all)
 m.people.set('c',{kind:'customer'})
 m.people.set('s',{kind:'supplier'})
 m.invoices.set('a',{type:'sale'})
 m.invoices.set('b',{type:'buy'})
 m.shifts.set('other',{actor:'other'})
 for(const [grant,operation] of [
  ['customers',{type:'party',kind:'customer'}],['suppliers',{type:'party',kind:'supplier'}],
  ['collect',{type:'payment',party:'c'}],['settle',{type:'payment',party:'s'}],
  ['saleReturn',{type:'refund',original:'a'}],['buyReturn',{type:'refund',original:'b'}],
  ['counts',{type:'count'}],['buy',{type:'buy'}],['product',{type:'product'}],
  ['expense',{type:'expense'}],['shifts',{type:'open'}],['allShifts',{type:'close',shift:'other'}]
 ]){
  const e={...operation,actor:'worker'}
  m.staff.set('worker',{...limited,permissions:rights.filter(r=>r!==grant)})
  assert.throws(()=>authorize(m,e))
  m.staff.set('worker',{...limited,permissions:[grant]})
  authorize(m,e)
 }
 m.staff.set('worker',{...limited,permissions:rights})
 for(const type of ['shop','staff','productStatus'])assert.throws(()=>authorize(m,{type,actor:'worker'}))
})
