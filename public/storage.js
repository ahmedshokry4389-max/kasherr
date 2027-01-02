import {sign,verifySignature,unlock} from './auth.js'
import {fromEmployeeView} from './scope.js'
import {valid,project,uid,appendEvent,day,validInvoiceQty,validQty,cashTypes,refundQuote,fitsStock,historical} from './model.js'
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
// Keep the established keys for the store, its drafts and backups.
// Earlier sample records are deliberately left untouched in a separate namespace.
export const mode='live'
const blank=()=>({events:[],cursor:0,storeId:'',config:null,device:uid(),held:[]})
let cache
export const snapshot=()=>cache??=modelFor(state)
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
  const scoped=meta.scoped?requestValue(store.get('employee-view-'+mode)):null
  const rows=await requestValue(store.getAll(IDBKeyRange.bound(at(0),at(meta.length))))
  const events=rows.flat()
  if(events.length!==meta.length)throw Error('تعذر تحميل سجل الحركات بالكامل')
  const scope=await scoped
  if(meta.scoped&&!scope)throw Error('تعذّر تحميل بيانات الموظف')
  return {...meta,scope,events}
}
async function commit(next,start=0){
  const {events,scope,...info}=next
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
    if(scope!==state?.scope){
      if(scope)data.put(scope,'employee-view-'+mode)
      else data.delete('employee-view-'+mode)
    }
    data.put({...info,version,scoped:!!scope,length:events.length},mode)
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
  if(state?.scope||!state?.events.length||copied===day(Date.now()))return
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
    if(!state)state=blank()
    state.device||=uid()
    state.held||=[]
    if(!state.version)await commit(state)
    if(state.revoked)status='revoked'
  })
  await daily()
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
    if(s.reauth||s.config?.staff&&session?.actor!==s.config.staff)throw Error('أعد تسجيل الدخول')
    const m=snapshot()
    event={...event,device:s.device}
    if(cashTypes.includes(event.type)&&!historical(event)){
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
        if(p?.archived)throw Error('الصنف «'+p.name+'» محذوف. احذفه من الفاتورة أو استرجعه من المخزون')
        if(!p||l.packSize&&l.packSize!==p.packSize||(l.baseUnit||l.unit)!==p.unit)throw Error('تغيّرت وحدة الصنف. احذف السطر وأضفه من جديد')
        if(!validInvoiceQty(l,event.type==='sale'))throw Error('أدخل عددًا صحيحًا لهذه الوحدة')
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
      if(codes.some(c=>m.goods.get(m.codes.get(c))?.archived))throw Error('الباركود يخص صنفًا محذوفًا. استرجع الصنف من المخزون')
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
  if(data?.format!=='baqala-1'||data.mode!==mode||!Array.isArray(data.events)||!data.events.every(valid)||new Set(data.events.map(e=>e.id)).size!==data.events.length)throw Error('الملف غير صالح أو ليس نسخة احتياطية للمتجر')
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
  const res=await fetch(config.url+'/sync',{method:'POST',redirect:'error',headers:{'Content-Type':'application/json',Authorization:'Bearer '+config.key},body:JSON.stringify({since,events,storeId,enroll,staff:config.staff,extendedSales:true,extendedPurchases:true,invoiceCorrections:true,historicalInvoices:true,amountOnlyInvoices:true}),signal:AbortSignal.timeout(12000)})
  const data=await res.json()
  if(res.status===403&&data.revoked)throw Object.assign(Error(data.error),{revoked:true})
  if(res.status===403&&data.reauth)throw Object.assign(Error(data.error),{reauth:true})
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
function serverOrigin(url){
  const u=new URL(url)
  if((u.protocol!=='https:'&&!['localhost','127.0.0.1','[::1]'].includes(u.hostname))||!['http:','https:'].includes(u.protocol)||u.pathname!=='/'||u.username||u.password||u.search||u.hash)throw Error('استخدم عنوان HTTPS لجذر الخادم')
  return u.origin
}
async function allPages(config,first){
  const events=[]
  let page=first
  while(true){
    if(page.store!==first.store||page.upto!==undefined||!page.rows.every((r,i)=>r.seq===events.length+i+1)||page.more&&!page.rows.length)throw Error('ترتيب الحركات غير صالح')
    for(const row of page.rows)events.push(row.event)
    if(!page.more)return events
    page=await request(config,events.length,[],first.store)
  }
}
const modelFor=s=>s.scope?fromEmployeeView(s.scope,s.events):project(s.events,{allowConflicts:true})
function checkScope(data,actor){
  if(!Number.isSafeInteger(data.upto)||data.scope?.seq!==data.upto||data.scope.user.key!==actor||data.rows.length)throw Error('تعذر تحميل بيانات حسابك')
}
async function sessionFor(model,actor,name,password){
  const user=model.staff.get(actor)
  if(!user?.active||user.name.trim().toLowerCase()!==name.toLowerCase())throw Error('راجع اسم الموظف وكلمة المرور')
  return {...await unlock(user,password),revision:user.id}
}
async function lockDevice(err){
  if(err.revoked&&!state.revoked)await mutate(s=>commit({...s,revoked:true},s.events.length))
  if(err.reauth&&!state.reauth)await mutate(s=>commit({...s,revoked:false,reauth:true},s.events.length))
}
export async function loginStaff(url,username,password){
  const name=username.trim()
  if(!name||!password)throw Error('أدخل اسم الموظف وكلمة المرور')
  let session
  // Keep account changes and in-flight sync requests in the same order across tabs.
  await navigator.locks.request('baqala-network',async()=>{
    try{
      await mutate(async s=>{
        const actor=s.config?.staff
        if(s.revoked||!actor&&(s.config||s.events.length||s.held.length))throw Error('الجهاز غير متاح للدخول بهذا الحساب')
        const origin=serverOrigin(s.config?.url||url)
        const key=s.config?.key||s.loginKey||uid()+uid()
        // Save only the random device token. A retry after an interrupted first
        // download must present the same token, never create a duplicate device.
        if(!s.config&&!s.loginKey){await commit({...s,loginKey:key});s=state}
        let res
        try{
          res=await fetch(origin+'/staff-login',{method:'POST',redirect:'error',cache:'no-store',
            headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},
            body:JSON.stringify({name,password,device:s.device,storeId:s.storeId,pendingActor:pending()?actor:undefined}),
            signal:AbortSignal.timeout(15000)})
        }catch{
          if(!actor||s.reauth)throw Error('اتصل بخادم المحل لتسجيل الدخول أول مرة أو لتحديث الحساب')
          session=await sessionFor(snapshot(),actor,name,password)
          status='offline'
          return
        }
        const data=await res.json().catch(()=>({}))
        if(!res.ok||!data.store||!data.actor)throw Object.assign(Error(data.error||'تعذّر تسجيل الدخول'),{revoked:res.status===403&&data.revoked})
        if(s.storeId&&data.store!==s.storeId)throw Error('الخادم مرتبط بمتجر مختلف')
        const config={url:origin,key,registered:true,name:data.name,staff:data.actor}
        const next={...s,config,storeId:data.store,reauth:false,cursor:0,events:s.events.slice(s.cursor)}
        delete next.loginKey
        delete next.scope
        const first=await request(config,0,[],data.store)
        if(first.store!==data.store)throw Error('خادم مختلف')
        if(first.upto!==undefined){
          checkScope(first,data.actor)
          // The server may have already committed a sale whose acknowledgement
          // was lost. Keep the matching base until sync retries the pending ids.
          next.scope=next.events.length&&s.scope?.user.id===first.scope.user.id?s.scope:first.scope
        }else{
          const events=await allPages(config,first)
          const ids=new Set(events.map(e=>e.id))
          next.cursor=events.length
          next.events=events.concat(next.events.filter(e=>!ids.has(e.id)))
        }
        const model=modelFor(next)
        session=await sessionFor(model,data.actor,name,password)
        await commit(next)
        cache=model
        devices=first.devices||[]
        reviews=first.reviews||[]
        status='online';error=''
      })
    }catch(err){await lockDevice(err);throw err}
  })
  return session
}
export async function link(url,key,name){
  const origin=serverOrigin(url)
  let linked=false
  // A fresh device must not display an empty store before its staff records arrive.
  // Commit all initial pages and the device token together, even across open tabs.
  await mutate(async s=>{
    if(s.config||s.revoked)throw Error('تغيّرت حالة هذا الجهاز. أعد فتح البرنامج.')
    const {config,data}=await provision(origin,key,name)
    if(!s.storeId&&s.events.length&&data.rows.length&&!confirm('الخادم يحتوي على بيانات. هل تريد دمج حركات الجهاز مع هذا المتجر؟'))return
    const next={...s,config,storeId:data.store}
    delete next.loginKey
    if(!s.events.length){
      next.events=await allPages(config,data)
      next.cursor=next.events.length
    }
    await commit(next,s.events.length)
    cache=null
    linked=true
  })
  return linked
}
let busy=false
export async function sync(refresh){
  if(!state.config||busy||state.reauth)return
  busy=true
  try{
    await navigator.locks.request('baqala-network',async()=>{
      await navigator.locks.request('baqala',reload)
      if(state.config&&!state.reauth)await exchange(refresh)
    })
  }finally{busy=false}
}
async function exchange(refresh){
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
      const {config,cursor,events,storeId,scope}=state
      if(!config)break
      const batch=[]
      let size=0
      for(const event of events.slice(cursor,cursor+50)){
        size+=JSON.stringify(event).length*3
        if(batch.length&&size>7000000)break
        batch.push(event)
      }
      const result=await request(config,scope?.seq??cursor,batch,storeId)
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
      if(scope){
        if(result.upto===scope.seq&&!batch.length&&!result.scope){
          if(state.revoked){await mutate(s=>commit({...s,revoked:false},s.events.length));refresh(true)}
          break
        }
        checkScope(result,config.staff)
        if(result.upto<scope.seq)throw Error('تسلسل مزامنة غير صالح')
        await mutate(async s=>{
          if(s.scope?.seq!==scope.seq||s.config?.staff!==config.staff||!batch.every((e,i)=>e.id===s.events[i]?.id))throw Error('أعد المزامنة')
          const next={...s,scope:result.scope,events:s.events.slice(batch.length),revoked:false}
          const model=modelFor(next)
          await commit(next)
          cache=model
        })
        refresh(true)
        if(pending())continue
        break
      }
      if(result.upto!==undefined)throw Object.assign(Error('أعد تسجيل الدخول'),{reauth:true})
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
    await lockDevice(err)
    status=state.revoked?'revoked':'offline'
    error=err.message==='Failed to fetch'?'تعذّر الاتصال بالخادم. ستتم إعادة المحاولة تلقائيًا.':err.message}
  finally{refresh(status==='revoked'||!!state.reauth);if(status==='online')daily()}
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
