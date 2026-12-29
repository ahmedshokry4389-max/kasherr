import {createRequire} from 'node:module'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {makeServer} from '../server.js'
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright')
const dir=mkdtempSync(join(tmpdir(),'baqala-browser-')),secret=randomUUID()
const server=makeServer(dir,secret).listen(0,'127.0.0.1')
await once(server,'listening')
const url='http://127.0.0.1:'+server.address().port
const browser=await chromium.launch({channel:'msedge',headless:true})
const errors=[]
const click=(page,selector)=>page.locator(selector).first().click()
const nav=(p,k)=>click(p,'nav [data-id="'+k+'"]')
const submit=p=>click(p,'dialog form button:not([type=button])')
async function until(p,test){
 await p.waitForFunction(test,null,{timeout:9000})
}
async function device(){
 const p=await browser.newPage()
 p.setDefaultTimeout(12000)
 p.on('pageerror',err=>{errors.push(err);console.error(err)})
 await p.goto(url)
 await p.evaluate(async()=>await navigator.serviceWorker.ready.then(()=>true))
 await p.waitForSelector('.metric')
 await nav(p,'settings')
 await p.fill('[name=key]',secret)
 await click(p,'[data-form=link] button')
 await p.waitForSelector('[data-a=unlink]')
 return p
}
async function state(p){
 return p.evaluate(async()=>{
 const db=await import('/storage.js')
 const {project}=await import('/model.js')
 const m=project(db.getEvents())
 return [m.products[0]?.stock,m.journal.length,db.pending(),db.status]
 })
}
async function stockIs(p,expected){
 const until=Date.now()+35000
 while(Date.now()<until){
  const [stock,,pending]=await state(p)
  if(stock===expected&&pending===0)return
  await new Promise(r=>setTimeout(r,300))
 }
 throw Error('stock mismatch, expected '+expected)
}
async function sell(p){
 await nav(p,'sale')
 await p.fill('#query','901')
 await p.press('#query','Enter')
 await click(p,'[data-a=checkout]')
 await submit(p)
 await p.waitForSelector('.receipt')
 await click(p,'.actions [data-a=close]')
}
try{
 const a=await device()
 // Existing weight-based items must still sync and sell fractionally.
 await a.evaluate(async()=>{
   const db=await import('/storage.js')
   const {stamp,uid}=await import('/model.js')
   await db.add(stamp('product',{key:uid(),name:'برتقال',category:'فاكهة',unit:'كجم',code:'901',open:1000,min:0,cost:1500,price:2000}))
   await db.sync(()=>{})
 })
 await stockIs(a,1000)
 const b=await device()
 await stockIs(b,1000)
 console.log('Paired two isolated profiles',await state(a),await state(b))
 await Promise.all([a,b].map(async p=>{
  await p.context().setOffline(true)
  await p.reload()
  await sell(p)
  await p.reload()
  await p.waitForSelector('.metric')
  assert.deepEqual((await state(p)).slice(0,3),[0,1,1])
 }))
 console.log('Offline reload, checkout and local persistence OK')
 await Promise.all([a,b].map(p=>p.context().setOffline(false)))
 await Promise.all([a,b].map(p=>stockIs(p,-1000)))
 for(const p of [a,b])assert.deepEqual((await state(p)).slice(0,3),[-1000,2,0])
 console.log('Automatic reconciliation preserved two sales and flagged shortage')
 await nav(a,'counts')
 await click(a,'[data-a=count]')
 await submit(a)
 await stockIs(a,0)
 await nav(a,'buy')
 await click(a,'#query');await click(a,'.pick')
 await a.check('[name=purchaseUnit][value=single]')
 await submit(a)
 await click(a,'[data-a=checkout]')
 await submit(a)
 await a.waitForSelector('.receipt')
 await click(a,'.actions [data-a=close]')
 await stockIs(a,1000)
 await nav(a,'sale')
 await click(a,'[data-a=payment][data-id=partial]')
 await click(a,'[data-a=party]')
 await a.fill('dialog [name=name]','عميل')
 await submit(a)
 await a.waitForSelector('dialog',{state:'hidden'})
 await click(a,'#query');await click(a,'.pick')
 await a.fill('[data-qty]','0.5')
 await a.press('[data-qty]','Tab')
 await click(a,'[data-a=checkout]')
 await a.fill('dialog [name=paid]','2')
 assert.match(await a.innerText('#creditDue'),/8\.00/)
 await submit(a)
 await a.waitForSelector('.receipt')
 await click(a,'.actions [data-a=close]')
 await nav(a,'customers')
 await click(a,'[data-a=pay]')
 assert.equal(await a.inputValue('dialog [name=amount]'),'8')
 await submit(a)
 await a.waitForSelector('dialog',{state:'hidden'})
 await stockIs(a,500)
 for(const k of ['reports','accounts','help','suppliers','home'])await nav(a,k)
 await a.setViewportSize({width:390,height:844})
 await a.waitForTimeout(400)
 await a.screenshot({path:'test-results/mobile-live.png'})
 assert.ok(await a.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 await nav(b,'settings')
 await stockIs(b,500)
 const [download]=await Promise.all([
   b.waitForEvent('download',{timeout:30000}),
   b.locator('[data-a=backup]').click({timeout:30000})
 ])
 const path=await download.path()
 const c=await browser.newPage()
 await c.goto(url)
 await c.waitForSelector('.metric')
 await nav(c,'settings')
 await c.setInputFiles('#restore',path)
 await c.waitForSelector('#restore',{state:'detached'})
 assert.deepEqual((await state(c)).slice(0,2),(await state(b)).slice(0,2))
 assert.equal(await c.locator('[data-form=link]').count(),1)
 console.log('Backup restored in fresh browser without credentials')
 await a.setViewportSize({width:1366,height:900})
 await a.context().setOffline(true)
 await nav(a,'buy')
 await click(a,'[data-a=party]')
 await a.fill('dialog [name=name]','مورد الفاكهة');await submit(a)
 await a.waitForSelector('dialog',{state:'hidden'})
 await click(a,'#query');await click(a,'.pick')
 await a.check('[name=purchaseUnit][value=single]');await submit(a)
 await click(a,'[data-a=payment][data-id=credit]');await click(a,'[data-a=checkout]')
 const due=await a.innerText('#creditDue bdi')
 assert.equal(due,'15.00')
 await submit(a);await a.waitForSelector('.receipt');await click(a,'.actions [data-a=close]')
 await a.reload()
 await nav(a,'suppliers');await click(a,'[data-a=statement]')
 assert.equal(await a.innerText('.historyTotals div:last-child bdi'),due)
 await a.context().setOffline(false)
 await stockIs(a,1500);await stockIs(b,1500)
 await nav(b,'suppliers');await click(b,'[data-a=statement]')
 assert.equal(await b.innerText('.historyTotals div:last-child bdi'),due)
 await click(b,'[data-a=pay]');await submit(b)
 await b.waitForSelector('dialog',{state:'hidden'})
 await a.waitForFunction(()=>document.querySelector('.historyTotals div:last-child bdi')?.innerText==='0.00',null,{timeout:35000})
 assert.equal(await a.locator('.historyRows tbody tr').count(),2)
 console.log('Supplier debt and payment synced between devices after offline purchase')
 await a.context().setOffline(true)
 await nav(a,'sale');await click(a,'#query');await click(a,'.pick')
 await a.fill('#saleDiscount','2')
 await click(a,'[data-a=payment][data-id=card]')
 await click(a,'.finishSale');await submit(a);await a.waitForSelector('.receipt')
 assert.equal(await a.innerText('.invoiceTotal bdi'),'18.00')
 await a.context().setOffline(false)
 await stockIs(a,500);await stockIs(b,500)
 const payment=await b.evaluate(async()=>{
  const row=(await import('/storage.js')).snapshot().journal.find(r=>r.card)
  return [row.sum,row.cash,row.card,row.discount]
 })
 assert.deepEqual(payment,[1800,0,1800,200])
 console.log('Offline card sale and discount synced without cash entering the drawer')
 await click(a,'.actions [data-a=close]')
 await a.context().setOffline(true)
 await nav(a,'settings');await click(a,'[data-a=appearance]')
 await a.fill('[name=primary]','#6c34ad')
 await a.fill('[name=sidebar]','#301050')
 await a.setInputFiles('#logoFile',{name:'logo.png',mimeType:'image/png',buffer:await a.locator('.brand img').screenshot()})
 await a.waitForSelector('.brandPreview .customLogo')
 await submit(a);await a.waitForSelector('dialog',{state:'hidden'})
 await a.reload();await a.waitForSelector('.brand .customLogo')
 const saved=await a.getAttribute('.brand img','src')
 await a.context().setOffline(false)
 await b.waitForSelector('.brand .customLogo',{timeout:35000})
 assert.equal(await b.getAttribute('.brand img','src'),saved)
 assert.equal(await b.evaluate(()=>document.documentElement.style.getPropertyValue('--sidebar')),'#301050')
 assert.equal(await b.evaluate(()=>document.documentElement.style.getPropertyValue('--primary')),'#6c34ad')
 console.log('Custom colors and offline store logo synced between devices')
 assert.deepEqual(errors,[])
 console.log('Stock correction, restock, fractional sale, credit, payment and mobile width OK')
}catch(e){
 for(const ctx of browser.contexts())for(const p of ctx.pages()){
 console.log((await p.locator('body').innerText()).slice(-450));console.log(await state(p).catch(()=>null))
 }
 throw e
}finally{
 await browser.close()
 server.close()
 await once(server,'close')
 rmSync(dir,{recursive:true,force:true})
}
