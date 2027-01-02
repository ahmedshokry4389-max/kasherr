const version='baqala-v58'
const files=['/','/index.html','/app.webmanifest','/mark.svg','/style.css','/app.js','/documents.js','/appearance.js','/scanner.js','/zxing.js','/auth.js','/access.js','/scope.js','/art.js','/icons.js','/model.js','/storage.js','/cairo-arabic-wght-normal.woff2','/cairo-latin-wght-normal.woff2']
files.push('/garden.css')
self.addEventListener('install',e=>e.waitUntil(caches.open(version).then(c=>c.addAll(files))))
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  for(const k of await caches.keys())if(k.startsWith('baqala-')&&k!==version)await caches.delete(k)
  await clients.claim()
})()))
self.addEventListener('fetch',e=>{
  const url=new URL(e.request.url)
  if(e.request.method==='GET'&&url.origin===location.origin&&files.includes(url.pathname))e.respondWith(caches.match(url.pathname).then(r=>r||fetch(e.request)))
})
