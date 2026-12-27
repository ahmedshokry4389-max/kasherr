import {createRequire} from 'node:module'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {makeServer} from '../server.js'
import {credentials,unlock,sign} from '../public/auth.js'
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright')
const dir=mkdtempSync(join(tmpdir(),'baqala-migrate-')),secret=randomUUID(),password=randomUUID()
const server=makeServer(dir,secret).listen(0,'127.0.0.1')
await once(server,'listening')
const url='http://127.0.0.1:'+server.address().port
const browser=await chromium.launch({channel:'msedge',headless:true})
const errors=[]
const device=randomUUID()
const legacy=(type,body)=>({...body,type,id:randomUUID(),time:Date.now()})
const item=legacy('product',{name:'منتج',unit:'قطعة',category:'بقالة',key:'p',cost:1000,price:1500,open:3000,code:'123',min:0})
const owner=legacy('staff',{key:'o',name:'مالك',role:'manager',active:true,rev:'',auth:await credentials(password)})
const login=await unlock(owner,password)
const open=await sign(legacy('open',{amount:10000,device}),login)
const sale=await sign(legacy('sale',{party:'',paid:1500,device,shift:open.id,lines:[{key:'p',name:item.name,unit:item.unit,cost:item.cost,price:item.price,qty:1000}]}),login)
const events=[item,await sign(owner,login),open,sale]
async function page(){
 const p=await browser.newPage()
 p.setDefaultTimeout(20000)
 p.on('pageerror',e=>errors.push(e.message))
 p.on('dialog',d=>d.accept())
 await p.goto(url+'/health')
 await p.evaluate(()=>localStorage.mode='live')
 return p
}
async function sync(p){
 await p.evaluate(async()=>{
   const db=await import('/storage.js')
   for(let k=0;k<40;k++){
     await db.sync(()=>{})
     if(!db.pending()&&db.status==='online')return
     await new Promise(r=>setTimeout(r,200))
   }
   throw Error(db.error||'still pending')
 })
}
async function enter(p){
 await p.fill('.login [name=password]',password)
 await p.click('.login button.primary')
 await p.waitForSelector('.metric')
}
try{
 const data=await (await fetch(url+'/sync',{method:'POST',headers:{Authorization:'Bearer '+secret},body:JSON.stringify({events:[],since:0})})).json()
 const old=await page()
 await old.evaluate(async previous=>{
   await new Promise((resolve,reject)=>{
    const req=indexedDB.open('baqala-v1',1)
    req.onupgradeneeded=()=>req.result.createObjectStore('data')
    req.onerror=()=>reject(req.error)
    req.onsuccess=()=>{
     const tx=req.result.transaction('data','readwrite')
     tx.objectStore('data').put(previous,'live')
     tx.oncomplete=()=>{req.result.close();resolve()}
    }
   })
 },{device,events,cursor:0,config:{url,key:secret},storeId:data.store,held:[]})
 await old.goto(url)
 await enter(old);await sync(old)
 await old.reload();await enter(old)
 const backup=await old.evaluate(async()=>{
  const db=await import('/storage.js')
  return db.backupData()
 })
 assert.deepEqual(backup.events,events)
 assert.equal(await old.evaluate(async secret=>(await import('/storage.js')).state.config.key===secret,secret),false)
 const replacement=await page()
 await replacement.goto(url)
 await replacement.waitForSelector('.metric')
 await replacement.evaluate(async data=>(await import('/storage.js')).restore(data),backup)
 await replacement.reload();await enter(replacement)
 await replacement.click('nav [data-id=shifts]')
 await replacement.click('[data-a=tillReport]')
 await replacement.click('[data-a=remoteTill]')
 await replacement.fill('dialog [name=amount]','115')
 await replacement.fill('dialog [name=note]','تبديل الجهاز')
 await replacement.click('dialog form button.primary')
 await replacement.waitForSelector('.tillSummary')
 await replacement.click('dialog [data-a=close]')
 await replacement.click('nav [data-id=settings]')
 await replacement.fill('[name=key]',secret)
 await replacement.click('[data-form=link] button')
 await replacement.waitForSelector('[data-a=devices]')
 await sync(replacement);await sync(old)
 assert.deepEqual(await old.evaluate(async()=>{
   const db=await import('/storage.js'),m=db.snapshot()
   return [m.active.size,m.shifts.size,m.products[0].stock,m.invoices.size,db.state.held.length]
 }),[0,1,2000,1,0])
 await replacement.click('[data-a=devices]')
 await replacement.click('[data-a=block]')
 await replacement.waitForSelector('[data-a=allow]')
 await sync(replacement)
 await old.reload()
 await old.waitForSelector('.login h1:has-text("تم فصل الجهاز")')
 assert.equal(await old.locator('nav').count(),0)
 await replacement.click('[data-a=allow]')
 await replacement.waitForSelector('[data-a=block]')
 await sync(replacement)
 await old.reload()
 await enter(old)
 await sync(old)
 assert.deepEqual(errors,[])
 console.log('v11 IndexedDB, original signatures, credential migration, restore to new device, remote drawer close, block and re-enable OK')
}finally{
 await browser.close();server.close();await once(server,'close')
 rmSync(dir,{recursive:true,force:true})
}
