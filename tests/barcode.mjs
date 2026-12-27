import {createRequire} from 'node:module'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {makeServer} from '../server.js'
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright')
const dir=mkdtempSync(join(tmpdir(),'baqala-scan-'))
const server=makeServer(dir,randomUUID()).listen(0,'127.0.0.1')
await once(server,'listening')
const browser=await chromium.launch({channel:'msedge',headless:true})
const errors=[]
const page=await browser.newPage({viewport:{width:1366,height:880}})
page.setDefaultTimeout(7500)
page.setDefaultNavigationTimeout(30000)
page.on('pageerror',e=>{errors.push(e);console.error(e)})
page.on('console',msg=>{if(msg.type()==='error')console.log(msg.text().slice(0,300))})
const click=s=>page.locator(s).first().click()
const nav=id=>click('nav [data-id='+id+']')
const value=s=>page.inputValue(s)
const fill=(name,v)=>page.fill('#modal [name='+name+']',String(v))
const save=async()=>{
 await click('#modal form button:not([type=button])')
 await page.waitForSelector('#modal',{state:'hidden'})
}
const scan=async code=>{await page.keyboard.type(code);await page.keyboard.press('Enter')}
const camera=async(selector='.scanBtn')=>{
 await click(selector)
 await page.waitForSelector('#scanner',{state:'detached'})
 assert.ok(await page.evaluate(()=>window.testTrack.readyState==='ended'))
}
const ean='4006381333931'
try{
 // A real EAN-13 pattern streamed via a canvas in place of a physical camera.
 // Neither the ZXing decoder nor the UI response is mocked.
 await page.addInitScript(code=>{
   const left=['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011']
   const right=left.map(bits=>[...bits].map(b=>b==='1'?'0':'1').join(''))
   const even=right.map(r=>[...r].reverse().join(''))
   const bits='101'+[...code.slice(1,7)].map((n,i)=>('LGLLGG'[i]==='L'?left:even)[n]).join('')+
     '01010'+[...code.slice(7)].map(n=>right[n]).join('')+'101'
   navigator.mediaDevices.getUserMedia=async()=>{
     if(window.denyCamera)throw new DOMException('permission denied','NotAllowedError')
     const canvas=document.createElement('canvas')
     canvas.width=800;canvas.height=500
     const ctx=canvas.getContext('2d')
     ctx.fillStyle='white'
     ctx.fillRect(0,0,800,500)
     const stream=canvas.captureStream(20)
     window.testTrack=stream.getVideoTracks()[0]
     const timer=setInterval(()=>{
       if(window.testTrack.readyState==='ended')return clearInterval(timer)
       ctx.fillStyle='white'
       ctx.fillRect(0,0,800,500)
       if(window.blankCamera)return
       ctx.fillStyle='black'
       for(let i=0;i<bits.length;i++)if(bits[i]==='1')ctx.fillRect(115+i*6,122,6,236)
     },60)
     return stream
   }
 },ean)
 await page.goto('http://127.0.0.1:'+server.address().port)
 await page.evaluate(async()=>await navigator.serviceWorker.ready.then(()=>true))
 await page.context().setOffline(true)
 await page.reload()
 await nav('stock')
 await camera()
 await page.waitForSelector('[name=code]')
 assert.equal(await value('[name=code]'),ean)
 await fill('name','بسكويت بالشوكولاتة')
 await page.selectOption('dialog [name=unit]','قطعة')
 await fill('price',15);await fill('cost',10);await fill('open',25)
 await fill('packSize',12)
 await page.evaluate(()=>window.denyCamera=true)
 await click('[data-a=scan][data-id=packCode]')
 await page.waitForSelector('#scanInput:focus')
 await scan('000123456789')
 await page.waitForSelector('#scanner',{state:'detached'})
 assert.equal(await value('[name=packCode]'),'000123456789')
 assert.equal(await value('[name=name]'),'بسكويت بالشوكولاتة')
 await page.press('[name=packCode]','Enter')
 assert.ok(await page.isVisible('#modal'))
 await page.evaluate(()=>window.denyCamera=false)
 await fill('code','')
 await camera('[data-a=scan][data-id=code]')
 assert.equal(await value('[name=code]'),ean)
 await page.screenshot({path:'test-results/barcode-product.png'})
 await save()
 console.log('Offline EAN-13 camera, product form, pack field, denied permission fallback OK')
 await nav('sale')
 await camera()
 assert.equal(await value('[data-qty]'),'1')
 await click('[data-a=inc]')
 await scan(ean)
 assert.equal(await value('[data-qty]'),'3')
 await scan('000123456789')
 assert.equal(await value('[data-unit="1"]'),'carton')
 assert.equal(await page.locator('.line').count(),2)
 assert.match(await page.innerText('.checkout'),/225.00/)
 await scan(ean.slice(0,11))
 assert.equal(await value('[name=code]'),ean.slice(0,11))
 await fill('name','منتج جديد')
 await page.selectOption('dialog [name=unit]','قطعة')
 await fill('price',12);await fill('cost',9);await fill('open',8)
 await save()
 assert.equal(await page.locator('.line').count(),3)
 assert.match(await page.innerText('.checkout'),/237.00/)
 await nav('buy')
 await scan('0000111')
 assert.equal(await value('[name=code]'),'0000111')
 await fill('name','صنف مشتريات')
 await page.selectOption('dialog [name=unit]','قطعة')
 await fill('cost',14);await fill('price',16)
 await click('[data-form=product] .primary')
 await page.waitForSelector('[data-form=purchaseChoice]')
 assert.equal(await page.locator('.line').count(),0)
 assert.equal(await page.isDisabled('[name=purchaseUnit][value=carton]'),true)
 await click('dialog [data-a=setupPack]')
 await fill('packSize',12)
 await click('[data-form=product] .primary')
 await page.waitForSelector('[data-form=purchaseChoice]')
 assert.equal(await page.isEnabled('[name=purchaseUnit][value=carton]'),true)
 assert.equal(await page.locator('[name=purchaseUnit]:checked').count(),0)
 await page.check('[name=purchaseUnit][value=single]')
 await save()
 assert.equal(await value('[data-qty]'),'1')
 assert.match(await page.innerText('.checkout'),/14.00/)
 console.log('Keyboard reader after basket clicks, piece/carton, exact match, new sale and purchase lines OK')
 await nav('stock')
 await camera()
 assert.equal(await value('#query'),ean)
 await page.fill('#query',ean.slice(0,11))
 await page.press('#query','Enter')
 assert.equal(await page.locator('#results tbody tr').count(),1)
 assert.match(await page.innerText('#results'),/منتج جديد/)
 await nav('counts')
 await scan('000123456789')
 assert.equal(await page.locator('#results tbody tr').count(),1)
 await nav('sale')
 await page.setViewportSize({width:390,height:844})
 await page.waitForTimeout(3800)
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 await page.screenshot({path:'test-results/barcode-sale-mobile.png'})
 await page.evaluate(()=>window.blankCamera=true)
 await click('.scanBtn')
 await page.waitForFunction(()=>document.querySelector('#scanner p')?.textContent.includes('وجّه'))
 await page.waitForTimeout(650)
 assert.ok(await page.isVisible('#scanner .preview'))
 await page.keyboard.press('Escape')
 await page.waitForSelector('#scanner',{state:'detached'})
 assert.ok(await page.evaluate(()=>window.testTrack.readyState==='ended'))
 await click('.scanBtn')
 await page.fill('#scanInput',ean)
 await page.evaluate(()=>window.blankCamera=false)
 await page.waitForFunction(()=>document.querySelector('#scanner p')?.textContent.includes('وجّه'))
 await page.waitForTimeout(550)
 await page.screenshot({path:'test-results/barcode-camera.png'})
 await page.fill('#scanInput','')
 await page.waitForSelector('#scanner',{state:'detached'})
 assert.equal(await value('[data-qty]'),'4')
 await click('[data-a=edit]')
 assert.ok(await page.evaluate(()=>document.querySelector('#modal').scrollWidth<=document.querySelector('#modal').clientWidth))
 assert.deepEqual(errors,[])
 console.log('Stock lookup, inventory, mobile layout, cancel, stream cleanup, no duplicate scans OK')
}catch(err){
 console.log((await page.innerText('body')).slice(-650))
 await page.screenshot({path:'test-results/barcode-fail.png'})
 throw err
}finally{
 await browser.close()
 server.close()
 await once(server,'close')
 rmSync(dir,{recursive:true,force:true})
}
