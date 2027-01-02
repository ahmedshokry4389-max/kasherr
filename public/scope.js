import {can,isAdmin} from './access.js'
import {costFlags,project,appendEvent,reindex} from './model.js'

// Apply the same invoice rules to the server response and the receipt viewer.
export function canReadRow(m,user,r){
  const has=k=>can(user,k)
  if(!user||isAdmin(user))return true
  const kind=r.kind||r.type
  if(has('reports')&&(has('accounts')||kind==='sale'))return true
  if(['sale','buy'].includes(kind)&&has(kind+'Return'))return true
  if(r.party&&has(m.people.get(r.party)?.kind==='customer'?'customers':'suppliers'))return true
  if(r.shift&&has('shifts')&&(has('allShifts')||m.shifts.get(r.shift)?.actor===user.key))return true
  if(r.type==='waste')return has('waste')||has('accounts')
  if(r.type==='count')return has('counts')
  if(['expense','payment'].includes(r.type)&&has('accounts'))return true
  return r.actor===user.key&&has(r.type==='payment'?(m.people.get(r.party)?.kind==='customer'?'collect':'settle'):kind)
}

// A non-admin terminal receives a materialized view, never the raw event log.
// In particular other users' credentials and recovery records stay on the server.
export function employeeView(m,user,device,seq){
  if(!user?.active||isAdmin(user))throw Error('Invalid employee view')
  const has=k=>can(user,k)
  const accounts=has('accounts'),cost=accounts||has('product')||has('buy')
  const inventory=['sale','buy','stock','saleReturn','buyReturn'].some(has)
  const withoutCost=lots=>lots?.map(l=>({...l,value:0}))
  const products=[],archived=[]
  if(inventory)for(const p of m.goods.values()){
    // Preserve the keys required by old returns, but never list deleted items
    // in the employee catalog (including on clients awaiting an update).
    if(p.archived&&!has('saleReturn')&&!has('buyReturn')&&!has('product'))continue
    const list=p.archived?archived:products
    list.push(cost?p:{...p,cost:0,packCost:undefined,restrictedCost:true,lots:p.lots.map(l=>({...l,value:0,...(has('sale')?{costFlags:costFlags(p,l)}:{})}))})
  }
  const parties=[]
  for(const p of m.people.values()){
    const customer=p.kind==='customer',kind=customer?'sale':'buy'
    if(has(customer?'customers':'suppliers'))parties.push(p)
    else if(accounts||has(kind)||has(kind+'Return')||has('reports')&&customer){
      const balance=accounts||has(kind+'Return')
      parties.push({key:p.key,name:p.name,kind:p.kind,phone:'',balance:balance?p.balance:0,advance:balance?p.advance:0})
    }
  }
  const journal=[]
  for(const r of m.journal){
    const readable=canReadRow(m,user,r)
    if(!readable&&!accounts)continue
    if(!readable){
      journal.push({date:r.date,time:r.time,type:r.type,kind:r.kind,sum:r.sum,profit:r.profit,cash:r.cash,card:r.card,discount:r.discount})
      continue
    }
    const row={...r}
    delete row.beforeQuotes;delete row.reappliedProfit
    if(!accounts)row.profit=0
    if(!cost){
      if(r.type==='waste')row.sum=0
      if(r.lines)row.lines=r.lines.map(l=>({...l,cost:0,costValue:0,allocations:withoutCost(l.allocations)}))
    }
    journal.push(row)
  }
  const shifts=[]
  for(const s of m.shifts.values()){
    if(has('allShifts')||has('shifts')&&s.actor===user.key)shifts.push({...s,rows:s.rows.map(r=>r.id)})
    else if(s.device===device&&!s.close)shifts.push({id:s.id,device,actor:s.actor,operator:s.operator,rows:[]})
  }
  return {seq,user,products,archived,parties,shifts,journal,...(has('storeBook')?{storeDebts:[...m.storeDebts],storeBook:m.storeBook.map(({allocations,...row})=>has('stock')&&allocations?
    {...row,allocations:cost?allocations:allocations.map(withoutCost)}:row)}:{}),shop:{name:m.shop.name,owner:m.shop.owner,appearance:m.shop.appearance}}
}

// Reconstruct shared references (invoice/shift rows and live balances) so that
// offline changes use exactly the same ledger operations as a full terminal.
export function fromEmployeeView(view,pending){
  const {user,shop,products,archived=[],parties,shifts,journal}=structuredClone(view)
  if(!user?.active||isAdmin(user))throw Error('تعذّر تحميل صلاحيات الموظف')
  const m=project([])
  m.shop=shop
  m.storeBook=structuredClone(view.storeBook||[])
  if(can(user,'storeBook'))m.storeDebts=new Map(structuredClone(view.storeDebts||[]))
  m.staff.set(user.key,user)
  for(const p of products.concat(archived)){
    m.goods.set(p.key,p)
    m.versions.set(p.id,p)
    for(const code of [p.code,p.packCode])if(code)m.codes.set(code,p.key)
  }
  for(const p of parties)m.people.set(p.key,p)
  reindex(m)
  m.journal=journal.sort((a,b)=>b.time-a.time)
  const rows=new Map()
  for(const r of journal){
    if(r.id)rows.set(r.id,r)
    if(r.returned)m.invoices.set(r.id,r)
  }
  for(const s of shifts){
    s.rows=s.rows.map(id=>rows.get(id)).filter(Boolean)
    m.shifts.set(s.id,s)
    if(!s.close)m.active.set(s.device,s)
  }
  for(const e of pending){
    try{appendEvent(m,e)}
    catch(error){m.conflicts.push({event:e,reason:error.message})}
  }
  return m
}
