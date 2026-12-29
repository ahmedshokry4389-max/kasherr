import {createRequire} from 'node:module'
import {once} from 'node:events'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {makeServer} from '../server.js'
import {uid,stamp} from '../public/model.js'
import {credentials,unlock,sign} from '../public/auth.js'
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright')
const dir=mkdtempSync(join(tmpdir(),'baqala-live-')),secret=uid()
const server=makeServer(dir,secret).listen(0,'127.0.0.1')
await once(server,'listening')
const url='http://127.0.0.1:'+server.address().port
const browser=await chromium.launch({channel:'msedge',headless:true})
const errors=[]
async function page(hosted=false){
  const p=await browser.newPage({serviceWorkers:hosted?'block':'allow',viewport:{width:390,height:844}})
  p.setDefaultTimeout(30000)
  p.on('pageerror',err=>errors.push(err.message))
  await p.addInitScript(()=>localStorage.setItem('mode','demo'))
  if(hosted){
    // Render a secure non-loopback origin, with all requests handled by the fixture.
    await p.route('**/*',async route=>{
      const r=route.request()
      const target=url+new URL(r.url()).pathname
      const response=await p.request.fetch(target,{method:r.method(),headers:r.headers(),data:r.postDataBuffer()||undefined})
      await route.fulfill({response})
    })
  }
  await p.goto(hosted?'https://shop.test/':url)
  return p
}
async function login(p,name,password){
  const form=p.locator('[data-form="employeeLogin"]')
  await form.locator('[name="username"]').fill(name)
  await form.locator('[name="password"]').fill(password)
  await form.locator('.primary').click()
}
const read=p=>p.evaluate(async()=>{
  const db=await import('/storage.js')
  return [db.mode,!!db.state.config,db.snapshot().products.length,db.snapshot().staff.size,db.pending(),db.snapshot().products[0]?.stock]
})
try{
  const owner=await page(true)
  await owner.waitForSelector('[data-form=employeeLogin]')
  assert.deepEqual(await read(owner),['live',false,0,0,0,undefined])
  assert.equal(await owner.locator('nav,.pick,.metric,.demo').count(),0)
  assert.equal(await owner.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
  await owner.locator('summary').click()
  await owner.locator('[name=key]').fill(secret)
  await owner.locator('[data-form=pair] button').click()
  await owner.waitForSelector('[data-a=staff]')
  const adminToken=await owner.evaluate(async()=>(await import('/storage.js')).state.config.key)
  const password=uid(),adminPassword=uid()
  const admin=stamp('staff',{key:'owner',role:'manager',active:true,name:'المدير',auth:await credentials(adminPassword),rev:''})
  const cashier=stamp('staff',{key:'seller',role:'cashier',active:true,name:'سلمى',auth:await credentials(password),rev:''})
  const session=await unlock(admin,adminPassword)
  async function push(events=[]){
    const res=await fetch(url+'/sync',{method:'POST',headers:{Authorization:'Bearer '+adminToken,'Content-Type':'application/json'},body:JSON.stringify({since:0,events})})
    assert.equal(res.status,200)
    return res.json()
  }
  await push([stamp('product',{key:'food',name:'سكر',unit:'قطعة',category:'بقالة',price:2500,cost:1700,open:8000,min:1000,code:'735'}),
    await sign(admin,session),await sign(cashier,session)])
  const screen=await page(true)
  await login(screen,'سلمى','incorrect')
  await screen.waitForSelector('#loginError:not(:empty)')
  assert.deepEqual(await read(screen),['live',false,0,0,0,undefined])
  assert.equal((await push()).devices.length,1)
  await login(screen,'سلمى',password)
  await screen.waitForSelector('[data-a=openTill]')
  assert.equal(await screen.locator('nav [data-id=settings],nav [data-id=team],nav [data-id=accounts]').count(),0)
  assert.deepEqual(await read(screen),['live',true,1,1,0,8000])
  await screen.locator('[data-a=logout]').first().click()
  await login(screen,'المدير',adminPassword)
  await screen.waitForSelector('.metric')
  assert.equal(await screen.locator('nav [data-id=team]').count(),1)
  assert.equal((await push()).devices.length,2)
  console.log('Empty hosted store, owner setup, incorrect login, restricted cashier and admin switch passed')
  const p=await page()
  await p.setViewportSize({width:1366,height:850})
  await p.evaluate(async()=>{await navigator.serviceWorker.ready})
  await p.click('[data-a=staffSignIn]')
  await login(p,'سلمى',password)
  await p.waitForSelector('[data-a=openTill]')
  await p.context().setOffline(true)
  await p.reload()
  await login(p,'سلمى',password)
  await p.click('[data-a=openTill]')
  await p.fill('dialog input[name=amount]','10')
  await p.click('dialog form .primary')
  await p.waitForSelector('dialog',{state:'hidden'})
  await p.click('nav [data-id=sale]')
  await p.click('#query');await p.click('.pick')
  await p.click('[data-a=checkout]')
  await p.click('dialog form .primary')
  await p.waitForSelector('.receipt')
  assert.deepEqual(await read(p),['live',true,1,1,2,7000])
  await p.reload()
  await login(p,'سلمى',password)
  await p.click('#query');await p.waitForSelector('.pick')
  assert.deepEqual(await read(p),['live',true,1,1,2,7000])
  await p.context().setOffline(false)
  const until=Date.now()+40000
  while((await read(p))[4]){
    if(Date.now()>until)throw Error(await p.evaluate(async()=>{
      const db=await import('/storage.js')
      return [db.status,db.error,db.state.held.length,db.pending()].join(' ')
    }))
    await p.waitForTimeout(200)
  }
  assert.deepEqual(await read(p),['live',true,1,1,0,7000])
  assert.equal((await push()).rows.filter(r=>r.event.type==='sale').length,1)
  await push([await sign(stamp('staff',{...cashier,rev:cashier.id,role:'employee',permissions:['shifts']}),session)])
  await p.evaluate(()=>window.dispatchEvent(new Event('online')))
  await p.waitForSelector('[data-form=employeeLogin]')
  await p.reload()
  await login(p,'سلمى',password)
  await p.waitForSelector('nav [data-id=shifts]')
  assert.equal(await p.locator('nav [data-id=sale]').count(),0)
  assert.deepEqual(errors,[])
  console.log('Offline authentication, pending sale across reload, automatic sync and permission refresh passed')
}finally{
  await browser.close()
  const closed=once(server,'close')
  server.close()
  await closed
  rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:150})
}
