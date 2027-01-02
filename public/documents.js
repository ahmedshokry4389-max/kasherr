// Render Arabic with the browser's shaping engine. The document never leaves
// the device while it is built. Each A4 page uses one canvas, reused throughout.
export function documentPdf(doc){
 const canvas=document.createElement('canvas')
 canvas.width=1240;canvas.height=1754
 const ctx=canvas.getContext('2d',{alpha:false})
 ctx.direction='rtl'
 const images=[]
 const font=(size,weight=600)=>{ctx.font=weight+' '+size+'px Cairo, Arial, sans-serif'}
 function label(text,x,y,width,color='#203950'){
  ctx.fillStyle=color
  ctx.textAlign='right'
  ctx.direction=/^#?[A-Z0-9.,+−-]+$/.test(text)?'ltr':'rtl'
  ctx.fillText(String(text),x,y,width)
 }
 function block(x,y,w,h,fill){
  ctx.fillStyle=fill
  ctx.fillRect(x,y,w,h)
 }
 const grid='#677f94',frame='#405d75'
 // Draw shared edges once, at whole pixels, so adjacent rows don't double the rule.
 function borders(top,height,first){
  if(first)block(60,top,1120,4,frame)
  block(60,top,4,height,frame)
  block(1176,top,4,height,frame)
  block(60,top+height-3,1120,3,grid)
 }
 const widths=doc.widths.map(w=>Math.round(1120*w/100))
 let y=0
 function row(cells,head=false,index=0,total=false){
  const height=head||total?62:76
  block(60,y,1120,height,total?'#126e65':head?'#204668':index%2?'#eff5fa':'#f9fbfd')
  let x=1180
  cells.forEach((v,i)=>{
   const width=widths[i]
   font(head||total?22:21,head||total?800:600)
   const lines=String(v).split('\n')
   if(!head&&!total&&lines.length===1&&ctx.measureText(lines[0]).width>width-16){
    const words=lines[0].split(' ')
    if(words.length>1)lines.splice(0,1,words.slice(0,Math.ceil(words.length/2)).join(' '),words.slice(Math.ceil(words.length/2)).join(' '))
   }
   lines.forEach((line,j)=>label(line,x-10,y+(lines.length>1?29+j*32:height/2+8),width-20,head||total?'#fff':'#203950'))
   x-=width
   if(i<cells.length-1&&!(total&&i===0))block(x-1,y,3,height,head||total?'#adc3d3':grid)
  })
  borders(y,height,head)
  y+=height
 }
 function start(){
  block(0,0,1240,1754,'white')
  block(60,56,1120,6,'#128676')
  font(34,800)
  const logo=doc.logo?.complete&&doc.logo.naturalWidth
  if(doc.ledgerTotal){
   label(doc.title,1180,124,695,'#107366')
   if(logo)ctx.drawImage(doc.logo,60,76,68,68)
   const start=logo?146:60
   label(doc.shop,start+Math.min(310,ctx.measureText(doc.shop).width),124,310)
  }else{
   if(logo)ctx.drawImage(doc.logo,1108,76,68,68)
   label(doc.shop,logo?1090:1180,124,logo?412:502)
   label(doc.title,633,124,573,'#107366')
  }
  font(23)
  label(doc.meta,1180,178,1120)
  y=211
  row(doc.headers,true)
 }
 function finish(){
  block(60,1650,1120,2,'#ccdce6')
  font(20)
  label('صفحة '+(images.length+1)+(doc.title==='مشتريات مقترحة'?'':'   ·   جميع المبالغ بالجنيه المصري'),1180,1696,1120)
  images.push(Uint8Array.from(atob(canvas.toDataURL('image/jpeg',.93).split(',')[1]),c=>c.charCodeAt(0)))
 }
 start()
 doc.rows.forEach((r,i)=>{
  const reserve=doc.ledgerTotal&&i===doc.rows.length-1?62:0
  if(y+76+reserve>1632){finish();start()}
  row(r,false,i)
 })
 if(doc.note){
  font(22,600)
  let line='ملاحظات ·'
  for(const word of doc.note.split(/\s+/)){
   if(ctx.measureText(line+' '+word).width>1080){
    label(line,1170,y+32,1080,'#203950')
    y+=38
    line=''
   }
   line=line?line+' '+word:word
  }
  label(line,1170,y+32,1080,'#203950')
  y+=38
 }
 if(doc.ledgerTotal)row(doc.ledgerTotal,false,0,true)
 else if(y+doc.totals.length*58+24>1620){finish();start()}
 y+=24
 doc.totals?.forEach(([k,v],i)=>{
  const last=i===doc.totals.length-1
  block(60,y,1120,58,last?'#126e65':'#edf4f7')
  font(24,800)
  label(k,1160,y+38,680,last?'white':'#203950')
  label(v,470,y+38,380,last?'white':'#203950')
  block(488,y,3,58,last?'#adc3d3':grid)
  borders(y,58,i===0)
  y+=58
 })
 finish()
 const chunks=[],offsets=[0]
 let length=0
 function write(data){
  const bytes=typeof data==='string'?new TextEncoder().encode(data):data
  chunks.push(bytes);length+=bytes.length
 }
 function object(n,body){
  offsets[n]=length
  write(n+' 0 obj\n'+body+'\n')
 }
 write('%PDF-1.4\n')
 object(1,'<< /Type /Catalog /Pages 2 0 R >>\nendobj')
 object(2,'<< /Type /Pages /Count '+images.length+' /Kids ['+images.map((_,i)=>(i*3+3)+' 0 R').join(' ')+'] >>\nendobj')
 images.forEach((data,i)=>{
  const id=3+i*3,draw='q 595 0 0 842 0 0 cm /Im Do Q\n'
  object(id,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im '+(id+2)+' 0 R >> >> /Contents '+(id+1)+' 0 R >>\nendobj')
  object(id+1,'<< /Length '+draw.length+' >>\nstream\n'+draw+'endstream\nendobj')
  object(id+2,'<< /Type /XObject /Subtype /Image /Width 1240 /Height 1754 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+data.length+' >>\nstream')
  write(data);write('\nendstream\nendobj\n')
 })
 const startXref=length
 write('xref\n0 '+offsets.length+'\n0000000000 65535 f \n')
 for(const n of offsets.slice(1))write(String(n).padStart(10,'0')+' 00000 n \n')
 write('trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+startXref+'\n%%EOF\n')
 return new File(chunks,doc.title.replace(/[\\/:*?"<>|]/g,'-')+'.pdf',{type:'application/pdf'})
}
export function saveFile(file){
 const link=document.createElement('a')
 link.href=URL.createObjectURL(file);link.download=file.name;link.click()
 setTimeout(()=>URL.revokeObjectURL(link.href),60000)
}
