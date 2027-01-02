import {createRequire} from 'node:module'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {makeServer} from '../server.js'
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright')
const dir=mkdtempSync(join(tmpdir(),'rayan-old-'))
const server=makeServer(dir,randomUUID()).listen(0,'127.0.0.1')
await once(server,'listening')
const browser=await chromium.launch({channel:'msedge',headless:true})
const page=await browser.newPage({viewport:{width:1366,height:850}})
page.setDefaultTimeout(7000)
page.on('pageerror',console.error)
const button=a=>page.locator('[data-a="'+a+'"]').first().click()
const submit=()=>page.click('#modal form button:not([type=button])')
try{
 await page.goto('http://127.0.0.1:'+server.address().port)
 await page.waitForSelector('.metric')
 await page.evaluate(async()=>{
  const db=await import('/storage.js'),{stamp}=await import('/model.js')
  await db.add(stamp('product',{key:'p',name:'أرز',unit:'قطعة',code:'1003',category:'بقالة',price:4600,cost:700,min:0,open:10000}))
  for(const kind of ['customer','supplier'])await db.add(stamp('party',{kind,key:kind,name:kind,phone:''}))
  await db.add(stamp('open',{amount:8000}))
 })
 await page.reload()
 for(const kind of ['customer','supplier']){
  const sale=kind==='customer'
  if(!sale)await page.setViewportSize({width:375,height:800})
  if(!sale)await page.click('.hamburger')
  await page.click('nav [data-id="'+kind+'s"]')
  if(!sale)await button('statement')
  await button('oldInvoice')
  assert.equal(await page.inputValue('#partySelect'),kind)
  for(const [key,value] of Object.entries({date:'2020-05-15',sum:sale?'45':'12',paid:'5'}))
   await page.fill('#oldFields [name='+key+']',value)
  await page.fill('#query','1003');await page.press('#query','Enter')
  if(!sale){
   await page.check('[name=purchaseUnit][value=single]')
   await page.fill('[name=count]','2')
   await submit()
  }
  await page.waitForSelector('[data-price]')
  await page.reload()
  if(!sale)await page.click('.hamburger')
  await page.click('nav [data-id="'+(sale?'sale':'buy')+'"]')
  await page.waitForSelector('#oldFields')
  assert.equal(await page.inputValue('#oldFields [name=paid]'),'5')
  await button('checkout')
  await submit()
  await page.waitForSelector('.receipt.invoice')
  assert.match(await page.innerText('.receipt.invoice'),/2020-05-15/)
  const result=await page.evaluate(async k=>{
   const m=(await import('/storage.js')).snapshot()
   return [m.people.get(k).balance,m.goods.get('p').stock,[...m.shifts.values()][0].expected]
  },kind)
  assert.deepEqual(result,[sale?4000:700,sale?9000:11000,8000])
  await page.click('#modal .actions [data-a=close]')
  console.log(kind,'passed')
 }
}catch(e){
 console.log((await page.innerText('body')).slice(-550))
 throw e
}finally{
 await browser.close()
 server.close()
 await once(server,'close')
 rmSync(dir,{recursive:true,force:true})
}
