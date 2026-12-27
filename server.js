import {createServer} from 'node:http'
import {DatabaseSync,backup} from 'node:sqlite'
import {payload} from './public/auth.js'
import {randomBytes, timingSafeEqual, createHash, createPublicKey, verify as verifyData} from 'node:crypto'
import {chownSync,readFileSync, readdirSync, renameSync, unlinkSync, mkdirSync, existsSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {valid, project, appendEvent, day} from './public/model.js'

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
  if(secret.length<24) throw Error('SHOP_KEY must be at least 24 characters')
  const db=new DatabaseSync(join(folder,'store.sqlite'))
  db.exec('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE, body TEXT NOT NULL); CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY,v TEXT);')
  db.prepare("INSERT OR IGNORE INTO meta VALUES ('store',?)").run(randomBytes(16).toString('hex'))
  const store=db.prepare("SELECT v FROM meta WHERE k='store'").get().v
  const put=db.prepare('INSERT INTO events(id,body) VALUES(?,?)')
  const lookup=db.prepare('SELECT body FROM events WHERE id=?')
  const page=db.prepare('SELECT seq,body FROM events WHERE seq>? ORDER BY seq LIMIT 201')
  const last=db.prepare('SELECT coalesce(max(seq),0) AS n FROM events')
  db.exec(`CREATE TABLE IF NOT EXISTS terminals(id TEXT PRIMARY KEY, token TEXT UNIQUE, name TEXT, seen INTEGER);
    CREATE TABLE IF NOT EXISTS reviews(id TEXT PRIMARY KEY, device TEXT, kind TEXT, reason TEXT, time INTEGER)`)
  let cache,version=-1
  function ledger(){
    const n=last.get().n
    if(!cache||version!==n){
      cache=project(db.prepare('SELECT body FROM events ORDER BY seq').iterate().map(r=>JSON.parse(r.body)))
      version=n
    }
    return cache
  }
  const folderCopies=join(folder,'backups')
  let copying=false,lastCopy='',backupError=false
  async function daily(){
    if(copying||!last.get().n)return
    const today=day(Date.now())
    if(lastCopy===today)return
    copying=true
    try{
      mkdirSync(folderCopies,{recursive:true,mode:0o700})
      const file=join(folderCopies,'baqala-'+today+'.sqlite')
      if(!existsSync(file)){
        const temp=file+'.partial'
        await backup(db,temp,{rate:200})
        renameSync(temp,file)
      }
      const copies=readdirSync(folderCopies).filter(x=>/^baqala-\d{4}-\d\d-\d\d\.sqlite$/.test(x)).sort()
      for(const old of copies.slice(0,-14))unlinkSync(join(folderCopies,old))
      lastCopy=today
      backupError=false
    }catch(err){backupError=true;console.error('Daily SQLite backup failed',err.message)}
    finally{copying=false}
  }
  daily()
  const timer=setInterval(daily,60000)
  timer.unref()
  const terminal=db.prepare('SELECT id FROM terminals WHERE token=?')
  const devices=db.prepare('SELECT id,name,seen FROM terminals ORDER BY seen DESC')
  const reports=db.prepare('SELECT * FROM reviews ORDER BY time DESC')
  const server=createServer(async(req,res)=>{
    const send=(code,body)=>{res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(body))}
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Cache-Control','no-cache')
    res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' https: http://localhost:* http://127.0.0.1:*; frame-ancestors 'none'; object-src 'none'; base-uri 'none'")
    const path=req.url.split('?')[0]
    if(path==='/health'){
      try{last.get();return send(200,{ok:true})}catch{return send(503,{ok:false})}
    }
    if(path==='/sync'){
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
      const client=master?null:terminal.get(tokenHash)
      if(req.method!=='POST'||(!master&&!client))return send(401,{error:'مفتاح الربط غير صحيح أو تم تغيير ربط الجهاز'})
      try{
        const parts=[]
        let n=0
        for await(const part of req){n+=part.length;if(n>8e6)return send(413,{});parts.push(part)}
        const {since,events,storeId,enroll}=JSON.parse(Buffer.concat(parts).toString())
        if(storeId&&storeId!==store)return send(409,{error:'الخادم مرتبط بمتجر مختلف'})
        if(!Number.isSafeInteger(since)||since<0||since>last.get().n||!Array.isArray(events)||events.length>100||!events.every(valid))return send(400,{error:'راجع بيانات المزامنة'})
        if(master&&!enroll&&db.prepare('SELECT 1 FROM terminals LIMIT 1').get())return send(401,{error:'حدّث البرنامج واربط الجهاز بمفتاح المتجر'})
        const m=ledger()
        if(client&&terminal.get(tokenHash)?.id!==client.id)return send(401,{error:'تم تغيير ربط الجهاز'})
        const device=client?.id||enroll?.id
        if(device&&m.blocked.has(device))return send(403,{revoked:true,error:'تم فصل هذا الجهاز بواسطة الأدمن'})
        if(enroll){
          if(!master||!/^[-a-zA-Z0-9]{8,80}$/.test(enroll.id)||typeof enroll.token!=='string'||!/^[a-f0-9-]{72}$/.test(enroll.token)||typeof enroll.name!=='string'||!enroll.name.trim()||enroll.name.length>80)return send(400,{error:'راجع بيانات الجهاز'})
          db.prepare('INSERT INTO terminals VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET token=excluded.token,name=excluded.name,seen=excluded.seen').run(device,hash('Bearer '+enroll.token).toString('hex'),enroll.name.trim(),Date.now())
        }
        if(client)db.prepare('UPDATE terminals SET seen=? WHERE id=? AND seen<?').run(Date.now(),device,Date.now()-60000)
        db.exec('BEGIN IMMEDIATE')
        try{
          for(const event of events){
            const old=lookup.get(event.id), body=JSON.stringify(event)
            if(!old){
              if(event.type==='device'&&device&&event.key===device)throw Object.assign(Error('لا يمكنك فصل جهازك الحالي'),{eventId:event.id})
              appendEvent(m,event,verifyEvent)
              put.run(event.id,body)
            }else if(old.body!==body) throw Error('Duplicate ID')
          }
          version=last.get().n
          const reviews=reports.all().filter(x=>!m.reviewed.has(x.id)).slice(0,200)
          const terminals=devices.all()
          const rows=page.all(since)
          db.exec('COMMIT')
          if(events.length&&!lastCopy)daily()
          return send(200,{store,devices:terminals,reviews,lastCopy,backupError,rows:rows.slice(0,200).map(r=>({seq:r.seq,event:JSON.parse(r.body)})),more:rows.length>200})
        }catch(err){
          cache=null
          db.exec('ROLLBACK')
          if(err.eventId&&events.some(e=>e.id===err.eventId)){
            if(device)db.prepare('INSERT OR IGNORE INTO reviews VALUES(?,?,?,?,?)').run(err.eventId,device,events.find(e=>e.id===err.eventId).type,err.message,Date.now())
            return send(409,{rejected:err.eventId,error:err.message})
          }
          throw err
        }
      }catch{return send(400,{error:'تعذر قبول الحركات. راجع نسخة البيانات.'})}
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
  if(process.env.RAILWAY_PROJECT_ID && process.env.RAILWAY_VOLUME_MOUNT_PATH!=='/data'){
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
  makeServer().listen(port,host,()=>console.log('Baqala running at http://'+host+':'+port))
}
