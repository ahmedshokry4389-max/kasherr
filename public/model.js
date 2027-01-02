import {validAccess,isAdmin,can,canManage,requiredRight} from './access.js'
// Prices are in piastres and quantities in thousandths of a unit.
export const uid=()=>crypto.randomUUID()
export const lineTotal=(price,qty)=>Math.round(price*qty/1000)
export const total=lines=>lines.reduce((n,l)=>n+lineTotal(l.price,l.qty),0)
// Split a fixed discount in piastres using cumulative proportional rounding.
// This keeps the last piastre even for repeated partial carton returns.
function share(amount,part,whole){
  const size=BigInt(whole)
  return Number((BigInt(amount)*BigInt(part)+size/2n)/size)
}
// Rates are stored in hundredths of one percent. Round once per invoice.
export const percentageDiscount=(gross,rate)=>share(gross,rate,10000)
function validPayment(e){
  const gross=total(e.lines),discount=e.discount??0,net=gross-discount
  if(!num(gross)||!num(discount)||discount>gross||!num(e.paid)||e.paid>net)return false
  if(!str(e.party)&&!(e.party===''&&e.paid===net))return false
  if(e.discountRate!==undefined&&(!num(e.discountRate)||e.discountRate>10000||
    e.method===undefined||discount!==percentageDiscount(gross,e.discountRate)))return false
  switch(e.method){
    case undefined:return !discount // Older invoices infer payment from the amount paid.
    case 'cash':return e.paid===net
    case 'card':return net>0&&e.paid===net
    case 'credit':return net>0&&e.paid===0
    case 'partial':return e.paid>0&&e.paid<net
    default:return false
  }
}
// A line snapshots its invoiced unit. Stock and returned quantities use the
// base unit, so later edits to the product cannot change invoice history.
export const stockQty=l=>l.qty*(l.packSize??1)
// Parse at the input boundary. Cart quantities stay in thousandths.
export function cartonQuantity(input){
  const text=String(input).trim().replace(/[٠-٩]/g,c=>c.charCodeAt(0)-1632).replace(/[٫,]/g,'.').replace(/⁄/g,'/')
  const mixed=text.match(/^(?:(\d+)\s*)?([¼½¾])$/)
  const ratio=text.match(/^(?:(\d+)\s+)?([123])\s*\/\s*([24])$/)
  let n
  if(mixed)n=Number(mixed[1]||0)*1000+{'¼':250,'½':500,'¾':750}[mixed[2]]
  else if(ratio&&+ratio[2]<+ratio[3])n=Number(ratio[1]||0)*1000+1000*ratio[2]/ratio[3]
  else if(/^(?:\d+|\d*\.\d{1,3})$/.test(text))n=Number(text)*1000
  if(!Number.isSafeInteger(n)||n<=0||n>1e11||n%250)throw Error('اكتب عدد كراتين أو كسر مثل ¼ أو ½ أو ¾')
  return n
}
export function cartonText(n){
  const fraction=['','¼','½','¾'][n%1000/250]
  return fraction?(n>=1000?Math.floor(n/1000)+' ':'')+fraction:String(n/1000)
}
export const fractional=unit=>/^(كجم|كيلو( جرام|جرام)?|كغ|جرام|جم|غرام|لتر|مل|متر|سم|طن|kg|g|l|ml|m)$/i.test(unit.trim())
export const validQty=(unit,n)=>n%1000===0||fractional(unit)
export const validDate=v=>!v||typeof v==='string'&&/^\d{4}-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v
export const unitPrice=(p,carton,sale,wholesale=false)=>sale&&wholesale?
  (carton?p.packWholesale:p.wholesale):carton?
  (sale?p.packPrice??p.price*p.packSize:p.packCost??p.cost*p.packSize):
  (sale?p.price:p.cost)
export function invoiceLine(p,carton,sale,qty=1000,wholesale=false){
  if(carton&&!p.packSize)throw Error('حدّد عدد القطع في الكرتونة للصنف أولًا')
  const price=unitPrice(p,carton,sale,wholesale)
  if(price==null)throw Error('سجّل سعر الجملة لهذه الوحدة في بيانات الصنف أولًا')
  return {key:p.key,name:p.name,qty,unit:carton?'كرتونة':p.unit,
    price,...(sale?{priceRev:p.id,wholesale}:{}),cost:unitPrice(p,carton,false),
    ...(carton?{packSize:p.packSize,baseUnit:p.unit}:{})}
}
export function fitsStock(goods,lines){
  const used=new Map()
  for(const l of lines){
    const sum=(used.get(l.key)||0)+stockQty(l)
    if(!goods.has(l.key)||sum>goods.get(l.key).stock)return false
    used.set(l.key,sum)
  }
  return true
}
export const day=time=>{
  const d=new Date(time)
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
}
export const stamp=(type,data)=>({v:2,...data,...(type==='storeBook'&&data.kind==='supply'?{trackShop:true}:{}),type,id:uid(),time:Date.now()})
// Keep the signed entry timestamp for auditing. The document date is a calendar
// day, independent of the terminal's timezone and of the active cash drawer.
export const historical=e=>e.type==='pastInvoice'||['sale','buy'].includes(e.type)&&e.invoiceDate!==undefined
function validHistory(e){
 const offset=e.invoiceOffset??0
 if(!Number.isInteger(offset)||offset < -840||offset>720)return false
 const created=new Date(e.time-offset*60000)
 return e.v===2&&str(e.party)&&!e.shift&&str(e.invoiceDate)&&validDate(e.invoiceDate)&&
   e.invoiceDate>='1970-01-01'&&Number.isFinite(+created)&&e.invoiceDate<created.toISOString().slice(0,10)&&
   (e.type==='pastInvoice'?num(e.amount)&&e.amount>0&&e.lines===undefined&&e.paid===undefined&&
     (e.note===undefined||typeof e.note==='string'&&e.note.length<=300):
    ['cash','partial','credit'].includes(e.method)&&total(e.lines)>(e.discount||0))
}
export const cashTypes=['sale','buy','payment','expense','refund','invoiceTrash']
const str=x=>typeof x==='string'&&x.trim().length>0&&x.length<=150
const num=x=>Number.isSafeInteger(x)&&x>=0&&x<=1e12
const packSize=n=>Number.isSafeInteger(n)&&n>=2&&n<=1000000
// Enter whole cartons once. The inventory, warning threshold and sales lines
// always use individual pieces, while the original carton prices stay exact.
export function cartonEntry({packSize:size,packCost,packPrice,packWholesale,open,min}){
  if(!packSize(size))throw Error('حدّد عدد القطع في الكرتونة، قطعتين على الأقل')
  if(!num(packCost)||!num(packPrice)||packWholesale!=null&&!num(packWholesale))throw Error('راجع أسعار الكرتونة')
  if(!num(open)||!num(min)||!num(open*size)||!num(min*size)||open%1000||min%1000)throw Error('أدخل رصيد البداية وحد التنبيه بأعداد صحيحة من الكراتين')
  if(!Number.isSafeInteger(packCost*(open/1000)))throw Error('قيمة رصيد البداية كبيرة جدًا')
  return {unit:'قطعة',entryUnit:'كرتونة',open:open*size,min:min*size,cost:Math.round(packCost/size),
    price:Math.round(packPrice/size),wholesale:packWholesale==null?null:Math.round(packWholesale/size)}
}
function validPackaging(p){
  if(p.entryUnit==='كرتونة'){
    if(!packSize(p.packSize)||p.open%p.packSize||p.min%p.packSize)return false
    try{
      const fields=cartonEntry({...p,open:p.open/p.packSize,min:p.min/p.packSize})
      if(!Object.entries(fields).every(([k,v])=>p[k]===v))return false
    }catch{return false}
  }
  if(p.wholesale!=null&&!num(p.wholesale)||p.packWholesale!=null&&!num(p.packWholesale)||!validDate(p.expiry))return false
  if(p.packSize===undefined)return p.packWholesale==null&&p.packPrice==null&&p.packCost==null&&!p.packCode
  return packSize(p.packSize)&&p.unit!=='كرتونة'&&
    (p.packCode===undefined||typeof p.packCode==='string'&&p.packCode.length<=100&&(!p.packCode||p.packCode!==p.code))&&
    num(unitPrice(p,true,true))&&num(unitPrice(p,true,false))
}
export function validInvoiceQty(l,sale){
  if(!l.packSize)return validQty(l.unit,l.qty)
  return l.qty%1000===0||sale&&l.qty%250===0&&stockQty(l)%1000===0
}
function validLine(l){
  if(!l||!str(l.key)||!str(l.name)||!str(l.unit)||!num(l.qty)||!l.qty||!num(l.price)||!num(l.cost))return false
  if(l.wholesale!==undefined&&typeof l.wholesale!=='boolean'||!validDate(l.expiry)||l.priceRev!==undefined&&!str(l.priceRev))return false
  if(l.packSize===undefined)return true
  return packSize(l.packSize)&&l.unit==='كرتونة'&&str(l.baseUnit)&&num(stockQty(l))
}
const array=a=>Array.isArray(a)&&a.length>0&&a.length<=500
const encoded=(v,n)=>typeof v==='string'&&v.length===n&&/^[a-zA-Z0-9+/]+=*$/.test(v)
function authFields(auth){
  return encoded(auth?.pub,124)&&encoded(auth.iv,16)&&encoded(auth.salt,24)&&typeof auth.sealed==='string'&&auth.sealed.length>=160&&auth.sealed.length<=512
}
export const defaultAppearance={primary:'#2e609d',sidebar:'#203951',logo:''}
export function validAppearance(a){
  const color=v=>typeof v==='string'&&/^#[\da-f]{6}$/i.test(v)
  return !!a&&color(a.primary)&&color(a.sidebar)&&typeof a.logo==='string'&&a.logo.length<=65536&&
    (a.logo===''||/^data:image\/(?:webp;base64,UklGR|png;base64,iVBORw0KGgo)[a-zA-Z0-9+/]+={0,2}$/.test(a.logo))&&
    Object.keys(a).every(k=>Object.hasOwn(defaultAppearance,k))
}
// Warehouse transfers use the saved retail price, without recording a cash sale.
export function storeTransfer(p,qty,carton){
 ensure(p&&!p.archived,'الصنف غير متاح')
 ensure(Number.isSafeInteger(qty)&&qty>0&&typeof carton==='boolean','راجع الكمية')
 const factor=carton?p.packSize:1
 ensure(factor&&validQty(p.unit,qty*factor)&&(!carton||qty%1000===0),'راجع الكمية ووحدة التوريد')
 ensure(qty*factor<=p.stock,'الكمية أكبر من رصيد المخزن المتاح')
 const price=unitPrice(p,carton,true)
 const amount=lineTotal(price,qty)
 ensure(num(amount)&&amount>0,'راجع سعر البيع في المخزون')
 return {key:p.key,name:p.name,qty,carton,factor,unit:carton?'كرتونة':p.unit,price,amount}
}
function validSupplyLine(l){
 return l&&str(l.name)&&str(l.key)&&num(l.qty)&&l.qty>0&&num(l.price)&&num(l.factor)&&str(l.unit)&&
  typeof l.carton==='boolean'&&num(l.amount)&&l.amount>0&&lineTotal(l.price,l.qty)===l.amount
}
function validSupply(e){
 if(e.cancelled!==undefined)return e.cancelled===true&&str(e.rev)&&e.amount===0&&e.items===undefined
 if(e.rev!==undefined&&(!str(e.rev)||!e.items))return false
 if(e.items===undefined)return validSupplyLine(e)
 return array(e.items)&&e.items.every(validSupplyLine)&&new Set(e.items.map(l=>l.key)).size===e.items.length&&total(e.items)===e.amount
}
function validStoreEntry(e){
 const date=e.businessDay
 return e.v===2&&typeof date==='string'&&date.length===10&&validDate(date)&&
  Number.isFinite(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date&&
  ['opening','supply','shift'].includes(e.kind)&&num(e.amount)&&str(e.name)&&typeof e.note==='string'&&e.note.length<=150&&
  (e.kind==='supply'?validSupply(e):e.rev===undefined||str(e.rev))
}
export function storeStatement(entries){
 const rows=[...entries].sort((a,b)=>a.businessDay.localeCompare(b.businessDay))
 let opening=0,supply=0,sold=0
 const history=rows.map(r=>{
  if(r.kind==='opening')opening=r.amount
  else if(r.kind==='supply'||r.kind==='shopOpening')supply+=r.amount
  else sold+=r.amount
  return {...r,balance:opening+supply-sold}
 })
 return {opening,supply,sold,balance:opening+supply-sold,history}
}
// Reuse the original quote for quantity corrections on the same unit.
export function supplyProduct(p,old){
 if(!old||!p)return p
 const available={...p,stock:p.stock+old.qty*old.factor}
 if(old.carton){
  if(old.factor===p.packSize)available.packPrice=old.price
 }else if(old.unit===p.unit){
  if(p.packSize)available.packPrice=unitPrice(p,true,true)
  available.price=old.price
 }
 return available
}
function applySupply(m,e,row,prev){
 ensure(!m.staff.size||can(m.staff.get(e.actor),'stock'),'تحتاج صلاحية المخزون للنقل إلى المحل')
 ensure(!prev?.cancelled,'تم إلغاء الفاتورة بالفعل')
 if(prev)ensure(prev.items&&prev.allocations,'حدّث بيانات الجهاز قبل تعديل التوريد')
 const prior=new Map(prev?.items.map((l,i)=>[l.key,{line:l,lots:prev.allocations[i]}]))
 const items=e.cancelled?[]:(e.items||[e]).map(l=>{
  const transfer=storeTransfer(supplyProduct(m.goods.get(l.key),prior.get(l.key)?.line),l.qty,l.carton)
  ensure(Object.keys(transfer).every(k=>transfer[k]===l[k]),'بيانات الصنف أو سعر البيع اتغيّرت. راجع التوريد')
  return transfer
 })
 const updated=new Map(items.map(l=>[l.key,l]))
 // Historical invoices predate quantity tracking. Preserve their policy on revision.
 row.trackShop=prev?!!prev.trackShop:e.trackShop===true
 const balances=new Map()
 if(row.trackShop)for(const key of new Set([...prior.keys(),...updated.keys()])){
  const p=m.goods.get(key),old=prior.get(key)?.line,next=updated.get(key)
  ensure(p&&!p.archived,'استرجع الصنف المحذوف من المخزون أولًا')
  const value=(p.shopStock||0)+(next?next.qty*next.factor:0)-(old?old.qty*old.factor:0)
  ensure(Number.isSafeInteger(value)&&value>=0,'راجع رصيد الصنف في المحل · '+p.name)
  balances.set(p,value)
 }
 // Validate the whole revision before changing any quantity.
 for(const [key,{line,lots}] of prior){
  const p=m.goods.get(key)
  ensure(p&&!p.archived,'استرجع الصنف المحذوف من المخزون أولًا')
  ensure(lots&&lots.reduce((n,l)=>n+l.qty,0)===line.qty*line.factor,'حدّث بيانات الجهاز قبل تعديل التوريد')
 }
 for(const [key,{line,lots}] of prior){
  const next=updated.get(key),keep=next?next.qty*next.factor:0
  const excess=line.qty*line.factor-keep
  if(excess>0)for(const lot of sliceLots(lots,keep,excess))receive(m.goods.get(key),lot)
 }
 row.allocations=items.map(l=>{
  const old=prior.get(l.key),before=old?old.line.qty*old.line.factor:0,after=l.qty*l.factor
  const retained=old?sliceLots(old.lots,0,Math.min(before,after)):[]
  return after>before?retained.concat(take(m.goods.get(l.key),after-before)):retained
 })
 row.invoiceId=prev?.invoiceId||prev?.id||e.id
 for(const [p,value] of balances)p.shopStock=value
 row.items=items
 if(!e.items&&!e.cancelled)Object.assign(row,items[0])
 if(e.cancelled)Object.assign(row,{cancelled:true,items:prev.items,businessDay:prev.businessDay})
 if(prev){
  const describe=r=>r.cancelled?'ملغاة':r.items.map(l=>l.name+' × '+l.qty/1000+' '+l.unit).join('، ')
  audit(m,e,(e.cancelled?'إلغاء':'تعديل')+' توريد '+row.invoiceId.slice(0,8),[['name',describe(prev),describe(row)]])
 }
}
function recordStoreEntry(m,e,operator){
 ensure(validStoreEntry(e),'راجع التاريخ وقيم حركة المحل')
 const rows=m.storeBook,prev=e.rev&&rows.find(r=>r.id===e.rev)
 if(e.rev){
  ensure(prev&&prev.kind===e.kind,'تم تعديل الحركة من جهاز آخر. راجع سجل المحل')
  ensure(e.kind==='supply'||!m.staff.size||isAdmin(m.staff.get(e.actor)),'التعديل للأدمن فقط')
 }
 if(e.kind==='opening'){
  ensure(prev||!rows.length,'تم تسجيل قيمة البضاعة الافتتاحية بالفعل')
  ensure(!rows.some(r=>r!==prev&&r.businessDay<e.businessDay),'تاريخ البداية بعد حركات مسجلة')
 }else{
  ensure(rows.length&&e.businessDay>=rows[0].businessDay,'سجّل قيمة البداية أولًا وراجع تاريخ الحركة')
 }
 if(e.kind==='shift')ensure(!rows.some(r=>r!==prev&&r.kind==='shift'&&r.businessDay===e.businessDay&&r.name.trim()===e.name.trim()),'الوردية مسجلة بالفعل في هذا اليوم. اختر اسمًا مختلفًا أو راجع الحركة')
 const row={id:e.id,kind:e.kind,businessDay:e.businessDay,name:e.name.trim(),amount:e.amount,note:e.note,operator,time:e.time}
 if(e.cancelled===true)ensure(e.kind==='supply'&&prev&&e.businessDay===prev.businessDay,'راجع الفاتورة الأصلية')
 const append=!prev&&m.bookLastDay!==undefined&&e.businessDay>=m.bookLastDay
 const next=append?rows:prev?rows.map(r=>r===prev?row:r):rows.concat(row)
 const {history,balance}=append?{history:[],balance:m.bookBalance+(e.kind==='shift'?-e.amount:e.amount)}:storeStatement(next)
 ensure(balance>=0&&history.every(r=>r.balance>=0),'مبيعات الوردية أكبر من قيمة البضاعة المتاحة. راجع التوريدات والتاريخ')
 ensure(Number.isSafeInteger(balance),'تجاوزت قيمة المحل الحد المسموح')
 if(e.kind==='supply')applySupply(m,e,row,prev)
 if(append)rows.push(row)
 m.bookBalance=balance
 m.bookLastDay=append?row.businessDay:history.at(-1).businessDay
 m.storeBook=next
 audit(m,e,'المحل · '+row.name,diff(prev,row,['businessDay','name','amount','qty','price','note']))
}
function validStoreDebt(e){
 return e.v===2&&['debt','payment'].includes(e.kind)&&num(e.amount)&&e.amount>0&&
  str(e.businessDay)&&validDate(e.businessDay)&&typeof e.note==='string'&&e.note.length<=150&&
  (e.account===undefined?e.kind==='debt'&&str(e.name)&&typeof e.phone==='string'&&e.phone.length<=40:str(e.account))
}
// Store credit is part of the manually recorded shift, never a second sale or drawer movement.
function recordStoreDebt(m,e,operator){
 ensure(validStoreDebt(e),'راجع بيانات مديونية المحل')
 const key=e.account??e.id,old=m.storeDebts.get(key)
 ensure(e.account?old:!old,'راجع حساب عميل المحل')
 const account=old||{key,name:e.name.trim(),phone:e.phone.trim(),debt:0,paid:0,balance:0,rows:[]}
 if(!old)ensure(![...m.storeDebts.values()].some(a=>a.name===account.name&&a.phone===account.phone),'العميل مسجّل في المحل. أضف الدين إلى حسابه الحالي')
 const payment=e.kind==='payment',change=payment?-e.amount:e.amount
 const row={id:e.id,kind:e.kind,amount:e.amount,businessDay:e.businessDay,time:e.time,operator,note:e.note}
 const rows=account.rows
 let index=rows.length
 while(index&&rows[index-1].businessDay>row.businessDay)index--
 const balance=(rows[index-1]?.balance||0)+change
 ensure(balance>=0&&(!payment||rows.slice(index).every(r=>r.balance>=e.amount)),'السداد يتجاوز مديونية العميل في هذا التاريخ أو بعده')
 ensure(Number.isSafeInteger(account.debt+e.amount),'المبلغ كبير جدًا')
 audit(m,e,'المحل · '+account.name+' · '+(payment?'سداد':'مديونية'),[['amount',account.balance,account.balance+change]])
 row.balance=balance
 for(let i=index;i<rows.length;i++)rows[i].balance+=change
 rows.splice(index,0,row)
 account[payment?'paid':'debt']+=e.amount
 account.balance+=change
 m.storeDebts.set(key,account)
}
export function valid(e){
  if(!e||!str(e.id)||!Number.isSafeInteger(e.time)||e.time<=0||e.time>=8640000000000000)return false
  if(e.actor!==undefined&&(!str(e.actor)||!encoded(e.signature,88)))return false
  if(e.shift!==undefined&&!str(e.shift)||e.device!==undefined&&!str(e.device))return false
  switch(e.type){
    case 'invoiceTrash':return e.v===2&&str(e.original)&&str(e.rev)&&str(e.reason)&&typeof e.hidden==='boolean'
    case 'storeBook':return validStoreEntry(e)
    case 'storeDebt':return validStoreDebt(e)
    case 'staff':return str(e.key)&&str(e.name)&&validAccess(e)&&typeof e.active==='boolean'&&
      authFields(e.auth)
    case 'recovery':return str(e.actor)&&authFields(e.auth)
    case 'recover':return str(e.actor)&&str(e.rev)&&authFields(e.auth)
    case 'device':return str(e.actor)&&str(e.key)&&typeof e.blocked==='boolean'
    case 'resolve':return str(e.key)
    case 'waste':return str(e.key)&&num(e.qty)&&e.qty>0&&str(e.reason)&&validDate(e.expiry)&&['تالف','هالك'].includes(e.kind)
    case 'open':return str(e.device)&&num(e.amount)
    case 'close':return str(e.device)&&str(e.shift)&&num(e.amount)&&typeof e.note==='string'&&e.note.length<=150
    case 'refund':return str(e.original)&&str(e.reason)&&array(e.items)&&e.items.every(l=>l&&num(l.index)&&num(l.qty)&&l.qty>0&&num(l.before))&&num(e.amount)&&num(e.paid)&&e.paid<=e.amount
    case 'shop':return str(e.name)&&str(e.owner)&&(e.appearance===undefined||validAppearance(e.appearance))
    case 'productStatus':return str(e.key)&&str(e.rev)&&typeof e.archived==='boolean'
    case 'product':return str(e.key)&&str(e.name)&&str(e.unit)&&str(e.category)&&
      (e.location===undefined||e.location==='warehouse'||e.location==='shop'&&str(e.businessDay)&&validDate(e.businessDay))&&
      (e.v!==2||/\p{L}/u.test(e.unit)&&validQty(e.unit,e.open)&&validQty(e.unit,e.min))&&
      typeof e.code==='string'&&e.code.length<=100&&[e.price,e.cost,e.min,e.open].every(num)&&validPackaging(e)
    case 'party':return str(e.key)&&str(e.name)&&typeof e.phone==='string'&&e.phone.length<=100&&['customer','supplier'].includes(e.kind)
    case 'sale':case 'buy':
      return array(e.lines)&&e.lines.every(l=>validLine(l)&&(l.savePrice===undefined||
        l.savePrice===true&&e.type==='sale'&&!historical(e)&&str(l.priceRev))&&(e.v===2?validInvoiceQty(l,e.type==='sale'):!l.packSize||l.qty%1000===0))&&
        validPayment(e)&&(!historical(e)||validHistory(e))
    case 'count':return str(e.key)&&Number.isSafeInteger(e.before)&&num(Math.abs(e.before))&&num(e.after)
    case 'pastInvoice':return validHistory(e)
    case 'payment':return str(e.party)&&num(e.amount)&&e.amount>0
    case 'expense':return str(e.name)&&num(e.amount)&&e.amount>0
    default:return false
  }
}
function ensure(ok,reason){
  if(!ok)throw Error(reason)
}
export function authorize(m,e,verify){
  const first=m.staff.size===0
  if(first&&e.type!=='staff'){
    ensure(e.actor===undefined,'الحساب غير موجود')
    return
  }
  const actor=first?e:m.staff.get(e.actor)
  ensure(actor?.active&&actor.key===e.actor,'الحساب غير نشط أو الحركة غير موقعة')
  if(e.type==='recover'||e.type==='recovery'){
    ensure(actor.role==='manager','الاسترجاع للأدمن الرئيسي فقط')
    if(e.type==='recover'){
      ensure(m.recovery&&e.rev===m.recovery.id,'رمز الاسترجاع غير صالح أو تم استخدامه')
      if(verify)verify(e,m.recovery.auth.pub)
      return
    }
  }
  if(verify)verify(e,actor.auth.pub)
  if(isAdmin(actor))return
  ensure(!historical(e),'الفواتير القديمة للأدمن فقط')
  const right=requiredRight(m,e)
  ensure(right&&can(actor,right),'لا تملك صلاحية تنفيذ هذه الحركة')
  if(e.type==='sale'){
    ensure(e.shift,'افتح وردية قبل البيع')
    ensure(!e.lines.some(l=>l.savePrice)||can(actor,'price'),'ليست لديك صلاحية تثبيت سعر البيع')
    ensure(!(e.discount||e.discountRate)||can(actor,'price'),'ليست لديك صلاحية خصم الفاتورة')
    ensure(e.paid===total(e.lines)-(e.discount||0)||can(actor,'credit'),'البيع الآجل غير مسموح لهذا الحساب')
    ensure(e.lines.every(l=>{
      const p=m.goods.get(l.key)
      const matches=x=>x&&x.key===p.key&&(!l.packSize||l.packSize===x.packSize&&l.baseUnit===x.unit)&&
        (can(actor,'price')||unitPrice(x,!!l.packSize,true,l.wholesale)===l.price)
      return p&&(matches(p)||matches(m.versions.get(l.priceRev)))
    }),'سعر البيع أو التعبئة تغيّر. راجع الفاتورة مع المدير')
  }
}
function saveStaff(m,e){
  const previous=m.staff.get(e.key)
  ensure(validAccess(e),'راجع صلاحيات الموظف')
  if(!m.staff.size)ensure(e.role==='manager'&&e.active,'أنشئ حساب المدير أولًا')
  else{
    const actor=m.staff.get(e.actor)
    ensure(canManage(actor,previous),'لا يمكنك إدارة هذا الحساب')
    if(e.role==='manager'||previous?.role==='manager'){
      ensure(previous?.role==='manager'&&e.role==='manager'&&e.active&&e.actor===e.key,'لا يمكن تغيير صلاحية الأدمن الرئيسي أو إيقافه')
    }
    if(e.role==='admin'&&actor.role!=='manager')ensure(e.key===actor.key&&e.active,'ترقية الموظفين للمالك فقط')
    if(e.key===actor.key)ensure(e.active&&previous.role===e.role,'لا يمكنك إيقاف نفسك أو تغيير دورك')
    if(e.rev!==undefined||previous?.rev!==undefined){
      ensure(e.rev===(previous?.id||''),'تغير الحساب من جهاز آخر. راجع الصلاحيات وأعد المحاولة')
    }
  }
  ensure(![...m.staff.values()].some(u=>u.key!==e.key&&u.name.trim().toLowerCase()===e.name.trim().toLowerCase()),'الاسم مستخدم بالفعل')
  m.staff.set(e.key,e)
}

// Refund the difference of rounded running totals to avoid fractional-cent drift.
export function refundQuote(m,original,items){
  const source=m.invoices.get(original)
  ensure(source,'الفاتورة الأصلية غير موجودة')
  ensure(!source.voided,'الفاتورة ملغاة')
  ensure(array(items),'اختر كمية واحدة على الأقل')
  const seen=new Set()
  let amount=0,profit=0
  const lines=items.map(({index,qty,before,pieces})=>{
    const l=source.lines[index]
    ensure(l&&!seen.has(index)&&num(qty)&&qty>0,'راجع كميات المرتجع')
    ensure(!m.goods.get(l.key)?.archived,'الصنف «'+l.name+'» محذوف. استرجعه من المخزون قبل تسجيل المرتجع')
    seen.add(index)
    ensure(before===source.returned[index]&&before+qty<=stockQty(l),'الكمية تتجاوز المتاح أو سبق إرجاعها')
    const factor=l.packSize??1
    if(l.packSize)ensure(qty%1000===0&&(pieces===true||qty%(factor*1000)===0),'أدخل عددًا صحيحًا من القطع أو الكراتين')
    const diff=price=>Math.round(price*(before+qty)/(factor*1000))-Math.round(price*before/(factor*1000))
    const discountedValue=source.discount?lineTotal(l.price,l.qty)-l.discount:0
    const value=source.discount?share(discountedValue,before+qty,stockQty(l))-share(discountedValue,before,stockQty(l)):diff(l.price)
    amount+=value
    if(source.v===2)ensure(validQty(l.baseUnit||l.unit,qty),'أدخل عددًا صحيحًا من القطع')
    const allocations=sliceLots(l.allocations||[],before,qty)
    const costValue=source.v===2?valueOf(allocations):diff(l.cost)
    if(source.type==='sale')profit+=costValue-value
    const trace={costValue,allocations}
    if(l.packSize&&pieces){
      return {...trace,key:l.key,name:l.name,unit:l.baseUnit,qty,value,price:Math.round(l.price/factor),fromPack:factor}
    }
    return {...l,...trace,qty:qty/factor,value}
  })
  const balance=m.people.get(source.party)?.balance||0
  const credit=Math.max(0,Math.min(amount,balance,source.sum-source.paid-source.credited))
  return {source,lines,amount,profit,paid:amount-credit,credit}
}
export const activeShift=(m,device)=>m.active.get(device)
function getShift(m,e){
  const shift=m.shifts.get(e.shift)
  const remote=e.type==='close'&&e.remote===true&&str(e.note)&&(!m.staff.size||isAdmin(m.staff.get(e.actor)))
  ensure(shift&&!shift.close&&(shift.device===e.device||remote),'الوردية مغلقة أو تتبع جهازًا آخر')
  const actor=m.staff.get(e.actor)
  ensure(shift.actor===e.actor||(e.type==='close'&&can(actor,'allShifts'))||(e.type==='refund'&&isAdmin(actor)),'الوردية تخص موظفًا آخر')
  return shift
}
// Track physical lots separately from the product's last purchase quote.
// Keep whole piastres per lot. Rounding differences stay in the unsold balance.
const lotOrder=(a,b)=>(a.expiry||'9999-12-31').localeCompare(b.expiry||'9999-12-31')
function receive(p,lot){
  if(!lot.qty)return
  if(p.location==='shop')p.warehouseTracked=true
  const deficit=Math.min(lot.qty,Math.max(0,-p.stock))
  p.stock+=lot.qty
  if(deficit===lot.qty)return
  const qty=lot.qty-deficit,value=Math.round(lot.value*qty/lot.qty)
  const found=p.lots.find(x=>x.source===lot.source&&x.expiry===lot.expiry)
  if(found){found.qty+=qty;found.value+=value}
  else{p.lots.push({...lot,qty,value});p.lots.sort(lotOrder)}
}
function take(p,n,prefer){
  const parts=[]
  const order=prefer?[...p.lots.filter(prefer),...p.lots.filter(x=>!prefer(x))]:p.lots
  for(const lot of order){
    if(!n)break
    const qty=Math.min(n,lot.qty),value=Math.round(lot.value*qty/lot.qty)
    parts.push({...lot,qty,value})
    n-=qty;lot.qty-=qty;lot.value-=value;p.stock-=qty
  }
  p.lots=p.lots.filter(x=>x.qty)
  if(n){
    parts.push({qty:n,value:lineTotal(p.cost,n),expiry:'',source:p.id})
    p.stock-=n
  }
  return parts
}
function sliceLots(lots,start,qty){
  const parts=[]
  for(const l of lots){
    if(start>=l.qty){start-=l.qty;continue}
    const n=Math.min(l.qty-start,qty)
    const value=Math.round(l.value*(start+n)/l.qty)-Math.round(l.value*start/l.qty)
    parts.push({...l,qty:n,value})
    qty-=n;start=0
    if(!qty)break
  }
  return parts
}
const valueOf=lots=>lots.reduce((sum,x)=>sum+x.value,0)
function issue(m,e,reason){
  const item=m.issues.get(e.id)||{id:e.id,type:e.type,time:e.time,device:e.device,operator:m.staff.get(e.actor)?.name||m.shop.owner,reasons:[]}
  if(!item.reasons.includes(reason))item.reasons.push(reason)
  m.issues.set(e.id,item)
}
function audit(m,e,subject,changes){
  if(changes.length)m.audit.push({id:e.id,time:e.time,device:e.device,operator:m.staff.get(e.actor)?.name||m.shop.owner,subject,changes})
}
function diff(old,next,keys){
  return keys.filter(k=>JSON.stringify(old?.[k]??'')!==JSON.stringify(next[k]??'')).map(k=>[k,old?.[k],next[k]])
}
// Commit selected prices with the sale, after costing every line at the old revision.
function saveSalePrices(m,e){
  const updates=new Map()
  for(const [index,l] of e.lines.entries()){
    if(!l.savePrice)continue
    const p=m.goods.get(l.key)
    if(p.id!==l.priceRev||(l.packSize?l.packSize!==p.packSize||l.baseUnit!==p.unit:l.unit!==p.unit)){
      issue(m,e,'تغيّرت بيانات الصنف ولم يُثبّت سعر البيع · '+p.name)
      continue
    }
    const field=l.packSize?(l.wholesale?'packWholesale':'packPrice'):(l.wholesale?'wholesale':'price')
    if(!updates.has(p))updates.set(p,{id:e.id+'-'+index,prices:{}})
    const {prices}=updates.get(p)
    ensure(prices[field]===undefined||prices[field]===l.price,'اختر سعرًا واحدًا لتثبيته لنفس الصنف والوحدة')
    prices[field]=l.price
  }
  for(const [p,{id,prices}] of updates){
    audit(m,e,p.name,diff(p,prices,Object.keys(prices)))
    Object.assign(p,prices,{id})
    const {key,unit,price,wholesale,packSize,packPrice,packWholesale}=p
    m.versions.set(id,{id,key,unit,price,wholesale,packSize,packPrice,packWholesale})
  }
}
function addShopOpening(m,e,operator){
  ensure(!m.staff.size||can(m.staff.get(e.actor),'storeBook'),'تحتاج صلاحية حساب المحل')
  ensure(str(e.businessDay)&&validDate(e.businessDay),'راجع تاريخ رصيد المحل')
  if(!e.open)return
  const pack=e.entryUnit==='كرتونة',qty=pack?e.open/e.packSize:e.open
  const amount=lineTotal(unitPrice(e,pack,true),qty)
  ensure(num(amount)&&amount>0,'راجع سعر البيع لحساب قيمة رصيد المحل')
  const row={kind:'shopOpening',id:e.id,businessDay:e.businessDay,name:e.name,amount,qty,unit:pack?'كرتونة':e.unit,operator,time:e.time,note:''}
  const rows=m.storeBook
  ensure(!rows.length||rows[0].businessDay<=row.businessDay,'تاريخ الصنف قبل بداية حساب المحل')
  const balance=(m.bookBalance??storeStatement(rows).balance)+amount
  ensure(Number.isSafeInteger(balance),'تجاوزت قيمة المحل الحد المسموح')
  if(!rows.length)rows.push({...row,id:'start-'+e.id,kind:'opening',name:'بضاعة البداية',amount:0,qty:0})
  rows.push(row)
  m.bookLastDay=m.bookLastDay?([m.bookLastDay,row.businessDay].sort().pop()):storeStatement(rows).history.at(-1).businessDay
  m.bookBalance=balance
}
export const inWarehouse=p=>p.location!=='shop'||!!p.warehouseTracked||p.stock!==0
function product(m,e,operator){
  const prev=m.goods.get(e.key)
  ensure(!prev?.archived,'الصنف محذوف. استرجعه قبل التعديل')
  for(const code of [e.code,e.packCode]){
    if(code)ensure(!m.goods.get(m.codes.get(code))?.archived,'الباركود يخص صنفًا محذوفًا. استرجع الصنف من المخزون')
  }
  const p={...e,stock:prev?.stock??0,lots:prev?.lots||[]}
  delete p.shopStock
  delete p.warehouseTracked
  if(prev){
    p.location=prev.location
    if(prev.shopStock!=null)p.shopStock=prev.shopStock
    if(prev.warehouseTracked)p.warehouseTracked=true
  }else if(e.location==='shop'){
    addShopOpening(m,e,operator)
    p.shopStock=e.open
  }
  // The archive flag is projection state, never an editable product property.
  delete p.archived
  delete p.statusRev
  if((prev?.stock||prev?.shopStock)&&prev.unit!==e.unit&&e.v===2&&/\p{L}/u.test(prev.unit))throw Error('لا يمكن تغيير وحدة صنف له رصيد. أنشئ صنفًا جديدًا بالوحدة المطلوبة')
  for(const k of ['code','packCode']){
    if(prev?.[k])m.codes.delete(prev[k])
    if(p[k]&&m.codes.has(p[k])){
      issue(m,e,'الباركود '+p[k]+' مستخدم. أعد تعيينه للصنف '+p.name)
      p[k]=''
    }
  }
  for(const c of [p.code,p.packCode])if(c)m.codes.set(c,p.key)
  if(!prev){
    const value=e.entryUnit==='كرتونة'?e.packCost*(e.open/(1000*e.packSize)):lineTotal(e.cost,e.open)
    if(p.location!=='shop')receive(p,{qty:e.open,value,expiry:e.expiry||'',source:e.id})
  }
  else{
    if(prev.cost!==p.cost)for(const l of p.lots)l.value=lineTotal(p.cost,l.qty)
    if(e.expiry!==undefined&&prev.expiry!==e.expiry)for(const l of p.lots)if(l.source===prev.opening)l.expiry=e.expiry||''
    p.lots.sort(lotOrder)
  }
  p.opening=prev?.opening||e.id
  audit(m,e,p.name,diff(prev,p,['name','code','category','unit','cost','price','wholesale','packSize','packCode','packCost','packPrice','packWholesale','min','expiry']))
  m.goods.set(e.key,p)
  m.versions.set(e.id,e)
}
function member(m,e){
  const prev=m.staff.get(e.key)
  saveStaff(m,e)
  const changes=diff(prev,e,['name','active','role','permissions'])
  if(prev&&prev.auth.pub!==e.auth.pub)changes.push(['password',null,'تغيير كلمة المرور'])
  audit(m,e,e.name,changes)
}
// Quote the same FEFO allocations and proportional discount as a posted sale.
// Restricted tills use only below-cost flags, never confidential lot values.
export function costFlags(p,lot){
 const flags={}
 for(const pack of [false,true])for(const wholesale of [false,true]){
  const price=unitPrice(p,pack,true,wholesale)
  if(price==null||pack&&!p.packSize)continue
  flags[(pack?'pack':'unit')+(wholesale?'Bulk':'')]=BigInt(price)*BigInt(lot.qty)<BigInt(lot.value)*1000n*BigInt(pack?p.packSize:1)
 }
 return flags
}
export function saleRisks(goods,lines,discount=0){
 const copies=new Map(),warnings=[]
 let cumulative=0,allocated=0
 const gross=total(lines)
 for(const l of lines){
  if(!copies.has(l.key)){
   const p=goods.get(l.key)
   if(!p)throw Error('راجع الصنف قبل البيع')
   copies.set(l.key,{...p,lots:p.lots.map(lot=>({...lot}))})
  }
  const p=copies.get(l.key),value=lineTotal(l.price,l.qty)
  cumulative+=value
  const next=discount&&gross?share(discount,cumulative,gross):0
  const net=value-(next-allocated)
  allocated=next
  const parts=take(p,stockQty(l))
  if(p.restrictedCost){
   const k=(l.packSize?'pack':'unit')+(l.wholesale?'Bulk':'')
   const listed=unitPrice(p,!!l.packSize,true,!!l.wholesale)
   if(l.price<=listed&&parts.some(lot=>lot.costFlags?.[k]))warnings.push({name:l.name})
   else if(l.price<listed||net<value||parts.some(lot=>lot.costFlags?.[k]===undefined))warnings.push({name:l.name,unknown:true})
  }else if(net<valueOf(parts))warnings.push({name:l.name})
 }
 return warnings
}
// Reversals are posted today. Closed shifts and the original journal remain intact.
function changeInvoice(m,e,row){
 const source=m.invoices.get(e.original)
 ensure(source&&source.id!==e.id&&str(e.reason)&&typeof e.hidden==='boolean','راجع الفاتورة وسبب العملية')
 ensure((source.trashRev||source.id)===e.rev&&!!source.voided!==e.hidden,'تغيّرت حالة الفاتورة. راجع السلة')
 ensure(!source.returned.some(Boolean),'لا يمكن إلغاء فاتورة لها مرتجعات')
 const sale=source.type==='sale',out=sale!==e.hidden
 const products=new Map(),quotes=new Map(),lines=[]
 for(const l of source.lines){
  const original=m.goods.get(l.key)
  ensure(original&&!original.archived,'استرجع الصنف المحذوف أولًا')
  if(!products.has(l.key))products.set(l.key,{...original,lots:original.lots.map(x=>({...x}))})
  const p=products.get(l.key),n=stockQty(l)
  const copy={...l}
  if(out){
   ensure(p.stock>=n,'رصيد المخزن لا يكفي للصنف '+p.name)
   if(!sale)ensure(p.lots.filter(x=>x.source===source.id).reduce((a,x)=>a+x.qty,0)>=n,'صُرف من دفعة الشراء للصنف '+p.name+'، راجع الحركات المرتبطة أولًا')
   copy.allocations=take(p,n,sale?null:x=>x.source===source.id)
   copy.costValue=valueOf(copy.allocations)
  }else{
   ensure(l.allocations.reduce((a,x)=>a+x.qty,0)===n,'تعذّر تحديد الدفعات الأصلية')
   for(const lot of l.allocations)receive(p,lot)
  }
  if(!sale){
   const q=quotes.get(l.key)||{qty:0,value:0,pack:false}
   q.qty+=n;q.value+=lineTotal(l.price,l.qty)-(l.discount||0);q.pack||=!!l.packSize
   quotes.set(l.key,q)
  }
  lines.push(copy)
 }
 for(const [key,p] of products){
  const target=m.goods.get(key)
  target.stock=p.stock;target.lots=p.lots
  if(!sale){
   const q=quotes.get(key),old={cost:target.cost,packCost:target.packCost}
   if(e.hidden){
    if(target.stock>0){
     target.cost=Math.round(valueOf(target.lots)*1000/target.stock)
     if(target.packSize)target.packCost=Math.round(valueOf(target.lots)*1000*target.packSize/target.stock)
    }else if(source.beforeQuotes?.has(key))Object.assign(target,source.beforeQuotes.get(key))
   }else{
    source.beforeQuotes.set(key,old)
    target.cost=Math.round(q.value*1000/q.qty)
    if(target.packSize&&q.pack)target.packCost=Math.round(q.value*1000*target.packSize/q.qty)
    else delete target.packCost
   }
   audit(m,e,target.name,diff(old,target,['cost','packCost']))
  }
 }
 const sign=e.hidden?-1:1
 Object.assign(row,{type:e.hidden?'refund':source.type,kind:source.type,correction:e.hidden?'cancel':'restore',
  original:source.id,reason:e.reason,party:source.party,sum:source.sum,paid:source.paid,cash:source.cash*sign,lines})
 if(source.card)row.card=source.card*sign
 if(source.discount)row.discount=source.discount
 if(source.discountRate)row.discountRate=source.discountRate
 if(source.amountOnly)row.amountOnly=true
 else if(sale){
  if(!e.hidden){
   source.lines=lines.map(l=>({...l}))
   source.reappliedProfit=source.sum-lines.reduce((n,l)=>n+l.costValue,0)
  }
  row.profit=sign*(source.reappliedProfit??source.profit)
 }
 if(source.party)adjust(m.people.get(source.party),sign*(source.sum-source.paid))
 source.voided=e.hidden;source.trashRev=e.id
 source.trashInfo={time:e.time,operator:row.operator,reason:e.reason}
 m.hasCorrections=true
 audit(m,e,'فاتورة '+source.id.slice(0,8).toUpperCase(),[['invoiceTrash',e.hidden?'سارية':'ملغاة',(e.hidden?'إلغاء':'استعادة')+' · '+e.reason]])
}
function adjust(person,amount){
  const net=person.balance-(person.advance||0)+amount
  person.balance=Math.max(0,net)
  person.advance=Math.max(0,-net)
}
// The sync server validates in ledger order without rebuilding UI lists per row.
export {apply as applyLedgerEvent}
function apply(m,e,verify){
  authorize(m,e,verify)
  const {goods,people,staff,shifts,active}=m
  const operator=staff.get(e.actor)?.name||m.shop.owner
  switch(e.type){
    case 'storeBook':return recordStoreEntry(m,e,operator)
    case 'storeDebt':return recordStoreDebt(m,e,operator)
    case 'staff':return member(m,e)
    case 'recovery':
      ensure(m.staff.get(e.actor)?.role==='manager','الأدمن الرئيسي فقط')
      m.recovery=e
      return audit(m,e,operator,[['recovery',null,'إصدار رمز استرجاع']])
    case 'recover':{
      const prev=staff.get(e.actor)
      ensure(prev?.role==='manager'&&m.recovery,'رمز غير صالح')
      staff.set(e.actor,{...prev,auth:e.auth,id:e.id,rev:prev.id})
      m.recovery=null
      return audit(m,e,operator,[['password',null,'استرجاع الحساب وإبطال الرمز']])
    }
    case 'device':
      ensure(isAdmin(staff.get(e.actor))&&e.key!==e.device,'لا يمكن فصل جهازك الحالي')
      if(e.blocked)m.blocked.add(e.key)
      else m.blocked.delete(e.key)
      return audit(m,e,e.key,[['device',null,e.blocked?'فصل جهاز':'السماح بالربط']])
    case 'resolve':
      m.issues.delete(e.key)
      m.reviewed.add(e.key)
      return audit(m,e,e.key,[['resolve',null,'تمت مراجعة الحركة']])
    case 'shop':{
      const changes=diff(m.shop,e,['name','owner'])
      if(e.appearance!==undefined){
        ensure(validAppearance(e.appearance),'راجع ألوان المتجر وصيغة الشعار')
        const old=m.shop.appearance||defaultAppearance
        changes.push(...diff(old,e.appearance,['primary','sidebar']))
        if(old.logo!==e.appearance.logo)changes.push(['logo',old.logo?'شعار مخصص':'الافتراضي',e.appearance.logo?'شعار جديد':'الافتراضي'])
      }
      audit(m,e,e.name,changes)
      // A later name-only edit, including one from an older till, keeps the branding.
      m.shop=e.appearance||!m.shop.appearance?e:{...e,appearance:m.shop.appearance}
      return
    }
    case 'product':return product(m,e,operator)
    case 'productStatus':{
      const p=goods.get(e.key)
      ensure(p&&(p.statusRev||p.id)===e.rev&&!!p.archived!==e.archived,'تغيّرت حالة الصنف. راجع المخزون')
      ensure(!e.archived||p.stock===0&&!p.shopStock,'لا يمكن حذف الصنف قبل تسوية رصيده إلى صفر')
      p.archived=e.archived
      p.statusRev=e.id
      return audit(m,e,p.name,[['productStatus',e.archived?'نشط':'محذوف',e.archived?'محذوف':'نشط']])
    }
    case 'party':
      ensure(!people.has(e.key)||people.get(e.key).kind===e.kind,'نوع الحساب لا يمكن تغييره')
      audit(m,e,e.name,diff(people.get(e.key),e,['name','phone']))
      people.set(e.key,{...e,balance:people.get(e.key)?.balance??0,advance:people.get(e.key)?.advance??0});return
    case 'open':{
      ensure(!active.has(e.device),'هناك وردية مفتوحة بالفعل على هذا الجهاز')
      const shift={...e,operator,received:0,spent:0,expected:e.amount,rows:[]}
      shifts.set(e.id,shift)
      active.set(e.device,shift)
      return
    }
    case 'close':{
      const shift=getShift(m,e)
      if(e.remote)ensure(e.expected===shift.expected,'تغيّر رصيد الوردية، راجع الإغلاق من جديد')
      shift.close={...e,operator}
      shift.difference=e.amount-shift.expected
      active.delete(shift.device)
      if(e.remote)audit(m,e,shift.operator,[['close',shift.device,e.note]])
      return
    }
  }
  if(!historical(e)&&cashTypes.includes(e.type)&&e.device&&active.has(e.device))ensure(e.shift,'اربط الحركة بالوردية المفتوحة')
  const shift=e.shift?getShift(m,e):null
  const row={v:e.v,device:e.device,id:e.id,time:e.time,type:e.type,actor:e.actor,operator,shift:e.shift,date:day(e.time),sum:0,profit:0,cash:0}
  if(e.type==='invoiceTrash')changeInvoice(m,e,row)
  if(historical(e)){
    ensure(validHistory(e),'راجع تاريخ الفاتورة القديمة والحساب')
    Object.assign(row,{recordedAt:e.time,date:e.invoiceDate,time:Date.parse(e.invoiceDate+'T12:00:00Z')+(e.invoiceOffset??0)*60000})
  }
  if(e.type==='pastInvoice'){
    const person=people.get(e.party)
    ensure(person,'الحساب غير موجود')
    ensure(!m.invoices.has(e.id),'تم حفظ الفاتورة بالفعل')
    Object.assign(row,{type:person.kind==='customer'?'sale':'buy',party:e.party,sum:e.amount,paid:0,amountOnly:true,lines:[],returned:[],credited:0})
    if(e.note?.trim())row.note=e.note.trim()
    adjust(person,e.amount)
    m.invoices.set(e.id,row)
    m.hasAmountOnly=true
  }
  if(e.type==='sale'||e.type==='buy'){
    const sale=e.type==='sale'
    const person=people.get(e.party)
    ensure(!e.party||person?.kind===(sale?'customer':'supplier'),'الحساب غير مناسب للفاتورة')
    ensure(e.lines.every(l=>goods.has(l.key)),'الصنف غير موجود')
    ensure(e.lines.every(l=>!goods.get(l.key).archived),'الفاتورة بها صنف محذوف. راجعها مع الأدمن')
    ensure(validPayment(e),'راجع الخصم وطريقة الدفع والمبلغ المدفوع')
    if(historical(e))m.hasHistorical=true
    const gross=total(e.lines),discount=e.discount||0,sum=gross-discount
    const card=e.method==='card'?e.paid:0
    Object.assign(row,{lines:e.lines.map(l=>({...l})),paid:e.paid,party:e.party,sum,cash:card?0:sale?e.paid:-e.paid,returned:e.lines.map(()=>0),credited:0})
    if(card||discount)m.extendedSales=true
    if(!sale&&e.method!==undefined)m.extendedPurchases=true
    if(card)row.card=sale?card:-card
    if(e.discountRate)row.discountRate=e.discountRate
    if(discount||e.discountRate)row.discount=discount
    if(discount){
      if(sale)row.profit-=discount
      audit(m,e,e.id.slice(0,8).toUpperCase(),[['discount',0,discount]])
    }
    let cumulative=0,allocated=0
    const purchases=new Map()
    if(!sale)row.beforeQuotes=new Map()
    for(const l of row.lines){
      const p=goods.get(l.key)
      const qty=stockQty(l),value=lineTotal(l.price,l.qty)
      if(discount){
        cumulative+=value
        const next=share(discount,cumulative,gross)
        l.discount=next-allocated
        allocated=next
      }
      if(sale){
        if(l.priceRev&&l.priceRev!==p.id&&(unitPrice(p,!!l.packSize,true,l.wholesale)!==l.price||l.packSize&&l.packSize!==p.packSize))
          issue(m,e,'تم تسجيل البيع بسعر أو تعبئة سابقة للصنف '+p.name)
        const base=m.versions.get(l.priceRev)||p
        const expected=unitPrice(base,!!l.packSize,true,l.wholesale)
        if(expected!==l.price)audit(m,e,p.name,[['override',expected,l.price]])
        l.allocations=take(p,qty)
        l.costValue=e.v===2?valueOf(l.allocations):lineTotal(l.cost,l.qty)
        row.profit+=value-l.costValue
        if(p.stock<0)issue(m,e,'تجاوز البيع الرصيد المتاح للصنف '+p.name+'، راجع الجرد')
      }else{
        const netValue=value-(discount?l.discount:0)
        const lot={qty,value:netValue,source:e.id,expiry:l.expiry||''}
        l.allocations=[lot]
        receive(p,lot)
        const entry=purchases.get(l.key)||{value:0,qty:0,packed:false}
        entry.value+=netValue;entry.qty+=qty;entry.packed||=!!l.packSize
        purchases.set(l.key,entry)
      }
    }
    if(sale)saveSalePrices(m,e)
    for(const [key,buy] of purchases){
      const p=goods.get(key),old={cost:p.cost,packCost:p.packCost}
      row.beforeQuotes.set(key,old)
      p.cost=Math.round(buy.value*1000/buy.qty)
      if(p.packSize&&buy.packed)p.packCost=Math.round(buy.value*1000*p.packSize/buy.qty)
      else delete p.packCost
      audit(m,e,p.name,diff(old,p,['cost','packCost']))
    }
    if(person)adjust(person,row.sum-row.paid)
    m.invoices.set(e.id,row)
  }
  if(e.type==='refund'){
    const {source,lines,profit,amount}=refundQuote(m,e.original,e.items)
    const credit=amount-e.paid
    ensure(e.amount===amount&&credit<=source.sum-source.paid-source.credited,'قيمة المرتجع غير متوافقة مع الأصل')
    const sale=source.type==='sale'
    Object.assign(row,{original:e.original,reason:e.reason,kind:source.type,lines,party:source.party,profit,sum:amount,paid:e.paid,cash:sale?-e.paid:e.paid})
    if(source.card){row.card=sale?-e.paid:e.paid;row.cash=0}
    for(const l of lines){
      const p=goods.get(l.key)
      if(sale)for(const lot of l.allocations)receive(p,lot)
      else{
        const removed=take(p,stockQty(l),x=>x.source===source.id&&x.expiry===(l.expiry||''))
        if(removed.some(x=>x.source!==source.id))issue(m,e,'مرتجع من رصيد بديل للصنف '+p.name)
        if(p.stock<0)issue(m,e,'رصيد سالب بعد المرتجع للصنف '+p.name)
        if(e.v===2&&p.stock>0){
          const old={cost:p.cost,packCost:p.packCost}
          const value=valueOf(p.lots)
          p.cost=Math.round(value*1000/p.stock)
          if(p.packSize)p.packCost=Math.round(value*1000*p.packSize/p.stock)
          audit(m,e,p.name,diff(old,p,['cost','packCost']))
        }
      }
    }
    for(const item of e.items)source.returned[item.index]+=item.qty
    source.credited+=credit
    if(source.party){
      const person=people.get(source.party)
      adjust(person,-credit)
      if(credit&&person.advance)issue(m,e,'رصيد دائن بعد المرتجع لحساب '+person.name+'، راجع المدفوعات')
    }
  }
  if(e.type==='count'){
    ensure(goods.has(e.key),'الصنف غير موجود')
    ensure(!goods.get(e.key).archived,'استرجع الصنف المحذوف قبل الجرد')
    const p=goods.get(e.key)
    if(e.v===2)ensure(validQty(p.unit,e.after),'الجرد يتطلب عددًا صحيحًا لهذه الوحدة')
    if(p.stock!==e.before){
      issue(m,e,'لم تُطبّق تسوية '+p.name+' لأن الرصيد تغيّر من '+e.before/1000+' إلى '+p.stock/1000+'، أعد الجرد')
      return
    }
    const n=e.after-e.before
    if(n>0)receive(p,{qty:n,value:lineTotal(p.cost,n),source:e.id,expiry:''})
    if(n<0)take(p,-n)
    audit(m,e,p.name,[['stock',e.before/1000,e.after/1000]])
    Object.assign(row,{key:e.key,before:e.before,after:e.after})
  }
  if(e.type==='waste'){
    const p=goods.get(e.key)
    ensure(p&&!p.archived&&validQty(p.unit,e.qty),'راجع كمية التالف ووحدة المخزون')
    const match=l=>l.expiry===(e.expiry||'')
    if(p.lots.filter(match).reduce((s,l)=>s+l.qty,0)<e.qty){
      issue(m,e,'لم يُخصم '+e.kind+' من '+p.name+' لتغيّر رصيد الدفعة. راجع الجرد')
      return
    }
    const cost=valueOf(take(p,e.qty,match))
    Object.assign(row,{key:p.key,name:p.name,qty:e.qty,unit:p.unit,reason:e.reason,kind:e.kind,expiry:e.expiry,sum:cost,profit:-cost})
    audit(m,e,p.name,[['waste',e.qty/1000,e.kind+' · '+e.reason]])
  }
  if(e.type==='payment'){
    const person=people.get(e.party)
    ensure(person,'الحساب غير موجود')
    const extra=e.amount-person.balance
    adjust(person,-e.amount)
    if(extra>0)issue(m,e,'دفعة زائدة لحساب '+person.name+' بقيمة '+(extra/100).toFixed(2)+' ج.م. حُفظت كرصيد دائن، طابقها مع الخزنة')
    Object.assign(row,{party:e.party,sum:e.amount,cash:person.kind==='customer'?e.amount:-e.amount})
  }
  if(e.type==='expense')Object.assign(row,{name:e.name,sum:e.amount,cash:-e.amount,profit:-e.amount})
  if(shift){
    shift.rows.push(row)
    shift.expected+=row.cash
    if(row.cash>0)shift.received+=row.cash
    else shift.spent-=row.cash
  }
  m.journal.push(row)
}

// Replay in server order. Pending conflicts are visible to the manager without
// corrupting the authoritative balances or stopping unrelated tills.
export function project(events,{verify,allowConflicts=false}={}){
  const m={storeBook:[],versions:new Map(),issues:new Map(),reviewed:new Set(),codes:new Map(),blocked:new Set(),audit:[],shop:{name:'متجري',owner:'المدير'},goods:new Map(),people:new Map(),journal:[],staff:new Map(),shifts:new Map(),active:new Map(),invoices:new Map(),conflicts:[]}
  m.storeDebts=new Map()
  for(const e of events){
    try{apply(m,e,verify)}
    catch(error){
      if(!allowConflicts){error.eventId=e.id;throw error}
      m.conflicts.push({event:e,reason:error.message})
    }
  }
  m.journal.sort((a,b)=>b.time-a.time)
  return reindex(m)
}
export function reindex(m){
  m.products=[]
  m.archived=[]
  for(const p of m.goods.values()){
    if(p.archived)m.archived.push(p)
    else m.products.push(p)
  }
  m.parties=[...m.people.values()]
  m.low=m.products.filter(p=>inWarehouse(p)&&p.stock<=p.min).sort((a,b)=>a.stock-b.stock)
  return m
}
export function appendEvent(m,e,verify){
  const n=m.journal.length
  try{apply(m,e,verify)}
  catch(error){error.eventId=e.id;throw error}
  if(m.journal.length>n){
    const row=m.journal.pop()
    let lo=0,hi=n
    while(lo<hi){
      const i=(lo+hi)>>>1
      if(m.journal[i].time>=row.time)lo=i+1
      else hi=i
    }
    m.journal.splice(lo,0,row)
  }
  if(e.type==='storeBook'&&e.kind==='supply'||['sale','buy','count','waste','refund','party','product','productStatus','invoiceTrash'].includes(e.type))reindex(m)
  return m
}
// Cash paid to a supplier leaves the drawer. The statement shows that
// payment as positive and a cash refund from the supplier as negative.
function partyMovement(row,supplier){
  const value=row.type==='refund'?-row.sum:row.type==='payment'?0:row.sum
  const paid=(supplier?-1:1)*(row.cash+(row.card||0))
  return {value,paid,change:value-paid}
}
export function supplierTotals(journal,people){
  const totals=new Map()
  for(const row of journal){
    if(!row.party||people.get(row.party)?.kind!=='supplier')continue
    const {value,paid}=partyMovement(row,true)
    const t=totals.get(row.party)||{purchases:0,paid:0}
    t.purchases+=value
    t.paid+=paid
    totals.set(row.party,t)
  }
  return totals
}
// Keep ledger order for events with the same timestamp. Compute balances
// before paging, including any debt or advance preceding the selected dates.
export function partyStatement(journal,person,from='',to=''){
  const supplier=person.kind==='supplier',kind=supplier?'buy':'sale'
  const entries=[],rows=journal.filter(r=>person.key&&r.party===person.key&&
    (r.type===kind||r.type==='payment'||r.type==='refund'&&r.kind===kind))
  let opening=0,balance=0,netTotal=0,netCash=0
  for(const row of rows.sort((a,b)=>a.time-b.time)){
    if(to&&row.date>to)continue
    const {value,paid,change}=partyMovement(row,supplier)
    balance+=change
    if(from&&row.date<from){opening=balance;continue}
    netTotal+=value
    netCash+=paid
    entries.push({row,value,paid,change,balance})
  }
  return {opening,balance,netTotal,netCash,entries:entries.reverse()}
}
export function stats(rows){
  const out={sale:0,buy:0,profit:0,expense:0}
  for(const r of rows){
    if(r.type==='refund')out[r.kind]-=r.sum
    else if(Object.hasOwn(out,r.type))out[r.type]+=r.sum
    out.profit+=r.profit
  }
  return out
}
