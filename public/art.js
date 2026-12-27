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
