// Private signing keys are unlocked only for the current page session.
const curve={name:'ECDSA',namedCurve:'P-256'}
const algorithm={name:'ECDSA',hash:'SHA-256'}
const bytes=new TextEncoder()
const encode=data=>btoa(String.fromCharCode(...new Uint8Array(data)))
const decode=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))
async function passwordKey(password,salt){
  const base=await crypto.subtle.importKey('raw',bytes.encode(password),'PBKDF2',false,['deriveKey'])
  return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:600000},base,{name:'AES-GCM',length:256},false,['wrapKey','unwrapKey'])
}
export async function credentials(password){
  if(password.trim().length<8)throw Error('استخدم ٨ أحرف على الأقل لكلمة المرور')
  const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12))
  const keys=await crypto.subtle.generateKey(curve,true,['sign','verify'])
  const sealed=await crypto.subtle.wrapKey('pkcs8',keys.privateKey,await passwordKey(password,salt),{name:'AES-GCM',iv})
  return {salt:encode(salt),iv:encode(iv),sealed:encode(sealed),pub:encode(await crypto.subtle.exportKey('spki',keys.publicKey))}
}
export async function unlock(employee,password){
  try{
    const {salt,iv,pub,sealed}=employee.auth
    const key=await crypto.subtle.unwrapKey('pkcs8',decode(sealed),await passwordKey(password,decode(salt)),{name:'AES-GCM',iv:decode(iv)},curve,false,['sign'])
    return {key,actor:employee.key,pub}
  }catch{throw Error('كلمة المرور غير صحيحة')}
}
export const payload=({signature,...event})=>JSON.stringify(event)
export async function sign(event,session){
  const body={...event,actor:session.actor}
  const signature=await crypto.subtle.sign(algorithm,session.key,bytes.encode(payload(body)))
  return {...body,signature:encode(signature)}
}
export async function verifySignature(event,pub){
  const key=await crypto.subtle.importKey('spki',decode(pub),curve,false,['verify'])
  if(!await crypto.subtle.verify(algorithm,key,decode(event.signature),bytes.encode(payload(event))))throw Error('توقيع غير صالح')
}
