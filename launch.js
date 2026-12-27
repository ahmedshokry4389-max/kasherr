import {spawn} from 'node:child_process'
import {makeServer} from './server.js'
const url='http://127.0.0.1:4173'
function open(){
  spawn('rundll32.exe',['url.dll,FileProtocolHandler',url],{windowsHide:true,detached:true,stdio:'ignore'}).unref()
}
const server=makeServer()
server.on('error',async err=>{
  if(err.code==='EADDRINUSE'){
    try{
      const res=await fetch(url+'/app.webmanifest',{signal:AbortSignal.timeout(3000)})
      if((await res.json()).short_name==='بقالة الخير'){open();return}
    }catch{}
  }
  console.error(err.message)
  process.exitCode=1
})
server.listen(4173,'127.0.0.1',()=>{
  console.log('Baqala running at '+url+' - keep this window open. Press Ctrl+C to stop.')
  open()
})
