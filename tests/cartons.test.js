import {test} from 'node:test'
import assert from 'node:assert/strict'
import {stamp,valid,project,stats,invoiceLine,unitPrice,stockQty,total,refundQuote,fitsStock} from '../public/model.js'
const product=stamp('product',{key:'p',name:'عصير',category:'مشروبات',code:'1',unit:'قطعة',open:27000,min:0,price:1000,cost:700,packSize:12,packCode:'2',packPrice:11000})
const invoice=(type,lines)=>stamp(type,{lines,paid:total(lines),party:''})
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
