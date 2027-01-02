// One policy shared by the sales terminal, local journal and sync server.
export const groups=[
  ['الفواتير والبيع','shopping-cart',[
    ['sale','إنشاء فاتورة بيع',['shifts']],
    ['credit','البيع الآجل',['sale']],
    ['price','تغيير سعر البيع وخصم الفاتورة',['sale']],
    ['saleReturn','عرض فواتير البيع وإرجاعها'],
    ['buy','تسجيل المشتريات'],
    ['buyReturn','عرض فواتير الشراء وإرجاعها']
  ]],
  ['المخزون والأصناف','boxes',[
    ['stock','عرض رصيد الأصناف'],
    ['product','إضافة الأصناف وتعديل التكلفة والأسعار',['stock']],
    ['waste','تسجيل التالف والهالك',['stock']],
    ['counts','الجرد وتسوية المخزون',['stock']]
  ]],
  ['العملاء والموردون','users',[
    ['customers','إدارة العملاء وكشوف حساباتهم'],
    ['collect','تحصيل ديون العملاء',['customers']],
    ['suppliers','إدارة الموردين وكشوف حساباتهم'],
    ['settle','سداد مستحقات الموردين',['suppliers']]
  ]],
  ['الخزنة والتقارير','wallet',[
    ['shifts','فتح وإغلاق ورديته'],
    ['allShifts','عرض ورديات الجميع وإغلاق وردية الجهاز',['shifts']],
    ['storeBook','تسجيل ومراجعة حساب المحل'],
    ['expense','تسجيل المصروفات'],
    ['accounts','عرض الأرباح والأرصدة والمصروفات'],
    ['reports','تقارير المبيعات والحركات المسموح بها']
  ]]
]
export const rules=groups.flatMap(g=>g[2])
export const rights=rules.map(r=>r[0])
export const presets={
  cashier:['كاشير',['sale','shifts','credit']],
  stock:['أمين مخزن',['buy','buyReturn','stock','product','counts','waste','suppliers']],
  accountant:['محاسب',['customers','suppliers','collect','settle','expense','accounts','reports']],
  supervisor:['مشرف',rights]
}
export const isAdmin=u=>!!u?.active&&['manager','admin'].includes(u.role)
export function permissions(u){
  if(!u)return []
  if(['manager','admin'].includes(u.role))return rights
  return u.permissions??(u.role==='cashier'?presets.cashier[1]:[])
}
export const can=(u,k)=>!!u?.active&&(isAdmin(u)||permissions(u).includes(k))
export function validAccess(e){
  if(['manager','admin','cashier'].includes(e.role))return e.permissions===undefined
  const a=e.permissions
  return e.role==='employee'&&Array.isArray(a)&&a.length>0&&a.every(k=>rights.includes(k))&&
    new Set(a).size===a.length&&rules.every(([k,,deps=[]])=>!a.includes(k)||deps.every(d=>a.includes(d)))
}
export function jobName(u){
  if(u.role==='manager')return 'الأدمن الرئيسي'
  if(u.role==='admin')return 'أدمن'
  const a=permissions(u)
  return Object.values(presets).find(([,p])=>p.length===a.length&&p.every(k=>a.includes(k)))?.[0]||'موظف مخصص'
}
export function canManage(actor,target){
  if(!isAdmin(actor))return false
  if(actor.role==='manager')return true
  return !target||target.key===actor.key||['cashier','employee'].includes(target.role)
}
export function requiredRight(m,e){
  switch(e.type){
    case 'storeDebt':return 'storeBook'
    case 'sale':case 'buy':case 'product':case 'waste':case 'storeBook':case 'expense':return e.type
    case 'party':return e.kind==='customer'?'customers':'suppliers'
    case 'payment':return m.people.get(e.party)?.kind==='customer'?'collect':'settle'
    case 'count':return 'counts'
    case 'open':return 'shifts'
    case 'close':return m.shifts.get(e.shift)?.actor===e.actor?'shifts':'allShifts'
    case 'refund':return m.invoices.get(e.original)?.type==='sale'?'saleReturn':'buyReturn'
    default:return null
  }
}
