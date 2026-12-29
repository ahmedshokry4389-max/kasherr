import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {once} from 'node:events'
import {makeServer} from '../server.js'
import {employeeView,fromEmployeeView} from '../public/scope.js'
import {stamp,valid,project,stats,partyStatement,supplierTotals,day,storeStatement,storeTransfer,appendEvent,saleRisks,refundQuote} from '../public/model.js'
const product=stamp('product',{key:'p',name:'وزن',category:'خضار',code:'001',unit:'كجم',open:1000,min:500,cost:1500,price:2300})
const customer=stamp('party',{key:'c',kind:'customer',name:'محمد',phone:''})
const item={key:'p',name:'وزن',unit:'كجم',qty:500,cost:1500,price:2300}
const sale=stamp('sale',{party:'c',paid:1000,lines:[item]})
test('cost warnings use actual lots, cartons and proportional discounts without consuming inventory',()=>{
 const m=project([product])
 assert.deepEqual(saleRisks(m.goods,[item],400),[])
 assert.deepEqual(saleRisks(m.goods,[item],401),[{name:item.name}])
 assert.equal(saleRisks(m.goods,[{...item,packSize:2,price:2999,qty:1000}]).length,1)
 assert.equal(m.goods.get('p').stock,1000)
 const clerk={active:true,key:'employee',role:'cashier'}
 const view=employeeView(project([{...product,price:1200}]),clerk,'d',1)
 assert.equal(view.products[0].lots[0].value,0)
 assert.equal(saleRisks(fromEmployeeView(view,[]).goods,[{...item,price:1200}]).length,1)
})
test('void and restore net credit, stock, profit, cash and statements without reopening yesterday',()=>{
 const initial=stamp('open',{device:'d',amount:200})
 const bill={...sale,device:'d',shift:initial.id}
 const close=stamp('close',{device:'d',shift:initial.id,expected:1200,amount:1200})
 const current=stamp('open',{device:'d',amount:3000})
 const cancel=stamp('invoiceTrash',{device:'d',shift:current.id,hidden:true,original:bill.id,rev:bill.id,reason:'خطأ'})
 const restore=stamp('invoiceTrash',{...cancel,rev:cancel.id,hidden:false})
 const history=[product,customer,initial,bill,close,current]
 const m=project(history)
 assert.ok(valid(cancel)&&valid(restore))
 appendEvent(m,cancel)
 assert.equal(m.goods.get('p').stock,1000)
 assert.equal(m.shifts.get(initial.id).expected,1200)
 assert.equal(m.shifts.get(current.id).expected,2000)
 assert.equal(m.people.get('c').balance,0)
 assert.equal(partyStatement(m.journal,customer).balance,0)
 assert.equal(stats(m.journal).profit,0)
 assert.equal(stats(m.journal).sale,0)
 assert.throws(()=>appendEvent(m,cancel),/حالة/)
 assert.throws(()=>refundQuote(m,bill.id,[]),/ملغاة/)
 appendEvent(m,restore)
 assert.equal(m.people.get('c').balance,150)
 assert.equal(stats(m.journal).profit,400)
 assert.equal(m.shifts.get(current.id).expected,3000)
 assert.equal(m.goods.get('p').stock,500)
 assert.throws(()=>appendEvent(m,restore))
 const replay=project([...history,cancel,restore])
 assert.deepEqual(stats(replay.journal),stats(m.journal))
 const clerk={active:true,key:'employee',role:'cashier'}
 assert.throws(()=>appendEvent(fromEmployeeView(employeeView(m,clerk,'d',3),[]),{...cancel,actor:'employee'}),/صلاحية/)
})
test('purchase cancellation checks the source lot and card reversals never affect the drawer',()=>{
 const vendor=stamp('party',{key:'v',kind:'supplier',name:'المورد',phone:''})
 const purchase=stamp('buy',{party:'v',lines:[{...item,qty:1000,price:2100}],paid:2000,discount:100,method:'card'})
 const cancel=stamp('invoiceTrash',{hidden:true,original:purchase.id,rev:purchase.id,reason:'خطأ'})
 const restore=stamp('invoiceTrash',{...cancel,hidden:false,rev:cancel.id})
 const history=[product,vendor,purchase]
 const m=project([...history,cancel])
 assert.equal(m.goods.get('p').stock,1000)
 assert.equal(m.goods.get('p').cost,1500)
 assert.equal(m.journal.reduce((n,r)=>n+(r.card||0),0),0)
 assert.equal(m.journal.reduce((n,r)=>n+Math.abs(r.cash),0),0)
 assert.equal(supplierTotals(m.journal,m.people).get('v').paid,0)
 appendEvent(m,restore)
 assert.equal(m.goods.get('p').stock,2000)
 assert.equal(m.goods.get('p').cost,2000)
 assert.equal(stats(m.journal).buy,2000)
 const moved=project([...history,customer,{...sale,lines:[{...item,qty:1500}]}])
 assert.throws(()=>appendEvent(moved,cancel))
 assert.equal(moved.goods.get('p').stock,500)
 assert.equal(moved.invoices.get(purchase.id).voided,undefined)
})
test('shop transfers consume warehouse stock once and manual shifts stay outside the till',()=>{
 const p=stamp('product',{key:'oil',name:'زيت',category:'بقالة',code:'7',unit:'قطعة',open:24000,min:0,cost:500,price:1000,packSize:12,packPrice:10500})
 const first=stamp('storeBook',{businessDay:'2026-12-20',kind:'opening',name:'بداية',note:'',amount:100000})
 const transfer=stamp('storeBook',{kind:'supply',businessDay:'2026-12-21',note:'',...storeTransfer(project([p]).goods.get('oil'),1000,true)})
 const shift=stamp('storeBook',{kind:'shift',businessDay:'2026-12-21',name:'صباحية',note:'',amount:30000})
 const events=[p,first,transfer,shift]
 assert.ok([first,transfer,shift].every(valid))
 const m=project(events)
 assert.equal(storeStatement(m.storeBook).balance,80500)
 assert.equal(m.goods.get('oil').stock,12000)
 assert.equal(m.journal.length,0)
 assert.throws(()=>project([...events,stamp('storeBook',shift)]),/الوردية/)
 assert.throws(()=>project([...events,stamp('storeBook',first)]),/الافتتاحية/)
 assert.throws(()=>project([...events,stamp('storeBook',{...transfer,price:1,amount:1})]),/سعر البيع/)
 assert.throws(()=>storeTransfer(m.goods.get('oil'),2000,true),/رصيد المخزن/)
 const edited=stamp('storeBook',{...shift,rev:shift.id,amount:40000})
 assert.equal(storeStatement(project([...events,edited]).storeBook).balance,70500)
 assert.throws(()=>project([...events,stamp('storeBook',{...shift,name:'ليل',businessDay:'2026-12-20',amount:100001})]),/أكبر/)
 const clerk={active:true,key:'employee',role:'employee',permissions:['storeBook','stock']}
 assert.equal(fromEmployeeView(employeeView(m,clerk,'till',2),[]).storeBook.length,3)
 assert.equal(employeeView(m,{...clerk,permissions:['stock']},'till',2).storeBook,undefined)
})
test('batch transfers validate every product before changing stock and preserve invoice prices',()=>{
 const goods=['a','b'].map(key=>stamp('product',{...product,key,open:10000}))
 const first=stamp('storeBook',{businessDay:'2026-12-20',kind:'opening',name:'بداية',note:'',amount:0})
 const model=project([...goods,first])
 const items=goods.map(p=>storeTransfer(model.goods.get(p.key),2000,false))
 const invoice=stamp('storeBook',{kind:'supply',businessDay:first.businessDay,note:'',name:'توريد',items,amount:9200})
 assert.ok(valid(invoice))
 assert.equal(valid({...invoice,items:[items[0],items[0]]}),false)
 assert.equal(valid({...invoice,amount:1}),false)
 assert.throws(()=>appendEvent(model,{...invoice,items:[items[0],{...items[1],qty:11000,amount:25300}],amount:29900}),/المخزن/)
 assert.equal(model.goods.get('a').stock,10000)
 assert.equal(model.storeBook.length,1)
 appendEvent(model,invoice)
 assert.equal(model.goods.get('a').stock,8000)
 assert.equal(model.goods.get('b').stock,8000)
 assert.equal(model.storeBook[1].items[1].price,2300)
 assert.equal(storeStatement(model.storeBook).balance,9200)
 assert.equal(model.journal.length,0)
})
test('supply edits change just the difference, protect lots, reject stale revisions and enforce staff rights',()=>{
 const goods=['a','b'].map(key=>stamp('product',{...product,key,open:10000,expiry:'2028-04-01'}))
 const base={businessDay:'2026-12-20',note:'',name:'توريد'}
 const first=stamp('storeBook',{...base,kind:'opening',amount:0})
 const model=project([...goods,first])
 const before=structuredClone(model.goods.get('a').lots)
 const items=goods.map(p=>storeTransfer(model.goods.get(p.key),2000,false))
 const invoice=stamp('storeBook',{...base,kind:'supply',items,amount:9200})
 appendEvent(model,invoice)
 const edit=stamp('storeBook',{...invoice,rev:invoice.id,items:[{...items[0],qty:3000,amount:6900}],amount:6900})
 const cancel=stamp('storeBook',{...base,kind:'supply',cancelled:true,rev:edit.id,amount:0,note:'خطأ'})
 const clerk={key:'clerk',active:true,role:'employee',name:'موظف',permissions:['stock','storeBook']}
 const view=employeeView(model,clerk,'d',3)
 assert.equal(view.storeBook[1].allocations[0][0].value,0)
 const limited=fromEmployeeView(view,[])
 appendEvent(limited,{...edit,actor:'clerk'})
 assert.equal(limited.goods.get('a').stock,7000)
 assert.equal(limited.goods.get('b').stock,10000)
 appendEvent(limited,{...cancel,actor:'clerk'})
 assert.equal(limited.goods.get('a').stock,10000)
 for(const right of ['storeBook','stock']){
  const restricted=fromEmployeeView(employeeView(model,{...clerk,permissions:[right]},'d',3),[])
  assert.throws(()=>appendEvent(restricted,{...edit,actor:'clerk'}))
 }
 appendEvent(model,edit)
 assert.equal(model.storeBook[1].invoiceId,invoice.id)
 assert.equal(storeStatement(model.storeBook).balance,6900)
 assert.throws(()=>appendEvent(model,edit),/جهاز آخر/)
 const reduced=stamp('storeBook',{...edit,rev:edit.id,items:[items[0]],amount:4600})
 appendEvent(model,reduced)
 assert.equal(model.goods.get('a').stock,8000)
 const reverse=stamp('storeBook',{...cancel,rev:reduced.id})
 appendEvent(model,reverse)
 assert.deepEqual(model.goods.get('a').lots,before)
 assert.equal(model.goods.get('b').stock,10000)
 assert.equal(storeStatement(model.storeBook).balance,0)
 assert.equal(model.storeBook[1].cancelled,true)
 assert.throws(()=>appendEvent(model,{...reverse,rev:reverse.id}),/إلغاء/)
 const sale=stamp('storeBook',{...base,kind:'shift',amount:10})
 assert.throws(()=>project([...goods,first,invoice,edit,sale,cancel]),/أكبر/)
})
test('store appearance survives a rename, follows the staff view and excludes invalid logo sources',()=>{
 const appearance={primary:'#117755',sidebar:'#102d61',logo:'data:image/png;base64,iVBORw0KGgoAAA=='}
 const branding=stamp('shop',{name:'متجري',owner:'المدير',appearance})
 const rename=stamp('shop',{name:'متجر جديد',owner:'المدير'})
 assert.ok(valid(branding)&&valid(rename))
 const m=project([branding,rename])
 assert.deepEqual(m.shop.appearance,appearance)
 assert.equal(m.shop.name,rename.name)
 assert.ok(!JSON.stringify(m.audit).includes('base64'))
 const clerk={active:true,role:'cashier',key:'cashier'}
 const view=employeeView(m,clerk,'till',1)
 assert.deepEqual(fromEmployeeView(view,[]).shop.appearance,appearance)
 for(const fields of [{primary:'blue'},{sidebar:'#fff;display:none'},{logo:'https://example.com/mark.png'},{logo:'data:image/svg+xml;base64,AAA='},{logo:'data:image/webp;base64,UklGR'+'A'.repeat(65536)}]){
  const bad={...branding,appearance:{...appearance,...fields}}
  assert.equal(valid(bad),false)
  assert.throws(()=>project([bad]))
 }
})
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
 const period=partyStatement(m.journal,customer,day(second),day(second))
 assert.deepEqual(period.entries.map(e=>[e.row.id,e.change,e.balance]),[[refund.id,-100,0],[payment.id,-50,100],[cash.id,0,150]])
 assert.deepEqual([period.opening,period.netTotal,period.netCash,period.balance],[150,0,150,0])
 const all=partyStatement(m.journal,customer)
 assert.equal(all.entries.length,5)
 assert.equal(all.balance,-200)
 assert.equal(all.balance,m.people.get('c').balance-m.people.get('c').advance)
 assert.equal(partyStatement(m.journal,customer,'2030-01-01').opening,-200)
 assert.deepEqual(partyStatement(m.journal,{...customer,key:'unknown'}).entries,[])
 assert.deepEqual(m.journal.map(r=>r.id),ids)
})
test('supplier ledger separates purchases, repayments, cash refunds, advances and opening debt',()=>{
 const vendor=stamp('party',{kind:'supplier',key:'s',name:'مورد',phone:''})
 const other=stamp('party',{...vendor,key:'s2'})
 const first=new Date(2025,5,4,23,55).getTime(),second=new Date(2025,5,5,0,1).getTime()
 const buy={...stamp('buy',{party:'s',lines:[{...item,qty:4000,price:2500}],paid:4000}),time:first}
 const pay={...stamp('payment',{party:'s',amount:3000}),time:second}
 const back={...stamp('refund',{original:buy.id,items:[{index:0,before:0,qty:2000}],paid:2000,amount:5000,reason:'مرتجع جزئي'}),time:second+1}
 const events=[product,customer,sale,vendor,other,buy,pay,back,stamp('buy',{...buy,party:'s2',paid:10000})]
 const m=project(events)
 const result=partyStatement(m.journal,vendor)
 assert.deepEqual(result.entries.map(e=>[e.row.id,e.change,e.balance]),[[back.id,-3000,0],[pay.id,-3000,3000],[buy.id,6000,6000]])
 assert.equal(result.balance,m.people.get('s').balance)
 assert.deepEqual([result.netTotal,result.netCash],[5000,5000])
 assert.equal(result.entries.reduce((v,e)=>v+e.row.cash,0),-5000)
 const period=partyStatement(m.journal,vendor,day(second),day(second))
 assert.deepEqual([period.opening,period.netTotal,period.netCash,period.balance],[6000,-5000,1000,0])
 const totals=supplierTotals(m.journal,m.people)
 assert.equal(totals.size,2)
 assert.deepEqual(totals.get('s'),{purchases:5000,paid:5000})
 assert.deepEqual(totals.get('s2'),{purchases:10000,paid:10000})
 const clerk={key:'worker',active:true,role:'employee',permissions:['suppliers']}
 const limited=fromEmployeeView(employeeView(m,clerk,'till',1),[])
 assert.equal(limited.people.has('c'),false)
 assert.equal(partyStatement(limited.journal,vendor).netCash,5000)
 assert.deepEqual(supplierTotals(limited.journal,limited.people),totals)
 const customerOnly=employeeView(m,{...clerk,permissions:['customers']},'till',2)
 assert.equal(customerOnly.journal.some(r=>r.party==='s'),false)
 assert.equal(customerOnly.parties.some(p=>p.kind==='supplier'),false)
 const extra=project([...events,stamp('payment',{party:'s',amount:800})])
 assert.equal(partyStatement(extra.journal,vendor).balance,-800)
 assert.equal(extra.people.get('s').advance,800)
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
 const post=(events,since=0,auth=key,storeId='',invoiceCorrections=false)=>fetch('http://127.0.0.1:'+server.address().port+'/sync',{method:'POST',headers:{Authorization:'Bearer '+auth},body:JSON.stringify({events,since,storeId,invoiceCorrections})})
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
  const cancel=stamp('invoiceTrash',{hidden:true,original:sale.id,rev:sale.id,reason:'تصحيح'})
  const change=events=>post(events,203,key,data.store,true)
  assert.equal((await change([cancel])).status,200)
  assert.equal((await post([],203)).status,409)
  assert.equal((await change([stamp('invoiceTrash',cancel)])).status,409)
  assert.equal((await (await change([cancel])).json()).rows.length,1)
  const restored=stamp('invoiceTrash',{...cancel,rev:cancel.id,hidden:false})
  const results=await (await change([restored])).json()
  assert.equal(results.rows.length,2)
  assert.equal(project([product,customer,sale,...results.rows.map(r=>r.event)]).goods.get('p').stock,500)
 }finally{
  if(server.listening){server.close();await once(server,'close')}
  rmSync(folder,{recursive:true,force:true})
 }
})
