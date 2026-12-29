import {createRequire} from 'node:module'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {makeServer} from '../server.js'

const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright')
const dir=mkdtempSync(join(tmpdir(),'baqala-units-'))
const server=makeServer(dir,randomUUID()).listen(0,'127.0.0.1')
await once(server,'listening')
const browser=await chromium.launch({channel:'msedge',headless:true})
const page=await browser.newPage({viewport:{width:1366,height:765}})
page.setDefaultTimeout(12000)
const errors=[]
page.on('pageerror',e=>errors.push(e))
const nav=k=>page.click('nav [data-id="'+k+'"]')
const close=()=>page.click('dialog [data-a=close]')
const shot=async name=>{
 if(process.env.UNIT_PREVIEW)await page.screenshot({path:join(process.env.UNIT_PREVIEW,name+'.png')})
}
try{
 await page.addInitScript(()=>localStorage.mode='live')
 await page.goto('http://127.0.0.1:'+server.address().port)
 await page.waitForSelector('.metric')
 const original=await page.evaluate(async()=>{
   const db=await import('/storage.js')
   const product={type:'product',id:'item',key:'p',name:'عبوة 500 مل',code:'12121',category:'بقالة',unit:'500',
     packSize:12,packCode:'11111',packCost:105000,price:10000,cost:8750,open:129000,min:5000,time:Date.now()-2000}
   const buy={type:'buy',id:'order',time:Date.now()-1000,party:'',paid:35000,
     lines:[{key:'p',name:product.name,qty:4000,price:8750,cost:8750,unit:'500'}]}
   await db.update(s=>s.events.push(product,buy))
   return db.getEvents()
 })
 await page.reload()
 await nav('returns')
 await page.click('[data-a=refund]')
 assert.match(await page.innerText('.refundLine small'),/متاح للإرجاع 4 قطع/)
 assert.doesNotMatch(await page.innerText('.refundLine small'),/500/)
 await page.click('[data-a=allBack]')
 await page.fill('[name=reason]','استرجاع')
 await page.click('dialog form button.primary')
 await page.waitForSelector('.invoiceItems')
 assert.deepEqual(await page.locator('.invoiceItems tbody td').allTextContents(),['عبوة 500 مل','4 قطع','87.50','350.00'])
 assert.match(await page.innerText('.invoiceItems thead'),/سعر القطعة/)
 await shot('refund')
 await page.evaluate(()=>window.addEventListener('beforeprint',()=>{
   window.printedRow=Array.from(document.querySelectorAll('#invoicePrint tbody td'),c=>c.textContent)
 }))
 await page.pdf({format:'A4'})
 assert.deepEqual(await page.evaluate(()=>window.printedRow),['عبوة 500 مل','4 قطع','87.50','350.00'])
 await close()
 for(const k of ['stock','counts']){
   await nav(k)
   const tr=page.locator('#results tbody tr').first()
   assert.equal(await tr.locator('td:first-child .stockPack').innerText(),'الكرتونة = 12 قطعة')
   assert.equal(await tr.locator('td:nth-child(4) .pill').innerText(),'129 قطعة')
   assert.equal(await tr.locator('td:nth-child(4) .stockPack').innerText(),'10 كراتين + 9 قطع')
   assert.match(await tr.locator('td:nth-child(2)').innerText(),/12121.*11111/s)
   await shot(k)
 }
 await page.click('[data-a=count]')
 assert.match(await page.innerText('dialog p'),/129 قطعة/)
 await close()
 await nav('buy')
 await page.click('#query');await page.click('.pick')
 assert.match(await page.innerText('.buyOptions'),/1,050.00/)
 await page.check('[name=purchaseUnit][value=carton]')
 await page.click('dialog form button.primary')
 assert.deepEqual(await page.locator('.lineUnit option').allTextContents(),['قطعة','كرتونة × 12'])
 assert.equal(await page.innerText('.equivalent'),'يعادل 12 قطعة')
 await page.fill('[data-qty]','2')
 await page.press('[data-qty]','Tab')
 assert.equal(await page.innerText('.equivalent'),'يعادل 24 قطعة')
 await page.selectOption('[data-unit]','single')
 assert.equal(await page.inputValue('[data-price]'),'87.5')
 await page.click('[data-a=hold]')
 await page.click('[data-a=held]')
 assert.match(await page.innerText('.savedDraft'),/2 قطعة/)
 await close()
 await nav('stock')
 await page.click('tbody [data-a=edit]')
 assert.equal(await page.inputValue('dialog [name=unit]'),'قطعة')
 assert.equal(await page.locator('dialog [name=unit]').isEditable(),false)
 await page.click('dialog form button.primary')
 await page.waitForSelector('dialog',{state:'hidden'})
 await page.reload()
 await page.waitForSelector('.metric')
 const {events,stock,unit,refund}=await page.evaluate(async()=>{
   const db=await import('/storage.js')
   const m=db.snapshot(),p=m.products[0]
   return {events:db.getEvents(),stock:p.stock,unit:p.unit,refund:m.journal.find(r=>r.type==='refund').id}
 })
 assert.deepEqual(events.slice(0,2),original)
 assert.equal(stock,129000)
 assert.equal(unit,'قطعة')
 await nav('reports')
 await page.locator('[data-a=receipt][data-id="'+refund+'"]').first().click()
 assert.equal(await page.innerText('.invoiceItems tbody td:nth-child(2)'),'4 قطع')
 await close()
 await nav('buy')
 await page.click('[data-a=held]')
 await page.click('[data-a=resume]')
 await page.click('[data-a=checkout]')
 await page.click('dialog form button.primary')
 assert.equal(await page.innerText('.invoiceItems tbody td:nth-child(2)'),'2 قطعة')
 assert.equal(await page.evaluate(async()=>(await import('/storage.js')).snapshot().products[0].stock),131000)
 assert.deepEqual(errors,[])
 console.log('Legacy unit in purchase, stock, counts, draft, refund, print and reprint OK')
}finally{
 await browser.close()
 server.close()
 await once(server,'close')
 rmSync(dir,{recursive:true,force:true})
}
