import {DatabaseSync,backup} from 'node:sqlite'
import {randomBytes} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'

const sqliteSchema=`
  CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE, body TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY,v TEXT);
  CREATE TABLE IF NOT EXISTS terminals(id TEXT PRIMARY KEY, token TEXT UNIQUE, name TEXT, seen INTEGER);
  CREATE TABLE IF NOT EXISTS reviews(id TEXT PRIMARY KEY, device TEXT, kind TEXT, reason TEXT, time INTEGER);
`
const storeId=()=>randomBytes(16).toString('hex')
const health='SELECT coalesce(max(seq),0) AS n FROM events'
const storeRow="SELECT v FROM meta WHERE k='store'"

// The SQLite connection and the in-memory ledger both serve one batch at a time.
function serialize(){
  let tail=Promise.resolve()
  return task=>{
    const next=tail.then(task)
    tail=next.catch(()=>{})
    return next
  }
}

export function openSQLite(folder){
  const db=new DatabaseSync(join(folder,'store.sqlite'))
  db.exec('PRAGMA journal_mode=WAL;'+sqliteSchema)
  db.prepare("INSERT OR IGNORE INTO meta VALUES ('store',?)").run(storeId())
  const queue=serialize()
  function query(sql,...values){
    const stmt=db.prepare(sql)
    if(stmt.columns().length)return stmt.all(...values)
    stmt.run(...values)
    return []
  }
  return {
    latest:()=>queue(()=>query(health)[0].n),
    transaction:fn=>queue(async()=>{
      db.exec('BEGIN IMMEDIATE')
      try{
        const result=await fn(query,query(storeRow)[0].v)
        db.exec('COMMIT')
        return result
      }catch(err){
        db.exec('ROLLBACK')
        throw err
      }
    }),
    copy:file=>queue(()=>backup(db,file,{rate:200})),
    close:()=>queue(()=>db.close())
  }
}

// Only use the database endpoint and credentials from the URL. Query parameters
// must never disable certificate checks or replace the server's TLS options.
export function postgresOptions(url,ca){
  const parsed=new URL(url)
  if(!['postgres:','postgresql:'].includes(parsed.protocol)||!parsed.hostname||
    !parsed.username||!parsed.password||parsed.pathname.length<2)throw Error('Invalid DATABASE_URL')
  return {
    host:parsed.hostname.replace(/^\[|\]$/g,''),port:Number(parsed.port||5432),
    database:decodeURIComponent(parsed.pathname.slice(1)),
    user:decodeURIComponent(parsed.username),password:decodeURIComponent(parsed.password),
    ssl:{rejectUnauthorized:true,...(ca?{ca:ca.replace(/\\n/g,'\n')}:{})},
    max:3,connectionTimeoutMillis:6000,idleTimeoutMillis:30000,query_timeout:15000
  }
}

export async function connectPostgres(url,ca){
  const {Pool}=await import('pg')
  const pool=new Pool(postgresOptions(url,ca))
  pool.on('error',()=>console.error('PostgreSQL connection interrupted'))
  try{return await openPostgres(pool)}
  catch(err){await pool.end();throw err}
}

export async function openPostgres(pool){
  const queue=serialize()
  const run=fn=>queue(async()=>{
    const client=await pool.connect()
    let discard=false
    try{
      await client.query('BEGIN')
      await client.query('SET LOCAL search_path = pg_catalog, kasherr, pg_temp')
      const result=await fn(client)
      await client.query('COMMIT')
      return result
    }catch(err){
      try{await client.query('ROLLBACK')}catch{discard=true}
      throw err
    }finally{client.release(discard)}
  })
  await run(async client=>{
    await client.query('SELECT pg_advisory_xact_lock(1781335142)')
    await client.query(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'))
    await client.query("INSERT INTO kasherr.meta(k,v) VALUES ('store',$1) ON CONFLICT(k) DO NOTHING",[storeId()])
  })
  function transaction(fn){
    return run(async client=>{
      const query=async(sql,...args)=>{
        let i=0
        return (await client.query(sql.replace(/\?/g,()=>'$'+(++i)),args)).rows
      }
      // Serialize across server processes before reading the latest sequence.
      const [row]=await query(storeRow+' FOR UPDATE')
      if(!row?.v)throw Error('Missing store identifier')
      return fn(query,row.v)
    })
  }
  return {
    latest:async()=>(await pool.query('SELECT coalesce(max(seq),0) AS n FROM kasherr.events')).rows[0].n,
    transaction,
    copy:file=>transaction(query=>snapshot(query,file)),
    close:()=>queue(()=>pool.end())
  }
}

// Use the same restore format locally and in the cloud. Read in bounded pages.
async function snapshot(query,file){
  const db=new DatabaseSync(file)
  try{
    db.exec('BEGIN;'+sqliteSchema)
    for(const [table,columns,key] of [
      ['meta','k,v','k'],['events','seq,id,body','seq'],
      ['terminals','id,token,name,seen','id'],['reviews','id,device,kind,reason,time','id']
    ]){
      const names=columns.split(',')
      db.exec('DELETE FROM '+table)
      const insert=db.prepare('INSERT INTO '+table+' ('+columns+') VALUES ('+names.map(()=>'?').join(',')+')')
      let after
      for(;;){
        const rows=await query('SELECT '+columns+' FROM '+table+(after===undefined?'':' WHERE '+key+'>?')+
          ' ORDER BY '+key+' LIMIT 500',...(after===undefined?[]:[after]))
        for(const row of rows)insert.run(...names.map(name=>row[name]))
        if(rows.length<500)break
        after=rows.at(-1)[key]
      }
    }
    db.exec('COMMIT')
  }finally{db.close()}
}
