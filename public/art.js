// Shared illustrations render offline. Only known artwork IDs enter the SVG.
export const gardenScene=`<svg aria-hidden="true" class="gardenScene" viewBox="0 0 420 210"><circle cx="228" cy="144" r="137" fill="#ffffff" opacity=".12"/><circle cx="72" cy="44" r="23" fill="#f9ce81"/>
<path d="M0 180Q85 88 153 147T420 106V210H0" fill="#ffffff" opacity=".2"/>
<ellipse cx="220" cy="191" rx="192" ry="13" fill="#0e2738" opacity=".15"/>
<g fill="#8db9a1"><rect x="44" y="84" width="53" height="85" rx="26"/><rect x="345" y="65" width="42" height="92" rx="21"/></g><path stroke="#486459" stroke-width="5" stroke-linecap="round" d="M70 186v-70m295 71V98"/>
<rect x="125" y="46" width="194" height="143" rx="5" fill="#d7c8b6"/><rect x="110" y="48" width="192" height="141" fill="#f9efdf"/><rect x="106" y="26" width="210" height="38" rx="8" fill="#f5ead4"/><text x="211" y="53" font-size="24" font-weight="900" fill="#274b46" text-anchor="middle">✦</text>
<rect x="129" y="104" width="91" height="66" rx="3" fill="#426568"/><rect x="236" y="104" width="50" height="85" rx="3" fill="#385257"/><path fill="#a4c7c3" d="M241 109h40v52h-40zM134 109h81v42h-81z"/><path d="M148 143l28-27m-11 27 27-27m59 18 15-15" stroke="white" opacity=".5" stroke-width="5"/><path d="M108 62h206l21 32H88Z" fill="#e8a144"/>
`+Array.from({length:9},(_,i)=>'<path d="M'+(108+i*23)+' 62h23l'+(i*4.5-16)+' 28q-14 21-27.5 0Z" fill="'+(i%2?'#fff4dc':'#e69b44')+'"/>').join('')+`
<rect x="96" y="90" width="226" height="10" rx="4" fill="#463422" opacity=".09"/><path d="M211 185v-39m0 25q-32 0-29-24 26 0 29 24m0-8q8-28 24-25 2 20-24 25" stroke="#659272" stroke-width="4" fill="#75ab7c"/><path d="M193 168h36l-5 26h-26" fill="#bd7151"/><rect x="113" y="172" width="64" height="19" rx="4" fill="#b37a44"/><g fill="#eab04b"><circle cx="124" cy="169" r="8"/><circle cx="140" cy="167" r="9"/><circle cx="159" cy="169" r="8"/></g></svg>`
const groceries=[
 [/زيت|\boil\b/i,'bottle','#f8bb25','#228558'],
 [/مياه|مياة|ماء|water/i,'bottle','#a3dcfa','#277bea'],
 [/كولا|كوكا|pepsi|بيبسي|cola|مشروب/i,'can','#e9414a','#a71930'],
 [/لبن|حليب|milk/i,'carton','#3384df','#1859ae'],
 [/عصير|juice/i,'carton','#ffa126','#e36815'],
 [/سكر|sugar/i,'bag','#479bdd','#d4ebff'],
 [/أرز|ارز|رز |rice/i,'bag','#3b9f62','#ffe7b8'],
 [/دقيق|طحين|flour/i,'bag','#e86746','#f7e7be'],
 [/قهوة|شاي|بن |coffee|tea/i,'bag','#835036','#edb74c'],
 [/مكرون|معكرون|pasta/i,'bag','#ce3943','#ffca58'],
 [/تفاح|apple/i,'fruit','#e8483d','#b31e30'],
 [/برتقال|يوسفي|orange/i,'fruit','#ffab1b','#f3780b'],
 [/مسحوق|منظف|صابون|كلور/i,'bottle','#48c6b3','#0a8d86'],
 [/بسكويت|شوكول|شيكول|شيبس/i,'bar','#9055bf','#562588'],
 [/تونة|تونه|جبن|علب/i,'tin','#4595df','#225cbb'],
 [/.*/,'box','#eeb366','#c88642']
]
const packs={
 bottle:'<path d="M27 10h10v6c0 4 9 6 9 14v22q0 6-6 6H24q-6 0-6-6V30c0-8 9-10 9-14Z"/><rect x="25" y="5" width="14" height="8" rx="2" fill="var(--label)"/><path fill="var(--label)" d="M18 30h28v16H18z"/><circle cx="32" cy="38" r="6" fill="white"/><path d="M28 41Q27 33 37 34q-1 9-9 7"/><path d="M23 29v21" stroke="white" opacity=".45" stroke-width="3"/>',
 carton:'<path d="M15 21 24 10h22l5 11v33l-12 5-24-3Z"/><path fill="#f0f6ff" d="M15 21h24v38l-24-3z"/><path fill="var(--label)" d="M39 21 46 10l5 11v33l-12 5Z"/><path d="M15 24h24v20l-24-4Z"/><circle cx="27" cy="34" r="6" fill="#fff"/><path d="M24 9h22" stroke="var(--label)" stroke-width="5"/><ellipse cx="28" cy="15" rx="6" ry="3" fill="white"/>',
 bag:'<path d="M14 7q18 3 36 0l-3 8q6 16 2 34l3 8q-20-2-40 0l3-8q-4-18 2-34z" fill="var(--label)"/><path d="M14 7q18 3 36 0l-3 8H17ZM13 51h38l1 6H12ZM14 23q16-9 36 0v14q-19 10-36 0Z"/><path d="M19 15q-5 16-1 34" stroke="white" stroke-width="3" opacity=".5" fill="none"/><path d="M25 34q-2-10 13-9-1 13-13 9" fill="white"/>',
 can:'<rect x="17" y="8" width="30" height="49" rx="7"/><path d="M17 36Q22 20 47 24v5Q29 28 17 45" fill="white"/><path d="M21 9h22M21 56h22" stroke="#aab9cf" stroke-width="4" stroke-linecap="round"/><path d="M22 16v33" stroke="#fff" stroke-width="3" opacity=".35"/>',
 fruit:'<path d="M32 19C7 5 2 33 17 52q7 9 15 4 11 6 18-7C65 24 51 9 32 19Z"/><path d="M32 20Q29 4 48 6q-3 13-16 14Z" fill="#38985b"/><path d="M31 20 26 9" stroke="#745024" stroke-width="3"/><ellipse cx="19" cy="29" rx="4" ry="7" fill="white" opacity=".4"/>',
 bar:'<g transform="rotate(-20 32 32)"><path d="M4 17h56v31H4z"/><path fill="var(--label)" d="M4 17h7v31H4zm49 0h7v31h-7Z"/><circle cx="31" cy="32" r="12" fill="#ffcd84"/><path d="M25 30h3m7-3h3m-9 11h4" stroke="#8b4a2f" stroke-width="4"/></g>',
 tin:'<path d="M7 25v21c0 15 50 15 50 0V25Z"/><ellipse cx="32" cy="25" rx="25" ry="10" fill="#c1cddd"/><ellipse cx="32" cy="25" rx="18" ry="6" stroke="white" fill="none"/><path d="M7 37q25 12 50 0v8q-25 12-50 0" fill="white"/>',
 box:'<path d="M7 18 32 6l25 12v29L32 59 7 47Z"/><path d="M32 30 57 18v29L32 59Z" fill="var(--label)"/><path d="M7 18 32 6l25 12-25 12Z" fill="#ffda99"/><path d="M20 12 45 24v12l-6 3V27L14 15Z" fill="#fff1ce"/><path d="M12 36l12 6v7l-12-6Z" fill="white"/>'
}
export function productSymbols(){
 return '<svg class="productSymbols" width="0" height="0" aria-hidden="true"><defs>'+Object.entries(packs).map(([key,d])=>'<symbol id="grocery-'+key+'" viewBox="0 0 64 64"><ellipse cx="32" cy="57" rx="22" ry="4" fill="#355783" opacity=".11"/>'+d+'</symbol>').join('')+'</defs></svg>'
}
export function productArt(p){
 const [,key,fill,label]=groceries.find(([pattern])=>pattern.test(p.name))
 return `<svg class="productArt" aria-hidden="true" viewBox="0 0 64 64" style="fill:${fill};--label:${label}"><use href="#grocery-${key}"/></svg>`
}
// Small illustrated department signs. Palette entries are light / dark pairs.
const palette={b:['#55c5ff','#1862db'],n:['#5275bc','#172d68'],g:['#56e6a7','#009966'],y:['#ffe77e','#ff9c17'],o:['#ffbc58','#ec6417'],p:['#b99aff','#7244d6'],r:['#ff8798','#e93859'],w:['#ffffff','#d8e6ff'],s:['#ffdfb3','#e99362'],t:['#57e7e2','#009fae']}
const rect=(x,y,w,h,r,c,extra='')=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+r+'" fill="'+c+'" '+extra+'/>'
const circle=(x,y,r,c)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+c+'"/>'
const path=(d,c,a='')=>'<path d="'+d+'" fill="'+c+'" '+a+'/>'
const line=(d,c,w=3)=>path(d,'none','stroke="'+c+'" stroke-width="'+w+'" stroke-linecap="round" stroke-linejoin="round"')
const group=(attr,body)=>'<g transform="'+attr+'">'+body+'</g>'
const box=(x,y,size)=>group('translate('+x+' '+y+') scale('+size+')',path('M0 10 27 0 55 10 28 22Z','#ffdc94')+path('M0 10 28 21V52L0 40Z','@y')+path('M28 21 55 10V40L28 52Z','@o')+path('M11 6 19 3 46 14V25L39 28V17Z','#fff0c5')+line('M6 32 16 36 M6 36 12 38','#dc7922',2))
const coin=(x,y,n)=>group('translate('+x+' '+y+')',Array.from({length:n},(_,i)=>group('translate(0 '+(-i*6)+')',rect(-15,0,30,7,3,'@o')+'<ellipse cy="5" rx="15" ry="4.8" fill="#f4920a"/><ellipse rx="15" ry="5" fill="#ffdf58"/><ellipse rx="11" ry="3" fill="#ffc224"/>'+line('M-9 5v2 M-5 6v2','#ffeb89',2))).join(''))
const wheel=x=>circle(x,75,8,'@n')+circle(x,75,3.5,'@w')
const person=(x,y,z,c,h)=>group('translate('+x+' '+y+') scale('+z+')',path('M-23 51Q-23 29 0 29T23 51Q23 57 0 57T-23 51Z',c)+rect(-5,24,10,11,5,'@s')+circle(0,15,14,'@s')+path('M-14 17Q-20 -3 0 -2Q19 -2 14 17L10 11Q0 14 -7 8Z',h))
const signs={
sale:group('rotate(-10 58 46)',rect(61,14,15,38,4,'@b')+rect(64,9,9,7,2,'@n')+rect(62,24,13,12,2,'#fff')+group('rotate(30 86 33)',rect(80,9,14,41,7,'@y')+line('M81 19l5 1M81 26l5 1M81 33l5 1','#fff0ae',2))+path('M49 43Q13 9 37 15Q44 15 51 38Q48 4 61 19L58 43Z','@g')+circle(47,34,10,'@r')+circle(78,39,10,'@g'))+
line('M13 20H24Q28 20 29 26L39 65Q40 69 45 69H91','@n',5)+path('M30 31H107L99 56Q98 60 93 60H37Z','@g')+line('M33 33H104 M39 45H100 M49 37l4 18 M66 37v18 M85 37l-3 18','#b7ffdb',3)+line('M30 31H107','#029860',5)+wheel(48)+wheel(88),
buy:rect(15,20,59,48,6,'@o')+rect(15,20,59,39,5,'@y')+path('M40 20H51V38L45 34 40 38Z','#fff3cc')+path('M74 33H91Q95 33 97 37L108 52V70H74Z','@b')+path('M80 38H91L101 52H80Z','#e2f9ff')+rect(13,63,97,9,4,'@n')+rect(103,55,6,6,2,'#fff8c8')+line('M7 43H26 M13 51H34','#fff7d4',4)+wheel(34)+wheel(90),
stock:box(36,7,.91)+box(10,35,.95)+box(60,35,.95),
accounts:group('rotate(-12 58 42)',rect(22,18,72,54,8,'@n')+rect(30,13,60,33,4,'@g')+rect(34,17,52,25,3,'none','stroke="#adffd4" stroke-width="2"')+circle(59,28,9,'#95ffcf'))+rect(18,31,80,47,9,'@p')+line('M25 38H90','#d5bdff',2)+rect(72,46,31,18,6,'@n')+circle(81,55,3,'#fff')+coin(32,77,3)+coin(57,79,2),
customers:person(34,23,.83,'@p','@n')+person(87,23,.83,'@t','@n')+person(60,12,1.24,'@b','@n'),
counts:group('rotate(8 58 45)',rect(30,13,58,70,6,'@t')+rect(35,18,48,59,4,'@w')+rect(46,10,26,13,4,'@n')+circle(59,11,6,'@n')+circle(59,11,2,'white')+[34,48,62].map(y=>group('translate(42 '+y+')',line('M0 0l3 3 6-7','#00b682')+line('M15 0H32','#85a2ca'))).join(''))+circle(87,63,19,'@g')+line('M78 63l6 6 12-13','white',4),
reports:rect(19,48,18,29,4,'@b')+rect(47,36,18,41,4,'@p')+rect(75,23,18,54,4,'@r')+line('M15 38 40 20 55 26 82 7M70 7H82V18','#f55b73',5)+coin(91,75,3),
suppliers:path('M27 35 46 25Q51 23 61 30L87 50 66 72Q61 77 55 72L26 49Z','@s')+path('M95 33 72 22Q67 20 62 23L46 35Q41 43 52 44L65 38 87 56 99 45Z','#ffcf97')+line('M55 72 66 78Q74 79 73 72Q81 74 81 66Q90 65 87 57L66 40','#f1a06d',4)+group('rotate(39 42 60)',[0,1,2,3].map(i=>rect(29+i*8,55,8,15,4,'@s')).join(''))+group('rotate(28 23 37)',rect(13,17,20,43,4,'@b')+circle(24,53,2,'white'))+group('rotate(-28 99 37)',rect(88,17,20,43,4,'@n')+circle(96,53,2,'white'))
}
export function art(key){
  const defs=Object.entries(palette).map(([k,[a,b]])=>'<linearGradient id="'+key+k+'" x2=".32" y2="1"><stop stop-color="'+a+'"/><stop offset="1" stop-color="'+b+'"/></linearGradient>').join('')
  const stars='<g fill="currentColor" opacity=".45"><path d="M11 16L13 21L18 23L13 25L11 30L9 25L4 23L9 21Z" transform="translate(1 -8)"/><circle cx="107" cy="20" r="3"/><circle cx="10" cy="72" r="2.5"/></g>'
  return '<svg class="art" viewBox="0 0 120 94" aria-hidden="true"><defs>'+defs+'</defs>'+stars+'<ellipse cx="60" cy="81" rx="44" ry="6" fill="currentColor" opacity=".12"/>'+signs[key].replace(/@([a-z])/g,'url(#'+key+'$1)')+'</svg>'
}
