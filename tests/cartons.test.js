import {test} from 'node:test'
import assert from 'node:assert/strict'
import {cartonEntry} from '../public/model.js'
import {stamp,valid,project,stats,invoiceLine,unitPrice,stockQty,total,refundQuote,fitsStock} from '../public/model.js'
const product=stamp('product',{key:'p',name:'عصير',category:'مشروبات',code:'1',unit:'قطعة',open:27000,min:0,price:1000,cost:700,packSize:12,packCode:'2',packPrice:11000})
const invoice=(type,lines)=>stamp(type,{lines,paid:total(lines),party:''})
test('whole carton opening preserves exact cost through sale, refund, edit and replay',()=>{
 const values={packSize:12,packCost:10000,packPrice:11999,packWholesale:9600,open:3000,min:1000}
 const p={...product,...values,...cartonEntry(values)}
 assert.ok(valid(p))
 assert.equal(p.open,36000)
 assert.equal(p.min,12000)
 assert.deepEqual([p.cost,p.price,p.wholesale],[833,1000,800])
 assert.equal(invoiceLine(p,true,true).price,11999)
 assert.equal(invoiceLine(p,true,true,1000,true).price,9600)
 const sale=invoice('sale',[invoiceLine(p,true,true)])
 const sold=project([p,sale])
 assert.equal(sold.goods.get(p.key).lots[0].value,20000)
 assert.equal(sold.journal[0].profit,1999)
 const back=refund(sold,sale,[{index:0,qty:12000,before:0}])
 const edit=stamp('product',{...product,price:p.price,cost:p.cost,open:0})
 const final=project([p,sale,back,edit])
 assert.equal(final.goods.get(p.key).stock,36000)
 assert.equal(final.goods.get(p.key).lots[0].value,30000)
 assert.equal(cartonEntry({...values,packWholesale:null}).wholesale,null)
 assert.equal(valid({...p,open:35000}),false)
 assert.equal(valid({...p,cost:834}),false)
 for(const change of [{packSize:0},{packSize:1.5},{open:1500},{min:-1000},{packCost:null},{packPrice:null}])
   assert.throws(()=>cartonEntry({...values,...change}))
})
function refund(m,source,items){
 const {amount,paid}=refundQuote(m,source.id,items)
 return stamp('refund',{original:source.id,reason:'مرتجع',items,amount,paid})
}
test('mixed units use the same stock and store the agreed price and size',()=>{
 const boxes=invoiceLine(product,true,true,2000),singles=invoiceLine(product,false,true,3000)
 assert.equal(stockQty(boxes),24000)
 const {goods}=project([product])
 assert.ok(fitsStock(goods,[boxes,singles]))
 assert.ok(!fitsStock(goods,[boxes,singles,singles]))
 const sale=invoice('sale',[boxes,singles])
 assert.equal(sale.paid,25000)
 const updated={...product,id:'repack',packSize:6,packPrice:5600}
 const m=project([product,sale,updated])
 assert.equal(m.products[0].stock,0)
 assert.equal(stats(m.journal).profit,6100)
 assert.equal(m.invoices.get(sale.id).lines[0].packSize,12)
 const single=refund(m,sale,[{index:0,qty:1000,before:0,pieces:true}])
 assert.equal(single.paid,917)
 const events=[product,sale,updated,single]
 const back=refund(project(events),sale,[{index:0,qty:12000,before:1000}])
 const partial=project([...events,back])
 assert.equal(partial.products[0].stock,13000)
 const rest=refund(partial,sale,[{index:0,qty:11000,before:13000,pieces:true},{index:1,qty:3000,before:0}])
 const final=project([...events,back,rest])
 assert.equal(final.products[0].stock,27000)
 assert.equal(stats(final.journal).sale,0)
 assert.equal(stats(final.journal).profit,0)
 assert.ok([...events,back,rest].every(valid))
})
test('buy cartons, keep exact carton cost, sell pieces and handle purchase returns',()=>{
 const p={...product,packCost:10000,packPrice:null}
 assert.equal(unitPrice(p,true,true),12000)
 const buy=invoice('buy',[invoiceLine(p,true,false,2000)])
 const m=project([p,buy])
 assert.equal(m.products[0].stock,51000)
 assert.equal(m.products[0].cost,833)
 assert.equal(invoiceLine(m.products[0],true,true).cost,10000)
 const back=refund(m,buy,[{index:0,qty:12000,before:0}])
 assert.equal(project([p,buy,back]).products[0].stock,39000)
 const mixed=invoice('buy',[invoiceLine(product,true,false),{...invoiceLine(product,false,false,2000),price:840}])
 assert.equal(project([product,mixed]).products[0].cost,720)
})
test('invalid packaging rejected and historical single-unit invoices still replay unchanged',()=>{
 assert.ok(!valid({...product,packSize:1.1}))
 assert.ok(!valid({...product,packCode:product.code}))
 assert.ok(!valid(invoice('sale',[invoiceLine(product,true,true,1500)])))
 const old={...product,unit:'كرتونة',packSize:undefined,packCode:undefined,packPrice:undefined}
 const sale=invoice('sale',[invoiceLine(old,false,true)])
 assert.ok(valid(old)&&valid(sale))
 assert.equal(project([old,sale]).products[0].stock,26000)
})
