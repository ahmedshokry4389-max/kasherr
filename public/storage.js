import {sign,verifySignature} from './auth.js'
import {valid,project,uid,stamp,total,appendEvent,day,validQty,cashTypes,refundQuote,fitsStock} from './model.js'
const database=await new Promise((resolve,reject)=>{
  const req=indexedDB.open('baqala-v1',1)
  req.onupgradeneeded=()=>req.result.createObjectStore('data')
  req.onsuccess=()=>resolve(req.result)
  req.onerror=()=>reject(req.error)
})
function read(key){
  return new Promise((resolve,reject)=>{
    const r=database.transaction('data').objectStore('data').get(key)
    r.onsuccess=()=>resolve(r.result)
    r.onerror=()=>reject(r.error)
  })
}
function demo(){
  const s=[stamp('shop',{name:'بقالة الخير',owner:'أحمد'})]
  const products=[
    ['زيت عباد الشمس ١ لتر','زيوت',72,62,4],['سكر أبيض ١ كجم','بقالة',35,29,3],['لبن كامل الدسم','ألبان',46,38,7],
    ['أرز مصري ١ كجم','بقالة',38,30,120],['مكرونة ٤٠٠ جم','بقالة',19,15,94],['شاي ناعم ٢٥٠ جم','مشروبات',68,55,85],
    ['دقيق فاخر ١ كجم','بقالة',28,21,115],['جبنة بيضاء','ألبان',98,76,48],['مياه معدنية','مشروبات',10,7,200],
    ['عصير مانجو','مشروبات',24,19,145],['قهوة ١٠٠ جم','مشروبات',85,70,39],['زبادي','ألبان',12,9,65],
    ['تفاح أحمر','فاكهة',65,52,93],['موز بلدي','فاكهة',30,23,98],['عسل نحل','بقالة',145,110,70],['ملح طعام','بقالة',9,6,153]]
  const goods=products.map(([name,category,price,cost,open],i)=>stamp('product',{name,key:uid(),code:String(1001+i),unit:[7,12,13].includes(i)?'كجم':'قطعة',category,price:price*100,cost:cost*100,open:open*1000,min:10000,...([3,4,8,9,11].includes(i)?{packSize:12,packCode:String(2001+i)}:{})}))
  const people=['محمد علي','منى حسن','محمود عادل','شركة النور','الأمان للتوزيع'].map((name,i)=>stamp('party',{name,key:uid(),phone:'',kind:i<3?'customer':'supplier'}))
  s.push(...goods,...people)
  for(let d=13;d>=0;d--){
    const time=Date.now()-d*86400000
    for(let j=0;j<10;j++){
      const buy=j===2||j===7,p=goods[3+(j*3+d*7)%13]
      const qty=1000*(buy?10+(d*7+j)%12:1+(j*2+d*3)%8)
      const lines=[{key:p.key,name:p.name,unit:p.unit,price:buy?p.cost:p.price,cost:p.cost,qty}]
      const party=buy?people[3+j%2].key:j%3===0?people[j%3+d%3].key:''
      s.push({...stamp(buy?'buy':'sale',{lines,party,paid:party&&j%4===3?0:total(lines)}),time:time-(10-j)*60000})
    }
  }
  return s
}
export let mode=localStorage.mode==='live'?'live':'demo'
const blank=()=>({events:[],cursor:0,storeId:'',config:null,device:uid(),held:[]})
let cache
export const snapshot=()=>cache??=project(state.events,{allowConflicts:true})
const channel=new BroadcastChannel('baqala')
export let state
export let status='local'
export let error=''
export let backupError=''
export let devices=[],reviews=[],serverCopy='',serverBackupError=false,serverBackupDisabled=false
export const getEvents=()=>state.events
export const pending=()=>state.events.length-state.cursor

// One atomic transaction commits the journal tail and its cursor. v1 stores
// are upgraded in place, with no edits to existing signed events.
const prefix='events-'+mode+'-'
const block=100
const at=i=>prefix+String(i).padStart(12,'0')
function requestValue(r){
  return new Promise((resolve,reject)=>{
    r.onsuccess=()=>resolve(r.result)
    r.onerror=()=>reject(r.error)
  })
}
async function latest(){
  const meta=await read(mode)
  if(!meta||meta.events)return meta
  if(state?.version===meta.version)return state
  const store=database.transaction('data').objectStore('data')
  const rows=await requestValue(store.getAll(IDBKeyRange.bound(at(0),at(meta.length))))
  const events=rows.flat()
  if(events.length!==meta.length)throw Error('تعذر تحميل سجل الحركات بالكامل')
  return {...meta,events}
}
async function commit(next,start=0){
  const {events,...info}=next
  const version=uid()
  await new Promise((resolve,reject)=>{
    const tx=database.transaction('data','readwrite',{durability:'strict'})
    const data=tx.objectStore('data')
    tx.oncomplete=resolve
    tx.onabort=()=>reject(tx.error)
    const from=Math.floor(start/block)*block
    if(start<events.length||events.length<state?.events.length){
      data.delete(IDBKeyRange.bound(at(from),prefix+'~'))
      for(let i=from;i<events.length;i+=block)data.put(events.slice(i,i+block),at(i))
    }
    data.put({...info,version,length:events.length},mode)
  })
  state={...next,version}
}
async function reload(){
  const next=await latest()
  if(next!==state){state=next;cache=null}
}
const dailyKey='daily-'+mode+'-'
export const backupData=()=>({format:'baqala-1',mode,storeId:state.storeId,events:state.events,held:state.held})
export const savedCopy=date=>read(dailyKey+date)
export async function copyDates(){
  const store=database.transaction('data').objectStore('data')
  return (await requestValue(store.getAllKeys(IDBKeyRange.bound(dailyKey,dailyKey+'~')))).map(x=>x.slice(dailyKey.length)).reverse()
}
let copied=''
export async function daily(){
  if(mode!=='live'||!state?.events.length||copied===day(Date.now()))return
  try{
    await navigator.locks.request('baqala-daily',async()=>{
      const date=day(Date.now()),dates=await copyDates()
      if(!dates.includes(date)){
        await new Promise((resolve,reject)=>{
          const tx=database.transaction('data','readwrite')
          const data=tx.objectStore('data')
          tx.oncomplete=resolve
          tx.onabort=()=>reject(tx.error)
          for(const old of dates.slice(6))data.delete(dailyKey+old)
          data.put(backupData(),dailyKey+date)
        })
      }
      copied=date
      backupError=''
    })
  }catch{backupError='فشل النسخ اليومي. راجع المساحة المتاحة ونزّل نسخة يدوية.'}
}
export async function init(){
  await navigator.locks.request('baqala',async()=>{
    state=await latest()
    if(!state){
      state=blank()
      if(mode==='demo')state.events=demo()
    }
    state.device||=uid()
    state.held||=[]
    if(!state.version)await commit(state)
    if(state.revoked)status='revoked'
  })
  await daily()
}
export function changeMode(next){
  localStorage.mode=next
  location.reload()
}
async function mutate(fn){
  await navigator.locks.request('baqala',async()=>{
    await reload()
    try{await fn(state)}catch(err){cache=null;throw err}
  })
  channel.postMessage(mode)
}
export async function update(fn){
  await mutate(async s=>{
    const next=structuredClone(s)
    await fn(next)
    await commit(next)
    cache=null
  })
}
export async function add(event,session){
  await mutate(async s=>{
    if(s.revoked)throw Error('تم فصل الجهاز')
    const m=snapshot()
    event={...event,device:s.device}
    if(cashTypes.includes(event.type)){
      const shift=m.active.get(s.device)
      if(shift)event.shift=shift.id
    }
    if(event.type==='recover'){
      if(!m.recovery||session?.pub!==m.recovery.auth.pub)throw Error('رمز استرجاع غير صالح')
    }else if(m.staff.size&&(session?.pub!==m.staff.get(session?.actor)?.auth.pub||session?.revision&&session.revision!==m.staff.get(session.actor)?.id))throw Error('أعد تسجيل الدخول')
    if(event.type==='sale'||event.type==='buy'){
      if(event.party&&!m.people.has(event.party))throw Error('اختر الحساب من جديد')
      if(m.invoices.has(event.id))throw Error('تم حفظ الفاتورة بالفعل')
      for(const l of event.lines){
        const p=m.goods.get(l.key)
        if(!p||l.packSize&&l.packSize!==p.packSize||(l.baseUnit||l.unit)!==p.unit)throw Error('تغيّرت وحدة الصنف. احذف السطر وأضفه من جديد')
        if(!validQty(l.unit,l.qty))throw Error('أدخل عددًا صحيحًا لهذه الوحدة')
        if(event.type==='sale')l.priceRev??=p.id
      }
      if(event.type==='sale'&&!fitsStock(m.goods,event.lines))throw Error('الكمية المطلوبة أكبر من المخزون المتاح')
      if(event.party&&!m.people.has(event.party))throw Error('اختر الحساب من جديد')
    }
    if(event.type==='waste'){
      const p=m.goods.get(event.key)
      const left=p?.lots.filter(l=>l.expiry===(event.expiry||'')).reduce((a,l)=>a+l.qty,0)
      if(!p||!validQty(p.unit,event.qty)||event.qty>left)throw Error('راجع الكمية المتاحة في هذه الدفعة ووحدة الصنف')
    }
    if(event.type==='product'){
      if(!/\p{L}/u.test(event.unit))throw Error('أدخل اسم وحدة مثل قطعة أو كجم')
      if(!validQty(event.unit,event.open)||!validQty(event.unit,event.min))throw Error('الرصيد وحد التنبيه يتطلبان عددًا صحيحًا لهذه الوحدة')
    }
    if(session)event=await sign(event,session)
    if(event.type==='recover')await verifySignature(event,m.recovery.auth.pub)
    if(!valid(event))throw Error('راجع الحقول والقيم المدخلة')
    if(event.type==='refund'){
      const quote=refundQuote(m,event.original,event.items)
      if(quote.paid!==event.paid)throw Error('تغيّر رصيد الحساب. راجع المرتجع')
      if(quote.source.type==='buy'&&!fitsStock(m.goods,quote.lines))throw Error('رصيد الصنف لا يكفي لإرجاعه للمورد')
    }
    if(event.type==='payment'&&event.amount>m.people.get(event.party).balance)throw Error('المبلغ أكبر من الرصيد')
    if(event.type==='product'){
      const codes=[event.code,event.packCode].filter(Boolean)
      if(new Set(codes).size!==codes.length||m.products.some(p=>p.key!==event.key&&codes.some(c=>p.code===c||p.packCode===c)))throw Error('الباركود مستخدم بالفعل')
    }
    if(event.type==='count'&&m.goods.get(event.key).stock!==event.before)throw Error('تغير الرصيد. افتح الجرد من جديد')
    if(event.type==='close'&&event.expected!==undefined&&m.shifts.get(event.shift)?.expected!==event.expected)throw Error('تغيّر رصيد الوردية')
    appendEvent(m,event)
    const n=s.events.length
    s.events.push(event)
    try{await commit(s,n)}
    catch(err){s.events.pop();throw err}
  })
  daily()
}
export async function restore(data){
  if(data?.format!=='baqala-1'||data.mode!==mode||!Array.isArray(data.events)||!data.events.every(valid)||new Set(data.events.map(e=>e.id)).size!==data.events.length)throw Error('نسخة غير متوافقة مع وضع التشغيل')
  const signatures=[]
  project(data.events,{verify:(e,pub)=>signatures.push([e,pub])})
  for(const [e,pub] of signatures)await verifySignature(e,pub)
  await update(s=>{
    if(s.events.length||s.config)throw Error('الاستعادة متاحة في متجر فارغ غير مرتبط فقط')
    s.held=Array.isArray(data.held)?data.held.filter(x=>x&&valid(x.event)&&typeof x.reason==='string'):[]
    s.events=data.events
    s.storeId=data.storeId||''
  })
  await daily()
}
async function request(config,since,events,storeId,enroll){
  const res=await fetch(config.url+'/sync',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+config.key},body:JSON.stringify({since,events,storeId,enroll}),signal:AbortSignal.timeout(12000)})
  const data=await res.json()
  if(res.status===403&&data.revoked)throw Object.assign(Error(data.error),{revoked:true})
  if(res.status===409&&data.rejected&&events.some(e=>e.id===data.rejected))return data
  if(!res.ok||!data.store||!Array.isArray(data.rows)||!data.rows.every(r=>valid(r.event)))throw Error(data.error||'رد غير صالح من الخادم')
  return data
}
async function provision(url,key,name){
  const token=uid()+uid()
  const info={id:state.device,token,name:name?.trim()||'كاشير '+state.device.slice(0,8)}
  const data=await request({url,key},0,[],state.storeId,info)
  if(!Array.isArray(data.devices))throw Error('حدّث خادم المتجر أولًا ليتيح ربط الأجهزة')
  devices=data.devices
  return {data,config:{url,key:token,registered:true,name:info.name}}
}
export async function link(url,key,name){
  const u=new URL(url)
  if((u.protocol!=='https:'&&!['localhost','127.0.0.1'].includes(u.hostname))||!['http:','https:'].includes(u.protocol)||u.pathname!=='/'||u.username||u.password)throw Error('استخدم عنوان HTTPS لجذر الخادم')
  const {config,data}=await provision(u.origin,key,name)
  if(!state.storeId&&state.events.length&&data.rows.length&&!confirm('الخادم يحتوي على بيانات. هل تريد دمج حركات الجهاز مع هذا المتجر؟'))return false
  await mutate(s=>commit({...s,config,storeId:data.store,revoked:false},s.events.length))
  return true
}
let busy=false
export async function sync(refresh){
  if(mode!=='live'||!state.config||busy)return
  busy=true
  status='syncing';error=''
  refresh(false)
  try{
    if(!state.config.registered){
      await mutate(async s=>{
        if(!s.config||s.config.registered)return
        const {config}=await provision(s.config.url,s.config.key)
        await commit({...s,config},s.events.length)
      })
    }
    do{
      const {config,cursor,events,storeId}=state
      if(!config)break
      const batch=[]
      let size=0
      for(const event of events.slice(cursor,cursor+50)){
        size+=JSON.stringify(event).length*3
        if(batch.length&&size>7000000)break
        batch.push(event)
      }
      const result=await request(config,cursor,batch,storeId)
      if(result.rejected){
        // Only isolate the operation that the server explicitly rejected.
        // The server rolled back the entire batch, so replay its siblings.
        await update(s=>{
          if(s.cursor!==cursor||s.storeId!==storeId||!s.config)return
          const i=s.events.findIndex((e,i)=>i>=cursor&&e.id===result.rejected)
          if(i<0)return
          s.held.push({event:s.events.splice(i,1)[0],reason:result.error})
        })
        refresh(true)
        continue
      }
      if(result.store!==storeId)throw Error('خادم مختلف')
      const changed=JSON.stringify(reviews)!==JSON.stringify(result.reviews||[])||!!state.revoked
      devices=result.devices||[]
      reviews=result.reviews||[]
      serverCopy=result.lastCopy
      serverBackupError=result.backupError
      serverBackupDisabled=!!result.backupDisabled
      if(result.rows.length||state.revoked){
        await mutate(async s=>{
          if(s.cursor!==cursor||s.storeId!==storeId||s.config?.key!==config.key)return
          const rows=result.rows.map(r=>r.event)
          if(!result.rows.every((r,i)=>r.seq===cursor+i+1))throw Error('ترتيب الحركات غير صالح')
          const next={...s,cursor:cursor+rows.length,revoked:false}
          const start=s.events.length
          let i=0
          while(i<rows.length&&rows[i].id===s.events[cursor+i]?.id)i++
          if(i===rows.length){
            await commit(next,start)
          }else if(cursor+i===start){
            // Only new records at the end. No need to reproject prior invoices.
            if(cache)for(const event of rows.slice(i))appendEvent(cache,event)
            next.events=s.events.concat(rows.slice(i))
            await commit(next,start)
          }else{
            const ids=new Set(rows.map(e=>e.id))
            next.events=s.events.slice(0,cursor).concat(rows,s.events.slice(cursor).filter(e=>!ids.has(e.id)))
            cache=null
            await commit(next,cursor)
          }
        })
        refresh(true)
      }else if(changed)refresh(true)
      if(!result.more&&!pending())break
    }while(state.config)
    status='online';error=''
  }catch(err){
    if(err.revoked&&!state.revoked)await mutate(s=>commit({...s,revoked:true},s.events.length))
    status=state.revoked?'revoked':'offline'
    error=err.message==='Failed to fetch'?'تعذّر الاتصال بالخادم. ستتم إعادة المحاولة تلقائيًا.':err.message}
  finally{busy=false;refresh(status==='revoked');if(status==='online')daily()}
}
export function listen(refresh){
  channel.onmessage=async e=>{if(e.data===mode){await navigator.locks.request('baqala',reload);refresh(true)}}
  window.addEventListener('online',()=>{
    sync(refresh)
    setTimeout(()=>sync(refresh),2500)
  })
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync(refresh)})
  window.addEventListener('offline',()=>{status='offline';refresh(false)})
  setInterval(()=>sync(refresh),15000)
  setInterval(daily,60000)
  sync(refresh)
}
