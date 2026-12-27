// Decode a narrow band in the middle of the live preview, on this device only.
import {icons} from './icons.js'

async function cameraReader(){
  // Local UMD build of @zxing/library 0.21.3. Load only when opening a camera.
  await import('./zxing.js')
  const z=globalThis.ZXing
  const formats=['EAN_13','EAN_8','UPC_A','UPC_E','CODE_128','CODE_39','CODE_93','ITF']
  const hints=new Map([[z.DecodeHintType.POSSIBLE_FORMATS,formats.map(k=>z.BarcodeFormat[k])]])
  const reader=new z.MultiFormatOneDReader(hints)
  const canvas=document.createElement('canvas')
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  return video=>{
    const w=video.videoWidth,h=video.videoHeight
    if(video.readyState<2||!w||!h||!video.clientHeight)return ''
    // Match object-fit:cover so other items outside the preview are ignored.
    const scale=Math.min(w/video.clientWidth,h/video.clientHeight)
    const width=Math.round(video.clientWidth*scale)
    const height=Math.round(video.clientHeight*scale*.4)
    if(!width||!height)return ''
    if(canvas.width!==width)canvas.width=width
    if(canvas.height!==height)canvas.height=height
    ctx.drawImage(video,(w-width)/2,(h-height)/2,width,height,0,0,width,height)
    const source=new z.HTMLCanvasElementLuminanceSource(canvas)
    const image=new z.BinaryBitmap(new z.HybridBinarizer(source))
    try{return reader.decode(image,hints).getText().trim()}
    catch(e){if(e instanceof z.NotFoundException)return '';throw e}
  }
}

export function closeScanner(){
  document.querySelector('#scanner[open]')?.close()
}

export function scanBarcode(){
  const box=document.createElement('dialog')
  box.id='scanner'
  box.setAttribute('aria-labelledby','scanTitle')
  box.innerHTML=`<div class="dialogHead"><h2 id="scanTitle">${icons['scan-barcode']} مسح الباركود</h2>
    <button type="button" class="ib" aria-label="إغلاق">${icons.x}</button></div>
    <div class="preview"><video playsinline muted autoplay></video><div class="guideLine"></div></div>
    <p role="status">جاري فتح الكاميرا…</p>
    <label for="scanInput">أو أدخل الباركود يدويًا أو بالقارئ</label>
    <div class="scanEntry"><input id="scanInput" autocomplete="off" dir="ltr" maxlength="100" placeholder="1234567890123">
    <button type="button" class="btn primary">إدخال</button></div>`
  const video=box.querySelector('video'),status=box.querySelector('p')
  const input=box.querySelector('input')
  let stream,timer,previous='',result=null
  function stop(){
    clearTimeout(timer)
    stream?.getTracks().forEach(track=>track.stop())
    video.srcObject=null
  }
  function finish(raw){
    const code=raw.trim()
    if(!code||code.length>100||/[\x00-\x1f]/.test(code)){
      status.textContent='راجع رقم الباركود وأعد المحاولة'
      return
    }
    result=code
    box.close()
  }
  function unavailable(message){
    stop()
    box.querySelector('.preview').hidden=true
    status.textContent=message
    if(box.open)input.focus()
  }
  async function start(){
    if(!window.isSecureContext)return unavailable('الكاميرا تحتاج رابط HTTPS أو تشغيل البرنامج محليًا على نفس الجهاز.')
    if(!navigator.mediaDevices?.getUserMedia)return unavailable('المتصفح لا يدعم الكاميرا. استخدم قارئ الباركود أو اكتب الرقم.')
    try{
      stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{
        facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}
      }})
      if(!box.open)return stop()
      video.srcObject=stream
      const [read]=await Promise.all([cameraReader(),video.play()])
      if(!box.open)return stop()
      status.textContent='وجّه الكاميرا للباركود بحيث يمرّ الخط عبر كل الشرائط.'
      stream.getVideoTracks()[0].onended=()=>unavailable('انقطع اتصال الكاميرا. أغلق النافذة وأعد المحاولة.')
      function tick(){
        if(!box.open)return
        try{
          if(!input.value){
            const code=read(video)
            // Require two matching frames and stop after one item.
            if(code&&code===previous&&code.length<=100&&!/[\x00-\x1f]/.test(code))return finish(code)
            previous=code
          }else previous=''
          timer=setTimeout(tick,160)
        }catch{unavailable('تعذّرت قراءة الصورة. استخدم القارئ أو أدخل الرقم.')}
      }
      tick()
    }catch(e){
      const errors={
        NotAllowedError:'اسمح باستخدام الكاميرا من إعدادات المتصفح، ثم أعد فتح الماسح.',
        NotFoundError:'لم نجد كاميرا على الجهاز. استخدم القارئ أو اكتب الرقم.',
        NotReadableError:'تعذّر فتح الكاميرا. أغلق أي تطبيق آخر يستخدمها وحاول مرة أخرى.'
      }
      unavailable(errors[e.name]||'تعذّر تشغيل الماسح. استخدم القارئ أو أدخل الرقم.')
    }
  }
  return new Promise(resolve=>{
    const hide=()=>{if(document.hidden)box.close()}
    box.addEventListener('close',()=>{
      stop()
      window.removeEventListener('pagehide',closeScanner)
      document.removeEventListener('visibilitychange',hide)
      box.remove()
      resolve(result)
    },{once:true})
    document.addEventListener('visibilitychange',hide)
    window.addEventListener('pagehide',closeScanner)
    box.querySelector('.ib').onclick=()=>box.close()
    box.querySelector('.primary').onclick=()=>finish(input.value)
    box.onkeydown=e=>{
      if(e.key==='Enter'&&e.target===input){e.preventDefault();finish(input.value)}
      else if(e.key.length===1&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&e.key!==' '&&e.target!==input)input.focus()
    }
    document.body.append(box)
    box.showModal()
    start()
  })
}
