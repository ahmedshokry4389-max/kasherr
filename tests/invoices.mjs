import {createRequire} from 'node:module'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import {mkdirSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {makeServer} from '../server.js'

const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright')
const dir=mkdtempSync(join(tmpdir(),'baqala-invoice-'))
const output=process.env.INVOICE_PREVIEW||dir
mkdirSync(output,{recursive:true})
const server=makeServer(dir,randomUUID()).listen(0,'127.0.0.1')
await once(server,'listening')
const browser=await chromium.launch({channel:'msedge',headless:true})
const page=await browser.newPage({viewport:{width:1366,height:960}})
page.setDefaultTimeout(12000)
const errors=[]
page.on('pageerror',e=>errors.push(e))
const click=s=>page.locator(s).first().click()
const button=a=>click('[data-a="'+a+'"]')
const nav=id=>click('nav [data-id="'+id+'"]')
const scan=async code=>{await page.fill('#query',code);await page.press('#query','Enter')}
const submit=()=>click('#modal form button:not([type=button])')
const paid=async amount=>{
 await button('checkout')
 if(amount!=null)await page.fill('#modal [name=paid]',amount)
 await submit()
 await page.waitForSelector('.receipt.invoice')
}
const close=()=>click('#modal .actions [data-a=close]')
const headers=()=>page.locator('.invoiceItems th').allTextContents()
async function pdf(name,options){
 await page.evaluate(()=>document.fonts.ready.then(()=>true))
 const title=await page.title()
 const data=await page.pdf({path:join(output,name+'.pdf'),...options})
 await page.waitForSelector('#invoicePrint',{state:'detached'})
 assert.equal(await page.title(),title)
 const n=data.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length
 console.log(name,n,'page(s)')
 return n
}
try{
 await page.goto('http://127.0.0.1:'+server.address().port)
 await page.evaluate(()=>navigator.serviceWorker.ready.then(()=>true))
 // A fresh store has no stock. Create only the rows this test needs.
 await page.waitForSelector('.metric')
 await page.evaluate(async()=>{
   const db=await import('/storage.js')
   const {stamp}=await import('/model.js')
   const lines=[
     ['1003','لبن كامل الدسم',4600],['1004','أرز مصري ١ كجم',3800,'2004'],
     ['1005','مكرونة',1900],['1009','مياه معدنية',1000,'2009'],
     ['1010','عصير مانجو',2400],['1013','تفاح أحمر',6500]
   ]
   for(const [code,name,price,packCode] of lines){
     await db.add(stamp('product',{key:code,name,code,price,cost:700,min:0,open:120000,
       unit:code==='1013'?'كجم':'قطعة',category:'بقالة',...(packCode?{packSize:12,packCode}:{})}))
   }
   await db.add(stamp('party',{kind:'customer',name:'عميل',phone:'',key:'customer'}))
 })
 await page.reload()
 await page.waitForSelector('.metric')
 await page.evaluate(()=>{
   window.addEventListener('beforeprint',()=>{
     const invoice=document.querySelector('#invoicePrint')
     window.printCheck=[document.title,invoice?.querySelector('h2')?.textContent,invoice?.querySelectorAll('tbody tr').length,!!invoice?.querySelector('.actions')]
   })
 })
 await nav('sale')
 await scan('2004');await scan('2004')
 await scan('2009');await scan('1010');await scan('1010');await scan('1005')
 const credit='[data-a=payment][data-id=credit]',cash='[data-a=payment][data-id=cash]'
 assert.equal(await page.getAttribute(cash,'aria-pressed'),'true')
 await click(credit)
 assert.equal(await page.isDisabled('[data-a=checkout]'),true)
 await page.selectOption('#partySelect',{index:1})
 await button('hold')
 assert.equal(await page.getAttribute(cash,'aria-pressed'),'true')
 await button('held')
 assert.match(await page.innerText('.savedDraft'),/آجل/)
 await button('resume')
 assert.equal(await page.getAttribute(credit,'aria-pressed'),'true')
 assert.equal(await page.inputValue('#partySelect'),'customer')
 await page.screenshot({path:join(output,'credit-sale.png')})
 await button('checkout')
 assert.equal(await page.inputValue('[name=paid]'),'0')
 assert.match(await page.innerText('#creditDue'),/1,099\.00/)
 for(const value of ['','-1','1099','1100','0.001']){
   await page.fill('[name=paid]',value)
   assert.ok(await page.locator('[name=paid]:invalid').count())
 }
 await page.fill('[name=paid]','1000')
 assert.match(await page.innerText('#creditDue'),/99\.00/)
 await page.screenshot({path:join(output,'credit-checkout.png')})
 await close()
 await paid('1000')
 assert.match(await page.innerText('.invoiceMeta'),/آجل/)
 assert.equal(await page.innerText('.invoice h2'),'فاتورة')
 assert.deepEqual(await headers(),['الصنف','الكمية','سعر الكرتونة','سعر القطعة','الإجمالي'])
 const cells=await page.locator('.invoiceItems tbody tr').evaluateAll(rows=>rows.map(row=>Array.from(row.cells,c=>c.innerText)))
 assert.deepEqual(cells[0].slice(0,2),['أرز مصري ١ كجم','2 كرتونة'])
 assert.deepEqual(cells[2].slice(0,2),['عصير مانجو','2 قطعة'])
 assert.deepEqual(cells.map(r=>r.slice(2)),[['456.00','—','912.00'],['120.00','—','120.00'],['—','24.00','48.00'],['—','19.00','19.00']])
 assert.deepEqual(await page.locator('.invoiceSummary bdi').allTextContents(),['1,000.00','99.00','1,099.00'])
 assert.equal(await pdf('invoice',{format:'A4'}),1)
 assert.deepEqual(await page.evaluate(()=>window.printCheck),['فاتورة','فاتورة',4,false])
 for(const width of [80,58])assert.equal(await pdf('invoice-'+width,{width:width+'mm',height:'220mm'}),1)
 await page.locator('#modal').screenshot({path:join(output,'screen.png')})
 await page.setViewportSize({width:360,height:800})
 await page.waitForTimeout(250)
 assert.ok(await page.evaluate(()=>document.querySelector('#modal').scrollWidth<=document.querySelector('#modal').clientWidth))
 await page.locator('#modal').screenshot({path:join(output,'mobile.png')})
 await page.setViewportSize({width:1366,height:960})
 await close()
 await nav('buy')
 await scan('2009')
 await page.check('[name=purchaseUnit][value=carton]')
 await submit()
 await page.fill('[data-price]','83.25');await page.press('[data-price]','Tab')
 await paid()
 assert.deepEqual(await headers(),['الصنف','الكمية','سعر الكرتونة','الإجمالي'])
 assert.match(await page.innerText('.invoiceItems'),/83.25/)
 await close()
 await nav('sale');await scan('1003')
 assert.equal(await page.getAttribute(cash,'aria-pressed'),'true')
 await page.selectOption('#partySelect',{index:1})
 await paid()
 assert.match(await page.innerText('.invoiceMeta'),/نقدي/)
 assert.equal(await page.evaluate(async()=> (await import('/storage.js')).snapshot().people.get('customer').balance),9900)
 assert.deepEqual(await headers(),['الصنف','الكمية','سعر القطعة','الإجمالي'])
 await close()
 // Reprint the original after a price change. Also check long, multi-page invoices.
 await page.evaluate(async()=>{
   const db=await import('/storage.js')
   const {stamp}=await import('/model.js')
   const p=db.snapshot().products.find(item=>item.code==='1004')
   await db.add(stamp('product',{key:p.key,unit:p.unit,name:p.name,code:p.code,category:p.category,packSize:12,packCode:p.packCode,packPrice:99000,cost:p.cost,price:p.price,min:p.min,open:0}))
 })
 const original=await page.evaluate(async()=> (await import('/storage.js')).snapshot().journal.find(r=>r.lines?.length===4).id)
 await page.reload()
 await click('main [data-a=receipt][data-id="'+original+'"]')
 assert.match(await page.innerText('.invoiceItems'),/456.00/)
 await page.evaluate(()=>{
   const body=document.querySelector('.invoiceItems tbody')
   const rows=[...body.children]
   for(let i=0;i<12;i++)for(const row of rows)body.append(row.cloneNode(true))
   body.lastElementChild.cells[0].textContent='آخر صنف في الفاتورة'
 })
 assert.ok(await pdf('long',{format:'A4'})>=2)
 await close()
 await nav('sale');await scan('1013')
 await page.fill('[data-qty]','0.5');await page.press('[data-qty]','Tab')
 await paid()
 assert.deepEqual(await headers(),['الصنف','الكمية','سعر الوحدة','الإجمالي'])
 assert.match(await page.innerText('.invoiceItems'),/32.50/)
 await close()
 await page.setViewportSize({width:360,height:800})
 await scan('1003');await click(credit);await page.selectOption('#partySelect','customer')
 await page.locator('#basket').screenshot({path:join(output,'credit-mobile.png')})
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 await paid()
 assert.deepEqual(await page.locator('.invoiceSummary bdi').allTextContents(),['0.00','46.00','46.00'])
 const balances=await page.evaluate(async()=>{
   const m=(await import('/storage.js')).snapshot()
   return [m.people.get('customer').balance,m.journal[0].cash]
 })
 assert.deepEqual(balances,[14500,0])
 await close()
 await page.setViewportSize({width:1366,height:960})
 console.log('Credit, partial and full debt, cash, held drafts and balances OK')
 // A numeric stock unit on an older item must never appear on a carton line.
 await page.evaluate(async()=>{
   const db=await import('/storage.js')
   const {stamp,invoiceLine}=await import('/model.js')
   const product=stamp('product',{key:'case',name:'اختبار',code:'00988',unit:'500',packSize:12,packPrice:120000,category:'تجربة',cost:5000,price:10000,min:0,open:100000})
   let rejected=false
   try{await db.add(product)}catch{rejected=true}
   if(!rejected)throw Error('Numeric stock unit accepted')
   const sale=stamp('sale',{lines:[invoiceLine(product,true,true,5000)],paid:600000,party:''})
   delete product.v
   delete sale.v
   await db.update(s=>s.events.push(product,sale))
 })
 await page.reload()
 await click('main [data-a=receipt]')
 const carton=await page.locator('.invoiceItems tbody td').allTextContents()
 assert.deepEqual(carton,['اختبار','5 كراتين','1,200.00','6,000.00'])
 assert.equal(await pdf('carton',{format:'Letter'}),1)
 await close()
 await nav('customers')
 await page.fill('#query','عميل')
 await click('td:last-child [data-a=statement]')
 const rows=page.locator('.historyRows tbody tr')
 assert.equal(await rows.count(),3)
 assert.deepEqual(await page.locator('.historyRows td:nth-child(6) bdi').allTextContents(),['145.00','99.00','99.00'])
 assert.match(await rows.nth(1).innerText(),/بيع نقدي/)
 assert.match(await rows.first().innerText(),/\d{4}-\d\d-\d\d/)
 assert.match(await rows.first().innerText(),/\d\d:\d\d/)
 await click('.historyRows [data-a=receipt]')
 await page.waitForSelector('.invoice')
 await close()
 await button('pay')
 await page.fill('dialog [name=amount]','25')
 await submit()
 await page.waitForSelector('#modal',{state:'hidden'})
 assert.equal(await rows.count(),4)
 assert.match(await rows.first().innerText(),/سداد/)
 assert.equal(await page.innerText('.historyTotals div:last-child bdi'),'120.00')
 await page.screenshot({path:join(output,'customer.png')})
 await page.setViewportSize({width:360,height:800})
 await page.waitForFunction(()=>document.querySelector('#side').getBoundingClientRect().left>=innerWidth)
 await button('historyBack')
 assert.ok(await page.evaluate(()=>document.querySelector('.customerList .scroll').scrollWidth<=document.querySelector('.customerList').clientWidth))
 await click('td:last-child [data-a=statement]')
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 await page.screenshot({path:join(output,'customer-mobile.png'),fullPage:true})
 await page.setViewportSize({width:1366,height:960})
 await button('historyBack')
 assert.equal(await page.inputValue('#query'),'عميل')
 await page.evaluate(async()=>{
   const db=await import('/storage.js')
   const {stamp,invoiceLine}=await import('/model.js')
   const product=db.snapshot().goods.get('1005')
   await db.update(s=>{
     for(let i=0;i<51;i++)s.events.push({...stamp('sale',{party:'customer',lines:[invoiceLine(product,false,true)],paid:1900}),time:new Date(2021,4,1,12,i).getTime()})
   })
 })
 await page.reload()
 await nav('customers');await button('statement')
 assert.equal(await rows.count(),50)
 await button('historyPage')
 assert.equal(await rows.count(),5)
 await page.evaluate(()=>window.addEventListener('beforeprint',()=>{window.historyPrinted=document.querySelectorAll('.historyRows tbody tr').length}))
 assert.ok(await pdf('customer-statement',{format:'A4'})>1)
 assert.equal(await page.evaluate(()=>window.historyPrinted),55)
 await page.waitForFunction(()=>document.querySelectorAll('.historyRows tbody tr').length===5)
 await page.fill('[name=historyFrom]','2021-05-01')
 await page.fill('[name=historyTo]','2021-05-01')
 assert.equal(await page.innerText('.historyRows h2 .pill'),'51')
 await page.fill('[name=historyFrom]','2021-05-02')
 assert.ok(await page.isVisible('#historyResults .error'))
 await button('historyReset')
 assert.equal(await page.innerText('.historyRows h2 .pill'),'55')
 console.log('Customer history, payments, receipt, date range, pagination, print and mobile OK')
 assert.deepEqual(errors,[])
 console.log('Invoice print, mobile, unit-specific prices, historic reprint and pagination OK')
}catch(e){
 console.log((await page.innerText('body')).slice(-500))
 await page.screenshot({path:join(output,'fail.png')})
 throw e
}finally{
 await browser.close()
 server.close()
 await once(server,'close')
 rmSync(dir,{recursive:true,force:true})
}
