import {test} from 'node:test'
import assert from 'node:assert/strict'
import {project,stamp,valid,appendEvent,partyStatement,supplierTotals,day} from '../public/model.js'
const stock=stamp('product',{key:'p',code:'101',name:'أرز',category:'بقالة',unit:'قطعة',open:10000,min:0,cost:700,price:1000})
const lines=[{key:'p',name:'أرز',unit:'قطعة',price:1000,cost:700,qty:2000}]
const open=stamp('open',{device:'pos',amount:2500})
for(const type of ['sale','buy']){
 const sale=type==='sale'
 const party=stamp('party',{key:'a',name:'حساب',phone:'',kind:sale?'customer':'supplier'})
 const initial=[stock,party,open]
 test(type+' amount-only historical debt, void and restore without goods, cash or profit',()=>{
  const bill=stamp('pastInvoice',{party:'a',device:'pos',amount:3755,invoiceDate:'2020-02-10'})
  assert.equal(valid(bill),true)
  for(const bad of [{amount:0},{amount:-1},{invoiceDate:'2099-12-30'},{paid:200},{lines},{shift:open.id}])
   assert.equal(valid({...bill,...bad}),false)
  const m=project([...initial,bill])
  const p=m.people.get('a')
  assert.equal(p.balance,3755)
  assert.equal(m.invoices.get(bill.id).type,type)
  assert.equal(partyStatement(m.journal,p,'','2020-02-09').balance,0)
  assert.equal(partyStatement(m.journal,p,'','2020-02-10').balance,3755)
  if(!sale)assert.deepEqual(supplierTotals(m.journal,m.people).get('a'),{purchases:3755,paid:0})
  const cancel=stamp('invoiceTrash',{original:bill.id,hidden:true,rev:bill.id,reason:'تصحيح'})
  appendEvent(m,cancel)
  assert.equal(p.balance,0)
  appendEvent(m,stamp('invoiceTrash',{original:bill.id,hidden:false,rev:cancel.id,reason:'استعادة'}))
  assert.equal(p.balance,3755)
  assert.equal(m.goods.get('p').stock,10000)
  assert.equal(m.active.get('pos').expected,2500)
  assert.ok(m.journal.every(r=>!r.profit&&!r.cash))
  m.staff.set('e',{key:'e',active:true,role:'employee',permissions:['sale','buy','customers','suppliers']})
  assert.throws(()=>appendEvent(m,{...bill,id:'other',actor:'e'}),/للأدمن/)
 })
 const old=stamp(type,{party:'a',lines,device:'pos',invoiceDate:'2020-01-02',discount:100,method:'partial',paid:400})
 test(type+' historical entry affects stock and dated balances outside shift',()=>{
  assert.ok(valid(old))
  const recent=stamp(type,{party:'a',lines,method:'credit',paid:0})
  const m=project([...initial,recent])
  appendEvent(m,old)
  assert.deepEqual(m.journal,project([...initial,recent,old]).journal)
  assert.equal(m.goods.get('p').stock,sale?6000:14000)
  assert.equal(m.active.get('pos').expected,2500)
  assert.equal(m.active.get('pos').rows.length,0)
  const p=m.people.get('a')
  assert.equal(p.balance,3500)
  const prior=partyStatement(m.journal,p,'','2020-01-02')
  assert.deepEqual([prior.netTotal,prior.netCash,prior.balance],[1900,400,1500])
  assert.equal(partyStatement(m.journal,p,'2020-01-03').opening,1500)
  if(!sale)assert.deepEqual(supplierTotals(m.journal,m.people).get('a'),{purchases:3900,paid:400})
  for(const paid of [0,1900]){
   const e={...old,paid,method:paid?'cash':'credit'}
   assert.ok(valid(e))
   assert.equal(project([...initial,e]).people.get('a').balance,1900-paid)
  }
 })
 test(type+' historical invoice restrictions',()=>{
  for(const invalid of [{invoiceDate:'2020-02-30'},{invoiceDate:'2099-01-01'},{invoiceDate:day(old.time)},{invoiceDate:''},{party:''},{shift:open.id},{paid:2000}]){
   assert.equal(valid({...old,...invalid}),false)
  }
  const m=project(initial)
  m.staff.set('e',{key:'e',active:true,role:'employee',permissions:['sale','buy','credit','price','customers','suppliers']})
  assert.throws(()=>appendEvent(m,{...old,actor:'e'}),/للأدمن/)
  assert.equal(m.goods.get('p').stock,10000)
 })
}
