import {defaultAppearance,validAppearance} from './model.js'

const palettes=[
 ['أزرق',defaultAppearance.primary,defaultAppearance.sidebar],
 ['زمردي','#087c62','#103b35'],
 ['بنفسجي','#7444cd','#30204f'],
 ['توتي','#bf365e','#4c1a33'],
 ['نحاسي','#b55312','#472d24'],
 ['رمادي','#45566c','#1f2735']
]
const current=shop=>validAppearance(shop.appearance)?shop.appearance:defaultAppearance
const fallback='/mark.svg'
export function shopMark(shop){
 const logo=current(shop).logo
 return '<img class="shopMark'+(logo?' customLogo':'')+'" alt="" src="'+(logo||fallback)+'">'
}

// Adjust light picks only where they sit behind white text.
function readable(color,maxLuminance){
 let channels=color.slice(1).match(/../g).map(x=>parseInt(x,16))
 const linear=n=>n<=10?n/3294.6:((n/255+.055)/1.055)**2.4
 const luminance=()=>channels.reduce((n,c,i)=>n+linear(c)*[.2126,.7152,.0722][i],0)
 while(luminance()>maxLuminance)channels=channels.map(c=>Math.floor(c*.94))
 return '#'+channels.map(c=>c.toString(16).padStart(2,'0')).join('')
}
function paint(el,a){
 el.style.setProperty('--primary',readable(a.primary,.18))
 el.style.setProperty('--accent',a.primary)
 el.style.setProperty('--sidebar',readable(a.sidebar,.075))
}
export function applyAppearance(shop){
 const a=current(shop),root=document.documentElement
 paint(root,a)
 root.toggleAttribute('data-themed',a.primary!==defaultAppearance.primary||a.sidebar!==defaultAppearance.sidebar)
 const meta=document.querySelector('meta[name=theme-color]')
 meta.content=root.style.getPropertyValue('--sidebar')
 const favicon=document.querySelector('link[rel=icon]')
 if(favicon.getAttribute('href')!==(a.logo||fallback))favicon.href=a.logo||fallback
 for(const img of document.querySelectorAll('.brand .shopMark,.login .shopMark')){
  if(img.getAttribute('src')!==(a.logo||fallback))img.outerHTML=shopMark(shop)
 }
}
export function appearanceCard(shop,button){
 const a=current(shop)
 return `<section class="card appearanceCard">
  ${shopMark(shop)}<div><h2>مظهر المتجر</h2><small>الثيم والألوان وشعار الفواتير</small></div>
  <div class="themeDots" aria-hidden="true"><i style="background:${a.primary}"></i><i style="background:${a.sidebar}"></i></div>
  ${button}</section>`
}
async function prepareLogo(file){
 if(!['image/jpeg','image/png','image/webp'].includes(file.type))throw Error('اختر صورة PNG أو JPG أو WebP.')
 if(file.size>5*1024*1024)throw Error('اختر صورة حجمها ٥ ميجابايت أو أقل.')
 const image=await createImageBitmap(file).catch(()=>{throw Error('تعذّر قراءة الصورة. اختر ملفًا سليمًا.')})
 try{
  if(image.width*image.height>24000000)throw Error('أبعاد الصورة كبيرة جدًا. اختر صورة أصغر.')
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')
  for(const edge of [384,288,192,128]){
   const scale=Math.min(1,edge/Math.max(image.width,image.height))
   canvas.width=Math.max(1,Math.round(image.width*scale))
   canvas.height=Math.max(1,Math.round(image.height*scale))
   ctx.imageSmoothingQuality='high'
   ctx.drawImage(image,0,0,canvas.width,canvas.height)
   const data=canvas.toDataURL('image/webp',.91)
   if(validAppearance({...defaultAppearance,logo:data}))return data
  }
  throw Error('تعذّر تصغير الشعار. جرّب صورة أبسط.')
 }finally{image.close()}
}

const drafts=new WeakMap()
export function appearanceData(form){
 const draft=drafts.get(form)
 if(!draft||draft.busy||!validAppearance(draft.value))throw Error('راجع الألوان وانتظر تجهيز الشعار.')
 return {...draft.value}
}
export function editAppearance(shop,modal,dialog,icon){
 const colors=[['primary','اللون الأساسي'],['sidebar','لون القائمة']]
 dialog('تخصيص مظهر المتجر',`
  <div class="brandPreview">
   <div class="sampleNav">${shopMark(shop)}<b></b><span>${icon('layout-dashboard',16)} الرئيسية</span></div>
   <div class="sampleInvoice"><small>${icon('receipt-text',16)} فاتورة</small><i></i><i></i><strong>الإجمالي <bdi>125.00</bdi></strong></div>
  </div>
  <div class="themeHeading"><b>ثيمات جاهزة</b><button type="button" class="link" id="resetPalette">استعادة الألوان الأصلية</button></div>
  <div class="themeChoices">${palettes.map(([name,primary,side],i)=>`<button type="button" data-theme-index="${i}" aria-pressed="false"><i style="--swatch:${primary};--shade:${side}"></i>${name}</button>`).join('')}</div>
  <div class="colorFields">${colors.map(([key,name])=>`<label>${name}<span><input type="color" name="${key}" aria-label="${name}"><bdi></bdi></span></label>`).join('')}</div>
  <div class="logoEditor">
   <div><b>شعار المتجر</b><small>PNG أو JPG أو WebP حتى ٥ ميجابايت</small></div>
   <input type="file" id="logoFile" hidden accept="image/png,image/jpeg,image/webp">
   <button type="button" class="btn ghost" id="chooseLogo">${icon('upload',16)}<span></span></button>
   <button type="button" class="link danger" id="removeLogo">إزالة</button>
  </div>
  <small id="logoNote" role="status"></small>
  <small class="brandHint">تُطبَّق التغييرات على أجهزة المتجر بعد المزامنة. يظهر الشعار في الفواتير المطبوعة.</small>`,'appearance','حفظ المظهر')
 const form=modal.querySelector('form'),get=s=>form.querySelector(s)
 const draft={value:{...current(shop)},busy:false}
 drafts.set(form,draft)
 const a=draft.value,file=get('#logoFile'),note=get('#logoNote')
 get('.sampleNav b').textContent=shop.name
 function preview(){
  paint(form,a)
  for(const [key] of colors){
   const input=form.elements[key]
   input.value=a[key]
   input.nextElementSibling.textContent=a[key].toUpperCase()
  }
  for(const button of form.querySelectorAll('[data-theme-index]')){
   const [,primary,side]=palettes[button.dataset.themeIndex]
   button.setAttribute('aria-pressed',String(a.primary===primary&&a.sidebar===side))
  }
  const img=get('.shopMark')
  if(img.getAttribute('src')!==(a.logo||fallback))img.outerHTML=shopMark({appearance:a})
  get('#chooseLogo span').textContent=a.logo?'تغيير الشعار':'رفع شعار'
  get('#removeLogo').hidden=!a.logo
 }
 function preset(index){
  const [,primary,sidebar]=palettes[index]
  Object.assign(a,{primary,sidebar})
  preview()
 }
 for(const button of form.querySelectorAll('[data-theme-index]'))button.onclick=()=>preset(button.dataset.themeIndex)
 for(const [key] of colors)form.elements[key].oninput=e=>{a[key]=e.target.value;preview()}
 get('#resetPalette').onclick=()=>preset(0)
 get('#chooseLogo').onclick=()=>file.click()
 get('#removeLogo').onclick=()=>{a.logo='';note.textContent='';preview()}
 file.onchange=async()=>{
  const selected=file.files[0]
  if(!selected)return
  file.value=''
  const busy=value=>{
   draft.busy=value
   for(const button of form.querySelectorAll('#chooseLogo,#removeLogo,.actions .primary'))button.disabled=value
  }
  busy(true)
  note.textContent='جاري تجهيز الشعار…'
  try{a.logo=await prepareLogo(selected);note.textContent='';preview()}
  catch(error){note.textContent=error.message}
  finally{busy(false)}
 }
 preview()
}
