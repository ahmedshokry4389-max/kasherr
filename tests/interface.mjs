import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {once} from 'node:events'
import {readFileSync,mkdirSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {makeServer} from '../server.js'

const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright')
const dir=mkdtempSync(join(tmpdir(),'baqala-style-'))
const output=process.env.UI_PREVIEW
if(output)mkdirSync(output,{recursive:true})
const server=makeServer(dir,crypto.randomUUID()).listen(0,'127.0.0.1')
await once(server,'listening')
const browser=await chromium.launch({channel:'msedge',headless:true})
const page=await browser.newPage({viewport:{width:1366,height:850},reducedMotion:'reduce'})
const errors=[],overflow=[]
async function checkStockText(selector){
 const states=await page.locator(selector).evaluateAll(names=>names.map(el=>{
  const name=getComputedStyle(el),status=getComputedStyle(el,'::after')
  return [name.backgroundColor,status.backgroundColor,status.color===name.color,el.classList.contains('out'),name.color]
 }))
 assert.ok(states.length)
 for(const [bg,tag,same,out,color] of states){
  assert.deepEqual([bg,tag,same],['rgba(0, 0, 0, 0)','rgba(0, 0, 0, 0)',true])
  const [red,green]=color.match(/\d+/g).map(Number)
  assert.ok(out?red>green:green>red)
 }
}
page.on('pageerror',e=>errors.push(e.message))
const capture=async(name,fullPage=false)=>{
 if(output)await page.screenshot({path:join(output,name+'.png'),fullPage})
}
const nav=async id=>{
 if(await page.isVisible('.hamburger')&&!await page.isVisible('#side'))await page.click('.hamburger')
 await page.click('nav [data-id="'+id+'"]')
 assert.equal(await page.getAttribute('nav [aria-current]','data-id'),id)
}
async function checkTheme(pageId,night){
 const issues=await page.evaluate(({night,pageId})=>{
  const failures=[]
  if(document.documentElement.hasAttribute('data-night')!==night)failures.push('theme')
  const background=getComputedStyle(document.documentElement).backgroundColor
  if(background!==(night?'rgb(16, 25, 37)':innerWidth<=680?'rgb(233, 241, 237)':'rgb(213, 213, 213)'))failures.push(background)
  const ctx=document.createElement('canvas').getContext('2d',{willReadFrequently:true})
  const luminance=color=>{
   ctx.fillStyle=color
   ctx.fillRect(0,0,1,1)
   const [r,g,b]=Array.from(ctx.getImageData(0,0,1,1).data,v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
   return .2126*r+.7152*g+.0722*b+.05
  }
  const transparent='rgba(0, 0, 0, 0)'
  for(const el of document.querySelectorAll('.metricTop,.period select')){
   if(getComputedStyle(el).backgroundColor!==transparent)failures.push(el.className||el.id)
  }
  if(pageId==='accounts'&&document.querySelectorAll('.quickExpense .badge').length!==6)failures.push('expenses')
  for(const el of document.querySelectorAll('.badge svg,.period svg,.chart,.empty>svg,.settings .panelHead>svg')){
   if(!el.getClientRects().length)continue
   let bg=el
   while(bg&&getComputedStyle(bg).backgroundColor===transparent)bg=bg.parentElement
   if(!bg)continue
   const ratio=luminance(getComputedStyle(el).color)/luminance(getComputedStyle(bg).backgroundColor)
   if(Math.max(ratio,1/ratio)<3)failures.push(el.parentElement.className)
  }
  return failures
 },{pageId,night})
 assert.deepEqual(issues,[],pageId+' night='+night+' '+issues.join(','))
}
async function checkWidth(label){
 const info=await page.evaluate(()=>{
  const nodes=[document.documentElement,...document.querySelectorAll('main .scroll,#modal[open],.heading,.billHead,.billTable,.saleActions,.metric,.module,.settings>.card')]
  return nodes.filter(n=>n.clientWidth&&n.scrollWidth>n.clientWidth+2).map(n=>[n.tagName,n.className,n.clientWidth,n.scrollWidth])
 })
 if(info.length)overflow.push([label,info])
}
try{
 await page.goto('http://127.0.0.1:'+server.address().port)
 await page.waitForSelector('.metric')
 await page.evaluate(async()=>{
  const db=await import('/storage.js')
  const {stamp,invoiceLine}=await import('/model.js')
  await db.add(stamp('shop',{name:'سوق النخيل',owner:'مدير الفرع'}))
  for(const [kind,name] of [['customer','عمر أحمد'],['supplier','شركة النيل للتوريدات']]){
   await db.add(stamp('party',{kind,key:kind,name,phone:'01000000000'}))
  }
  const goods=[
   ['لبن كامل الدسم','ألبان',42,35],['زيت ذرة','بقالة',85,72],['مياه معدنية','مشروبات',9,6],
   ['أرز مصري','بقالة',38,31],['تفاح أحمر','فاكهة',65,48],['عصير مانجو','مشروبات',25,20],
   ['سكر أبيض','بقالة',41,36],['مكرونة','بقالة',22,16],['عصير برتقال','مشروبات',18,14],
   ['مياه غازية','مشروبات',16,13],['شيبسي','مقرمشات',12,10],['أرز بسمتي','بقالة',92,79]
  ]
  for(const [i,[name,category,price,cost]] of goods.entries()){
   await db.add(stamp('product',{key:String(i),name,category,code:String(6200100+i),unit:'قطعة',
    price:price*100,cost:cost*100,open:i===0?2000:i===11?0:110000,min:5000,...(i%2?{packSize:12,packCode:String(7300100+i)}:{})}))
  }
  for(let i=0;i<10;i++){
   const time=new Date()
   time.setDate(time.getDate()-9+i)
   for(const sale of [false,true]){
    const product=db.snapshot().goods.get(String(i+1))
    const qty=(sale?[8,5,10,6,7,10,8,11,5,13]:[12,5,14,12,6,10,9,9,14,12])[i]*1000
    const line=invoiceLine(product,false,sale,qty)
    await db.add({...stamp(sale?'sale':'buy',{party:sale?'customer':'supplier',lines:[line],paid:line.price*qty/1000}),time:time.getTime()})
   }
  }
 })
 await page.reload()
 await page.waitForSelector('.metric')
 await page.evaluate(()=>document.fonts.ready.then(()=>true))
 const pages=await page.locator('nav [data-id]').evaluateAll(links=>links.map(l=>l.dataset.id))
 assert.equal(new Set(pages).size,15)
 for(const [width,height] of [[1366,900],[360,800],[768,960],[320,710],[1092,720]]){
  await page.setViewportSize({width,height})
  if(width===360){
   await page.click('.hamburger')
   assert.equal(await page.locator('#side nav').evaluate(n=>n.scrollHeight<=n.clientHeight),true)
   await capture('menu')
   await page.keyboard.press('Escape')
   assert.equal(await page.getAttribute('.hamburger','aria-expanded'),'false')
  }
  for(const id of pages){
   await nav(id)
   if(width===1366||width===360){
    await checkTheme(id,false)
    await page.evaluate(()=>document.querySelector('[data-a=night]').click())
    await checkTheme(id,true)
    await checkWidth('night '+width+' '+id)
    if(id==='accounts')await capture('night-accounts-'+width)
    await page.evaluate(()=>document.querySelector('[data-a=night]').click())
    await checkTheme(id,false)
   }
   if(id==='stock'&&width===360){
    await page.click('[data-a=supplyOpen]')
    await page.fill('#supplyQuery','7300101')
    await page.press('#supplyQuery','Enter')
    await page.fill('#supplyQuery','مياه معدنية')
    await page.click('[data-a=supplyAdd][data-id="2"]')
    await page.fill('.supplyLine[data-key="2"] input','3')
    assert.match(await page.innerText('#supplySum'),/1,047.00/)
    assert.ok(await page.locator('dialog').evaluate(el=>el.scrollWidth<=el.clientWidth))
    await capture('supply-mobile')
    await page.click('dialog form button.primary')
    await page.waitForSelector('dialog .invoice',{timeout:5000})
    assert.equal(await page.locator('.invoiceItems tbody tr').count(),2)
    await page.click('dialog .actions [data-a=close]')
    await nav('storeBook')
    await page.locator('[data-a=supplyReceipt]').first().click()
    assert.match(await page.innerText('.invoiceTotal'),/1,047.00/)
    await page.click('[data-a=supplyEdit]')
    assert.equal(await page.inputValue('.supplyLine[data-key="1"] select'),'carton')
    await page.fill('.supplyLine[data-key="2"] input','2')
    assert.match(await page.innerText('#supplySum'),/1,038.00/)
    await page.click('dialog form button.primary')
    await page.waitForSelector('dialog .invoice',{timeout:5000})
    assert.match(await page.innerText('.invoiceTotal'),/1,038.00/)
    await capture('supply-edit')
    await page.click('[data-a=supplyCancel]')
    await page.fill('#cancelSupply [name=note]','تجربة الإلغاء')
    await page.click('dialog form button.primary')
    await page.waitForSelector('dialog',{state:'hidden',timeout:5000})
    assert.equal(await page.innerText('.metric:last-child .metricRow bdi'),'13,690.00')
    assert.equal(await page.evaluate(async()=> (await import('/storage.js')).snapshot().goods.get('1').stock),90000)
    await page.locator('[data-a=supplyReceipt]').first().click()
    assert.match(await page.innerText('.invoiceHead'),/ملغاة/)
    assert.equal(await page.locator('[data-a=supplyCancel]').count(),0)
    await page.click('dialog .actions [data-a=close]')
    await nav('stock')
   }
   if(id==='storeBook'&&width===1366){
    const saveEntry=async(kind,value,name)=>{
     await page.click('[data-a=bookEntry][data-id='+kind+']')
     await page.fill('dialog [name=amount]',value)
     if(name){
      await page.fill('dialog [name=name]',name)
     }
     await page.click('dialog form button.primary')
     await page.waitForSelector('dialog',{state:'hidden',timeout:6000})
    }
    await capture('book-start')
    await saveEntry('opening','15000')
    await page.click('[data-a=go][data-id=stock].btn')
    await page.click('[data-a=moveToStore][data-id="1"]')
    await page.selectOption('dialog [name=unit]','carton')
    await page.fill('dialog [name=qty]','2')
    assert.match(await page.innerText('#bookPreview'),/2,040.00/)
    await capture('book-transfer')
    await page.click('dialog form button.primary')
    await page.waitForSelector('dialog',{state:'hidden',timeout:6000})
    assert.equal(await page.evaluate(async()=> (await import('/storage.js')).snapshot().goods.get('1').stock),90000)
    await nav('storeBook')
    await saveEntry('shift','2100','صباحية')
    await saveEntry('shift','1200','مسائية')
    await page.click('.debtPanel [data-a=debtAdd]')
    await page.fill('dialog [name=name]','عميل المحل')
    await page.fill('dialog [name=amount]','240')
    await page.click('dialog form button.primary')
    await page.click('[data-a=debtPay]')
    await page.fill('dialog [name=amount]','30')
    await page.click('dialog form button.primary')
    await page.click('[data-a=debtHistory]')
    assert.equal(await page.locator('dialog tbody tr').count(),2)
    assert.match(await page.innerText('dialog tbody'),/210.00/)
    await page.click('dialog [data-a=close]')
    assert.equal(await page.innerText('.metric:last-child .metricRow bdi'),'13,740.00')
    assert.match(await page.innerText('.bookLog .bookSummary'),/3,300.00/)
    await page.locator('[data-a=bookEdit]').first().click()
    await page.fill('dialog [name=amount]','1250')
    await page.click('dialog form button.primary')
    await page.waitForSelector('dialog',{state:'hidden',timeout:6000})
    await page.click('[data-a=bookFilter][data-id=today]')
    assert.equal(await page.locator('.bookLog tbody tr').count(),4)
    assert.equal(await page.innerText('.metric:last-child .metricRow bdi'),'13,690.00')
    await page.waitForSelector('#toast.show',{state:'detached'})
   }
   if(width===1366&&['sale','buy','stock','counts'].includes(id)){
    const invoice=id==='sale'||id==='buy'
    if(invoice){
     assert.ok(await page.isVisible('.billTable .itemEntry #query'))
     assert.ok(await page.isHidden('[data-a=appendLine]'))
     await page.click('#query')
    }
    const names=page.locator('#results .stockName')
    await checkStockText('#results .stockName')
    assert.equal(await names.first().getAttribute('data-status'),'متوفر')
    assert.equal(await names.last().getAttribute('data-status'),'غير متوفر')
    if(invoice){
     assert.equal(await page.locator('#results .pick').last().isDisabled(),id==='sale')
     await page.press('#query','Escape')
    }
   }
   if(id==='buy'&&width===1366){
    assert.equal(await page.isVisible('#results'),false)
    await page.click('#query')
    await page.fill('#query','أرز')
    await capture('chooser')
    await page.fill('#query','زيت')
    await page.click('.pick')
    await page.check('[name=purchaseUnit][value=carton]')
    await page.fill('[name=count]','3')
    await page.click('dialog form button.primary')
    await page.fill('[data-price="0"]','900')
    await page.press('[data-price="0"]','Tab')
    assert.equal(await page.innerText('#netTotal bdi'),'2,700.00')
    assert.ok(await page.isHidden('#query'))
    await page.click('[data-a=appendLine]')
    assert.ok(await page.isHidden('#results'))
    assert.equal(await page.inputValue('#query'),'')
    await page.click('#query')
    await page.fill('#query','بسمتي')
    await page.click('.pick')
    await page.check('[name=purchaseUnit][value=single]')
    await page.click('dialog form button.primary')
    assert.equal(await page.locator('.itemName .out').count(),1)
   }
   if(id==='sale'&&width===1366){
    await page.click('#query')
    await page.fill('#query','تفاح')
    await page.press('#query','ArrowDown')
    await page.keyboard.press('Enter')
    await page.click('.itemName')
    await page.fill('#query','لبن')
    await page.click('.pick')
    assert.match(await page.innerText('.itemName'),/لبن/)
    page.once('dialog',d=>d.accept())
    await page.click('[data-a=newInvoice]')
    assert.equal(await page.locator('.billTable .line').count(),0)
    assert.match(await page.innerText('[data-a=held]'),/1/)
    for(const code of ['6200101','6200102','6200103']){
     if(await page.isVisible('[data-a=appendLine]'))await page.click('[data-a=appendLine]')
     await page.fill('#query',code);await page.press('#query','Enter')
    }
    await page.waitForSelector('#toast.show',{state:'detached'})
   }
   if(['sale','buy'].includes(id)){
    if(width===360){
     const sum=await page.innerText('#netTotal')
     await page.click('[data-a=appendLine]')
     await page.click('.entryCell .finder svg')
     await page.waitForSelector('#results .pick')
     const box=await page.locator('#results').boundingBox()
     assert.ok(box.x>=0&&box.x+box.width<=width&&box.y>=0&&box.y+box.height<=height)
     await capture(id+'-chooser-mobile')
     await page.click('[data-a=cancelReplace]')
     assert.equal(await page.innerText('#netTotal'),sum)
    }
    assert.equal(await page.locator('.billTable [data-label="الإجمالي"]').count(),0)
    if(width<=680){
     assert.equal(await page.isVisible('.billTable th:first-child'),false)
     assert.equal(await page.isVisible('#gardenNav [aria-current=page]'),true)
     assert.equal(await page.isVisible('.saleActions .finishSale'),true)
    }else assert.equal(await page.locator('.billTable th:first-child').first().evaluate(el=>getComputedStyle(el).borderInlineEndWidth),'2px')
    assert.equal(await page.locator('.billTable .line').evaluateAll(rows=>rows.every((r,i)=>{
     const cells=[r.querySelector('.itemName'),r.querySelector('[data-qty]'),r.querySelector('[data-price]')]
     const rects=cells.map(n=>n.getBoundingClientRect())
     return r.cells[0].textContent===String(i+1)&&Math.max(...rects.map(b=>b.top))<Math.min(...rects.map(b=>b.bottom))
    })),true)
   }
   await checkWidth(width+' '+id)
   if(width===1366||width===360)await capture(id+'-'+width,id==='home'&&width===360)
   if(width===768&&['stock','suppliers','reports'].includes(id))await capture(id+'-'+width)
   if(id==='stock'&&(width===1366||width===360)){
    if(width===360)await page.locator('.stockDetails').first().click()
    await page.locator('main td [data-a=edit]').first().click()
    await checkWidth(width+' product dialog')
    await capture('edit-'+width)
    await page.click('#modal .dialogHead [data-a=close]')
   }
  }
  console.log('Checked all menu entries at',width)
 }
 await page.setViewportSize({width:1366,height:850})
 await nav('settings');await page.click('[data-a=appearance]')
 await page.click('[data-theme-index="1"]')
 await page.click('dialog form button.primary')
 await page.waitForSelector('dialog',{state:'hidden'})
 await nav('stock')
 await page.waitForSelector('#toast.show',{state:'detached'})
 assert.deepEqual(await page.evaluate(()=>['.scanBtn','nav .active svg'].map(s=>getComputedStyle(document.querySelector(s)).color)),['rgb(8, 124, 98)','rgb(8, 124, 98)'])
 await capture('green-stock')
 await nav('home');await capture('green-home')
 assert.deepEqual(await page.evaluate(()=>{
  const ctx=document.createElement('canvas').getContext('2d')
  ctx.fillStyle=getComputedStyle(document.documentElement).backgroundColor
  ctx.fillRect(0,0,1,1)
  return [...ctx.getImageData(0,0,1,1).data]
 }),[207,210,210,255])
 await page.evaluate(async()=>{
  const db=await import('/storage.js')
  const {stamp}=await import('/model.js')
  await db.add(stamp('product',{key:'six',name:'بسكويت',code:'91001',packCode:'91002',unit:'قطعة',category:'بقالة',open:6000,min:0,price:20_00,cost:1000,packPrice:9900,packSize:6}))
 })
 await page.reload();await page.waitForSelector('.metric')
 await nav('sale')
 page.once('dialog',d=>d.accept())
 await page.click('[data-a=newInvoice]')
 const scan=async code=>{if(await page.isVisible('[data-a=appendLine]'))await page.click('[data-a=appendLine]');await page.fill('#query',code);await page.press('#query','Enter')}
 await scan('91002')
 await page.fill('[data-qty]','¼');await page.press('[data-qty]','Enter')
 assert.match(await page.innerText('#toast'),/1\.5/)
 assert.ok(await page.isDisabled('[data-a=checkout]'))
 assert.equal(await page.locator('[data-a=portion],.portions').count(),0)
 await page.fill('[data-qty]','½');await page.press('[data-qty]','Enter')
 assert.ok(await page.isEnabled('[data-a=checkout]'))
 assert.equal(await page.innerText('#netTotal bdi'),'49.50')
 await page.fill('[data-qty]','1');await page.press('[data-qty]','Enter')
 await page.fill('[data-qty]','١/٢');await page.press('[data-qty]','Enter')
 assert.equal(await page.innerText('#netTotal bdi'),'49.50')
 assert.match(await page.innerText('.equivalent'),/3 قطع/)
 await page.click('[data-a=checkout]')
 await page.click('dialog form button.primary')
 await page.waitForSelector('.invoiceItems')
 await checkStockText('.invoiceItems .stockName')
 assert.match(await page.innerText('.invoiceItems'),/½/)
 await page.click('dialog .dialogHead [data-a=close]')
 await scan('91002')
 await page.fill('dialog [name=quantity]','1/2')
 await page.press('dialog [name=quantity]','Enter')
 await page.waitForSelector('dialog',{state:'hidden'})
 assert.equal(await page.inputValue('[data-qty]'),'½')
 await scan('7300101')
 await page.fill('[data-qty="1"]','1.5');await page.press('[data-qty="1"]','Enter')
 assert.equal(await page.inputValue('[data-qty="1"]'),'1 ½')
 await page.fill('[data-qty="1"]','1/4');await page.press('[data-qty="1"]','Enter')
 assert.equal(await page.inputValue('[data-qty="1"]'),'¼')
 await page.waitForSelector('#toast.show',{state:'detached'})
 await page.setViewportSize({width:360,height:800})
 await checkWidth('fractional cartons');await capture('carton-portions')
 await page.click('[data-a=night]')
 await page.fill('[data-qty="1"]','1/2')
 await page.reload();await page.waitForSelector('.metric')
 assert.ok(await page.locator('html[data-night]').count())
 await nav('sale')
 assert.equal(await page.inputValue('[data-qty="1"]'),'½')
 await page.click('[data-a=appendLine]')
 await page.fill('#query','لبن')
 await capture('night-search')
 await page.click('.billHead h2')
 await capture('night-sale')
 await checkStockText('.billTable .stockName')
 await nav('stock')
 await page.click('[data-a=shortages]')
 assert.match(await page.innerText('#shortages'),/أرز بسمتي/)
 await capture('night-shortages')
 await page.click('#shortages [data-a=close]')
 await page.click('[data-a=supplyOpen]')
 assert.equal(await page.locator('.supplyLine').count(),0)
 await page.fill('#supplyQuery','6200102');await page.press('#supplyQuery','Enter')
 await page.fill('.supplyLine input','4')
 await page.reload();await page.waitForSelector('.metric');await nav('stock')
 await page.click('[data-a=supplyOpen]')
 assert.equal(await page.inputValue('.supplyLine input'),'4')
 await page.click('dialog .dialogHead [data-a=close]')
 await page.setViewportSize({width:1366,height:900})
 await nav('home');await capture('night-home')
 await page.evaluate(()=>{
  window.open=(...args)=>{window.sentUrl=args}
  Object.defineProperty(navigator,'canShare',{value:()=>!window.noFiles})
  Object.defineProperty(navigator,'share',{value:async data=>{
   const file=data.files[0]
   window.shared={keys:Object.keys(data),count:data.files.length,type:file.type,name:file.name,header:await file.slice(0,5).text()}
  }})
 })
 const checkShare=async pattern=>{
  await page.waitForFunction(()=>window.shared)
  const data=await page.evaluate(()=>{const d=window.shared;window.shared=null;return d})
  assert.deepEqual(data.keys,['files'])
  assert.equal(data.count,1)
  assert.equal(data.type,'application/pdf')
  assert.equal(data.header,'%PDF-')
  assert.match(data.name,pattern)
  assert.equal(await page.evaluate(()=>window.sentUrl),undefined)
 }
 const checkWhatsApp=async (selector,pattern)=>{
  const download=page.waitForEvent('download',{timeout:8000})
  await page.click(selector)
  const file=await download
  assert.match(file.suggestedFilename(),pattern)
  assert.equal(readFileSync(await file.path()).subarray(0,5).toString(),'%PDF-')
  assert.deepEqual(await page.evaluate(()=>{const args=window.sentUrl;delete window.sentUrl;return args}),['https://wa.me/?text=PDF','_blank','noopener,noreferrer'])
  assert.ok(!await page.evaluate(()=>window.shared))
 }
 await nav('customers')
 await page.locator('[data-a=statement]').first().click()
 await checkWhatsApp('[data-a=whatsapp]',/كشف حساب العميل.*[.]pdf$/)
 await nav('suppliers')
 await page.locator('[data-a=statement]').first().click()
 await capture('night-history')
 await page.click('[data-a=sharePdf]')
 await checkShare(/كشف حساب المورد.*[.]pdf$/)
 await checkWhatsApp('[data-a=whatsapp]',/كشف حساب المورد.*[.]pdf$/)
 const download=page.waitForEvent('download',{timeout:8000})
 await page.click('[data-a=pdf]')
 const file=await download
 const bytes=readFileSync(await file.path())
 assert.equal(bytes.subarray(0,5).toString(),'%PDF-')
 assert.match(bytes.subarray(-90).toString(),/%%EOF/)
 if(output)await file.saveAs(join(output,'supplier.pdf'))
 await page.locator('.historyRows [data-a=receipt]').first().click()
 for(const width of [360,1366]){
  await page.setViewportSize({width,height:900})
  for(const [action,label] of Object.entries({pdf:'تحميل PDF',whatsapp:'واتساب',sharePdf:'مشاركة PDF'})){
   const button=page.locator('dialog [data-a='+action+']')
   assert.equal((await button.innerText()).trim(),label)
   const box=await button.boundingBox()
   assert.ok(box&&box.x>=0&&box.x+box.width<=width)
  }
  await page.click('dialog [data-a=sharePdf]')
  await checkShare(/فاتورة شراء.*[.]pdf$/)
  await checkWhatsApp('dialog [data-a=whatsapp]',/فاتورة شراء.*[.]pdf$/)
 }
 await page.evaluate(()=>{window.noFiles=true})
 const fallback=page.waitForEvent('download',{timeout:8000})
 await page.click('dialog [data-a=sharePdf]')
 assert.match((await fallback).suggestedFilename(),/فاتورة شراء.*[.]pdf$/)
 await page.evaluate(()=>{window.noFiles=false})
 await capture('night-invoice')
 await checkStockText('.invoiceItems .stockName')
 await page.click('dialog .dialogHead [data-a=close]')
 await page.click('[data-a=night]')
 await nav('home')
 await page.click('.dailyStrip [data-a=daily]')
 assert.match(await page.innerText('#dailyBody'),/صافي الربح/)
 await checkWhatsApp('#dailyBody [data-a=whatsapp]',/التقرير اليومي.*[.]pdf$/)
 await capture('manager-daily')
 await page.click('#dailyBody [data-a=close]')
 await nav('reports')
 await page.fill('#billSearch','عمر أحمد')
 assert.ok(await page.locator('#reportMatches tbody tr').count())
 await page.fill('#billSearch','بسكويت')
 assert.equal(await page.locator('#reportMatches tbody tr').count(),1)
 const bill=await page.locator('#reportMatches [data-a=receipt]').first().getAttribute('data-id')
 await page.fill('#billSearch','#'+bill.slice(0,8).toUpperCase())
 await page.locator('#reportMatches [data-a=receipt]').first().click()
 await page.click('dialog [data-a=trashChange]')
 await page.fill('dialog [name=reason]','تصحيح')
 await page.click('dialog form button.primary')
 await page.waitForSelector('dialog',{state:'hidden',timeout:6000})
 await page.click('[data-a=trash]')
 await capture('invoice-trash')
 await page.click('dialog [data-a=trashChange]')
 await page.fill('dialog [name=reason]','استعادة')
 await page.click('dialog form button.primary')
 await page.waitForSelector('dialog',{state:'hidden',timeout:6000})
 assert.equal(await page.evaluate(async id=>(await import('/storage.js')).snapshot().invoices.get(id).voided,bill),false)
 await nav('sale')
 await page.fill('[data-price="0"]','1')
 await page.click('[data-a=checkout]')
 assert.match(await page.innerText('.costWarning'),/أقل من التكلفة/)
 assert.ok(await page.locator('[name=approveLoss]:invalid').count())
 await capture('below-cost')
 await page.check('[name=approveLoss]')
 await page.click('dialog form button.primary')
 await page.waitForSelector('.invoiceItems',{timeout:6000})
 assert.deepEqual(errors,[])
 assert.deepEqual(overflow,[])
}finally{
 const closed=once(server,'close')
 await browser.close()
 server.close()
 await closed
 rmSync(dir,{recursive:true,force:true})
}
