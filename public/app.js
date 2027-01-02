import {documentPdf,saveFile} from './documents.js'
import {inWarehouse} from './model.js'
import {can,canManage,isAdmin,permissions,presets,groups,rules,rights,jobName} from './access.js'
import {canReadRow} from './scope.js'
import {credentials,unlock} from './auth.js'
import {saleRisks,stamp,uid,day,refundQuote,percentageDiscount,total,lineTotal,stats,unitPrice,invoiceLine,stockQty,fitsStock,validInvoiceQty,cartonText,cartonQuantity,fractional,cartonEntry,partyStatement,supplierTotals,storeStatement,supplyProduct,storeTransfer} from './model.js'
import * as db from './storage.js'
import {art,gardenScene,productArt,productSymbols} from './art.js'
import {icons} from './icons.js'
import {scanBarcode,closeScanner} from './scanner.js'
import {applyAppearance,appearanceCard,appearanceData,editAppearance,shopMark} from './appearance.js'
const $=s=>document.querySelector(s)
const main=$('#main'), modal=$('#modal')
const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;")
const icon=(name,size=20)=>icons[name].replace('<svg ',`<svg aria-hidden="true" style="width:${size}px;height:${size}px" `)
const money=n=>(n/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})
const cash=n=>`<bdi>${money(n)}</bdi> <small>ج.م</small>`
const qty=n=>Number((n/1000).toFixed(3))
// Old products, saved carts and historical invoices may contain a number as
// the unit name. It is a label only, never part of the quantity or pack size.
const hasUnitName=unit=>typeof unit==='string'&&/\p{L}/u.test(unit)
const unitName=unit=>hasUnitName(unit)?unit.trim():'قطعة'
function quantityText(count,unit){
 const name=unitName(unit)
 const plural=Number.isInteger(count)&&count>=3&&count<=10
 return count+' '+(plural&&name==='قطعة'?'قطع':plural&&name==='كرتونة'?'كراتين':name)
}
const quantityLabel=(n,unit)=>esc(quantityText(qty(n),unit))
const amount=n=>Math.round(Number(n)*100)
const short=id=>id.slice(0,8).toUpperCase()
const time=t=>new Date(t).toLocaleTimeString('ar-EG-u-nu-latn',{hour:'2-digit',minute:'2-digit'})
const today=()=>new Date().toLocaleDateString('ar-EG-u-nu-latn',{weekday:'long',day:'numeric',month:'long',year:'numeric'})
const daysAgo=n=>{const d=new Date();d.setDate(d.getDate()-n);return day(d)}
function inPeriod(list,range){
 const from=daysAgo(range-1),to=daysAgo(0)
 return list.filter(r=>r.date>=from&&r.date<=to)
}
const btn=(a,title,ico='',cls='btn',key='')=>`<button type="button" class="${cls}" data-a="${a}" data-id="${esc(key)}">${ico?icon(ico,18):''}${title}</button>`
const ib=(a,ico,title,id='')=>`<button type="button" title="${title}" aria-label="${title}" class="ib" data-a="${a}" data-id="${esc(id)}">${icon(ico,18)}</button>`
const empty=t=>`<div class="empty">${icon('package-open',30)}${t}</div>`
const pill=(t,c='blue')=>`<span class="pill ${c}">${t}</span>`
const field=(label,name,value='',type='text',attrs='')=>`<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" maxlength="100" ${attrs}></label>`
const number=(label,name,val=0,step='.01',min='0')=>field(label,name,val,'number',`min="${min}" step="${step}" required`)
const options=(list,value)=>list.map(([k,t])=>`<option value="${esc(k)}" ${String(k)===String(value)?'selected':''}>${esc(t)}</option>`).join('')
function table(heads,rows){
 if(!rows.length)return empty('لا توجد بيانات للعرض')
 const labels=heads.map(esc)
 return `<div class="scroll"><table><thead><tr>${labels.map(h=>`<th scope="col">${h}</th>`).join('')}</tr></thead>
 <tbody>${rows.map(row=>`<tr>${row.map((cell,i)=>`<td data-col="${labels[i]||''}">${cell}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
}
const nav={
 home:['الرئيسية','layout-dashboard'],sale:['المبيعات','shopping-cart'],buy:['المشتريات','shopping-bag'],stock:['المخزون','boxes'],storeBook:['المحل','store'],accounts:['الحسابات','wallet'],customers:['العملاء','users'],suppliers:['الموردون','truck'],counts:['الجرد','clipboard-check'],reports:['التقارير','chart-column'],returns:['المرتجعات','rotate-ccw'],shifts:['ورديات الخزنة','banknote'],team:['الموظفون','badge-check'],settings:['الإعدادات','settings'],help:['المساعدة','circle-help']}
const modules=[
 ['sale','المبيعات','الكاشير','green'],['buy','المشتريات','فواتير الشراء','orange'],['stock','المخزون','إدارة الأصناف','blue'],['accounts','الحسابات','الأرباح والمصروفات','purple'],
 ['customers','العملاء','حسابات العملاء','sky'],['suppliers','الموردون','حسابات الموردين','gold'],['counts','الجرد','مطابقة المخزون','teal'],['reports','التقارير','اليومية والشهرية','red']]
const types={waste:'تالف وهالك',refund:'مرتجع',sale:'بيع',buy:'شراء',count:'جرد',payment:'سداد',expense:'مصروف'}
let session=null
const operator=()=>m.staff.get(session?.actor)
const admin=()=>!m.staff.size||isAdmin(operator())
const has=k=>admin()||can(operator(),k)
const mayReturn=r=>!!r&&has(r.type==='sale'?'saleReturn':'buyReturn')
const mayRead=r=>!!r&&!locked()&&canReadRow(m,operator(),r)
const currentShift=()=>m.active.get(db.state.device)
const ownShift=()=>currentShift()?.actor===session?.actor&&currentShift()
const allowed=k=>k==='help'||has(k)||k==='returns'&&(has('saleReturn')||has('buyReturn'))||k==='accounts'&&has('expense')
function startView(){
 if(admin())return 'home'
 if(has('sale'))return ownShift()?'sale':'shifts'
 return Object.keys(nav).find(allowed)||'help'
}
const localHost=['localhost','127.0.0.1','[::1]'].includes(location.hostname)
// Keep existing local work accessible on upgrade, including intentionally unlinked devices.
const freshDevice=()=>!db.state.config&&!db.state.events.length&&!db.state.held.length
const needsLink=()=>!localHost&&freshDevice()
const locked=()=>db.state.revoked||db.state.reauth||needsLink()||
  db.state.config?.staff&&session?.actor!==db.state.config.staff||
  m.staff.size&&(!operator()?.active||operator().auth.pub!==session?.pub||operator().id!==session?.revision)
const onCredit=r=>['sale','buy'].includes(r.type)&&r.paid<r.sum
const tenders={cash:'نقدي',card:'بطاقة',credit:'آجل',partial:'دفع جزئي'}
const paymentLabel=r=>r.card?'بطاقة':onCredit(r)?(r.paid?'آجل · دفع جزئي':'آجل'):'نقدي'
function labelOf(r){
 if(r.correction)return (r.correction==='cancel'?'إلغاء ':'استعادة ')+(r.kind==='sale'?'بيع':'شراء')
 if(r.recordedAt&&!r.voided)return (r.type==='sale'?'بيع':'شراء')+' سابق · '+paymentLabel(r)
 if(r.voided)return r.type==='sale'?'بيع ملغى':'شراء ملغى'
 if(r.type==='sale')return r.card?'بيع ببطاقة':'بيع '+paymentLabel(r)
 if(r.type==='buy')return r.card?'شراء ببطاقة':onCredit(r)?'شراء '+paymentLabel(r):'شراء'
 if(r.type==='refund')return (r.kind==='sale'?'مرتجع بيع':'مرتجع شراء')+(r.card?' بالبطاقة':'')
 return r.type==='waste'?r.kind:types[r.type]
}
let m,view='home',range=1,query='',filter='',reportStart=daysAgo(29),reportEnd=daysAgo(0)
const cartonMode={sale:false,buy:false}
const carts={sale:[],buy:[]},parties={sale:'',buy:''}
const desks={}
function deskKey(k){
 return ['baqala','drafts',db.mode,db.state.device,session?.actor||'owner',k].join(':')
}
const freshDraft=()=>({id:uid(),lines:[],party:'',method:'cash',discount:0,wholesale:false,carton:false})
function setDraft(k,d){
 carts[k]=d.lines
 parties[k]=d.party
 cartonMode[k]=k==='sale'&&d.carton
 desks[k].active=d
}
function loadDesk(k){
 const key=deskKey(k)
 const raw=localStorage.getItem(key)
 if(desks[k]?.key===key&&desks[k].raw===raw&&!m.invoices.has(desks[k].active.id))return
 const {active,held}=raw?JSON.parse(raw):{active:freshDraft(),held:[]}
 desks[k]={key,raw,held:held.filter(d=>!m.invoices.has(d.id))}
 setDraft(k,m.invoices.has(active.id)?freshDraft():active)
}
function saveDesk(){
 const d=desks[view]
 if(!d||d.key!==deskKey(view))return
 if(d.raw!==localStorage.getItem(d.key)){
   loadDesk(view)
   render()
   throw Error('الفاتورة اتعدلت في نافذة أخرى. راجعها قبل المتابعة')
 }
 Object.assign(d.active,{party:parties[view],carton:cartonMode[view],lines:cart()})
 const raw=JSON.stringify({held:d.held,active:d.active})
 try{localStorage.setItem(d.key,raw);d.raw=raw}
 catch{throw Error('تعذر حفظ المسودة. راجع مساحة المتصفح قبل مغادرة الفاتورة')}
}
const isWholesale=()=>isSale()&&desks.sale.active.wholesale
const oldBill=()=>desks[view]?.active.old
const tender=(d=desks[view].active)=>d.old?(!amount(d.old.paid)?'credit':amount(d.old.paid)===amount(d.old.sum)?'cash':'partial'):d.method||(d.credit?'credit':'cash')
const onAccount=()=>['credit','partial'].includes(tender())
const canDiscount=()=>isSale()?has('price'):has('buy')
const canDefer=()=>isSale()?has('credit'):has('buy')
const percentMode=()=>desks[view].active.discountRate!=null
const discountInput=()=>desks[view].active.discountRate??desks[view].active.discount??0
function invoiceDiscount(){
 if(oldBill())return oldBill().sum?Math.max(0,total(cart())-amount(oldBill().sum)):0
 const n=discountInput()
 if(!percentMode())return n
 if(!Number.isSafeInteger(n)||n<0||n>10000)return -1
 return percentageDiscount(total(cart()),n)
}
const discountTitle=rate=>rate?'الخصم ('+rate/100+'٪)':'الخصم'
function changePayment(method){
 if(!isPos()||!has(view)||!Object.hasOwn(tenders,method))return
 if(['credit','partial'].includes(method)&&!canDefer())throw Error('ليست لديك صلاحية البيع الآجل')
 if(tender()!==method)delete desks[view].active.partial
 desks[view].active.method=method
 saveDesk()
 $('#basket').innerHTML=basket()
 if(onAccount()&&!parties[view])$('#partySelect').focus()
}
function changeTier(wholesale){
 if(!isSale()||isWholesale()===wholesale)return
 assertListed(cart())
 const lines=cart().map(l=>invoiceLine(m.goods.get(l.key),!!l.packSize,true,l.qty,wholesale))
 if(lines.length&&!confirm('تطبيق الأسعار الجديدة على كل الأصناف وإلغاء أي تعديل يدوي للسعر؟'))return
 desks.sale.active.wholesale=wholesale
 carts.sale=lines
 saveDesk();render()
}
function holdCart(){
 if(!cart().length)throw Error('أضف صنفًا أولًا')
 if(!oldBill()&&discountProblem())throw Error(discountProblem())
 const desk=desks[view]
 saveDesk()
 desk.held.unshift({...desk.active,time:Date.now()})
 setDraft(view,freshDraft())
 saveDesk();query='';render();toast('تم تعليق الفاتورة على هذا الجهاز')
}
function heldList(){
 const rows=desks[view].held.map(d=>`<div class="savedDraft"><div><strong>${['credit','partial'].includes(tender(d))&&!d.party?'اختر العميل':personName({party:d.party,type:view,card:tender(d)==='card'})} · ${cash(total(d.lines)-(d.discountRate!=null?percentageDiscount(total(d.lines),d.discountRate):d.discount||0))}</strong> ${pill(esc(tenders[tender(d)]),'orange')}
 <small>${d.old?'فاتورة قديمة · '+esc(d.old.date)+' · ':''}${day(d.time)} · ${time(d.time)} ${isSale()?(d.wholesale?'· جملة':'· قطاعي'):''}</small>
 <small>${d.lines.map(l=>stockName(m.goods.get(l.key),l.name)+' × '+invoiceQty(l)).join('، ')}</small></div>
 <div class="tools">${btn('resume','استكمال','','btn primary',d.id)}${ib('discard','trash-2','حذف الفاتورة المعلقة',d.id)}</div></div>`)
 dialog('الفواتير المعلّقة',`<p class="hint">الفواتير المحفوظة لهذا الحساب على هذا الجهاز. لا تحجز رصيدًا في المخزون.</p>`+(rows.join('')||empty('لا توجد فواتير معلّقة')))
}
function openDraft(id,remove){
 const desk=desks[view],i=desk.held.findIndex(x=>x.id===id)
 if(i<0)return
 if(remove&&!confirm('حذف الفاتورة المعلقة؟'))return
 if(!remove&&cart().length&&!confirm('تعليق الفاتورة الحالية واستكمال الفاتورة المختارة؟'))return
 saveDesk()
 const [draft]=desk.held.splice(i,1)
 if(!remove){
   if(cart().length)desk.held.unshift({...desk.active,time:Date.now()})
   setDraft(view,draft)
   query=''
 }
 saveDesk()
 modal.close();render()
 if(remove)heldList()
}
const cart=()=>carts[view]
const isSale=()=>view==='sale'
const isPos=()=>['sale','buy'].includes(view)
const kind=()=>view==='suppliers'||view==='buy'?'supplier':'customer'
const personName=r=>esc(m.people.get(r.party)?.name||((r.kind||r.type)==='sale'?(r.card?'بدون حساب عميل':'عميل نقدي'):(r.kind||r.type)==='buy'?(r.card?'بدون حساب مورد':'شراء نقدي'):r.name||m.goods.get(r.key)?.name||'—'))
let toastTimer
function toast(msg){
  $('#toast').textContent=msg
  $('#toast').classList.add('show')
  clearTimeout(toastTimer)
  toastTimer=setTimeout(()=>$('#toast').classList.remove('show'),3500)
}
function dialog(title,body,form='',save='حفظ'){
  modal.innerHTML=`<div class="dialogHead"><h2>${title}</h2>${ib('close','x','إغلاق')}</div>${form?`<form data-form="${form}">${body}<div class="actions">${btn('close','إلغاء','','btn ghost')}<button class="btn primary">${icon('check',17)}${save}</button></div></form>`:body}`
  if(!modal.open)modal.showModal()
}
function navItem(k){
  const [name,i]=nav[k]
  const t=k==='accounts'&&!has('accounts')?'المصروفات':name
  return `<button type="button" data-a="go" data-id="${k}" class="nav${view===k?' active':''}" ${view===k?'aria-current="page"':''}>${icon(i)}${t}${k==='stock'&&m.low.length?`<em>${m.low.length}</em>`:''}</button>`
}
function navigation(){
 const groups=[
  ['العمليات',['sale','buy','stock','storeBook','counts','returns']],
  ['الحسابات والتقارير',['accounts','customers','suppliers','shifts','reports']],
  ['الإدارة',['team','settings','help']]
 ]
 return (allowed('home')?navItem('home'):'')+groups.map(([title,keys])=>{
  const items=keys.filter(k=>k==='settings'?admin():allowed(k))
  return items.length?`<div class="navSection" role="group" aria-label="${title}"><span aria-hidden="true">${title}</span>${items.map(navItem).join('')}</div>`:''
 }).join('')
}
function syncStatus(){
  const target=$('#connection')
  if(!target)return
  const linked=db.state.config
  const needsReview=reviewCount()
  const [label,symbol]=!linked?['وضع محلي','database']:db.status==='offline'?['بانتظار الاتصال','cloud-off']:db.status==='online'?['متصل بالخادم','cloud-check']:['جاري المزامنة','refresh-cw']
  const detail=!linked?'البيانات على هذا الجهاز':db.pending()?db.pending()+' حركة معلّقة':
    db.status==='offline'?'البيانات محفوظة محليًا':db.status!=='online'?'جارٍ تحديث الأرصدة':
    needsReview?'تم إرسال المقبول · '+needsReview+' للمراجعة':'تم إرسال كل الحركات'
  const status=$('#gardenStatus')
  if(status){
    status.innerHTML=icon(symbol,16)+label
    status.title=detail
  }
  target.innerHTML=`${icon(symbol,21)}<div><strong>${label}</strong><small>${detail}</small></div>${icon('chevron-left',14)}`
}
function nightButton(){
 const dark=document.documentElement.hasAttribute('data-night')
 const label=dark?'الوضع النهاري':'الوضع الليلي'
 return `<button type="button" class="ib night" data-a="night" title="${label}" aria-label="${label}" aria-pressed="${dark}"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">${dark?'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1"/>':'<path d="M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10Z"/>'}</svg></button>`
}
document.documentElement.toggleAttribute('data-night',localStorage.getItem('baqala-night')==='1')
function gardenNav(){
 const tabs=['home','sale','stock','customers'].filter(allowed)
 return tabs.map(k=>`<button data-a="go" data-id="${k}" ${view===k?'aria-current="page"':''}><span>${icon(nav[k][1],21)}</span>${nav[k][0]}</button>`).join('')+
  `<button data-a="menu" aria-controls="side" aria-expanded="false" ${tabs.includes(view)?'':'aria-current="page"'}><span>${icon('menu',21)}</span>المزيد</button>`
}
function layout(){
  main.dataset.page=view
  $('#gardenNav').innerHTML=gardenNav()
  $('#side').innerHTML=`<div class="brand">${shopMark(m.shop)}<div><b>${esc(m.shop.name)}</b><small>نظام إدارة المتجر</small></div>${ib('menu','x','إغلاق القائمة')}</div>
    <nav aria-label="القائمة الرئيسية">${navigation()}</nav>
    <button id="connection" data-a="${admin()?'go':'sync'}" data-id="settings"></button>`
  $('#bar').innerHTML=`<button data-a="menu" class="ib hamburger" aria-controls="side" aria-expanded="${document.body.classList.contains('open')}" aria-label="القائمة">${icon('menu')}</button>
  <b class="mobileBrand">${esc(m.shop.name)}</b>
  <button class="gardenOnly" id="gardenStatus" data-a="menu" aria-label="حالة المزامنة والقائمة"></button>
  ${!admin()?'':`<button class="searchbar" data-a="search">${icon('search',19)}<span>بحث عن صنف أو فاتورة...</span><kbd dir="ltr">Ctrl K</kbd></button>`}
  <div class="spacer"></div>
  ${has('shifts')&&currentShift()?btn('go','وردية مفتوحة','banknote','shiftFlag','shifts'):''}
  ${nightButton()}
  ${!has('stock')?'':`<button class="bell ib" data-a="low" aria-label="تنبيهات المخزون">${icon('bell',22)}${m.low.length||expiring().length?'<i></i>':''}</button>
  `}
  ${operator()?ib('logout','log-out','تسجيل الخروج'):freshDevice()?btn('staffSignIn','تسجيل الدخول','users','btn primary'):''}
  <button class="user" data-a="${operator()?'profile':'go'}" data-id="settings"><span class="avatar">${esc((operator()?.name||m.shop.owner)[0])}</span><div><strong>${esc(operator()?.name||m.shop.owner)}</strong><small>${operator()?jobName(operator()):'مدير المتجر'}</small></div>${icon('chevron-down',16)}</button>`
  $('#bar').insertAdjacentHTML('beforeend',productSymbols())
  syncStatus()
  document.title=m.shop.name+' | '+nav[view][0]
}
function heading(title,sub,actions=''){
  return `<div class="heading"><div><h1>${title}</h1><div class="sub">${sub}</div></div><div class="tools">${actions}</div></div>`
}
function period(){
  return `<label class="period">${icon('calendar-days',17)}<select id="range" aria-label="الفترة">${options([[1,'اليوم'],[7,'آخر ٧ أيام'],[30,'آخر ٣٠ يومًا']],range)}</select>${icon('chevron-down',14)}</label>`
}
function chart(key){
  const vals=Array.from({length:10},(_,i)=>{
    const date=daysAgo(9-i)
    return stats(m.journal.filter(r=>r.date===date))[key]/100
  })
  const min=Math.min(...vals),max=Math.max(...vals)
  const pts=vals.map((v,i)=>[i*10,31-(max===min?0:25*(v-min)/(max-min))])
  let d='M'+pts[0].join(' ')
  pts.slice(1).forEach(([x,y],i)=>{d+=' C'+(x-5)+' '+pts[i][1]+','+(x-5)+' '+y+','+x+' '+y})
  return `<svg class="chart" viewBox="0 0 90 38" aria-label="آخر عشرة أيام"><defs><linearGradient id="g${key}" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".24"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs><path d="${d}V38H0Z" fill="url(#g${key})"/><path d="${d}" stroke="currentColor" stroke-width="2.5" fill="none" stroke-linecap="round"/></svg>`
}
function metrics(rows,home=false){
 const sums=stats(rows)
 return `<div class="grid metrics">${[['sale','صافي المبيعات','shopping-cart','green'],['buy','صافي المشتريات','shopping-bag','blue'],['profit','صافي الربح','trending-up','purple'],home?['stock','عدد الأصناف','package','orange']:['expense','المصروفات','wallet','orange']].map(([key,title,i,c])=>`
 <div class="card metric ${c}"><div class="metricTop"><span class="badge">${icon(i,21)}</span>${title}</div>
 <div class="metricRow"><b>${key==='stock'?m.products.length:cash(sums[key])}</b>${home&&key!=='stock'?chart(key):''}
 ${home&&key==='stock'?`<button class="warning ${m.low.length?'orange':'green'}" data-a="low">${m.low.length?icon('triangle-alert',14)+' '+'نواقص المخزون · '+m.low.length:icon('circle-check',14)+' المخزون كافٍ'}</button>`:''}</div></div>`).join('')}</div>`
}
function panel(title,action,content,cls=''){
  return `<section class="card ${cls}"><div class="panelHead"><h2>${title}</h2>${action}</div>${content}</section>`
}
function managerDoc(date){
 if(!admin())throw Error('التقرير للإدارة فقط')
 const rows=m.journal.filter(r=>r.date===date),totals=stats(rows)
 const sum=fn=>rows.reduce((s,r)=>s+fn(r),0)
 const manual=m.storeBook.filter(r=>r.kind==='shift'&&r.businessDay===date)
 const storeBalance=m.storeBook.reduce((n,r)=>r.businessDay>date?n:n+(r.kind==='shift'?-r.amount:r.amount),0)
 const boxes=[
  ['صافي مبيعات الكاشير',totals.sale],['صافي المشتريات',totals.buy],
  ['تحصيل من العملاء',sum(r=>r.type==='payment'&&r.cash>0?r.cash:0)],
  ['سداد للموردين',sum(r=>r.type==='payment'&&r.cash<0?-r.cash:0)],
  ['صافي حركة النقدية',sum(r=>r.cash)],['صافي حركة البطاقات',sum(r=>r.card||0)],
  ['المصروفات',totals.expense],['التالف والهالك',sum(r=>r.type==='waste'?r.sum:0)],
  ['مبيعات ورديات المحل المستقلة',manual.reduce((n,r)=>n+r.amount,0)],
  ['البضاعة المتبقية بالمحل',storeBalance]]
 return {title:'التقرير اليومي '+date,meta:'حركات الكاشير والحسابات · ورديات المحل مستقلة',
  headers:['البيان','القيمة بالجنيه'],widths:[68,32],rows:boxes.map(([label,n])=>[label,money(n)]),
  totals:[['صافي الربح بعد المصروفات والهالك',money(totals.profit)]]}
}
function dailyPanel(date=daysAgo(0)){
 const doc=managerDoc(date)
 const values=[...doc.rows,...doc.totals]
 return `<div class="dailyNumbers">${values.map(([k,n])=>`<div>${esc(k)}<bdi>${n} ج.م</bdi></div>`).join('')}</div>
 <p class="hint">وردية المحل اليدوية منفصلة عن ربح الكاشير. يكتمل التقرير بعد مزامنة الأجهزة.</p>
 <div class="actions docActions">${exportButtons('daily-'+date)}${btn('close','إغلاق','','btn ghost')}</div>`
}
function showDaily(date=daysAgo(0)){
 if(!admin())return
 dialog('التقرير اليومي للمدير',`<div class="tools">${field('التاريخ','dailyDate',date,'date',`max="${daysAgo(0)}" required`)}${btn('daily','اليوم','','link')}${btn('daily','أمس','','link',daysAgo(1))}</div><div id="dailyBody">${dailyPanel(date)}</div>`)
}
function dailyStrip(){
 if(!admin())return ''
 const date=daysAgo(0),doc=managerDoc(date)
 return `<section class="card dailyStrip" data-day="${date}"><b>تقرير اليوم · <bdi>${date}</bdi></b><span>صافي النقدية <bdi>${doc.rows[4][1]} ج.م</bdi></span><span>صافي الربح <bdi>${doc.totals[0][1]} ج.م</bdi></span>${btn('daily','التفاصيل والمشاركة','receipt','link')}</section>`
}
function refreshDay(){
 if(!m||locked()||!admin())return
 const strip=$('.dailyStrip')
 if(strip&&strip.dataset.day!==daysAgo(0)&&!modal.open)render()
}
function trashDialog(){
 if(!admin())return
 const list=[...m.invoices.values()].filter(r=>r.voided).sort((a,b)=>b.trashInfo.time-a.trashInfo.time)
 dialog('سلة الفواتير',`<p>الإلغاء والاستعادة حركات مالية مستقلة بتاريخ التنفيذ. الوردية المقفلة لا تتغيّر.</p>
 ${list.map(r=>`<div class="savedDraft"><div>${btn('receipt',esc(labelOf(r))+' #'+short(r.id),'','link',r.id)} · ${personName(r)} · ${cash(r.sum)}
 <small>${day(r.trashInfo.time)} · ${time(r.trashInfo.time)} · ${esc(r.trashInfo.operator)} · ${esc(r.trashInfo.reason)}</small></div>${btn('trashChange','استعادة','rotate-ccw','btn ghost',r.id)}</div>`).join('')||empty('السلة فارغة')}`)
}
function changeBillDialog(id){
 const r=m.invoices.get(id)
 if(!admin()||!r)throw Error('إدارة السلة للأدمن فقط')
 if(r.returned.some(Boolean))throw Error('الفاتورة لها مرتجعات ولا يمكن إلغاؤها')
 const restore=!!r.voided,sale=r.type==='sale',out=sale===restore,sign=restore?1:-1
 const verb=restore?'استعادة':'إلغاء'
 dialog(verb+' الفاتورة #'+esc(short(r.id)),`<div class="stack">
 <input type="hidden" name="original" value="${esc(id)}"><input type="hidden" name="rev" value="${esc(r.trashRev||id)}">
 <input type="hidden" name="hidden" value="${!restore}">
 <strong>${personName(r)} · ${cash(r.sum)}</strong>
 <span>${out?'خصم كميات الفاتورة من المخزون':'إرجاع كميات الفاتورة للمخزون'}</span>
 <span>تغيّر النقدية <bdi>${cash(sign*r.cash)}</bdi></span>
 ${r.card?'<span>تغيّر البطاقات '+cash(sign*r.card)+' · سوِّ المبلغ على الماكينة بشكل منفصل</span>':''}
 ${r.party?'<span>تغيّر المديونية '+cash(sign*(r.sum-r.paid))+' · أي سداد زائد يظل رصيدًا دائنًا</span>':''}
 <small>تُسجّل الحركة الآن. راجع المبالغ المستلمة أو المدفوعة فعليًا قبل التأكيد.</small>
 ${field('سبب العملية','reason','','text','required')}</div>`,'invoiceTrash','تأكيد '+verb+' الفاتورة')
}
function costWarning(){
 if(!isSale())return ''
 const risks=saleRisks(m.goods,cart(),invoiceDiscount())
 if(!risks.length)return ''
 return `<div class="notice alert costWarning" role="alert">${risks.map(l=>'<strong>'+esc(l.name)+' · '+(l.unknown?'قد يكون السعر أقل من التكلفة. راجع السعر لأن التكلفة مخفية':'سعر البيع بعد الخصم أقل من التكلفة')+'</strong>').join('')}
 <label><input type="checkbox" required name="approveLoss"> راجعت التنبيه وأؤكد إتمام البيع</label></div>`
}
function gardenHome(rows){
 const shift=currentShift(),name=operator()?.name||m.shop.owner
 const sums=stats(rows),count=rows.filter(r=>r.type==='sale'&&!r.correction&&!r.voided).length
 const tiles=[['صافي الربح',cash(sums.profit)],['درج الوردية',shift?cash(shift.expected):'مغلق'],['فواتير البيع',count]]
 const periodName=range==1?'اليوم':'آخر '+Number(range)+' أيام'
 return `<section class="gardenOnly gardenHome">
 <button class="gardenHello" data-a="go" data-id="shifts"><span>أهلًا، ${esc(name)}<strong>${shift?'الوردية مفتوحة':'لا توجد وردية مفتوحة'}</strong><small>${shift?'منذ '+time(shift.time):'إدارة الورديات'} ${icon('chevron-left',14)}</small></span>${gardenScene.replace('>✦</text>',()=>'>'+esc(m.shop.name.slice(0,9))+'</text>')}</button>
 <div class="card gardenStats"><div><span>صافي المبيعات · ${periodName}</span><strong>${cash(sums.sale)}</strong></div>${tiles.map(([label,value])=>`<div>${label}<b>${value}</b></div>`).join('')}</div>
 <div class="gardenActions">${btn('go','فاتورة بيع','plus','btn primary','sale')+btn('go','فاتورة شراء','shopping-bag','btn ghost','buy')}</div>
 </section>`
}
function home(){
  const rows=inPeriod(m.journal,range)
  return gardenHome(rows)+heading('لوحة التحكم',icon('calendar-days',16)+today(),period()+btn('go','فاتورة بيع جديدة','plus','btn primary','sale'))+
  metrics(rows,true)+dailyStrip()+expiryAlert()+`<div class="sectionTitle"><h2>الوصول السريع</h2></div>
  <div class="grid quick">${modules.map(([key,title,sub,color])=>`<button data-a="go" data-id="${key}" class="module ${color}">
  <div><strong>${title}</strong><small>${sub}</small><span>${icon('arrow-left',16)}</span></div>${art(key)}</button>`).join('')}</div>
  <button class="gardenOnly gardenLow" data-a="low">${icon(m.low.length?'triangle-alert':'circle-check')} ${m.low.length?'نواقص المخزون · '+m.low.length:'المخزون كافٍ'} ${icon('chevron-left',16)}</button>
  <div class="below">${panel('أحدث الفواتير',btn('go','عرض الكل','','link','reports'),invoiceTable(rows.filter(r=>r.lines&&!r.voided&&!r.correction).slice(0,5),true))}
  ${panel('تنبيهات المخزون '+pill(m.low.length,'red'),btn('low','عرض الكل','','link'),lowList(m.low.slice(0,4)))}</div>`
}
function lowList(list){
 return list.map(p=>`<button class="lowRow" data-a="edit" data-id="${esc(p.key)}"><span class="badge orange">${icon('package',18)}</span><strong>${stockName(p)}</strong>${pill(quantityLabel(p.stock,p.unit),p.stock<=0?'red':'orange')}</button>`).join('')||empty('لا توجد نواقص بالمخزون')
}
function invoiceTable(rows,compact=false){
 return table(['الرقم','النوع','البيان',compact?'الوقت':'التاريخ','الإجمالي',...(compact?[]:['آجل / تسوية','الموظف',''])],rows.map(r=>[
 btn('receipt','#'+esc(short(r.id)),'','link',r.id),pill(labelOf(r),r.type==='sale'?'green':r.type==='buy'?'blue':r.type==='refund'?'red':'purple'),personName(r),compact&&!r.recordedAt?time(r.time):r.date,r.type==='count'?qty(r.after-r.before):cash(r.type==='refund'?-r.sum:r.sum),...(compact?[]:[r.lines?cash((r.type==='refund'?-1:1)*(r.sum-r.paid)):'—',esc(r.operator),ib('receipt','eye','التفاصيل',r.id)])]))
}
const scanView=()=>isPos()||view==='stock'||view==='counts'
function finder(ph='بحث بالاسم أو الباركود'){
 return `<div class="finder">${icon('search',18)}<input id="query" placeholder="${ph}" value="${esc(query)}" autocomplete="off"></div>${scanView()?btn('scan','مسح باركود','scan-barcode','btn scanBtn'):''}`
}
const found=p=>(p.name+' '+(p.code||p.phone||'')+' '+(p.packCode||'')).toLowerCase().includes(query.trim().toLowerCase())
const goods=()=>m.products.filter(found)
function lotBadge(date){
 if(!date)return ''
 const expired=date<daysAgo(0),soon=date<=daysAgo(-30)
 return pill((expired?'منتهي · ':soon?'ينتهي قريبًا · ':'')+esc(date),expired?'red':soon?'orange':'green')
}
function batches(p){
 const map=new Map()
 for(const l of p.lots)map.set(l.expiry,(map.get(l.expiry)||0)+l.qty)
 return [...map]
}
function expiring(){
 const end=daysAgo(-30)
 return m.products.filter(p=>p.lots[0]?.expiry&&p.lots[0].expiry<=end)
}
function expiryAlert(){
 const items=expiring()
 if(!items.length)return ''
 const n=items.filter(p=>p.lots[0].expiry<daysAgo(0)).length
 return `<div class="notice alert expiryAlert">${icon('triangle-alert')}<strong>الصلاحية · ${n} منتهي · ${items.length-n} ينتهي خلال ٣٠ يومًا</strong>${btn('expiry','عرض الدفعات','','link')}</div>`
}
function showExpiry(key){
 const rows=[]
 for(const p of key?[m.goods.get(key)]:m.products){
   for(const [date,n] of batches(p)){
     if(!key&&(!date||date>daysAgo(-30)))continue
     rows.push({p,date,n})
   }
 }
 rows.sort((a,b)=>a.date.localeCompare(b.date))
 dialog('دفعات المخزون',`<p>تُصرف الأقرب انتهاءً أولًا، ثم الدفعات بدون تاريخ. التنبيه لا يمنع البيع.</p>`+
 table(['الصنف','الصلاحية','الرصيد',''],rows.map(({p,date,n})=>[esc(p.name),lotBadge(date)||'بدون تاريخ',quantityLabel(n,p.unit),has('waste')?btn('waste','تالف / هالك','','link',p.key):''])))
}
function wasteForm(p){
 if(!p?.lots.length)throw Error('لا يوجد رصيد لهذا الصنف')
 const lots=batches(p).map(([date,n])=>[date,(date||'بدون تاريخ')+' · '+quantityText(qty(n),p.unit)])
 dialog('تسجيل تالف أو هالك',`<div class="stack"><strong>${esc(p.name)}</strong><input type="hidden" name="id" value="${esc(p.key)}">
 <label>الدفعة وتاريخ الانتهاء<select name="expiry">${options(lots)}</select></label>
 <div class="fields"><label>النوع<select name="kind"><option>تالف</option><option>هالك</option></select></label>
 <label>الوحدة<select name="unit">${options([[1,unitName(p.unit)],...(p.packSize?[[p.packSize,'كرتونة × '+p.packSize]]:[])])}</select></label>
 ${number('الكمية','qty','',fractional(p.unit)?'.001':1,fractional(p.unit)?'.001':1)}
 ${field('السبب','reason','','text','required placeholder="مثال، تلف العبوة"')}</div>
 <p class="hint">تُخصم الكمية من الدفعة والتكلفة من صافي الربح، دون حركة نقدية.</p></div>`,'waste','تأكيد الخصم')
}
const canDeleteProduct=admin
const showingDeleted=()=>view==='stock'&&filter==='archived'&&canDeleteProduct()
function stockActions(p){
 if(p.archived)return btn('restoreProduct','استرجاع','rotate-ccw','link',p.key)
 return '<div class="stockActions">'+
  (filter!=='shop'&&has('storeBook')&&m.storeBook.length&&p.stock>0?btn('moveToStore','نقل للمحل','store','link moveToStore',p.key):'')+
  (has('product')?ib('edit','pencil','تعديل',p.key):'')+
  (filter!=='shop'&&has('waste')&&p.stock>0?btn('waste','تالف / هالك','','link danger',p.key):'')+
  (canDeleteProduct()?btn('deleteProduct','حذف','trash-2','link danger',p.key):'')+'</div>'
}
function stockName(p,name=p?.name,current=false){
 if(!p||!Number.isFinite(p.stock))return esc(name)
 const status=p.archived?'محذوف':p.stock>0?'متوفر':'غير متوفر'
 const label=(current?'حاليًا · ':'')+status
 return `<em class="stockName${status==='متوفر'?'':' out'}" data-status="${label}" title="${label}">${esc(name)}</em>`
}
const stockPlaces=[['warehouse','المخازن'],['shop','المحل']]
function stockBalances(p,count){
 const badge=(n,place)=>pill((place?place+' · ':'')+stockBreakdown(p,n),n<=0?'red':'green')
 if(!count&&filter==='shop')return badge(p.shopStock,'المحل')
 const showShop=!count&&p.shopStock!=null&&filter!=='warehouse'&&filter!=='low'
 return ((count||inWarehouse(p)||!showShop)?badge(p.stock,showShop?'المخازن':'')+(p.stock>0&&p.stock<=p.min?pill('رصيد منخفض','orange'):''):'')+
   (showShop?'<div>'+badge(p.shopStock,'المحل')+'</div>':'')
}
function stockQuote(p,sale){
 const pack=!!p.packSize,bulk=sale?unitPrice(p,pack,true,true):null
 return cash(unitPrice(p,pack,sale))+'<small class="stockPack">'+(pack?'للكرتونة':'للوحدة')+'</small>'+
  (bulk!=null?`<small class="stockPack">جملة ${cash(bulk)}</small>`:'')
}
function stockTable(){
 const count=view==='counts',cost=has('buy')||has('product')
 const headers=count?['الحد الأدنى','']:[...(cost?['التكلفة']:[]),'قطاعي / جملة','الصلاحية','']
 const list=showingDeleted()?m.archived.filter(found):goods().filter(p=>filter==='low'?inWarehouse(p)&&p.stock<=p.min:filter==='shop'?p.shopStock!=null:filter==='warehouse'?inWarehouse(p):true)
 const nameFor=p=>stockName(!count&&filter==='shop'?{...p,stock:p.shopStock}:!count&&!filter&&p.shopStock?{...p,stock:Math.max(p.stock,p.shopStock)}:p)
 const exact=query.trim()?byBarcode(query.trim(),list):[]
 return table(['الصنف','الباركود','القسم','الرصيد',...headers],(exact.length?exact:list).map(p=>[
  '<span class="gardenOnly productIcon">'+productArt(p)+'</span>'+nameFor(p)+(p.packSize?`<small class="stockPack">الكرتونة = ${packLabel(p)}</small>`:'')+
   (count?'':'<button class="gardenOnly stockDetails" type="button" aria-expanded="false">التفاصيل '+icon('chevron-down',15)+'</button>'),
  (esc(p.code)||'—')+(p.packCode?`<small class="stockPack">${esc(p.packCode)} · كرتونة</small>`:''),
  esc(p.category)+'<small class="stockPack">'+(inWarehouse(p)?'المخازن':'')+(p.shopStock!=null?(inWarehouse(p)?' / ':'')+'المحل':'')+'</small>',stockBalances(p,count),
  ...(count?[stockBreakdown(p,p.min),btn('count','تسوية','clipboard-check','link',p.key)]:[...(cost?[stockQuote(p,false)]:[]),stockQuote(p,true),filter!=='shop'&&p.lots.length?btn('expiry',lotBadge(p.lots[0].expiry)||'عرض الدفعات','','link',p.key):'—',stockActions(p)])
 ]))
}
function currentSupply(id){
 const r=m.storeBook.find(row=>row.id===id)
 if(!has('stock')||!has('storeBook'))throw Error('تحتاج صلاحيتي المخزون وحساب المحل')
 if(!r?.items||r.cancelled)throw Error('تغيّرت الفاتورة أو أُلغيت. افتحها من سجل المحل')
 return r
}
function supplyCancel(id){
 const r=currentSupply(id)
 dialog('إلغاء فاتورة التوريد',`<div class="stack" id="cancelSupply">
  <input type="hidden" name="kind" value="supply">
  <input type="hidden" name="rev" value="${esc(id)}">
  <input type="hidden" name="businessDay" value="${esc(r.businessDay)}">
  <p>هترجع كل كميات الفاتورة <bdi>${esc(short(r.invoiceId||id))}</bdi> للمخزن، وهيتخصم ${cash(r.amount)} من حساب المحل. الإلغاء نهائي.</p>
  <strong>البضاعة بعد الإلغاء ${cash(storeStatement(m.storeBook).balance-r.amount)}</strong>
  ${field('سبب الإلغاء','note','','text','required')}
 </div>`,'storeBook','تأكيد إلغاء التوريد')
 modal.querySelector('.actions [data-a=close]').textContent='رجوع'
}
function supplyRevision(){
 const id=$('#supplySheet')?.dataset.rev
 return id?currentSupply(id):null
}
function saveSupplyDraft(){
 const sheet=$('#supplySheet')
 if(!sheet||sheet.dataset.rev)return
 const key=deskKey('supply'),form=sheet.closest('form')
 if(sheet.lastRaw!==localStorage.getItem(key))throw Error('مسودة التوريد اتغيّرت في نافذة أخرى. افتحها مرة تانية')
 const rows=Array.from($('#supplyRows').children,row=>({key:row.dataset.key,carton:row.querySelector('select').value==='carton',value:row.querySelector('input').value,version:row.dataset.version}))
 const raw=rows.length?JSON.stringify({id:sheet.dataset.draft,rows,note:form.elements.note.value,date:form.elements.businessDay.value}):null
 if(raw===sheet.lastRaw)return
 if(raw)localStorage.setItem(key,raw)
 else localStorage.removeItem(key)
 sheet.lastRaw=raw
}
function restoreSupplyDraft(){
 const sheet=$('#supplySheet'),form=sheet.closest('form')
 sheet.lastRaw=localStorage.getItem(deskKey('supply'))
 const draft=JSON.parse(sheet.lastRaw)
 sheet.dataset.draft=draft?.id||uid()
 if(!draft)return
 if(m.storeBook.some(r=>r.id===draft.id||r.invoiceId===draft.id)){
  localStorage.removeItem(deskKey('supply'));sheet.lastRaw=null;sheet.dataset.draft=uid();return
 }
 form.elements.note.value=draft.note
 form.elements.businessDay.value=draft.date
 let changed=false
 for(const l of draft.rows.reverse()){
  const p=m.goods.get(l.key)
  if(!listed(p)||l.carton&&!p.packSize){changed=true;continue}
  if(p.id!==l.version)changed=true
  supplyAdd(p,{carton:l.carton,qty:1000})
  $('#supplyRows input').value=l.value
 }
 toast(changed?'استُعيدت المسودة مع تغيّر بعض الأصناف أو الأسعار. راجعها قبل التأكيد':'تمت استعادة مسودة التوريد')
}
function cacheTyping(el){
 const index=Number(el.dataset.qty??el.dataset.price)
 if(!isPos()||!cart()[index]||el.value===''||!el.validity.valid||+el.value>1e8)return
 if(el.hasAttribute('data-price')){
  if(isSale()&&!has('price'))return
  cart()[index].price=amount(el.value)
 }else{
  try{setQuantity(index,el.type==='text'?cartonQuantity(el.value):Math.round(+el.value*1000))}
  catch{return}
 }
 saveDesk()
 updateInvoiceTotals()
}
function supplyForm(previous=null){
 if(previous)for(const l of previous.items){
  const p=m.goods.get(l.key)
  if(!p||p.archived)throw Error('استرجع الصنف المحذوف من المخزون أولًا')
  if(l.carton&&l.factor!==p.packSize||!l.carton&&l.unit!==p.unit)throw Error('تغيّرت تعبئة الصنف. ألغِ التوريد وسجّله بالوحدة الجديدة')
 }
 if(!m.storeBook.length){
  dialog('توريد للمحل','<p>سجّل قيمة بضاعة البداية في المحل أولًا، حتى لو كانت صفرًا.</p>'+btn('startSupply','فتح المحل','store','btn primary'))
  return
 }
 dialog(previous?'تعديل فاتورة التوريد':'فاتورة توريد للمحل',`<div class="stack" id="supplySheet" data-rev="${esc(previous?.id)}">
  <input type="hidden" name="kind" value="supply"><input type="hidden" name="rev" value="${esc(previous?.id)}">
  <div class="fields">${field('التاريخ','businessDay',previous?.businessDay||daysAgo(0),'date',`required min="${m.storeBook[0].businessDay}" max="${daysAgo(0)}"`)}${field('ملاحظات','note',previous?.note)}</div>
  <label>إضافة صنف<input id="supplyQuery" type="search" autocomplete="off" placeholder="ابحث بالاسم أو أدخل الباركود"></label>
  <div id="supplyMatches"></div>
  <div id="supplyRows"></div>
  ${previous?'':'<small>مسودة محفوظة تلقائيًا على هذا الجهاز عند إضافة أصناف</small>'}
  <div id="supplySum" class="notice" role="status"></div>
 </div>`,'storeBook',previous?'حفظ التعديل':'تأكيد التوريد')
 if(previous)for(const l of [...previous.items].reverse())supplyAdd(m.goods.get(l.key),l)
 else restoreSupplyDraft()
 supplySearch()
 supplyTotal()
 $('#supplyQuery').focus()
}
function supplySearch(){
 const q=$('#supplyQuery').value.trim().toLowerCase()
 const prior=new Map(supplyRevision()?.items.map(l=>[l.key,l]))
 const matches=m.products.map(p=>supplyProduct(p,prior.get(p.key))).filter(p=>p.stock>0&&(!q||[p.name,p.code,p.packCode].some(v=>v?.toLowerCase().includes(q))))
 const exact=q?byBarcode($('#supplyQuery').value.trim(),matches):[]
 $('#supplyMatches').innerHTML=(exact.length?exact:matches).slice(0,30).map(p=>
  btn('supplyAdd',esc(p.name)+' <small>'+quantityLabel(p.stock,p.unit)+'</small>','plus','btn ghost',p.key)
 ).join('')||'لا يوجد صنف متاح بهذا الاسم أو الباركود'
}
function supplyAdd(p,initial){
 p=supplyProduct(p,initial||supplyRevision()?.items.find(l=>l.key===p.key))
 const carton=initial?initial.carton:p.packSize&&p.packCode&&p.packCode===$('#supplyQuery').value.trim()
 let row=Array.from($('#supplyRows').children).find(el=>el.dataset.key===p.key)
 if(row){
  if(carton&&row.querySelector('select').value!=='carton')throw Error('الصنف موجود بالقطعة. راجع الوحدة والكمية في الصف الحالي')
  const input=row.querySelector('input')
  input.value=Number(input.value)+1
 }else{
  row=document.createElement('div')
  row.className='supplyLine'
  row.dataset.key=p.key
  row.dataset.version=p.id
  row.innerHTML=`<div><strong>${esc(p.name)}</strong><small>متاح ${quantityLabel(p.stock,p.unit)}</small></div>
   <label>الوحدة<select>${options([['single',unitName(p.unit)],...(p.packSize?[['carton','كرتونة × '+p.packSize]]:[])],carton?'carton':'single')}</select></label>
   <label>الكمية<input type="number" value="1" required></label>
   <div>سعر البيع<small></small></div><div>القيمة<strong></strong></div>${ib('supplyRemove','trash-2','حذف الصنف',p.key)}`
  $('#supplyRows').prepend(row)
  if(initial){row.querySelector('input').value=qty(initial.qty);return}
 }
 $('#supplyQuery').value=''
 supplySearch()
 supplyTotal()
 $('#supplyQuery').focus()
}
function supplyTotal(){
 try{saveSupplyDraft()}catch(err){$('#supplySum').textContent=err.message;modal.querySelector('button.primary').disabled=true;return null}
 const previous=supplyRevision(),prior=new Map(previous?.items.map(l=>[l.key,l]))
 const items=[]
 let error=''
 for(const row of $('#supplyRows').children){
  const p=supplyProduct(m.goods.get(row.dataset.key),prior.get(row.dataset.key)),carton=row.querySelector('select').value==='carton',input=row.querySelector('input')
  const output=row.children[4].firstElementChild
  try{
   if(!p||p.id!==row.dataset.version)throw Error('بيانات الصنف اتغيرت، احذفه وأضفه مرة أخرى')
   input.min=input.step=!carton&&fractional(p.unit)?'0.001':'1'
   row.children[3].firstElementChild.innerHTML=cash(unitPrice(p,carton,true))
   if(!input.validity.valid)throw Error('راجع الكمية')
   const line=storeTransfer(p,Math.round(Number(input.value)*1000),carton)
   items.push(line)
   output.innerHTML=cash(line.amount)
  }catch(err){output.textContent='—';error=error||((p?.name||'الصنف')+' · '+err.message)}
 }
 if(!error&&!items.length)error='اختر الأصناف المراد توريدها من المخزن'
 if(items.length>500)error='الحد الأقصى 500 صنف للفاتورة'
 const amount=total(items)
 $('#supplySum').innerHTML=error?esc(error):`${previous?'السابق '+cash(previous.amount):''}<b>${items.length} صنف · إجمالي التوريد ${cash(amount)}</b>البضاعة بعد التوريد ${cash(storeStatement(m.storeBook).balance+amount-(previous?.amount||0))}`
 modal.querySelector('button.primary').disabled=!!error
 return error?null:{items,amount,name:'فاتورة توريد · '+items.length+' صنف'}
}
function supplyReceipt(id){
 const r=m.storeBook.find(row=>row.id===id)
 if(!r?.items||!has('storeBook'))throw Error('الفاتورة غير متاحة')
 const controls=!r.cancelled&&has('stock')?btn('supplyEdit','تعديل','pencil','btn ghost',id)+btn('supplyCancel','إلغاء التوريد','trash-2','btn ghost',id):''
 dialog('فاتورة توريد',`<article class="receipt invoice">
  <header class="invoiceHead"><strong>${m.shop.appearance?.logo?shopMark(m.shop):icon('store',26)} ${esc(m.shop.name)}</strong><h2>فاتورة توريد للمحل${r.cancelled?' · ملغاة':''}</h2></header>
  <div class="invoiceMeta"><div>رقم الفاتورة <bdi>${esc(short(r.invoiceId||id))}</bdi></div><div>التاريخ <bdi>${esc(r.businessDay)}</bdi> ${time(r.time)}</div><div>الموظف ${esc(r.operator)}</div><div>${esc(r.note)}</div></div>
  ${invoiceItems(r.items.map(l=>({...l,packSize:l.carton?l.factor:undefined})))}
  <footer class="invoiceSummary"><div class="invoiceTotal"><span>${r.cancelled?'قيمة الفاتورة الملغاة':'إجمالي التوريد'}</span><strong>${cash(r.cancelled?total(r.items):r.amount)}</strong></div></footer>
 </article><div class="actions supplyActions">${controls}${exportButtons(id)}${btn('print','طباعة','printer','btn primary')+btn('close','إغلاق','','btn ghost')}</div>`)
 modal.scrollTop=0
}
function stock(){
 const count=view==='counts'
 if(showingDeleted())return heading('الأصناف المحذوفة','استرجع الصنف لإتاحته من جديد بنفس الباركود والأسعار',btn('go','العودة للمخزون','boxes','btn ghost','stock'))+
  `<div class="card"><div class="pad tools">${finder()}</div><div id="results">${stockTable()}</div></div>`
 const deleted=!count&&canDeleteProduct()?btn('showDeleted','المحذوفات ('+m.archived.length+')','trash-2','btn ghost'):''
 return heading(count?'جرد المخزون':'المخزون والأصناف',count?'سجّل الكمية الفعلية لمطابقة رصيد كل صنف':m.products.length+' صنف في المتجر',(!count?btn('shortages','مشتريات مقترحة ('+m.low.length+')','shopping-bag','btn ghost'):'')+deleted+(!count&&has('storeBook')?btn('supplyOpen','توريد للمحل','store','btn ghost'):'')+(count||!has('product')?'':btn('edit','إضافة صنف','plus','btn primary')))+
 (count?'':expiryAlert()+stockSummary())+`<div class="card"><div class="pad tools">${finder()}<select id="filter" aria-label="تصفية الأصناف">${options([['','كل الأصناف'],...stockPlaces,['low','مخزون منخفض']],filter)}</select></div><div id="results">${stockTable()}</div></div>`+
 (count?panel('آخر التسويات','',invoiceTable(m.journal.filter(r=>r.type==='count').slice(0,10))):'')
}
function stockSummary(){
 const unavailable=m.products.filter(p=>p.stock<=0).length
 return `<div class="card gardenOnly stockSummary"><div>عدد الأصناف<b>${m.products.length}</b></div><div>منخفض<b>${m.low.filter(p=>p.stock>0).length}</b></div><div>غير متوفر<b>${unavailable}</b></div></div>`
}
function productStatusDialog(p,archive){
 if(!canDeleteProduct()||!p||!!p.archived===archive)throw Error('راجع حالة الصنف في المخزون')
 const details=`<h3>${esc(p.name)}</h3><p>${p.code?'الباركود '+esc(p.code)+' · ':''}المخازن ${stockBreakdown(p)}${p.shopStock!=null?' · المحل '+stockBreakdown(p,p.shopStock):''}</p>`
 if(archive&&(p.stock!==0||p.shopStock))return dialog('تعذّر حذف الصنف',details+
  '<p>يمكن حذف الصنف عندما يصبح رصيده صفرًا. راجع الكمية الفعلية في الجرد.</p><div class="actions">'+btn('close','إغلاق','','btn ghost')+'</div>')
 const note=archive?'سيختفي الصنف من المخزون والبيع والشراء. تظل الفواتير القديمة محفوظة، ويمكنك استرجاع الصنف من المحذوفات.':'سيظهر الصنف في المخزون والبيع والشراء بنفس بياناته.'
 dialog(archive?'حذف الصنف؟':'استرجاع الصنف؟',details+`<p>${note}</p>
  <input type="hidden" name="id" value="${esc(p.key)}">
  <input type="hidden" name="rev" value="${esc(p.statusRev||p.id)}">
  <input type="hidden" name="archived" value="${archive}">`,'productStatus',archive?'تأكيد الحذف':'استرجاع الصنف')
}
let historyView=null,supplierFigures
function oldButton(person){
 return admin()?btn('oldInvoice','فاتورة قديمة','calendar-days','link',person.key):''
}
function startOldInvoice(person){
 if(!admin()||!person||!['customers','suppliers'].includes(view)||person.kind!==kind())throw Error('الحساب غير متاح')
 dialog('فاتورة قديمة · '+esc(person.name),`<input type="hidden" name="id" value="${esc(person.key)}">
 <div class="stack">
 ${field('مبلغ الفاتورة بالجنيه','amount','','number','required min="0.01" max="10000000000" step="0.01" autofocus')}
 ${field('تاريخ الفاتورة','invoiceDate','','date','required min="1970-01-01" max="'+daysAgo(1)+'"')}
 <label>ملاحظات (اختياري)<textarea name="note" rows="3" maxlength="300" placeholder="مثلاً رقم الفاتورة الأصلية"></textarea></label>
 <small>تظهر الملاحظات في الفاتورة المطبوعة وملف PDF.</small>
 <small>يُضاف المبلغ بالكامل إلى الحساب دون تغيير المخزون أو الخزنة. يمكن تسجيل السداد من كشف الحساب.</small>
 </div>`,'oldInvoice','حفظ الفاتورة')
}
function peopleTable(searchOnly=false){
 const supplier=view==='suppliers'
 if(supplier&&!searchOnly)supplierFigures=supplierTotals(m.journal,m.people)
 const amounts=supplier?['صافي المشتريات','صافي المدفوعات','الباقي للمورد']:['الرصيد المستحق']
 return table(['الاسم','الهاتف',...amounts,''],m.parties.filter(p=>p.kind===kind()&&found(p)).map(p=>{
  const figures=supplier&&supplierFigures.get(p.key)
  return [
   '<span class="gardenOnly personIcon">'+esc(p.name[0])+'</span>'+btn('statement',esc(p.name),'','link',p.key),esc(p.phone)||'—',
   ...(supplier?[cash(figures?.purchases??0),cash(figures?.paid??0)]:[]),
   p.advance?pill('رصيد مقدم '+cash(p.advance),'orange'):cash(p.balance),
   '<div class="tools">'+btn('statement','سجل التعاملات','receipt','link',p.key)+oldButton(p)+
    (p.balance>0&&has(supplier?'settle':'collect')?btn('pay','سداد','','link',p.key):'')+ib('party','pencil','تعديل',p.key)+'</div>'
  ]
 }))
}
function historyParty(){
 if(!['customers','suppliers'].includes(view)||!historyView||!has(view))return null
 const person=m.people.get(historyView.key)
 return person?.kind===kind()?person:null
}
const debtLabel=value=>value<0?'مقدم '+cash(-value):cash(value)
function supplierBreakdown(entries){
 let purchases=0,returns=0,atPurchase=0,settlements=0,recovered=0
 for(const {row} of entries){
  const paid=-(row.cash+(row.card||0))
  if(row.type==='buy'){purchases+=row.sum;atPurchase+=paid}
  else if(row.type==='payment')settlements+=paid
  else if(row.type==='refund'){returns+=row.sum;recovered-=paid}
 }
 const figures=[['إجمالي فواتير الشراء',purchases],['مرتجعات الشراء',returns],['تسوية مستحقات بالمرتجعات',returns-recovered],
  ['المدفوع عند الشراء',atPurchase],['دفعات السداد',settlements],['المسترد من المورد',recovered]]
 const open=$('.supplierBreakdown')?.open
 return `<details class="card supplierBreakdown" ${open?'open':''}><summary>تفاصيل حساب المورد</summary><dl>${figures.map(([label,n])=>`<div><dt>${label}</dt><dd>${cash(n)}</dd></div>`).join('')}</dl></details>`
}
const ledgerColumns=['التاريخ','البيان','مدين','دائن','الرصيد']
const ledgerTitle=p=>(p.kind==='supplier'?'كشف حساب المورد ':'كشف حساب العميل ')+p.name
const ledgerPeriod=(from,to)=>[from&&'من '+from,to&&'حتى '+to].filter(Boolean).join(' ')||'كل التواريخ'
// Reverse the columns for suppliers, preserving signed returns and the running balance.
function ledgerAmounts(value,paid,balance,supplier,total=false){
 const format=n=>n||total?money(n):'—'
 return [format(supplier?paid:value),format(supplier?value:paid),dueText(balance)]
}
function ledgerDetails({row:r,value,paid,balance},supplier){
 const label=supplier&&r.type==='payment'?'سداد للمورد':labelOf(r)
 return [r.date+'\n'+(r.recordedAt?'':time(r.time)),label+'\n#'+short(r.id),...ledgerAmounts(value,paid,balance,supplier)]
}
function ledgerTotals({netTotal,netCash,balance},supplier){
 return ['الإجمالي','',...ledgerAmounts(netTotal,netCash,balance,supplier,true)]
}
function ledgerRows(statement,period,supplier){
 const entries=statement.entries.reverse()
 const size=50,pages=Math.ceil(entries.length/size)
 const page=historyView.page=Math.max(0,Math.min(historyView.page,pages-1))
 const visible=printingReport?entries:entries.slice(page*size,(page+1)*size)
 const amount=v=>'<bdi>'+esc(v)+'</bdi>'
 const rows=visible.map(entry=>{
  const [date,description,...values]=ledgerDetails(entry,supplier)
  const [day,hour]=date.split('\n'),[label,ref]=description.split('\n')
  return `<tr><td><bdi>${esc(day)}</bdi><small>${esc(hour)}</small></td>
   <td>${esc(label)}${btn('receipt',amount(ref),'','link',entry.row.id)}</td>
   ${values.map((v,i)=>'<td data-title="'+ledgerColumns[i+2]+'">'+amount(v)+'</td>').join('')}</tr>`
 }).join('')
 const [total,,...amounts]=ledgerTotals(statement,supplier)
 const paging=printingReport||pages<2?'':`<div class="tools pad">${page?btn('historyPage','الأقدم','','btn ghost',page-1):''} صفحة ${page+1} من ${pages} ${page+1<pages?btn('historyPage','الأحدث','','btn ghost',page+1):''}</div>`
 return `<div class="card historyRows customerLedger">
  <div class="panelHead"><span>${esc(period)}</span><span>المبالغ بالجنيه المصري</span></div>
  <div class="scroll"><table><thead><tr>${ledgerColumns.map(h=>'<th scope="col">'+h+'</th>').join('')}</tr></thead>
  <tbody>${rows}</tbody><tfoot><tr><th colspan="2" scope="row">${total}</th>
  ${amounts.map((v,i)=>'<td data-title="'+ledgerColumns[i+2]+'">'+amount(v)+'</td>').join('')}</tr></tfoot></table></div>
  ${rows?'':empty('لا توجد تعاملات في الفترة المحددة')}${paging}</div>`
}
function historyResults(person){
 const {from,to}=historyView
 if(from&&to&&from>to)return '<p class="pad error" role="alert">تاريخ البداية بعد تاريخ النهاية. راجع الفترة.</p>'
 const supplier=person.kind==='supplier'
 const statement=partyStatement(m.journal,person,from,to)
 const period=ledgerPeriod(from,to)
 if(!supplier||printingReport)return ledgerRows(statement,period,supplier)
 const {entries,netTotal,netCash,balance}=statement
 const size=50,pages=Math.ceil(entries.length/size)
 const page=Math.max(0,Math.min(historyView.page,pages-1))
 historyView.page=page
 const visible=printingReport?entries:entries.slice(page*size,(page+1)*size)
 const totals=[['صافي المشتريات',cash(netTotal)],['صافي المدفوعات',cash(netCash)],['الباقي للمورد آخر المدة',debtLabel(balance)]]
 const summary='<div class="historyTotals">'+totals.map(([label,value])=>`<div>${label}<strong>${value}</strong></div>`).join('')+'</div>'
 const headings=['التاريخ والوقت','الحركة','القيمة','المدفوع','تغيّر الدين','الرصيد بعدها','الموظف']
 const rows=visible.map(({row:r,change,balance})=>{
   const name=r.correction||r.voided||r.recordedAt?labelOf(r):r.type==='payment'?'سداد للمورد':r.type==='refund'?labelOf(r):types[r.type]+' '+paymentLabel(r)
   const color=r.type==='payment'?'green':r.type==='refund'?'red':'blue'
   const direction=r.cash<0?'مدفوع':'مسترد'
   return [
    `<bdi>${esc(r.date)}</bdi><small>${r.recordedAt?'':time(r.time)}</small>`,
    pill(name,color)+btn('receipt','<bdi>#'+esc(short(r.id))+'</bdi>','','link',r.id),
    cash(r.sum),r.card?cash(Math.abs(r.card))+'<small>'+(r.type==='refund'?'رد للبطاقة':'بطاقة')+'</small>':r.cash?cash(Math.abs(r.cash))+'<small>'+direction+'</small>':'—',
    change?pill('<bdi dir="ltr">'+(change>0?'+':'−')+money(Math.abs(change))+'</bdi>',change>0?'orange':'green'):'—',
    debtLabel(balance),esc(r.operator)
   ]
 })
 const paging=printingReport||pages<2?'':`<div class="tools pad">${page?btn('historyPage','الأحدث','','btn ghost',page-1):''} صفحة ${page+1} من ${pages} ${page+1<pages?btn('historyPage','الأقدم','','btn ghost',page+1):''}</div>`
 return summary+supplierBreakdown(entries)+`<div class="card historyRows"><div class="panelHead"><h2>سجل التعاملات ${pill(entries.length)}</h2><span>${esc(period)}</span></div>
  ${rows.length?table(headings,rows):empty('لا توجد تعاملات في الفترة المحددة')}${paging}</div>`
}
function historyPage(person){
 const supplier=person.kind==='supplier'
 const actions=btn('historyBack',nav[view][0],nav[view][1],'btn ghost')+oldButton(person)+exportButtons()+btn('print','طباعة الكشف','printer','btn ghost')+
  (person.balance>0&&has(supplier?'settle':'collect')?btn('pay',supplier?'سداد للمورد':'سداد','banknote','btn primary',person.key):'')
 const sub=person.phone?'<bdi>'+esc(person.phone)+'</bdi>':''
 const head=supplier&&!printingReport?heading('كشف حساب المورد · '+esc(person.name),sub,actions):
  `<div class="statementHead"><h1>${esc(ledgerTitle(person))}</h1><strong>${esc(m.shop.name)} ${shopMark(m.shop)}</strong></div><div class="tools">${actions}</div>`
 return `<section class="customerHistory">${head}
  <div class="tools dates">${field('من تاريخ','historyFrom',historyView.from,'date')}${field('إلى تاريخ','historyTo',historyView.to,'date')}${btn('historyReset','كل التواريخ','','link')}</div>
  <div id="historyResults">${historyResults(person)}</div></section>`
}
function accountSummary(supplier){
 const list=m.parties.filter(p=>p.kind===kind()),due=list.filter(p=>p.balance>0)
 return `<div class="gardenOnly gardenDue"><div>${supplier?'مستحقات الموردين':'مستحقات على العملاء'}<strong>${cash(due.reduce((sum,p)=>sum+p.balance,0))}</strong><small>${list.length} حساب · ${due.length} برصيد مستحق</small></div>${icon('hand-coins',44)}</div>`
}
function people(){
 const person=historyParty()
 if(person)return historyPage(person)
 const supplier=view==='suppliers'
 return heading(nav[view][0],supplier?'اضغط على اسم المورد لعرض سجل التعاملات':'اضغط على اسم العميل لعرض سجل التعاملات',btn('party',supplier?'إضافة مورد':'إضافة عميل','plus','btn primary'))+accountSummary(supplier)+`<div class="card"><div class="pad">${finder('بحث بالاسم أو الهاتف')}</div><div id="results" class="${supplier?'supplierList':'customerList'}">${peopleTable()}</div></div>`
}
function latestActivity(by){
 const result=new Map()
 for(const e of db.getEvents()){
  if(e[by]&&(!result.has(e[by])||result.get(e[by]).time<=e.time))result.set(e[by],e)
 }
 return result
}
function activityText(e,by){
 if(!e)return 'لا توجد حركات مسجّلة'
 const label=types[e.type]||({invoiceTrash:e.hidden?'نقل للسلة':'استعادة فاتورة',staff:'إدارة الموظفين',product:'تسجيل أو تعديل صنف',party:'تعديل حساب',productStatus:'حالة صنف',storeBook:'حساب المحل',shop:'إعدادات المتجر',device:'إدارة الأجهزة',open:'فتح وردية',close:'إغلاق وردية',recover:'استرجاع حساب',recovery:'تحديث الاسترجاع',resolve:'مراجعة'})[e.type]||'حركة'
 const name=by==='device'?m.staff.get(e.actor)?.name:db.devices.find(d=>d.id===e.device)?.name||e.device?.slice(0,8)
 return esc([label,day(e.time),time(e.time),name].filter(Boolean).join(' · '))
}
function searchText(value){
 return String(value||'').trim().toLowerCase().replace(/^#/,'').replace(/[أإآ]/g,'ا').replace(/[\u064b-\u065f\u0640]/g,'').replace(/[٠-٩]/g,d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d))
}
function matchesBill(r,q){
 return !!r.lines&&(!q||[r.id,r.original,m.people.get(r.party)?.name,...r.lines.map(l=>l.name)].some(value=>searchText(value).includes(q)))
}
let reportPage=0,printingReport=false
function cardSummary(rows){
 const cards={sale:[0,0],buy:[0,0]}
 for(const r of rows){
  if(r.card)cards[r.kind||r.type][r.type==='refund'?1:0]+=Math.abs(r.card)
 }
 return Object.entries(cards).map(([kind,[paid,returned]])=>paid||returned?
  `<div class="pad card cardSummary"><span>${icon('credit-card')} بطاقات ${kind==='sale'?'المبيعات':'المشتريات'}</span><b>${cash(paid)}</b><span>مرتجعات</span><b>${cash(returned)}</b><span>صافي البطاقات</span><b>${cash(paid-returned)}</b><small>خارج درج النقدية</small></div>`:'').join('')
}
function reports(){
 const rows=m.journal.filter(r=>r.date>=reportStart&&r.date<=reportEnd&&(has('accounts')||(r.kind||r.type)==='sale'))
 const q=searchText(query)
  const summary=(has('accounts')?metrics(rows):`<div class="notice">صافي المبيعات ${cash(stats(rows).sale)}</div>`)+cardSummary(rows)
 const filtered=rows.filter(r=>(!filter||r.type===filter)&&(!q||matchesBill(r,q)))
  const pageCount=Math.max(1,Math.ceil(filtered.length/100))
  reportPage=Math.min(reportPage,pageCount-1)
  const pages=pageCount<2?'':`<div class="tools pad">${reportPage?btn('page','الأحدث','','btn ghost',reportPage-1):''} صفحة ${reportPage+1} من ${pageCount} · ${filtered.length} حركة ${reportPage+1<pageCount?btn('page','الأقدم','','btn ghost',reportPage+1):''}</div>`
  return heading('التقارير','حسب تاريخ تسجيل الحركة',(admin()?btn('daily','تقرير اليوم','calendar-days','btn ghost')+btn('trash','سلة الفواتير','trash-2','btn ghost'):'')+btn('print','طباعة','printer','btn ghost'))+`<div class="tools dates">${field('من','from',reportStart,'date')}${field('إلى','to',reportEnd,'date')}</div>`+summary+`<div class="tools reportLookup"><input type="search" id="billSearch" placeholder="اسم الصنف أو العميل أو المورد أو رقم الفاتورة" aria-label="بحث الفواتير" value="${esc(query)}">${q?'<small>البحث في الفترة المحددة · الإجماليات للفترة كاملة</small>':''}</div><div id="reportMatches">`+panel(q?'نتائج البحث':'سجل الحركات',`<select id="filter">${options([['','كل الحركات'],...Object.entries(types).filter(([k])=>has('accounts')||['sale','refund'].includes(k))],filter)}</select>`,invoiceTable(printingReport?filtered:filtered.slice(reportPage*100,reportPage*100+100))+(printingReport?'':pages))+'</div>'
}
const expensePresets=[
 ['rent','الإيجار','store','blue'],
 ['power','الكهرباء','bolt','gold'],
 ['water','المياه','drop','sky'],
 ['gas','الغاز','flame','orange'],
 ['internet','الإنترنت','wifi','purple'],
 ['payroll','المرتبات','banknote','green']
]
function expenseIcon(key){
 const paths={
  bolt:'M14 2 4 14h7l-1 8 10-12h-7z',
  drop:'M12 2C10 6 5 10 5 15a7 7 0 0 0 14 0c0-5-5-9-7-13ZM8.5 15a3.5 3.5 0 0 0 3.5 3.5',
  flame:'M12 2c0 5-5 6-4 11-2-1-2-3-2-4-5 7 0 13 6 13s11-8 5-14c0 2-1 3-2 3 1-4-1-7-3-9ZM12 14c0 2-3 3-3 5a3 3 0 0 0 6 0c0-2-1-3-3-5Z'
 }
 return paths[key]?`<svg aria-hidden="true" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[key]}"/></svg>`:icon(key,21)
}
function quickExpenses(){
 if(!has('expense'))return ''
 const buttons=expensePresets.map(([key,name,symbol,color])=>btn('expense',`<span class="badge">${expenseIcon(symbol)}</span>${name}`,'','quickExpense '+color,key))
 return `<section class="card quickExpenses"><h2>المصروفات الثابتة</h2><div>${buttons.join('')}</div></section>`
}
function expenseDialog(key){
 const preset=expensePresets.find(([id])=>id===key)
 const name=preset?.[1]||''
 // Expense-only users can reuse their own entries, never another employee's.
 const previous=name&&m.journal.find(r=>r.type==='expense'&&r.name===name&&(has('accounts')||r.actor===session?.actor))
 const reuse=previous?`<div class="reuseExpense"><span>آخر تسجيل · <bdi>${esc(previous.date)}</bdi></span>${btn('reuseExpense','استخدام '+cash(previous.sum),'rotate-ccw','link',previous.sum)}</div>`:''
 const choices=preset?'':`<div class="tools expenseChoices">${expensePresets.map(([id,label])=>btn('expense',label,'','chip',id)).join('')}</div>`
 dialog('تسجيل مصروف',`<div class="stack">${choices}
  ${field('البند','name',name,'text',name?'required':'required autofocus')}
  ${number('قيمة المصروف بالجنيه','amount','','.01','.01')}${reuse}</div>`,'expense','حفظ المصروف')
 if(preset)modal.querySelector('[name=amount]').focus()
}
const bookKinds={opening:'بضاعة البداية',shopOpening:'رصيد صنف جديد',supply:'توريد من المخزن',shift:'وردية'}
function debtActions(a){
 return btn('debtAdd','إضافة دين','plus','link',a.key)+(a.balance?btn('debtPay','سداد','wallet','link',a.key):'')
}
function debtList(query=''){
 const q=searchText(query)
 const accounts=[...m.storeDebts.values()].filter(a=>searchText(a.name+' '+a.phone).includes(q)).sort((a,b)=>b.balance-a.balance||a.name.localeCompare(b.name,'ar'))
 if(!accounts.length)return empty(q?'لا يوجد عميل مطابق':'لم تُسجّل مديونيات للمحل بعد')
 return accounts.map(a=>`<div class="debtRow">
 <div><strong>${esc(a.name)}</strong>${a.phone?'<small><bdi dir="ltr">'+esc(a.phone)+'</bdi></small>':''}</div>
 <span>المتبقي <strong>${cash(a.balance)}</strong></span>
 <div class="tools">${debtActions(a)}${btn('debtHistory','كشف الحساب','receipt','link',a.key)}</div></div>`).join('')
}
function debtPanel(){
 const list=[...m.storeDebts.values()]
 const sum=k=>cash(list.reduce((s,a)=>s+a[k],0))
 return panel('مديونيات عملاء المحل',btn('debtAdd','عميل جديد','plus','btn ghost'),`
 <div class="bookSummary"><span>الديون <b>${sum('debt')}</b></span><span>المسدّد <b>${sum('paid')}</b></span><span>المتبقي <b>${sum('balance')}</b></span></div>
 <div class="debtBody stack"><small>سجّل مبيعات الآجل ضمن إجمالي الوردية. هذا السجل للمتابعة فقط، ولا يؤثر على البضاعة أو حسابات الكاشير.</small>
 ${list.length?'<input id="debtSearch" type="search" placeholder="بحث باسم عميل المحل أو الهاتف" aria-label="بحث في مديونيات المحل">':''}
 <div id="debtList">${debtList()}</div></div>`,'debtPanel')
}
function debtDialog(action,key){
 const a=m.storeDebts.get(key),pay=action==='debtPay'
 if(!a&&(key||action!=='debtAdd'))throw Error('راجع حساب عميل المحل')
 if(action==='debtHistory')return dialog('كشف حساب المحل · '+esc(a.name),`
 <div class="bookSummary"><span>الديون ${cash(a.debt)}</span><span>المسدّد ${cash(a.paid)}</span><b>المتبقي ${cash(a.balance)}</b></div>
 ${table(['التاريخ','البيان','دين','سداد','الرصيد'],a.rows.map(r=>[
 '<bdi>'+esc(r.businessDay)+'</bdi><small>'+esc(r.operator)+'</small>',esc(r.note)||(r.kind==='debt'?'دين':'سداد'),
 r.kind==='debt'?cash(r.amount):'—',r.kind==='payment'?cash(r.amount):'—',cash(r.balance)]))}
 <div class="actions">${debtActions(a)}</div>`)
 dialog(pay?'سداد مديونية المحل':a?'إضافة دين للمحل':'عميل جديد · مديونيات المحل',`<div class="stack">
 <input type="hidden" name="kind" value="${pay?'payment':'debt'}">
 ${a?`<input type="hidden" name="account" value="${esc(key)}"><strong>${esc(a.name)} · المتبقي ${cash(a.balance)}</strong>`:
 field('اسم العميل','name','','text','required')+field('الهاتف (اختياري)','phone','','tel')}
 ${field('التاريخ','businessDay',daysAgo(0),'date','required max="'+daysAgo(0)+'"')}
 ${number(pay?'قيمة السداد بالجنيه':'قيمة الدين بالجنيه','amount','','.01','.01')}
 ${field('ملاحظات (اختياري)','note')}
 </div>`,'storeDebt',pay?'تأكيد السداد':'تسجيل الدين')
}
let bookDay='',bookLimit=40
function storeBook(){
 const started=m.storeBook.length>0
 const actions=started?(has('stock')?btn('go','توريد من المخزن','boxes','btn ghost','stock'):'')+btn('bookEntry','تسجيل وردية','plus','btn primary','shift'):''
 const title=heading('المحل','قيمة البضاعة بسعر البيع ومبيعات كل وردية',actions)
 if(!started)return title+`<section class="card bookStart stack"><div class="badge blue">${icon('store',26)}</div>
 <h2>قيمة البضاعة الموجودة في المحل</h2>
 <p>اجمع قيمة البضاعة بسعر البيع وسجّل الإجمالي مرة واحدة. بعد كده اختَر «نقل للمحل» بجوار الصنف في المخزون وسجّل مبيعات كل وردية هنا.</p>
 ${btn('bookEntry','تسجيل قيمة البداية','plus','btn primary','opening')}
 <small>قيمة البداية لا تخصم من المخزن. مبيعات الورديات مستقلة عن فواتير الكاشير.</small></section>`+debtPanel()
 const {opening,supply,sold,balance,history}=storeStatement(m.storeBook)
 const tiles=[['قيمة البداية',opening,'store','blue'],['التوريدات والإضافات',supply,'boxes','purple'],['مبيعات الورديات',sold,'shopping-cart','orange'],['البضاعة المتبقية',balance,'wallet','green']]
 const rows=history.filter(r=>!bookDay||r.businessDay===bookDay).reverse()
 const shifts=rows.filter(r=>r.kind==='shift')
 const sales=shifts.reduce((a,r)=>a+r.amount,0)
 const incoming=rows.filter(r=>r.kind==='supply'||r.kind==='shopOpening').reduce((a,r)=>a+r.amount,0)
 const filter=`<div class="tools"><label for="bookDay">التاريخ</label><input aria-label="تاريخ حركات المحل" type="date" id="bookDay" value="${esc(bookDay)}" max="${daysAgo(0)}">
 ${btn('bookFilter','اليوم','','link','today')}${btn('bookFilter','الكل','','link','all')}</div>`
 const entries=rows.slice(0,bookLimit).map(r=>{
  const shift=r.kind==='shift',transfer=r.kind==='supply',added=r.kind==='shopOpening'
  const desc=r.items?btn('supplyReceipt','عرض الفاتورة '+esc(short(r.invoiceId||r.id)),'','link',r.id):transfer?`<small>${quantityLabel(r.qty,r.unit)} × ${cash(r.price)}${r.carton?' · '+r.factor+' قطعة بالكرتونة':''}</small>`:''
  return [`<bdi>${esc(r.businessDay)}</bdi><small>${esc(r.operator)} · ${time(r.time)}</small>`,
    pill(bookKinds[r.kind],shift?'orange':transfer?'purple':'blue')+(shift||transfer||added?' '+esc(r.name):'')+(added?'<small>'+quantityLabel(r.qty,r.unit)+'</small>':desc)+(r.note?'<small>'+esc(r.note)+'</small>':''),
    shift?'—':cash(r.amount),shift?cash(r.amount):'—','<strong>'+cash(r.balance)+'</strong>',...(admin()?[transfer||added?'':ib('bookEdit','pencil','تعديل',r.id)]:[])]
 })
 return title+`<div class="grid metrics">${tiles.map(([label,n,i,c])=>`<div class="card metric ${c}"><div class="metricTop"><span class="badge">${icon(i)}</span>${label}</div>
 <div class="metricRow"><b>${cash(n)}</b></div></div>`).join('')}</div>
 <p class="bookHint">الباقي = قيمة البداية + التوريدات وأرصدة الأصناف الجديدة − مبيعات الورديات. الوردية تخصم قيمة فقط ولا تغيّر كميات الأصناف.</p>`+
 debtPanel()+panel('سجل المحل',filter,`<div class="bookSummary">
 <span>${bookDay?'ورديات اليوم المحدد':'كل الورديات'} <b>${shifts.length}</b></span>
 <span>التوريدات والإضافات <b>${cash(incoming)}</b></span><span>المبيعات <b>${cash(sales)}</b></span></div>`+
 table(['التاريخ / المسجّل','الحركة','بضاعة مضافة','المبيعات','الباقي بعدها',...(admin()?['']:[])],entries)+
 (rows.length>bookLimit?btn('bookMore','عرض المزيد','','btn ghost'):''),'bookLog')
}
function bookForm(kind,row,p){
 const shift=kind==='shift',opening=kind==='opening',transfer=kind==='supply'
 if(!opening&&!m.storeBook.length)throw Error('سجّل قيمة البداية من قائمة المحل أولًا')
 if(transfer&&(!p||p.archived||p.stock<=0))throw Error('الصنف غير متاح للنقل')
 const min=opening?'':m.storeBook[0].businessDay
 const label=shift?'إجمالي مبيعات الوردية بالجنيه':'قيمة البضاعة بسعر البيع بالجنيه'
 const fields=transfer?`<input type="hidden" name="key" value="${esc(p.key)}"><input type="hidden" name="version" value="${esc(p.id)}">
 <strong>${esc(p.name)} · المتاح ${quantityLabel(p.stock,p.unit)}</strong>
 <div class="fields"><label>الوحدة<select name="unit">${options([['single',unitName(p.unit)],...(p.packSize?[['carton','كرتونة × '+p.packSize]]:[])],'single')}</select></label>
 ${number('الكمية','qty',1,fractional(p.unit)?'.001':'1',fractional(p.unit)?'.001':'1')}</div>`:
 number(label,'amount',row?row.amount/100:'')
 dialog(row?'تعديل '+bookKinds[kind]:shift?'تسجيل وردية':transfer?'نقل من المخزن للمحل':bookKinds.opening,`<div class="stack">
 <input type="hidden" name="kind" value="${kind}"><input type="hidden" name="rev" value="${esc(row?.id)}">
 ${field('التاريخ','businessDay',row?.businessDay||daysAgo(0),'date',`required max="${daysAgo(0)}" ${min?'min="'+min+'"':''}`)}
 ${shift?field('اسم الوردية','name',row?.name,'text','required placeholder="مثلاً صباحية أو مسائية"'):''}
 ${fields}
 ${field('ملاحظات','note',row?.note)}
 <div class="notice" id="bookPreview" role="status"></div>
 </div>`,'storeBook',row?'حفظ التعديل':transfer?'تأكيد النقل':'تسجيل')
 previewBook()
}
function bookTransferData(d){
 const p=m.goods.get(d.key)
 if(!p||p.id!==d.version)throw Error('راجع الصنف بعد تحديث المخزون')
 return storeTransfer(p,Math.round(Number(d.qty)*1000),d.unit==='carton')
}
function previewBook(){
 const form=modal.querySelector('[data-form=storeBook]'),d=Object.fromEntries(new FormData(form))
 const prev=m.storeBook.find(r=>r.id===d.rev)
 const box=$('#bookPreview')
 try{
  const transfer=d.kind==='supply'?bookTransferData(d):null
  const n=transfer?transfer.amount:amount(d.amount)
  const balance=storeStatement(m.storeBook).balance+(n-(prev?.amount||0))*(d.kind==='shift'?-1:1)
  box.innerHTML=(transfer?'سعر البيع '+cash(transfer.price)+' · قيمة التوريد '+cash(n)+'<br>سيُخصم من المخزن '+quantityLabel(transfer.qty*transfer.factor,m.goods.get(transfer.key).unit)+'<br>':'')+
   (balance<0?'المبيعات أكبر من قيمة البضاعة المتاحة':'قيمة البضاعة بعد الحفظ <b>'+cash(balance)+'</b>')
 }catch(err){box.textContent=err.message}
}
function accounts(){
 const rows=inPeriod(m.journal,range)
 const expenseBtn=has('expense')?btn('expense','تسجيل مصروف','plus','btn primary'):''
 if(!has('accounts'))return heading('المصروفات','مصروفات سجلتها بهذا الحساب',period()+expenseBtn)+quickExpenses()+panel('مصروفاتي','',invoiceTable(rows.filter(r=>r.type==='expense'&&r.actor===session.actor)))
 const balance=(k,sign=1)=>m.parties.filter(p=>p.kind===k).reduce((n,p)=>n+(sign===1?p.balance:p.advance),0)
  const waste=rows.filter(r=>r.type==='waste')
 return heading('الحسابات والأرباح','صافي الربح = المبيعات − تكلفة البضاعة المباعة − المصروفات − التالف والهالك',period()+expenseBtn)+metrics(rows)+cardSummary(rows)+
 `<div class="pad card balanceGrid">
  <div>مستحقات على العملاء<b>${cash(balance('customer'))}</b></div>
  <div>مستحقات للموردين<b>${cash(balance('supplier'))}</b></div>
  <div>أرصدة دائنة للعملاء<b>${cash(balance('customer',-1))}</b></div>
  <div>دفعات مقدمة للموردين<b>${cash(balance('supplier',-1))}</b></div>
  <div>تكلفة التالف والهالك<b>${cash(waste.reduce((n,r)=>n+r.sum,0))}</b></div>
 </div>`+
 quickExpenses()+panel('المصروفات والسداد','',invoiceTable(rows.filter(r=>['payment','expense'].includes(r.type))))
}
function packLabel(p){
 return esc(quantityText(p.packSize,p.baseUnit||p.unit))
}
function stockBreakdown(p,stock=p.stock){
 if(!p.packSize)return quantityLabel(stock,p.unit)
 const size=p.packSize*1000
 const cartons=Math.floor(Math.abs(stock)/size),remaining=Math.abs(stock)%size
 const text=quantityText(cartons,'كرتونة')+(remaining?' + '+quantityLabel(remaining,p.unit):'')
 return stock<0?'عجز ('+text+')':text
}
function unitSwitcher(){
 if(!isSale())return ''
 return `<div class="unitTabs" role="group" aria-label="إضافة الأصناف">
 ${[false,true].map(pack=>`<button type="button" aria-pressed="${pack===cartonMode[view]}" data-a="mode" data-id="${pack?'carton':'single'}">${icon(pack?'boxes':'package',17)} ${pack?'بالكرتونة':'بالقطعة'}</button>`).join('')}</div>`
}
function productList(){
 const pack=isSale()&&cartonMode.sale
 return goods().map(p=>{
  const ready=!pack||!!p.packSize
  const units=qty(p.stock)
  const info=quantityLabel(p.stock,p.unit)+(pack&&ready?' · الكرتونة '+packLabel(p):'')
  const price=ready?unitPrice(p,pack,isSale(),isWholesale()):null
  const disabled=ready?isSale()&&(units<=0||price==null):!has('product')
  return `<button class="pick salePick ${pack?'byPack':''}" data-a="${ready?'add':'setupPack'}" data-id="${esc(p.key)}" ${disabled?'disabled':''}>
   <span><b>${stockName(p)}</b><small>${esc(pack?p.packCode||p.code:p.code)} · ${ready?'المتاح '+info:'بدون كرتونة'}</small></span>
   <strong>${!ready?(has('product')?'تحديد التعبئة':'غير متاح'):price==null?'الجملة غير محددة':cash(price)}</strong></button>`
 }).join('')||empty('لا توجد أصناف مطابقة')
}
const listed=p=>!!p&&!p.archived
const availableLine=l=>listed(m.goods.get(l.key))
function assertListed(lines){
 if(!lines.every(availableLine))throw Error('احذف الصنف غير المتاح من الفاتورة أو استرجعه من المخزون')
}
function basketLine(l,i){
 const p=m.goods.get(l.key)
 if(!listed(p)){
  const message=esc(l.name)+' · صنف محذوف أو غير متاح '+ib('remove','trash-2','حذف',i)
  return `<tr class="line danger"><td colspan="6">${message}</td></tr>`
 }
 const pack=!!l.packSize
 const single=isSale()?unitName(p.unit):'قطعة'
 const selector=p.packSize||pack?`<select class="lineUnit" data-unit="${i}" aria-label="وحدة ${esc(l.name)}">${options([['single',single],['carton','كرتونة × '+(l.packSize||p.packSize)]],pack?'carton':'single')}</select>`:pill(esc(single))
 const step=!isSale()||pack||!fractional(l.unit)?1:'.001'
 const split=isSale()&&pack
 const quantityInput=split?`<input aria-label="الكمية" data-qty="${i}" type="text" dir="ltr" autocomplete="off" title="مثال ¼ أو 1/2 أو 1½" value="${cartonText(l.qty)}">`:
  `<input aria-label="الكمية" type="number" min="${step}" step="${step}" data-qty="${i}" value="${qty(l.qty)}">`
 const equivalent=pack||!isSale()&&unitName(p.unit)!=='قطعة'
 return `<tr class="line"><td class="lineNo">${i+1}</td><td class="lineName"><button class="itemName" data-a="replace" data-id="${i}" title="تغيير الصنف"><span class="gardenOnly productIcon">${productArt(p)}</span><strong>${stockName(p,l.name)}</strong>${icon('chevron-down',15)}</button>${equivalent?`<small class="equivalent">يعادل ${quantityLabel(stockQty(l),l.baseUnit||l.unit)}</small>`:''}${isSale()?saleWarning(p,l):''}</td><td data-label="الوحدة">${selector}</td>
  <td data-label="الكمية"><div class="stepper">${ib('inc','plus','زيادة',i)}${quantityInput}${ib('dec','minus','تقليل',i)}</div></td>
  <td data-label="سعر الوحدة"><input aria-label="سعر الوحدة" type="number" step=".01" min="0" ${isSale()&&!has('price')?'readonly':''} data-price="${i}" value="${l.price/100}"></td>
  <td class="lineRemove">${ib('remove','trash-2','حذف',i)}</td></tr>`
}
function saleWarning(p,l,checkout=false){
 const date=checkout&&p.lots[0]?.expiry
 const old=l.priceRev&&p.id!==l.priceRev&&l.price!==unitPrice(p,!!l.packSize,true,l.wholesale)
 return (date&&date<=daysAgo(-30)?lotBadge(date):'')+(old?pill('السعر تغيّر · راجع قبل البيع','orange'):'')
}
function creditProblem(){
 if(!onAccount())return ''
 if(!isSale())return m.people.get(parties.buy)?.kind==='supplier'?'':has('suppliers')?'اختر المورد أو أضفه من زر + لتسجيل الباقي على حسابه.':'اختر المورد لتسجيل الباقي على حسابه.'
 if(!has('credit'))return 'لم تعد لديك صلاحية البيع الآجل. اختر نقدي للمتابعة.'
 if(m.people.get(parties.sale)?.kind!=='customer')return has('customers')?'اختر عميلًا أو أضفه من زر + لتسجيل البيع الآجل.':'اختر عميلًا لتسجيل البيع الآجل.'
 return ''
}
function paymentSwitch(){
 const symbols={cash:'banknote',card:'credit-card',credit:'clock',partial:'coins'}
 return '<div class="saleMethods" role="group" aria-label="طريقة الدفع">'+Object.entries(tenders).filter(([id])=>['cash','card'].includes(id)||canDefer()).map(([id,label])=>
  `<button type="button" data-a="payment" data-id="${id}" aria-pressed="${tender()===id}">${icon(symbols[id],19)}${label}</button>`).join('')+'</div>'
}
function discountProblem(){
 const d=invoiceDiscount()
 if(percentMode()&&d<0)return 'أدخل نسبة من صفر إلى 100 بمنزلتين عشريتين على الأكثر.'
 if((d||discountInput())&&!canDiscount())return 'لا تملك صلاحية الخصم. صفّر الخصم للمتابعة.'
 if(!Number.isSafeInteger(d)||d<0||d>total(cart()))return 'الخصم لازم يكون بين صفر وإجمالي الأصناف.'
 return ''
}
function oldFields(old){
 return `<div id="oldFields" class="pad">
 ${field('تاريخ الفاتورة','date',old.date,'date','required min="1970-01-01" max="'+daysAgo(1)+'"')}
 ${field('إجمالي الفاتورة بالجنيه','sum',old.sum,'number','required min="0.01" step="0.01"')}
 ${field('المدفوع وقتها بالجنيه','paid',old.paid,'number','required min="0" step="0.01" placeholder="اكتب 0 لو آجل بالكامل"')}
 <small>أدخل أسعار الأصناف الأصلية. الفرق بين مجموع الأصناف والإجمالي يُسجّل خصمًا. المخزون يتغيّر الآن من غير تغيير درج الوردية.</small></div>`
}
function oldProblem(){
 const old=oldBill()
 if(!admin()||m.people.get(parties[view])?.kind!==kind())return 'راجع صلاحية الأدمن والحساب'
 if(!old.date||old.date< '1970-01-01'||old.date>daysAgo(1))return 'حدّد تاريخًا سابقًا لليوم'
 if(!old.sum||amount(old.sum)<=0)return 'أدخل إجمالي الفاتورة القديمة'
 if(old.paid===''||amount(old.paid)<0||amount(old.paid)>amount(old.sum))return 'أدخل المدفوع من صفر إلى إجمالي الفاتورة'
 if(cart().length&&amount(old.sum)>total(cart()))return 'الإجمالي أكبر من مجموع الأصناف. راجع الكميات وأسعار الوحدات.'
 return ''
}
function oldBalance(){
 const {sum,paid}=oldBill()
 return sum&&paid!==''&&amount(paid)>=0&&amount(paid)<=amount(sum)?cash(amount(sum)-amount(paid)):'—'
}
function invoiceProblem(checkInputs=true){
 if(checkInputs&&isSale()&&$('.billTable [data-qty][aria-invalid=true]'))return 'صحّح كمية الكرتونة قبل إتمام البيع'
 const issue=(oldBill()&&oldProblem())||discountProblem()||creditProblem()
 if(issue)return issue
 const net=total(cart())-invoiceDiscount()
 if(cart().length&&net===0&&tender()!=='cash')return 'اختر نقدي لتسجيل فاتورة إجماليها صفر.'
 if(cart().length&&net<2&&tender()==='partial')return 'الإجمالي لا يسمح بدفعة جزئية.'
 return ''
}
function updateInvoiceTotals(){
 const gross=total(cart()),problem=invoiceProblem()
 if(oldBill()){
  $('#oldBalance').innerHTML=oldBalance()
  $('#oldDiscount').innerHTML=oldBill().sum?cash(invoiceDiscount()):'—'
 }
 $('#itemsTotal').innerHTML=cash(gross)
 if($('#saleDiscount'))$('#saleDiscount').max=percentMode()?100:gross/100
 if($('#discountValue'))$('#discountValue').innerHTML=discountProblem()?'':'قيمة الخصم '+cash(invoiceDiscount())
 $('#netTotal').innerHTML=discountProblem()?'—':cash(gross-invoiceDiscount())
 $('#saleIssue').textContent=problem
 for(const el of document.querySelectorAll('#basket [data-a=checkout]'))el.disabled=!!problem||!cart().length||!cart().every(availableLine)
}
function itemEntry(index){
 return `<tr class="itemEntry" ${index?'hidden':''}>
  <td class="lineNo">${index+1}</td>
  <td class="entryCell"><div class="itemSearch">
   <label class="finder"><input id="query" aria-label="اختيار الصنف" aria-expanded="false" aria-controls="results" autocomplete="off" placeholder="اختر الصنف">${icon('chevron-down',16)}</label>
   <div id="results" hidden></div>
  </div></td>
  <td class="entryUnit"></td><td></td><td></td>
  <td>${index?ib('cancelReplace','x','إلغاء الإضافة'):''}</td></tr>`
}
function startItem(){
 const row=$('.itemEntry')
 row.hidden=false
 $('[data-a=appendLine]').hidden=true
 return $('#query')
}
function basket(){
 query=''
 const old=oldBill()
 const items=cart(),gross=total(items),problem=invoiceProblem(false),disable=problem||!items.length||!items.every(availableLine)
 const priceTabs=`<div class="unitTabs tier" role="group" aria-label="نوع السعر"><button type="button" data-a="tier" data-id="retail" aria-pressed="${!isWholesale()}">قطاعي</button><button type="button" data-a="tier" data-id="wholesale" aria-pressed="${isWholesale()}">جملة</button></div>`
 const party=isSale()?'العميل':'المورد'
 const anonymous=tender()==='card'?(isSale()?'بدون حساب عميل':'بدون حساب مورد'):(isSale()?'عميل نقدي':'شراء نقدي')
 const choices=[['',onAccount()?'اختر '+party:anonymous],...m.parties.filter(p=>p.kind===kind()).map(p=>[p.key,p.name])]
 return `<div class="billHead"><h2>${icon('receipt-text',20)} ${isSale()?'فاتورة بيع':'فاتورة شراء'} ${old?'قديمة':''} ${pill(items.length)}</h2>${isSale()?priceTabs:''}<div class="billCommands">${items.length?'<small class="autoSaved">حفظ تلقائي</small>':''}${btn('newInvoice','إنشاء فاتورة','plus','btn primary')}</div></div>
 ${old?oldFields(old):''}<div class="billParty"><select ${old?'disabled':''} id="partySelect" aria-label="${party}" ${onAccount()?'required':''}>${options(choices,parties[view])}</select>
 ${!old&&has(isSale()?'customers':'suppliers')?ib('party','plus',isSale()?'إضافة عميل':'إضافة مورد'):''}${items.length?btn('hold','تعليق','clock','link'):''}${btn('held','المعلّقة ('+desks[view].held.length+')','','link')}</div>
 <div class="entryRow"><div class="entryTools">${unitSwitcher()}${btn('scan','مسح باركود','scan-barcode','btn scanBtn')}</div></div>
 <div class="lines"><table class="billTable">
 <thead><tr><th scope="col">م</th><th scope="col">الصنف</th><th scope="col">الوحدة</th><th scope="col">الكمية</th><th scope="col">سعر الوحدة</th><th scope="col" aria-label="حذف"></th></tr></thead>
 <tbody>${items.map(basketLine).join('')}${itemEntry(items.length)}</tbody></table></div>
 <div class="billFooter"><button type="button" class="btn ghost appendLine" data-a="appendLine" ${items.length?'':'hidden'}>${icon('plus',17)} إضافة</button>
 <div class="checkout"><div class="billSubtotal"><span>إجمالي الأصناف</span><strong id="itemsTotal">${cash(gross)}</strong>
 ${old?`<span>الخصم <b id="oldDiscount">${old.sum?cash(invoiceDiscount()):'—'}</b></span>`:canDiscount()||discountInput()?`<label>خصم<select id="discountType" aria-label="نوع الخصم">${options([['amount','جنيه'],['percent','٪']],percentMode()?'percent':'amount')}</select>
 <input aria-label="${percentMode()?'نسبة خصم الفاتورة':'خصم الفاتورة بالجنيه'}" id="saleDiscount" type="number" min="0" step=".01" max="${percentMode()?100:gross/100}" value="${discountInput()/100}" ${items.length?'':'disabled'}></label>`:''}</div>
 ${percentMode()?`<small id="discountValue">${discountProblem()?'':'قيمة الخصم '+cash(invoiceDiscount())}</small>`:''}
 <div class="billTotal"><strong>المجموع النهائي</strong><b id="netTotal">${discountProblem()?'—':cash(gross-invoiceDiscount())}</b></div>
 ${old?`<div class="methodTitle">المتبقي على الحساب</div><div class="saleMethods"><b id="oldBalance">${oldBalance()}</b></div>`:'<div class="methodTitle">طريقة الدفع</div>'+paymentSwitch()}<small id="saleIssue" role="status">${problem}</small>
 <div class="saleActions"><button type="button" class="btn finishSale" data-a="checkout" ${disable?'disabled':''}>${icon('circle-check')}${isSale()?'إتمام البيع':'إتمام الشراء'}</button>
 <button type="button" class="btn printSale" data-a="checkout" data-id="print" ${disable?'disabled':''}>${icon('printer',18)}${isSale()?'بيع وطباعة':'شراء وطباعة'}</button>
 ${items.length?ib('clear','trash-2','إلغاء الفاتورة'):''}</div></div></div>`
}
function pos(){
 return `<div class="salePOS ${isSale()?'':'purchasePOS'}"><div class="card basket" id="basket">${basket()}</div></div>`
}
function showItems(){
 const input=$('#query'),box=$('#results')
 if(input.closest('[hidden]'))return
 box.hidden=false
 input.setAttribute('aria-expanded','true')
 box.innerHTML=productList()
 box.scrollTop=0
 positionItems()
}
function positionItems(){
 const box=$('.itemSearch #results')
 if(!box||box.hidden)return
 const bounds=box.parentElement.getBoundingClientRect()
 const top=window.visualViewport?.offsetTop||0
 const dock=$('#gardenNav')?.offsetHeight||0
 const above=bounds.top-top,below=top+(window.visualViewport?.height||innerHeight)-bounds.bottom-dock
 const upward=below<Math.min(320,innerHeight*.4)&&above>below
 box.classList.toggle('above',upward)
 box.style.maxHeight=Math.max(72,Math.min(320,innerHeight*.4,(upward?above:below)-12))+'px'
}
window.visualViewport?.addEventListener('resize',positionItems)
window.visualViewport?.addEventListener('scroll',positionItems)
function hideItems(){
 const input=$('.itemSearch #query')
 if(!input)return
 input.setAttribute('aria-expanded','false')
 $('#results').hidden=true
}
document.addEventListener('click',e=>{
 if(!isPos())return
 if(e.target.closest('.entryCell')&&!e.target.closest('.itemSearch,#results')){
  $('#query').focus();showItems()
 }else if(e.target.id==='query')showItems()
 else hideItems()
},true)
document.addEventListener('focusin',e=>{
 if(isPos()&&!e.target.closest('.itemSearch'))hideItems()
})
function assertReplacement(old){
 if(old&&!cart().includes(old))throw Error('تغيرت الفاتورة، أعد اختيار الصنف')
}
function assertAvailable(lines){
 assertListed(lines)
 if(isSale()&&!fitsStock(m.goods,lines))throw Error('إجمالي القطع والكراتين أكبر من المخزون المتاح')
}
function checkLineQuantity(line){
 if(!validInvoiceQty(line,isSale())){
  if(line.packSize)throw Error('الكرتونة '+line.packSize+' قطعة. الكمية تعادل '+stockQty(line)/1000+' قطعة. اختَر عدد قطع صحيح.')
  throw Error('أدخل كمية صحيحة')
 }
}
function setQuantity(i,n){
 const line=cart()[i]
 if(!Number.isSafeInteger(n)||n<=0||view==='buy'&&n%1000)throw Error('أدخل كمية صحيحة')
 checkLineQuantity({...line,qty:n})
 assertAvailable(cart().map((l,j)=>i===j?{...l,qty:n}:l))
 line.qty=n
}
function purchaseChoice(p,old){
 const choice=(pack,title)=>{
   const unavailable=pack&&!p.packSize
   const current=cart().find(l=>l.key===p.key&&!!l.packSize===pack)
   const price=unavailable?null:current?.price??unitPrice(p,pack,false)
   return `<label class="buyOption">
    <input type="radio" name="purchaseUnit" value="${pack?'carton':'single'}" required ${unavailable?'disabled':''}>
    ${icon(pack?'boxes':'package',24)}<strong>${title}</strong>
    <span>${unavailable?'حجم الكرتونة غير محدد':cash(price)}</span>
    ${!unavailable?`<small>${pack?'الكرتونة = '+packLabel(p):unitName(p.unit)==='قطعة'?'للقطعة الواحدة':'القطعة = '+esc(quantityText(1,p.unit))}</small>`:''}
   </label>`
 }
 dialog('وحدة الشراء',`<div class="stack">
   <input type="hidden" name="id" value="${esc(p.key)}">
   <input type="hidden" name="rev" value="${esc(p.id)}">
   <h3 class="buyName">${stockName(p)}</h3>
   <div class="fields buyOptions" role="radiogroup" aria-label="وحدة الشراء">
    ${choice(false,'عدد القطع')}${choice(true,'عدد الكراتين')}
   </div>
   ${p.packSize?'':has('product')?btn('setupPack','تحديد عدد القطع في الكرتونة','boxes','link',p.key):'<small class="hint">اطلب من المسؤول تحديد حجم الكرتونة لتفعيل الشراء بها.</small>'}
   <label><span class="buyCount">العدد</span><input type="number" name="count" inputmode="numeric" min="1" max="100000000" step="1" required value="1"></label>
   <div class="buyEstimate" aria-live="polite"></div>
 </div>`,'purchaseChoice','إضافة للفاتورة')
 modal.querySelector('form').replaceLine=old
 previewPurchase(modal.querySelector('form'))
}
function previewPurchase(form){
 const p=m.goods.get(form.elements.id.value)
 const unit=form.elements.purchaseUnit.value,pack=unit==='carton',field=form.elements.count
 const ready=!!p&&p.id===form.elements.rev.value&&(unit==='single'||pack&&!!p.packSize)&&field.validity.valid
 form.querySelector('.primary').disabled=!ready
 form.querySelector('.buyCount').textContent=!unit?'العدد':pack?'عدد الكراتين':'عدد القطع'
 const estimate=form.querySelector('.buyEstimate')
 if(!ready){
   estimate.textContent=!unit?'اختر وحدة الشراء أولًا':p?.id!==form.elements.rev.value?'تغيّرت بيانات الصنف. أعد اختياره.':'أدخل عددًا صحيحًا أكبر من صفر'
   return
 }
 const existing=cart().find(l=>l.key===p.key&&!!l.packSize===pack)
 const price=existing?.price??unitPrice(p,pack,false)
 const count=Number(field.value)
 estimate.innerHTML=`<span>إجمالي الإضافة${pack?' · '+esc(quantityText(count*p.packSize,p.unit)):''}</span><b>${cash(price*count)}</b>`
}
function chooseItem(p,pack=cartonMode.sale,scanned=false){
 if(!listed(p))throw Error('الصنف غير متاح')
 const old=$('#query').replaceLine
 assertReplacement(old)
 if(view==='buy')return purchaseChoice(p,old)
 if(pack&&!old&&p.packSize){
  const left=p.stock-cart().reduce((n,l)=>n+(l.key===p.key?stockQty(l):0),0)
  if(left<p.packSize*1000){
   const possible=[250,500,750].some(qty=>qty*p.packSize<=left&&validInvoiceQty({packSize:p.packSize,qty},true))
   if(!possible)throw Error('المخزون لا يكفي لبيع كسر كرتونة. راجع المتاح بالقطعة.')
   dialog('كمية البيع بالكرتونة',`<div class="stack">
    <p>${esc(p.name)} · المتاح ${quantityLabel(left,p.unit)} · الكرتونة ${packLabel(p)}</p>
    <input type="hidden" name="id" value="${esc(p.key)}"><input type="hidden" name="rev" value="${esc(p.id)}">
    <label>الكمية بالكرتونة<input name="quantity" type="text" dir="ltr" autocomplete="off" required autofocus placeholder="1/2"></label>
   </div>`,'saleFraction','إضافة للفاتورة')
   return
  }
 }
 addItem(p.key,pack,1,old)
 if(scanned)toast('تمت إضافة '+p.name+' · '+(pack?'كرتونة':unitName(p.unit)))
}
function addItem(key,pack,count=1,old){
 const p=m.goods.get(key)
 if(!listed(p))throw Error('الصنف غير متاح')
 if(typeof pack!=='boolean'||pack&&!p.packSize||!(isSale()&&pack?Number.isSafeInteger(count*4)&&count>0:Number.isSafeInteger(count)&&count>=1)||count>1e8)throw Error('راجع وحدة الشراء والعدد')
 const i=cart().findIndex(l=>l.key===key&&!!l.packSize===pack)
 if(old){
  assertReplacement(old)
  if(i!==-1&&cart()[i]!==old)throw Error('الصنف موجود بالفعل، عدّل كميته في سطره')
  const next=invoiceLine(p,pack,isSale(),isSale()?old.qty:count*1000,isWholesale())
  checkLineQuantity(next)
  const index=cart().indexOf(old)
  assertAvailable(cart().map(l=>l===old?next:l))
  cart()[index]=next
 }else if(i!==-1)setQuantity(i,cart()[i].qty+count*1000)
 else{
  if(isSale()&&p.stock<=0)throw Error('نفد المخزون')
  const line=invoiceLine(p,pack,isSale(),isSale()&&!pack?Math.min(1000,p.stock):count*1000,isWholesale())
  checkLineQuantity(line)
  assertAvailable([...cart(),line])
  cart().push(line)
 }
 saveDesk();$('#basket').innerHTML=basket()
 if(innerWidth>850)$('#query').focus()
}
function switchLine(i,pack){
 const old=cart()[i]
 assertListed([old])
 const next=invoiceLine(m.goods.get(old.key),pack,isSale(),old.qty,isWholesale())
 if(isSale()&&old.packSize&&!pack&&old.qty%1000)next.qty=stockQty(old)
 checkLineQuantity(next)
 if(!isSale())next.expiry=old.expiry
 assertAvailable(cart().map((l,j)=>j===i?next:l))
 const other=cart().find(l=>l!==old&&l.key===old.key&&!!l.packSize===pack)
 if(other){
  if(other.price!==next.price)throw Error('السطر الآخر له سعر مخصص. عدّل الكمية فيه مباشرة.')
  other.qty+=next.qty
  cart().splice(i,1)
 }else cart()[i]=next
}
const byBarcode=(code,list=m.products)=>list.filter(p=>p.code===code||p.packCode===code)
function clearScan(){
 query=''
 const input=$('#query')
 input.value=''
 if(isPos())hideItems()
 else $('#results').innerHTML=stockTable()
}
function receiveBarcode(raw,fromSearch=false){
 const code=raw.trim()
 if(!code||locked()||!scanView()||!has(view))return
 const matches=byBarcode(code)
 if(showingDeleted()){
   query=code
   $('#query').value=code
   $('#results').innerHTML=stockTable()
   return
 }
 const archived=m.goods.get(m.codes.get(code))
 if(archived?.archived){
   clearScan()
   if(view==='stock'&&canDeleteProduct())return productStatusDialog(archived,false)
   throw Error('الباركود يخص صنفًا محذوفًا. استرجع الصنف من المخزون أولًا')
 }
 if(matches.length>1)throw Error('الباركود مكرر بعد المزامنة. راجع الأصناف في المخزون.')
 let p=matches[0]
 if(!p&&fromSearch&&(!/\d/.test(code)||/[a-z\u0621-\u064a]/i.test(code))){
   const names=goods().filter(p=>p.name.toLowerCase().includes(code.toLowerCase()))
   if(names.length){
     if(names.length===1&&isPos())p=names[0]
     else return
   }
 }
 if(!p){
   if(fromSearch&&/[\u0621-\u064a]/.test(code))throw Error('لم يتم العثور على صنف مطابق')
   if(code.length>100)throw Error('الباركود أطول من ١٠٠ حرف')
   if(view!=='stock'){
    clearScan()
    throw Error(has('product')?'الباركود غير مسجّل. أضف الصنف من المخزون أولًا.':'الباركود غير مسجّل. اطلب من المسؤول إضافة الصنف.')
   }
   if(!has('product'))throw Error('الباركود غير مسجّل. اطلب من المسؤول إضافة الصنف.')
   clearScan()
   editProduct('',false,code)
   return
 }
 if(isPos()){
   const pack=matches.length&&p.packCode?p.packCode===code:cartonMode[view]
   chooseItem(p,pack,true)
   clearScan()
 }else{
   filter=''
   query=code
   $('#filter').value=''
   $('#query').value=query
   $('#results').innerHTML=stockTable()
   toast('تم العثور على '+p.name)
 }
}
async function openScanner(fieldName){
 if($('#scanner'))return
 const field=fieldName&&modal.querySelector('[data-form="product"]')?.elements[fieldName]
 const code=await scanBarcode()
 if(!code||locked())return
 if(fieldName){
   if(!modal.open||!field?.isConnected||!has('product'))return
   field.value=code
   field.dispatchEvent(new Event('input',{bubbles:true}))
   field.select()
 }else if(!modal.open)receiveBarcode(code)
}
function barcodeField(title,name,value){
 return `<div class="barcodeField"><label for="field-${name}">${title}</label><div class="scanEntry">
 <input id="field-${name}" name="${name}" dir="ltr" maxlength="100" autocomplete="off" value="${esc(value)}">
 ${ib('scan','scan-barcode','مسح '+title,name)}</div></div>`
}
function editProduct(id,focusPack=false,scanned=''){
 if(!id&&view!=='stock')throw Error('إضافة الأصناف متاحة من المخزون فقط')
 const p=m.goods.get(id)||{code:scanned}
 if(p.archived)throw Error('استرجع الصنف قبل التعديل')
 const unitNote=id&&!hasUnitName(p.unit)?`<p class="scanNote">الوحدة القديمة «${esc(p.unit)}» رقم. تظهر مؤقتًا كقطعة. راجع اسم الوحدة قبل الحفظ، فالكمية لن تتغيّر.</p>`:''
 dialog(id?'تعديل الصنف':'إضافة صنف',`${unitNote}<input type="hidden" name="id" value="${esc(id)}"><div class="fields">
 ${field('اسم الصنف','name',p.name,'text','required autofocus')+barcodeField(id?'الباركود الأساسي':'الباركود','code',p.code)}
 ${!id&&has('storeBook')?`<label>مكان رصيد البداية<select name="location" required>${options(stockPlaces,filter==='shop'?'shop':'warehouse')}</select>
 <small class="hint">اختيار المحل يضيف قيمة الرصيد بسعر القطاعي لحساب المحل. لا تكرّر بضاعة محسوبة في جرد البداية.</small></label>`:''}
 ${field('القسم','category',p.category||'بقالة','text','required list="categories"')}<datalist id="categories">${[...new Set(m.products.map(p=>p.category))].map(c=>`<option>${esc(c)}</option>`).join('')}</datalist>
 ${id?field('وحدة المخزون','unit',unitName(p.unit),'text','readonly'):`<label>وحدة المخزون<select name="unit" required>
 <option value="" disabled selected>اختر قطعة أو كرتونة</option><option>قطعة</option><option>كرتونة</option></select></label>`}</div>
 <div class="productDetails"></div>`,'product')
 const form=modal.querySelector('form')
 if(focusPack&&view==='buy')form.dataset.resumePurchase='yes'
 if(id)form.querySelector('.productDetails').innerHTML=pieceFields(p,true)
 else{
   // Keep separate drafts. Switching units must never reinterpret a quantity
   // or price entered for pieces as a quantity or price of cartons.
   const drafts=new Map()
   form.elements.unit.addEventListener('change',()=>{
     const unit=form.elements.unit.value,carton=unit==='كرتونة'
     const details=form.querySelector('.productDetails')
     if(details.dataset.unit)drafts.set(details.dataset.unit,[...details.childNodes])
     form.querySelector('label[for="field-code"]').textContent=carton?'باركود الكرتونة':'باركود القطعة'
     details.dataset.unit=unit
     if(drafts.has(unit))details.replaceChildren(...drafts.get(unit))
     else details.innerHTML=carton?cartonFields():pieceFields(p,false)
     updatePackPreview()
   })
 }
 updatePackPreview()
 if(focusPack)form.elements.packSize.focus()
}
function pieceFields(p,editing){
 const unit=unitName(p.unit),step=fractional(unit)?'.001':1
 const label=unit==='قطعة'?'قطعة':'وحدة'
 return `<div class="fields">
 ${number('تكلفة ال'+label,'cost',(p.cost||0)/100)+number('سعر القطاعي لل'+label,'price',(p.price||0)/100)}
 ${field('سعر الجملة لل'+label,'wholesale',p.wholesale!=null?p.wholesale/100:'','number','min="0" step=".01" placeholder="اختياري"')}
 ${field('انتهاء صلاحية رصيد البداية','expiry',p.expiry,'date')}
 ${editing?'':number('رصيد أول المدة بالقطع','open',0,step)}${number(unit==='قطعة'?'حد التنبيه بالقطع':'حد التنبيه بالوحدة','min',qty(p.min??5000),step)}</div>
 <fieldset class="packFields"><legend>${icon('boxes',18)} البيع والشراء بالكرتونة</legend>
 <small class="hint">حدّد عدد القطع لتفعيل الكرتونة. تُحسب التكلفة والقطاعي تلقائيًا لو تركتهما فارغين. سجّل كل سعر جملة على حدة.</small>
 <div class="fields">${field('عدد القطع في الكرتونة','packSize',p.packSize,'number','min="2" max="1000000" step="1" placeholder="مثال 12"')}
 ${barcodeField('باركود الكرتونة','packCode',p.packCode)}
 ${field('تكلفة الكرتونة','packCost',p.packCost!=null?p.packCost/100:'','number','min="0" step=".01"')}
 ${field('سعر جملة الكرتونة','packWholesale',p.packWholesale!=null?p.packWholesale/100:'','number','min="0" step=".01" placeholder="اختياري"')}
 ${field('سعر قطاعي الكرتونة','packPrice',p.packPrice!=null?p.packPrice/100:'','number','min="0" step=".01"')}</div></fieldset>`
}
function cartonFields(){
 return `<div class="fields">
 ${field('عدد القطع في الكرتونة','packSize','','number','required min="2" max="1000000" step="1" placeholder="مثال 12"')}
 ${barcodeField('باركود القطعة (اختياري)','packCode','')}
 ${number('تكلفة الكرتونة','packCost','')+number('سعر القطاعي للكرتونة','packPrice','')}
 ${field('سعر الجملة للكرتونة','packWholesale','','number','min="0" step=".01" placeholder="اختياري"')}
 ${field('انتهاء صلاحية رصيد البداية','expiry','','date')}
 ${number('رصيد أول المدة بالكراتين','open',0,1)+number('حد التنبيه بالكراتين','min',0,1)}
 </div><section class="cartonPreview" aria-live="polite"></section>`
}
function cartonValues(d){
 return {packSize:Number(d.packSize),open:Number(d.open)*1000,min:Number(d.min)*1000,
   packCost:d.packCost===''?null:amount(d.packCost),packPrice:d.packPrice===''?null:amount(d.packPrice),
   packWholesale:d.packWholesale===''?null:amount(d.packWholesale)}
}
function updatePackPreview(){
 const form=modal.querySelector('form'),f=form.elements
 if(!f.packSize)return
 const preview=form.querySelector('.cartonPreview')
 if(preview){
   const d=Object.fromEntries(new FormData(form))
   const values=cartonValues(d)
   if(!f.packSize.validity.valid){
     preview.textContent='أدخل عدد القطع في الكرتونة لحساب الرصيد والأسعار بالقطعة.'
     return
   }
   const price=n=>n==null?'—':cash(Math.round(n/values.packSize))
   preview.innerHTML=`<b>حساب القطعة</b><div class="pieceSummary">
     <span>التكلفة<strong>${price(values.packCost)}</strong></span>
     <span>القطاعي<strong>${price(values.packPrice)}</strong></span>
     <span>الجملة<strong>${price(values.packWholesale)}</strong></span>
   </div><small>رصيد البداية ${f.open.validity.valid?quantityLabel(values.open*values.packSize,'قطعة'):'—'} · حد التنبيه ${f.min.validity.valid?quantityLabel(values.min*values.packSize,'قطعة'):'—'}</small>`
   return
 }
 const size=Number(f.packSize.value)
 for(const [name,unit] of [['packPrice','price'],['packCost','cost']]){
  f[name].placeholder=size>=2?'تلقائي '+money(amount(f[unit].value)*size):'تلقائي'
 }
}
function productEvent(d){
 if(!d.id&&view!=='stock')throw Error('إضافة الأصناف متاحة من المخزون فقط')
 const current=m.goods.get(d.id)
 if(d.id&&!current)throw Error('الصنف غير متاح')
 if(!current&&!['قطعة','كرتونة'].includes(d.unit))throw Error('اختر وحدة المخزون')
 const basic={key:d.id||uid(),name:d.name.trim(),category:d.category.trim(),expiry:d.expiry,
  ...(!current&&d.location==='shop'?{location:'shop',businessDay:daysAgo(0)}:{})}
 if(!current&&d.unit==='كرتونة'){
   const values=cartonValues(d)
   const code=d.packCode.trim(),packCode=d.code.trim()
   if(code&&code===packCode)throw Error('باركود الكرتونة يجب أن يختلف عن باركود القطعة')
   return stamp('product',{...basic,code,packCode,...values,...cartonEntry(values)})
 }
 const unit=current?unitName(current.unit):'قطعة'
 return stamp('product',{...basic,...packDetails(d),code:d.code.trim(),unit,price:amount(d.price),cost:amount(d.cost),
   wholesale:d.wholesale===''?null:amount(d.wholesale),min:Math.round(d.min*1000),open:Math.round((d.open||0)*1000)})
}
function packDetails(d){
 if(!d.packSize){
  if(d.packWholesale||d.packPrice||d.packCost||d.packCode.trim())throw Error('حدّد عدد القطع في الكرتونة أو امسح بياناتها')
  return {}
 }
 if(d.unit.trim()==='كرتونة')throw Error('اختر القطعة كوحدة للمخزون وسجّل الرصيد بالقطع')
 if(d.code.trim()&&d.code.trim()===d.packCode.trim())throw Error('باركود الكرتونة يجب أن يختلف عن باركود القطعة')
 return {packSize:Number(d.packSize),packWholesale:d.packWholesale===''?null:amount(d.packWholesale),packCode:d.packCode.trim(),packPrice:d.packPrice===''?null:amount(d.packPrice),packCost:d.packCost===''?null:amount(d.packCost)}
}
function paymentFields(sum){
 if(oldBill())return `<div class="notice">تاريخ الفاتورة ${esc(oldBill().date)} · المدفوع وقتها ${cash(amount(oldBill().paid))} · المتبقي ${oldBalance()}<br>سيتم ${isSale()?'خصم الكميات من':'إضافة الكميات إلى'} المخزون الحالي دون التأثير على الوردية المفتوحة.</div>`
 if(tender()==='card')return isSale()?'<p class="notice">تأكّد من نجاح الدفع على ماكينة البطاقة قبل الحفظ. البرنامج يسجّل المبلغ فقط ولا يضيفه لدرج النقدية.</p>':'<p class="notice">تأكّد من دفع المبلغ للمورد بالبطاقة قبل الحفظ. يُسجّل خارج درج النقدية.</p>'
 if(tender()==='credit')return `<div class="notice creditPreview">آجل بالكامل على حساب ${isSale()?'العميل':'المورد'} <strong id="creditDue">${cash(sum)}</strong></div>`
 if(tender()==='partial')return field(isSale()?'المدفوع نقدًا الآن':'المدفوع للمورد نقدًا الآن','paid',desks[view].active.partial?.party===parties[view]&&desks[view].active.partial.sum===sum?desks[view].active.partial.value:'','number',`min=".01" max="${(sum-1)/100}" step=".01" required autofocus`)+
  `<p class="hint">أدخل الجزء النقدي. يُسجّل الباقي آجلًا على حساب ${isSale()?'العميل':'المورد'}.</p>
   <div class="notice creditPreview" aria-live="polite">${isSale()?'المتبقي على العميل':'المتبقي للمورد'} من الفاتورة <strong id="creditDue">${cash(sum)}</strong></div>`
 return '<p>دفع نقدي بالكامل</p>'
}
function previewCredit(input){
 const sum=total(cart())-invoiceDiscount()
 const paid=amount(input.value)
 const error=input.value===''||!input.validity.valid||paid<=0?'أدخل مبلغًا أكبر من صفر وأقل من الإجمالي':''
 $('#creditDue').innerHTML=paid>=sum?'للدفع بالكامل اختر نقدي':error||cash(sum-paid)
}
function priceOptions(){
 if(oldBill())return ''
 if(!isSale())return cart().some(l=>l.price!==unitPrice(m.goods.get(l.key),!!l.packSize,false))||invoiceDiscount()?
  '<div class="notice">عند الحفظ تتحدّث تكلفة الأصناف في المخزن بصافي الشراء بعد الخصم. أسعار البيع تظل كما هي.</div>':''
 if(!has('price'))return ''
 const options=cart().map((l,i)=>{
  const p=m.goods.get(l.key),before=unitPrice(p,!!l.packSize,true,l.wholesale)
  if(before===l.price||l.packSize&&l.packSize!==p.packSize)return ''
  return `<label class="rightOption"><input type="checkbox" name="savePrice${i}" data-revision="${esc(p.id)}">
   <span>${esc(l.name)} · ${esc(l.unit)} · ${l.wholesale?'جملة':'قطاعي'}
   <br>من ${before==null?'غير محدد':cash(before)} إلى ${cash(l.price)}</span></label>`
 }).join('')
 return options?`<div class="stack"><strong>تثبيت سعر البيع في المخزن</strong>
 <small>حدّد الأصناف لتثبيت سعرها قبل خصم الفاتورة. باقي التغييرات لهذه الفاتورة فقط.</small>${options}</div>`:''
}
function checkout(print=false){
 saveDesk()
 assertAvailable(cart())
 const problem=invoiceProblem()
 if(problem)throw Error(problem)
 const n=total(cart())-invoiceDiscount()
 if(!admin()&&isSale()&&!ownShift())return openTill()
 if(!oldBill()&&currentShift()&&!ownShift())throw Error('أغلق وردية الموظف السابق من شاشة الورديات')
 dialog((oldBill()?'فاتورة قديمة · ':'')+(isSale()?'تأكيد البيع · ':'تأكيد الشراء · ')+esc(tenders[tender()]),`<h3>${personName({party:parties[view],type:view,card:tender()==='card'})}</h3>
 ${isSale()?cart().map(l=>saleWarning(m.goods.get(l.key),l,true)?`<p>${esc(l.name)} · ${saleWarning(m.goods.get(l.key),l,true)}</p>`:'').join(''):''}
  ${cart().some(l=>l.packSize)?table(['الصنف','الكمية','الإجمالي'],cart().map(l=>[esc(l.name),invoiceQty(l),cash(lineTotal(l.price,l.qty))])):''}
 ${invoiceDiscount()?`<p>إجمالي الأصناف ${cash(total(cart()))} · ${discountTitle(desks[view].active.discountRate)} ${cash(invoiceDiscount())}</p>`:''}
 <div class="total">الإجمالي <b>${cash(n)}</b></div>
 ${priceOptions()}${costWarning()}${paymentFields(n)}`,'invoice',print?'تأكيد وحفظ وطباعة':'تأكيد وحفظ')
 const paid=modal.querySelector('[name=paid]')
 if(paid?.value)previewCredit(paid)
 if(print)modal.querySelector('form').dataset.print='yes'
}
function invoiceQty(l){
 if(l.packSize&&l.qty%1000)return '<bdi dir="ltr">'+cartonText(l.qty)+'</bdi> كرتونة'
 return quantityLabel(l.qty,l.packSize?'كرتونة':l.unit)
}
function invoiceItems(lines){
 const cartons=lines.some(l=>l.packSize),units=lines.filter(l=>!l.packSize)
 const priceTitle=units.every(l=>unitName(l.unit)==='قطعة')?'سعر القطعة':'سعر الوحدة'
 const amountCell=(n,label)=>n==null?'<td class="unused">—</td>':`<td data-label="${label}"><bdi>${money(n)}</bdi></td>`
 const rows=lines.map(l=>`<tr>
   <td>${stockName(m.goods.get(l.key),l.name,true)}</td>
   <td data-label="الكمية">${invoiceQty(l)}</td>
   ${cartons?amountCell(l.packSize?l.price:null,'سعر الكرتونة'):''}
   ${units.length?amountCell(l.packSize?null:l.price,priceTitle):''}
   ${amountCell(l.value??lineTotal(l.price,l.qty),'الإجمالي')}
 </tr>`)
 return `<table class="invoiceItems"><thead><tr>
   <th scope="col">الصنف</th><th scope="col">الكمية</th>
   ${cartons?'<th scope="col">سعر الكرتونة</th>':''}
   ${units.length?`<th scope="col">${priceTitle}</th>`:''}
   <th scope="col">الإجمالي</th>
 </tr></thead><tbody>${rows.join('')}</tbody></table>`
}
function invoiceBody(r,title){
 const sale=(r.kind||r.type)==='sale',refund=r.type==='refund'
 const status=r.voided?'ملغاة':r.returned?.some(n=>n)?(canReturn(r)?'مرتجع جزئي':'مرتجع بالكامل'):''
 return `<article class="receipt invoice">
   <header class="invoiceHead">
     <strong>${m.shop.appearance?.logo?shopMark(m.shop):icon('store',26)} ${esc(m.shop.name)}</strong>
     <h2>${title}</h2>
   </header>
   <div class="invoiceMeta">
     <div>رقم ${r.correction?'الحركة':refund?'المرتجع':'الفاتورة'} <bdi>${esc(short(r.id))}</bdi></div>
     <div>التاريخ <bdi>${r.date}</bdi> <bdi>${r.recordedAt?'فاتورة قديمة':time(r.time)}</bdi></div>
     <div>${sale?'العميل':'المورد'} <bdi>${personName(r)}</bdi></div>
     <div>الموظف <bdi>${esc(r.operator)}</bdi></div>
     ${!refund?`<div>طريقة الدفع <bdi>${paymentLabel(r)}</bdi></div>`:''}
   </div>
   ${refund||r.correction?`<div class="invoiceReturn">الفاتورة الأصلية ${btn('receipt',esc(short(r.original)),'','link',r.original)} · ${esc(r.reason)}</div>`:''}
   ${refund&&!r.correction&&m.invoices.get(r.original)?.discount?'<div class="invoiceReturn">إجمالي كل صنف بعد نصيبه من خصم الفاتورة الأصلية</div>':''}
   ${r.amountOnly?'':invoiceItems(r.lines)}
   ${r.amountOnly&&r.note?`<div class="invoiceNote">ملاحظات · ${esc(r.note)}</div>`:''}
   <footer class="invoiceSummary">
     ${r.discount||r.discountRate?`<div><span>إجمالي الأصناف</span><strong>${cash(r.sum+r.discount)}</strong></div><div><span>${discountTitle(r.discountRate)}</span><strong>${cash(r.discount)}</strong></div>`:''}
     <div><span>${r.card?(refund?(sale?'المردود للبطاقة':'المسترد للبطاقة'):'المدفوع بالبطاقة'):refund?(sale?'المردود نقدًا':'المسترد نقدًا'):'المدفوع'}</span><strong>${cash(r.paid)}</strong></div>
     <div><span>${refund?'تسوية الدين':'المتبقي وقت الإصدار'}</span><strong>${cash(r.sum-r.paid)}</strong></div>
     <div class="invoiceTotal"><span>${r.correction==='cancel'?'قيمة الإلغاء':refund?'إجمالي المرتجع':'إجمالي الفاتورة'}</span><strong>${cash(r.sum)}</strong></div>
     ${status?`<div>${status}</div>`:''}
   </footer>
 </article>`
}
const exportButtons=(id='')=>btn('pdf','تحميل PDF','','btn ghost',id)+btn('whatsapp','واتساب','','btn whats',id)+btn('sharePdf','مشاركة PDF','','btn ghost',id)
const dueText=n=>n<0?'مقدم '+money(-n):money(n)
function statementDoc(p){
 const {from,to}=historyView
 if(from&&to&&from>to)throw Error('راجع فترة الكشف')
 const statement=partyStatement(m.journal,p,from,to)
 const supplier=p.kind==='supplier'
 return {title:ledgerTitle(p),meta:ledgerPeriod(from,to),headers:ledgerColumns,widths:[19,27,18,18,18],
  rows:statement.entries.reverse().map(entry=>ledgerDetails(entry,supplier)),ledgerTotal:ledgerTotals(statement,supplier)}
}
function exportDoc(id){
 if(!locked()&&admin()&&/^daily-\d{4}-\d{2}-\d{2}$/.test(id))return managerDoc(id.slice(6))
 if(locked())throw Error('سجّل الدخول أولًا')
 if(!id&&historyParty())return statementDoc(historyParty())
 if(id==='low'&&has('stock'))return shortageDoc()
 const supply=has('storeBook')&&m.storeBook.find(r=>r.id===id&&r.items)
 const r=supply||m.invoices.get(id)||m.journal.find(r=>r.id===id)
 if(!supply&&(!mayRead(r)||!r.lines))throw Error('الفاتورة غير متاحة')
 const p=m.people.get(r.party),refund=r.type==='refund'
 const title=supply?'توريد للمحل'+(r.cancelled?' · ملغاة':''):r.correction||r.voided||refund?labelOf(r):r.type==='sale'?'فاتورة بيع':'فاتورة شراء'
 const meta=[r.businessDay||r.date,r.recordedAt?'فاتورة قديمة':time(r.time),p?.name,r.operator,supply?r.note:paymentLabel(r),r.original?'أصل '+short(r.original):''].filter(Boolean).join(' · ')
 const rows=(supply?r.items:r.lines).map(l=>[l.name,quantityText(l.packSize&&l.qty%1000?cartonText(l.qty):qty(l.qty),l.packSize?'كرتونة':l.unit),money(l.price),money(l.value??lineTotal(l.price,l.qty))])
 const totals=supply?[[r.cancelled?'قيمة الفاتورة الملغاة':'إجمالي التوريد',money(r.cancelled?total(r.items):r.amount)]]:
  [...(r.discount?[['قبل الخصم',money(r.sum+r.discount)],['الخصم',money(r.discount)]]:[]),[refund?'المردود':'المدفوع',money(r.paid)],[refund?'تسوية الدين':'المتبقي',money(r.sum-r.paid)],[r.correction==='cancel'?'قيمة الإلغاء':refund?'إجمالي المرتجع':'إجمالي الفاتورة',money(r.sum)]]
 if(r.amountOnly)return {title:title+' '+short(id),meta,headers:['البيان','المبلغ'],widths:[65,35],rows:[[labelOf(r),money(r.sum)]],note:r.note,totals}
 return {title:title+' '+short(r.invoiceId||id),meta,headers:['الصنف','الكمية','سعر الوحدة','الإجمالي'],widths:[40,20,20,20],rows,totals}
}
async function exportAction(a,id){
 const doc={...exportDoc(id),shop:m.shop.name,logo:document.querySelector(".brand img.customLogo")}
 const file=documentPdf(doc)
 if(a==='whatsapp'){
  saveFile(file)
  toast('اختر المحادثة في واتساب وأرفق ملف PDF من التنزيلات. لو واتساب ما فتحش، افتحه يدويًا')
  window.open('https://wa.me/?text=PDF','_blank','noopener,noreferrer')
  return
 }
 if(a==='sharePdf'){
  const data={files:[file]}
  try{
   if(navigator.share&&navigator.canShare?.(data)){
    await navigator.share(data)
    return
   }
  }catch(err){if(err.name==='AbortError')return}
 }
 saveFile(file)
 if(a==='sharePdf')toast('تعذّرت المشاركة المباشرة. شارك ملف PDF من التنزيلات')
}
function shortages(){
 return m.low.map(p=>{
  const target=Math.max(1000,p.min*2)
  return {p,n:Math.ceil((target-p.stock)/1000)*1000}
 })
}
function shortageDoc(){
 const rows=shortages().map(({p,n})=>[p.name,p.code||'—',quantityText(qty(p.stock),p.unit),quantityText(qty(p.min),p.unit),quantityText(qty(n),p.unit)])
 return {title:'مشتريات مقترحة',meta:daysAgo(0),headers:['الصنف','الباركود','الرصيد','حد التنبيه','المطلوب'],widths:[29,20,16,16,19],rows,totals:[['عدد الأصناف',rows.length]]}
}
function showShortages(){
 const doc=shortageDoc()
 dialog(doc.title,`<div id="shortages"><p>عند وصول الرصيد لحد التنبيه أو أقل، نقترح شراء ما يرفع الرصيد لضعف الحد، وبحد أدنى وحدة واحدة عند النفاد. راجع الكميات قبل الطلب.</p>
 ${table(doc.headers,doc.rows.map(row=>row.map(esc)))}
 <div class="actions">${doc.rows.length?exportButtons('low'):''}${btn('close','إغلاق','','btn ghost')}</div></div>`)
}
async function printCurrent(){
 const logo=modal.open&&modal.querySelector('.receipt .customLogo')
 if(logo){
  await logo.decode().catch(()=>{})
  if(!logo.isConnected||!modal.open)return
 }
 window.print()
}
function receipt(id){
 const r=m.invoices.get(id)||m.journal.find(r=>r.id===id)
 if(!mayRead(r))throw Error('الحركة غير متاحة')
 const title=r.correction||r.voided?labelOf(r):r.type==='sale'?'فاتورة':r.type==='buy'?'فاتورة شراء':r.original?labelOf(r):labelOf(r)+' #'+esc(short(id))
 const body=r.lines?invoiceBody(r,title):`<div class="receipt"><h2>${esc(m.shop.name)}</h2><p>${r.date} · ${time(r.time)} · ${personName(r)} · ${esc(r.operator)}</p>
 ${r.type==='waste'?`<p>${esc(r.kind)} · ${quantityLabel(r.qty,r.unit)} · ${esc(r.expiry||'بدون تاريخ')} · ${esc(r.reason)}</p>`:''}
  ${r.type==='count'?`<p>الرصيد السابق ${qty(r.before)} · الفعلي ${qty(r.after)}</p>`:`<div class="total">الإجمالي <b>${cash(r.sum)}</b></div>`}</div>`
 dialog(title,body+`<div class="actions docActions">${admin()&&r.returned?btn('trashChange',r.voided?'استعادة':'نقل للسلة',r.voided?'rotate-ccw':'trash-2','btn ghost danger',r.id):''}${r.lines?exportButtons(id):''}${mayReturn(r)&&canReturn(r)?btn('refund','إرجاع أصناف','rotate-ccw','btn ghost',r.id):''}${btn('print','طباعة','printer','btn primary')+btn('close','إغلاق','','btn ghost')}</div>`)
 modal.scrollTop=0
}
// A dialog is in the browser's top layer. Print from normal document flow
// so a long invoice can continue on later pages with repeated table headers.
let printCopy,previousTitle
window.addEventListener('beforeprint',()=>{
 if(!modal.open&&!locked()&&historyParty()){printingReport=true;main.innerHTML=historyPage(historyParty());return}
 if(view==='reports'&&!modal.open&&!locked()){printingReport=true;main.innerHTML=reports();return}
 const invoice=$('#modal[open] .invoice')
 if(!invoice||printCopy)return
 previousTitle=document.title
 document.title=invoice.querySelector('h2').textContent
 printCopy=invoice.cloneNode(true)
 printCopy.id='invoicePrint'
 document.body.append(printCopy)
})
window.addEventListener('afterprint',()=>{
 if(printingReport){printingReport=false;render();return}
 if(!printCopy)return
 printCopy.remove()
 printCopy=null
 document.title=previousTitle
})
async function generateRecovery(){
 if(operator()?.role!=='manager')throw Error('للأدمن الرئيسي فقط')
 if(m.recovery&&!confirm('سيُلغى الرمز القديم، هل تريد المتابعة؟'))return
 const code=uid()
 const auth=await credentials(code)
 await db.add(stamp('recovery',{auth}),session)
 render()
 dialog('احفظ الرمز في مكان آمن',`<p>يظهر مرة واحدة. أي شخص يحصل عليه يمكنه تغيير كلمة مرور الأدمن الرئيسي.</p><code dir="ltr" class="recoveryCode">${esc(code)}</code><div class="actions">${btn('copyRecovery','نسخ الرمز','','btn primary')+btn('close','حفظت الرمز','','btn ghost')}</div>`)
 modal.addEventListener('close',()=>modal.querySelector('.recoveryCode')?.remove(),{once:true})
 db.sync(refresh)
}
async function showDevices(sync=true){
 if(sync)await db.sync(refresh)
 if(!admin()||locked())return
 const activity=latestActivity('device')
 const rows=db.devices.map(d=>{
  const self=d.id===db.state.device,blocked=m.blocked.has(d.id)
  return `<div class="savedDraft"><div><strong>${esc(d.name)} ${self?pill('هذا الجهاز'):blocked?pill('مفصول','red'):''}</strong>
  <small>${esc(short(d.id))} · آخر اتصال ${day(d.seen)} ${time(d.seen)}</small><small class="activityNote">آخر نشاط · ${activityText(activity.get(d.id),'device')}</small></div>
  ${self||!isAdmin(operator())?'':btn(blocked?'allow':'block',blocked?'السماح مجددًا':'فصل الجهاز','','btn ghost',d.id)}</div>`
 })
 dialog('الأجهزة المرتبطة',`<p>يُطبّق الفصل عند المزامنة ولا يمسح البيانات المحلية. الجهاز غير المتصل يمكنه مواصلة العمل حتى يعود الاتصال.</p>
 ${!m.staff.size?'<p class="hint">فعّل حساب الأدمن من الموظفين لتتمكن من فصل الأجهزة.</p>':''}
 ${db.error?`<p class="error">${esc(db.error)}</p>`:''}
 ${db.pending()?'<p class="notice alert">توجد حركات لم تصل للخادم بعد.</p>':''}
 ${rows.join('')||empty('اتصل بالخادم لعرض الأجهزة')}`)
}
function showAudit(){
 dialog('سجل تعديلات الموظفين والأسعار',`<input id="auditQuery" autofocus placeholder="ابحث بالاسم أو الجهاز أو التاريخ أو نوع التعديل"><div class="auditTrail"></div>`)
 auditResults('')
}
function auditResults(query,limit=100){
 const labels={phone:'الهاتف',owner:'المدير',name:'الاسم',active:'حالة الحساب',role:'الدور',permissions:'الصلاحيات',password:'كلمة المرور',recovery:'الاسترجاع',device:'الربط',resolve:'مراجعة',close:'إغلاق وردية',code:'الباركود',packCode:'باركود الكرتونة',packSize:'عدد القطع',packPrice:'قطاعي الكرتونة',packWholesale:'جملة الكرتونة',packCost:'تكلفة الكرتونة',price:'سعر القطاعي',wholesale:'سعر الجملة',unit:'وحدة المخزون',category:'القسم',cost:'تكلفة الوحدة',stock:'تسوية المخزون',waste:'التالف والهالك',override:'سعر البيع بالفاتورة',min:'حد التنبيه',expiry:'تاريخ انتهاء رصيد البداية'}
 Object.assign(labels,{businessDay:'تاريخ المحل',amount:'القيمة',qty:'الكمية',note:'الملاحظات'})
 labels.productStatus='حالة الصنف'
 labels.discount='خصم الفاتورة'
 labels.invoiceTrash='حالة الفاتورة'
 labels.primary='اللون الأساسي'
 labels.sidebar='لون القائمة'
 labels.logo='شعار المتجر'
 const display=(k,v)=>{
   if(v==null||v==='')return '—'
   if(k==='qty')return String(qty(v))
   if(k==='permissions')return v.map(x=>rules.find(r=>r[0]===x)?.[1]||x).join('، ')
   if(k==='role')return ({manager:'الأدمن الرئيسي',admin:'أدمن',cashier:'كاشير',employee:'موظف'})[v]||v
   if(k==='active')return v?'نشط':'متوقف'
   if(['amount','price','packPrice','wholesale','packWholesale','cost','packCost','override','discount'].includes(k))return money(v)+' ج.م'
   return String(v)
 }
 const rows=[]
 for(let i=m.audit.length-1;i>=0;i--){
   const a=m.audit[i]
   const title=a.subject+' · '+a.operator
   const meta=day(a.time)+' · '+time(a.time)+' · '+short(a.device||'محلي')+' · '+short(a.id)
   const lines=a.changes.map(([k,x,y])=>[labels[k]||k,display(k,x),display(k,y)])
   if(![title,meta,...lines.flat()].join(' ').toLowerCase().includes(query.trim().toLowerCase()))continue
   if(rows.length===limit){rows.push(btn('moreAudit','عرض المزيد','','btn ghost',limit+100));break}
   rows.push(`<article><strong>${esc(title)}</strong><br><small>${esc(meta)}</small>${lines.map(([label,old,next])=>`<p>${esc(label)} · <bdi>${esc(old)}</bdi> ← <bdi>${esc(next)}</bdi></p>`).join('')}</article>`)
 }
 $('.auditTrail').innerHTML=rows.join('')||empty('لا توجد تعديلات مطابقة')
}
function administration(){
 const recovery=operator()?.role==='manager'
 return panel('سجل التعديلات',icon('clipboard-check'),`<div class="pad stack"><p>تابع تعديل بيانات الموظفين والصلاحيات والأسعار والتكلفة، مع القيم السابقة والجديدة.</p>${btn('audit','عرض سجل التعديلات','eye','btn ghost')}</div>`)
 +(!recovery?'':panel('استرجاع حساب الأدمن',icon('badge-check'),`<div class="pad stack"><p>${m.recovery?'رمز الاسترجاع مفعّل. إصدار رمز جديد يلغي القديم.':'أنشئ رمزًا الآن واحتفظ به خارج الجهاز لاستخدامه إذا نسيت كلمة المرور.'}</p>${btn('generateCode',m.recovery?'إصدار رمز بديل':'إنشاء رمز استرجاع','','btn ghost')}</div>`))
}
function settings(){
 const config=db.state.config
 return heading('إعدادات المتجر','بيانات المتجر والربط بين الأجهزة')+
 appearanceCard(m.shop,btn('appearance','تخصيص المظهر','pencil','btn primary'))+
 `<div class="settings">${panel('الموظفون والصلاحيات',icon('users'),`<div class="pad stack"><p>${m.staff.size?'إدارة الفريق وصلاحيات كل حساب.':'فعّل حساب الأدمن لحماية الدخول وإنشاء حسابات للموظفين.'}</p>${btn('go',m.staff.size?'إدارة الموظفين':'تفعيل حساب الأدمن','badge-check','btn ghost','team')}</div>`)}${panel('بيانات المتجر','',`<form data-form="shop" class="pad stack">
 ${field('اسم المتجر','name',m.shop.name,'text','required')+field('اسم المدير','owner',m.shop.owner,'text','required')}
 <button class="btn primary">حفظ البيانات</button></form>`)}
 ${panel('المزامنة بين الأجهزة',icon('cloud'),config?
 `<div class="pad stack"><bdi>${esc(config.url)}</bdi><span id="waiting">حركات في انتظار الإرسال — ${db.pending()}</span><div id="syncNote">${esc(db.error)}</div><small>${esc(config.name||'هذا الجهاز')} · ${esc(short(db.state.device))}</small>${btn('devices','الأجهزة المرتبطة','monitor','btn ghost')}
 ${btn('sync','مزامنة الآن','refresh-cw','btn primary')+btn('unlink','فصل الجهاز','','btn ghost')}</div>`:
 `<form class="stack pad" data-form="link"><p>مفتاح الربط لجهاز الإدارة فقط. الموظفون يفتحون رابط المحل ويسجّلون الدخول بالاسم وكلمة المرور.</p>
 ${field('اسم الجهاز','terminal','كاشير '+short(db.state.device),'text','required')}
 ${field('عنوان الخادم','url',location.origin,'url','required dir="ltr"')+field('مفتاح الربط','key','','password','required dir="ltr" autocomplete="off"')}
 <button class="btn primary">ربط هذا الجهاز</button></form>`)}
 ${panel('النسخ الاحتياطي',icon('database'),`<div class="pad stack"><p>البيانات محفوظة في هذا المتصفح. نزّل نسخة قبل مسح بيانات الموقع أو تغيير الجهاز. الاستعادة لمتجر فارغ فقط.</p>
 <p>نسخة تلقائية عند أول تشغيل يومي أو مع بداية اليوم والبرنامج مفتوح. آخر ٧ أيام استخدام على هذا المتصفح.</p>${db.backupError?`<p class="error">${esc(db.backupError)}</p>`:''}${btn('copies','النسخ اليومية','database','btn ghost')}
 ${btn('backup','تنزيل نسخة احتياطية','download','btn ghost')}${reviewCount()?btn('conflicts','سجل تعارضات المزامنة','triangle-alert','btn ghost'):''}${!db.state.events.length&&!config?'<label>استعادة نسخة<input type="file" accept=".json" id="restore"></label>':''}</div>`)}${administration()}</div>`
}
function help(){
 return heading('المساعدة','دليل سريع لاستخدام البرنامج')+`<div class="card pad guide">
 <h2>بدء العمل</h2><p>من الإعدادات، سجّل اسم المتجر وفعّل حساب الأدمن من قسم الموظفين. لو عندك متجر على الخادم، اربط الجهاز قبل إدخال أي أصناف أو فواتير.</p>
 <h2>ورديات الخزنة</h2><p>ابدأ بعهدة الدرج. كل حركة نقدية على الجهاز أثناء الوردية تدخل في الرصيد المتوقع. عند الإغلاق أدخل المبلغ الفعلي وسجّل سبب أي فرق.</p>
 <h2>الموظفون والمرتجعات</h2><p>من الموظفين، فعّل حساب الأدمن ثم أنشئ حسابًا لكل موظف وحدد صلاحياته. يمكن لمن يملك صلاحية المرتجعات فتح الفواتير وإرجاع الكمية المتبقية. يخصم البرنامج المرتجع من الدين المتبقي على الفاتورة والحساب أولًا.</p>
 <h2>الدخول من جهاز جديد</h2><p>افتح رابط المحل على جهاز موثوق وأدخل اسم الموظف وكلمة المرور. يتطلب أول دخول اتصالًا بالخادم. بعد ذلك يستطيع آخر حساب دخل على الجهاز العمل دون إنترنت. أكمل المزامنة قبل تبديل الحساب.</p>
 <h2>حذف الأصناف واسترجاعها</h2><p>من المخزون يقدر الأدمن يحذف صنف رصيده صفر. الفواتير القديمة تفضل محفوظة. لاسترجاع الصنف بنفس الباركود والأسعار، افتح «المحذوفات» في المخزون واختر «استرجاع» قبل تسجيل أي مرتجع له.</p>
 <h2>تعليق الفاتورة والأسعار</h2><p>اختر قطاعي أو جملة قبل إضافة الأصناف. لكل وحدة سعر جملة مستقل في بيانات الصنف. عند تغيير نوع السعر يطلب البرنامج تأكيد إعادة التسعير. اضغط تعليق ثم المعلّقة لاستكمال الفاتورة بنفس الحساب على نفس الجهاز. تُحفظ المسودات محليًا ولا تحجز مخزونًا.</p>
 <h2>الصلاحية والتالف</h2><p>أدخل تاريخ انتهاء الرصيد الافتتاحي في بيانات الصنف، ثم تاريخ الدفعة في كل فاتورة شراء. سجّل دفعات الصنف بالوحدة نفسها وتواريخ مختلفة في فواتير منفصلة. يظهر التنبيه قبل ٣٠ يومًا وعند الانتهاء. لتسجيل خسارة من المخزون، اختر تالف / هالك بجوار الصنف وحدّد الدفعة والسبب.</p>
 <h2>الكراتين والقطع</h2><p>عند إضافة صنف اختَر قطعة أو كرتونة. للكرتونة أدخل عدد القطع فيها والأسعار والرصيد وحد التنبيه بالكراتين. راجع حساب القطعة قبل الحفظ. عند التعديل يمكنك تعديل أسعار القطعة والكرتونة بشكل مستقل. في المشتريات حدّد عدد القطع أو عدد الكراتين لكل إضافة، حتى عند مسح الباركود. في المبيعات يضيف المسح الصنف بالوحدة المختارة، ولو عنده باركودان يضيف كل باركود الوحدة الخاصة به.</p>
 <h2>الأصناف والبيع</h2><p>أضف الأصناف ورصيد البداية في المخزون. اضغط «مسح باركود» لاستخدام الكاميرا، أو استخدم قارئ الباركود المضبوط على Enter. الصنف المسجّل يدخل الفاتورة تلقائيًا. الباركود الجديد يفتح إضافة صنف من المخزون فقط لو عندك الصلاحية. تقدر تمسح باركود القطعة والكرتونة من الزر بجوار كل حقل. عدّل الكمية أو سعر الوحدة داخل الفاتورة.</p>
 <h2>بيع كسور الكرتونة</h2><p>اختَر بالكرتونة ثم اكتب في الكمية ¼ أو ½ أو ¾ أو 1/2 أو 1.5. تُحسب القيمة من سعر الكرتونة ويجب أن يعادل الكسر عدد قطع صحيحًا.</p>
 <h2>الدفع والخصم</h2><p>«نقدي» يسجّل المبلغ في الدرج. «بطاقة» يسجّل التحصيل أو الرد خارج الدرج بعد تنفيذه على الماكينة. اختر «آجل» لتحميل كامل الفاتورة على العميل أو «دفع جزئي» وأدخل الجزء النقدي عند التأكيد. لتحصيل الباقي افتح «العملاء» واضغط «سداد». خصم البيع بالجنيه أو بالنسبة متاح لمن يملك صلاحية تغيير السعر، ويُراعى في المرتجعات.</p>
 <h2>سجل تعاملات العميل</h2><p>من «العملاء» اضغط اسم العميل لمراجعة مشترياته وسداداته ومرتجعاته والرصيد بعد كل حركة. حدّد التواريخ لطباعة كشف الفترة أو اضغط رقم الحركة لعرض تفاصيلها. اختَر اسم العميل عند البيع النقدي أيضًا عشان تظهر الفاتورة في سجله.</p>
 <h2>حسابات الموردين</h2><p>اختر اسم المورد في فاتورة الشراء حتى لو هتدفع بالكامل. اختر نقدي أو بطاقة أو آجل أو دفع جزئي. في الدفع الجزئي أدخل ما دفعته نقدًا عند التأكيد. اختر خصمًا بالجنيه أو بالنسبة لتخفيض تكلفة الشراء والمستحق للمورد. من «الموردون» اضغط اسم المورد لعرض المشتريات والدفعات والمرتجعات والرصيد بعد كل حركة. حدّد الفترة للطباعة أو اختر «سداد للمورد» لدفع جزء من المستحق الحالي أو كله.</p>
 <h2>المحل</h2><p>سجّل قيمة بضاعة المحل بسعر البيع مرة واحدة بعد الجرد. من المخزون اضغط «نقل للمحل» عند الصنف، واختر الوحدة والكمية. تُخصم الكمية من المخزن وتُضاف قيمتها بسعر القطاعي للمحل. سجّل إجمالي مبيعات كل وردية يدويًا مرة واحدة. الحساب مستقل عن فواتير الكاشير والخزنة.</p>
 <h2>المصروفات الثابتة</h2><p>من الحسابات اختَر بندًا مثل الإيجار أو الكهرباء، وأدخل المبلغ أو استخدم آخر قيمة بعد مراجعة تاريخها. اضغط «حفظ المصروف» لتسجيله مرة واحدة. مفيش خصم تلقائي كل شهر. لأي بند تاني اضغط «تسجيل مصروف» واكتب اسمه.</p>
 <h2>المشتريات والحسابات</h2><p>تُحسب تكلفة البيع والتالف من الدفعات حسب تاريخ الصلاحية، مع توزيع تكلفة الكرتونة على القطع. يُعرض آخر سعر شراء في بطاقة الصنف. اضغط على اسم العميل أو المورد لمراجعة الحركات. تُخصم المصروفات من الربح، وسداد الديون يغيّر الرصيد فقط.</p>
 <h2>حماية الحساب</h2><p>بعد تفعيل الأدمن الرئيسي، أنشئ رمز الاسترجاع من الإعدادات واحتفظ به في مكان آمن خارج المتصفح. زر نسيت كلمة مرور الأدمن يظهر بعد تفعيل الرمز.</p>
  <h2>العمل دون إنترنت</h2><p>افتح البرنامج مرة وأنت متصل على كل جهاز. بعد ربط الأجهزة اترك البرنامج مفتوحًا ليزامن الحركات كل ١٥ ثانية. راجع الأرصدة السالبة لو اتباعت نفس الكمية على جهازين، واستخدم الجرد لتصحيحها بعد المزامنة. عند تعديل بيانات الصنف على جهازين تسري آخر نسخة وصلت للخادم.</p>
 ${!admin()?'':btn('go','فتح الإعدادات','settings','btn primary','settings')}</div>`
}
function render(){
 m=db.snapshot()
 applyAppearance(m.shop)
 if(locked())return loginPage()
 document.body.classList.remove('locked')
 if(!allowed(view))view=startView()
  if(isPos())loadDesk(view)
 layout()
 main.innerHTML=(reviewCount()?conflictBanner():'')+({storeBook,shifts,team,returns:returnPage,home,sale:pos,buy:pos,stock,counts:stock,customers:people,suppliers:people,accounts,reports,settings,help})[view]()
}
function refresh(changed){
 if(changed){
   m=db.snapshot()
   applyAppearance(m.shop)
   if(locked()||document.body.classList.contains('locked')){
     if(!db.state.revoked&&$('.login select')&&document.activeElement?.name==='password'){
       const select=$('.login select')
       const accounts=[...m.staff.values()].filter(u=>u.active)
       const previous=select.value
       select.innerHTML=options(accounts.map(u=>[u.key,u.name+' · '+jobName(u)]),previous)
       if(select.value!==previous)document.activeElement.value=''
       return
     }
     if(!db.state.revoked&&db.state.config?.staff&&$('.pairing form')?.contains(document.activeElement))return
     return render()
   }
   const editing=main.contains(document.activeElement)&&document.activeElement.matches('input,select')
   if(!modal.open&&!editing)render()
   else if(isPos()){
     if(!$('#results').hidden)showItems()
     document.querySelectorAll('.billTable .itemName strong').forEach(el=>{
      const line=cart()[+el.parentElement.dataset.id]
      if(line)el.innerHTML=stockName(m.goods.get(line.key),line.name)
     })
     if(!cart().every(availableLine)||$('#basket .line.danger'))$('#basket').innerHTML=basket()
   }
   else if(view==='stock'||view==='counts')$('#results').innerHTML=stockTable()
   else if(historyParty()&&$('#historyResults')){
     if(editing)$('#historyResults').innerHTML=historyResults(historyParty())
     else render()
   }
   else if(view==='customers'||view==='suppliers')$('#results').innerHTML=peopleTable()
 }
 syncStatus()
 if($('#waiting'))$('#waiting').textContent='حركات في انتظار الإرسال — '+db.pending()
 if($('#syncNote'))$('#syncNote').textContent=db.error||({online:'تمت المزامنة',offline:'بانتظار الاتصال',syncing:'جاري المزامنة'})[db.status]||''
}
function go(next,f=''){
 modal.close()
 document.body.classList.remove('open')
 if(!allowed(next))return toast('تحتاج إلى صلاحيات المدير')
 if(next==='storeBook'){bookDay='';bookLimit=40}
 view=next;historyView=null;reportPage=0;query='';filter=f
 render()
 window.scrollTo(0,0)
 if(isPos()&&innerWidth>850)$('#query').focus()
}
function globalResults(str){
 const q=searchText(str)
 const goods=m.products.filter(p=>(p.name+' '+p.code+' '+(p.packCode||'')).toLowerCase().includes(q)).slice(0,6)
 const rows=m.journal.filter(r=>matchesBill(r,q)&&mayRead(r)).slice(0,30)
 return goods.map(p=>btn('edit',stockName(p)+' · '+cash(p.price),'package','lowRow',p.key)).join('')+rows.map(r=>btn('receipt',labelOf(r)+' #'+esc(short(r.id))+' · '+personName(r)+' · '+esc(r.date)+' · '+cash(r.sum),'receipt','lowRow',r.id)).join('')||empty('لا توجد نتائج')
}
function showError(e){
 const msg=e.message==='Failed to fetch'?'تعذّر الاتصال بالخادم. راجع العنوان والشبكة.':e.message
 if(!modal.open&&$('#loginError')){$('#loginError').textContent=msg;return}
 if(modal.open){
  modal.querySelector('.error')?.remove()
  const el=document.createElement('p');el.className='error';el.textContent=msg;modal.append(el)
 }else toast(msg)
}
function mayAct(a,id){
 if(['daily','trash','trashChange'].includes(a))return admin()
 if(['night','pdf','whatsapp','sharePdf'].includes(a))return true
 if(a==='shortages')return has('stock')
 if(a==='supplyReceipt')return has('storeBook')
 if(['supplyEdit','supplyCancel','supplyAdd','supplyRemove'].includes(a))return ['stock','storeBook'].includes(view)&&has('stock')&&has('storeBook')
 if(['moveToStore','supplyOpen','startSupply'].includes(a))return view==='stock'&&has('stock')&&has('storeBook')
 if(['bookEntry','bookFilter','bookMore','debtAdd','debtPay','debtHistory'].includes(a))return view==='storeBook'&&has('storeBook')
 if(a==='reuseExpense')return has('expense')
 if(['historyPage','historyBack','historyReset'].includes(a))return !!historyParty()
 if(a==='payment')return isPos()&&has(view)&&(['cash','card'].includes(id)||canDefer())
 if(a==='scan')return id?has('product'):scanView()&&has(view)
 if(['go','menu','close','print','profile','logout','sync','receipt'].includes(a))return true
 if(['tier','hold','held','resume','discard','appendLine','replace','cancelReplace','newInvoice','mode','add','inc','remove','dec','clear','checkout'].includes(a))return isPos()&&has(view)
 if(['openTill','closeTill','tillReport'].includes(a))return has('shifts')
 if(a==='refund')return mayReturn(m.invoices.get(id))
 if(a==='allBack')return allowed('returns')
 if(a==='party')return has(kind()==='customer'?'customers':'suppliers')
 if(a==='statement'||a==='pay'){
  const customer=m.people.get(id)?.kind==='customer'
  return has(a==='statement'?(customer?'customers':'suppliers'):(customer?'collect':'settle'))
 }
 const key={page:'reports',waste:'waste',expiry:'stock',low:'stock',edit:'product',setupPack:'product',count:'counts',expense:'expense'}[a]
 return !!key&&has(key)
}
async function action(a,id){
 if(locked()&&!['close','forgot'].includes(a))return
 if(!db.state.config?.staff&&a==='forgot'&&m.recovery&&!db.state.revoked){
   return dialog('استرجاع الأدمن الرئيسي',`<div class="stack"><p>أدخل الرمز الذي حفظته مسبقًا. بعد الاستخدام، أنشئ رمزًا جديدًا من الإعدادات.</p>
   ${field('رمز الاسترجاع','code','','password','required dir="ltr" autocomplete="off"')}
   ${field('كلمة المرور الجديدة','password','','password','required minlength="8" autocomplete="new-password"')}
   ${field('تأكيد كلمة المرور','confirm','','password','required minlength="8" autocomplete="new-password"')}</div>`,'recover','تعيين كلمة مرور جديدة')
 }
 if(!admin()&&!mayAct(a,id))throw Error('ليست لديك صلاحية لهذه العملية')
 const p=m.goods.get(id),person=m.people.get(id)
 switch(a){
 case 'staffSignIn':if(freshDevice()&&localHost)return dialog('دخول موظف المحل',employeeFields(true),'employeeLogin','تسجيل الدخول');return
 case 'supplyEdit':return supplyForm(currentSupply(id))
 case 'supplyCancel':return supplyCancel(id)
 case 'supplyOpen':return supplyForm()
 case 'startSupply':return go('storeBook')
 case 'supplyAdd':return supplyAdd(p)
 case 'supplyRemove':{
  Array.from($('#supplyRows').children).find(row=>row.dataset.key===id)?.remove()
  return supplyTotal()
 }
 case 'supplyReceipt':return supplyReceipt(id)
 case 'moveToStore':return bookForm('supply',null,p)
 case 'bookEntry':return bookForm(id)
 case 'debtAdd':case 'debtPay':case 'debtHistory':return debtDialog(a,id)
 case 'bookEdit':{
  const row=m.storeBook.find(r=>r.id===id)
  if(!row)throw Error('تغيرت الحركة. راجع سجل المحل')
  return bookForm(row.kind,row)
 }
 case 'bookFilter':bookDay=id==='today'?daysAgo(0):'';bookLimit=40;render();return
 case 'bookMore':bookLimit+=40;render();return
 case 'page':reportPage=+id;render();return
  case 'go':return go(id)
 case 'logout':resetSession();return render()
 case 'profile':return dialog(esc(operator().name),`<div class="stack">${has('shifts')?btn('go','ورديات الخزنة','banknote','btn ghost','shifts'):''}${!admin()?'':btn('go','الموظفون والصلاحيات','users','btn ghost','team')}${btn('logout','تسجيل الخروج','log-out','btn primary')}</div>`)
 case 'accessInfo':return accessInfo(id)
 case 'staff':return editStaff(id)
 case 'toggle':{
  const user=m.staff.get(id)
  if(!user||!canManage(operator(),user)||user.key===session.actor)throw Error('لا يمكنك إيقاف هذا الحساب')
  if(user.active&&[...m.active.values()].some(s=>s.actor===id))throw Error('أغلق وردية الموظف أولًا')
  return dialog(user.active?'إيقاف الحساب':'تفعيل الحساب',`<input name="id" type="hidden" value="${esc(id)}"><input name="rev" type="hidden" value="${esc(user.id)}"><p>${esc(user.name)} · سيطبق التغيير على الأجهزة الأخرى بعد المزامنة.</p>`,'toggle','تأكيد')
 }
 case 'conflicts':return conflicts()
 case 'ack':{
  if(confirm('تأكيد مراجعة الحركات؟ سيُحفظ سجلها في النسخ الاحتياطية.')){
   for(const key of JSON.parse(modal.dataset.reviewIds))await db.add(stamp('resolve',{key}),session)
   db.sync(refresh)
   modal.close();render()
  }
  return
 }
 case 'openTill':return openTill()
 case 'remoteTill':return closeTill(id)
  case 'closeTill':return closeTill()
 case 'tillReport':return tillReport(id)
 case 'refund':return refundForm(id)
 case 'allBack':
  for(const el of modal.querySelectorAll('[data-index]')){
   if(+el.dataset.factor>1&&+el.dataset.left%(1000*el.dataset.factor)){
    el.closest('.refundLine').querySelector('select').value='1'
    el.dataset.factor='1'
    el.max=qty(el.dataset.left)
   }
   el.value=el.max
  }
  return previewRefund()
 case 'menu':{
  const open=document.body.classList.toggle('open')
  for(const toggle of document.querySelectorAll('[aria-controls=side]'))toggle.setAttribute('aria-expanded',String(open))
  if(open)($('#side .active')||$('#side .nav'))?.focus()
  else $('.hamburger').focus()
  return
 }
 case 'close':return modal.close()
 case 'appearance':return editAppearance(m.shop,modal,dialog,icon)
 case 'pdf':case 'whatsapp':case 'sharePdf':return exportAction(a,id)
 case 'shortages':if(has('stock'))showShortages();return
 case 'night':{
  const night=document.documentElement.toggleAttribute('data-night')
  localStorage.setItem('baqala-night',night?'1':'0')
  $('[data-a=night]').outerHTML=nightButton()
  return
 }
 case 'daily':return showDaily(id||daysAgo(0))
 case 'trash':return trashDialog()
 case 'trashChange':return changeBillDialog(id)
 case 'print':return printCurrent()
 case 'waste':return wasteForm(p)
 case 'expiry':return showExpiry(id)
 case 'low':return go('stock','low')
 case 'search':return dialog('البحث السريع',`<input id="global" autofocus placeholder="الصنف أو العميل أو المورد أو الباركود أو رقم الفاتورة"><div id="matches">${globalResults('')}</div>`)
 case 'scan':return openScanner(id)
 case 'edit':return editProduct(id)
 case 'showDeleted':return go('stock','archived')
 case 'deleteProduct':return productStatusDialog(p,true)
 case 'restoreProduct':return productStatusDialog(p,false)
 case 'count':return dialog('جرد '+esc(p.name),`<input name="id" type="hidden" value="${esc(id)}"><input name="before" type="hidden" value="${p.stock}"><p>الرصيد المسجل ${quantityLabel(p.stock,p.unit)}</p>`+number('الكمية الفعلية','after',Math.max(0,qty(p.stock)),fractional(p.unit)?'.001':1),'count','تسجيل الجرد')
 case 'party':return dialog((id?'تعديل ':'إضافة ')+(kind()==='customer'?'عميل':'مورد'),`<input type="hidden" name="id" value="${esc(id)}"><div class="stack">${field('الاسم','name',person?.name,'text','required autofocus')+field('رقم الهاتف','phone',person?.phone,'tel')}</div>`,'party')
 case 'pay':return dialog((person.kind==='supplier'?'سداد للمورد · ':'سداد · ')+esc(person.name),`<input type="hidden" name="id" value="${esc(id)}"><p>المستحق الحالي ${cash(person.balance)}</p>`+field('قيمة السداد','amount',person.kind==='supplier'?'':person.balance/100,'number',`min=".01" max="${person.balance/100}" step=".01" required`),'pay','تأكيد السداد')
 case 'oldInvoice':return startOldInvoice(person)
 case 'statement':
  if(!['customers','suppliers'].includes(view)||person?.kind!==kind())throw Error('الحساب غير متاح')
  historyView={key:id,from:'',to:'',page:0}
  render();window.scrollTo(0,0);return
 case 'historyBack':historyView=null;render();window.scrollTo(0,0);return
 case 'historyReset':historyView={key:historyView.key,from:'',to:'',page:0};return render()
 case 'historyPage':historyView.page=+id;render();window.scrollTo(0,0);return
 case 'expense':return expenseDialog(id)
 case 'reuseExpense':{
  const input=$('#modal[open] [data-form=expense] [name=amount]')
  if(input){input.value=Number(id)/100;input.focus();input.select()}
  return
 }
 case 'receipt':return receipt(id)
 case 'tier':return changeTier(id==='wholesale')
 case 'payment':return changePayment(id)
 case 'hold':return holdCart()
 case 'held':return heldList()
 case 'resume':case 'discard':return openDraft(id,a==='discard')
 case 'newInvoice':
  if(cart().length){
   if(!confirm('تعليق الفاتورة الحالية وفتح فاتورة جديدة؟'))return
   holdCart()
  }else{setDraft(view,freshDraft());saveDesk();render()}
  $('#query').focus()
  return
 case 'appendLine':{
  const input=startItem()
  if(innerWidth>850)input.focus({preventScroll:true})
  input.scrollIntoView({block:'nearest'})
  return
 }
 case 'replace':{
  if($('#query').replaceLine)$('#basket').innerHTML=basket()
  const input=$('#query')
  input.replaceLine=cart()[+id]
  input.placeholder='بديل عن '+input.replaceLine.name
  query=input.value=''
  const cell=$('.billTable .itemName[data-id="'+id+'"]').parentElement
  cell.replaceChildren(input.closest('.itemSearch'))
  cell.closest('tr').querySelector('.lineRemove').innerHTML=ib('cancelReplace','x','إلغاء التغيير')
  $('.itemEntry').hidden=true
  $('[data-a=appendLine]').hidden=true
  input.focus();showItems();return
 }
 case 'cancelReplace':$('#basket').innerHTML=basket();return
 case 'mode':
  if(!isSale())return
  cartonMode[view]=id==='carton';saveDesk()
  $('.entryTools .unitTabs').outerHTML=unitSwitcher()
  showItems()
  if(innerWidth>850)$('#query').focus()
  return
 case 'setupPack':return editProduct(id,true)
 case 'add':return chooseItem(p)
 case 'inc':setQuantity(+id,cart()[+id].qty+1000);saveDesk();$('#basket').innerHTML=basket();return
 case 'remove':case 'dec':{
  const l=cart()[+id]
  if(a==='remove'||l.qty<=1000)cart().splice(cart().indexOf(l),1)
  else l.qty-=1000
  if(!cart().length){desks[view].active.discount=0;delete desks[view].active.discountRate}
  saveDesk();$('#basket').innerHTML=basket();return
 }
 case 'clear':if(confirm('إفراغ الفاتورة الحالية؟')){setDraft(view,freshDraft());saveDesk();render()}return
 case 'checkout':return checkout(id==='print')
 case 'sync':await db.sync(refresh);return
 case 'unlink':
  if(confirm('فصل المزامنة والإبقاء على بيانات المتجر بهذا الجهاز؟')){await db.update(s=>s.config=null);render()}
  return
 case 'moreAudit':return auditResults($('#auditQuery').value,+id)
 case 'copyRecovery':{
  await navigator.clipboard.writeText($('.recoveryCode').textContent)
  $('[data-a=copyRecovery]').textContent='تم النسخ'
  return
 }
 case 'generateCode':return generateRecovery()
 case 'audit':return showAudit()
 case 'devices':return showDevices()
 case 'block':case 'allow':{
  if(!isAdmin(operator())||!db.state.config||id===db.state.device)throw Error('غير مسموح')
  const device=db.devices.find(d=>d.id===id)
  if(!device||!confirm((a==='block'?'فصل الجهاز وإيقاف مزامنته عند الاتصال التالي؟ ':'إعادة السماح بالمزامنة؟ ')+device.name))return
  await db.add(stamp('device',{key:id,blocked:a==='block'}),session)
  await db.sync(refresh)
  return showDevices(false)
 }
 case 'copies':{
  await db.daily()
  const dates=await db.copyDates()
  return dialog('النسخ الاحتياطية اليومية',`<p>نزّل النسخة واحتفظ بها خارج الجهاز. للاستعادة استخدم متجرًا فارغًا في وضع العمل الفعلي.</p>
  ${db.backupError?`<p class="error">${esc(db.backupError)}</p>`:''}
  ${db.state.config?`<p>نسخة الخادم اليومية · ${db.serverBackupDisabled?'غير مفعّلة لعدم تخصيص مساحة نسخ دائمة':db.serverBackupError?'تعذّر النسخ':esc(db.serverCopy||'بانتظار المزامنة')+' · آخر ١٤ يومًا في مجلد backups'}</p>`:''}`+
  (dates.map(date=>btn('backup',esc(date)+' · تنزيل','download','lowRow',date)).join('')||empty('لا توجد نسخ بعد')))
 }
 case 'backup':{
  const data=id?await db.savedCopy(id):db.backupData()
  if(!data)throw Error('النسخة غير متاحة')
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}))
  a.download='baqala-'+db.mode+'-'+(id||day(Date.now()))+'.json'
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000)
  return
 }
 }
}
document.addEventListener('click',ev=>{
 const el=ev.target.closest('[data-a]')
 if(el)action(el.dataset.a,el.dataset.id||'').catch(showError)
})
main.addEventListener('click',e=>{
 const toggle=e.target.closest('.stockDetails')
 if(toggle)toggle.setAttribute('aria-expanded',String(toggle.getAttribute('aria-expanded')!=='true'))
})
document.addEventListener('input',e=>{
 if(e.target.id==='debtSearch'){$('#debtList').innerHTML=debtList(e.target.value);return}
 if(e.target.closest('#cancelSupply'))return
 if(e.target.closest('#supplySheet'))return e.target.id==='supplyQuery'?supplySearch():supplyTotal()
 if(e.target.closest('[data-form=storeBook]'))return previewBook()
 if(e.target.matches('#basket [data-qty],#basket [data-price]')){
  try{cacheTyping(e.target)}catch(err){showError(err)}
  return
 }
 if(e.target.closest('#oldFields')&&isPos()){
  const el=e.target
  oldBill()[el.name]=el.validity.valid?el.value:''
  try{saveDesk();updateInvoiceTotals()}catch(err){showError(err)}
  return
 }
 if(e.target.id==='saleDiscount'&&isPos()){
  const input=e.target
  const value=input.validity.badInput||input.validity.stepMismatch?-1:amount(input.value)
  desks[view].active[percentMode()?'discountRate':'discount']=value
  try{saveDesk();updateInvoiceTotals()}catch(err){showError(err)}
  return
 }
 if(e.target.matches('[data-form=expense] [name=name]'))$('.reuseExpense')?.remove()
 if(e.target.name==='paid'&&$('#creditDue')&&isPos()){
  previewCredit(e.target)
  desks[view].active.partial={party:parties[view],sum:total(cart())-invoiceDiscount(),value:e.target.value}
  try{saveDesk()}catch(err){showError(err)}
 }
 if(e.target.closest('[data-form="purchaseChoice"]'))previewPurchase(e.target.form)
 if(e.target.closest('[data-form="product"]'))updatePackPreview()
 if(e.target.hasAttribute('data-index'))previewRefund()
 if(e.target.name==='amount'&&$('#difference')&&e.target.closest('[data-form="closeTill"]')){
   const diff=amount(e.target.value)-Number(e.target.form.elements.expected.value)
   $('#difference').innerHTML=e.target.value===''?'':diff===0?pill('مطابق','green'):pill((diff>0?'زيادة ':'عجز ')+cash(Math.abs(diff)),'orange')
   e.target.form.elements.note.required=diff!==0
 }
 if(e.target.id==='query'){
  query=e.target.value
  if(isPos())return showItems()
  $('#results').innerHTML=view==='returns'?returnTable():['stock','counts'].includes(view)?stockTable():peopleTable(true)
 }
 if(e.target.id==='auditQuery')auditResults(e.target.value)
 if(e.target.id==='billSearch'&&view==='reports'){
  query=e.target.value;reportPage=0
  const panel=document.createElement('div')
  panel.innerHTML=reports()
  $('#reportMatches').replaceWith(panel.querySelector('#reportMatches'))
  $('.reportLookup small')?.remove()
  const hint=panel.querySelector('.reportLookup small')
  if(hint)$('.reportLookup').append(hint)
 }
 if(e.target.id==='global')$('#matches').innerHTML=globalResults(e.target.value)
})
document.addEventListener('change',async e=>{
 const el=e.target
 try{
  if(el.name==='profile')applyProfile(el.form,el.value)
  if(el.name==='right')changeRight(el)
  if(el.name==='dailyDate'&&el.value&&el.validity.valid&&admin())$('#dailyBody').innerHTML=dailyPanel(el.value)
  if(el.id==='bookDay'){bookDay=el.value;bookLimit=40;render();return}
  if(el.id==='range'){range=+el.value;render()}
  if((el.name==='historyFrom'||el.name==='historyTo')&&historyParty()){
   historyView[el.name==='historyFrom'?'from':'to']=el.value
   historyView.page=0
   $('#historyResults').innerHTML=historyResults(historyParty())
   return
  }
  if(el.id==='filter'||el.name==='from'||el.name==='to')reportPage=0
   if(el.id==='filter'){filter=el.value;render()}
  if(el.name==='from'){reportStart=el.value;render()}
  if(el.name==='to'){reportEnd=el.value;render()}
  if(el.id==='discountType'&&isPos()){
   const draft=desks[view].active
   const value=discountInput()
   if(el.value==='percent'){draft.discountRate=value;draft.discount=0}
   else{draft.discount=value;delete draft.discountRate}
   saveDesk();$('#basket').innerHTML=basket()
   $('#saleDiscount').select()
  }
  if(el.id==='partySelect'){
   delete desks[view].active.partial;parties[view]=el.value;saveDesk()
   if(onAccount())$('#basket').innerHTML=basket()
  }
  if(el.id==='restore'&&admin()&&el.files[0]){
   await db.restore(JSON.parse(await el.files[0].text()))
   render();toast('تمت استعادة البيانات')
  }
  if(el.hasAttribute('data-refund-unit')){
   const input=el.closest('.refundLine').querySelector('input')
   input.dataset.factor=el.value
   input.max=Math.floor(input.dataset.left/(1000*el.value))
   input.value='0'
   previewRefund()
  }
  if(el.hasAttribute('data-unit')){
    try{switchLine(+el.dataset.unit,el.value==='carton')}
    finally{saveDesk();$('#basket').innerHTML=basket()}
  }
  if(el.dataset.qty||el.dataset.price){
   const i=+(el.dataset.qty??el.dataset.price),l=cart()[i]
   if(el.dataset.qty&&isSale()&&el.type==='text'){
    try{setQuantity(i,cartonQuantity(el.value));el.removeAttribute('aria-invalid')}
    catch(err){
     el.setAttribute('aria-invalid','true')
     toast(err.message)
     updateInvoiceTotals()
     return
    }
   }else if(el.value===''||!el.validity.valid||+el.value>1e8)toast('قيمة غير صالحة')
   else if(el.dataset.price&&(!isSale()||has('price')))l.price=amount(el.value)
   else if(el.dataset.qty){
    try{setQuantity(i,Math.round(el.value*1000))}catch(err){toast(err.message)}
   }
   const equivalent=el.closest('.line').querySelector('.equivalent')
   if(equivalent)equivalent.textContent='يعادل '+quantityText(qty(stockQty(l)),l.baseUnit||l.unit)
   el.value=el.dataset.price?l.price/100:isSale()&&l.packSize?cartonText(l.qty):qty(l.qty)
   updateInvoiceTotals()
   saveDesk()
  }
 }catch(err){showError(err)}
})
document.addEventListener('keydown',e=>{
 if(e.key==='Enter'&&e.target.closest('#supplySheet')){
  e.preventDefault()
  if(e.target.id==='supplyQuery'&&e.target.value.trim()&&$('#supplyMatches').childElementCount===1)$('#supplyMatches button').click()
  return
 }
 if(e.key==='Enter'&&e.target.matches('[data-qty][type=text]')){e.preventDefault();e.target.blur();return}
 if($('#scanner'))return
 if(e.ctrlKey&&e.key.toLowerCase()==='k'){e.preventDefault();if(!modal.open&&admin()&&!locked())action('search').catch(showError)}
 if(e.key==='Escape'&&document.body.classList.contains('open'))action('menu')
 if(e.key==='Enter'&&e.target.closest('.barcodeField input')){
   e.preventDefault()
   e.target.select()
   return
 }
 if(modal.open||locked()||!scanView()||e.isComposing||e.ctrlKey||e.altKey||e.metaKey)return
 if(isPos()&&!$('#results').hidden){
  if(e.key==='Escape'){
   if($('#query').replaceLine)$('#basket').innerHTML=basket()
   hideItems()
   const target=$('.itemEntry').hidden?$('[data-a=appendLine]'):$('#query')
   target.focus()
   return
  }
  if(['ArrowDown','ArrowUp'].includes(e.key)){
   e.preventDefault()
   const choices=[...document.querySelectorAll('#results .pick:enabled')]
   const next=choices.indexOf(e.target)+(e.key==='ArrowDown'?1:-1)
   ;(choices[next]||$('#query')).focus()
   return
  }
 }
 if(e.target.id==='query'&&e.key==='Enter'){
   e.preventDefault()
   try{receiveBarcode(e.target.value,true)}catch(err){showError(err)}
   if(!modal.open)e.target.select()
 }else if(e.key.length===1&&e.key!==' '&&!e.target.closest('input,select,textarea,[contenteditable]')){
   // Keyboard-wedge readers can start a new scan after clicking a basket button.
   const input=isPos()&&$('.itemEntry').hidden&&!$('#query').replaceLine?startItem():$('#query')
   input.focus()
   input.select()
 }
})
let saving=false
document.addEventListener('submit',async e=>{
 e.preventDefault()
 if(saving)return
 saving=true
 const form=e.target,d=Object.fromEntries(new FormData(form)),type=form.dataset.form
 const submit=form.querySelector('button:not([type="button"])')
 submit.disabled=true
 try{
  let event,nextReport
  if(type==='employeeLogin'&&!db.state.revoked&&(freshDevice()||db.state.config?.staff)){
   const label=submit.innerHTML
   submit.textContent='جارٍ تسجيل الدخول…'
   if($('#loginError'))$('#loginError').textContent=''
   try{
    session=await db.loginStaff(localHost?d.url:location.origin,d.username,d.password)
    modal.close()
    m=db.snapshot()
    view=startView()
    render()
    db.sync(refresh)
   }catch(err){
    if(db.state.revoked)render()
    else throw err
   }finally{
    form.elements.password.value=''
    submit.innerHTML=label
   }
   return
  }
  if(type==='pair'&&needsLink()&&!db.state.revoked){
   submit.textContent='جاري ربط الجهاز…'
   try{
    if(await db.link(location.origin,d.key.trim(),d.terminal)){
     if(!db.snapshot().staff.size)view='team'
     render()
     await db.sync(refresh)
     toast(db.error||'تم ربط الجهاز')
    }
   }finally{
    submit.textContent='ربط هذا الجهاز'
    form.elements.key.value=''
     submit.innerHTML='ربط جهاز الإدارة'
   }
   return
  }
  if(db.state.config?.staff&&['login','recover'].includes(type))throw Error('استخدم تسجيل دخول الموظفين')
  if(db.state.revoked||locked()&&!['login','recover'].includes(type))throw Error('سجّل الدخول أولًا')
  if(type==='saleFraction'){
   if(!isSale()||!has('sale'))throw Error('ليست لديك صلاحية البيع')
   const p=m.goods.get(d.id)
   if(!p||p.id!==d.rev)throw Error('تغيّرت بيانات الصنف. أعد اختياره.')
   addItem(p.key,true,cartonQuantity(d.quantity)/1000)
   modal.close()
   if(innerWidth>850)$('#query').focus()
   return
  }
  if(type==='purchaseChoice'){
   if(view!=='buy'||!has('buy'))throw Error('ليست لديك صلاحية الشراء')
   const p=m.goods.get(d.id)
   if(!p||p.id!==d.rev)throw Error('تغيّرت بيانات الصنف. أعد اختياره.')
   if(!['single','carton'].includes(d.purchaseUnit))throw Error('اختر عدد القطع أو عدد الكراتين')
   addItem(p.key,d.purchaseUnit==='carton',Number(d.count),form.replaceLine)
   modal.close()
   if(innerWidth>850)$('#query').focus()
   return
  }
  if(!admin()&&!['login','recover','storeBook','storeDebt','invoice','openTill','closeTill','refund','expense','party','pay','count','waste','product'].includes(type))throw Error('ليست لديك صلاحية لهذه العملية')
  switch(type){
   case 'recover':{
    if(!m.recovery||d.password!==d.confirm)throw Error('تأكد من رمز الاسترجاع وتطابق كلمتي المرور')
    const rev=m.recovery.id
    const key=m.recovery.actor
    const recovery=await unlock({key,auth:m.recovery.auth},d.code.trim()).catch(()=>{throw Error('رمز الاسترجاع غير صحيح')})
    event=stamp('recover',{rev,auth:await credentials(d.password)})
    await db.add(event,recovery)
    resetSession();render()
    toast('تم تغيير كلمة المرور. سجّل الدخول ثم أنشئ رمز استرجاع جديدًا')
    db.sync(refresh)
    return
   }
   case 'login':{
    const employee=m.staff.get(d.id)
    if(!employee?.active)throw Error('الحساب غير متاح')
    session={...await unlock(employee,d.password),revision:employee.id}
    view=startView()
    render()
    return
   }
   case 'staff':
    await saveEmployee(d,form)
    modal.close();render();db.sync(refresh);toast('تم حفظ الحساب')
    return
   case 'toggle':{
    const u=m.staff.get(d.id)
    if(u?.id!==d.rev)throw Error('تم تعديل الحساب. افتحه مرة أخرى')
    event=stamp('staff',{key:u.key,rev:u.id,name:u.name,role:u.role,auth:u.auth,active:!u.active,...(u.permissions?{permissions:u.permissions}:{})})
    break
   }
   case 'openTill':event=stamp('open',{amount:amount(d.amount)});break
   case 'closeTill':{
    const shift=m.shifts.get(d.id),remote=shift?.device!==db.state.device
    if(!shift||shift.close||shift.expected!==+d.expected)throw Error('تغيّر رصيد الوردية. راجع النقدية مرة أخرى')
    if(remote&&!admin())throw Error('الأدمن فقط يمكنه إغلاق وردية جهاز آخر')
    if((remote||shift.expected!==amount(d.amount))&&!d.note.trim())throw Error('اذكر سبب الإغلاق أو الفرق')
    event=stamp('close',{shift:d.id,expected:shift.expected,remote,amount:amount(d.amount),note:d.note.trim()})
    nextReport=d.id
    break
   }
   case 'refund':{
    const {original,amount:sum,paid,items}=quoteFrom(form)
    if(String(paid)!==form.dataset.paid){previewRefund();throw Error('تغيّر الرصيد. راجع المبلغ الجديد قبل التأكيد')}
    event=stamp('refund',{original,amount:sum,paid,items,reason:d.reason.trim()})
    break
   }
   case 'appearance':event=stamp('shop',{name:m.shop.name,owner:m.shop.owner,appearance:appearanceData(form)});break
   case 'shop':event=stamp('shop',{name:d.name.trim(),owner:d.owner.trim()});break
   case 'link':
    if(await db.link(d.url.trim(),d.key.trim(),d.terminal)){render();await db.sync(refresh);toast(db.error||'تم ربط الجهاز')}
    return
   case 'storeDebt':{
    if(view!=='storeBook'||!has('storeBook'))throw Error('تحتاج صلاحية حساب المحل')
    if(d.businessDay>daysAgo(0))throw Error('اختر اليوم أو تاريخًا سابقًا')
    event=stamp('storeDebt',{kind:d.kind,businessDay:d.businessDay,amount:amount(d.amount),note:d.note.trim(),
     ...(d.account?{account:d.account}:{name:d.name.trim(),phone:d.phone.trim()})})
    break
   }
   case 'storeBook':{
    const transfer=d.kind==='supply'
    if(!has('storeBook')||(transfer?!has('stock')||!(view==='stock'||view==='storeBook'&&d.rev):view!=='storeBook'||d.rev&&!admin()))throw Error('ليست لديك صلاحية هذه الحركة')
    if(transfer&&d.rev)currentSupply(d.rev)
    if(form.querySelector('#cancelSupply')){
     if(!d.note.trim())throw Error('اكتب سبب الإلغاء')
     event=stamp('storeBook',{kind:'supply',cancelled:true,rev:d.rev,amount:0,name:'فاتورة ملغاة',businessDay:d.businessDay,note:d.note.trim()})
     break
    }
    if(d.businessDay>daysAgo(0))throw Error('اختر اليوم أو تاريخًا سابقًا')
    const data=transfer?(form.querySelector('#supplySheet')?supplyTotal():bookTransferData(d)):{name:d.kind==='shift'?d.name.trim():bookKinds[d.kind],amount:amount(d.amount)}
    if(!data)throw Error('راجع أصناف فاتورة التوريد')
    event=stamp('storeBook',{kind:d.kind,...data,businessDay:d.businessDay,note:d.note.trim(),...(d.rev?{rev:d.rev}:{})})
    if(form.querySelector('#supplySheet')&&!d.rev)event.id=$('#supplySheet').dataset.draft
    break
   }
   case 'expense':event=stamp('expense',{name:d.name.trim(),amount:amount(d.amount)});break
   case 'oldInvoice':{
    if(!admin()||m.people.get(d.id)?.kind!==kind())throw Error('الحساب غير متاح')
    if(!d.invoiceDate||d.invoiceDate>daysAgo(1))throw Error('حدّد تاريخًا سابقًا لليوم')
    const note=d.note.trim()
    event=stamp('pastInvoice',{party:d.id,amount:amount(d.amount),invoiceDate:d.invoiceDate,invoiceOffset:new Date().getTimezoneOffset(),...(note?{note}:{})})
    break
   }
   case 'pay':event=stamp('payment',{party:d.id,amount:amount(d.amount)});break
   case 'party':event=stamp('party',{key:d.id||uid(),kind:kind(),name:d.name.trim(),phone:d.phone.trim()});break
   case 'product':event=productEvent(d);break
   case 'productStatus':event=stamp('productStatus',{key:d.id,rev:d.rev,archived:d.archived==='true'});break
   case 'waste':{
    const p=m.goods.get(d.id)
    if(!has('waste')||!p||+d.unit!==1&&(+d.unit!==p.packSize||!Number.isInteger(+d.qty)))throw Error('راجع الوحدة والكمية')
    event=stamp('waste',{key:d.id,kind:d.kind,expiry:d.expiry,reason:d.reason.trim(),qty:Math.round(d.qty*1000)*Number(d.unit)})
    break
   }
   case 'count':event=stamp('count',{key:d.id,before:+d.before,after:Math.round(d.after*1000)});break
   case 'invoiceTrash':
    if(!admin()||!d.reason.trim())throw Error('اكتب سبب العملية')
    event=stamp('invoiceTrash',{original:d.original,hidden:d.hidden==='true',rev:d.rev,reason:d.reason.trim()})
    break
   case 'invoice':{
    const lines=structuredClone(cart()),sum=total(lines)-invoiceDiscount()
    for(const [i,line] of lines.entries()){
     delete line.savePrice
     if(!isSale()||!has('price')||oldBill()||d['savePrice'+i]!=='on')continue
     const revision=form.elements['savePrice'+i].dataset.revision
     if(m.goods.get(line.key)?.id!==revision)throw Error('تغيّرت بيانات الصنف. أغلق التأكيد وراجع الفاتورة')
     line.priceRev=revision
     line.savePrice=true
    }
    // A draft may predate the owner's correction of a numeric label to "قطعة".
    for(const line of lines){
     const field=line.packSize?'baseUnit':'unit'
     if(!hasUnitName(line[field])&&m.goods.get(line.key)?.unit==='قطعة')line[field]='قطعة'
    }
    const problem=invoiceProblem()
    if(!problem&&isSale()){
     const warning=costWarning()
     if(warning&&d.approveLoss!=='on'){
      if(!form.querySelector('.costWarning'))submit.closest('.actions').insertAdjacentHTML('beforebegin',warning)
      throw Error('راجع تنبيه التكلفة وأكّد البيع')
     }
    }
    if(problem)throw Error(problem)
    const paid=oldBill()?amount(oldBill().paid):tender()==='credit'?0:d.paid===undefined?sum:amount(d.paid)
    if(tender()==='partial'&&(!Number.isSafeInteger(paid)||paid<=0||paid>=sum))throw Error('أدخل دفعة أكبر من صفر وأقل من الإجمالي')
    if(!onAccount()&&paid!==sum)throw Error('اختر دفع جزئي لتسجيل دفعة نقدية والباقي آجل')
    if(paid>sum)throw Error('المدفوع أكبر من الإجمالي')
    saveDesk()
    const history=oldBill()?{invoiceDate:oldBill().date,invoiceOffset:new Date().getTimezoneOffset()}:{}
    event={...stamp(view,{...history,lines,paid,party:parties[view],method:tender(),discount:invoiceDiscount(),...(percentMode()?{discountRate:discountInput()}:{})}),id:desks[view].active.id}
    break
   }
  }
  await db.add(event,session)
  if(type==='storeBook'&&event.items&&!event.rev&&form.querySelector('#supplySheet')?.lastRaw===localStorage.getItem(deskKey('supply')))localStorage.removeItem(deskKey('supply'))
  modal.close()
  if(type==='storeBook'){bookDay='';bookLimit=40}
  if(type==='party'&&isPos()){parties[view]=event.key;saveDesk()}
  if(type==='product'&&!d.id&&view==='stock'&&stockPlaces.some(([key])=>filter===key))filter=event.location||'warehouse'
  if(type==='invoice'){setDraft(view,freshDraft());saveDesk();query=''}
  render()
  if(type==='product'&&view==='buy'&&form.dataset.resumePurchase==='yes'){
    try{chooseItem(m.goods.get(event.key))}
    catch(err){toast('تم حفظ الصنف، ولم يُضف للفاتورة. '+err.message)}
    if(innerWidth>850)$('#query').focus()
  }
  else if(type==='invoice'||type==='refund'||type==='oldInvoice'){
   receipt(event.id)
   if(type==='invoice'&&form.dataset.print==='yes')await printCurrent()
  }
  else if(type==='invoiceTrash')toast(event.hidden?'تم إلغاء الفاتورة ونقلها للسلة':'تمت استعادة الفاتورة')
  else if(type==='storeBook'&&event.cancelled)toast('تم إلغاء التوريد وإرجاع الكميات للمخزن')
  else if(type==='storeBook'&&event.items)supplyReceipt(event.id)
  else if(type==='storeBook'&&event.kind==='supply')toast('تم النقل للمحل بقيمة '+money(event.amount)+' ج.م')
  else if(type==='productStatus')toast(event.archived?'تم نقل الصنف إلى المحذوفات':'تم استرجاع الصنف إلى المخزون')
  else if(nextReport)tillReport(nextReport)
  else toast('تم الحفظ')
  db.sync(refresh)
 }catch(err){showError(err)}finally{saving=false;submit.disabled=false}
})
try{
 await db.init()
 render()
 db.listen(refresh)
 setInterval(refreshDay,30000)
 document.addEventListener('visibilitychange',refreshDay)
 navigator.storage?.persist?.().catch(()=>{})
 if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>toast('تعذّر تجهيز التشغيل دون اتصال'))
}catch(err){
 main.textContent='تعذّر فتح المتجر. استخدم متصفحًا حديثًا على localhost أو HTTPS مع تفعيل التخزين المحلي.'
 console.error(err)
}

// Staff sessions stay in memory. Closing a tab requires a new login.
function resetSession(){
 closeScanner()
 session=null
 delete desks.sale;delete desks.buy
 carts.sale=[];carts.buy=[]
 cartonMode.sale=false;cartonMode.buy=false
 parties.sale='';parties.buy=''
 view='home';historyView=null;supplierFigures=null;query='';filter=''
 document.body.classList.remove('open')
 modal.close()
 modal.replaceChildren()
}
function employeeFields(local=false){
 return `<div class="stack">
 ${local?field('رابط خادم المحل','url',location.origin,'url','required dir="ltr" placeholder="https://..."'):''}
 ${field('اسم الموظف','username','','text','required autocomplete="username" spellcheck="false"')}
 ${field('كلمة المرور','password','','password','required autocomplete="current-password"')}</div>`
}
function loginPage(){
 resetSession()
 delete main.dataset.page
 $('#gardenNav').replaceChildren()
 document.body.classList.add('locked')
 $('#bar').replaceChildren()
 $('#side').replaceChildren()
 document.title=m.shop.name+' | دخول'
 if(db.state.revoked){
  main.innerHTML=`<section class="login card"><h1>تم فصل الجهاز</h1><p>أوقف الأدمن الوصول لهذا الجهاز. بقيت الحركات المعلّقة على الجهاز. تُستأنف المزامنة عند السماح له مجددًا.</p></section>`
  return
 }
 if(needsLink()||db.state.config?.staff){
  const first=needsLink()
  document.title='تسجيل الدخول | '+(first?'نظام إدارة المتجر':m.shop.name)
  main.innerHTML=`<section class="login card pairing">
  ${shopMark(m.shop)}
  <h1>${first?'تسجيل الدخول':esc(m.shop.name)}</h1>
  <p>${first?'المتجر فارغ على هذا الجهاز. سجّل الدخول لعرض بيانات المحل حسب صلاحياتك.':db.state.reauth?'تغيّرت بيانات الحساب. اتصل بالخادم وسجّل الدخول من جديد.':'أدخل بيانات حسابك لفتح المتجر'}</p>
  <form class="stack" data-form="employeeLogin">
  ${employeeFields()}
  <button class="btn primary">تسجيل الدخول ${icon('arrow-left',18)}</button></form>
  ${!first?'':`<details class="ownerSetup"><summary>إعداد جهاز الإدارة لأول مرة</summary>
  <form class="stack" data-form="pair" autocomplete="off">
  <span class="hint">للأدمن فقط. اربط الجهاز بمفتاح المتجر، ثم فعّل حساب الأدمن الرئيسي إذا لم يكن موجودًا.</span>
  ${field('اسم الجهاز','terminal','كاشير '+short(db.state.device),'text','required')}
  ${field('مفتاح ربط المتجر','key','','password','required dir="ltr" autocomplete="off" spellcheck="false"')}
  <button class="btn ghost">ربط جهاز الإدارة</button></form></details>`}
  <div id="loginError" role="alert" class="error"></div>
  <div class="pairingNote">${icon('cloud-check',18)}<span>${first?'استخدم جهازًا موثوقًا. بعد أول دخول تُحفظ بيانات العمل على الجهاز لتتمكن من البيع دون إنترنت.':'يمكن لآخر موظف استخدم الجهاز الدخول دون إنترنت. تتزامن الحركات عند عودة الاتصال.'}</span></div>
  </section>`
  return
 }
 const users=[...m.staff.values()].filter(u=>u.active)
 main.innerHTML=`<section class="login card">${shopMark(m.shop)}<h1>${esc(m.shop.name)}</h1><p>اختر حسابك لتسجيل الدخول</p>
 <form data-form="login" class="stack">
 <label>الموظف<select name="id">${options(users.map(u=>[u.key,u.name+' · '+jobName(u)]),currentShift()?.actor)}</select></label>
 ${field('كلمة المرور','password','','password','required autocomplete="current-password"')}
 <div id="loginError" role="alert" class="error"></div>
 <button class="btn primary">تسجيل الدخول ${icon('arrow-left',18)}</button></form>
 ${m.recovery?btn('forgot','نسيت كلمة مرور الأدمن؟','','link'):''}
 </section>`
}
function team(){
 const list=[...m.staff.values()]
 const first=!list.length
 const title=heading('الموظفون والصلاحيات',first?'ابدأ بإنشاء حسابك الرئيسي للمتجر':'إدارة حسابات الفريق وتحديد صلاحيات كل موظف',btn('staff',first?'تفعيل حساب الأدمن':'إضافة موظف','plus','btn primary'))
 if(first)return title+`<section class="card teamStart"><span class="badge blue">${icon('badge-check',32)}</span><h2>حساب الأدمن الرئيسي</h2>
 <p>سجّل اسمك وكلمة مرورك أولًا. بعد التفعيل تقدر تضيف الموظفين وتدّي لكل واحد الصلاحيات المناسبة لشغله.</p>
 <div class="tools">${['كاشير','أمين مخزن','محاسب','مشرف','أدمن'].map(t=>pill(t)).join('')}</div></section>
 <p class="notice">${icon('info',18)} أغلق الورديات وزامن الأجهزة قبل التفعيل. أنشئ حساب الأدمن الرئيسي مرة واحدة على جهاز واحد.</p>`
 const active=list.filter(u=>u.active).length
 const activity=latestActivity('actor')
 const records=list.map(u=>{
  const editable=canManage(operator(),u)
  const self=u.key===session.actor
  const buttons=editable?btn('staff',self?'حسابي':'تعديل','pencil','link',u.key)+(!self?btn('toggle',u.active?'إيقاف':'تفعيل','',u.active?'link danger':'link',u.key):''):'—'
  return [`<div class="staffName"><span class="avatar">${esc(u.name[0])}</span><strong>${esc(u.name)}</strong>${self?pill('أنت','blue'):''}</div><small class="activityNote">آخر نشاط · ${activityText(activity.get(u.key),'actor')}</small>`,pill(jobName(u),u.role==='manager'||u.role==='admin'?'purple':'blue'),
   btn('accessInfo',u.role==='manager'||u.role==='admin'?'كل الصلاحيات':permissions(u).length+' من '+rights.length,'eye','link',u.key),
   u.active?pill('نشط','green'):pill('موقوف','red'),`<div class="tools">${buttons}</div>`]
 })
 return title+panel('فريق المتجر · '+list.length,`<div class="tools">${pill('نشط · '+active,'green')}${pill('موقوف · '+(list.length-active),'red')}</div>`,table(['الموظف','الدور','الصلاحيات','الحالة','الإجراءات'],records),'staffList')+
 `<div class="settings teamInfo">${panel('صلاحيات الإدارة',icon('badge-check'),'<p class="pad">الأدمن الرئيسي وحده يرقّي الموظفين إلى أدمن أو يسحب منهم الدور. الأدمن الإضافي يدير حسابات الموظفين وإعدادات المتجر، ولا يعدّل حسابات الأدمن الآخرين.</p>')}
 ${panel('تخصيص صلاحيات الموظف',icon('clipboard-check'),'<p class="pad">اختر دورًا جاهزًا ثم عدّل الاختيارات. اضغط على عدد الصلاحيات لمراجعتها. عند تعديل حساب موظف سيُطلب منه تسجيل الدخول بعد المزامنة.</p>')}</div>
 <p class="notice">${icon('info',18)} استخدم أجهزة موثوقة. جهاز الإدارة يحفظ نسخة كاملة، وأجهزة الموظفين تحفظ بيانات العمل حسب صلاحياتهم للعمل دون إنترنت. زامن أجهزة الموظف قبل تغيير صلاحياته.</p>`
}
function accessInfo(id){
 const user=m.staff.get(id)
 const labels=rules.filter(([k])=>permissions(user).includes(k)).map(([,label])=>label)
 const history=db.getEvents().filter(e=>e.type==='staff'&&e.key===id).reverse()
 dialog('صلاحيات '+esc(user.name),`<p>${jobName(user)} · ${user.active?'نشط':'موقوف'}</p>
 <div class="tools">${labels.map(t=>pill(t)).join('')}${['manager','admin'].includes(user.role)?pill('إدارة الموظفين والإعدادات','purple'):''}</div>
 <h3 class="logTitle">سجل الحساب</h3>`+table(['التاريخ','تم بواسطة','الدور','الحالة'],history.map(e=>[day(e.time)+' · '+time(e.time),esc(m.staff.get(e.actor)?.name),jobName(e),e.active?'نشط':'موقوف'])))
}
function profileName(user){
 if(user?.role==='admin')return 'admin'
 if(!user)return 'cashier'
 return Object.keys(presets).find(k=>presets[k][0]===jobName(user))||'custom'
}
function rightsEditor(user){
 const profile=profileName(user)
 const selected=user?permissions(user):presets.cashier[1]
 const optionsList=[...Object.entries(presets).map(([id,[t]])=>[id,t]),['custom','مخصص']]
 if(operator().role==='manager')optionsList.push(['admin','أدمن'])
 return `<div class="accessHead"><label>دور الموظف<select name="profile">${options(optionsList,profile)}</select></label><span id="rightCount"></span></div>
 <div class="accessNotice hint"></div>
 <div class="rightGrid">${groups.map(([title,i,items])=>`<fieldset><legend>${icon(i,17)}${title}</legend>${items.map(([k,t])=>`<label class="rightOption"><input type="checkbox" name="right" value="${k}" ${selected.includes(k)?'checked':''}><span>${t}</span></label>`).join('')}</fieldset>`).join('')}</div>`
}
function updateRightSummary(form){
 const full=form.elements.profile.value==='admin'
 const count=form.querySelectorAll('[name=right]:checked').length
 form.querySelector('#rightCount').innerHTML=pill(full?'كل الصلاحيات':count+' من '+rights.length,'blue')
 form.querySelector('.accessNotice').textContent=full?'يشمل إعدادات المتجر والنسخ الاحتياطي وإدارة الموظفين. ترقية أدمن آخر للمالك فقط.':'اختيار صلاحية يفعّل متطلباتها تلقائيًا. إلغاء متطلب يلغي الصلاحيات التي تعتمد عليه.'
 form.querySelector('.rightGrid').hidden=full
}
function changeRight(input){
 const form=input.form
 const selected=new Set([...form.querySelectorAll('[name=right]:checked')].map(el=>el.value))
 function enable(key){
  selected.add(key)
  for(const dep of rules.find(([k])=>k===key)[2]||[])enable(dep)
 }
 function disable(key){
  selected.delete(key)
  for(const [k,,deps=[]] of rules)if(deps.includes(key))disable(k)
 }
 if(input.checked)enable(input.value)
 else disable(input.value)
 form.querySelectorAll('[name=right]').forEach(el=>el.checked=selected.has(el.value))
 form.elements.profile.value='custom'
 updateRightSummary(form)
}
function applyProfile(form,profile){
 const selected=presets[profile]?.[1]
 if(selected)form.querySelectorAll('[name=right]').forEach(el=>el.checked=selected.includes(el.value))
 updateRightSummary(form)
}
function editStaff(id){
 const user=m.staff.get(id)
 const first=!m.staff.size
 if(!first&&!canManage(operator(),user))throw Error('لا يمكنك تعديل هذا الحساب')
 const custom=!first&&user?.key!==session.actor
 const title=first?'تفعيل حساب الأدمن الرئيسي':user?'تعديل حساب '+esc(user.name):'إضافة موظف'
 dialog(title,`<input name="id" type="hidden" value="${esc(id)}"><input name="rev" type="hidden" value="${esc(user?.id)}">
 <div class="staffFields ${custom?'wide':''}">
 ${field(first?'اسم الأدمن':'اسم الموظف','name',user?.name||(first?m.shop.owner:''),'text','required autofocus autocomplete="off"')}
 ${field(user?'كلمة مرور جديدة (اختياري)':'كلمة المرور','password','','password','minlength="8" placeholder="٨ أحرف على الأقل" autocomplete="new-password" '+(user?'':'required'))}
 ${field('تأكيد كلمة المرور','confirm','','password','autocomplete="new-password" '+(user?'':'required'))}</div>
 ${custom?rightsEditor(user):`<p class="hint">${first?'بعد التفعيل افتح الإعدادات وأنشئ رمز استرجاع واحتفظ به خارج الجهاز.':'يمكنك تغيير اسمك أو كلمة مرورك فقط. لا يمكنك تعطيل حسابك أو تعديل صلاحياتك.'}</p>`}`,'staff',first?'تفعيل الحساب':user?'حفظ التغييرات':'إنشاء الحساب')
 if(custom)updateRightSummary(modal.querySelector('form'))
}
async function saveEmployee(d,form){
 const previous=m.staff.get(d.id)
 const first=!m.staff.size
 if(d.id&&previous?.id!==d.rev)throw Error('تغير الحساب. افتحه من جديد')
 if(first&&m.active.size)throw Error('أغلق الورديات المفتوحة قبل تفعيل الحسابات')
 if(d.password!==d.confirm)throw Error('كلمتا المرور غير متطابقتين')
 const name=d.name.trim()
 if(!name)throw Error('اكتب اسم الموظف')
 if([...m.staff.values()].some(u=>u.key!==d.id&&u.name.toLowerCase()===name.toLowerCase()))throw Error('الاسم مستخدم بالفعل')
 const self=first||previous?.key===session.actor
 const role=first?'manager':self?previous.role:d.profile==='admin'?'admin':'employee'
 const selected=role==='employee'?new FormData(form).getAll('right'):[]
 if(role==='employee'&&!selected.length)throw Error('اختر صلاحية واحدة على الأقل')
 if(previous&&[...m.active.values()].some(s=>s.actor===previous.key)&&role==='employee'&&!selected.includes('shifts'))throw Error('أغلق وردية الموظف أولًا')
 const auth=previous&&!d.password?previous.auth:await credentials(d.password)
 const event=stamp('staff',{name,key:previous?.key||uid(),rev:d.rev,active:previous?.active??true,role,auth,...(role==='employee'?{permissions:selected}:{})})
 const next=first||self&&d.password?await unlock(event,d.password):session
 await db.add(event,first?next:session)
 if(self)session={...next,revision:event.id}
}
function reviewItems(){
 const rows=new Map()
 for(const x of db.reviews)if(!m.reviewed.has(x.id))rows.set(x.id,{...x,type:x.kind,reasons:['لم تُحتسب · '+x.reason]})
 for(const {event:e,reason,reviewed} of db.state.held)if(!reviewed&&!m.reviewed.has(e.id))rows.set(e.id,{...e,reasons:['لم تُحتسب · '+reason]})
 for(const issue of m.issues.values())rows.set(issue.id,issue)
 return [...rows.values()]
}
function reviewCount(){return reviewItems().length}
function conflictBanner(){
 return `<div class="notice alert">${icon('triangle-alert')}<strong>حركات تحتاج مراجعة · ${reviewCount()}</strong>${admin()?btn('conflicts','مراجعة','','link'):'أبلغ المدير لمراجعتها'}</div>`
}
function conflicts(){
 const items=reviewItems()
 dialog('حركات تحتاج مراجعة',`<p>طابق الأرصدة مع الفواتير والدرج. تأكيد المراجعة لا يغيّر الأرصدة. تفاصيل الحركات المرفوضة محفوظة في نسخة جهازها الاحتياطية.</p><div class="reviewTable">`
 +table(['الحركة','الموظف أو الجهاز','التاريخ','التفاصيل'],items.map(e=>[esc(types[e.type]||e.type)+' · '+esc(short(e.id)),esc(e.operator||m.staff.get(e.actor)?.name||e.device?.slice(0,8)||'—'),day(e.time),e.reasons.map(esc).join('<br>')+(e.lines?'<br>'+cash(total(e.lines)):e.amount!=null?'<br>'+cash(e.amount):'')]))+'</div>'+
 `<div class="actions">${btn('backup','نسخة احتياطية','download','btn ghost')}${btn('ack','تمت المراجعة','check','btn primary')}</div>`)
 modal.dataset.reviewIds=JSON.stringify(items.map(x=>x.id))
}

// Each terminal owns its drawer. Other terminals can inspect its synced history.
function tillTiles(s){
 const values=[['عهدة البداية',s.amount,'wallet','blue'],['مقبوضات',s.received,'arrow-down-left','green'],['مدفوعات',s.spent,'arrow-up-right','red'],['النقدية المتوقعة',s.expected,'banknote','purple']]
 return `<div class="grid metrics">${values.map(([label,n,i,c])=>`<div class="card metric ${c}"><div class="metricTop"><span class="badge">${icon(i)}</span>${label}</div><div class="metricRow"><b>${cash(n)}</b></div></div>`).join('')}</div>`
}
function shifts(){
 const active=currentShift(),s=ownShift()||(has('allShifts')&&active)
 const list=[...m.shifts.values()].reverse().filter(x=>has('allShifts')||x.actor===session.actor)
 const tools=!active?btn('openTill','فتح وردية','plus','btn primary'):s?btn('closeTill','إغلاق الوردية','calculator','btn ghost')+(has('sale')&&ownShift()?btn('go','فاتورة بيع','plus','btn primary','sale'):''):''
 const title=heading('ورديات الخزنة',active?'الوردية المفتوحة على هذا الجهاز · '+esc(active.operator)+' · '+time(active.time):'ابدأ الوردية بتسجيل النقدية الموجودة في الدرج',tools)
 const live=s?tillTiles(s)+panel('حركات الوردية الحالية',pill('مفتوحة','green'),tillRows(s)):
 `<section class="card tillIntro"><span class="badge blue">${icon('banknote',28)}</span><div><h2>${active?'الدرج مرتبط بموظف آخر':'لا توجد وردية مفتوحة على هذا الجهاز'}</h2>
 <p>${active?'اطلب من الموظف أو المدير إغلاق الوردية أولًا.':'بعد الفتح تُحسب المقبوضات والمدفوعات تلقائيًا حتى إغلاق الوردية.'}</p></div></section>`
 return title+live+panel('سجل الورديات',pill(list.length),table(['الموظف','بداية الوردية','الحالة','المتوقع','الفعلي','الفرق',''],list.map(x=>[
 esc(x.operator),day(x.time)+' · '+time(x.time),x.close?pill('مغلقة','blue'):pill('مفتوحة','green'),cash(x.expected),x.close?cash(x.close.amount):'—',x.close?pill(cash(x.difference),x.difference?'orange':'green'):'—',btn('tillReport','التفاصيل','eye','link',x.id)])),'history')
}
function tillRows(s){
 return cardSummary(s.rows)+table(['الحركة','رقم العملية','الوقت','تأثيرها على الدرج'],[...s.rows].reverse().map(r=>[labelOf(r),btn('receipt','#'+esc(short(r.id)),'','link',r.id),time(r.time),pill(cash(r.cash),r.cash>=0?'green':'red')]))
}
function openTill(){
 if(currentShift())throw Error('فيه وردية مفتوحة على الجهاز. راجع شاشة الورديات')
 dialog('فتح وردية جديدة',`<p>${esc(operator()?.name||m.shop.owner)} · ${today()}</p>${number('عهدة بداية الوردية بالجنيه','amount',0)}
 <p class="hint">كل حركة نقدية على هذا الجهاز هتتحسب ضمن الوردية.</p>`,'openTill','فتح الوردية')
}
function closeTill(id){
 const s=id?m.shifts.get(id):currentShift()
 if(id&&!admin())throw Error('الأدمن فقط')
 if(!s||!has('allShifts')&&!ownShift())throw Error('لا توجد وردية تخصك على هذا الجهاز')
 dialog('إغلاق الوردية',`<input type="hidden" name="id" value="${esc(s.id)}"><input type="hidden" name="expected" value="${s.expected}">
 <div class="stack"><div class="total">المتوقع بالدرج <b>${cash(s.expected)}</b></div>
 ${number('النقدية الفعلية بعد العدّ','amount','')}
 <div id="difference" class="hint"></div>
 ${id?'<p class="hint">هذه الوردية على جهاز آخر. تأكد من مزامنة كل المبيعات قبل الإغلاق.</p>':''}${field(id?'سبب إغلاق وردية جهاز آخر':'ملاحظة (مطلوبة عند وجود فرق)','note')}</div>`,'closeTill','تأكيد الإغلاق')
}
function tillReport(id){
 const s=m.shifts.get(id)
 if(!s||!has('allShifts')&&s.actor!==session.actor)throw Error('الوردية غير متاحة')
 dialog('تقرير وردية · '+esc(s.operator),`<p>${day(s.time)} · ${time(s.time)} ${s.close?'حتى '+day(s.close.time)+' · '+time(s.close.time):'· مفتوحة'}</p>
 <div class="stack tillSummary">${[['عهدة البداية',s.amount],['المقبوضات',s.received],['المدفوعات',s.spent],['المتوقع',s.expected],...(s.close?[['الفعلي',s.close.amount],['الفرق',s.difference]]:[])].map(([t,n])=>`<div><span>${t}</span><b>${cash(n)}</b></div>`).join('')}</div>
 ${s.rows.some(r=>m.issues.has(r.id))?`<div class="notice alert">${s.rows.filter(r=>m.issues.has(r.id)).length} حركة ضمن الوردية تحتاج مراجعة ${admin()?btn('conflicts','مراجعة','','link'):''}</div>`:''}
  ${s.close?`<p>أغلقها ${esc(s.close.operator)} · ${esc(s.close.note)}</p>`:''}${tillRows(s)}
 <div class="actions">${!s.close&&s.device!==db.state.device&&admin()?btn('remoteTill','إغلاق وردية جهاز آخر','','btn ghost',id):''}${btn('print','طباعة','printer','btn primary')}</div>`)
}

// Return receipts keep their source invoice, signed quantities and real cash split.
function canReturn(r){
 if(r.voided||r.correction)return false
 return r.returned?.some((n,i)=>n<stockQty(r.lines[i]))
}
function returnPage(){
 return heading('المرتجعات','اختر فاتورة بيع أو شراء لإرجاع كل الأصناف أو بعضها')+
 `<section class="card"><div class="pad tools">${finder('رقم الفاتورة أو اسم الصنف أو الحساب')}<select id="filter">${options([['','كل الفواتير'],...(has('saleReturn')?[['sale','بيع']]:[]),...(has('buyReturn')?[['buy','شراء']]:[])],filter)}</select></div>
 <div id="results">${returnTable()}</div></section>`+
 panel('سجل المرتجعات','',invoiceTable(m.journal.filter(r=>!r.correction&&r.type==='refund'&&has(r.kind+'Return'))))
}
function returnTable(){
 const q=query.trim().toLowerCase().replace(/^#/,'')
 const rows=m.journal.filter(r=>!r.voided&&r.returned&&mayReturn(r)&&(!filter||filter===r.type)&&matchesBill(r,searchText(q)))
 return table(['الفاتورة','النوع','الحساب','التاريخ','القيمة الأصلية',''],rows.slice(0,100).map(r=>[btn('receipt','#'+esc(short(r.id)),'','link',r.id),labelOf(r),personName(r),r.date,cash(r.sum),canReturn(r)?btn('refund','إرجاع','rotate-ccw','link',r.id):pill('مرتجع بالكامل','red')]))+(rows.length>100?'<p class="pad">تظهر أحدث ١٠٠ نتيجة. حدّد البحث للوصول للأقدم.</p>':'')
}
function refundForm(id){
 const r=m.invoices.get(id)
 if(!mayReturn(r)||!canReturn(r))throw Error('لا توجد كمية متاحة للإرجاع')
 dialog('مرتجع '+labelOf(r)+' · #'+esc(short(id)),`<input type="hidden" name="id" value="${esc(id)}">
 <div class="refundHead"><strong>${personName(r)}</strong>${btn('allBack','إرجاع الكل','rotate-ccw','link')}</div>
 ${r.lines.map((l,i)=>{
  const left=stockQty(l)-r.returned[i]
  if(left&&m.goods.get(l.key)?.archived)return `<div class="refundLine"><div><b>${esc(l.name)}</b><small>الصنف محذوف. اطلب من الأدمن استرجاعه من المخزون قبل الإرجاع.</small></div></div>`
  const byPiece=l.packSize&&left%(l.packSize*1000)!==0
  const factor=byPiece?1:l.packSize||1
  return !left?'':`<div class="refundLine"><div><b>${esc(l.name)}</b><small>متاح للإرجاع ${quantityLabel(left,l.baseUnit||l.unit)} · ${cash(l.price)} / ${esc(unitName(l.unit))}${l.packSize?' × '+l.packSize:''}</small></div>
  ${l.packSize?`<select aria-label="وحدة المرتجع" data-refund-unit="${i}">${options([[l.packSize,'كرتونة'],[1,unitName(l.baseUnit)]],factor)}</select>`:''}
  <input type="number" aria-label="كمية المرتجع" min="0" max="${Math.floor(left/factor)/1000}" step="${l.packSize||!fractional(l.unit)?1:'.001'}" data-left="${left}" data-factor="${factor}" data-original="${r.returned[i]}" data-index="${i}" value="0" required></div>`
 }).join('')}
 <div class="pad"></div>${r.discount?'<p class="hint">قيمة المرتجع محسوبة بعد خصم الفاتورة الأصلية.</p>':''}
 ${r.card?'<p class="hint">ردّ البطاقة خارج درج النقدية.</p>':currentShift()?'<p class="hint">ستُسجّل الحركة النقدية في وردية '+esc(currentShift().operator)+'</p>':''}${field('سبب الإرجاع','reason','','text','required')}
 <div id="quote" class="notice">حدّد الكمية المطلوبة للإرجاع</div>`,'refund','تأكيد المرتجع')
}
function quoteFrom(form){
 const items=[...form.querySelectorAll('[data-index]')].map(el=>({
  index:+el.dataset.index,before:+el.dataset.original,qty:Math.round(el.value*1000)*Number(el.dataset.factor),
  ...(el.dataset.factor==='1'&&el.closest('.refundLine').querySelector('select')?{pieces:true}:{})
 })).filter(x=>x.qty)
 const original=form.elements.id.value
 const {source,amount,paid,credit}=refundQuote(m,original,items)
 return {original,amount,paid,credit,items,sale:source.type==='sale',card:!!source.card}
}
function previewRefund(){
 const form=modal.querySelector('form')
 try{
  const q=quoteFrom(form)
  $('#quote').innerHTML=`<div class="stack tillSummary"><div>قيمة المرتجع <b>${cash(q.amount)}</b></div><div>خصم من الدين <b>${cash(q.credit)}</b></div><div>${q.card?(q.sale?'ردّ عبر ماكينة البطاقة':'استرداد من المورد على البطاقة'):q.sale?'نردّ للعميل نقدًا':'نستلم من المورد نقدًا'} <b>${cash(q.paid)}</b></div>${q.card?(q.sale?'<small>نفّذ الرد على الماكينة قبل التأكيد.</small>':'<small>تأكّد من استرداد المبلغ قبل الحفظ.</small>'):''}</div>`
  form.dataset.paid=q.paid
 }catch(err){$('#quote').textContent=err.message}
}
