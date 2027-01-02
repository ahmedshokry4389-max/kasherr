import {createServer} from 'node:http'
import {openSQLite,connectPostgres} from './database.js'
import {employeeView} from './public/scope.js'
import {isAdmin} from './public/access.js'
import {payload,sign,unlock} from './public/auth.js'
import {randomBytes, timingSafeEqual, createHash, createPublicKey, verify as verifyData} from 'node:crypto'
import {chownSync,readFileSync, readdirSync, renameSync, unlinkSync, mkdirSync, existsSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {valid, project, applyLedgerEvent, day} from './public/model.js'

const home=fileURLToPath(new URL('.', import.meta.url))
const types={html:'text/html',js:'text/javascript',css:'text/css',woff2:'font/woff2',svg:'image/svg+xml',webmanifest:'application/manifest+json',txt:'text/plain'}
function verifyEvent(event,pub){
  const key=createPublicKey({key:Buffer.from(pub,'base64'),type:'spki',format:'der'})
  const ok=key.asymmetricKeyType==='ec'&&key.asymmetricKeyDetails.namedCurve==='prime256v1'&&
    verifyData('sha256',Buffer.from(payload(event)),{key,dsaEncoding:'ieee-p1363'},Buffer.from(event.signature,'base64'))
  if(!ok)throw Error('توقيع الحركة غير صالح')
}
const hash=x=>createHash('sha256').update(x).digest()
export function makeServer(folder=process.env.DATA_DIR||join(home,'data'),secret=process.env.SHOP_KEY){
  mkdirSync(folder,{recursive:true})
  const keyFile=join(folder,'shop-key.txt')
  if(!secret){
    if(!existsSync(keyFile)) writeFileSync(keyFile,randomBytes(32).toString('base64url'),{mode:0o600,flag:'wx'})
    secret=readFileSync(keyFile,'utf8').trim()
  }
  validateKey(secret)
  return createSyncServer(openSQLite(folder),secret,folder)
}

function validateKey(key){
  if(typeof key!=='string'||key.length<24)throw Error('SHOP_KEY must be at least 24 characters')
}

export function createSyncServer(db,secret,folder){
  validateKey(secret)
  let cache,version=-1,cachedStore
  async function ledger(query,store,n){
    if(!cache||version>n||cachedStore!==store){
      cache=project([])
      version=0
      cachedStore=store
    }
    // Another process may have committed while this server was idle.
    while(version<n){
      const rows=await query('SELECT seq,body FROM events WHERE seq>? ORDER BY seq LIMIT 500',version)
      if(!rows.length)throw Error('Missing events')
      for(const row of rows){
        if(row.seq!==version+1)throw Error('Invalid event sequence')
        applyLedgerEvent(cache,JSON.parse(row.body))
        version=row.seq
      }
    }
    return cache
  }
  const folderCopies=folder&&join(folder,'backups')
  let copying=false,lastCopy='',backupError=false
  async function daily(){
    if(copying||!folderCopies)return
    const today=day(Date.now())
    if(lastCopy===today)return
    copying=true
    try{
      if(!await db.latest())return
      mkdirSync(folderCopies,{recursive:true,mode:0o700})
      const file=join(folderCopies,'baqala-'+today+'.sqlite')
      if(!existsSync(file)){
        const temp=file+'.partial'
        await db.copy(temp)
        renameSync(temp,file)
      }
      const copies=readdirSync(folderCopies).filter(x=>/^baqala-\d{4}-\d\d-\d\d\.sqlite$/.test(x)).sort()
      for(const old of copies.slice(0,-14))unlinkSync(join(folderCopies,old))
      lastCopy=today
      backupError=false
    }catch{backupError=true;console.error('Daily backup failed')}
    finally{copying=false}
  }
  daily()
  const timer=setInterval(daily,60000)
  timer.unref()
  const invalidKey=[401,{error:'مفتاح الربط غير صحيح أو تم تغيير ربط الجهاز'}]
  const invalidBatch=[400,{error:'راجع بيانات المزامنة'}]
  // Only a valid account can register a device without the owner's pairing key.
  // Keep the credential check outside the write transaction, then recheck the
  // account revision and device state under the same store lock as sync.
  const loginDenied=[401,{error:'راجع اسم الموظف وكلمة المرور أو تواصل مع الأدمن'}]
  const loginGrant=id=>'staff-device:'+id
  const attempts=new Map()
  let checking=0
  async function account(query,store,name){
    const [{n}]=await query('SELECT coalesce(max(seq),0) AS n FROM events')
    const m=await ledger(query,store,n)
    const matches=[...m.staff.values()].filter(u=>u.name.trim().toLowerCase()===name)
    return {user:matches.length===1?matches[0]:null,m}
  }
  async function staffLogin(input,tokenHash){
    const {name,password,device,storeId}=input||{}
    if(typeof name!=='string'||!name.trim()||name.length>100||typeof password!=='string'||!password||password.length>100||
      typeof device!=='string'||!/^[-a-zA-Z0-9]{8,80}$/.test(device))return loginDenied
    const username=name.trim().toLowerCase()
    const now=Date.now()
    for(const [key,a] of attempts)if(a.until<=now)attempts.delete(key)
    const counter=attempts.get(username)||{count:0,until:now+60000}
    if(checking>=4||attempts.size>=80||counter.count>=8)return [429,{error:'محاولات دخول كثيرة. انتظر دقيقة ثم حاول مرة أخرى.'}]
    counter.count++
    attempts.set(username,counter)
    checking++
    try{
      const {user}=await db.transaction((q,id)=>account(q,id,username))
      // Use the same password derivation for an unknown name. No staff list,
      // password, wrapped keys or store records are returned before verification.
      const dummy={auth:{iv:'AAAAAAAAAAAAAAAA',salt:'AAAAAAAAAAAAAAAAAAAAAA==',sealed:'AAAA'}}
      try{
        const session=await unlock(user||dummy,password)
        if(!user?.active)return loginDenied
        verifyEvent(await sign({challenge:randomBytes(24).toString('hex')},session),user.auth.pub)
      }catch{return loginDenied}
      return await db.transaction(async(query,store)=>{
        if(storeId&&storeId!==store)return [409,{error:'الخادم مرتبط بمتجر مختلف'}]
        const {user:current,m}=await account(query,store,username)
        if(!current?.active||current.key!==user.key||current.id!==user.id)return loginDenied
        if(input.pendingActor&&input.pendingActor!==user.key)return [409,{error:'زامن حركات الحساب السابق قبل تبديل الموظف'}]
        if(m.blocked.has(device))return [403,{revoked:true,error:'تم فصل هذا الجهاز بواسطة الأدمن'}]
        const [terminal]=await query('SELECT token FROM terminals WHERE id=?',device)
        const [previous]=await query('SELECT v FROM meta WHERE k=?',loginGrant(device))
        if(terminal&&(!previous||terminal.token!==tokenHash))return loginDenied
        const label='كاشير '+device.slice(0,8).toUpperCase()
        if(terminal)await query('UPDATE terminals SET seen=? WHERE id=?',Date.now(),device)
        else await query('INSERT INTO terminals(id,token,name,seen) VALUES(?,?,?,?)',device,tokenHash,label,Date.now())
        await query('INSERT INTO meta(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v',loginGrant(device),
          JSON.stringify({actor:user.key,rev:user.id}))
        attempts.delete(username)
        return [200,{store,actor:user.key,name:label}]
      })
    }finally{checking--}
  }
  async function sync(query,store,{master,tokenHash,since,events,storeId,enroll,staff,extendedSales,extendedPurchases,invoiceCorrections,historicalInvoices,amountOnlyInvoices}){
    const [client]=master?[]:await query('SELECT id FROM terminals WHERE token=?',tokenHash)
    if(!master&&!client)return invalidKey
    if(storeId&&storeId!==store)return [409,{error:'الخادم مرتبط بمتجر مختلف'}]
    const [{n}]=await query('SELECT coalesce(max(seq),0) AS n FROM events')
    if(since>n)return invalidBatch
    if(master&&!enroll&&(await query('SELECT 1 FROM terminals LIMIT 1')).length)return [401,{error:'حدّث البرنامج واربط الجهاز بمفتاح المتجر'}]
    if(enroll&&(!master||typeof enroll.id!=='string'||!/^[-a-zA-Z0-9]{8,80}$/.test(enroll.id)||typeof enroll.token!=='string'||!/^[a-f0-9-]{72}$/.test(enroll.token)||typeof enroll.name!=='string'||!enroll.name.trim()||enroll.name.length>80))return [400,{error:'راجع بيانات الجهاز'}]
    const device=client?.id||enroll?.id
    const m=await ledger(query,store,n)
    if(device&&m.blocked.has(device))return [403,{revoked:true,error:'تم فصل هذا الجهاز بواسطة الأدمن'}]
    // Older tills would replay card payments into cash and miss invoice discounts.
    if(m.hasAmountOnly&&amountOnlyInvoices!==true)return [409,{error:'حدّث التطبيق لدعم الفواتير القديمة بدون أصناف'}]
    if(m.hasHistorical&&historicalInvoices!==true)return [409,{error:'حدّث التطبيق قبل المزامنة لدعم الفواتير القديمة'}]
    if(m.hasCorrections&&invoiceCorrections!==true)return [409,{error:'حدّث التطبيق قبل المزامنة لدعم سلة الفواتير'}]
    if((m.extendedSales&&extendedSales!==true)||(m.extendedPurchases&&extendedPurchases!==true))return [409,{error:'حدّث البرنامج لدعم البطاقات والخصومات. أغلق كل نوافذ الكاشير وافتحه مجددًا.'}]
    let grant
    if(client){
      const [row]=await query('SELECT v FROM meta WHERE k=?',loginGrant(device))
      if(row){
        grant=JSON.parse(row.v)
        const user=m.staff.get(grant.actor)
        if(!user?.active||user.id!==grant.rev||staff!==grant.actor)return [403,{reauth:true,error:'تغيّرت بيانات الحساب. سجّل الدخول مجددًا.'}]
        if(events.some(e=>e.actor!==grant.actor||e.device!==device))return [403,{error:'الحركات تخص حسابًا أو جهازًا آخر'}]
      }
    }
    if(events.length){
      const previous=await query('SELECT id,body FROM events WHERE id IN ('+events.map(()=>'?').join(',')+')',...events.map(e=>e.id))
      const seen=new Map(previous.map(row=>[row.id,row.body]))
      const fresh=[]
      // Validate the whole batch before writing any part, including device changes.
      for(const event of events){
        const body=JSON.stringify(event)
        if(seen.has(event.id)){
          if(seen.get(event.id)!==body){cache=null;return invalidBatch}
          continue
        }
        try{
          if(event.type==='device'&&device&&event.key===device)throw Error('لا يمكنك فصل جهازك الحالي')
          applyLedgerEvent(m,event,verifyEvent)
        }catch(err){
          cache=null
          if(device)await query('INSERT INTO reviews(id,device,kind,reason,time) VALUES(?,?,?,?,?) ON CONFLICT(id) DO NOTHING',event.id,device,event.type,err.message,Date.now())
          return [409,{rejected:event.id,error:err.message}]
        }
        seen.set(event.id,body)
        fresh.push([n+fresh.length+1,event.id,body])
      }
      if(fresh.length){
        await query('INSERT INTO events(seq,id,body) VALUES '+fresh.map(()=>'(?,?,?)').join(','),...fresh.flat())
        version=n+fresh.length
      }
    }
    if(enroll){
      await query('INSERT INTO terminals(id,token,name,seen) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET token=excluded.token,name=excluded.name,seen=excluded.seen',device,hash('Bearer '+enroll.token).toString('hex'),enroll.name.trim(),Date.now())
      await query('DELETE FROM meta WHERE k=?',loginGrant(device))
    }
    if(client)await query('UPDATE terminals SET seen=? WHERE id=? AND seen<?',Date.now(),device,Date.now()-60000)
    if(grant&&!isAdmin(m.staff.get(grant.actor))){
      const scope=since<version||events.length?employeeView(m,m.staff.get(grant.actor),device,version):undefined
      return [200,{store,rows:[],more:false,scope,upto:version}]
    }
    const reviews=(await query('SELECT * FROM reviews ORDER BY time DESC')).filter(x=>!m.reviewed.has(x.id)).slice(0,200).map(x=>({...x,time:Number(x.time)}))
    const devices=(await query('SELECT id,name,seen FROM terminals ORDER BY seen DESC')).map(x=>({...x,seen:Number(x.seen)}))
    const rows=await query('SELECT seq,body FROM events WHERE seq>? ORDER BY seq LIMIT 201',since)
    return [200,{store,devices,reviews,lastCopy,backupError,backupDisabled:!folderCopies,rows:rows.slice(0,200).map(r=>({seq:r.seq,event:JSON.parse(r.body)})),more:rows.length>200}]
  }
  const server=createServer(async(req,res)=>{
    const send=(code,body)=>{res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(body))}
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Cache-Control','no-cache')
    res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; connect-src 'self' https: http://localhost:* http://127.0.0.1:*; frame-ancestors 'none'; object-src 'none'; base-uri 'none'")
    const path=req.url.split('?')[0]
    if(path==='/health'){
      try{await db.latest();return send(200,{ok:true})}catch{return send(503,{ok:false})}
    }
    if(path==='/sync'||path==='/staff-login'){
      const login=path==='/staff-login'
      res.setHeader('Cache-Control','no-store')
      const origin=req.headers.origin||''
      if(/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)||origin===process.env.ALLOWED_ORIGIN){
        res.setHeader('Access-Control-Allow-Origin',origin)
        res.setHeader('Access-Control-Allow-Headers','Authorization,Content-Type')
        res.setHeader('Access-Control-Allow-Methods','POST,OPTIONS')
      }
      if(req.method==='OPTIONS'){res.writeHead(204);res.end();return}
      const authorization=req.headers.authorization||''
      const master=timingSafeEqual(hash(authorization),hash('Bearer '+secret))
      const tokenHash=hash(authorization).toString('hex')
      if(req.method!=='POST'||!authorization.startsWith('Bearer '))return send(...invalidKey)
      if(login&&!/^Bearer [a-f0-9-]{72}$/.test(authorization))return send(...loginDenied)
      let data
      try{
        const parts=[]
        let n=0
        for await(const part of req){n+=part.length;if(n>(login?4096:8e6))return send(413,{});parts.push(part)}
        data=JSON.parse(Buffer.concat(parts).toString())
        const {since,events}=data
        if(!login&&(!Number.isSafeInteger(since)||since<0||!Array.isArray(events)||events.length>100||!events.every(valid)))return send(...invalidBatch)
      }catch{return send(...invalidBatch)}
      try{
        if(login)return send(...await staffLogin(data,tokenHash))
        const result=await db.transaction((query,store)=>sync(query,store,{...data,master,tokenHash}))
        if(result[0]===200&&data.events.length&&!lastCopy)daily()
        return send(...result)
      }catch{
        cache=null
        return send(503,{error:'تعذّر الاتصال بقاعدة بيانات المتجر. أعد المزامنة لاحقًا.'})
      }
    }
    const file=path==='/'?'index.html':path.slice(1)
    if(!/^[a-zA-Z0-9_-]+\.[a-z0-9]+$/.test(file)||!Object.hasOwn(types,file.split('.')[1]))return send(404,{})
    try{
      const body=readFileSync(join(home,'public',file))
      res.writeHead(200,{'Content-Type':types[file.split('.')[1]]})
      res.end(body)
    }catch{send(404,{})}
  })
  server.on('close',()=>{
    clearInterval(timer)
    const close=()=>copying?setTimeout(close,20):db.close()
    close()
  })
  return server
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  const cloud=process.env.DATABASE_URL!==undefined
  if(!cloud && process.env.RAILWAY_PROJECT_ID && process.env.RAILWAY_VOLUME_MOUNT_PATH!=='/data'){
    throw Error('Attach persistent Railway storage at /data before starting Baqala')
  }
  if(process.env.RAILWAY_PROJECT_ID && (!/^[A-Za-z0-9_-]{32,100}$/.test(process.env.SHOP_KEY||'') || process.env.DATA_DIR!=='/data')){
    throw Error('Set SHOP_KEY to a random base64url secret (32-100 characters) and use DATA_DIR=/data')
  }
  if(process.getuid?.()===0 && process.env.DATA_DIR==='/data' && existsSync('/data')){
    chownSync('/data',1000,1000)
    process.setgroups([])
    process.setgid(1000)
    process.setuid(1000)
  }
  const port=Number(process.env.PORT||4173),host=process.env.HOST||'127.0.0.1'
  let server
  if(cloud){
    validateKey(process.env.SHOP_KEY)
    const folder=process.env.RAILWAY_PROJECT_ID
      ?(process.env.RAILWAY_VOLUME_MOUNT_PATH==='/data'?'/data':null)
      :process.env.DATA_DIR
    try{
      const db=await connectPostgres(process.env.DATABASE_URL,process.env.PG_CA_CERT)
      server=createSyncServer(db,process.env.SHOP_KEY,folder)
    }catch{
      console.error('PostgreSQL startup failed. Check DATABASE_URL, TLS and schema permissions.')
      process.exitCode=1
    }
  }else server=makeServer()
  server?.listen(port,host,()=>console.log('Baqala running at http://'+host+':'+port+' ('+(cloud?'PostgreSQL':'SQLite')+')'))
}
